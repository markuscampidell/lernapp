import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../../../components/Icon';
import { penSeen, type PenSettings, type PenTool } from './PagedDoc';
import { tr } from '../../../i18n';

const KEY = 'lernapp:stift';
export const PEN_COLORS = ['#1c1c1b', '#2a5bd7', '#d63b3a', '#1f8a4c', '#e08a00', '#7b4fd1'];
export const HL_COLORS = ['#ffe14d', '#8de08a', '#ff8fc8', '#8fd3ff', '#ffb35c'];
const PEN_SIZES = [1.6, 3, 5.5];
const HL_SIZES = [12, 18, 28];

const DEFAULTS: PenSettings = { tool: 'pen', color: PEN_COLORS[0], size: 3, hlColor: HL_COLORS[0], hlSize: 18, eraseWhole: false, eraserSize: 12, sideButton: 'lasso' };
/** Bereich der Stärke je Werkzeug (Seiten-Pixel; Radierer: Radius). */
const RANGE = { pen: [0.8, 14], hl: [6, 44], eraser: [3, 60] } as const;

/** Stift-Einstellungen (bleiben auf dem Gerät gespeichert). */
export function usePenSettings() {
  const [settings, set] = useState<PenSettings>(() => {
    try {
      return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PenSettings>) };
    } catch {
      return DEFAULTS;
    }
  });
  const update = (patch: Partial<PenSettings>) =>
    set((cur) => {
      const next = { ...cur, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* egal */
      }
      return next;
    });
  return [settings, update] as const;
}

interface Props {
  settings: PenSettings;
  onChange: (patch: Partial<PenSettings>) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Zusätzliche Schalter (z. B. "Mit Finger zeichnen"). */
  extra?: ReactNode;
}

const TOOLS: [PenTool, IconName, string][] = [
  ['pen', 'pen', tr('Stift')],
  ['hl', 'highlighter', tr('Textmarker')],
  ['eraser', 'eraser', tr('Radierer')],
  ['lasso', 'lasso', tr('Lasso (auswählen, verschieben, Größe ändern)')],
  ['hand', 'hand', tr('Bewegen (nichts zeichnen, nur scrollen)')],
];

/** Stufenlose Stärke (logarithmisch, damit kleine Werte fein einstellbar sind). */
function SizeSlider({ value, range, label, onChange }: { value: number; range: readonly [number, number]; label: string; onChange: (v: number) => void }) {
  const [lo, hi] = range;
  const pos = Math.log(Math.min(hi, Math.max(lo, value)) / lo) / Math.log(hi / lo);
  return (
    <label className="size-slider" title={label}>
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={pos}
        aria-label={label}
        onChange={(e) => onChange(Math.round(lo * Math.pow(hi / lo, Number(e.target.value)) * 10) / 10)}
      />
      <span className="size-val">{value < 10 ? value.toFixed(1).replace('.', ',') : Math.round(value)}</span>
    </label>
  );
}

/** Werkzeugleiste zum Schreiben mit dem Stift. */
export function PenBar({ settings, onChange, onUndo, onRedo, canUndo, canRedo, extra }: Props) {
  const t = settings.tool;
  const hl = t === 'hl';
  const colors = hl ? HL_COLORS : PEN_COLORS;
  const color = hl ? settings.hlColor : settings.color;
  const sizes = hl ? HL_SIZES : PEN_SIZES;
  const size = hl ? settings.hlSize : settings.size;
  const custom = !colors.includes(color);
  return (
    <div className="doc-toolbar pen-bar" role="toolbar" aria-label={tr('Stift')} data-no-swipe onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      <button type="button" className="icon-btn" onClick={onUndo} disabled={!canUndo} aria-label={tr('Rückgängig')} title={tr('Rückgängig')}>
        <Icon name="undo" size={19} />
      </button>
      <button type="button" className="icon-btn" onClick={onRedo} disabled={!canRedo} aria-label={tr('Wiederholen')} title={tr('Wiederholen')}>
        <Icon name="redo" size={19} />
      </button>
      <span className="toolbar-sep" aria-hidden="true" />
      {TOOLS.map(([id, icon, label]) => (
        <button key={id} type="button" className={`icon-btn${t === id ? ' on' : ''}`} aria-pressed={t === id} onClick={() => onChange({ tool: id })} aria-label={label} title={label}>
          <Icon name={icon} size={19} />
        </button>
      ))}
      <span className="toolbar-sep" aria-hidden="true" />
      {(t === 'pen' || t === 'hl' || t === 'lasso') && (
        
        <>
          {(t === 'lasso' ? PEN_COLORS : colors).map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch${(t === 'lasso' ? settings.color : color) === c ? ' on' : ''}`}
              style={{ background: c }}
              onClick={() => onChange(hl ? { hlColor: c } : { color: c })}
              aria-label={tr('Farbe {0}', c)}
              title={t === 'lasso' ? tr('Farbe für „Farbe übernehmen“') : tr('Farbe')}
            />
          ))}
          <label className={`swatch custom${custom && t !== 'lasso' ? ' on' : ''}`} title={tr('Eigene Farbe')} style={custom && t !== 'lasso' ? { background: color } : undefined}>
            <input type="color" value={t === 'lasso' ? settings.color : color} onChange={(e) => onChange(hl ? { hlColor: e.target.value } : { color: e.target.value })} aria-label={tr('Eigene Farbe')} />
          </label>
        </>
      )}
      {(t === 'pen' || t === 'hl') && (
        
        <>
          <span className="toolbar-sep" aria-hidden="true" />
          {sizes.map((z, i) => (
            <button key={z} type="button" className={`icon-btn size-btn${size === z ? ' on' : ''}`} onClick={() => onChange(hl ? { hlSize: z } : { size: z })} aria-label={tr('Stärke {0}', i + 1)} title={tr('Stärke {0}', i + 1)}>
              <span className="size-dot" style={{ width: 4 + i * 4, height: 4 + i * 4, background: color }} />
            </button>
          ))}
        </>
      )}
      {(t === 'pen' || t === 'hl' || t === 'eraser') && (
        <SizeSlider
          value={t === 'eraser' ? settings.eraserSize : size}
          range={RANGE[t]}
          label={t === 'eraser' ? tr('Größe des Radierers') : tr('Stärke')}
          onChange={(v) => onChange(t === 'eraser' ? { eraserSize: v } : hl ? { hlSize: v } : { size: v })}
        />
      )}
      {t === 'eraser' && (
        <div className="segmented small-seg">
          <button type="button" className={!settings.eraseWhole ? 'active' : ''} onClick={() => onChange({ eraseWhole: false })}>
            {tr('Teile')}
          </button>
          <button type="button" className={settings.eraseWhole ? 'active' : ''} onClick={() => onChange({ eraseWhole: true })}>
            {tr('Ganze Striche')}
          </button>
        </div>
      )}
      {penSeen() && (
        <label className="side-btn-pick" title={tr('Was die Taste an der Seite des Stifts tut, solange du sie gedrückt hältst')}>
          <span>{tr('Stifttaste')}</span>
          <select value={settings.sideButton} onChange={(e) => onChange({ sideButton: e.target.value as PenSettings['sideButton'] })}>
            <option value="lasso">{tr('Lasso')}</option>
            <option value="eraser">{tr('Radierer')}</option>
            <option value="off">{tr('Nichts')}</option>
          </select>
        </label>
      )}
      {extra}
    </div>
  );
}
