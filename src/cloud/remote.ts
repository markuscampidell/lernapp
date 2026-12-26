// Zugriff auf geteilte Ordner in Supabase. Alle Rechte prüft zusätzlich der Server (supabase/schema.sql).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Access, FileItem, Folder } from '../domain/types';
import { subtreeIds } from '../domain/tree';
import { newId } from '../lib/id';
import { formatSize, fullName, kindOf, makeThumbnail, shrinkImage, splitName } from '../lib/files';
import { cacheBlob, forgetCached, isRemoteBlob, REMOTE, remotePath } from '../storage/blobs';
import type { Bundle, FolderInput, NewFileInput } from '../state/bundle';
import { clean } from '../state/local';
import { BUCKET, check, friendly, MAX_UPLOAD, SERVER_LIMIT, supabase } from './supabase';
import { trServer, tr } from '../i18n';

export interface Profile {
  id: string;
  username: string;
  /** Profilbild im öffentlichen Bucket "avatars" (siehe supabase/006_profilbilder.sql). */
  avatarPath?: string | null;
}
export interface Share {
  id: string;
  ownerId: string;
  rootId: string;
  createdAt: string;
  /** Ordner eines anderen (eigenen) geteilten Ordners, in dem dieser liegt – dann sehen ihn auch dessen Personen. */
  inside?: string | null;
}
export interface Member {
  shareId: string;
  userId: string;
  addedAt: string;
}
/** Geteilte Ordner, die mir jemand beim Löschen seines Kontos übergeben hat (noch nicht entschieden). */
export interface Handover {
  id: string;
  fromName: string;
  createdAt: string;
  expiresAt: string;
  shareIds: string[];
}
export interface Snapshot {
  userId: string;
  profiles: Profile[];
  shares: Share[];
  members: Member[];
  /** Ordner wie gespeichert: der oberste geteilte Ordner hat parentId === null. */
  folders: Folder[];
  files: FileItem[];
  /** folderId -> Zeitpunkt, an dem ich den Ordner zuletzt geöffnet habe. */
  seen: Record<string, string>;
  /** An mich übergebene geteilte Ordner (fehlt in älteren zwischengespeicherten Ständen). */
  handovers?: Handover[];
  /** false = supabase/004_konto_loeschen.sql wurde noch nicht ausgeführt. */
  handoversReady?: boolean;
  /** Kommentare (nur wer/wann, für Anzahl und „neu“) – fehlt, solange 009 nicht ausgeführt ist. */
  comments?: CommentMeta[];
  /** Änderungen an geteilten Dateien, die noch nicht alle gesehen haben (fehlt ohne 010). */
  changes?: FileChange[];
  /** IDs der Änderungen, die ich schon gesehen habe. */
  changesSeen?: string[];
}
export interface FileChange {
  id: string;
  fileId: string;
  userId: string | null;
  summary: { unit: string; added: number; removed: number; changed: number }[];
  createdAt: string;
}
export interface CommentMeta {
  fileId: string;
  userId: string | null;
  createdAt: string;
}
export interface Comment extends CommentMeta {
  id: string;
  parentId: string | null;
  body: string;
}

function sb(): SupabaseClient {
  if (!supabase) throw new Error(tr('Kein Server eingerichtet.'));
  return supabase;
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? undefined : String(v));

const toFolder = (r: Row): Folder => ({
  id: String(r.id),
  parentId: (r.parent_id as string | null) ?? null,
  name: String(r.name),
  description: str(r.description),
  imageId: r.image_path ? REMOTE + r.image_path : undefined,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
  shareId: String(r.share_id),
  createdBy: (r.created_by as string | null) ?? null,
  updatedBy: (r.updated_by as string | null) ?? null,
  access: (r.access as Access | null) ?? null,
});

const toFile = (r: Row): FileItem => ({
  id: String(r.id),
  folderId: String(r.folder_id),
  name: String(r.name),
  ext: String(r.ext ?? ''),
  description: str(r.description),
  mime: String(r.mime),
  size: Number(r.size) || 0,
  blobId: REMOTE + r.blob_path,
  thumbId: r.thumb_path ? REMOTE + r.thumb_path : undefined,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
  shareId: String(r.share_id),
  createdBy: (r.created_by as string | null) ?? null,
  updatedBy: (r.updated_by as string | null) ?? null,
  access: (r.access as Access | null) ?? null,
});

/** Liest eine ganze Tabelle (Supabase liefert höchstens 1000 Zeilen pro Anfrage). */
async function selectAll(table: string, order: string[]): Promise<Row[]> {
  const out: Row[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    let q = sb().from(table).select('*');
    order.forEach((c) => (q = q.order(c)));
    const rows = check(await q.range(from, from + PAGE - 1)) as Row[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Übergaben an mich – null, wenn der Server sie noch nicht kennt (004 nicht ausgeführt). */
async function fetchHandovers(): Promise<Handover[] | null> {
  const [h, hs] = await Promise.all([
    sb().from('handovers').select('id, from_name, created_at, expires_at').order('created_at'),
    sb().from('handover_shares').select('handover_id, share_id'),
  ]);
  if (h.error || hs.error) {
    const msg = (h.error ?? hs.error)!.message;
    if (/handover|relation|schema cache|does not exist/i.test(msg)) return null;
    throw new Error(friendly(msg));
  }
  const links = (hs.data ?? []) as Row[];
  return ((h.data ?? []) as Row[]).map((r) => ({
    id: String(r.id),
    fromName: String(r.from_name),
    createdAt: String(r.created_at),
    expiresAt: String(r.expires_at),
    shareIds: links.filter((l) => String(l.handover_id) === String(r.id)).map((l) => String(l.share_id)),
  }));
}

export async function fetchSnapshot(userId: string): Promise<Snapshot> {
  const [profiles, shares, members, folders, files, seen, handovers] = await Promise.all([
    selectAll('profiles', ['id']),
    selectAll('shares', ['id']),
    selectAll('share_members', ['share_id', 'user_id']),
    selectAll('folders', ['id']),
    selectAll('files', ['id']),
    selectAll('seen', ['folder_id']),
    fetchHandovers(),
  ]);
  const [comments, changes] = await Promise.all([fetchCommentMeta(), fetchChanges(userId)]);
  return {
    handovers: handovers ?? [],
    handoversReady: handovers !== null,
    userId,
    profiles: profiles.map((r) => ({ id: String(r.id), username: String(r.username), avatarPath: (r.avatar_path as string | null | undefined) ?? null })),
    shares: shares.map((r) => ({ id: String(r.id), ownerId: String(r.owner_id), rootId: String(r.root_id), createdAt: String(r.created_at), inside: (r.inside as string | null) ?? null })),
    members: members.map((r) => ({ shareId: String(r.share_id), userId: String(r.user_id), addedAt: String(r.added_at) })),
    folders: folders.map(toFolder),
    files: files.map(toFile),
    seen: Object.fromEntries(seen.map((r) => [String(r.folder_id), String(r.seen_at)])),
    comments,
    changes: changes.list,
    changesSeen: changes.seen,
  };
}

/** Änderungen und welche davon ich gesehen habe – leer, wenn 010 noch nicht ausgeführt ist. */
async function fetchChanges(userId: string): Promise<{ list: FileChange[]; seen: string[] }> {
  const [c, s] = await Promise.all([
    sb().from('file_changes').select('id, file_id, user_id, summary, created_at').order('created_at').limit(2000),
    sb().from('file_change_seen').select('change_id').eq('user_id', userId).limit(5000),
  ]);
  if (c.error || s.error) return { list: [], seen: [] };
  return {
    list: ((c.data ?? []) as Row[]).map((r) => ({
      id: String(r.id),
      fileId: String(r.file_id),
      userId: (r.user_id as string | null) ?? null,
      summary: Array.isArray(r.summary) ? (r.summary as FileChange['summary']) : [],
      createdAt: String(r.created_at),
    })),
    seen: ((s.data ?? []) as Row[]).map((r) => String(r.change_id)),
  };
}

/** Zusammenfassung einer Änderung speichern (Fehler, z. B. 010 fehlt, werden ignoriert). */
export async function recordChange(fileId: string, summary: FileChange['summary']): Promise<void> {
  if (!summary.length) return;
  await sb().from('file_changes').insert({ file_id: fileId, summary });
}
/** Änderungen dieser Datei als gesehen markieren (und aufräumen, was alle gesehen haben). */
export async function markChangesSeen(fileId: string): Promise<void> {
  await sb().rpc('mark_changes_seen', { fid: fileId });
}

/** Wer wann wo kommentiert hat (ohne Text) – leer, wenn 009 noch nicht ausgeführt ist. */
async function fetchCommentMeta(): Promise<CommentMeta[]> {
  const out: CommentMeta[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await sb().from('comments').select('file_id, user_id, created_at').order('created_at').range(from, from + 999);
    if (res.error) return out;
    const rows = (res.data ?? []) as Row[];
    rows.forEach((r) => out.push({ fileId: String(r.file_id), userId: (r.user_id as string | null) ?? null, createdAt: String(r.created_at) }));
    if (rows.length < 1000) return out;
  }
}

// ---------- Kommentare ----------
export const COMMENTS_NOT_READY = tr('Kommentare sind auf dem Server noch nicht eingerichtet: Bitte supabase/009_lernstand_kommentare.sql im Supabase „SQL Editor“ ausführen.');
// Nur wenn die Tabelle selbst fehlt, auf SQL 009 verweisen – andere Fehler (z. B. aus Triggern) im Klartext zeigen.
const commentError = (msg: string) =>
  /relation "(public\.)?comments" does not exist|table 'public\.comments' in the schema cache/i.test(msg) ? new Error(COMMENTS_NOT_READY) : new Error(friendly(msg));

export async function fetchComments(fileId: string): Promise<Comment[]> {
  const res = await sb().from('comments').select('id, file_id, user_id, parent_id, body, created_at').eq('file_id', fileId).order('created_at');
  if (res.error) throw commentError(res.error.message);
  return ((res.data ?? []) as Row[]).map((r) => ({
    id: String(r.id),
    fileId: String(r.file_id),
    userId: (r.user_id as string | null) ?? null,
    parentId: (r.parent_id as string | null) ?? null,
    body: String(r.body),
    createdAt: String(r.created_at),
  }));
}
export async function addComment(fileId: string, body: string, parentId: string | null): Promise<void> {
  const res = await sb().from('comments').insert({ file_id: fileId, body, parent_id: parentId });
  if (res.error) throw commentError(res.error.message);
}
export async function deleteComment(id: string): Promise<void> {
  const res = await sb().from('comments').delete().eq('id', id).select('id');
  if (res.error) throw commentError(res.error.message);
  if (!res.data?.length) throw new Error(tr('Dazu hast du keine Berechtigung.'));
}

// ---------- Dateispeicher ----------

/** Ungefähr belegter Server-Speicher aller Konten in Bytes – null, wenn unbekannt (offline, SQL 010 fehlt …). */
export async function serverUsage(): Promise<number | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('storage_usage');
  if (error || data == null) return null;
  const n = Number(data);
  return Number.isFinite(n) ? n : null;
}

/** Bricht vor dem Hochladen ab, wenn der Server dafür (ungefähr) zu voll ist. Ohne Messwert wird nicht blockiert. */
async function ensureSpace(bytes: number): Promise<void> {
  if (bytes <= 0) return;
  const used = await serverUsage();
  if (used == null) return;
  const free = Math.max(0, SERVER_LIMIT - used);
  if (bytes > free) {
    throw new Error(
      tr('Nicht genug Platz auf dem Server: Dafür werden {0} gebraucht, frei sind nur noch ca. {1} ', formatSize(bytes), formatSize(free)) +
        tr('(von {0} für alle Konten zusammen).', formatSize(SERVER_LIMIT)),
    );
  }
}

async function upload(shareId: string, blob: Blob, contentType: string): Promise<string> {
  if (blob.size > MAX_UPLOAD) throw new Error(tr('Datei zu groß – in geteilten Ordnern sind höchstens 50 MB pro Datei möglich.'));
  const path = `${shareId}/${newId()}`;
  const { error } = await sb().storage.from(BUCKET).upload(path, blob, { contentType: contentType || 'application/octet-stream', upsert: false });
  if (error) throw new Error(friendly(error.message));
  // Gleich auf dem Gerät behalten: spart den Download und ist offline lesbar.
  await cacheBlob(REMOTE + path, blob);
  return path;
}

async function removePaths(paths: string[]) {
  const list = [...new Set(paths)];
  for (let i = 0; i < list.length; i += 100) {
    const { error } = await sb().storage.from(BUCKET).remove(list.slice(i, i + 100));
    if (error) console.warn('Dateien konnten nicht entfernt werden', error);
  }
  await forgetCached(list.map((p) => REMOTE + p)).catch(() => {});
}

const pathsOf = (folders: Folder[], files: FileItem[]) =>
  [...folders.map((f) => f.imageId), ...files.flatMap((f) => [f.blobId, f.thumbId])]
    .filter((id): id is string => !!id && isRemoteBlob(id))
    .map(remotePath);

// ---------- Geteilte Ordner & Mitglieder ----------

export async function createShare(rootId: string): Promise<string> {
  const row = check(await sb().from('shares').insert({ root_id: rootId }).select('id').single()) as Row;
  return String(row.id);
}

/** Löscht einen geteilten Ordner für alle (inkl. aller Dateien im Speicher). */
export async function deleteShare(shareId: string, folders: Folder[], files: FileItem[]): Promise<void> {
  const paths = pathsOf(
    folders.filter((f) => f.shareId === shareId),
    files.filter((f) => f.shareId === shareId),
  );
  await removePaths(paths);
  check(await sb().from('shares').delete().eq('id', shareId));
}

/** Legt einen geteilten Ordner in einen Ordner eines anderen eigenen geteilten Ordners (null = nirgends). */
export async function setInside(shareId: string, folderId: string | null): Promise<void> {
  const res = await sb().from('shares').update({ inside: folderId }).eq('id', shareId).select('id');
  if (res.error) {
    if (/inside/.test(res.error.message) && /column|schema/i.test(res.error.message))
      throw new Error(tr('Der Server ist noch nicht bereit: Bitte supabase/003_verschachtelt.sql im Supabase „SQL Editor“ ausführen.'));
    throw new Error(friendly(res.error.message));
  }
  expectAll(res.data, 1);
}

export async function addMembers(shareId: string, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  check(await sb().from('share_members').upsert(userIds.map((user_id) => ({ share_id: shareId, user_id })), { ignoreDuplicates: true }));
}

export async function removeMember(shareId: string, userId: string): Promise<void> {
  check(await sb().from('share_members').delete().eq('share_id', shareId).eq('user_id', userId));
}

export async function markSeen(folderId: string): Promise<string> {
  return String(check(await sb().rpc('mark_seen', { folder: folderId })));
}

// ---------- Ordner & Dateien ----------

/** Prüft, dass wirklich alle Zeilen betroffen waren (sonst hat der Server es wegen fehlender Rechte verweigert). */
function expectAll(rows: unknown, n: number) {
  if (!Array.isArray(rows) || rows.length < n) throw new Error(tr('Dazu hast du keine Berechtigung (oder der Eintrag wurde inzwischen geändert).'));
}

export async function createFolder(shareId: string, parentId: string, input: FolderInput): Promise<Folder> {
  const image = input.image ? await makeThumbnail(input.image, 480) : undefined;
  const image_path = image ? await upload(shareId, image, 'image/jpeg') : null;
  const row = check(
    await sb()
      .from('folders')
      .insert({ id: newId(), share_id: shareId, parent_id: parentId, name: input.name.trim(), description: clean(input.description) ?? null, image_path })
      .select()
      .single(),
  ) as Row;
  return toFolder(row);
}

export async function updateFolder(folder: Folder, input: FolderInput): Promise<void> {
  const shareId = folder.shareId!;
  const patch: Row = { name: input.name.trim(), description: clean(input.description) ?? null };
  if (input.image !== undefined) {
    const image = input.image ? await makeThumbnail(input.image, 480) : undefined;
    patch.image_path = image ? await upload(shareId, image, 'image/jpeg') : null;
  }
  expectAll(check(await sb().from('folders').update(patch).eq('id', folder.id).select('id')), 1);
  if (input.image !== undefined && folder.imageId) await removePaths([remotePath(folder.imageId)]);
}

export async function addFiles(shareId: string, folderId: string, input: NewFileInput[], onProgress?: (done: number) => void): Promise<void> {
  // Große Fotos vorher verkleinern – spart Platz auf dem Server und Datenvolumen beim Öffnen.
  const items: NewFileInput[] = [];
  for (const it of input) {
    const split = splitName(it.filename);
    const small = await shrinkImage(it.file, it.file.type, split.ext);
    if (small.blob === it.file) items.push(it);
    else {
      const filename = `${split.name}.${small.ext}`;
      items.push({ ...it, filename, file: new File([small.blob], filename, { type: small.mime }) });
    }
  }
  await ensureSpace(items.reduce((n, it) => n + it.file.size, 0));
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const split = splitName(it.filename);
    const mime = it.file.type || 'application/octet-stream';
    const name = (it.name ?? '').trim() || split.name;
    if (it.file.size > MAX_UPLOAD) throw new Error(tr('„{0}“ ist zu groß – in geteilten Ordnern sind höchstens 50 MB pro Datei möglich.', fullName({ name, ext: split.ext })));
    const thumb = kindOf(mime, split.ext) === 'image' ? await makeThumbnail(it.file) : undefined;
    const blob_path = await upload(shareId, it.file, mime);
    const thumb_path = thumb ? await upload(shareId, thumb, 'image/jpeg') : null;
    const res = await sb().from('files').insert({
      id: newId(),
      share_id: shareId,
      folder_id: folderId,
      name,
      ext: split.ext,
      description: clean(it.description) ?? null,
      mime,
      size: it.file.size,
      blob_path,
      thumb_path,
    });
    if (res.error) {
      await removePaths([blob_path, ...(thumb_path ? [thumb_path] : [])]);
      throw new Error(friendly(res.error.message));
    }
    onProgress?.(i + 1);
  }
}

export async function updateFile(file: FileItem, patch: { name?: string; description?: string }): Promise<void> {
  const row: Row = {};
  if (patch.name !== undefined) row.name = patch.name.trim() || file.name;
  if (patch.description !== undefined) row.description = clean(patch.description) ?? null;
  expectAll(check(await sb().from('files').update(row).eq('id', file.id).select('id')), 1);
}

/** Aktueller Stand des Inhalts einer geteilten Datei (zum Erkennen, ob jemand anderes inzwischen gespeichert hat). */
export async function contentInfo(fileId: string): Promise<{ blobPath: string; updatedBy: string | null } | null> {
  const rows = check(await sb().from('files').select('blob_path, updated_by').eq('id', fileId).limit(1)) as Row[] | null;
  const r = rows?.[0];
  return r ? { blobPath: String(r.blob_path), updatedBy: (r.updated_by as string | null) ?? null } : null;
}

/** Inhalt einer geteilten Datei ersetzen: neue Datei hochladen, Eintrag umstellen, alte Datei entfernen. */
export async function replaceContent(file: FileItem, blob: Blob, name?: string): Promise<void> {
  await ensureSpace(blob.size - (file.size || 0));
  const blob_path = await upload(file.shareId!, blob, file.mime);
  const res = await sb().from('files').update({ blob_path, size: blob.size, name: name?.trim() || file.name }).eq('id', file.id).select('id');
  if (res.error || !res.data?.length) {
    await removePaths([blob_path]);
    throw new Error(res.error ? friendly(res.error.message) : tr('Dazu hast du keine Berechtigung.'));
  }
  if (isRemoteBlob(file.blobId)) await removePaths([remotePath(file.blobId)]);
}

/** Was andere Mitglieder mit einem Eintrag tun dürfen (null = wie der Ordner). */
export async function setAccess(kind: 'folders' | 'files', id: string, access: Access | null): Promise<void> {
  expectAll(check(await sb().from(kind).update({ access }).eq('id', id).select('id')), 1);
}

export async function moveMany(folderIds: string[], fileIds: string[], targetId: string): Promise<void> {
  if (folderIds.length) expectAll(check(await sb().from('folders').update({ parent_id: targetId }).in('id', folderIds).select('id')), folderIds.length);
  if (fileIds.length) expectAll(check(await sb().from('files').update({ folder_id: targetId }).in('id', fileIds).select('id')), fileIds.length);
}

/**
 * Löscht Ordner (samt Inhalt) und Dateien. folders/files = aktueller Gesamtstand, um die Speicherpfade zu finden.
 * Übergebene IDs sollten bereits "oberste" sein (keine Datei/kein Ordner, der ohnehin mitgelöscht wird).
 */
export async function deleteMany(folders: Folder[], files: FileItem[], folderIds: string[], fileIds: string[]): Promise<void> {
  const inside = new Set<string>();
  folderIds.forEach((id) => subtreeIds(folders, id).forEach((x) => inside.add(x)));
  const goneFolders = folders.filter((f) => inside.has(f.id));
  const goneFiles = files.filter((f) => inside.has(f.folderId) || fileIds.includes(f.id));
  if (fileIds.length) expectAll(check(await sb().from('files').delete().in('id', fileIds).select('id')), fileIds.length);
  if (folderIds.length) expectAll(check(await sb().from('folders').delete().in('id', folderIds).select('id')), folderIds.length);
  await removePaths(pathsOf(goneFolders, goneFiles));
}

/** Lädt ein Bündel in einen geteilten Ordner hoch (IDs bleiben erhalten). targetId null = neuer oberster Ordner. */
export async function importBundle(shareId: string, targetId: string | null, original: Bundle, onProgress?: (done: number) => void): Promise<void> {
  // Große Fotos vorher verkleinern (die Kopie auf dem Server – nicht die Datei auf dem Gerät).
  const files: Bundle['files'] = [];
  for (const f of original.files) {
    const small = await shrinkImage(f.blob, f.mime, f.ext);
    files.push(small.blob === f.blob ? f : { ...f, blob: small.blob, mime: small.mime, ext: small.ext, size: small.blob.size });
  }
  const bundle: Bundle = { ...original, files };
  await ensureSpace(
    bundle.folders.reduce((n, f) => n + (f.image?.size ?? 0), 0) +
      bundle.files.reduce((n, f) => n + f.blob.size + (f.thumb?.size ?? 0), 0),
  );
  const uploaded: string[] = [];
  const put = async (blob: Blob, type: string) => {
    const p = await upload(shareId, blob, type);
    uploaded.push(p);
    return p;
  };
  const insertedFolders: string[] = [];
  try {
    for (const f of bundle.folders) {
      const image_path = f.image ? await put(f.image, f.image.type || 'image/jpeg') : null;
      check(
        await sb()
          .from('folders')
          .insert({ id: f.id, share_id: shareId, parent_id: f.parentId ?? targetId, name: f.name, description: f.description ?? null, image_path }),
      );
      insertedFolders.push(f.id);
    }
    let done = 0;
    for (const f of bundle.files) {
      if (f.size > MAX_UPLOAD) throw new Error(tr('„{0}“ ist zu groß – in geteilten Ordnern sind höchstens 50 MB pro Datei möglich.', fullName(f)));
      const blob_path = await put(f.blob, f.mime);
      const thumb_path = f.thumb ? await put(f.thumb, 'image/jpeg') : null;
      check(
        await sb()
          .from('files')
          .insert({
            id: f.id,
            share_id: shareId,
            folder_id: f.folderId ?? targetId,
            name: f.name,
            ext: f.ext,
            description: f.description ?? null,
            mime: f.mime,
            size: f.size,
            blob_path,
            thumb_path,
          }),
      );
      onProgress?.(++done);
    }
  } catch (e) {
    // Halb Hochgeladenes wieder entfernen.
    const tops = bundle.folders.filter((f) => f.parentId === null && insertedFolders.includes(f.id)).map((f) => f.id);
    if (tops.length) await sb().from('folders').delete().in('id', tops);
    const looseIds = bundle.files.filter((f) => f.folderId === null).map((f) => f.id);
    if (looseIds.length) await sb().from('files').delete().in('id', looseIds);
    await removePaths(uploaded);
    throw e;
  }
}

// ---------- Konto löschen & Übergaben ----------

export const NOT_READY = tr('Der Server ist noch nicht bereit: Bitte supabase/004_konto_loeschen.sql im Supabase „SQL Editor“ ausführen.');

/** Löscht das eigene Konto. recipient = Person, die die eigenen geteilten Ordner bekommt (null = niemand). */
export async function deleteOwnAccount(recipient: string | null): Promise<void> {
  const { error } = await sb().rpc('delete_own_account', { recipient });
  if (error) throw new Error(/delete_own_account|schema cache|Could not find/i.test(error.message) ? NOT_READY : friendly(error.message));
}

/** Übergabe abschließen (übernommen oder abgelehnt): der Hinweis verschwindet. */
export async function closeHandover(id: string): Promise<void> {
  check(await sb().from('handovers').delete().eq('id', id));
}

/** Löscht abgelaufene Übergaben (nach 30 Tagen) samt ihren Dateien im Speicher. */
export async function expireHandovers(): Promise<boolean> {
  // Neu (013_sicherheit.sql): zuerst die Dateien löschen (die Ordner gehören mir noch), dann die Ordner.
  const pre = await sb().rpc('expired_handover_paths');
  const first = pre.error ? [] : ((pre.data as string[] | null) ?? []).filter(Boolean);
  if (first.length) await removePaths(first);
  const { data, error } = await sb().rpc('expire_handovers');
  if (error) return false;
  // Ältere Server-Version gibt die Pfade erst nach dem Löschen zurück.
  const paths = ((data as string[] | null) ?? []).filter(Boolean);
  if (paths.length) await removePaths(paths);
  return first.length + paths.length > 0;
}

// ---------- Profilbild ----------
const AVATARS = 'avatars';
export const AVATARS_NOT_READY = tr('Profilbilder sind auf dem Server noch nicht eingerichtet: Bitte supabase/006_profilbilder.sql im Supabase „SQL Editor“ ausführen.');

/** Öffentliche Adresse eines Profilbilds. */
export function avatarUrl(path: string): string {
  return sb().storage.from(AVATARS).getPublicUrl(path).data.publicUrl;
}

const avatarError = (msg: string) =>
  /avatar|bucket|not found|schema cache|column|does not exist/i.test(msg) ? new Error(AVATARS_NOT_READY) : new Error(friendly(msg));

/** Neues Profilbild hochladen (altes wird danach entfernt). */
export async function setAvatar(userId: string, blob: Blob, oldPath?: string | null): Promise<string> {
  const path = `${userId}/${newId().replace(/-/g, '').slice(0, 20)}.jpg`;
  const up = await sb().storage.from(AVATARS).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
  if (up.error) throw avatarError(up.error.message);
  const res = await sb().from('profiles').update({ avatar_path: path }).eq('id', userId);
  if (res.error) {
    await sb().storage.from(AVATARS).remove([path]).catch(() => {});
    throw avatarError(res.error.message);
  }
  if (oldPath) await sb().storage.from(AVATARS).remove([oldPath]).catch(() => {});
  return path;
}

/** Profilbild entfernen (wieder Anfangsbuchstabe). */
export async function removeAvatar(userId: string, oldPath?: string | null): Promise<void> {
  const res = await sb().from('profiles').update({ avatar_path: null }).eq('id', userId);
  if (res.error) throw avatarError(res.error.message);
  if (oldPath) await sb().storage.from(AVATARS).remove([oldPath]).catch(() => {});
}

/** Häkchen von Checklisten auf neue Datei-IDs übertragen (z. B. wenn ein Unterordner eigens geteilt wird). Fehler werden ignoriert. */
export async function copyChecks(idMap: Map<string, string>): Promise<void> {
  const ids = [...idMap.keys()];
  for (let i = 0; i < ids.length; i += 200) {
    const res = await sb().from('checks').select('file_id, scope, item_id, done').in('file_id', ids.slice(i, i + 200));
    if (res.error || !res.data?.length) continue;
    const rows = (res.data as Row[]).map((r) => ({ file_id: idMap.get(String(r.file_id)), scope: r.scope, item_id: r.item_id, done: r.done }));
    await sb().from('checks').upsert(rows, { onConflict: 'file_id,scope,item_id' });
  }
}

// ---------- Neuigkeiten (Glocke) ----------
export interface NewsItem {
  id: string;
  kind: 'comment' | 'share' | 'handover' | string;
  title: string;
  body: string;
  url: string;
  createdAt: string;
}
/** Eigene Benachrichtigungen der letzten 30 Tage (höchstens 100, siehe supabase/017) (dieselben wie die Push-Nachrichten), neueste zuerst. */
export async function fetchNews(): Promise<NewsItem[]> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const res = await sb()
    .from('notifications')
    .select('id, kind, title, body, url, created_at')
    .neq('kind', 'test')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(100);
  if (res.error) throw new Error(res.error.message);
  return ((res.data ?? []) as Row[]).map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    title: trServer(String(r.title)),
    body: trServer(String(r.body)),
    url: String(r.url || '#ordner'),
    createdAt: String(r.created_at),
  }));
}
