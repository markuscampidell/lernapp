import { useEffect, useMemo, useRef, useState } from 'react';
import type { FileItem } from '../../domain/types';
import { SHARED_ROOT } from '../../domain/types';
import { childFolders, filesIn, pathOf, scopeOf, subtreeIds } from '../../domain/tree';
import { useLibrary } from '../../state/Library';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/Icon';
import { FileThumb, FolderThumb } from '../../components/Thumbs';
import { EmptyState } from '../../components/EmptyState';
import { downloadBlob, fullName, isTouchDevice } from '../../lib/files';
import { CHART_TYPES } from '../charts/chart';
import { attachmentsOf, prepareMaterial, routeGuess, type Material } from './materials';
import { buildPrompt, DEFAULT_SETTINGS, kindInfo, KINDS, parseAnswer, type AiKind, type AiResult, type AiSettings, type Parsed } from './recipes';
import { LOCALE, tr } from '../../i18n';

// Eingaben überleben das Wechseln zur KI-App (auf Handys wird die App dabei manchmal neu geladen).
// Ein unfertiger Entwurf gilt nur ein paar Stunden; nach „Im Editor öffnen“ wird er geleert.
// Einstellungen wie Art, Quelle, Sprache und Anzahl bleiben dagegen als Vorgabe für das nächste Mal.
const DRAFT_KEY = 'lernapp-ai-draft';
const DRAFT_TTL = 2 * 60 * 60 * 1000;
interface Draft {
  settings: AiSettings;
  ids: string[];
  answer: string;
  savedAt?: number;
}
/** Nur die Vorgaben behalten – Wunsch, Materialien und Antwort leeren. */
const keepPreferences = (s: AiSettings): AiSettings => ({ ...s, wish: '' });
function loadDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
    if (!d || typeof d !== 'object') return null;
    const old = (d.settings ?? {}) as Partial<AiSettings> & { topic?: string; extra?: string; level?: string };
    const { topic, extra, level, ...rest } = old;
    void level;
    const settings: AiSettings = { ...DEFAULT_SETTINGS, ...rest };
    if (!('source' in old)) {
      // Entwurf von vor der Umstellung: Anzahlen gab es damals immer – jetzt entscheidet standardmäßig die KI.
      settings.count = null;
      settings.answers = null;
      settings.wish = [topic, extra].map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean).join('\n');
    }
    if (!d.savedAt || Date.now() - d.savedAt > DRAFT_TTL) return { settings: keepPreferences(settings), ids: [], answer: '' };
    return { settings, ids: Array.isArray(d.ids) ? d.ids : [], answer: typeof d.answer === 'string' ? d.answer : '' };
  } catch {
    return null;
  }
}
function saveDraft(d: Draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, savedAt: Date.now() }));
  } catch {
    /* privater Modus o. Ä. – dann eben ohne Entwurf */
  }
}

const LONG_PROMPT = 120_000;
const HUGE_PROMPT = 400_000;

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={String(o.id)} type="button" className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Part({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="ai-step">
      <h3 className="ai-part-title">
        {title}
        {hint && <span className="muted small"> {hint}</span>}
      </h3>
      {children}
    </section>
  );
}

/** „Mit KI erstellen“: Prompt bauen, Materialien mitgeben, Antwort einlesen. */
export function AiSheet({ folderId, onResult, onClose }: { folderId: string; onResult: (r: AiResult) => void; onClose: () => void }) {
  const { files } = useLibrary();
  const initial = useRef(loadDraft()).current;
  const [restored, setRestored] = useState(!!initial && (initial.ids.length > 0 || !!initial.answer || !!initial.settings.wish.trim()));
  const [s, setS] = useState<AiSettings>(initial?.settings ?? DEFAULT_SETTINGS);
  const [ids, setIds] = useState<string[]>(initial?.ids ?? []);
  const [answer, setAnswer] = useState(initial?.answer ?? '');
  const [mats, setMats] = useState<Map<string, Material>>(new Map());
  const [picking, setPicking] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);

  const set = (patch: Partial<AiSettings>) => setS((old) => ({ ...old, ...patch }));
  const info = kindInfo(s.kind);

  const finished = useRef(false);
  useEffect(() => {
    if (!finished.current) saveDraft({ settings: s, ids, answer });
  }, [s, ids, answer]);

  const openResult = (r: AiResult) => {
    // Fertig: Beim nächsten Mal frisch anfangen, aber mit denselben Einstellungen.
    finished.current = true;
    saveDraft({ settings: keepPreferences(s), ids: [], answer: '' });
    onResult(r);
  };

  // Ausgewählte Dateien laden und auslesen (jede nur einmal).
  const selected = useMemo(() => ids.map((id) => files.find((f) => f.id === id)).filter((f): f is FileItem => !!f), [ids, files]);
  useEffect(() => {
    let alive = true;
    for (const f of selected) {
      if (mats.has(f.id)) continue;
      setMats((m) => new Map(m).set(f.id, { file: f, status: 'loading', route: routeGuess(f).route }));
      prepareMaterial(f)
        .catch((): Material => ({ file: f, status: 'error', route: 'skip', note: tr('Konnte nicht gelesen werden') }))
        .then((m) => alive && setMats((old) => new Map(old).set(f.id, m)));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  // PDFs mit Text, die zusätzlich als Datei angehängt werden sollen (damit die KI auch Zeichnungen sieht)
  const [attachPdf, setAttachPdf] = useState<Set<string>>(new Set());
  const list = useMemo(
    () =>
      selected
        .map((f) => mats.get(f.id))
        .filter((m): m is Material => !!m)
        .map((m) => (attachPdf.has(m.file.id) ? { ...m, attachOriginal: true } : m)),
    [selected, mats, attachPdf],
  );
  const loading = list.some((m) => m.status === 'loading') || list.length < selected.length;
  const asText = list.filter((m) => m.status === 'ready' && m.route === 'text');
  const attachments = useMemo(() => list.flatMap(attachmentsOf), [list]);
  const prompt = useMemo(() => buildPrompt(s, list), [s, list]);
  const hasMaterials = asText.length > 0 || attachments.length > 0 || loading;
  // „Nur aus meinen Unterlagen“ geht nur mit Materialien; sonst muss wenigstens der Wunsch sagen, worum es geht.
  const needsMaterials = s.source === 'materials' && !hasMaterials;
  const needsWish = s.source === 'open' && !hasMaterials && !s.wish.trim();
  const hasSource = !needsMaterials && !needsWish;

  const parsed = useMemo((): { ok: Parsed } | { err: string } | null => {
    if (!answer.trim()) return null;
    try {
      return { ok: parseAnswer(answer, s) };
    } catch (e) {
      return { err: e instanceof Error ? e.message : tr('Die Antwort konnte nicht gelesen werden.') };
    }
  }, [answer, s]);

  const flash = (msg: string) => {
    setCopied(msg);
    setActionErr(null);
    window.setTimeout(() => setCopied((c) => (c === msg ? null : c)), 4000);
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      flash(tr('Prompt kopiert – jetzt in der KI einfügen.'));
    } catch {
      // Ältere Browser: über ein unsichtbares Textfeld kopieren
      const ta = document.createElement('textarea');
      ta.value = prompt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) flash(tr('Prompt kopiert – jetzt in der KI einfügen.'));
      else {
        setShowPrompt(true);
        setActionErr(tr('Kopieren hat nicht geklappt. Öffne unten „Prompt ansehen“, markiere alles und kopiere es selbst.'));
      }
    }
  };

  const fileList = attachments;
  // Teilen nur auf Handys/Tablets – am PC führt das Teilen-Menü kaum zu einer KI, dort sind Herunterladen/Kopieren besser.
  const canShareFiles = isTouchDevice && typeof navigator.canShare === 'function' && fileList.length > 0 && (() => {
    try {
      return navigator.canShare({ files: fileList });
    } catch {
      return false;
    }
  })();
  const shareFiles = async () => {
    try {
      await navigator.share({ files: fileList, title: tr('Materialien für die KI') });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setActionErr(tr('Teilen hat nicht geklappt – lade die Dateien stattdessen herunter.'));
    }
  };
  // Handy: Prompt und Dateien in einem Rutsch teilen. Nicht jede KI-App übernimmt dabei den Text –
  // deshalb liegt der Prompt vorher zusätzlich in der Zwischenablage.
  const SHARE_TEXT_MAX = 50_000;
  const shareAll = async () => {
    let onClipboard = false;
    try {
      await navigator.clipboard.writeText(prompt);
      onClipboard = true;
    } catch {
      /* dann eben nur teilen */
    }
    const withText = prompt.length <= SHARE_TEXT_MAX;
    try {
      const data: ShareData = { files: fileList, ...(withText ? { text: prompt } : {}) };
      await navigator.share(navigator.canShare?.(data) ? data : { files: fileList });
      flash(
        onClipboard
          ? withText
            ? tr('Geteilt. Steht der Prompt in der KI nicht im Eingabefeld? Er ist schon kopiert – lange tippen → „Einfügen“.')
            : tr('Dateien geteilt. Der Prompt ist zu lang zum Mitschicken und liegt in der Zwischenablage – in der KI lange tippen → „Einfügen“.')
          : tr('Geteilt. Falls der Prompt fehlt: „Prompt kopieren“ und in der KI einfügen.'),
      );
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setActionErr(tr('Teilen hat nicht geklappt – nimm „Prompt kopieren“ und „Dateien herunterladen“.'));
    }
  };
  const downloadFiles = async () => {
    for (const f of fileList) {
      downloadBlob(f, f.name);
      await new Promise((r) => window.setTimeout(r, 450));
    }
    flash(fileList.length === 1 ? tr('Datei heruntergeladen.') : tr('{0} Dateien heruntergeladen.', fileList.length));
  };
  const canSharePrompt = isTouchDevice && typeof navigator.share === 'function' && prompt.length < 60_000;

  // Am PC: Bilder einzeln in die Zwischenablage kopieren und in der KI mit Strg+V einfügen.
  const canCopyImages = !isTouchDevice && typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const copyImage = async (f: File) => {
    try {
      // Browser erlauben in der Zwischenablage nur PNG.
      let png: Blob = f;
      if (f.type !== 'image/png') {
        const bmp = await createImageBitmap(f);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d')!.drawImage(bmp, 0, 0);
        bmp.close();
        png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      setCopiedFile(f.name);
      setActionErr(null);
    } catch {
      setActionErr(tr('Das Bild konnte nicht kopiert werden – lade es stattdessen herunter.'));
    }
  };
  const sharePrompt = async () => {
    try {
      await navigator.share({ text: prompt });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setActionErr(tr('Teilen hat nicht geklappt – nimm „Prompt kopieren“.'));
    }
  };

  const canReadClipboard = typeof navigator.clipboard?.readText === 'function';
  const pasteAnswer = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) setActionErr(tr('Die Zwischenablage ist leer. Kopiere zuerst die Antwort der KI.'));
      else {
        setAnswer(t);
        setActionErr(null);
      }
    } catch {
      setActionErr(tr('Die App darf die Zwischenablage nicht lesen. Tippe lange ins Feld unten und wähle „Einfügen“.'));
    }
  };

  // Andere Art gewählt: Alles Eingegebene gehört zur alten Art und wird geleert.
  const [cleared, setCleared] = useState(false);
  const switchKind = (kind: AiKind) => {
    const had = !!(s.wish.trim() || ids.length || answer.trim());
    set({ kind, count: null, wish: '' });
    setIds([]);
    setAnswer('');
    setRestored(false);
    setCleared(had);
  };

  const reset = () => {
    setS({ ...DEFAULT_SETTINGS, source: s.source });
    setIds([]);
    setAnswer('');
    setRestored(false);
  };

  const ok = parsed && 'ok' in parsed ? parsed.ok : null;

  return (
    <Sheet
      title={tr('Mit KI erstellen')}
      onClose={onClose}
      footer={
        <button className="btn primary grow" disabled={!ok} onClick={() => ok && openResult(ok.result)}>
          {ok ? tr('{0} im Editor öffnen', info.label) : tr('Erst die Antwort der KI einfügen')}
        </button>
      }
    >
      <div className="ai-sheet stack">
        <div className="notice info ai-intro">
          <Icon name="sparkle" size={18} />
          <span className="grow">
            {tr('Die App schreibt einen genauen Auftrag („Prompt“) für eine KI wie ChatGPT, Claude oder Gemini. Du gibst ihn dort ein, kopierst die Antwort zurück – und die App macht daraus fertige Karteikarten, ein Quiz usw. Du brauchst nur Zugang zu irgendeiner KI, kein extra Konto.')}
          </span>
        </div>
        {restored && (
          <p className="muted small">
            {tr('Deine letzten Eingaben wurden wiederhergestellt.')}{' '}
            <button className="link" onClick={reset}>
              {tr('Neu beginnen')}
            </button>
          </p>
        )}

        <Part title={tr('Was soll erstellt werden?')}>
          {cleared && (
            <p className="notice info">
              <span className="grow">{tr('Neue Art gewählt – Wunsch, Materialien und die eingefügte Antwort wurden geleert.')}</span>
              <button className="link" onClick={() => setCleared(false)}>
                OK
              </button>
            </p>
          )}
          <div className="ai-kinds">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                className={`ai-kind${k.id === s.kind ? ' on' : ''}`}
                aria-pressed={k.id === s.kind}
                onClick={() => k.id !== s.kind && switchKind(k.id)}
              >
                <span className={`thumb add-icon add-${k.id}`}>
                  <Icon name={k.icon} size={20} />
                </span>
                <strong>{k.label}</strong>
                <span className="muted small">{k.text}</span>
              </button>
            ))}
          </div>
        </Part>

                <Part title={tr('Woher soll die KI ihr Wissen nehmen?')}>
          <Seg
            value={s.source}
            onChange={(v) => set({ source: v })}
            options={[
              { id: 'materials', label: tr('Nur aus meinen Unterlagen') },
              { id: 'open', label: tr('Darf auch selbst suchen') },
            ]}
          />
          <p className="muted small">
            {s.source === 'materials'
              ? tr('Die KI verwendet ausschließlich, was in deinen Materialien steht – kein eigenes Wissen, keine Internetsuche.')
              : tr('Deine Materialien (falls du welche wählst) sind die Grundlage. Die KI darf aber ihr eigenes Wissen nutzen und – wenn sie kann – im Internet suchen.')}
          </p>
        </Part>

<Part title={tr('Materialien')} hint={s.source === 'materials' ? tr('(Pflicht)') : tr('(optional)')}>
          <p className="muted small">
            {tr('Wähle Dateien aus deinen Ordnern, z. B. Skript, Mitschrift, Folien oder Fotos von deinen Notizen.')}
          </p>
          <details className="ai-legend-box">
            <summary className="muted small">{tr('Wie gibt die App die Dateien an die KI?')}</summary>
            <ul className="ai-legend muted small">
              <li>
                <span className="chip ai-route text">{tr('Im Prompt')}</span>{' '}{tr('Text-Dokumente, Notizen, Karteikarten, PDFs mit Text, Word und PowerPoint: Der Text wird ausgelesen und steht direkt im Prompt. Bilder darin (z. B. Fotos in einem Text-Dokument oder auf Folien) werden herausgelöst und direkt an die KI gegeben – im Text steht dann, wo sie hingehören.')}
              </li>
              <li>
                <span className="chip ai-route file">{tr('Direkt an die KI')}</span>{' '}{tr('Fotos, Bilder und eingescannte PDFs kann die App nicht lesen – die gibst du der KI selbst mit (unten bei „An die KI geben“). KIs wie ChatGPT können Bilder und Handschrift lesen. Bei PDFs mit Text kannst du die Datei zusätzlich anhängen, damit die KI auch Zeichnungen darin sieht.')}
              </li>
            </ul>
          </details>
          <button className="btn ghost" onClick={() => setPicking(true)}>
            <Icon name="folder" size={18} /> {ids.length ? tr('Auswahl ändern') : tr('Materialien auswählen')}
          </button>
          {selected.length > 0 && (
            <ul className="list ai-mats">
              {selected.map((f) => {
                const m = mats.get(f.id);
                const route = m?.status === 'loading' || !m ? 'loading' : m.status === 'error' ? 'skip' : m.route;
                return (
                  <li key={f.id} className="card row-card">
                    <FileThumb file={f} />
                    <div className="card-main">
                      <strong className="ellipsis">{fullName(f)}</strong>
                      <span className="small">
                        <span className={`chip ai-route ${route}`}>
                          {route === 'loading' ? tr('Wird gelesen …') : route === 'text' ? tr('Im Prompt') : route === 'file' ? tr('Direkt an die KI') : tr('Wird nicht verwendet')}
                        </span>{' '}
                        {m?.images?.length ? <span className="chip ai-route file">{tr('+ {0} {1} direkt an die KI', m.images.length, m.images.length === 1 ? tr('Bild##1') : tr('Bilder##n'))}</span> : null}
                        {m?.note && <span className="muted">{(m.images?.length ? m.note.split(' · ')[0] : m.note)}</span>}
                      </span>
                      {m?.original && (
                        <label className="ai-attach">
                          <input
                            type="checkbox"
                            checked={attachPdf.has(f.id)}
                            onChange={(e) =>
                              setAttachPdf((old) => {
                                const next = new Set(old);
                                if (e.target.checked) next.add(f.id);
                                else next.delete(f.id);
                                return next;
                              })
                            }
                          />
                          <span className="small">{tr('PDF zusätzlich anhängen – damit die KI auch Zeichnungen und Bilder darin sieht')}</span>
                        </label>
                      )}
                    </div>
                    <button className="icon-btn" aria-label={tr('„{0}“ entfernen', fullName(f))} onClick={() => setIds((x) => x.filter((id) => id !== f.id))}>
                      <Icon name="close" size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {ids.length > selected.length && <p className="muted small">{tr('{0} ausgewählte Dateien gibt es nicht mehr.', ids.length - selected.length)}</p>}
        </Part>

        <Part
          title={hasMaterials ? tr('Was soll mit deinen Unterlagen passieren? Hast du besondere Wünsche?') : tr('Worum soll es gehen? Hast du besondere Wünsche?')}
          hint={s.source === 'open' && !hasMaterials ? tr('(Pflicht)') : tr('(optional)')}
        >
          <textarea
            rows={4}
            value={s.wish}
            onChange={(e) => set({ wish: e.target.value })}
            maxLength={3000}
            placeholder={
              hasMaterials
                ? tr('z. B. „Nur Kapitel 3“, „Frag besonders die Beweise ab“, „So schwer wie in der Prüfung“, „Mit Beispielen aus der Physik“')
                : tr('z. B. „Ableitungsregeln aus Analysis 1, mit vielen Beispielen“')
            }
          />
          <p className="muted small">{tr('Die KI nimmt das als wichtigsten Teil des Auftrags. {0}', hasMaterials ? tr('Leer lassen = sie verarbeitet die Materialien vollständig.') : '')}</p>
        </Part>

        <Part title={tr('Einstellungen')}>
          {info.count && (
            <div className="field">
              <div className="field-label">
                <span>{info.count.label}</span>
                {s.count == null ? (
                  <span className="muted small">{tr('optional')}</span>
                ) : (
                  <button type="button" className="link small" onClick={() => set({ count: null })}>
                    {tr('KI entscheiden lassen')}
                  </button>
                )}
              </div>
              <input
                type="number"
                inputMode="numeric"
                min={info.count.min}
                max={info.count.max}
                value={s.count ?? ''}
                placeholder={tr('KI entscheidet')}
                onChange={(e) => set({ count: e.target.value === '' ? null : Number(e.target.value) })}
                onBlur={() => s.count != null && set({ count: Math.max(info.count!.min, Math.min(info.count!.max, Math.round(s.count) || info.count!.min)) })}
              />
              <p className="muted small">
                {s.count == null
                  ? tr('Leer lassen = die KI wählt eine sinnvolle Anzahl. Trägst du eine Zahl ein ({0}–{1}), hält sie sich genau daran.', info.count.min, info.count.max)
                  : tr('Die KI liefert genau {0}.', s.count)}
              </p>
            </div>
          )}

          {s.kind === 'cards' && (
            <div className="field">
              <div className="field-label">
                <span>{tr('Art der Karten')}</span>
              </div>
              <Seg
                value={s.cardStyle}
                onChange={(v) => set({ cardStyle: v })}
                options={[
                  { id: 'mixed', label: tr('Gemischt') },
                  { id: 'term', label: tr('Begriff → Erklärung') },
                  { id: 'question', label: tr('Frage → Antwort') },
                ]}
              />
            </div>
          )}

          {s.kind === 'quiz' && (
            
            <>
              <div className="field">
                <div className="field-label">
                  <span>{tr('Antworten pro Frage')}</span>
                </div>
                <Seg
                  value={s.answers ?? 0}
                  onChange={(v) => set({ answers: v || null })}
                  options={[{ id: 0, label: tr('KI entscheidet') }, ...[3, 4, 5].map((n) => ({ id: n, label: String(n) }))]}
                />
              </div>
              <div className="input-row">
                <span className="grow">
                  {tr('Mehrere richtige Antworten erlaubt')}
                  <span className="muted small block">{tr('Sonst ist immer genau eine Antwort richtig.')}</span>
                </span>
                <input type="checkbox" className="switch" checked={s.multi} onChange={(e) => set({ multi: e.target.checked })} />
              </div>
            </>
          )}

          {s.kind === 'doc' && (
            
            <>
              <div className="field">
                <div className="field-label">
                  <span>{tr('Art des Dokuments')}</span>
                </div>
                <Seg
                  value={s.docStyle}
                  onChange={(v) => set({ docStyle: v })}
                  options={[
                    { id: 'summary', label: tr('Zusammenfassung') },
                    { id: 'sheet', label: tr('Lernzettel') },
                    { id: 'explain', label: tr('Erklärung') },
                    { id: 'outline', label: tr('Checkliste') },
                  ]}
                />
              </div>
              <div className="field">
                <div className="field-label">
                  <span>{tr('Länge')}</span>
                </div>
                <Seg
                  value={s.length}
                  onChange={(v) => set({ length: v })}
                  options={[
                    { id: 'short', label: tr('Kurz') },
                    { id: 'medium', label: tr('Mittel') },
                    { id: 'long', label: tr('Ausführlich') },
                  ]}
                />
              </div>
              <div className="input-row">
                <span className="grow">
                  {tr('Erklärungen für schwierige Stellen')}
                  <span className="muted small block">{tr('Schwere Begriffe, Vokabeln oder Sätze werden unterstrichen – antippen zeigt die Erklärung.')}</span>
                </span>
                <input type="checkbox" className="switch" checked={s.glosses} onChange={(e) => set({ glosses: e.target.checked })} />
              </div>
            </>
          )}

          {s.kind === 'note' && (
            
            <>
              <div className="field">
                <div className="field-label">
                  <span>{tr('Form')}</span>
                </div>
                <Seg
                  value={s.noteStyle}
                  onChange={(v) => set({ noteStyle: v })}
                  options={[
                    { id: 'bullets', label: tr('Stichpunkte') },
                    { id: 'summary', label: tr('Fließtext') },
                  ]}
                />
              </div>
              <div className="field">
                <div className="field-label">
                  <span>{tr('Länge')}</span>
                </div>
                <Seg
                  value={s.length}
                  onChange={(v) => set({ length: v })}
                  options={[
                    { id: 'short', label: tr('Kurz') },
                    { id: 'medium', label: tr('Mittel') },
                    { id: 'long', label: tr('Länger') },
                  ]}
                />
              </div>
            </>
          )}

          {s.kind === 'chart' && (
            <div className="field">
              <div className="field-label">
                <span>{tr('Diagrammart')}</span>
              </div>
              <Seg value={s.chartType} onChange={(v) => set({ chartType: v })} options={[{ id: 'auto' as const, label: tr('Automatisch') }, ...CHART_TYPES]} />
            </div>
          )}

          {s.kind === 'wheel' && (
            <div className="input-row">
              <span className="grow">
                {tr('Gezogene Einträge herausnehmen')}
                <span className="muted small block">{tr('Jeder Eintrag kommt erst wieder dran, wenn du das Rad zurücksetzt.')}</span>
              </span>
              <input type="checkbox" className="switch" checked={s.removePicked} onChange={(e) => set({ removePicked: e.target.checked })} />
            </div>
          )}

          <div className="field">
            <div className="field-label">
              <span>{tr('Sprache')}</span>
            </div>
            <Seg
              value={s.language}
              onChange={(v) => set({ language: v })}
              options={[
                { id: 'material', label: tr('Wie die Materialien') },
                { id: 'de', label: tr('Deutsch') },
                { id: 'it', label: tr('Italienisch') },
                { id: 'en', label: tr('Englisch') },
              ]}
            />
          </div>

        </Part>

        <Part title={tr('An die KI geben')}>
          {canShareFiles ? (
            
            <>
              <ol className="ai-howto">
                <li>
                  {tr('Tippe auf „Alles an die KI schicken“ und wähle im Teilen-Menü deine KI-App (z. B. ChatGPT, Claude oder Gemini). Der Prompt und {0} gehen zusammen hinüber.', attachments.length === 1 ? tr('die Datei') : tr('die {0} Dateien', attachments.length))}
                </li>
                <li>{tr('Steht der Prompt dort nicht im Eingabefeld? Er ist schon kopiert: lange ins Feld tippen → „Einfügen“. Dann abschicken.')}</li>
              </ol>
              <p className="muted small">
                {tr('Keine KI-App installiert, sondern die KI im Browser? Dann einzeln: „Prompt kopieren“ und „Dateien herunterladen“ (iPhone: im Teilen-Menü „Bilder sichern“ bzw. „In Dateien sichern“) – und in der KI über das „+“ anhängen.')}
              </p>
            </>
          ) : (
            <ol className="ai-howto">
            <li>{tr('Tippe auf „Prompt kopieren“.')}</li>
            <li>{tr('Öffne deine KI (z. B. ChatGPT, Claude oder Gemini) und starte ein neues Gespräch.')}</li>
            {attachments.length > 0 && (
              <li>
                {tr('Hänge {0} an, die „Direkt an die KI“ gehen (Fotos, Scans und Bilder aus deinen Dokumenten): {1}', attachments.length === 1 ? tr('die Datei') : tr('die {0} Dateien', attachments.length), canShareFiles
                  ? tr('Tippe auf „Dateien teilen“ und wähle deine KI-App – oder lade sie herunter und hänge sie in der KI über die Büroklammer bzw. das „+“ an.')
                  : canCopyImages
                    ? tr('Kopiere die Bilder einzeln mit „Kopieren“ (unten) und füge sie in der KI mit Strg+V ein – oder klicke auf „Dateien herunterladen“ und ziehe sie aus dem Download-Ordner ins KI-Fenster (bzw. Büroklammer/„+“).')
                    : tr('Klicke auf „Dateien herunterladen“ und hänge sie in der KI über die Büroklammer bzw. das „+“ an (oder ziehe sie ins KI-Fenster).'))}
              </li>
            )}
            <li>{tr('Füge den Prompt ins Eingabefeld der KI ein (lange tippen → „Einfügen“ bzw. Strg+V) und schick ihn ab.')}</li>
            </ol>
          )}
          {needsMaterials && (
            <p className="notice warning">
              {tr('{0}„Nur aus meinen Unterlagen“ braucht Materialien – wähle oben mindestens eine Datei aus oder stell auf „Darf auch selbst suchen“.', ids.length ? tr('Keine der ausgewählten Dateien kann verwendet werden. ') : '')}
            </p>
          )}
          {needsWish && <p className="notice warning">{tr('Schreib oben, worum es gehen soll – oder wähle Materialien aus.')}</p>}
          {loading && <p className="notice info">{tr('Materialien werden noch gelesen … warte kurz, bevor du den Prompt kopierst.')}</p>}
          {prompt.length > HUGE_PROMPT ? (
            <p className="notice critical">
              {tr('Der Prompt ist mit ca. {0} Zeichen sehr lang – das schafft kaum eine KI auf einmal. Wähle weniger Dateien oder nur einzelne Kapitel.', prompt.length.toLocaleString(LOCALE))}
            </p>
          ) : prompt.length > LONG_PROMPT ? (
            <p className="notice warning">
              {tr('Langer Prompt (ca. {0} Zeichen). Kostenlose KI-Versionen schaffen das evtl. nicht – dann wähle weniger Dateien.', prompt.length.toLocaleString(LOCALE))}
            </p>
          ) : (
            <p className="muted small">
              {tr('Prompt: ca. {0} Zeichen', prompt.length.toLocaleString(LOCALE))}
              {asText.length > 0 && tr(' · {0} {1} als Text', asText.length, asText.length === 1 ? tr('Datei##1') : tr('Dateien##n'))}
              {attachments.length > 0 && tr(' · {0} {1} zum Anhängen', attachments.length, attachments.length === 1 ? tr('Datei##1') : tr('Dateien##n'))}
            </p>
          )}
          <div className="input-row wrap">
            {attachments.length > 0 && canShareFiles && (
              <button className="btn primary" onClick={shareAll} disabled={loading || !hasSource}>
                <Icon name="share" size={18} />{' '}{tr('Alles an die KI schicken')}
              </button>
            )}
            <button className={`btn ${attachments.length > 0 && canShareFiles ? 'ghost' : 'primary'}`} onClick={copyPrompt} disabled={loading || !hasSource}>
              <Icon name="copy" size={18} />{' '}{tr('Prompt kopieren')}
            </button>
            {attachments.length > 0 && canShareFiles && (
              <button className="btn ghost" onClick={shareFiles}>
                <Icon name="share" size={18} />{' '}{tr('Nur Dateien teilen')}
              </button>
            )}
            {attachments.length > 0 && (
              <button className="btn ghost" onClick={downloadFiles}>
                <Icon name="download" size={18} />{' '}{tr('Dateien herunterladen')}
              </button>
            )}
            {canSharePrompt && !loading && hasSource && attachments.length === 0 && (
              <button className="btn ghost" onClick={sharePrompt}>
                <Icon name="share" size={18} />{' '}{tr('Prompt teilen')}
              </button>
            )}
          </div>
          {canCopyImages && attachments.length > 0 && (
            <ul className="list ai-attachments">
              {attachments.map((f, i) => (
                <li key={`${f.name}-${i}`} className="card row-card">
                  <Icon name={f.type.startsWith('image/') ? 'image' : 'file'} size={20} />
                  <span className="grow ellipsis small">{f.name}</span>
                  {f.type.startsWith('image/') ? (
                    <button className="btn ghost small" onClick={() => copyImage(f)}>
                      <Icon name={copiedFile === f.name ? 'check' : 'copy'} size={16} /> {copiedFile === f.name ? tr('Kopiert') : tr('Kopieren')}
                    </button>
                  ) : (
                    <button className="btn ghost small" onClick={() => downloadBlob(f, f.name)}>
                      <Icon name="download" size={16} />{' '}{tr('Laden')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canCopyImages && copiedFile && <p className="muted small">{tr('„{0}“ ist kopiert – jetzt in der KI ins Eingabefeld klicken und Strg+V drücken.', copiedFile)}</p>}
          {attachments.length > 10 && (
            <p className="notice warning">
              {tr('{0} Dateien zum Anhängen – viele KIs nehmen nur etwa 10 Dateien pro Nachricht. Schick sie notfalls in zwei Nachrichten (zuerst einen Teil der Dateien mit „Hier kommen Materialien, warte noch“, dann den Rest mit dem Prompt) oder wähle weniger aus.', attachments.length)}
            </p>
          )}
          {copied && <p className="notice good">{copied}</p>}
          {actionErr && <p className="notice critical">{actionErr}</p>}
          <button className="link small" onClick={() => setShowPrompt((v) => !v)}>
            {showPrompt ? tr('Prompt ausblenden') : tr('Prompt ansehen')}
          </button>
          {showPrompt && <textarea className="ai-prompt" readOnly rows={12} value={prompt} onFocus={(e) => e.currentTarget.select()} />}
        </Part>

        <Part title={tr('Antwort der KI einfügen')}>
          <p className="muted small">
            {tr('Kopiere die Antwort der KI: am einfachsten mit dem „Kopieren“-Knopf direkt am Codeblock (der Kasten mit dem Ergebnis) – oder mit „Kopieren“ unter der ganzen Antwort. Beides funktioniert. Füge sie dann hier ein.')}
          </p>
          {canReadClipboard && (
            <button className="btn ghost" onClick={pasteAnswer}>
              <Icon name="paste" size={18} />{' '}{tr('Aus Zwischenablage einfügen')}
            </button>
          )}
          <textarea className="ai-answer" rows={6} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={tr('Antwort der KI hier einfügen')} spellCheck={false} />
          {answer && (
            <button className="link small" onClick={() => setAnswer('')}>
              {tr('Feld leeren')}
            </button>
          )}
          {parsed && 'err' in parsed && (
            <div className="notice critical stack">
              <span>{parsed.err}</span>
              <span className="small">
                {tr('Tipp: Schreib der KI „Bitte halte dich genau an das Antwortformat aus meinem Prompt und schick nur den Codeblock.“ und kopiere die neue Antwort.')}
              </span>
            </div>
          )}
          {ok && (
            
            <>
              <p className="notice good">
                <Icon name="check" size={18} /> {ok.summary}
              </p>
              {ok.warnings.length > 0 && (
                <div className="notice warning stack">
                  {ok.warnings.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>
              )}
              <p className="muted small">
                {tr('Tippe unten auf „Im Editor öffnen“. Dort sind Name und Beschreibung schon ausgefüllt – der Name endet auf „(KI)“, damit man sieht, was von einer KI stammt. Beides kannst du ändern. Prüfe auch den Inhalt – eine KI macht Fehler – und tippe dann auf „Speichern“.')}
              </p>
            </>
          )}
        </Part>
      </div>

      {picking && (
        <MaterialPicker
          startId={folderId}
          selected={ids}
          onDone={(next) => {
            setIds(next);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </Sheet>
  );
}

/** Dateien (auch ganze Ordner) als Materialien auswählen – aus „Meine Ordner“ und geteilten Ordnern. */
function MaterialPicker({ startId, selected, onDone, onClose }: { startId: string; selected: string[]; onDone: (ids: string[]) => void; onClose: () => void }) {
  const { folders, files } = useLibrary();
  const [current, setCurrent] = useState<string | null>(startId);
  const [picked, setPicked] = useState<string[]>(selected);

  const inShared = current === SHARED_ROOT;
  const folder = current && !inShared ? folders.find((f) => f.id === current) ?? null : null;
  const path = inShared ? [] : pathOf(folders, current);
  const scope = scopeOf(folders, current);
  const kids = childFolders(folders, current);
  const here = folder ? filesIn(files, folder.id) : [];
  const sharedTops = childFolders(folders, SHARED_ROOT);
  const usableHere = here.filter((f) => routeGuess(f).route !== 'skip');
  const subtree = folder ? subtreeIds(folders, folder.id) : new Set<string>();
  const usableTree = folder ? files.filter((f) => subtree.has(f.folderId) && routeGuess(f).route !== 'skip') : [];
  const allTreePicked = usableTree.length > 0 && usableTree.every((f) => picked.includes(f.id));

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleTree = () =>
    setPicked((p) => (allTreePicked ? p.filter((id) => !usableTree.some((f) => f.id === id)) : [...p, ...usableTree.map((f) => f.id).filter((id) => !p.includes(id))]));

  return (
    <Sheet
      title={tr('Materialien auswählen')}
      onClose={onClose}
      leading={
        current !== null ? (
          <button className="icon-btn" aria-label={tr('Zurück')} onClick={() => setCurrent(inShared ? null : folder?.parentId ?? null)}>
            <Icon name="back" />
          </button>
        ) : undefined
      }
      footer={
        <button className="btn primary grow" onClick={() => onDone(picked)}>
          {tr('Fertig{0}', picked.length ? tr(' – {0} {1}', picked.length, picked.length === 1 ? tr('Datei##1') : tr('Dateien##n')) : '')}
        </button>
      }
    >
      <div className="picker stack">
        <nav className="crumbs" aria-label={tr('Pfad')}>
          <button onClick={() => setCurrent(null)}>
            <Icon name="home" size={16} />{' '}{tr('Ordner')}
          </button>
          {scope === 'shared' && (
            <span className="crumb">
              <Icon name="chevron" size={14} />
              <button onClick={() => setCurrent(SHARED_ROOT)}>{tr('Geteilt mit dir')}</button>
            </span>
          )}
          {path.map((p) => (
            <span key={p.id} className="crumb">
              <Icon name="chevron" size={14} />
              <button onClick={() => setCurrent(p.id)}>{p.name}</button>
            </span>
          ))}
        </nav>

        {folder && usableTree.length > 0 && (
          <button className="btn ghost" onClick={toggleTree}>
            <Icon name={allTreePicked ? 'close' : 'check'} size={18} />
            {allTreePicked
              ? tr('Ganzen Ordner abwählen')
              : tr('Ganzen Ordner auswählen ({0} {1}{2})', usableTree.length, usableTree.length === 1 ? tr('Datei##1') : tr('Dateien##n'), usableTree.length > usableHere.length ? tr(', inkl. Unterordner') : '')}
          </button>
        )}

        {current === null && sharedTops.length > 0 && (
          <button className="card card-btn row-card" onClick={() => setCurrent(SHARED_ROOT)}>
            <span className="thumb folder-thumb">
              <Icon name="users" size={22} />
            </span>
            <div className="card-main">
              <strong className="ellipsis">{tr('Geteilt mit dir')}</strong>
              <span className="muted small ellipsis">{tr('{0} geteilt mit dir', sharedTops.length)}</span>
            </div>
            <Icon name="chevron" />
          </button>
        )}

        {kids.length > 0 && (
          <ul className="list">
            {kids.map((k) => (
              <li key={k.id}>
                <button className="card card-btn row-card" onClick={() => setCurrent(k.id)}>
                  <FolderThumb folder={k} />
                  <div className="card-main">
                    <strong className="wrap-text">{k.name}</strong>
                  </div>
                  <Icon name="chevron" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {here.length > 0 && (
          <ul className="list">
            {here.map((f) => {
              const g = routeGuess(f);
              const on = picked.includes(f.id);
              return (
                <li key={f.id}>
                  <label className={`card row-card ai-pick${g.route === 'skip' ? ' disabled' : ''}${on ? ' on' : ''}`}>
                    <input type="checkbox" checked={on} disabled={g.route === 'skip'} onChange={() => toggle(f.id)} />
                    <FileThumb file={f} />
                    <div className="card-main">
                      <strong className="wrap-text">{fullName(f)}</strong>
                      <span className="muted small">
                        {g.route === 'skip' ? tr('{0} – geht leider nicht', g.label) : g.route === 'text' ? tr('{0} – Text kommt in den Prompt', g.label) : tr('{0} – direkt an die KI', g.label)}
                      </span>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        {folder && kids.length === 0 && here.length === 0 && <EmptyState title={tr('Leerer Ordner')} />}
        {current === null && kids.length === 0 && <EmptyState title={tr('Noch keine Ordner')} />}
      </div>
    </Sheet>
  );
}
