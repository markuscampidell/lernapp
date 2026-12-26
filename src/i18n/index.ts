// Sprache der App (nur auf diesem Gerät). Der deutsche Text im Code ist zugleich der Schlüssel:
//   tr('Datei {0} von {1}', i, n)
// Übersetzungen stehen in texts.ts: 'deutscher Text': ['English', 'Italiano']. Fehlt eine, erscheint der deutsche Text.
// „##…“ am Ende unterscheidet gleiche deutsche Wörter mit verschiedener Bedeutung (Ordner = folder/folders) und wird nie angezeigt.
// Beim Wechsel lädt die App neu – so gilt die Sprache überall, auch in Listen, die nur einmal beim Start entstehen.
import { TEXTS } from './texts';
import { SERVER_RULES, SERVER_TEXTS } from './server';

export type Lang = 'de' | 'it' | 'en';
/** In der eigenen Sprache benannt, damit man sie immer wiederfindet. */
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'de', label: 'Deutsch' },
  { id: 'it', label: 'Italiano' },
  { id: 'en', label: 'English' },
];

const KEY = 'lernapp-sprache';

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'de' || v === 'it' || v === 'en') return v;
  } catch {
    /* egal – dann Deutsch */
  }
  return 'de';
}

export const LANG: Lang = stored();
/** Für Zahlen, Datum, Uhrzeit und Sortierung. */
export const LOCALE = { de: 'de-DE', it: 'it-IT', en: 'en-GB' }[LANG];

const COLUMN = { de: -1, en: 0, it: 1 }[LANG];
const fill = (s: string, args: unknown[]) => s.replace(/\{(\d+)\}/g, (m, i) => (+i < args.length ? String(args[+i]) : m));

export function tr(text: string, ...args: (string | number | null | undefined)[]): string {
  const s = (COLUMN >= 0 && TEXTS[text]?.[COLUMN]) || text.replace(/##.*$/, '');
  return args.length ? fill(s, args) : s;
}

/** Texte, die fertig auf Deutsch vom Server kommen (Fehlermeldungen, Neuigkeiten). Unbekanntes bleibt, wie es ist. */
export function trServer(text: string): string {
  if (COLUMN < 0) return text;
  const fixed = SERVER_TEXTS[text]?.[COLUMN];
  if (fixed) return fixed;
  for (const [pattern, ...out] of SERVER_RULES) {
    const m = text.match(new RegExp(pattern, 's'));
    if (m) return fill(out[COLUMN], m.slice(1));
  }
  return text;
}

/**
 * Benachrichtigungen bei geschlossener App zeigt der Service Worker (public/sw.js) – er kann localStorage nicht lesen.
 * Deshalb liegen die Übersetzungen der gewählten Sprache für ihn in einem eigenen Cache.
 */
async function shareWithServiceWorker() {
  if (!('caches' in window)) return;
  const cache = await caches.open('lernapp-sprache');
  const data =
    COLUMN < 0
      ? { texts: {}, rules: [] }
      : {
          texts: Object.fromEntries(Object.entries(SERVER_TEXTS).map(([k, v]) => [k, v[COLUMN]])),
          rules: SERVER_RULES.map(([pattern, ...out]) => [pattern, out[COLUMN]]),
        };
  await cache.put('./sprache.json', new Response(JSON.stringify(data)));
}

/** Einmal beim Start. */
export function initLanguage() {
  document.documentElement.lang = LANG;
  shareWithServiceWorker().catch(() => {});
}

export function setLanguage(lang: Lang) {
  if (lang === LANG) return;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    return; // ohne Speicher würde das Neuladen nichts ändern
  }
  window.location.reload();
}
