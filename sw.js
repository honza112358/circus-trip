// Keeps the whole app on the device so it opens without internet. FILES and VERSION are filled in
// by tools/build_trip_web.py. A new version is stored completely before it replaces the old one.
const VERSION = '5d2e0d3eecfd1cde';
const FILES = ["./", "assets/AssetManifest.bin", "assets/AssetManifest.bin.json", "assets/FontManifest.json", "assets/assets/fonts/OFL-PlusJakartaSans.txt", "assets/assets/fonts/PlusJakartaSans-Variable.ttf", "assets/fonts/MaterialIcons-Regular.otf", "assets/fonts/fallback/Roboto-Regular.ttf", "assets/packages/cupertino_icons/assets/CupertinoIcons.ttf", "assets/packages/material_ui/shaders/ink_sparkle.frag", "assets/shaders/ink_sparkle.frag", "assets/shaders/stretch_effect.frag", "canvaskit/canvaskit.js", "canvaskit/chromium/canvaskit.js", "canvaskit/chromium/canvaskit.wasm", "flutter.js", "flutter_bootstrap.js", "glue.js", "icons/icon-192.png", "icons/icon-512-maskable.png", "icons/icon-512.png", "index.html", "main.dart.js", "manifest.json", "pdfjs/pdf.min.mjs", "pdfjs/pdf.worker.min.mjs", "pdfjs/standard_fonts/FoxitDingbats.pfb", "pdfjs/standard_fonts/FoxitFixed.pfb", "pdfjs/standard_fonts/FoxitFixedBold.pfb", "pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb", "pdfjs/standard_fonts/FoxitFixedItalic.pfb", "pdfjs/standard_fonts/FoxitSerif.pfb", "pdfjs/standard_fonts/FoxitSerifBold.pfb", "pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb", "pdfjs/standard_fonts/FoxitSerifItalic.pfb", "pdfjs/standard_fonts/FoxitSymbol.pfb", "pdfjs/standard_fonts/LiberationSans-Bold.ttf", "pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf", "pdfjs/standard_fonts/LiberationSans-Italic.ttf", "pdfjs/standard_fonts/LiberationSans-Regular.ttf", "pdfjs/wasm/jbig2.wasm", "pdfjs/wasm/jbig2_nowasm_fallback.js", "pdfjs/wasm/openjpeg.wasm", "pdfjs/wasm/openjpeg_nowasm_fallback.js", "pdfjs/wasm/qcms_bg.wasm", "version.json"];
const CACHE = 'circus-trip-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) =>
    c.addAll(FILES.map((f) => new Request(f, {cache: 'reload'})))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('circus-trip-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, {ignoreSearch: true})).then((r) => r || fetch(e.request)));
});
