import { useEffect, useState } from 'react';
import { useAuth } from '../../cloud/auth';
import { disablePush, enablePush, loadNotifyPrefs, pushState, saveNotifyPrefs, sendTestPush, type NotifyPrefs, type PushState } from '../../cloud/push';
import { useLibrary } from '../../state/Library';
import { tr } from '../../i18n';

/** Benachrichtigungen auf diesem Gerät ein-/ausschalten (gehört zum angemeldeten Konto). */
export function NotificationSetting() {
  const { user } = useAuth();
  const { online } = useLibrary();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'good' | 'critical'; text: string } | null>(null);
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);

  useEffect(() => {
    let alive = true;
    if (user) void loadNotifyPrefs().then((p) => alive && setPrefs(p));
    return () => {
      alive = false;
    };
  }, [user?.id]);

  useEffect(() => {
    let alive = true;
    pushState().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, [user?.id]);

  if (!user || !state) return null;

  const toggle = async (on: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      if (on) await enablePush();
      else await disablePush();
    } catch (e) {
      setMsg({ kind: 'critical', text: e instanceof Error ? e.message : tr('Das hat nicht geklappt.') });
    } finally {
      setState(await pushState());
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await sendTestPush();
      setMsg({ kind: 'good', text: tr('Gesendet – die Benachrichtigung sollte in ein paar Sekunden erscheinen.') });
    } catch (e) {
      setMsg({ kind: 'critical', text: e instanceof Error ? e.message : tr('Das hat nicht geklappt.') });
    } finally {
      setBusy(false);
    }
  };

  const hint: Partial<Record<PushState, string>> = {
    unsupported: tr('Dieser Browser unterstützt keine Benachrichtigungen.'),
    'ios-install': tr('Auf iPhone und iPad gehen Benachrichtigungen nur in der installierten App: Teilen-Symbol → „Zum Home-Bildschirm“, dann die App von dort öffnen.'),
    dev: tr('Im Entwicklungsmodus nicht verfügbar – nur in der veröffentlichten App.'),
    denied: tr('Benachrichtigungen sind für die Lernapp blockiert. Erlaube sie in den Website- bzw. App-Einstellungen deines Geräts und lade die Seite neu.'),
  };
  const available = state === 'on' || state === 'off';

  const setPref = async (key: keyof NotifyPrefs, on: boolean) => {
    if (!prefs) return;
    const before = prefs;
    const next = { ...prefs, [key]: on };
    setPrefs(next);
    setMsg(null);
    try {
      await saveNotifyPrefs(next);
    } catch (e) {
      setPrefs(before);
      setMsg({ kind: 'critical', text: e instanceof Error ? e.message : tr('Das hat nicht geklappt.') });
    }
  };
  const KINDS: [keyof NotifyPrefs, string, string][] = [
    ['new_items', tr('Neues in geteilten Ordnern'), tr('Jemand legt eine Datei oder einen Ordner an')],
    ['own_changes', tr('Änderungen an deinen Einträgen'), tr('Jemand ändert, verschiebt oder benennt etwas von dir um')],
    ['other_changes', tr('Änderungen an anderen Dateien'), tr('Jemand überarbeitet eine Datei in einem geteilten Ordner')],
    ['comments', tr('Kommentare und Antworten'), tr('Zu deinen Dateien und in Gesprächen, bei denen du mitschreibst')],
    ['shares', tr('Neue geteilte Ordner'), tr('Jemand teilt einen Ordner mit dir')],
  ];

  return (
    
    <>
      <h3 className="section-title">{tr('Benachrichtigungen')}</h3>
      <div className="card stack">
        <div className="toggle-row">
          <span>
            {tr('Benachrichtigungen auf diesem Gerät')}
            <span className="muted small block">{tr('Auch bei geschlossener App – worüber, wählst du unten.')}</span>
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={state === 'on'}
            disabled={busy || !available || !online}
            onChange={(e) => toggle(e.target.checked)}
          />
        </div>
        {hint[state] && <p className="notice warning">{hint[state]}</p>}
        {prefs && (
          <div className="stack notify-kinds">
            <span className="muted small">{tr('Benachrichtigen bei (gilt auf allen deinen Geräten und für die Glocke):')}</span>
            {KINDS.map(([key, label, sub]) => (
              <div key={key} className="toggle-row">
                <span>
                  {label}
                  <span className="muted small block">{sub}</span>
                </span>
                <input type="checkbox" className="switch" aria-label={label} checked={prefs[key]} disabled={!online} onChange={(e) => void setPref(key, e.target.checked)} />
              </div>
            ))}
          </div>
        )}
        {state === 'on' && (
          <button className="link" onClick={test} disabled={busy || !online}>
            {tr('Test-Benachrichtigung senden')}
          </button>
        )}
        {state === 'on' && /Android/i.test(navigator.userAgent) && (
          <p className="muted small">
            {tr('Nur ein Ton, aber kein Pop-up? In den Handy-Einstellungen bei der Lernapp (bzw. bei Chrome → Websites) unter Benachrichtigungen „Als Pop-up anzeigen“ einschalten.')}
          </p>
        )}
        {msg && <p className={`notice ${msg.kind}`}>{msg.text}</p>}
      </div>
    </>
  );
}
