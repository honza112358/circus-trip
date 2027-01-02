// JOB-0020: the few things the trip needs from Chrome itself. Everything stays on this device:
// the plan in localStorage, tickets in IndexedDB. Called from lib/trip/trip_web.dart.
'use strict';
(() => {
  const PRE = 'circus-trip.';
  const TYPES = {pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg'};
  const MAX = 50 * 1024 * 1024;

  // ---------- the owner's one-tap link ----------
  // The link ends in #k=<key>. Browsers never send that part to a server. It is taken out of the
  // address at once and kept for this tab only until the trip is open.
  const LINK = PRE + 'link';
  const takeKey = () => {
    if (!location.hash.startsWith('#k=')) return false;
    sessionStorage.setItem(LINK, location.hash.slice(3));
    history.replaceState(null, '', location.pathname);
    return true;
  };
  const linked = takeKey();
  // Reloaded by an update that a link in another window started (sw.js): that window goes first.
  const giveWay = !linked && new URLSearchParams(location.search).has('v');
  if (giveWay) history.replaceState(null, '', location.pathname); // an ordinary window again from the next load
  // The link tapped while this tab is already open.
  window.addEventListener('hashchange', () => { if (takeKey()) location.reload(); });
  // Resolves to the unlocked trip file. Errors: 'key' = the link is wrong, anything else = not reachable.
  const linkTrip = async () => {
    const text = sessionStorage.getItem(LINK) || '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(text)) throw new Error('key');
    const r = await fetch('trip.bin', {cache: 'no-store'});
    if (!r.ok) throw new Error('http ' + r.status);
    const data = new Uint8Array(await r.arrayBuffer());
    const raw = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    try {
      return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: data.slice(0, 12)}, key, data.slice(12)));
    } catch (e) {
      throw new Error('key');
    }
  };

  // ---------- Home screen ----------
  // Chrome offers the install once; it is kept for the app's own button.
  let offer = null, onOffer = () => {};
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; onOffer(true); });
  window.addEventListener('appinstalled', () => { offer = null; onOffer(false); });
  const watchInstall = (f) => { onOffer = f; f(!!offer); };
  const install = async () => {
    const e = offer;
    offer = null; // an offer works only once
    onOffer(false);
    await e?.prompt();
  };

  // ---------- one active window ----------
  // The newest window takes the lock; the older one stops, so it can never save old data, undo a
  // deletion whose file is gone, or tidy away a ticket the other window is adding.
  let lost = false;
  const stop = () => {
    lost = true;
    const cs = localStorage.getItem(PRE + 'lang') === 'cs';
    const d = document.createElement('div');
    d.id = 'trip-elsewhere';
    d.setAttribute('role', 'alertdialog');
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;'
      + 'justify-content:center;gap:24px;padding:24px;background:#F8F7F4;color:#14213D;font:20px sans-serif;text-align:center';
    const p = document.createElement('div');
    p.textContent = cs ? 'Cesta je otevřená v jiném okně.' : 'The trip is open in another window.';
    const b = document.createElement('button');
    b.textContent = cs ? 'Používat tady' : 'Use it here';
    b.style.cssText = 'font:inherit;padding:14px 28px;border:0;border-radius:99px;background:#006B68;color:#fff';
    b.onclick = () => location.reload();
    d.append(p, b);
    if (document.body) document.body.appendChild(d);
    else window.addEventListener('DOMContentLoaded', () => document.body.appendChild(d));
  };
  const own = new Promise((ok) => {
    if (!navigator.locks) return ok(true);
    navigator.locks.request('circus-trip', giveWay ? {ifAvailable: true} : {steal: true}, (lock) => {
      if (!lock) stop();
      ok(true);
      return lock ? new Promise(() => {}) : undefined;
    }).catch(stop);
  });

  // ---------- tickets ----------
  let dbp;
  const db = () => dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open('circus-trip', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs');
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => no(r.error);
  });
  const run = async (mode, work) => {
    await own;
    if (lost && mode === 'readwrite') throw new Error('lost');
    const tx = (await db()).transaction('docs', mode, {durability: 'strict'});
    const req = work(tx.objectStore('docs'));
    return new Promise((ok, no) => {
      tx.oncomplete = () => ok(req.result);
      tx.onabort = tx.onerror = () => no(tx.error || new Error('storage'));
    });
  };
  const sha = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const typeOf = (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 ? TYPES.pdf
    : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? TYPES.png
    : b[0] === 0xff && b[1] === 0xd8 ? TYPES.jpg : null;

  const putDoc = async (name, bytes) => {
    const mime = typeOf(bytes);
    if (!mime) throw new Error('type');
    if (bytes.length > MAX) throw new Error('size');
    await run('readwrite', (s) => s.put({bytes, mime, modified: Date.now()}, name));
    return mime;
  };
  const getDoc = async (name) => {
    const d = await run('readonly', (s) => s.get(name));
    if (!d) throw new Error('missing');
    return d.bytes;
  };
  const listDocs = async () => {
    const out = [];
    const store = (await db()).transaction('docs').objectStore('docs');
    await new Promise((ok, no) => {
      const r = store.openCursor();
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        const c = r.result;
        if (!c) return ok();
        out.push({name: c.key, mime: c.value.mime, bytes: c.value.bytes.length, modified: c.value.modified});
        c.continue();
      };
    });
    return JSON.stringify(out);
  };

  // ---------- choosing and saving files ----------
  const choose = (accept) => new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.style.display = 'none';
    const done = (f) => { i.remove(); ok(f); };
    i.addEventListener('change', () => done(i.files[0] || null));
    i.addEventListener('cancel', () => done(null));
    document.body.appendChild(i);
    i.click();
  });
  const pickDoc = async (name) => {
    const f = await choose(Object.values(TYPES).join(','));
    if (!f) return null;
    try {
      if (f.size > MAX) throw new Error('size');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const mime = await putDoc(name, bytes);
      return JSON.stringify({name: f.name, mime, bytes: bytes.length, sha256: await sha(bytes)});
    } catch (e) {
      return JSON.stringify({error: String(e && e.message || e)});
    }
  };
  const pickText = async () => {
    // Any type: Android file lists grey out .json files that were saved with another type.
    const f = await choose('');
    return f ? f.text() : null;
  };
  const download = (name, text) => {
    const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  // ---------- PDF pages (Mozilla PDF.js, stored with the app) ----------
  let pdfLib;
  let open = {name: null, doc: null};
  const openPdf = async (data) => {
    pdfLib ??= import(new URL('pdfjs/pdf.min.mjs', document.baseURI).href).then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', document.baseURI).href;
      return m;
    });
    return (await pdfLib).getDocument({
      data,
      standardFontDataUrl: new URL('pdfjs/standard_fonts/', document.baseURI).href,
      wasmUrl: new URL('pdfjs/wasm/', document.baseURI).href,
      isEvalSupported: false,
      enableXfa: false,
    }).promise;
  };
  const pdf = async (name) => {
    if (open.name !== name) {
      const doc = await openPdf((await getDoc(name)).slice());
      open.doc?.loadingTask.destroy();
      open = {name, doc};
    }
    return open.doc;
  };
  const pdfPages = async (name) => (await pdf(name)).numPages;
  const pdfPage = async (name, index, width) => {
    const page = await (await pdf(name)).getPage(index + 1);
    const base = page.getViewport({scale: 1});
    const viewport = page.getViewport({scale: Math.min(width / base.width, 8000 / base.height)});
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    await page.render({canvas, viewport, background: 'white'}).promise;
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('memory');
    return new Uint8Array(await blob.arrayBuffer());
  };

  // ---------- notes: the words of a text or PDF file ----------
  const MAX_NOTES = 200000;
  const wordsOf = async (f) => {
    if (f.size > MAX) throw new Error('size');
    const bytes = new Uint8Array(await f.arrayBuffer());
    let text;
    if (typeOf(bytes) === TYPES.pdf) {
      const doc = await openPdf(bytes);
      const pages = [];
      for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
        const c = await (await doc.getPage(n)).getTextContent();
        pages.push(c.items.map((x) => (x.str ?? '') + (x.hasEOL ? '\n' : '')).join(''));
      }
      doc.loadingTask.destroy();
      text = pages.join('\n');
    } else {
      text = new TextDecoder('utf-8', {fatal: true}).decode(bytes); // a photo or a Word file is not text
      if (text.includes('\0')) throw new Error('type');
    }
    if (!text.trim()) throw new Error('empty');
    return text.slice(0, MAX_NOTES);
  };
  const pickNotes = async () => {
    const f = await choose('');
    return f ? wordsOf(f) : null;
  };
  // What Android's Share sent here: the service worker (sw.js) put it in this device's cache.
  const takeShared = async () => {
    if (!new URLSearchParams(location.search).has('shared')) return null;
    history.replaceState(null, '', location.pathname);
    const box = await caches.open('circus-shared');
    const keys = await box.keys();
    const parts = [];
    for (const k of keys) {
      const f = await (await box.match(k)).blob();
      await box.delete(k);
      try { parts.push(await wordsOf(f)); } catch (e) { /* a photo: the page says what to do */ }
    }
    return parts.join('\n').slice(0, MAX_NOTES);
  };

  // ---------- the plan (localStorage) ----------
  const read = (key) => localStorage.getItem(PRE + key);
  const drop = (key) => localStorage.removeItem(PRE + key);
  // Returns an error text instead of throwing, so Dart can show it.
  const write = (key, value) => {
    if (lost) return 'lost';
    try {
      localStorage.setItem(PRE + key, value);
      return localStorage.getItem(PRE + key) === value ? null : 'verify';
    } catch (e) {
      return String(e && e.name || e);
    }
  };

  const share = async (text, title) => {
    if (!navigator.share) return false;
    try {
      await navigator.share({title, text});
    } catch (e) {
      if (e.name !== 'AbortError') return false;
    }
    return true;
  };
  const openUrl = (url) => {
    const a = document.createElement('a');
    a.href = url;
    if (url.startsWith('http')) a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // ---------- Claude inside the app ----------
  // The only other address this page may talk to. The person's own key stays in this browser (localStorage).
  // Returns "<status> <body>"; 0 = no connection.
  const ai = async (what, body, key) => {
    if (what !== 'messages' && what !== 'models') return '400 ';
    try {
      const r = await fetch('https://api.anthropic.com/v1/' + what, {
        method: body ? 'POST' : 'GET', body: body || undefined, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        signal: AbortSignal.timeout(240000),
        headers: {
          'content-type': 'application/json', 'x-api-key': key || read('ai') || '', 'anthropic-version': '2026-10-21',
          'anthropic-dangerous-direct-browser-access': 'true', ...(body ? {'anthropic-beta': 'server-side-fallback-2026-07-01'} : {}),
        },
      });
      return r.status + ' ' + await r.text();
    } catch (e) {
      return '0 ';
    }
  };

  const keep = async () => (await navigator.storage?.persist?.()) ?? false;
  const offline = 'serviceWorker' in navigator
    ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => true, () => false)
    : Promise.resolve(false);

  window.circusTrip = {
    putDoc, getDoc, listDocs, pickDoc, pickText, download, pdfPages, pdfPage, read, write, drop, share, openUrl, ai, keep, sha,
    own: () => own,
    hasLink: () => sessionStorage.getItem(LINK) !== null,
    linkDone: () => sessionStorage.removeItem(LINK),
    linkTrip, watchInstall, install, pickNotes, takeShared,
    deleteDoc: (name) => run('readwrite', (s) => s.delete(name)).then(() => true),
    offlineReady: () => offline,
  };
})();
