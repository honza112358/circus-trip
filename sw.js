// Keeps the whole app on the device so it opens without internet. FILES and VERSION are filled in
// by tools/build_trip_web.py. A new version is stored completely before it replaces the old one,
const VERSION = '7ebaa5990af6afb8';
const FILES = ["./", "assets/AssetManifest.bin", "assets/AssetManifest.bin.json", "assets/FontManifest.json", "assets/assets/fonts/OFL-PlusJakartaSans.txt", "assets/assets/fonts/PlusJakartaSans-Variable.ttf", "assets/fonts/MaterialIcons-Regular.otf", "assets/fonts/fallback/Roboto-Regular.ttf", "assets/packages/cupertino_icons/assets/CupertinoIcons.ttf", "assets/packages/material_ui/shaders/ink_sparkle.frag", "assets/shaders/ink_sparkle.frag", "assets/shaders/stretch_effect.frag", "canvaskit/canvaskit.js", "canvaskit/chromium/canvaskit.js", "canvaskit/chromium/canvaskit.wasm", "flutter.js", "flutter_bootstrap.js", "glue.js", "icons/icon-192.png", "icons/icon-512-maskable.png", "icons/icon-512.png", "index.html", "main.dart.js", "manifest.json", "pdfjs/pdf.min.mjs", "pdfjs/pdf.worker.min.mjs", "pdfjs/standard_fonts/FoxitDingbats.pfb", "pdfjs/standard_fonts/FoxitFixed.pfb", "pdfjs/standard_fonts/FoxitFixedBold.pfb", "pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb", "pdfjs/standard_fonts/FoxitFixedItalic.pfb", "pdfjs/standard_fonts/FoxitSerif.pfb", "pdfjs/standard_fonts/FoxitSerifBold.pfb", "pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb", "pdfjs/standard_fonts/FoxitSerifItalic.pfb", "pdfjs/standard_fonts/FoxitSymbol.pfb", "pdfjs/standard_fonts/LiberationSans-Bold.ttf", "pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf", "pdfjs/standard_fonts/LiberationSans-Italic.ttf", "pdfjs/standard_fonts/LiberationSans-Regular.ttf", "pdfjs/wasm/jbig2.wasm", "pdfjs/wasm/jbig2_nowasm_fallback.js", "pdfjs/wasm/openjpeg.wasm", "pdfjs/wasm/openjpeg_nowasm_fallback.js", "pdfjs/wasm/qcms_bg.wasm", "version.json"];
const CACHE = 'circus-trip-' + VERSION;

// An update normally waits until the app is closed, so an open page never mixes two versions.
// Exception: the owner's link (#k=...) opened in an older version that cannot read it. Then the update
// takes over and loads every open page again, so the link works at the first tap.
// Only this app's own pages: other sites can share the same web address.
const windows = async () => (await self.clients.matchAll({type: 'window', includeUncontrolled: true}))
  .filter((c) => c.url.startsWith(self.registration.scope));
const linkOf = (c) => (c.url.match(/#k=[A-Za-z0-9_-]+$/) || [])[0];
const links = new Map(); // window id -> its link; in memory only

self.addEventListener('install', (e) => {
  const update = !!self.registration.active;
  const note = async () => { for (const c of await windows()) if (linkOf(c)) links.set(c.id, linkOf(c)); };
  e.waitUntil((async () => {
    if (update) await note(); // now, before the older page changes its address
    const c = await caches.open(CACHE);
    await c.addAll(FILES.map((f) => new Request(f, {cache: 'reload'})));
    if (update) await note();
    if (links.size) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('circus-trip-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    if (!links.size) return;
    // The query makes it a real page load; the files are the same. Not awaited: a page load waits for activation.
    for (const c of await windows()) c.navigate('./?v=' + VERSION + (links.get(c.id) || '')).catch(() => {});
  })());
});

// Android's Share sends a form to ./share. It never leaves the device: it is kept here until the page takes it.
const receive = async (request) => {
  await caches.delete('circus-shared'); // only the newest
  const box = await caches.open('circus-shared');
  const form = await request.formData();
  const words = ['title', 'text', 'url'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v.trim());
  if (words.length) await box.put('./shared/0', new Response([...new Set(words)].join('\n')));
  let n = 1;
  for (const f of form.getAll('files')) if (typeof f !== 'string' && n <= 5) await box.put('./shared/' + n++, new Response(f));
  return Response.redirect('./?shared=1', 303);
};

self.addEventListener('fetch', (e) => {
  if (e.request.method === 'POST' && e.request.url === new URL('share', self.registration.scope).href) {
    e.respondWith(receive(e.request));
    return;
  }
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, {ignoreSearch: true})).then((r) => r || fetch(e.request)));
});
