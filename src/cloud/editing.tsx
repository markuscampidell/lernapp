// Wer bearbeitet gerade eine geteilte Datei? Über Supabase Realtime "Presence" (nichts wird gespeichert).
import { useEffect, useState } from 'react';

import { newId } from '../lib/id';
import { useAuth } from './auth';
import { supabase } from './supabase';
import { tr } from '../i18n';

export interface Editor {
  key: string;
  userId: string;
  username: string;
  /** Seit wann (ms) diese Person die Datei im Editor offen hat. */
  since: number;
  /** Dasselbe Konto in einem anderen Fenster/auf einem anderen Gerät. */
  self: boolean;
}

// Eine Kennung pro Fenster: so fällt auch dasselbe Konto in zwei Fenstern auf.
const TAB = newId();

/** Was gerade bearbeitet wird: der Inhalt einer Datei oder die Details (Name, Beschreibung, Ort, Rechte) einer Datei/eines Ordners. */
export type EditScope = 'edit' | 'details';

/**
 * Meldet, dass ich diesen geteilten Eintrag gerade bearbeite, und liefert alle anderen, die ihn auch bearbeiten.
 * `mine` = Zeitpunkt, seit dem ich ihn offen habe (zum Vergleich, wer zuerst da war).
 * active = false: nichts melden (z. B. wenn ich den Eintrag nur ansehen darf).
 */
export function useEditors(item?: { id: string; shareId?: string } | null, scope: EditScope = 'edit', active = true): { others: Editor[]; mine: number } {
  const { user } = useAuth();
  const [others, setOthers] = useState<Editor[]>([]);
  const [mine] = useState(() => Date.now());
  const itemId = item?.shareId && active ? item.id : null;

  useEffect(() => {
    if (!itemId || !user || !supabase) return;
    const client = supabase;
    const channel = client.channel(`${scope}-${itemId}`, { config: { presence: { key: TAB } } });
    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState<{ userId: string; username: string; since: number }>();
      const list: Editor[] = [];
      for (const [key, metas] of Object.entries(state)) {
        if (key === TAB) continue;
        const m = metas[0];
        if (!m) continue;
        list.push({ key, userId: m.userId, username: m.username, since: Number(m.since) || 0, self: m.userId === user.id });
      }
      list.sort((a, b) => a.since - b.since);
      setOthers(list);
    });
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') channel.track({ userId: user.id, username: user.username, since: mine }).catch(() => {});
    });
    return () => {
      setOthers([]);
      channel.untrack().catch(() => {});
      client.removeChannel(channel);
    };
  }, [itemId, scope, user, mine]);

  return { others, mine };
}

export const editorName = (e: Editor) => (e.self ? tr('Du (in einem anderen Fenster oder auf einem anderen Gerät)') : e.username || tr('Jemand'));

/** "Anna", "Anna und Ben", "Anna, Ben und Cem" */
export function namesOf(list: Editor[]): string {
  const names = [...new Set(list.map(editorName))];
  return names.length <= 1 ? names[0] ?? '' : tr('{0} und {1}', names.slice(0, -1).join(', '), names[names.length - 1]);
}

const verb = (list: Editor[]) => (list.length === 1 && !list[0].self ? tr('bearbeitet') : list.length === 1 ? tr('bearbeitest') : tr('bearbeiten'));

/** Hinweis-Zeile für Bearbeiten-Ansichten (nicht blockierend). */
export function EditingNotice({ others }: { others: Editor[] }) {
  if (!others.length) return null;
  return (
    <p className="notice warning" role="status">
      {tr('⚠️ {0} {1} diese Datei gerade auch. Wenn ihr beide speichert, überschreibt der eine die Änderungen des anderen.', namesOf(others), verb(others))}
    </p>
  );
}

/** Sperre beim Öffnen, wenn schon jemand anderes die Datei bearbeitet. Bearbeiten ist erst nach erneutem Öffnen möglich. */
export function EditingLock({ others, onClose }: { others: Editor[]; onClose: () => void }) {
  const done = others.length === 0;
  return (
    <div className="edit-lock" role="alertdialog" aria-modal="true" aria-label={tr('Datei wird gerade bearbeitet')}>
      <div className="card edit-lock-card">
        <strong>{done ? tr('✅ Bearbeitung beendet') : tr('⚠️ Wird gerade bearbeitet')}</strong>
        {done ? (
          <p>{tr('Die andere Person ist fertig. Schließe den Editor und öffne die Datei neu, damit du die neueste Version bearbeitest.')}</p>
        ) : (
          
          <>
            <p>
              {tr('{0} {1} diese Datei gerade. Damit keine Änderungen verloren gehen, kann sie nur eine Person gleichzeitig bearbeiten.', namesOf(others), verb(others))}
            </p>
            <p className="muted small">{tr('Du kannst sie bearbeiten, sobald die andere Bearbeitung beendet ist.')}</p>
          </>
        )}
        <button className="btn primary" onClick={onClose}>
          {tr('Schließen')}
        </button>
      </div>
    </div>
  );
}

/**
 * Details (Name, Beschreibung, Ort, Rechte) eines geteilten Eintrags: Wer später dazukommt, kann sie nur ansehen.
 * Einmal gesperrt, bleibt gesperrt – die angezeigten Werte sind evtl. veraltet, also neu öffnen.
 */
export function useDetailsLock(item: { id: string; shareId?: string } | null | undefined, canEdit: boolean) {
  const { others, mine } = useEditors(item, 'details', canEdit);
  const earlier = others.filter((o) => o.since <= mine);
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    if (earlier.length > 0) setLocked(true);
  }, [earlier.length]);
  return { locked, earlier, later: others.filter((o) => o.since > mine) };
}

/** Hinweis im Details-Blatt: gesperrt (jemand war zuerst da) oder jemand anderes hat sie gerade auch geöffnet. */
export function DetailsLockNotice({ locked, earlier, later, noun }: { locked: boolean; earlier: Editor[]; later: Editor[]; noun: string }) {
  if (locked) {
    return earlier.length ? (
      <p className="notice warning" role="status">
        {tr('⚠️ {0} {1} die Details {2} gerade. Damit keine Änderungen verloren gehen, kann sie nur eine Person gleichzeitig bearbeiten – du kannst sie im Moment nur ansehen.', namesOf(earlier), verb(earlier), noun)}
      </p>
    ) : (
      <p className="notice info" role="status">
        {tr('✅ Die andere Bearbeitung ist beendet. Schließe die Details und öffne sie neu, um die neueste Version zu bearbeiten.')}
      </p>
    );
  }
  if (!later.length) return null;
  return (
    <p className="notice info" role="status">
      {tr('{0} {1} die Details {2} gerade auch bearbeiten und {3}, bis du fertig bist.', namesOf(later), later.length === 1 && !later[0].self ? tr('möchte') : later.length === 1 ? tr('möchtest') : tr('möchten'), noun, later.length === 1 && later[0].self ? tr('wartest') : later.length === 1 ? tr('wartet') : tr('warten'))}
    </p>
  );
}
