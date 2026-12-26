import { useRef, useState } from 'react';
import { useAuth } from '../../cloud/auth';
import { MIN_PASSWORD } from '../../cloud/supabase';
import { Icon } from '../../components/Icon';
import { DeleteAccountSheet } from './DeleteAccountSheet';
import { useLibrary } from '../../state/Library';
import { formatSize } from '../../lib/files';
import { Avatar } from '../../components/Avatar';
import { AvatarSheet } from './AvatarSheet';
import { removeAvatar } from '../../cloud/remote';
import { tr } from '../../i18n';

/** Anmelden/Registrieren – oder, wenn angemeldet, Konto-Infos (Abmelden, Passwort ändern). */
export function AccountCard({ showAccount = true }: { showAccount?: boolean }) {
  const auth = useAuth();
  if (!auth.enabled) {
    return (
      <div className="notice warning">
        {tr('Teilen ist noch nicht eingerichtet: In')}{' '}<code>src/cloud/supabase.ts</code>{' '}{tr('fehlen Server-Adresse und Schlüssel.')}
      </div>
    );
  }
  if (!auth.ready) return <p className="muted">{tr('Lädt …')}</p>;
  if (auth.user) return showAccount ? <AccountInfo /> : null;
  return <LoginForm />;
}

function LoginForm() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (mode === 'register' && password !== repeat) return setErr(tr('Die Passwörter stimmen nicht überein.'));
    setBusy(true);
    try {
      if (mode === 'login') await signIn(username, password);
      else await signUp(username, password);
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Das hat nicht geklappt.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card account-form" onSubmit={submit}>
      <div className="segmented" role="tablist">
        <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
          {tr('Anmelden')}
        </button>
        <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>
          {tr('Registrieren')}
        </button>
      </div>
      <label className="field">
        <span className="field-label">{tr('Benutzername')}</span>
        <input
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          maxLength={20}
          required
        />
        {mode === 'register' && <span className="muted small">{tr('3–20 Zeichen: Buchstaben, Ziffern, „-“, „_“')}</span>}
      </label>
      <label className="field">
        <span className="field-label">{tr('Passwort')}</span>
        <input
          type="password"
          name="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={mode === 'register' ? MIN_PASSWORD : undefined}
          required
        />
      </label>
      {mode === 'register' && (
        <label className="field">
          <span className="field-label">{tr('Passwort wiederholen')}</span>
          <input type="password" name="password-repeat" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
          <span className="muted small">{tr('Merk es dir gut – ohne E-Mail-Adresse lässt es sich nicht zurücksetzen.')}</span>
        </label>
      )}
      {err && <p className="notice critical">{err}</p>}
      <button className="btn primary" type="submit" disabled={busy || !username.trim() || !password}>
        {busy ? tr('Bitte warten …') : mode === 'login' ? tr('Anmelden') : tr('Konto erstellen')}
      </button>
    </form>
  );
}

function AccountInfo() {
  const { user, signOut, changePassword } = useAuth();
  const [changing, setChanging] = useState(false);
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<{ kind: 'good' | 'critical'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { profiles, refreshRemote, online } = useLibrary();
  const [picked, setPicked] = useState<File | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const avatarPath = profiles.find((p) => p.id === user!.id)?.avatarPath;
  const dropAvatar = async () => {
    if (!confirm(tr('Profilbild entfernen?'))) return;
    try {
      await removeAvatar(user!.id, avatarPath);
      await refreshRemote();
    } catch (e) {
      setStatus({ kind: 'critical', text: e instanceof Error ? e.message : tr('Das hat nicht geklappt.') });
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await changePassword(password);
      setStatus({ kind: 'good', text: tr('Passwort geändert.') });
      setPassword('');
      setChanging(false);
    } catch (e) {
      setStatus({ kind: 'critical', text: e instanceof Error ? e.message : tr('Das hat nicht geklappt.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack">
      <div className="person">
        {avatarPath ? (
          // Mit Profilbild: Antippen zeigt es groß, die Kamera ändert es.
          <span className="avatar-edit">
            <Avatar id={user!.id} name={user!.username} size="lg" expand />
            <button className="avatar-edit-badge" onClick={() => photoInput.current?.click()} disabled={!online} aria-label={tr('Profilbild ändern')} title={tr('Profilbild ändern')}>
              <Icon name="camera" size={14} />
            </button>
          </span>
        ) : (
          <button className="avatar-edit" onClick={() => photoInput.current?.click()} disabled={!online} aria-label={tr('Profilbild hinzufügen')} title={tr('Profilbild hinzufügen')}>
            <Avatar id={user!.id} name={user!.username} size="lg" />
            <span className="avatar-edit-badge" aria-hidden="true">
              <Icon name="camera" size={14} />
            </span>
          </button>
        )}
        <div className="card-main">
          <span className="muted small">{tr('Angemeldet als')}</span>
          <strong className="ellipsis">{user!.username}</strong>
          <span className="input-row wrap avatar-links">
            <button className="link" onClick={() => photoInput.current?.click()} disabled={!online}>
              {avatarPath ? tr('Profilbild ändern') : tr('Profilbild hinzufügen')}
            </button>
            {avatarPath && (
              <button className="link danger" onClick={dropAvatar} disabled={!online}>
                {tr('Entfernen')}
              </button>
            )}
          </span>
        </div>
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setPicked(f);
            e.target.value = '';
          }}
        />
      </div>
      {picked && <AvatarSheet file={picked} onClose={() => setPicked(null)} />}
      {changing ? (
        <form className="account-form" onSubmit={save}>
          <input type="text" name="username" autoComplete="username" value={user!.username} readOnly hidden />
          <label className="field">
            <span className="field-label">{tr('Neues Passwort')}</span>
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={MIN_PASSWORD} required />
          </label>
          <div className="input-row">
            <button type="button" className="btn ghost" onClick={() => setChanging(false)}>
              {tr('Abbrechen')}
            </button>
            <button type="submit" className="btn primary grow" disabled={busy || password.length < MIN_PASSWORD}>
              {tr('Speichern')}
            </button>
          </div>
        </form>
      ) : (
        <div className="input-row wrap">
          <button className="btn ghost" onClick={() => (setChanging(true), setStatus(null))}>
            {tr('Passwort ändern')}
          </button>
          <button
            className="btn ghost danger"
            onClick={() => confirm(tr('Abmelden? Geteilte Ordner sind dann auf diesem Gerät nicht mehr sichtbar.')) && signOut()}
          >
            <Icon name="logout" size={18} />{' '}{tr('Abmelden')}
          </button>
          <button className="btn ghost danger" onClick={() => setDeleting(true)}>
            <Icon name="trash" size={18} />{' '}{tr('Konto löschen')}
          </button>
        </div>
      )}
      <SyncSetting />
      {deleting && <DeleteAccountSheet onClose={() => setDeleting(false)} />}
      {status && <p className={`notice ${status.kind}`}>{status.text}</p>}
    </div>
  );
}

/** „Meine Ordner“ auf allen Geräten: eigene Ordner automatisch hochladen (mit niemandem geteilt). */
function SyncSetting() {
  const { setSync } = useAuth();
  const { sync, retrySync, folders, files, online } = useLibrary();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toggle = async (on: boolean) => {
    if (on) {
      const localFiles = files.filter((f) => !f.shareId);
      const localFolders = folders.filter((f) => !f.shareId);
      const size = localFiles.reduce((n, f) => n + (f.size || 0), 0);
      const ok = confirm(
        tr('„Meine Ordner“ auf all deinen Geräten haben?\n\n') +
          tr('Deine Ordner auf diesem Gerät ({0} Ordner, {1} Dateien, {2}) werden auf den Server hochgeladen ', localFolders.length, localFiles.length, formatSize(size)) +
          tr('und erscheinen auf jedem Gerät, auf dem du angemeldet bist. Sie bleiben privat, solange du sie nicht mit jemandem teilst.\n\n') +
          tr('Grenzen des kostenlosen Servers: höchstens 50 MB pro Datei und etwa 1 GB insgesamt (für alle Konten zusammen). ') +
          tr('Neue Dateien kannst du dann nur mit Internetverbindung hinzufügen.'),
      );
      if (!ok) return;
    } else if (!confirm(tr('Ausschalten? Neue Ordner bleiben dann nur auf dem Gerät, auf dem du sie erstellst. Bereits hochgeladene Ordner bleiben auf allen Geräten.'))) {
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await setSync(on);
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('Das hat nicht geklappt.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack sync-setting">
      <div className="toggle-row">
        <span>
          {tr('„Meine Ordner“ auf allen Geräten')}
          <span className="muted small block">{tr('Nur du siehst sie.')}</span>
        </span>
        <input type="checkbox" className="switch" checked={sync.on} disabled={busy || !online} onChange={(e) => toggle(e.target.checked)} />
      </div>
      {sync.on && sync.busy && <p className="notice info">{sync.busy}</p>}
      {sync.on && !sync.busy && sync.pending > sync.errors.length && (
        <p className="muted small">{online ? tr('Wird gleich hochgeladen …') : tr('Offline – wird hochgeladen, sobald du wieder online bist.')}</p>
      )}
      {sync.on && sync.errors.length > 0 && (
        <div className="notice warning stack">
          {sync.errors.map((e) => (
            <span key={e.id}>
              {tr('„{0}“ konnte nicht hochgeladen werden: {1}', e.name, e.message)}
            </span>
          ))}
          <button className="link" onClick={retrySync}>
            {tr('Erneut versuchen')}
          </button>
        </div>
      )}
      {err && <p className="notice critical">{err}</p>}
    </div>
  );
}
