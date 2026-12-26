import type { FileItem, Folder } from '../domain/types';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { fileKind, type FileKind } from '../lib/files';
import { Icon, type IconName } from './Icon';
import { openLightbox } from './Lightbox';
import { tr } from '../i18n';

/** Macht ein Vorschaubild antippbar (groß anzeigen), ohne den Klick an die Karte weiterzugeben. */
const zoomProps = (open: () => void, label: string) => {
  const run = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    open();
  };
  return {
    role: 'button',
    tabIndex: 0,
    title: tr('Vergrößern'),
    'aria-label': tr('{0} vergrößern', label),
    onClick: run,
    onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && run(e),
  };
};

const KIND_ICON: Record<FileKind, IconName> = {
  image: 'image',
  pdf: 'pdf',
  text: 'text',
  video: 'video',
  audio: 'audio',
  presentation: 'presentation',
  document: 'document',
  spreadsheet: 'spreadsheet',
  archive: 'archive',
  flashcards: 'cards',
  quiz: 'quiz',
  richtext: 'richdoc',
  chart: 'chart',
  wheel: 'wheel',
  gaps: 'gaps',
  other: 'file',
};

/** Feste Farbe pro Ordner (aus der ID bzw. dem Namen), damit man Ordner auf einen Blick unterscheidet. */
const toneOf = (key: string) => {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h % 4;
};

export function FolderThumb({ folder, size = 'md', expand }: { folder: Pick<Folder, 'imageId'> & { name?: string; id?: string }; size?: 'md' | 'lg'; expand?: boolean }) {
  const url = useBlobUrl(folder.imageId);
  const zoom = expand && url ? zoomProps(() => openLightbox({ src: url, alt: folder.name }), tr('Ordnerbild')) : {};
  return (
    <span className={`thumb folder-thumb tone-${toneOf(folder.id ?? folder.name ?? '')} ${size}${expand && url ? ' zoomable' : ''}`} {...zoom}>
      {url ? <img src={url} alt="" /> : <Icon name="folder" size={size === 'lg' ? 30 : 22} />}
    </span>
  );
}

export function FileThumb({ file, expand }: { file: FileItem; expand?: boolean }) {
  const url = useBlobUrl(file.thumbId);
  const kind = fileKind(file);
  // Groß wird das Original nachgeladen (die Vorschau ist nur klein).
  const zoom = expand && url ? zoomProps(() => openLightbox({ src: url, fullId: file.blobId, alt: file.name }), tr('Bild')) : {};
  return (
    <span className={`thumb file-thumb kind-${kind}${expand && url ? ' zoomable' : ''}`} {...zoom}>
      {url ? <img src={url} alt="" /> : <Icon name={KIND_ICON[kind]} size={22} />}
    </span>
  );
}

export const kindIcon = (k: FileKind) => KIND_ICON[k];
