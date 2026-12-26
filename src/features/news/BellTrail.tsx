import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { navigate, useRoute } from '../../lib/router';
import { NewsBell } from './NewsBell';
import { endTrail, hasTrail, onTrailChange, remaining, openBellHere, takeNext, trailFolder } from './trail';
import { onVisited } from './visits';
import { tr } from '../../i18n';

/**
 * Kleine Leiste unten in der Mitte, solange man über die Glocke irgendwohin gekommen ist:
 * „Neuigkeiten“ öffnet die Glocke gleich hier, „Nächste“ springt gleich zur nächsten ungelesenen.
 */
export function BellTrail() {
  const route = useRoute();
  const [, setTick] = useState(0);
  useEffect(() => {
    const re = () => setTick((t) => t + 1);
    const a = onTrailChange(re);
    const b = onVisited(re);
    return () => {
      a();
      b();
    };
  }, []);

  // Woandershin gegangen (Übersicht, anderer Ordner/Unterordner, anderer Bereich): der Weg ist zu Ende.
  const away = route.tab !== 'ordner' || !route.folderId || route.folderId !== trailFolder();
  useEffect(() => {
    if (away) endTrail();
  }, [route.tab, route.folderId]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = !away && hasTrail();
  const more = show ? remaining().length : 0;
  return (
    
    <>
      {/* Die Neuigkeiten selbst (ohne Glocken-Knopf): gehen hier auf, wo man gerade ist. Immer an derselben Stelle,
          damit die offene Liste beim Wechseln nicht neu aufgebaut wird. */}
      <NewsBell headless />
      {show && (
        <div className="bell-trail" role="navigation" aria-label={tr('Neuigkeiten')}>
          <button className="bell-trail-btn" onClick={openBellHere}>
            <Icon name="bell" size={17} />{' '}{tr('Neuigkeiten')}
          </button>
          {more > 0 && (
            <button
              className="bell-trail-btn next"
              onClick={() => {
                const url = takeNext();
                if (url) navigate(url);
              }}
            >
              {tr('Nächste ({0})', more)}{' '}<Icon name="chevron" size={16} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
