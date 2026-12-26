import { useEffect, useMemo, useState } from 'react';
import type { FileItem, Folder } from '../../domain/types';
import { subtreeIds } from '../../domain/tree';
import { useLibrary } from '../../state/Library';
import { useAuth } from '../../cloud/auth';
import { afterBack, folderHash, replace } from '../../lib/router';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/Avatar';
import { AccountCard } from '../account/AccountCard';
import { UserPicker } from './UserPicker';
import { AccessNote, AccessPicker, MEMBERS_MAY } from './AccessPicker';
import { LOCALE, tr } from '../../i18n';

/**
 * „Personen“ eines Ordners oder einer Datei – überall gleich aufgebaut:
 * Besitzer, dann wer über den übergeordneten geteilten Ordner Zugriff hat (fest), dann wer nur hier hinzugefügt wurde.
 * Der Besitzer kann Personen hinzufügen; sie sehen dann nur diesen Ordner (bzw. nur diese Datei).
 */
export function ShareSheet({ folder: target, file, onClose }: { folder?: Folder; file?: FileItem; onClose: () => void }) {
  const lib = useLibrary();
  const { user } = useAuth();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { refreshRemote } = lib;

  // Frische Liste aller Personen (neu Registrierte).
  useEffect(() => {
    refreshRemote();
  }, [refreshRemote, user?.id]);

  // Bei einer Datei: der Ordner, in dem sie liegt.
  const folder = file ? lib.folders.find((f) => f.id === file.folderId) : target;
  const name = file ? file.name : folder?.name ?? '…';
  // Eigener geteilter Ordner (dieser Ordner ist dessen oberster) – nur bei Ordnern.
  const share = !file && folder && lib.isRoot(folder) ? lib.shareOf(folder) : undefined;
  // Der geteilte Ordner darüber, über den andere schon Zugriff haben.
  const above = share ? lib.parentShareOf(share.id) : folder?.shareId ? lib.shareOf(folder) : undefined;
  // Bei Dateien heißt die Gruppe wie der Ordner, in dem die Datei liegt; bei Ordnern wie der oberste geteilte Ordner darüber.
  const aboveName = file ? folder?.name ?? '…' : above ? lib.folders.find((f) => f.id === above.rootId)?.name ?? '…' : '';
  const aboveRootName = above ? lib.folders.find((f) => f.id === above.rootId)?.name ?? '…' : '';
  const ownerId = share?.ownerId ?? above?.ownerId ?? user?.id ?? '';
  const amOwner = !!user && ownerId === user.id;

  const memberIds = useMemo(() => (share ? lib.members.filter((m) => m.shareId === share.id).map((m) => m.userId) : []), [lib.members, share]);
  const inherited = useMemo(() => new Set(above ? lib.peopleOf(above.id) : []), [above, lib]);
  const sorted = (ids: Iterable<string>) => [...new Set(ids)].sort((a, b) => lib.userName(a).localeCompare(lib.userName(b), LOCALE, { sensitivity: 'base' }));
  const fromAbove = sorted([...inherited].filter((id) => id !== ownerId));
  const onlyHere = sorted(memberIds.filter((id) => !inherited.has(id) && id !== ownerId));
  // Wer schon Zugriff hat, kann nicht noch einmal hinzugefügt werden.
  const exclude = useMemo(() => new Set([ownerId, ...(user ? [user.id] : []), ...memberIds, ...inherited]), [ownerId, user, memberIds, inherited]);

  // Hinzufügen: in den eigenen geteilten Ordner – sonst wird der Ordner (bzw. die Datei in einem eigenen Ordner) neu geteilt.
  const addProblem = !user
    ? tr('Melde dich an.')
    : file
    ? lib.shareFileProblem(file.id)
    : share
    ? amOwner
      ? lib.online
        ? null
        : tr('Offline – Änderungen sind gerade nicht möglich.')
      : tr('Nur der Besitzer kann Personen hinzufügen.')
    : folder
    ? lib.shareProblem(folder.id)
    : tr('Ordner nicht gefunden.');
  const canAdd = amOwner && !addProblem;

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
      return true;
    } catch (e) {
      console.error(e);
      setErr(e instanceof Error ? e.message : tr('Das hat nicht geklappt.'));
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!user) {
    return (
      <Sheet title={tr('„{0}“ – Personen', name)} onClose={onClose}>
        <p className="muted">{tr('Zum Teilen brauchst du ein Konto. Melde dich an oder registriere dich – das dauert nur einen Moment.')}</p>
        <AccountCard />
      </Sheet>
    );
  }
  if (!folder) return null;

  const add = async () => {
    const ids = [...selected];
    if (share) {
      if (await run(tr('Wird hinzugefügt …'), () => lib.addMembers(share.id, ids))) {
        setSelected(new Set());
        setAdding(false);
      }
      return;
    }
    let newId = folder.id;
    const here = !file && location.hash.includes(encodeURIComponent(folder.id));
    const ok = await run(tr('Wird hinzugefügt …'), async () => {
      newId = file ? await lib.shareFile(file.id, ids, (msg) => setBusy(msg)) : await lib.shareFolder(folder.id, ids, (msg) => setBusy(msg));
    });
    if (!ok) return;
    onClose();
    // Unterordner wurde neu angelegt (neue ID) -> dorthin wechseln.
    if (newId !== folder.id && here) afterBack(() => replace(folderHash(newId)));
  };

  // ---------- Personen hinzufügen ----------
  if (adding) {
    const inner = !file && !folder.shareId ? [...subtreeIds(lib.folders, folder.id)].filter((id) => id !== folder.id && lib.isRoot(lib.folders.find((f) => f.id === id))) : [];
    return (
      <Sheet
        title={tr('Personen hinzufügen')}
        onClose={() => !busy && onClose()}
        leading={
          <button className="icon-btn" aria-label={tr('Zurück')} onClick={() => (setAdding(false), setSelected(new Set()))} disabled={!!busy}>
            <Icon name="back" />
          </button>
        }
        footer={
          <button className="btn primary grow" disabled={!selected.size || !!busy || !!addProblem} onClick={add}>
            {busy ?? (selected.size ? tr('{0} {1} hinzufügen', selected.size, selected.size === 1 ? tr('Person##1') : tr('Personen##n')) : tr('Hinzufügen'))}
          </button>
        }
      >
        <p className="muted small">
          {file
            ? tr('Die neuen Personen sehen nur diese Datei. Dafür entsteht in „{0}“ der Ordner „{1}“, die Datei kommt hinein und nur er wird mit ihnen geteilt.', folder.name, file.name)
            : above
            ? tr('Die neuen Personen sehen nur „{0}“, nicht den Rest von „{1}“.', folder.name, aboveName)
            : share
            ? tr('Die neuen Personen sehen „{0}“ mit allem darin.', folder.name)
            : tr('„{0}“ wird mit allem darin auf den Server geladen und bleibt bei dir unter „Meine Ordner“. Die Personen sehen ihn unter „Geteilt mit dir“. Max. 50 MB pro Datei.', folder.name)}
        </p>
        {inner.length > 0 && (
          <p className="notice info">
            {tr('{0} bereits eigens geteilt – die neuen Personen sehen {1} mit.', inner.length === 1 ? tr('Ein Ordner darin ist') : tr('{0} Ordner darin sind', inner.length), inner.length === 1 ? tr('ihn') : tr('sie'))}
          </p>
        )}
        {addProblem ? <p className="notice warning">{addProblem}</p> : <UserPicker profiles={lib.profiles} exclude={exclude} selected={selected} onChange={setSelected} />}
        {err && <p className="notice critical">{err}</p>}
      </Sheet>
    );
  }

  // ---------- Personen ansehen ----------
  // Verlassen: dort, wo ich wirklich Mitglied bin. Habe ich über einen äußeren Ordner Zugriff, hilft nur, den zu verlassen.
  const meDirect = !!share && memberIds.includes(user.id) && !inherited.has(user.id);
  const viaShare = (() => {
    if (meDirect || amOwner) return undefined;
    for (let s = above, i = 0; s && i < 16; s = lib.parentShareOf(s.id), i++) if (lib.members.some((m) => m.shareId === s!.id && m.userId === user.id)) return s;
    return undefined;
  })();
  const aboveMember = !!viaShare;
  const viaName = viaShare ? lib.folders.find((f) => f.id === viaShare.rootId)?.name ?? '…' : '';
  const footer = busy ? (
    <button className="btn ghost grow" disabled>
      {busy}
    </button>
  ) : share && amOwner && onlyHere.length > 0 ? (
    <button
      className="btn ghost danger grow"
      disabled={!lib.online}
      onClick={async () => {
        const text = above
          ? tr('Teilen von „{0}“ beenden?\n\nDie nur hier hinzugefügten Personen sehen den Ordner dann nicht mehr. Die Personen von „{1}“ sehen ihn weiterhin.', folder.name, aboveName)
          : lib.sync.on
          ? tr('Teilen von „{0}“ beenden?\n\nDie anderen Personen sehen den Ordner dann nicht mehr. Für dich bleibt er auf allen deinen Geräten.', folder.name)
          : tr('Teilen von „{0}“ beenden?\n\nAlle Inhalte (auch die der anderen) werden auf dieses Gerät heruntergeladen und für alle anderen entfernt.', folder.name);
        if (!confirm(text)) return;
        if (await run(tr('Wird beendet …'), () => lib.stopSharing(share.id, (msg) => setBusy(msg)))) onClose();
      }}
    >
      {tr('Teilen beenden')}
    </button>
  ) : meDirect || aboveMember ? (
    <button
      className="btn ghost danger grow"
      disabled={!lib.online}
      onClick={async () => {
        const which = meDirect ? share! : viaShare!;
        const whichName = meDirect ? folder.name : viaName;
        if (!confirm(tr('„{0}“ verlassen? Du siehst den Ordner dann nicht mehr. Deine Einträge darin bleiben für die anderen erhalten.', whichName))) return;
        if (await run(tr('Wird verlassen …'), () => lib.leaveShare(which.id))) {
          onClose();
          afterBack(() => replace('#geteilt'));
        }
      }}
    >
      {tr('„{0}“ verlassen', meDirect ? folder.name : viaName)}
    </button>
  ) : undefined;

  const removeOnlyHere = (id: string) => {
    if (!share) return;
    const keeps = innerSharesWith(id);
    const text =
      tr('{0} aus „{1}“ entfernen?', lib.userName(id), folder.name) +
      (keeps.length ? tr('\n\n{0} wurde auch eigens zu {1} hinzugefügt und sieht {2} weiterhin.', lib.userName(id), keeps.map((n) => tr('„{0}“', n)).join(', '), keeps.length === 1 ? tr('diesen Ordner') : tr('diese Ordner')) : '');
    if (confirm(text)) run(tr('Wird entfernt …'), () => lib.removeMember(share.id, id));
  };
  /** Eigens geteilte Ordner darin, zu denen diese Person zusätzlich direkt hinzugefügt ist (behält dort Zugriff). */
  function innerSharesWith(personId: string) {
    return lib.shares
      .filter((s) => {
        if (s.id === share!.id || !lib.members.some((m) => m.shareId === s.id && m.userId === personId)) return false;
        for (let p = lib.parentShareOf(s.id), i = 0; p && i < 16; p = lib.parentShareOf(p.id), i++) if (p.id === share!.id) return true;
        return false;
      })
      .map((s) => lib.folders.find((f) => f.id === s.rootId)?.name ?? '…');
  }

  const nobody = fromAbove.length === 0 && onlyHere.length === 0;
  const shared = !nobody && !!(file ?? folder).shareId;
  const showAccess = shared && lib.canSetAccess(file ?? folder);
  // Wer die Rechte nicht einstellen darf, sieht nur, was er selbst darf.
  const showNote = shared && !showAccess;
  return (
    <Sheet
      title={tr('„{0}“ – Personen', name)}
      onClose={() => !busy && onClose()}
      pinned={showAccess ? <AccessPicker item={file ?? folder} /> : showNote ? <AccessNote item={file ?? folder} /> : undefined}
      footer={
        (amOwner && !busy) || footer ? (
          <div className="footer-stack">
            {amOwner && !busy && (
              <button className="btn primary" onClick={() => setAdding(true)} disabled={!canAdd} title={addProblem ?? undefined}>
                <Icon name="plus" size={18} />{' '}{tr('Personen hinzufügen')}
              </button>
            )}
            {footer}
          </div>
        ) : undefined
      }
    >
      <div className="people">
        <PersonRow id={ownerId} you={ownerId === user.id} label={tr('Besitzer')} />
      </div>

      {fromAbove.length > 0 && (
        <section className="people-group">
          <h3 className="people-group-title">
            <Icon name="folder" size={15} />{' '}{tr('Von „{0}“', aboveName)}
          </h3>
          <p className="muted small">
            {tr('{0} Das lässt sich hier nicht ändern{1}', file ? tr('Alle Personen dieses Ordners sehen die Datei.') : tr('Alle Personen von „{0}“ sehen diesen Ordner.', aboveName), amOwner ? tr(' – nur in „{0}“ selbst.', aboveRootName) : '.')}
          </p>
          <div className="people">
            {fromAbove.map((id) => (
              <PersonRow key={id} id={id} you={id === user.id} label={tr('Mitglied')} />
            ))}
          </div>
        </section>
      )}

      {onlyHere.length > 0 && (
        <section className="people-group">
          <h3 className="people-group-title">
            <Icon name="users" size={15} /> {above ? tr('Nur in diesem Ordner') : tr('Mitglieder')}
          </h3>
          {above && <p className="muted small">{tr('Diese Personen sehen nur „{0}“, nicht den Rest von „{1}“.', folder.name, aboveName)}</p>}
          {(
            <div className="people">
              {onlyHere.map((id) => (
                <PersonRow key={id} id={id} you={id === user.id} label={tr('Mitglied')}>
                  {amOwner && (
                    <button className="btn ghost small danger" disabled={!!busy || !lib.online} onClick={() => removeOnlyHere(id)}>
                      {tr('Entfernen')}
                    </button>
                  )}
                </PersonRow>
              ))}
            </div>
          )}
        </section>
      )}

      {nobody && <p className="muted small">{file ? tr('Nur du siehst diese Datei.') : tr('Noch mit niemandem geteilt – nur du siehst diesen Ordner.')}</p>}

      {amOwner && addProblem && <p className="muted small">{addProblem}</p>}
      {/* Ohne Rechte-Auswahl (die zeigt den Satz selbst): kurz sagen, was Mitglieder immer dürfen. */}
      {!nobody && !showAccess && !file && <p className="muted small">{MEMBERS_MAY}</p>}
      {!lib.online && <p className="notice warning">{tr('Offline – Änderungen sind gerade nicht möglich.')}</p>}
      {err && <p className="notice critical">{err}</p>}
    </Sheet>
  );
}

/** Eine Person in der Liste, rechts optional ein Knopf. */
function PersonRow({ id, label, you, children }: { id: string; label: string; you?: boolean; children?: React.ReactNode }) {
  const { userName } = useLibrary();
  return (
    <div className="person">
      <Avatar id={id} expand />
      <div className="card-main">
        <strong className="ellipsis">
          {userName(id)}
          {you && <span className="muted">{' '}{tr('(du)')}</span>}
        </strong>
        <span className="muted small">{label}</span>
      </div>
      {children}
    </div>
  );
}
