import { DraftHost } from './features/drafts/DraftHost';
import { useRef, useState } from 'react';
import { Icon, type IconName } from './components/Icon';
import { InstallBanner } from './components/InstallBanner';
import { HandoverBanner } from './features/account/HandoverBanner';
import { NotificationPrompt } from './features/notifications/NotificationPrompt';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LightboxHost } from './components/Lightbox';
import { BellTrail } from './features/news/BellTrail';
import { FoldersView } from './features/folders/FoldersView';
import { UploadView } from './features/upload/UploadView';
import { SettingsView } from './features/settings/SettingsView';
import { folderHash, navigate, useRoute, type Tab } from './lib/router';
import { useLibrary } from './state/Library';
import { tr } from './i18n';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'ordner', label: tr('Ordner'), icon: 'folder' },
  { id: 'hochladen', label: tr('Hochladen'), icon: 'upload' },
  { id: 'einstellungen', label: tr('Einstellungen'), icon: 'settings' },
];

export function App() {
  const route = useRoute();
  const { ready, error, unread } = useLibrary();
  const tab = route.tab;
  // Richtung des letzten Tabwechsels (für die Einschub-Animation).
  const [slide, setSlide] = useState<'left' | 'right' | null>(null);

  // Zuletzt geöffneter Ort im Ordner-Tab (Ordner, "Geteilte Ordner" …) – beim Zurückkehren dorthin.
  const lastOrdner = useRef('#ordner');
  if (tab === 'ordner') lastOrdner.current = folderHash(route.folderId);

  const go = (t: Tab, from: 'tap' | 'swipe' = 'tap') => {
    const dir = TABS.findIndex((x) => x.id === t) > TABS.findIndex((x) => x.id === tab) ? 'left' : 'right';
    setSlide(from === 'swipe' && t !== tab ? dir : null);
    // Von einem anderen Tab: zurück an den zuletzt geöffneten Ort. Erneutes Tippen auf "Ordner" führt zur Übersicht.
    if (t === 'ordner' && tab !== 'ordner') navigate(lastOrdner.current);
    else if (t === 'ordner' && route.folderId) navigate(lastOrdner.current = '#ordner');
    else navigate(`#${t}`);
    window.scrollTo({ top: 0 });
  };

  // Nach links/rechts wischen wechselt zwischen den Tabs.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    if (e.touches.length !== 1 || target.closest('.sheet-backdrop, input, textarea, select, .viewer, [data-no-swipe]')) {
      touch.current = null;
      return;
    }
    const p = e.touches[0];
    touch.current = { x: p.clientX, y: p.clientY, t: Date.now() };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - start.t > 700) return;
    const i = TABS.findIndex((x) => x.id === tab);
    const next = TABS[i + (dx < 0 ? 1 : -1)];
    if (next) go(next.id, 'swipe');
  };

  return (
    <div className="app" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <nav className="nav" aria-label={tr('Bereiche')}>
        <div className="nav-brand">Lernapp</div>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`nav-item ${tab === t.id ? 'active' : ''}`}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => go(t.id)}
          >
            <span className="nav-icon">
              <Icon name={t.icon} size={22} />
              {t.id === 'ordner' && unread.size > 0 && <span className="unread-dot" aria-label={tr('Neues in geteilten Ordnern')} />}
            </span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <main className={`main${slide ? ` slide-${slide}` : ''}`} key={`${tab}:${route.folderId ?? ''}`}>
        <InstallBanner />
        {error && <div className="notice critical">{error}</div>}
        {!ready ? (
          <p className="muted">{tr('Lädt …')}</p>
        ) : (
          <ErrorBoundary>
            <HandoverBanner />
            <NotificationPrompt />
            {tab === 'ordner' && <FoldersView folderId={route.folderId} fileId={route.fileId} openComments={route.comments} />}
            {tab === 'hochladen' && <UploadView />}
            {tab === 'einstellungen' && <SettingsView />}
          </ErrorBoundary>
        )}
      </main>
      <BellTrail />
      <LightboxHost />
      <DraftHost />
    </div>
  );
}
