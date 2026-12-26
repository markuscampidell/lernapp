import type { FileItem } from '../domain/types';
import { LOCALE, tr } from '../i18n';

export type FileKind =
  | 'image'
  | 'pdf'
  | 'text'
  | 'video'
  | 'audio'
  | 'presentation'
  | 'document'
  | 'spreadsheet'
  | 'archive'
  | 'flashcards'
  | 'quiz'
  | 'richtext'
  | 'chart'
  | 'wheel'
  | 'gaps'
  | 'other';

const EXT: Record<string, FileKind> = {
  // Eigene Lern-Dateien der App (siehe src/features/study/format.ts)
  karten: 'flashcards',
  quiz: 'quiz',
  dokument: 'richtext',
  diagramm: 'chart',
  gluecksrad: 'wheel',
  lueckentext: 'gaps',
  pdf: 'pdf',
  ppt: 'presentation', pptx: 'presentation', odp: 'presentation', key: 'presentation', pps: 'presentation', ppsx: 'presentation',
  doc: 'document', docx: 'document', odt: 'document', rtf: 'document', pages: 'document',
  xls: 'spreadsheet', xlsx: 'spreadsheet', ods: 'spreadsheet', csv: 'spreadsheet', numbers: 'spreadsheet',
  zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive',
  txt: 'text', md: 'text', markdown: 'text', json: 'text', xml: 'text', html: 'text', htm: 'text', css: 'text',
  js: 'text', ts: 'text', py: 'text', java: 'text', c: 'text', cpp: 'text', h: 'text', hpp: 'text', tex: 'text',
  log: 'text', yml: 'text', yaml: 'text', ini: 'text', sql: 'text', sh: 'text',
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', bmp: 'image', svg: 'image', heic: 'image', heif: 'image', avif: 'image',
  mp4: 'video', mov: 'video', webm: 'video', mkv: 'video', avi: 'video', m4v: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', weba: 'audio', ogg: 'audio', flac: 'audio', aac: 'audio', opus: 'audio',
};

export function kindOf(mime: string, ext: string): FileKind {
  const byExt = EXT[ext.toLowerCase()];
  if (byExt) return byExt;
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('text/') || mime === 'application/json') return 'text';
  if (mime.includes('presentation') || mime.includes('powerpoint')) return 'presentation';
  if (mime.includes('spreadsheet') || mime.includes('excel')) return 'spreadsheet';
  if (mime.includes('word') || mime.includes('opendocument.text')) return 'document';
  if (mime.includes('zip') || mime.includes('compressed')) return 'archive';
  return 'other';
}

export const KIND_LABEL: Record<FileKind, string> = {
  image: tr('Bild'),
  pdf: tr('PDF'),
  text: tr('Text'),
  video: tr('Video'),
  audio: tr('Audio'),
  presentation: tr('Präsentation'),
  document: tr('Dokument'),
  spreadsheet: tr('Tabelle'),
  archive: tr('Archiv'),
  flashcards: tr('Karteikarten'),
  quiz: tr('Quiz'),
  richtext: tr('Text-Dokument'),
  chart: tr('Diagramm'),
  wheel: tr('Glücksrad'),
  gaps: tr('Lückentext'),
  other: tr('Datei'),
};

export const fileKind = (f: Pick<FileItem, 'mime' | 'ext'>) => kindOf(f.mime, f.ext);

/** "Skript Analysis.pdf" -> { name: "Skript Analysis", ext: "pdf" } */
export function splitName(filename: string): { name: string; ext: string } {
  const i = filename.lastIndexOf('.');
  if (i <= 0 || i === filename.length - 1) return { name: filename, ext: '' };
  return { name: filename.slice(0, i), ext: filename.slice(i + 1).toLowerCase() };
}

export const fullName = (f: Pick<FileItem, 'name' | 'ext'>) => (f.ext ? `${f.name}.${f.ext}` : f.name);
/** Name zum Anzeigen: bei den App-eigenen Dateien (Karteikarten, Quiz …) ohne Endung – die Art steht ohnehin daneben. */
export const shownName = (f: FileItem) => (APP_KINDS.includes(fileKind(f)) ? f.name : fullName(f));
const APP_KINDS: string[] = ['flashcards', 'quiz', 'richtext', 'chart', 'wheel', 'gaps'];

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let u = 0;
  // Ab 1000 schon die nächste Einheit – sonst stünde z. B. „1.006 KB“ da (sieht im Deutschen wie gut 1 KB aus).
  while (v >= 1000 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toLocaleString(LOCALE, { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[u]}`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Verkleinert ein Bild zu einem JPEG (für Vorschaubilder). Gibt undefined zurück, wenn der Browser das Format nicht lesen kann. */
export async function makeThumbnail(blob: Blob, max = 320): Promise<Blob | undefined> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return await new Promise<Blob | undefined>((res) => canvas.toBlob((b) => res(b ?? undefined), 'image/jpeg', 0.82));
  } catch {
    return undefined;
  }
}

// ---------- Fotos verkleinern (vor dem Hochladen auf den Server) ----------
const SHRINK_MAX = 2048; // längste Seite in Pixeln – reicht zum Lesen und Zoomen
const SHRINK_MIN_BYTES = 400 * 1024; // kleinere Bilder bleiben, wie sie sind
const SHRINKABLE = /^image\/(jpeg|png|webp|heic|heif|avif|bmp)$/i;

/**
 * Verkleinert große Fotos (höchstens 2048 px, JPEG). Gibt das Original zurück, wenn es klein genug ist,
 * kein passendes Bild ist (z. B. GIF/SVG), Transparenz hat oder die Verkleinerung kaum etwas spart.
 */
export async function shrinkImage(blob: Blob, mime: string, ext: string): Promise<{ blob: Blob; mime: string; ext: string }> {
  const keep = { blob, mime, ext };
  if (blob.size < SHRINK_MIN_BYTES || !SHRINKABLE.test(mime)) return keep;
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, SHRINK_MAX / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    // Durchsichtige Bilder (Logos, Grafiken) nicht in JPEG umwandeln – das gäbe schwarze/weiße Flächen.
    if (!/jpe?g|heic|heif/i.test(mime)) {
      const px = ctx.getImageData(0, 0, w, h).data;
      for (let i = 3; i < px.length; i += 4) if (px[i] < 255) return keep;
    }
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    if (!out || out.size > blob.size * 0.9) return keep;
    return { blob: out, mime: 'image/jpeg', ext: /^jpe?g$/i.test(ext) ? ext : 'jpg' };
  } catch {
    return keep;
  }
}

/** Datei herunterladen bzw. an das System übergeben. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---------- Dateiauswahl ----------
const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
export const isTouchDevice = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/**
 * Chrome auf Android zeigt bei <input type="file"> ohne `accept` (oder sobald Bild-/Video-/Audio-Typen
 * erlaubt sind) nur "Kamera" und "Fotos und Videos". Nur mit reinen Dokument-Typen öffnet es direkt den
 * Dateimanager (Downloads, Google Drive usw.).
 * Am PC bleibt `accept` leer, damit alle Dateien wählbar sind.
 */
export const DOCUMENT_ACCEPT = isAndroid
  ? [
      'application/pdf', '.pdf',
      'application/msword', '.doc',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx',
      'application/vnd.ms-powerpoint', '.ppt',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx',
      'application/vnd.ms-excel', '.xls',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx',
      'application/vnd.oasis.opendocument.text', '.odt',
      'application/vnd.oasis.opendocument.presentation', '.odp',
      'application/vnd.oasis.opendocument.spreadsheet', '.ods',
      'application/rtf', '.rtf',
      'text/plain', '.txt', 'text/markdown', '.md', 'text/csv', '.csv', 'text/html', 'application/json',
      'application/zip', '.zip',
      'application/x-7z-compressed', '.7z', 'application/vnd.rar', '.rar',
      'application/epub+zip', '.epub',
      'application/octet-stream',
    ].join(',')
  : undefined;
