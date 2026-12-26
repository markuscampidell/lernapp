import { useState } from 'react';
import type { Access, FileItem, Folder } from '../../domain/types';
import { useLibrary } from '../../state/Library';
import { tr } from '../../i18n';

export const ACCESS_LABEL: Record<Access, string> = {
  read: tr('Nur lesen'),
  edit: tr('Lesen und bearbeiten'),
  delete: tr('Lesen, bearbeiten und löschen'),
};
const FOLDER_LEVELS: Access[] = ['read', 'edit', 'delete'];
/** Dateien: nur lesen oder bearbeiten – ob andere sie löschen dürfen, regelt der Ordner. */
const FILE_LEVELS: Access[] = ['read', 'edit'];
/** Was Mitglieder immer dürfen (unabhängig von der Einstellung). */
export const MEMBERS_MAY = tr('Alle Mitglieder dürfen Neues hinzufügen und ihre eigenen Einträge bearbeiten und löschen.');

/**
 * Was andere Mitglieder mit einem geteilten Ordner bzw. einer geteilten Datei tun dürfen (in „Personen“).
 * Einstellen dürfen der Besitzer (alles) und Mitglieder (nur bei dem, was sie selbst erstellt haben) – jede Stufe, strenger oder lockerer.
 * Die Stufe des Ordners darüber ist „wie der Ordner“ (value null = erben). Speichert sofort beim Antippen.
 */
export function AccessPicker({ item: given }: { item: Folder | FileItem }) {
  const { canSetAccess, inheritedAccessOf, inheritsFromFolder, isRoot, parentShareOf, setAccess, online, files, folders } = useLibrary();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Gerade angetippte Stufe – sofort als ausgewählt zeigen, bis gespeichert ist.
  const [pending, setPending] = useState<Access | null>(null);
  // Immer den aktuellen Stand aus der Bibliothek nehmen (das übergebene Objekt ist eine Momentaufnahme vom Öffnen).
  const item: Folder | FileItem =
    ('folderId' in given ? files.find((f) => f.id === given.id) : folders.find((f) => f.id === given.id)) ?? given;
  if (!canSetAccess(item)) return null;

  const isFolder = !('folderId' in item);
  // Ganz oben (nicht in einem anderen geteilten Ordner): nichts darüber – Standard ist „Nur lesen“.
  const top = isFolder && isRoot(item as Folder) && !parentShareOf(item.shareId);
  const inherited: Access = top ? 'read' : inheritedAccessOf(item);
  const saved: Access = !isFolder && item.access === 'delete' ? 'edit' : item.access ?? inherited;
  const current: Access = pending ?? saved;
  const levels = isFolder ? FOLDER_LEVELS : FILE_LEVELS;
  // Nur wenn der Ordner darüber von derselben Person stammt, übernimmt der Eintrag dessen Einstellung.
  const fromFolder = !top && inheritsFromFolder(item);
  const hint = top ? '' : fromFolder ? tr(' (wie der Ordner)') : tr(' (Standard)');

  const pick = async (l: Access) => {
    const next = l === inherited ? null : l;
    if (next === (item.access ?? null)) return;
    setBusy(true);
    setErr(null);
    setPending(l);
    try {
      await setAccess(item, next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Speichern fehlgeschlagen.'));
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  return (
    <section className="people-group">
      <h3 className="people-group-title">{tr('Mitglieder dürfen')}</h3>
      <div className="access-options" role="radiogroup">
        {levels.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={current === l}
            className={`access-option${current === l ? ' on' : ''}`}
            onClick={() => pick(l)}
            disabled={!online || busy}
          >
            <span className="radio-dot" aria-hidden="true" />
            <span className="access-text">
              <span>
                {ACCESS_LABEL[l]}
                {l === inherited && hint && <span className="muted">{hint}</span>}
              </span>
            </span>
          </button>
        ))}
      </div>
      {isFolder && <p className="muted small">{MEMBERS_MAY}</p>}
      {err && <p className="notice critical">{err}</p>}
    </section>
  );
}

/** Für alle, die die Rechte nicht einstellen dürfen: nur ein Satz, was sie selbst dürfen. */
export function AccessNote({ item }: { item: Folder | FileItem }) {
  const { accessOf, othersMayDelete, isRoot } = useLibrary();
  const isFolder = !('folderId' in item);
  const what = isFolder ? (isRoot(item as Folder) ? tr('den Inhalt dieses Ordners') : tr('diesen Ordner')) : tr('diese Datei');
  const a = accessOf(item);
  const text =
    a === 'read' ? tr('Du darfst {0} nur lesen.', what) : othersMayDelete(item) ? tr('Du darfst {0} lesen, bearbeiten und löschen.', what) : tr('Du darfst {0} lesen und bearbeiten.', what);
  return (
    <section className="people-group">
      <h3 className="people-group-title">{tr('Deine Rechte')}</h3>
      <p className="muted">{text}</p>
    </section>
  );
}
