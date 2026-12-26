import { useEffect, useState } from 'react';
import type { FileItem } from '../../domain/types';
import { pathOf } from '../../domain/tree';
import { loadBlob } from '../../storage/blobs';
import { useLibrary } from '../../state/Library';
import { Icon } from '../../components/Icon';
import { downloadBlob, fileKind, formatDate, formatSize, fullName, isTouchDevice, KIND_LABEL, shownName } from '../../lib/files';
import { PdfView } from './PdfView';
import { useBackToClose } from '../../lib/router';
import { FileEditorSheet } from './FileEditorSheet';
import { CardsPanel, QuizPanel } from '../study/StudyPanels';
import { DocPanel } from '../docs/DocPanel';
import { ShareSheet } from '../share/ShareSheet';
import { CommentsToggle } from '../comments/Comments';
import { ChangesBanner } from '../changes/ChangesBanner';
import { DraftBar } from '../drafts/DraftBar';
import { cloudEnabled } from '../../cloud/supabase';
import { ChartPanel } from '../charts/ChartPanel';
import { WheelPanel } from '../wheel/WheelPanel';
import { openLightbox } from '../../components/Lightbox';
import { GapsPanel } from '../gaps/GapsPanel';
import { NotePanel } from './NoteSheet';
import { RailSlot } from '../../components/SideRail';
import { LANG, tr } from '../../i18n';

const MAX_TEXT = 2 * 1024 * 1024;

/** Vollbild-Ansicht einer Datei mit Vorschau und Aktionen. */
export function FileViewer({ file: initial, onClose, openComments }: { file: FileItem; onClose: () => void; openComments?: boolean }) {
  const [railSlot, setRailSlot] = useState<HTMLDivElement | null>(null);
  const { files, folders, me, userName, isOrphan } = useLibrary();
  // Immer die aktuelle Version (nach Umbenennen/Verschieben).
  const file = files.find((f) => f.id === initial.id);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string>();
  const [text, setText] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [missing, setMissing] = useState(false);
  // Personen: wer die Datei sieht (über ihren Ordner) – neue Personen sehen nur diese Datei.
  const [sharing, setSharing] = useState(false);

  const kind = fileKind(initial);
  const readsText = kind === 'text' || kind === 'flashcards' || kind === 'quiz' || kind === 'richtext' || kind === 'chart' || kind === 'wheel' || kind === 'gaps';
  useBackToClose(onClose);

  // Neu laden, wenn sich der Inhalt ändert (z. B. Karteikarten bearbeitet).
  const blobId = file?.blobId ?? initial.blobId;
  const version = file?.updatedAt ?? initial.updatedAt;
  useEffect(() => {
    let u: string | undefined;
    let alive = true;
    loadBlob(blobId).then(async (b) => {
      if (!alive) return;
      if (!b) return setMissing(true);
      setBlob(b);
      u = URL.createObjectURL(b);
      setUrl(u);
      // Eigene Lern-Dateien immer lesen (Dokumente mit Bildern können groß sein), andere Texte nur bis 2 MB.
      if (readsText && (kind !== 'text' || b.size <= MAX_TEXT)) setText(await b.text());
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [blobId, version, readsText, kind]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    if (!file) onClose(); // gelöscht
  }, [file, onClose]);
  if (!file) return null;

  const name = fullName(file);
  const title = shownName(file);
  // Kommentare gibt es für Dateien auf dem Server (geteilt oder „Auf allen Geräten“).
  const canComment = cloudEnabled && !!file.shareId && !!me && !isOrphan(file.folderId);
  // „Senden“ = an eine andere App übergeben (System-Teilen-Menü, z. B. WhatsApp, Mail). Nur auf Handys/Tablets –
  // am PC ist das Menü oft nicht vorhanden oder tut nichts. Mit Personen teilt man über den Ordner.
  const shareable = (() => {
    if (!blob || !isTouchDevice || !navigator.canShare) return false;
    try {
      return navigator.canShare({ files: [new File([blob], name, { type: file.mime })] });
    } catch {
      return false;
    }
  })();

  const share = async () => {
    if (!blob) return;
    try {
      await navigator.share({ files: [new File([blob], name, { type: file.mime })], title: file.name });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return; // abgebrochen
      alert(tr('Senden hat nicht geklappt – die Datei wird stattdessen heruntergeladen.'));
      downloadBlob(blob, name);
    }
  };
  // In neuem Tab öffnen: nur Formate, die keinen Code ausführen können (PDF, Fotos, Video, Audio) direkt – alles andere
  // (z. B. HTML oder SVG aus geteilten Ordnern) als reinen Text. Sonst liefe fremder Code mit den Rechten der App.
  const open = () => {
    if (!blob) return;
    const safe = /^(application\/pdf|image\/(png|jpe?g|gif|webp|avif|bmp)|video\/|audio\/)/i.test(blob.type) ? blob : new Blob([blob], { type: 'text/plain;charset=utf-8' });
    const u = URL.createObjectURL(safe);
    window.open(u, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(u), 60_000);
  };

  let body: React.ReactNode;
  if (missing)
    body = (
      <p className="notice critical">
        {file.shareId ? tr('Die Datei konnte nicht geladen werden – bist du online?') : tr('Der Inhalt dieser Datei wurde nicht gefunden.')}
      </p>
    );
  else if (!blob || !url) body = <p className="muted">{tr('Lädt …')}</p>;
  else if (kind === 'image')
    body = (
      <img
        className="viewer-media zoomable"
        src={url}
        alt={file.name}
        title={tr('Vergrößern')}
        onClick={() => openLightbox({ src: url, alt: file.name })}
      />
    );
  else if (kind === 'video') body = <video className="viewer-media" src={url} controls playsInline />;
  else if (kind === 'audio') body = <audio className="viewer-audio" src={url} controls />;
  else if (kind === 'pdf') body = <PdfView blob={blob} />;
  else if (kind === 'text' && text !== null) body = <NotePanel file={file} text={text} />;
  else if (kind === 'flashcards' && text !== null) body = <CardsPanel file={file} text={text} />;
  else if (kind === 'quiz' && text !== null) body = <QuizPanel file={file} text={text} />;
  else if (kind === 'richtext' && text !== null) body = <DocPanel file={file} text={text} />;
  else if (kind === 'chart' && text !== null) body = <ChartPanel file={file} text={text} />;
  else if (kind === 'wheel' && text !== null) body = <WheelPanel file={file} text={text} />;
  else if (kind === 'gaps' && text !== null) body = <GapsPanel file={file} text={text} />;
  else
    body = (
      <div className="empty viewer-fallback">
        <p className="empty-title">{tr('Keine Vorschau für {0}', kind === 'other' || LANG !== 'de' ? tr('diesen Dateityp') : `${KIND_LABEL[kind]}en`)}</p>
        <p className="muted">{tr('Öffne die Datei mit einer passenden App auf deinem Gerät.')}</p>
        <div className="input-row center">
          {shareable && (
            <button className="btn primary" onClick={share}>
              <Icon name="share" size={18} />{' '}{tr('Öffnen mit …')}
            </button>
          )}
          <button className={`btn ${shareable ? 'ghost' : 'primary'}`} onClick={() => downloadBlob(blob, name)}>
            <Icon name="download" size={18} />{' '}{tr('Herunterladen')}
          </button>
        </div>
      </div>
    );

  const where = pathOf(folders, file.folderId).map((p) => p.name).join(' / ');

  return (
    <div className="viewer" data-kind={kind} role="dialog" aria-modal="true" aria-label={title}>
      <header className="viewer-header">
        <button className="icon-btn" aria-label={tr('Schließen')} onClick={onClose}>
          <Icon name="back" />
        </button>
        <div className="viewer-title">
          <strong className="wrap-text">{title}</strong>
          <span className="muted small ellipsis">
            {KIND_LABEL[kind]} · {formatSize(file.size)} · {formatDate(file.createdAt)}
          </span>
        </div>
        {(kind === 'pdf' || kind === 'image' || kind === 'text' || kind === 'video' || kind === 'audio') && (
          <button className="icon-btn" aria-label={tr('In neuem Tab öffnen')} title={tr('In neuem Tab öffnen')} onClick={open} disabled={!url}>
            <Icon name="open" />
          </button>
        )}
        {cloudEnabled && !isOrphan(file.folderId) && (
          <button className="icon-btn" aria-label={tr('Personen')} title={tr('Personen')} onClick={() => setSharing(true)}>
            <Icon name="users" />
          </button>
        )}
        {shareable && (
          <button className="icon-btn" aria-label={tr('An andere App senden')} title={tr('An andere App senden')} onClick={share}>
            <Icon name="share" />
          </button>
        )}
        <button className="icon-btn" aria-label={tr('Herunterladen')} title={tr('Herunterladen')} onClick={() => blob && downloadBlob(blob, name)} disabled={!blob}>
          <Icon name="download" />
        </button>
        <button className="icon-btn" aria-label={tr('Details')} title={tr('Details')} onClick={() => setEditing(true)}>
          <Icon name="info" />
        </button>
      </header>
      {/* Handy: Aktions-Knöpfe (Bearbeiten, Quiz starten …) hier fest unter der Kopfzeile, siehe SideRail */}
      <div className="viewer-actions" ref={setRailSlot} />
      <RailSlot.Provider value={railSlot}>
      <div className="viewer-body">
        {(file.description || where) && (
          <div className="viewer-info">
            {file.description && <p className="break">{file.description}</p>}
            <p className="muted small">
              <Icon name="folder" size={14} /> {where}
              {file.shareId && tr(' · hinzugefügt von {0}', file.createdBy === me?.id ? tr('dir') : userName(file.createdBy))}
            </p>
          </div>
        )}
        <DraftBar file={file} />
        {file.shareId && <ChangesBanner file={file} />}
        {body}
      </div>
      </RailSlot.Provider>
      {canComment && <CommentsToggle file={file} initialOpen={openComments} />}
      {editing && <FileEditorSheet file={file} onClose={() => setEditing(false)} />}
      {sharing && <ShareSheet file={file} onClose={() => setSharing(false)} />}
    </div>
  );
}
