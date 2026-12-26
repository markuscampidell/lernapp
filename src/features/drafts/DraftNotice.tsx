import { deleteDraft, type Draft } from '../../storage/drafts';
import { afterBack } from '../../lib/router';
import { openDraft } from './DraftHost';
import { LOCALE, tr } from '../../i18n';

/** Im Editor nach dem Wiederherstellen: „Ungespeicherte Änderungen wiederhergestellt“ – Speichern (oben) oder Verwerfen. */
export function DraftNotice({ onDiscard }: { onDiscard: () => void }) {
  return (
    <div className="notice info draft-notice" role="status">
      <span className="grow">{tr('Ungespeicherte Änderungen wiederhergestellt – Speichern oder Verwerfen.')}</span>
      <button
        className="btn ghost small danger"
        onClick={() => confirm(tr('Deine wiederhergestellten Änderungen verwerfen? Das kann nicht rückgängig gemacht werden.')) && onDiscard()}
      >
        {tr('Verwerfen')}
      </button>
    </div>
  );
}

const when = (t: number) => {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  return today ? tr('heute um {0}', time) : tr('am {0} um {1}', d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'numeric' }), time);
};

/**
 * Hinweise oben im Editor:
 * - automatisch wiederhergestellt (nach Neuladen/Absturz) → Verwerfen
 * - normal geöffnet, aber es warten noch ungespeicherte Änderungen von früher → diese laden oder verwerfen
 */
export function DraftNotices({
  draft,
  onClose,
}: {
  draft: { restored: boolean; chosen: boolean; waiting?: Draft; discard: () => void; isDirty: () => boolean };
  onClose: () => void;
}) {
  // Selbst gewählt: man weiß, dass es die eigenen Änderungen sind – kein Hinweis.
  if (draft.restored && draft.chosen) return null;
  if (draft.restored) return <DraftNotice onDiscard={() => (draft.discard(), onClose())} />;
  const w = draft.waiting;
  if (!w) return null;
  return (
    <div className="notice warning draft-bar" role="status">
      <span className="grow">{tr('Du hast hier noch ungespeicherte Änderungen von {0}.', when(w.savedAt))}</span>
      <button
        className="btn primary small"
        onClick={() => {
          if (draft.isDirty() && !confirm(tr('Deine Änderungen in diesem Editor gehen dabei verloren. Trotzdem die älteren laden?'))) return;
          onClose();
          afterBack(() => openDraft(w));
        }}
      >
        {tr('Laden')}
      </button>
      <button
        className="btn ghost small danger"
        onClick={() => confirm(tr('Die älteren Änderungen verwerfen? Das kann nicht rückgängig gemacht werden.')) && void deleteDraft(w.key)}
      >
        {tr('Verwerfen')}
      </button>
    </div>
  );
}
