// Offline-Unterstützung: Die App-Hülle wird zwischengespeichert, damit die installierte App ohne Netz startet.
// VERSION erhöhen, damit Clients nach einem Deploy alte Caches verwerfen.
const VERSION = 'v29';
const CACHE = `lernapp-${VERSION}`;
// Texte der gewählten Sprache, von der App abgelegt (src/i18n/index.ts). Bleibt bei Updates erhalten.
const LANG_CACHE = 'lernapp-sprache';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

// Muss zu src/storage/db.ts passen.
const DB_NAME = 'lernapp';
const DB_VERSION = 1;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== LANG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ---------- Sprache ----------
// Benachrichtigungen kommen auf Deutsch vom Server und werden hier übersetzt (wie trServer in src/i18n/index.ts).
async function loadTranslator() {
  try {
    const res = await (await caches.open(LANG_CACHE)).match('./sprache.json');
    if (!res) return (text) => text;
    const { texts, rules } = await res.json();
    return (text) => {
      if (texts[text]) return texts[text];
      for (const [pattern, out] of rules) {
        const m = text.match(new RegExp(pattern, 's'));
        if (m) return out.replace(/\{(\d+)\}/g, (_, i) => m[+i + 1]);
      }
      return text;
    };
  } catch {
    return (text) => text;
  }
}

// ---------- Teilen-Ziel (Android: "Teilen" -> Fundus) ----------
// Geteilte Dateien landen im "inbox"-Speicher; der Hochladen-Tab holt sie dort ab.
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['folders', 'files', 'inbox']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function handleShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('files').filter((f) => f && typeof f !== 'string');
    const text = [form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join('\n').trim();
    const db = await openDb();
    const translate = await loadTranslator(); // vor der Transaktion – die schließt sich sonst beim Warten
    const tx = db.transaction('inbox', 'readwrite');
    const store = tx.objectStore('inbox');
    const now = Date.now();
    files.forEach((file, i) => {
      store.put({ id: `${now}-${i}-${Math.random().toString(36).slice(2, 8)}`, file, name: file.name, type: file.type, addedAt: now });
    });
    // Geteilter Text/Link ohne Datei wird als .txt-Datei übernommen.
    if (files.length === 0 && text) {
      const file = new File([text], `${translate('Geteilter Text')}.txt`, { type: 'text/plain' });
      store.put({ id: `${now}-text`, file, name: file.name, type: file.type, addedAt: now });
    }
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    console.error('Teilen fehlgeschlagen', err);
  }
  return Response.redirect('./#hochladen', 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(handleShare(req));
    return;
  }

  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // Seiten: zuerst Netz (damit Updates ankommen), offline die gespeicherte Hülle.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req.url, { cache: 'no-cache' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  // Assets (gehashte Dateinamen, Icons): zuerst Cache, dann Netz und speichern.
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

// ---------- Push-Benachrichtigungen ----------
// Kommen von der Supabase Edge Function "push" (supabase/functions/push). Inhalt: { title, body, url, tag }.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    // „Lernapp“ (früherer Name) schickt der Server noch als Titel der Test-Benachrichtigung (supabase/012).
    loadTranslator()
      .then((translate) =>
        self.registration.showNotification(data.title && data.title !== 'Lernapp' ? translate(data.title) : 'Fundus', {
          body: translate(data.body || ''),
          icon: './icons/icon-192.png',
          tag: data.tag,
          data: { url: data.url || '#ordner' },
        }),
      )
      .then(updateBadge),
  );
});

// Zahl am App-Symbol (installierte App; PC, Mac, iPhone – Android zeigt stattdessen einen Punkt):
// so viele, wie gerade Benachrichtigungen offen sind. Die App setzt sie beim Öffnen auf die ungelesenen Neuigkeiten.
function updateBadge() {
  if (!('setAppBadge' in self.navigator)) return;
  return self.registration
    .getNotifications()
    .then((list) => (list.length ? self.navigator.setAppBadge(list.length) : self.navigator.clearAppBadge()))
    .catch(() => {});
}
self.addEventListener('notificationclose', (event) => event.waitUntil(updateBadge() || Promise.resolve()));

// Antippen: offene App nach vorne holen und dorthin wechseln – sonst die App neu öffnen.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  updateBadge();
  let hash = (event.notification.data && event.notification.data.url) || '#ordner';
  // Kommentar-Benachrichtigung: Datei gleich mit offenen Kommentaren zeigen.
  if (String(event.notification.tag || '').startsWith('comment-') && /^#ordner\/[^/]+\/[^/]+$/.test(hash)) hash += '/kommentare';
  const target = new URL('./' + hash, self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const client = list.find((c) => c.url.startsWith(self.registration.scope));
      if (client) {
        await client.focus().catch(() => {});
        client.postMessage({ type: 'lernapp:open', hash });
        return;
      }
      return self.clients.openWindow(target);
    }),
  );
});
