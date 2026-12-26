import { setReducedMotion, useReducedMotion } from '../../lib/motion';
import { tr } from '../../i18n';

/** Einstellungen → Auf diesem Gerät: Animationen (Ein-/Ausblenden, Gleiten, Umdrehen …) abschalten. */
export function MotionSetting() {
  const on = useReducedMotion();
  return (
    
    <>
      <h3 className="section-title">{tr('Bewegung')}</h3>
      <div className="card stack">
        <div className="toggle-row">
          <span>
            {tr('Weniger Bewegung')}
            <span className="muted small block">{tr('Ohne Animationen – alles wechselt sofort. Anfangs wie am Gerät eingestellt.')}</span>
          </span>
          <input type="checkbox" className="switch" aria-label={tr('Weniger Bewegung')} checked={on} onChange={(e) => setReducedMotion(e.target.checked)} />
        </div>
      </div>
    </>
  );
}
