import { useRef, useState } from 'react';
import type { FileItem } from '../../domain/types';
import { TextLine } from '../../components/TextLine';
import { DescriptionField } from '../../components/DescriptionField';
import { Icon } from '../../components/Icon';
import { MathText } from '../../components/MathText';
import { StudyScreen } from '../study/StudyScreen';
import { useDraft } from '../drafts/useDraft';
import { DraftNotices } from '../drafts/DraftNotice';
import type { Draft } from '../../storage/drafts';
import { useStudySave } from '../study/useStudySave';
import { DetailsButton } from '../study/DetailsButton';
import { emptyGaps, GAPS_EXT, GAPS_MIME, gapsBlob, gapsOf, MAX_DISTRACTORS, MAX_TEXT, segments, type GapsDoc } from './gaps';
import { tr } from '../../i18n';

/** Lückentext anlegen/bearbeiten: Text schreiben, Wörter markieren und zu Lücken machen. */
export function GapsEditor({
  file,
  folderId,
  initial,
  initialName,
  initialDescription,
  restore, onClose,
}: {
  file?: FileItem;
  folderId?: string;
  initial?: GapsDoc;
  initialName?: string;
  initialDescription?: string;
  restore?: Draft; onClose: () => void;
}) {
  const [name, setName] = useState(initialName ?? file?.name ?? '');
  const [description, setDescription] = useState(initialDescription ?? file?.description ?? '');
  const [doc, setDoc] = useState<GapsDoc>(() => initial ?? emptyGaps());
  const [distractorText, setDistractorText] = useState(() => (initial?.distractors ?? []).join('\n'));
  const start = useRef(JSON.stringify({ name, description, doc }));
  const area = useRef<HTMLTextAreaElement>(null);
  const { save, busy, err, setErr } = useStudySave({ file, folderId, ext: GAPS_EXT, mime: GAPS_MIME, base: restore ? restore.base ?? null : undefined, askOverwrite: !!restore });

  const set = (patch: Partial<GapsDoc>) => setDoc((d) => ({ ...d, ...patch }));
  const gaps = gapsOf(doc.text);
  const distractors = distractorText
    .split('\n')
    .map((d) => d.trim())
    .filter(Boolean)
    .slice(0, MAX_DISTRACTORS);
  const current = { ...doc, distractors };
  const dirty = !!restore || JSON.stringify({ name, description, doc: current }) !== start.current;
  const draft = useDraft({ kind: 'gaps', file, folderId, restore, dirty, snapshot: () => ({ name, description, data: current }) });

  /** Markierten Text zur Lücke machen (bzw. leere Lücke einfügen). */
  const makeGap = () => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b, value } = el;
    let sel = value.slice(a, b);
    // Leerzeichen am Rand der Markierung bleiben außerhalb der Lücke
    const lead = sel.match(/^\s*/)?.[0] ?? '';
    const trail = sel.match(/\s*$/)?.[0] ?? '';
    sel = sel.trim();
    const insert = sel ? `${lead}[[${sel}]]${trail}` : '[[]]';
    const next = value.slice(0, a) + insert + value.slice(b);
    set({ text: next.slice(0, MAX_TEXT) });
    requestAnimationFrame(() => {
      el.focus();
      const caret = sel ? a + insert.length : a + 2;
      el.setSelectionRange(caret, caret);
    });
  };

  const close = () => {
    if (dirty && !busy && !confirm(tr('Änderungen verwerfen?'))) return;
    draft.discard();
    onClose();
  };
  const submit = async () => {
    if (!name.trim()) return setErr(tr('Gib dem Lückentext einen Namen.'));
    if (!doc.text.trim()) return setErr(tr('Schreib zuerst einen Text.'));
    if (!gaps.length) return setErr(tr('Mach mindestens ein Wort zur Lücke: markieren und auf „Lücke“ tippen.'));
    if (await save(name, gapsBlob(current), description)) (draft.saved(), onClose());
  };

  return (
    <StudyScreen
      notice={<DraftNotices draft={draft} onClose={onClose} />}
      onLockClose={onClose}
      editing={file}
      title={file ? tr('Lückentext bearbeiten') : tr('Neuer Lückentext')}
      subtitle={`${gaps.length} ${gaps.length === 1 ? tr('Lücke##1') : tr('Lücken##n')}`}
      onClose={close}
      actions={
        
        <>
          {file && <DetailsButton file={file} onRenamed={setName} onDeleted={onClose} />}
          <button className="btn primary small" onClick={submit} disabled={busy}>
            {busy ? tr('Speichert …') : tr('Speichern')}
          </button>
        </>
      }
    >
      <div className="study-form">
        <div className="field">
          <div className="field-label">
            <span>{tr('Name')}</span>
          </div>
          <TextLine autoFocus={!file && !initial} value={name} onChange={setName} placeholder={tr('z. B. Zellteilung')} maxLength={120} enterKeyHint="next" onEnter={() => area.current?.focus()} />
        </div>
        <DescriptionField value={description} onChange={setDescription} />

        <div className="card edit-card">
          <div className="field">
            <div className="field-label">
              <span>{tr('Text')}</span>
              <button type="button" className="btn ghost small" onMouseDown={(e) => e.preventDefault()} onClick={makeGap}>
                <Icon name="gaps" size={16} />{' '}{tr('Lücke')}
              </button>
            </div>
            <textarea
              ref={area}
              rows={8}
              value={doc.text}
              maxLength={MAX_TEXT}
              onChange={(e) => set({ text: e.target.value })}
              placeholder={tr('z. B. Die [[Mitose]] besteht aus vier Phasen: [[Prophase]], Metaphase, Anaphase und Telophase.')}
            />
            <p className="muted small">
              {tr('Wort markieren und auf „Lücke“ tippen – oder selbst in doppelte eckige Klammern schreiben:')}{' '}<code>{tr('[[Mitose]]')}</code>{tr('. Mehrere richtige Antworten mit')}{' '}<code>|</code>{' '}{tr('trennen:')}{' '}<code>{tr('[[Prophase|Vorphase]]')}</code>{tr('. Formeln wie sonst mit')}{' '}<code>$…$</code>.
            </p>
          </div>

          {doc.text.trim() && (
            <div className="field">
              <div className="field-label">
                <span>{tr('Vorschau')}</span>
              </div>
              <div className="gaps-preview pre-wrap">
                {segments(doc.text).map((s, i) =>
                  s.kind === 'text' ? (
                    <MathText key={i} text={s.text} />
                  ) : (
                    <span key={i} className="gap-mark">
                      {s.answers.join(' / ')}
                    </span>
                  ),
                )}
              </div>
            </div>
          )}
        </div>

        <div className="card edit-card">
          <label className="field">
            <span className="field-label">
              <span>{tr('Ablenkwörter')}</span>
              <span className="muted small">{tr('optional, eines pro Zeile')}</span>
            </span>
            <textarea rows={3} value={distractorText} onChange={(e) => setDistractorText(e.target.value)} placeholder={tr('z. B.\nMeiose\nInterphase')} />
            <span className="muted small">
              {tr('Zusätzliche falsche Wörter für „Wörter einsetzen“ – damit man das letzte Wort nicht einfach durch Ausschließen findet.')}
            </span>
          </label>

          <div className="field">
            <div className="field-label">
              <span>{tr('Vorgeschlagener Lernmodus')}</span>
            </div>
            <div className="segmented">
              <button type="button" className={doc.mode === 'drag' ? 'on' : ''} onClick={() => set({ mode: 'drag' })}>
                {tr('Wörter einsetzen')}
              </button>
              <button type="button" className={doc.mode === 'type' ? 'on' : ''} onClick={() => set({ mode: 'type' })}>
                {tr('Selbst schreiben')}
              </button>
            </div>
            <span className="muted small">{tr('Beim Lernen kann man trotzdem jedes Mal wählen.')}</span>
          </div>

          <div className="input-row">
            <span className="grow">
              {tr('Kleine Tippfehler erlauben')}
              <span className="muted small block">{tr('Beim Selbst-Schreiben zählt z. B. „Mitoes“ statt „Mitose“ noch als richtig. Groß-/Kleinschreibung zählt nie.')}</span>
            </span>
            <input type="checkbox" className="switch" checked={doc.typos} onChange={(e) => set({ typos: e.target.checked })} />
          </div>
        </div>

        {err && <p className="notice critical">{err}</p>}
      </div>
    </StudyScreen>
  );
}
