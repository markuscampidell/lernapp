import { useEffect, useRef, useState } from 'react';
import { useLibrary } from '../../state/Library';
import { db } from '../../storage/db';
import { exportBackup, importBackup } from '../../storage/backup';
import { downloadBlob, formatSize } from '../../lib/files';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { AccountCard } from '../account/AccountCard';
import { cloudEnabled, SERVER_LIMIT } from '../../cloud/supabase';
import { useAuth } from '../../cloud/auth';
import { serverUsage } from '../../cloud/remote';
import { cacheLimit, cacheSize } from '../../storage/blobs';
import { NotificationSetting } from '../notifications/NotificationSetting';
import { BackgroundPicker } from '../background/BackgroundPicker';
import { CardButtonsSetting } from './CardButtonsSetting';
import { MotionSetting } from './MotionSetting';
import { LanguageSetting } from './LanguageSetting';
import { tr } from '../../i18n';

export function SettingsView() {
  const lib = useLibrary();
  const { reload } = lib;
  // Speicher-Übersicht: nur eigene Ordner/Dateien auf diesem Gerät.
  const folders = lib.folders.filter((f) => !f.shareId);
  const files = lib.files.filter((f) => !f.shareId);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [cache, setCache] = useState<{ size: number; limit: number } | null>(null);
  const [status, setStatus] = useState<{ kind: 'good' | 'critical' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<File | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const totalSize = files.reduce((s, f) => s + f.size, 0);

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 })).catch(() => {});
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
    Promise.all([cacheSize(), cacheLimit()])
      .then(([size, limit]) => setCache({ size, limit }))
      .catch(() => {});
  }, [files.length]);

  const doExport = async () => {
    setBusy(true);
    try {
      const blob = await exportBackup((msg) => setStatus({ kind: 'info', text: msg }));
      const date = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, tr('Lernapp-Backup-{0}.zip', date));
      setStatus({ kind: 'good', text: tr('Backup erstellt ({0}).', formatSize(blob.size)) });
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'critical', text: tr('Backup fehlgeschlagen – evtl. ist es zu groß für den Arbeitsspeicher dieses Geräts.') });
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (replaceAll: boolean) => {
    const file = pendingImport;
    setPendingImport(null);
    if (!file) return;
    setBusy(true);
    setStatus({ kind: 'info', text: tr('Backup wird eingelesen …') });
    try {
      const r = await importBackup(file, replaceAll);
      await reload();
      setStatus({ kind: 'good', text: tr('Wiederhergestellt: {0} Ordner, {1} Dateien.', r.folders, r.files) });
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'critical', text: e instanceof Error ? e.message : tr('Import fehlgeschlagen.') });
    } finally {
      setBusy(false);
    }
  };

  const wipe = async () => {
    if (!confirm(tr('Alle Ordner und Dateien auf diesem Gerät löschen? Das kann nicht rückgängig gemacht werden. Konto und geteilte Ordner bleiben.'))) return;
    await db.clearAll();
    await reload();
    setStatus({ kind: 'good', text: tr('Alle Daten wurden gelöscht.') });
  };

  const requestPersist = async () => {
    const ok = await navigator.storage?.persist?.().catch(() => false);
    setPersisted(!!ok);
  };

  return (
    <section className="view">
      <header className="view-header">
        <h1>{tr('Einstellungen')}</h1>
      </header>

      {cloudEnabled && (
        
        <>
          <h2 className="settings-group">{tr('Konto')}</h2>
          <AccountCard />
          <ServerStorage />
        </>
      )}

      <h2 className="settings-group">{tr('Auf diesem Gerät')}</h2>

      <LanguageSetting />

      <BackgroundPicker />

      <CardButtonsSetting />

      <MotionSetting />

      {cloudEnabled && <NotificationSetting />}

      <h3 className="section-title">{tr('Speicher')}</h3>
      <div className="card stack">
        {/* Nur nur-lokale Ordner (ohne Konto). Eigene Ordner mit Konto liegen auf dem Server und zählen hier nicht. */}
        {folders.length + files.length > 0 && (
        <div className="tiles">
          <div className="tile">
            <span className="muted small">{tr('Ordner')}</span>
            <strong>{folders.length}</strong>
          </div>
          <div className="tile">
            <span className="muted small">{tr('Dateien')}</span>
            <strong>{files.length}</strong>
          </div>
          <div className="tile">
            <span className="muted small">{tr('Größe')}</span>
            <strong>{formatSize(totalSize)}</strong>
          </div>
        </div>
        )}
        {usage && usage.quota > 0 && (
          <div>
            <div className="meter wide">
              <div className="meter-fill" style={{ width: `${Math.min(100, (usage.used / usage.quota) * 100).toFixed(1)}%` }} />
            </div>
            <p className="muted small">
              {tr('Insgesamt mit der App selbst: {0} von ca. {1} auf diesem Gerät belegt', formatSize(usage.used), formatSize(usage.quota))}
            </p>
          </div>
        )}
        {cache && cache.size > 0 && (
          <p className="muted small">
            {tr('Davon offline gespeichert: {0} (max. {1})', formatSize(cache.size), formatSize(cache.limit))}
          </p>
        )}
        {persisted === false && (
          <div className="notice warning">
            <span className="grow">{tr('Der Browser darf die Daten bei Speicherknappheit löschen.')}</span>
            <button className="link" onClick={requestPersist}>
              {tr('Dauerhaft speichern')}
            </button>
          </div>
        )}
      </div>

      <h3 className="section-title">{tr('Backup')}</h3>
      <div className="card stack">
        <p className="muted small">{tr('ZIP-Datei mit deinen Ordnern auf diesem Gerät (ohne geteilte Ordner).')}</p>
        <div className="input-row wrap">
          <button className="btn primary" onClick={doExport} disabled={busy || files.length + folders.length === 0}>
            <Icon name="download" size={18} />{' '}{tr('Backup exportieren')}
          </button>
          <button className="btn ghost" onClick={() => importInput.current?.click()} disabled={busy}>
            <Icon name="upload" size={18} />{' '}{tr('Backup importieren')}
          </button>
          <input
            ref={importInput}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setPendingImport(f);
              e.target.value = '';
            }}
          />
        </div>
        {status && <p className={`notice ${status.kind}`}>{status.text}</p>}
      </div>

      <h3 className="section-title">{tr('Gefahrenzone')}</h3>
      <div className="card stack">
        <button className="btn ghost danger" onClick={wipe} disabled={busy}>
          <Icon name="trash" size={18} />{' '}{tr('Alle Daten auf diesem Gerät löschen')}
        </button>
      </div>

      <p className="muted small center-text">{tr('Lernapp · Version {0}', __APP_VERSION__)}</p>

      {pendingImport && (
        <Sheet title={tr('Backup importieren')} onClose={() => setPendingImport(null)}>
          <p className="muted">
            „{pendingImport.name}“ ({formatSize(pendingImport.size)})
          </p>
          <button className="card card-btn row-card" onClick={() => doImport(false)}>
            <Icon name="plus" />
            <div className="card-main">
              <strong>{tr('Hinzufügen')}</strong>
              <span className="muted small">{tr('Vorhandene Ordner bleiben, das Backup kommt zusätzlich dazu.')}</span>
            </div>
          </button>
          <button className="card card-btn row-card" onClick={() => doImport(true)}>
            <Icon name="trash" />
            <div className="card-main">
              <strong>{tr('Alles ersetzen')}</strong>
              <span className="muted small">{tr('Löscht zuerst alle Daten auf diesem Gerät und stellt dann das Backup her.')}</span>
            </div>
          </button>
        </Sheet>
      )}
    </section>
  );
}

/** Belegter Server-Speicher (kostenloser Tarif: ca. 1 GB für alle Konten zusammen). */
function ServerStorage() {
  const { user } = useAuth();
  const { online, files } = useLibrary();
  const [used, setUsed] = useState<number | null>(null);
  const sharedCount = files.filter((f) => f.shareId).length;

  useEffect(() => {
    if (!user || !online) return;
    let alive = true;
    serverUsage().then((n) => alive && setUsed(n));
    return () => {
      alive = false;
    };
  }, [user, online, sharedCount]);

  if (!user || used == null) return null;
  const pct = Math.min(100, (used / SERVER_LIMIT) * 100);
  const level = pct >= 95 ? 'critical' : pct >= 80 ? 'warning' : 'good';

  return (
    
    <>
      <h3 className="section-title">{tr('Server-Speicher')}</h3>
      <div className="card stack">
        <div>
          <div className="meter wide">
            <div className={`meter-fill ${level === 'good' ? '' : level}`} style={{ width: `${pct.toFixed(1)}%` }} />
          </div>
          <p className="muted small">
            {tr('ca. {0} von {1} belegt (alle Konten zusammen)', formatSize(used), formatSize(SERVER_LIMIT))}
          </p>
        </div>
        {level === 'warning' && <p className="notice warning">{tr('Der Server wird langsam voll.')}</p>}
        {level === 'critical' && (
          <p className="notice critical">{tr('Der Server ist fast voll – lösche nicht mehr gebrauchte Dateien.')}</p>
        )}
      </div>
    </>
  );
}
