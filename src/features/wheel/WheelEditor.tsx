import { useRef, useState } from 'react';
import type { FileItem } from '../../domain/types';
import { TextLine } from '../../components/TextLine';
import { DescriptionField } from '../../components/DescriptionField';
import { Icon } from '../../components/Icon';
import { StudyScreen } from '../study/StudyScreen';
import { useDraft } from '../drafts/useDraft';
import { DraftNotices } from '../drafts/DraftNotice';
import type { Draft } from '../../storage/drafts';
import { useStudySave } from '../study/useStudySave';
import { DetailsButton } from '../study/DetailsButton';
import { WheelSpinner } from './WheelSpinner';
import {
  MAX_ENTRIES,
  MAX_WEIGHT,
  WHEEL_EXT,
  WHEEL_MIME,
  cleanWheel,
  emptyWheel,
  entriesToText,
  newEntry,
  slices,
  textToEntries,
  wheelBlob,
  type Wheel,
  type WheelEntry,
} from './wheel';
import { tr } from '../../i18n';

/**
 * Glücksrad anlegen/bearbeiten – als Datei (file/folderId) oder eingebettet in ein Text-Dokument (onDone).
 */
export function WheelEditor({
  file,
  folderId,
  initial,
  initialName,
  initialDescription,
  restore, onClose,
  onDone,
}: {
  file?: FileItem;
  folderId?: string;
  initial?: Wheel;
  /** Startname einer neuen Datei (z. B. von „Mit KI erstellen“) */
  initialName?: string;
  initialDescription?: string;
  restore?: Draft; onClose: () => void;
  onDone?: (w: Wheel) => void;
}) {
  const embedded = !!onDone;
  const [name, setName] = useState(initialName ?? file?.name ?? '');
  const [description, setDescription] = useState(initialDescription ?? file?.description ?? '');
  const [wheel, setWheel] = useState<Wheel>(() => (initial ? { ...initial, entries: initial.entries.length ? initial.entries : [newEntry()] } : emptyWheel()));
  const [mode, setMode] = useState<'list' | 'text'>('list');
  const [text, setText] = useState('');
  const start = useRef(JSON.stringify({ name, description, wheel }));
  const { save, busy, err, setErr } = useStudySave({ file, folderId, ext: WHEEL_EXT, mime: WHEEL_MIME, base: restore ? restore.base ?? null : undefined, askOverwrite: !!restore });
  const rows = useRef<HTMLDivElement>(null);

  const dirty = !!restore || JSON.stringify({ name, description, wheel }) !== start.current;
  const draft = useDraft({ kind: 'wheel', file, folderId, restore, dirty, snapshot: () => ({ name, description, data: wheel }) });
  const colors = new Map(slices(wheel.entries.filter((e) => e.label.trim())).map((s) => [s.entry.id, s.color]));
  const set = (patch: Partial<Wheel>) => setWheel((w) => ({ ...w, ...patch }));
  const setEntry = (id: string, patch: Partial<WheelEntry>) => set({ entries: wheel.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  const addEntry = () => {
    if (wheel.entries.length >= MAX_ENTRIES) return;
    set({ entries: [...wheel.entries, newEntry()] });
    setTimeout(() => rows.current?.querySelector<HTMLElement>('.chart-row:last-of-type textarea')?.focus(), 0);
  };
  const switchMode = (m: 'list' | 'text') => {
    if (m === mode) return;
    if (m === 'text') setText(entriesToText(wheel.entries.filter((e) => e.label.trim())));
    setMode(m);
  };

  const close = () => {
    if (dirty && !busy && !confirm(tr('Änderungen verwerfen?'))) return;
    draft.discard();
    onClose();
  };
  const submit = async () => {
    const w = cleanWheel(wheel);
    if (w.entries.length < 2) return setErr(tr('Gib mindestens zwei Einträge ein.'));
    if (embedded) return onDone!(w);
    if (!name.trim()) return setErr(tr('Gib dem Glücksrad einen Namen.'));
    if (await save(name, wheelBlob(w), description)) (draft.saved(), onClose());
  };

  return (
    <StudyScreen
      notice={<DraftNotices draft={draft} onClose={onClose} />}
      onLockClose={onClose}
      editing={file}
      title={embedded ? tr('Glücksrad im Dokument') : file ? tr('Glücksrad bearbeiten') : tr('Neues Glücksrad')}
      onClose={close}
      actions={
        
        <>
          {file && <DetailsButton file={file} onRenamed={setName} onDeleted={onClose} />}
          <button className="btn primary small" onClick={submit} disabled={busy}>
            {embedded ? tr('Übernehmen') : busy ? tr('Speichert …') : tr('Speichern')}
          </button>
        </>
      }
    >
      <div className="study-form chart-editor">
        {!embedded && (
          <div className="field">
            <div className="field-label">
              <span>{tr('Name')}</span>
            </div>
            <TextLine autoFocus={!file} value={name} onChange={setName} placeholder={tr('z. B. Wer stellt vor?')} maxLength={120} />
          </div>
        )}
        {!embedded && <DescriptionField value={description} onChange={setDescription} />}

        <div className="card chart-preview">
          <WheelSpinner wheel={wheel} />
        </div>

        <div className="card edit-card">
          <label className="field">
            <span className="field-label">
              <span>{tr('Überschrift')}</span>
              <span className="muted small">{tr('optional, steht über dem Rad')}</span>
            </span>
            <TextLine value={wheel.title} onChange={(title) => set({ title })} placeholder={tr('z. B. Nächstes Thema')} maxLength={200} />
          </label>

          <div className="field">
            <div className="field-label">
              <span>{tr('Einträge')}</span>
              <div className="segmented small-seg">
                <button type="button" className={mode === 'list' ? 'active' : ''} onClick={() => switchMode('list')}>
                  {tr('Liste')}
                </button>
                <button type="button" className={mode === 'text' ? 'active' : ''} onClick={() => switchMode('text')}>
                  {tr('Als Text')}
                </button>
              </div>
            </div>

            {mode === 'list' ? (
              <div className="chart-rows" ref={rows}>
                {wheel.entries.map((e, i) => (
                  <div key={e.id} className="chart-row">
                    <span className="chart-swatch" style={{ background: colors.get(e.id) ?? 'var(--border)' }} aria-hidden="true" />
                    <TextLine value={e.label} onChange={(label) => setEntry(e.id, { label })} placeholder={tr('Eintrag {0}', i + 1)} maxLength={80} onEnter={addEntry} enterKeyHint="next" />
                    <select
                      className="wheel-weight"
                      value={e.weight}
                      onChange={(ev) => setEntry(e.id, { weight: Number(ev.target.value) })}
                      aria-label={tr('Größe von Eintrag {0}', i + 1)}
                      title={tr('Größe des Feldes – größere Felder kommen öfter')}
                    >
                      {Array.from({ length: MAX_WEIGHT }, (_, k) => k + 1).map((n) => (
                        <option key={n} value={n}>
                          ×{n}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-label={tr('Eintrag {0} entfernen', i + 1)}
                      onClick={() => set({ entries: wheel.entries.length > 1 ? wheel.entries.filter((x) => x.id !== e.id) : [newEntry()] })}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                ))}
                {wheel.entries.length < MAX_ENTRIES && (
                  <button type="button" className="btn ghost small" onClick={addEntry}>
                    <Icon name="plus" size={16} />{' '}{tr('Eintrag')}
                  </button>
                )}
                <p className="muted small">{tr('×2, ×3 … macht ein Feld größer – es kommt entsprechend öfter.')}</p>
              </div>
            ) : (
              
              <>
                <textarea
                  rows={Math.max(5, Math.min(14, text.split('\n').length + 1))}
                  value={text}
                  onChange={(ev) => {
                    setText(ev.target.value);
                    set({ entries: textToEntries(ev.target.value, wheel.entries) });
                  }}
                  placeholder={tr('Anna\nBen\nClara ×2')}
                  spellCheck={false}
                />
                <p className="muted small">{tr('Ein Eintrag pro Zeile. „×2“ am Ende macht das Feld doppelt so groß.')}</p>
              </>
            )}
          </div>

          <div className="toggle-row small-toggle">
            <span>
              {tr('Gezogene entfernen')}
              <span className="muted small block">{tr('Was gezogen wurde, ist beim nächsten Drehen nicht mehr dabei – bis „Zurücksetzen“.')}</span>
            </span>
            <input type="checkbox" className="switch" checked={wheel.removePicked} onChange={(ev) => set({ removePicked: ev.target.checked })} />
          </div>
        </div>
        {err && <p className="notice critical">{err}</p>}
      </div>
    </StudyScreen>
  );
}
