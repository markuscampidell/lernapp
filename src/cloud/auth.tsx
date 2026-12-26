import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cloudEnabled, friendly, MIN_PASSWORD, supabase, usernameToEmail, USERNAME_RE } from './supabase';
import { forgetPushDevice, syncPush } from './push';
import { tr } from '../i18n';

export interface User {
  id: string;
  username: string;
  /** „Meine Ordner“ automatisch auf alle Geräte dieses Kontos bringen (gilt fürs ganze Konto). */
  sync: boolean;
}

interface AuthValue {
  /** Ist ein Server eingetragen (src/cloud/supabase.ts)? */
  enabled: boolean;
  ready: boolean;
  user: User | null;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  changePassword: (password: string) => Promise<void>;
  setSync: (on: boolean) => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

type SessionUser = { id: string; user_metadata?: Record<string, unknown> } | null | undefined;
const toUser = (u: SessionUser): User | null =>
  u ? { id: u.id, username: String(u.user_metadata?.username ?? ''), sync: u.user_metadata?.sync === true } : null;
const same = (a: User | null, b: User | null) => !!a && !!b && a.id === b.id && a.username === b.username && a.sync === b.sync;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!cloudEnabled);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setUser(toUser(data.session?.user));
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser((prev) => {
        const next = toUser(session?.user);
        // Gleiche Person -> altes Objekt behalten (verhindert unnötiges Neuladen bei Token-Erneuerung).
        return same(prev, next) ? prev : next;
      });
    });
    // Einstellungen des Kontos (z. B. "sync") können auf einem anderen Gerät geändert worden sein.
    const client = supabase;
    const fresh = () => {
      if (document.visibilityState !== 'visible') return;
      client.auth.getUser().then(({ data: d }) => {
        if (d.user) setUser((prev) => (prev && prev.id === d.user!.id && !same(prev, toUser(d.user)) ? toUser(d.user) : prev));
      }, () => {});
    };
    document.addEventListener('visibilitychange', fresh);
    const timer = setInterval(fresh, 5 * 60_000);
    return () => {
      data.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', fresh);
      clearInterval(timer);
    };
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    if (!supabase) throw new Error(tr('Kein Server eingerichtet.'));
    const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password });
    if (error) {
      if (/invalid login credentials/i.test(error.message)) throw new Error(tr('Benutzername oder Passwort ist falsch.'));
      throw new Error(friendly(error.message));
    }
  }, []);

  const signUp = useCallback(async (username: string, password: string) => {
    if (!supabase) throw new Error(tr('Kein Server eingerichtet.'));
    const name = username.trim();
    if (!USERNAME_RE.test(name)) {
      throw new Error(tr('Benutzername: 3–20 Zeichen, nur Buchstaben, Ziffern, „-“ und „_“ (Beginn mit Buchstabe oder Ziffer).'));
    }
    if (password.length < MIN_PASSWORD) throw new Error(tr('Das Passwort braucht mindestens {0} Zeichen.', MIN_PASSWORD));
    const taken = await supabase.rpc('username_taken', { name });
    if (taken.error) throw new Error(friendly(taken.error.message));
    if (taken.data) throw new Error(tr('Dieser Benutzername ist schon vergeben.'));
    const { data, error } = await supabase.auth.signUp({
      email: usernameToEmail(name),
      password,
      options: { data: { username: name } },
    });
    if (error) {
      if (/already registered|already exists/i.test(error.message)) throw new Error(tr('Dieser Benutzername ist schon vergeben.'));
      if (/password/i.test(error.message)) throw new Error(tr('Das Passwort ist zu schwach.'));
      throw new Error(friendly(error.message));
    }
    if (!data.session) throw new Error(tr('Registriert, aber nicht angemeldet – in Supabase muss „Confirm email“ ausgeschaltet sein.'));
  }, []);

  const signOut = useCallback(async () => {
    // Dieses Gerät bekommt danach keine Benachrichtigungen mehr für das Konto.
    await forgetPushDevice();
    await supabase?.auth.signOut().catch(() => {});
    setUser(null);
  }, []);

  // Benachrichtigungen: Gerät (falls eingeschaltet) dem angemeldeten Konto zuordnen.
  const userId = user?.id;
  useEffect(() => {
    if (userId) syncPush();
  }, [userId]);

  const changePassword = useCallback(async (password: string) => {
    if (!supabase) return;
    if (password.length < MIN_PASSWORD) throw new Error(tr('Das Passwort braucht mindestens {0} Zeichen.', MIN_PASSWORD));
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(friendly(error.message));
  }, []);

  const setSync = useCallback(
    async (on: boolean) => {
      if (!supabase || !user) return;
      const { data, error } = await supabase.auth.updateUser({ data: { username: user.username, sync: on } });
      if (error) throw new Error(friendly(error.message));
      if (data.user) setUser(toUser(data.user));
    },
    [user],
  );

  const value = useMemo<AuthValue>(
    () => ({ enabled: cloudEnabled, ready, user, signIn, signUp, signOut, changePassword, setSync }),
    [ready, user, signIn, signUp, signOut, changePassword, setSync],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth außerhalb von AuthProvider');
  return v;
}
