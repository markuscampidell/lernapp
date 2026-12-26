import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FileItem } from '../../domain/types';
import { useLibrary } from '../../state/Library';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { supabase } from '../../cloud/supabase';
import { addComment, deleteComment, fetchComments, type Comment } from '../../cloud/remote';
import { useBackToClose } from '../../lib/router';
import { cloudEnabled } from '../../cloud/supabase';
import { fileVisitPath, markVisited } from '../news/visits';
import { clearPendingComment, onTrailChange, pendingCommentAt } from '../news/trail';
import { LOCALE, tr } from '../../i18n';

const MAX = 4000;

export function ago(iso: string): string {
  const t = Date.parse(iso);
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return tr('gerade eben');
  if (min < 60) return tr('vor {0} Min.', min);
  const h = Math.round(min / 60);
  if (h < 24) return tr('vor {0} Std.', h);
  const d = Math.round(h / 24);
  if (d < 7) return d === 1 ? tr('gestern') : tr('vor {0} Tagen', d);
  return new Date(t).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/**
 * Kommentare unter einer Datei (nur für Dateien auf dem Server: geteilt oder „Auf allen Geräten“).
 * Alle, die die Datei sehen, können kommentieren und antworten; löschen kann man eigene, der Besitzer alle.
 */
export function Comments({ file, onClose }: { file: FileItem; onClose: () => void }) {
  useBackToClose(onClose);
  const { me, userName, online, isOwner, markCommentsRead, refreshRemote } = useLibrary();
  const [list, setList] = useState<Comment[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const owner = isOwner(file.shareId);

  const load = useCallback(async () => {
    try {
      setList(await fetchComments(file.id));
      setErr(null);
      markCommentsRead(file.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Kommentare konnten nicht geladen werden.'));
    }
  }, [file.id, markCommentsRead]);

  useEffect(() => {
    load();
  }, [load]);

  // Live: neue Kommentare von anderen sofort zeigen.
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = client
      .channel(`comments-${file.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comments', filter: `file_id=eq.${file.id}` }, () => {
        clearTimeout(timer);
        timer = setTimeout(load, 250);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      client.removeChannel(channel);
    };
  }, [file.id, load]);

  // Über eine Kommentar-Neuigkeit hergekommen: den gemeinten Kommentar (von jemand anderem, zur Zeit der Neuigkeit)
  // kurz orange umrahmen und hinscrollen.
  const [flashId, setFlashId] = useState<string | null>(null);
  const [trailTick, setTrailTick] = useState(0);
  useEffect(() => onTrailChange(() => setTrailTick((t) => t + 1)), []);
  useEffect(() => {
    const at = list && pendingCommentAt(file.id);
    if (!at || !list) return;
    clearPendingComment();
    const t = Date.parse(at);
    const best = list
      .filter((c) => c.userId !== me?.id && Math.abs(Date.parse(c.createdAt) - t) < 60_000)
      .sort((a, b) => Math.abs(Date.parse(a.createdAt) - t) - Math.abs(Date.parse(b.createdAt) - t))[0];
    if (!best) return;
    setFlashId(best.id);
    setTimeout(() => document.getElementById(`comment-${best.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
    const timer = setTimeout(() => setFlashId(null), 4000);
    return () => clearTimeout(timer);
  }, [list, file.id, me?.id, trailTick]);

  const threads = useMemo(() => {
    const all = list ?? [];
    const top = all.filter((c) => !c.parentId || !all.some((p) => p.id === c.parentId));
    return top.map((c) => ({ c, replies: all.filter((r) => r.parentId === c.id) }));
  }, [list]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await addComment(file.id, body.slice(0, MAX), replyTo?.id ?? null);
      setText('');
      setReplyTo(null);
      await load();
      refreshRemote(); // Anzahl in Liste/Kopfzeile
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Senden hat nicht geklappt.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: Comment) => {
    if (!confirm(tr('Diesen Kommentar löschen?') + (threads.find((t) => t.c.id === c.id)?.replies.length ? tr(' Die Antworten darauf werden mitgelöscht.') : ''))) return;
    try {
      await deleteComment(c.id);
      await load();
      refreshRemote();
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Löschen hat nicht geklappt.'));
    }
  };

  const item = (c: Comment, reply = false) => (
    <div key={c.id} id={`comment-${c.id}`} className={`comment${reply ? ' reply' : ''}${flashId === c.id ? ' flash-bell' : ''}`}>
      <Avatar id={c.userId} expand />
      <div className="comment-main">
        <div className="comment-head">
          <strong>{c.userId === me?.id ? tr('Du') : userName(c.userId)}</strong>
          <span className="muted small">{ago(c.createdAt)}</span>
        </div>
        <p className="comment-body">{c.body}</p>
        <div className="comment-actions">
          {!reply && (
            <button
              className="link"
              onClick={() => {
                setReplyTo(c);
                setTimeout(() => input.current?.focus(), 0);
              }}
              disabled={!online}
            >
              {tr('Antworten##verb')}
            </button>
          )}
          {(c.userId === me?.id || owner) && (
            <button className="link danger" onClick={() => remove(c)} disabled={!online}>
              {tr('Löschen')}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const count = list?.length ?? 0;
  return (
    <section className="comments comment-panel" aria-label={tr('Kommentare')}>
      <div className="comments-head">
        <h3 className="comments-title">
          <Icon name="comment" size={18} />{' '}{tr('Kommentare{0}', count ? ` (${count})` : '')}
        </h3>
        <button className="icon-btn" aria-label={tr('Kommentare schließen')} title={tr('Schließen')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="comments-list">
        {list === null && !err && <p className="muted small">{tr('Lädt …')}</p>}
        {list && count === 0 && <p className="muted small">{tr('Noch keine Kommentare.')}</p>}
        {threads.map(({ c, replies }) => (
          <div key={c.id} className="comment-thread">
            {item(c)}
            {replies.map((r) => item(r, true))}
          </div>
        ))}
        {err && <p className="notice warning">{err}</p>}
      </div>
      <div className="comment-form">
        {replyTo && (
          <div className="comment-replying muted small">
            {tr('Antwort an {0}', replyTo.userId === me?.id ? tr('dich') : userName(replyTo.userId))}
            <button className="icon-btn small" aria-label={tr('Antwort abbrechen')} onClick={() => setReplyTo(null)}>
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        <textarea
          ref={input}
          rows={2}
          value={text}
          maxLength={MAX}
          placeholder={online ? (replyTo ? tr('Antwort schreiben …') : tr('Kommentar schreiben …')) : tr('Offline – Kommentieren geht gerade nicht')}
          disabled={!online || busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="btn primary small" onClick={send} disabled={!text.trim() || busy || !online}>
          {busy ? tr('Sendet …') : tr('Senden')}
        </button>
      </div>
    </section>
  );
}

/** Wird gesendet, sobald ein Editor aufgeht – eine offene Kommentar-Leiste schließt sich dann. */
export const EDIT_START = 'lernapp:edit-start';

/**
 * Runder Kommentar-Knopf rechts unten; öffnet die Kommentare als Leiste von unten (max. 1/3 der Höhe).
 * Nie automatisch offen. Beim Start des Bearbeitens schließt sie sich (der Knopf bleibt im Editor verfügbar).
 */
export function CommentsToggle({ file, initialOpen = false }: { file: FileItem; initialOpen?: boolean }) {
  const { me, isOrphan, commentInfo } = useLibrary();
  const [open, setOpen] = useState(initialOpen);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(EDIT_START, close);
    return () => window.removeEventListener(EDIT_START, close);
  }, []);
  // Kommentare gesehen: passende Neuigkeiten in der Glocke gelten als gelesen.
  useEffect(() => {
    if (open) markVisited(fileVisitPath(file.folderId, file.id, true));
  }, [open, file.folderId, file.id]);
  if (!cloudEnabled || !file.shareId || !me || isOrphan(file.folderId)) return null;
  if (open) return <Comments file={file} onClose={() => setOpen(false)} />;
  const info = commentInfo(file.id);
  return (
    <button className="comment-fab" aria-label={tr('Kommentare')} title={tr('Kommentare')} onClick={() => setOpen(true)}>
      <Icon name="comment" size={26} />
      {info.count > 0 && <span className={`count-badge${info.unread ? ' unread' : ''}`}>{info.count}</span>}
    </button>
  );
}
