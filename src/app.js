import { parseBlob } from 'music-metadata';

const VERSION = 7;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const cmp = new Intl.Collator('de', { numeric: true, sensitivity: 'base' }).compare;
const time = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const count = (n) => `${n} Titel`;
const ICON = {
  play: 'M8 5v14l11-7z', pause: 'M6 5h4v14H6zM14 5h4v14h-4z', next: 'M6 18l8.5-6L6 6zM16 6h2v12h-2z', prev: 'M6 6h2v12H6zM9.5 12l8.5 6V6z',
  more: 'M12 8a2 2 0 100-4 2 2 0 000 4zm0 2a2 2 0 100 4 2 2 0 000-4zm0 6a2 2 0 100 4 2 2 0 000-4z',
  heart: 'M12 21l-1.5-1.3C5.4 15.1 2 12 2 8.3 2 5.4 4.3 3 7.2 3c1.8 0 3.6.9 4.8 2.2C13.2 3.9 15 3 16.8 3 19.7 3 22 5.4 22 8.3c0 3.7-3.4 6.8-8.5 11.4z',
  shuffle: 'M10.6 9.2L5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4l-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z', down: 'M7.4 8.6L12 13.2l4.6-4.6L18 10l-6 6-6-6z',
  back: 'M15.4 7.4L14 6l-6 6 6 6 1.4-1.4L10.8 12z', note: 'M12 3v10.6A4 4 0 1014 17V7h4V3z', list: 'M3 6h13v2H3zm0 5h13v2H3zm0 5h9v2H3zm12-1v6l5-3z',
  get: 'M11 4h2v8l3-3 1.4 1.4L12 15.8l-5.4-5.4L8 9l3 3zM5 18h14v2H5z', add: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  edit: 'M3 17.3V21h3.8L17.8 9.9l-3.7-3.7zM20.7 7a1 1 0 000-1.4l-2.3-2.3a1 1 0 00-1.4 0l-1.8 1.8 3.7 3.7z', up: 'M12 5l7 7-1.4 1.4L13 8.8V20h-2V8.8l-4.6 4.6L5 12z',
  bin: 'M6 19a2 2 0 002 2h8a2 2 0 002-2V7H6zM19 4h-3.500l-1-1h-5l-1 1H5v2h14z', ok: 'M9 16.2L4.800 12l-1.400 1.400L9 19 21 7l-1.400-1.400z',
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
const ico = (n, act, label, data = '', cls = '') => `<button class="ico ${cls}" data-act="${act}" ${data} aria-label="${label}">${icon(n)}</button>`;

/* ---------- Speicher ---------- */
const dbReady = new Promise((ok, bad) => {
  const r = indexedDB.open('funkloch', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('tracks', { keyPath: 'id' });
    r.result.createObjectStore('lists', { keyPath: 'id' });
    r.result.createObjectStore('files');
    r.result.createObjectStore('covers');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => bad(r.error);
});
async function tx(stores, mode, fn) {
  const db = await dbReady;
  return new Promise((ok, bad) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => bad(t.error);
  });
}
const get = (s, k) => tx(s, 'readonly', (t) => t.objectStore(s).get(k));
const all = (s) => tx(s, 'readonly', (t) => t.objectStore(s).getAll());
const put = (s, v, k) => tx(s, 'readwrite', (t) => { t.objectStore(s).put(v, k); });

let tracks = new Map(), lists = [], covers = new Map();
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('funkloch.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('funkloch.' + k, JSON.stringify(v)); } catch { /* egal */ } },
};

/* ---------- Import ---------- */
async function shrink(blob, max = 600) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, img.width * f); c.height = Math.max(1, img.height * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
const THUMB = 'thumb|';
async function addThumb(ck, blob) {
  const th = await shrink(blob, 160);
  if (th) { await put('covers', th, THUMB + ck); covers.set(THUMB + ck, URL.createObjectURL(th)); }
}
const albumKey = (t) => (t.album ? `${(t.albumArtist || t.artist).toLowerCase()}|${t.album.toLowerCase()}` : '');
const sameKey = (t) => [t.title, t.artist, t.album].join('|').toLowerCase() + '|' + t.size;

// Gibt 'neu' oder 'doppelt' zurück
async function importFile(file, hint = {}) {
  let c = {}, dur = 0;
  try {
    const m = await parseBlob(file, { duration: true });
    c = m.common; dur = m.format.duration || 0;
  } catch { /* ohne Tags: Dateiname */ }
  const base = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const parts = base.replace(/^\d{1,3}[\s.)-]+(?=\D)/, '').split(/\s+[-–]\s+/);
  const t = {
    id: uid(),
    title: c.title || hint.title || (parts.length > 1 ? parts.slice(1).join(' - ') : parts[0]) || base,
    artist: c.artist || hint.artist || (parts.length > 1 ? parts[0] : 'Unbekannt'),
    album: c.album || hint.album || '', albumArtist: c.albumartist || '',
    no: c.track?.no || 0, disc: c.disk?.no || 0, dur, size: file.size, added: Date.now(), fav: false, cover: '',
  };
  const key = sameKey(t);
  for (const o of tracks.values()) if (sameKey(o) === key) return 'doppelt';
  const pic = c.picture?.[0];
  const ck = albumKey(t) || t.id;
  if (covers.has(ck)) t.cover = ck;
  else if (pic) {
    const small = await shrink(new Blob([pic.data], { type: pic.format }));
    if (small) { await put('covers', small, ck); covers.set(ck, URL.createObjectURL(small)); t.cover = ck; await addThumb(ck, small); }
  }
  await tx(['tracks', 'files'], 'readwrite', (x) => {
    x.objectStore('files').put(new Blob([file], { type: file.type || 'audio/mpeg' }), t.id);
    x.objectStore('tracks').put(t);
  });
  tracks.set(t.id, t);
  return 'neu';
}

async function importMany(files) {
  navigator.storage?.persist?.().catch(() => {});
  let neu = 0, dup = 0, bad = 0, i = 0;
  for (const f of files) {
    toast(`Importiere ${++i} von ${files.length} …`, true);
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|flac|wav)$/i.test(f.name)) { bad++; continue; }
    try { (await importFile(f)) === 'neu' ? neu++ : dup++; } catch (e) {
      if (e?.name === 'QuotaExceededError') { toast('Kein Speicherplatz mehr frei'); render(); return; }
      bad++;
    }
  }
  toast([`${neu} importiert`, dup && `${dup} schon vorhanden`, bad && `${bad} nicht lesbar`].filter(Boolean).join(', '));
  render();
}

/* ---------- Player ---------- */
// Zwei Player: Der nächste Titel startet, bevor der alte endet. So entsteht keine Stille,
// in der iOS die App bei gesperrtem Bildschirm schlafen legt.
const els = [$('#audio'), $('#audio2')];
let [audio, spare] = els, spareId = null;
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* nicht unterstützt */ }
let queue = [], order = [], pos = -1, shuffle = false, repeat = 'off', urls = new Map(), turn = 0, resumeAt = 0;
const cur = () => tracks.get(queue[pos]);
const neighbor = (d) => {
  const p = pos + d;
  if (p >= 0 && p < queue.length) return p;
  return repeat === 'all' && queue.length ? (p + queue.length) % queue.length : -1;
};
const around = (d) => (queue.length ? (pos + d + queue.length) % queue.length : -1); // von Hand geht es immer im Kreis
const autoNext = () => (repeat === 'one' ? pos : neighbor(1));
async function urlFor(id) {
  if (!urls.has(id)) {
    const b = await get('files', id);
    if (!b) return null;
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(b));
  }
  return urls.get(id);
}
// Nachbartitel bereithalten: iOS erlaubt im Sperrbildschirm nur sofortigen Titelwechsel
async function prime() {
  const keep = new Set([queue[pos], queue[around(1)], queue[around(-1)]].filter(Boolean));
  for (const [id, u] of urls) if (!keep.has(id)) { URL.revokeObjectURL(u); urls.delete(id); }
  for (const id of keep) await urlFor(id);
  ready();
}
// Nächsten Titel im zweiten Player vorladen
function ready() {
  const n = autoNext(), id = queue[n < 0 ? around(1) : n], u = urls.get(id);
  if (!spare.paused && !spare.ended) return; // spielt noch aus, danach erneut
  if (!u) { spareId = null; return; }
  if (spareId === id && spare.src === u) return;
  spare.src = u; spare.load(); spareId = id;
}
const events = store.get('log', []);
function log(what, el = audio) {
  events.push(`${new Date().toISOString().slice(11, 23)} ${what} p${els.indexOf(el)}${el === audio ? '*' : ''} ${el.currentTime.toFixed(1)}/${(el.duration || 0).toFixed(0)} ${el.paused ? 'aus' : 'an'} ${document.hidden ? 'gesperrt' : 'offen'}`);
  if (events.length > 120) events.splice(0, events.length - 120);
}
for (const ev of ['play', 'playing', 'pause', 'ended', 'waiting', 'stalled', 'error']) els.forEach((el) => el.addEventListener(ev, () => log(ev, el)));
let switched = 0, userPause = false, revived = 0;
const idle = (el) => el.paused || el.ended;
// Alten Titel ans Ende spulen statt pausieren: iOS hält sonst auf dem Sperrbildschirm alles an
function finish(old) {
  if (idle(old)) return;
  if (isFinite(old.duration)) old.currentTime = Math.max(0, old.duration - 0.05); else old.pause();
  setTimeout(() => { if (old === spare && !idle(old)) old.pause(); }, 1500);
}
function start(url, play, soft) {
  const old = audio, running = !idle(audio);
  const prepared = spareId === queue[pos] && spare.src === url;
  const swap = play && idle(spare) && (prepared || running);
  if (play) { resumeAt = 0; userPause = false; switched = Date.now(); revived = 0; }
  if (swap) {
    if (!prepared) spare.src = url;
    [audio, spare] = [spare, audio]; spareId = null;
  } else { if (!idle(spare)) spare.pause(); audio.src = url; }
  if (play) {
    log(swap ? 'wechsel' : 'start'); audio.play().then(() => { if (swap && !soft && old === spare) finish(old); }).catch((e) => {
      log('abgelehnt ' + e.name);
      if (e.name === 'AbortError') return;
      if (!swap || audio === old) return toast('Titel lässt sich nicht abspielen');
      [audio, spare] = [old, audio]; spareId = null; // zurück auf den schon freigeschalteten Player
      audio.src = url;
      audio.play().catch(() => toast('Titel lässt sich nicht abspielen'));
    });
  }
  session(); save(); paint(); prime();
}
function halt() { userPause = true; audio.pause(); }
function load(p, play = true, soft = false) {
  if (p < 0 || p >= queue.length) return;
  pos = p;
  const mine = ++turn, id = queue[p];
  if (urls.has(id)) return start(urls.get(id), play, soft);
  if (play && !audio.src) audio.load(); // schaltet Audio innerhalb des Fingertipps frei
  paint();
  urlFor(id).then((u) => { if (mine === turn) u ? start(u, play, soft) : toast('Datei fehlt'); });
}
function mix(ids, first) {
  const a = ids.filter((i) => i !== first);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return first ? [first, ...a] : a;
}
function playFrom(ids, id) {
  if (!ids.length) return;
  order = [...ids];
  queue = shuffle ? mix(ids, id) : [...ids];
  load(id ? queue.indexOf(id) : 0);
}
function skip(d) {
  if (d < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
  load(around(d));
}
function toggle() {
  if (!cur()) return;
  if (!audio.src) return load(pos);
  audio.paused ? audio.play().catch(() => load(pos)) : halt();
}
function session() {
  const t = cur();
  if (!('mediaSession' in navigator) || !t) return;
  const art = covers.get(t.cover);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title, artist: t.artist, album: t.album,
    artwork: art ? [{ src: art, sizes: '600x600', type: 'image/jpeg' }] : [{ src: new URL('icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }],
  });
}
// Bei jedem Start neu setzen: iOS zeigt sonst die 10-Sekunden-Knöpfe statt der Titelwahl
function controls() {
  if (!('mediaSession' in navigator)) return;
  const h = { seekbackward: null, seekforward: null, play: () => { log('taste play'); userPause = false; audio.play().catch((e) => log('abgelehnt ' + e.name)); announceSoon(); },
    pause: () => {
      log('taste pause');
      if (Date.now() - switched > 1000) halt(); else announceSoon(); // kommt direkt nach einem Wechsel von iOS selbst
    },
    previoustrack: () => { log('taste zurück'); skip(-1); }, nexttrack: () => { log('taste weiter'); skip(1); }, seekto: (d) => { audio.currentTime = d.seekTime; } };
  for (const k in h) try { navigator.mediaSession.setActionHandler(k, h[k]); } catch { /* nicht unterstützt */ }
}
controls();
const save = () => store.set('player', { queue, order, pos, shuffle, repeat, at: resumeAt || audio.currentTime || 0 });
const on = (type, fn, other) => els.forEach((el) => el.addEventListener(type, () => (el === audio ? fn() : other?.())));
const fixDur = () => { const t = cur(); if (t && !t.dur && isFinite(audio.duration)) { t.dur = audio.duration; put('tracks', t); } };
function position() {
  try { if (isFinite(audio.duration)) navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 }); } catch { /* egal */ }
}
const state = (v) => { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = v; };
// Sperrbildschirm neu informieren. Der Umweg über 'none' ist nötig, weil iOS gleiche Werte ignoriert
function announce() {
  if (idle(audio)) return;
  state('none'); state('playing'); position(); paint();
}
let again = [];
function announceSoon() {
  again.forEach(clearTimeout);
  again = [150, 600, 1500, 3000].map((ms) => setTimeout(() => { if (!idle(audio)) session(); announce(); }, ms));
}
on('ended', () => { const p = autoNext(); if (p >= 0) load(p); else { state('paused'); paint(); } }, () => { ready(); announceSoon(); });
on('play', () => { fixDur(); state('playing'); position(); paint(); });
on('pause', () => {
  // Direkt nach einem Titelwechsel nicht von iOS anhalten lassen
  if (!audio.ended && !userPause && Date.now() - switched < 4000 && revived < 5) { revived++; log('fortgesetzt'); announceSoon(); audio.play().catch(() => paint()); return; }
  if (!audio.ended) { spare.pause(); state('paused'); } save(); paint(); }, () => ready());
on('playing', () => { controls(); announce(); announceSoon(); });
on('seeked', position);
on('loadedmetadata', () => {
  if (resumeAt) { audio.currentTime = resumeAt; resumeAt = 0; }
  fixDur(); position(); tick();
});
// iOS gibt jeden Player erst nach einem Fingertipp frei
document.addEventListener('click', () => {
  if (audio.paused && audio.src) { resumeAt = audio.currentTime; audio.load(); }
  if (spare.paused) spare.load();
}, { capture: true, once: true });
on('timeupdate', () => {
  tick();
  const left = audio.duration - audio.currentTime, p = autoNext();
  if (!audio.paused && !dragging && audio.duration > 3 && left < 0.6 && p >= 0 && spareId === queue[p]) load(p, true, true);
});

/* ---------- Ansicht ---------- */
let tab = 'musik', seg = store.get('seg', 'titel'), q = '', sub = null;
let web = { q: '', items: null, item: null, busy: false, err: '', done: {} };
const view = $('#view');

const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function cover(t, name = t?.album || t?.title, big = false) {
  const u = t && ((!big && covers.get(THUMB + t.cover)) || covers.get(t.cover));
  if (u) return `<img class="cov" src="${u}" alt="" decoding="async">`;
  const h = 245 + (hue(name) % 75);
  return `<span class="cov" style="background:linear-gradient(140deg,hsl(${h} 50% 48%),hsl(${h - 10} 55% 20%))" aria-hidden="true"><b>${esc([...String(name || '?')][0]?.toUpperCase())}</b></span>`;
}
const BARS = '<i class="bars" aria-hidden="true"><i></i><i></i><i></i></i>';
const ring = `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" pathLength="100"/><circle class="arc" cx="50" cy="50" r="48" pathLength="100"/></svg>`;
const row = (t) => `<div class="row ${cur()?.id === t.id ? 'now' : ''}" data-id="${t.id}">
  <button class="main" data-act="play" data-id="${t.id}"><span class="cw">${cover(t)}${BARS}</span><span class="txt"><span class="t">${esc(t.title)}</span><span class="s">${esc(t.artist)}</span></span></button>
  ${ico('more', 'menu', 'Mehr zu ' + esc(t.title), `data-id="${t.id}"`)}</div>`;
const line = (attrs, cov, t, s) => `<div class="row"><button class="main" ${attrs}>${cov}<span class="txt"><span class="t">${esc(t)}</span><span class="s">${esc(s)}</span></span></button></div>`;

// Fertige Seiten bleiben erhalten. Ein Wechsel hängt sie nur um, statt sie neu zu bauen.
let page = null, building = null;
const pages = new Map();
function rows(ts) {
  const n = Math.max(40, Math.ceil(building.want / 64) + 30);
  building.rest = ts.slice(n);
  building.plays = ts.map((t) => t.id);
  return `<div class="rows">${ts.slice(0, n).map(row).join('')}</div>`;
}
view.addEventListener('scroll', () => {
  if (page?.rest.length && view.scrollHeight - view.scrollTop - view.clientHeight < 1800) page.el.querySelector('.rows')?.insertAdjacentHTML('beforeend', page.rest.splice(0, 50).map(row).join(''));
}, { passive: true });
const hit = (t) => !q || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q.toLowerCase());
const byAlbum = (a, b) => a.disc - b.disc || a.no - b.no || cmp(a.title, b.title);
const group = (arr, key) => arr.reduce((m, t) => { const k = key(t); if (k) (m.get(k) || m.set(k, []).get(k)).push(t); return m; }, new Map());
const empty = (h, p, b = '') => `<div class="empty"><strong>${h}</strong>${p}${b ? '<br>' + b : ''}</div>`;
const actions = (n) => `<div class="bar"><span class="n">${count(n)}</span><button class="round" data-act="mixall" aria-label="Zufällig abspielen">${icon('shuffle')}</button><button class="round main1" data-act="all" aria-label="Alle abspielen">${icon('play')}</button></div>`;

function listTracks(l) {
  return l.id === 'fav' ? [...tracks.values()].filter((t) => t.fav).sort((a, b) => cmp(a.title, b.title)) : l.ids.map((i) => tracks.get(i)).filter(Boolean);
}
const findList = (id) => (id === 'fav' ? { id: 'fav', name: 'Favoriten' } : lists.find((l) => l.id === id));

function libBody() {
  if (!tracks.size) return empty('Kein Netz? Kein Problem.', 'Lade deine Musik einmal hinein. Danach läuft sie überall, auch im Funkloch.', '<button class="pill" data-act="pick">Musik hinzufügen</button>');
  const ts = [...tracks.values()].filter(hit);
  if (!ts.length) return empty('Nichts gefunden', `Kein Titel passt zu „${esc(q)}“.`);
  if (seg === 'alben') {
    const g = [...group(ts, albumKey)].sort((a, b) => cmp(a[1][0].album, b[1][0].album));
    return g.length ? `<div class="grid">${g.map(([k, a]) => `<button data-act="open" data-kind="album" data-key="${esc(k)}">${cover(a.find((t) => t.cover) || a[0], undefined, true)}<span class="t">${esc(a[0].album)}</span><span class="s">${esc(a[0].albumArtist || a[0].artist)}</span></button>`).join('')}</div>` : empty('Keine Alben', 'Deine Titel haben keine Albumangabe. Du kannst sie über das Menü am Titel ergänzen.');
  }
  if (seg === 'artists') return `<div class="artists">${[...group(ts, (t) => t.artist)].sort((a, b) => cmp(a[0], b[0])).map(([k, a]) => line(`data-act="open" data-kind="artist" data-key="${esc(k)}"`, cover(a.find((t) => t.cover), k), k, count(a.length))).join('')}</div>`;
  ts.sort(seg === 'neu' ? (a, b) => b.added - a.added : (a, b) => cmp(a.title, b.title));
  return actions(ts.length) + rows(ts);
}

function subView() {
  let ts, name, info = '', extra = '';
  if (sub.kind === 'list') {
    const l = findList(sub.key);
    if (!l) return null;
    ts = listTracks(l); name = l.name;
    if (l.id !== 'fav') extra = ico('more', 'listmenu', 'Playlist bearbeiten', `data-id="${l.id}"`);
  } else {
    ts = [...tracks.values()].filter((t) => (sub.kind === 'album' ? albumKey(t) : t.artist) === sub.key);
    if (!ts.length) return null;
    ts.sort(sub.kind === 'album' ? byAlbum : (a, b) => cmp(a.album, b.album) || byAlbum(a, b));
    name = sub.kind === 'album' ? ts[0].album : sub.key;
    if (sub.kind === 'album') info = ts[0].albumArtist || ts[0].artist;
  }
  return `<div class="ptop"><button class="ico" data-act="back" aria-label="Zurück">${icon('back')}</button>${extra}</div>
    <div class="hero ${sub.kind === 'artist' ? 'artists' : ''}">${cover(ts.find((t) => t.cover), name, true)}<h1>${esc(name)}</h1><span class="s">${esc(info)}</span></div>
    ${ts.length ? actions(ts.length) + rows(ts) : empty('Noch leer', 'Tippe bei einem Titel auf die drei Punkte und wähle „Zu Playlist“.')}`;
}

function webView() {
  const top = `<div class="head"><h1>Entdecken</h1></div>
    <form id="wf"><input class="search" id="wq" type="search" enterkeyhint="search" placeholder="Freie Musik suchen" aria-label="Freie Musik suchen" value="${esc(web.q)}"></form>`;
  if (web.busy) return top + empty('Sucht Empfang …', '');
  if (web.err) return top + empty('Kein Empfang', web.err);
  if (web.item) {
    const it = web.item;
    return `<div class="ptop"><button class="ico" data-act="wback" aria-label="Zurück zu den Ergebnissen">${icon('back')}</button></div><div class="head"><h1>${esc(it.title)}</h1></div>
      <p class="note">${esc(it.artist)}${it.license ? ` · <a href="${esc(it.license)}" target="_blank" rel="noopener">Lizenz</a>` : ''}</p>
      ${it.files.length ? `<button class="pill" data-act="getall">Alle laden</button>` + it.files.map((f, i) => {
        const s = web.done[f.url];
        return `<div class="row"><span class="main"><span class="txt"><span class="t">${esc(f.title)}</span><span class="s">${s === 'lädt' ? 'Wird geladen …' : s === 'ok' ? 'In deiner Musik' : f.mb + ' MB'}</span></span></span>${s === 'ok' ? `<span class="ico on">${icon('ok')}</span>` : s === 'lädt' ? '' : ico('get', 'get', esc(f.title) + ' laden', `data-i="${i}"`)}</div>`;
      }).join('') : empty('Keine MP3s', 'Dieses Album enthält keine ladbaren Titel.')}`;
  }
  if (!web.items) return top + `<div class="chips">${['Ambient', 'Techno', 'Hip Hop', 'Jazz', 'House', 'Rock', 'Lo-Fi', 'Drum and Bass'].map((g) => `<button data-act="genre" data-g="${g}">${g}</button>`).join('')}</div><p class="note">Kostenlos von Netlabels aus dem Internet Archive. Laden braucht WLAN, Hören nicht.</p><button class="link" data-act="protocol">Version ${VERSION} · Fehlerprotokoll kopieren</button>`;
  return top + (web.items.length ? web.items.map((d) => line(`data-act="witem" data-id="${esc(d.identifier)}"`, cover(null, d.title), d.title, [].concat(d.creator || 'Unbekannt').join(', '))).join('') : empty('Nichts gefunden', 'Versuch es mit einem Genre.'));
}

const SEGS = [['titel', 'Titel'], ['alben', 'Alben'], ['artists', 'Künstler'], ['neu', 'Neu']];
function html() {
  if (tab === 'web') return webView();
  if (sub) return subView();
  if (tab === 'listen') return `<div class="head"><h1>Playlists</h1><button class="round" data-act="newlist" aria-label="Neue Playlist">${icon('add')}</button></div>` +
    [findList('fav'), ...lists].map((l) => { const ts = listTracks(l); return line(`data-act="open" data-kind="list" data-key="${l.id}"`, cover(ts.find((t) => t.cover), l.name), l.name, count(ts.length)); }).join('');
  if (!tracks.size) return `<h1 class="vh">Musik</h1><div id="body">${libBody()}</div>`;
  return `<h1 class="vh">Musik</h1><div class="head"><div class="seg">${SEGS.map(([k, n]) => `<button data-act="seg" data-k="${k}" class="${seg === k ? 'on' : ''}" aria-pressed="${seg === k}">${n}</button>`).join('')}</div><button class="round" data-act="pick" aria-label="Musik hinzufügen">${icon('add')}</button></div>
    <input class="search" id="q" type="search" placeholder="Suchen" aria-label="Musik durchsuchen" value="${esc(q)}"><div id="body">${libBody()}</div>`;
}
const pageKey = () => (tab === 'web' ? 'web' : sub ? `sub|${sub.kind}|${sub.key}` : tab === 'listen' ? 'listen' : 'musik|' + seg);
function go(top, fresh) {
  const k = pageKey(), y = view.scrollTop;
  if (page) page.y = y;
  let p = fresh ? null : pages.get(k);
  if (!p) {
    building = p = { k, el: document.createElement('div'), rest: [], plays: [], y: page?.k === k ? y : 0, want: 0 };
    p.want = top ?? p.y;
    const h = html();
    if (h === null) { sub = null; return go(top, fresh); }
    p.el.innerHTML = h;
    pages.set(k, p);
  }
  page = p;
  if (view.firstChild !== p.el) view.replaceChildren(p.el);
  view.scrollTop = top ?? p.y;
  document.querySelectorAll('#tabs button').forEach((b) => { const a = b.dataset.k === tab; b.classList.toggle('on', a); a ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  paint();
}
// Daten geändert: alle gemerkten Seiten verwerfen
function render(top) { pages.clear(); go(top, true); }
function renderWeb(top) { pages.delete('web'); if (tab === 'web') go(top, true); }
$('#tabs').innerHTML = [['musik', 'note', 'Musik'], ['listen', 'list', 'Playlists'], ['web', 'get', 'Entdecken']].map(([k, i, n]) => `<button data-act="tab" data-k="${k}">${icon(i)}<span>${n}</span></button>`).join('');

/* ---------- Player-Ansicht: einmal bauen, danach nur Werte tauschen ---------- */
const both = icon('play').replace('<svg', '<svg class="ip"') + icon('pause').replace('<svg', '<svg class="ii"');
$('#mini').innerHTML = `<button class="main" data-act="expand" aria-label="Player öffnen"><span class="disc"><span class="art"></span>${ring}</span><span class="txt"><span class="t"></span><span class="s"></span></span></button><button class="ico" data-act="toggle">${both}</button>${ico('next', 'next', 'Nächster Titel')}`;
$('#player').innerHTML = `<div class="pwrap"><div class="ptop">${ico('down', 'collapse', 'Player schließen')}<span class="al"></span>${ico('more', 'menu', 'Mehr')}</div>
  <div class="disc" id="disc" role="slider" tabindex="0" aria-label="Position im Titel" aria-valuemin="0"><i class="wave"></i><i class="wave w2"></i><span class="art"></span>${ring}<i class="knob"></i></div>
  <div class="times"><span id="t0">0:00</span><span id="t1">0:00</span></div>
  <div class="ptitle"><span class="txt"><span class="t"></span><span class="s"></span></span>${ico('heart', 'fav', 'Favorit')}</div>
  <div class="ctl">${ico('shuffle', 'shuffle', 'Zufällige Reihenfolge')}${ico('prev', 'prev', 'Vorheriger Titel')}<button class="play" data-act="toggle">${both}</button>${ico('next', 'next', 'Nächster Titel')}<button class="ico" data-act="repeat">${icon('repeat')}<b>1</b></button></div>
  <div id="next"></div></div>`;
const P = { mini: $('#mini'), full: $('#player'), arcs: [$('#mini .arc'), $('#player .arc')], knob: $('#player .knob'), disc: $('#disc'), t0: $('#t0'), t1: $('#t1') };
const isOpen = () => P.full.classList.contains('open');

const tints = new Map();
function tint(t) { // Grundfarbe des Covers für den Schein im Player
  const u = covers.get(THUMB + t.cover) || covers.get(t.cover), key = t.cover;
  const set = (c) => { if (cur()?.id === t.id) P.full.style.setProperty('--glow', c); };
  if (!u) return set('#3a1a6b');
  if (tints.has(key)) return set(tints.get(key));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data;
    let best = -1, h = 265;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = hi - lo;
      if (s > best) { best = s; if (s > 24) h = Math.round((hi === r ? ((g - b) / s + 6) % 6 : hi === g ? (b - r) / s + 2 : (r - g) / s + 4) * 60); }
    }
    if (h < 235 || h > 318) h = h > 95 && h < 235 ? 240 : 316; // immer im Lila-Bereich bleiben
    tints.set(key, `hsl(${h} 55% 25%)`); set(tints.get(key));
  };
  img.src = u;
}

let paintedTrack = '', paintedNext = '', paintedOn = null;
function paint() {
  const t = cur(), on = !audio.paused && !audio.ended;
  view.querySelectorAll('.row.now').forEach((r) => { if (r.dataset.id !== t?.id) r.classList.remove('now'); });
  P.mini.hidden = !t;
  if (!t) { openPlayer(false); document.body.classList.remove('playing'); paintedOn = null; return; }
  view.querySelector(`.row[data-id="${t.id}"]`)?.classList.add('now');
  if (on !== paintedOn) {
    paintedOn = on;
    document.body.classList.toggle('playing', on);
    document.querySelectorAll('[data-act=toggle]').forEach((b) => b.setAttribute('aria-label', on ? 'Pause' : 'Abspielen'));
  }
  const sig = [t.id, t.title, t.artist, t.album, t.cover, t.fav, covers.has(THUMB + t.cover), shuffle, repeat].join('|');
  if (sig !== paintedTrack) {
    paintedTrack = sig;
    for (const r of [P.mini, P.full]) {
      r.querySelector('.txt .t').textContent = t.title;
      r.querySelector('.txt .s').textContent = t.artist;
      const c = cover(t, undefined, r === P.full), art = r.querySelector('.art');
      if (art.dataset.c !== c) { art.dataset.c = c; art.innerHTML = c; }
    }
    P.full.querySelector('.al').textContent = t.album;
    P.full.querySelector('[data-act=menu]').dataset.id = t.id;
    const f = P.full.querySelector('[data-act=fav]');
    f.dataset.id = t.id; f.classList.toggle('on', t.fav); f.setAttribute('aria-label', t.fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten');
    const s = P.full.querySelector('[data-act=shuffle]'), r = P.full.querySelector('[data-act=repeat]');
    s.classList.toggle('on', shuffle); s.setAttribute('aria-pressed', shuffle);
    r.classList.toggle('on', repeat !== 'off'); r.classList.toggle('one', repeat === 'one');
    r.setAttribute('aria-label', 'Wiederholen: ' + { off: 'aus', all: 'alle', one: 'dieser Titel' }[repeat]);
    tint(t);
  }
  if (isOpen()) paintNext();
  tick();
}
function paintNext() {
  const next = queue.slice(pos + 1, pos + 11).map((i) => tracks.get(i)).filter(Boolean), sig = pos + '|' + next.map((n) => n.id + n.title);
  if (sig === paintedNext) return;
  paintedNext = sig;
  $('#next').innerHTML = next.length ? '<h2>Als Nächstes</h2>' + next.map((n, i) => line(`data-act="jump" data-p="${pos + 1 + i}"`, cover(n), n.title, n.artist)).join('') : '';
}
let dragging = false, dragTo = 0, lastSave = 0;
function tick() {
  const d = isFinite(audio.duration) ? audio.duration : cur()?.dur || 0, at = dragging ? dragTo * d : resumeAt || audio.currentTime, f = d ? Math.min(1, at / d) : 0;
  if (Date.now() - lastSave > 5000) { lastSave = Date.now(); save(); }
  if (document.hidden) return;
  if (!isOpen()) { P.arcs[0].style.strokeDashoffset = 100 - f * 100; return; }
  P.arcs[1].style.strokeDashoffset = 100 - f * 100;
  P.knob.style.transform = `rotate(${f * 360}deg)`;
  P.t0.textContent = time(at); P.t1.textContent = time(d);
  P.disc.setAttribute('aria-valuemax', Math.round(d)); P.disc.setAttribute('aria-valuenow', Math.round(at)); P.disc.setAttribute('aria-valuetext', `${time(at)} von ${time(d)}`);
}

// Ring ziehen = spulen, Cover wischen = Titel wechseln, nach unten wischen = schließen
const angle = (e) => {
  const b = P.disc.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
  return { f: ((Math.atan2(x, -y) / (2 * Math.PI)) + 1) % 1, r: Math.hypot(x, y) / (b.width / 2) };
};
P.disc.addEventListener('pointerdown', (e) => {
  const a = angle(e);
  if (a.r < 0.8 || a.r > 1.18) return;
  dragging = true; dragTo = a.f; P.disc.setPointerCapture(e.pointerId); P.disc.classList.add('drag'); tick();
});
P.disc.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const { f } = angle(e);
  dragTo = Math.abs(f - dragTo) > 0.5 ? (dragTo > 0.5 ? 0.999 : 0) : f; // nicht über den Anfang springen
  tick();
});
const drop = (e) => {
  if (!dragging) return;
  if (e.type === 'pointerup' && isFinite(audio.duration)) audio.currentTime = dragTo * audio.duration;
  dragging = false; P.disc.classList.remove('drag'); tick();
};
P.disc.addEventListener('pointerup', drop); P.disc.addEventListener('pointercancel', drop);
P.disc.addEventListener('keydown', (e) => {
  const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
  if (d) { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime + d); tick(); }
});
let touch = null;
document.addEventListener('touchstart', (e) => {
  const p = e.touches[0], b = e.target.closest?.('[data-act=play]');
  touch = e.touches.length > 1 || dragging ? null : { x: p.clientX, y: p.clientY, inP: P.full.contains(e.target), disc: P.disc.contains(e.target), top: P.full.scrollTop };
  if (b) urlFor(b.dataset.id); // Datei schon beim Berühren holen
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch || dragging) return;
  const p = e.changedTouches[0], dx = p.clientX - touch.x, dy = p.clientY - touch.y, h = Math.abs(dx) > Math.abs(dy) * 1.5;
  if (touch.inP) {
    if (touch.disc && h && Math.abs(dx) > 50) skip(dx < 0 ? 1 : -1);
    else if (!h && dy > 80 && touch.top <= 0) openPlayer(false);
  } else if (touch.x < 28 && h && dx > 60 && $('#sheet').hidden) { if (tab === 'web' && web.item) act.wback(); else if (sub) act.back(); }
  touch = null;
}, { passive: true });

/* ---------- Menüs ---------- */
let toastT;
function toast(m, stay) {
  const e = $('#toast');
  e.textContent = m; e.classList.add('on');
  clearTimeout(toastT);
  if (!stay) toastT = setTimeout(() => e.classList.remove('on'), 2600);
}
function sheet(html) { $('#sheet').innerHTML = html; $('#sheet').hidden = $('#shade').hidden = false; }
function closeSheet() { $('#sheet').hidden = $('#shade').hidden = true; }
const opt = (i, act, label, data = '', cls = '') => `<button class="opt ${cls}" data-act="${act}" ${data}>${icon(i)}${label}</button>`;
function form(title, fields, done, btn = 'Speichern') {
  sheet(`<h2>${title}</h2><form id="f">${fields.map(([k, n, v]) => `<label>${n}<input name="${k}" value="${esc(v)}" autocomplete="off"></label>`).join('')}<button class="pill">${btn}</button></form>`);
  $('#f').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); for (const k in d) d[k] = d[k].trim(); closeSheet(); await done(d); render(); };
  $('#f input').focus();
}
function menu(id) {
  const t = tracks.get(id), d = `data-id="${id}"`;
  const inList = sub?.kind === 'list' && sub.key !== 'fav' && !$('#player').classList.contains('open');
  sheet(`<h2>${esc(t.title)}</h2>${opt('next', 'queuenext', 'Als Nächstes spielen', d)}${opt('heart', 'fav', t.fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten', d)}${opt('list', 'tolist', 'Zu Playlist', d)}
    ${inList ? opt('up', 'moveup', 'In Playlist nach oben', d) + opt('down', 'movedown', 'In Playlist nach unten', d) + opt('bin', 'unlist', 'Aus Playlist entfernen', d) : ''}
    ${opt('edit', 'edit', 'Angaben bearbeiten', d)}${opt('bin', 'del', 'Vom iPhone löschen', d, 'bad')}`);
}
async function remove(id) {
  await tx(['tracks', 'files', 'lists'], 'readwrite', (x) => {
    x.objectStore('tracks').delete(id); x.objectStore('files').delete(id);
    for (const l of lists) if (l.ids.includes(id)) { l.ids = l.ids.filter((i) => i !== id); x.objectStore('lists').put(l); }
  });
  const ck = tracks.get(id).cover;
  tracks.delete(id);
  if (ck && ![...tracks.values()].some((t) => t.cover === ck)) { for (const k of [ck, THUMB + ck]) { if (covers.has(k)) URL.revokeObjectURL(covers.get(k)); covers.delete(k); } tx('covers', 'readwrite', (x) => { x.objectStore('covers').delete(ck); x.objectStore('covers').delete(THUMB + ck); }); }
  const was = queue[pos] === id, playing = !audio.paused;
  const before = queue.slice(0, pos).filter((i) => i === id).length;
  queue = queue.filter((i) => i !== id); order = order.filter((i) => i !== id); pos -= before;
  if (was) {
    halt(); spare.pause(); audio.removeAttribute('src');
    if (pos >= queue.length) pos = queue.length - 1;
    if (pos >= 0) load(pos, playing);
  }
  save();
}
function move(id, d) {
  const l = findList(sub.key), i = l.ids.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= l.ids.length) return;
  [l.ids[i], l.ids[j]] = [l.ids[j], l.ids[i]];
  return put('lists', l);
}

/* ---------- Internet Archive ---------- */
async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return r.json(); }
async function webDo(fn) {
  web.busy = true; web.err = ''; renderWeb(0);
  try { await fn(); } catch { web.err = navigator.onLine ? 'Das Archiv antwortet gerade nicht. Versuch es gleich noch einmal.' : 'Verbinde dich mit einem WLAN und such noch einmal.'; }
  web.busy = false; renderWeb(0);
}
function webSearch(term) {
  term = term.trim();
  if (!term) return;
  web.q = term; web.item = null;
  webDo(async () => {
    const p = new URLSearchParams({ q: `(${term.replace(/[^\p{L}\p{N}\s-]/gu, ' ')}) AND collection:netlabels AND mediatype:audio AND licenseurl:*creativecommons*`, rows: 50, output: 'json' });
    p.append('fl[]', 'identifier'); p.append('fl[]', 'title'); p.append('fl[]', 'creator'); p.append('sort[]', 'downloads desc');
    web.items = (await json('https://archive.org/advancedsearch.php?' + p)).response.docs;
  });
}
const webItem = (id) => webDo(async () => {
  const d = await json('https://archive.org/metadata/' + encodeURIComponent(id)), m = d.metadata;
  const seen = new Set();
  const files = (d.files || []).filter((f) => /\.mp3$/i.test(f.name)).sort((a, b) => /64kb/i.test(a.format) - /64kb/i.test(b.format))
    .filter((f) => { const k = f.name.replace(/(_vbr|_64kb)?\.mp3$/i, ''); return seen.has(k) ? false : seen.add(k); })
    .sort((a, b) => cmp(a.name, b.name))
    .map((f) => ({ name: f.name.split('/').pop(), title: f.title || f.name.split('/').pop().replace(/\.mp3$/i, ''), artist: f.creator || f.artist, mb: (f.size / 1e6).toFixed(1).replace('.', ','), url: `https://archive.org/download/${encodeURIComponent(id)}/${f.name.split('/').map(encodeURIComponent).join('/')}` }));
  web.item = { title: m.title, artist: [].concat(m.creator || 'Unbekannt').join(', '), license: /^https?:/.test(m.licenseurl) ? m.licenseurl : '', files };
});
async function grab(f, it) {
  if (web.done[f.url]) return;
  web.done[f.url] = 'lädt'; renderWeb();
  try {
    const r = await fetch(f.url);
    if (!r.ok) throw new Error(r.status);
    await importFile(new File([await r.blob()], f.name, { type: 'audio/mpeg' }), { title: f.title, artist: f.artist || it.artist, album: it.title });
    web.done[f.url] = 'ok'; pages.clear();
  } catch { delete web.done[f.url]; toast(`„${f.title}“ konnte nicht geladen werden`); }
  renderWeb();
}

/* ---------- Bedienung ---------- */
function openPlayer(o) { P.full.classList.toggle('open', o); P.full.inert = !o; if (o) { paintNext(); P.full.scrollTop = 0; } tick(); }
const act = {
  protocol: async () => {
    const text = `Funkloch ${VERSION}\n${events.join('\n')}`;
    try { await navigator.clipboard.writeText(text); toast('Protokoll kopiert'); } catch { sheet(`<h2>Fehlerprotokoll</h2><pre>${esc(text)}</pre>`); }
  },
  pick: () => $('#pick').click(),
  tab: (d) => { const same = tab === d.k && !sub; tab = d.k; sub = null; go(same ? 0 : undefined); },
  seg: (d) => { seg = d.k; store.set('seg', seg); go(); },
  open: (d) => { sub = { kind: d.kind, key: d.key }; go(0); },
  back: () => { sub = null; go(); },
  play: (d) => playFrom(page.plays, d.id),
  all: () => { shuffle = false; playFrom(page.plays); },
  mixall: () => { shuffle = true; playFrom(page.plays); },
  toggle, next: () => skip(1), prev: () => skip(-1),
  jump: (d) => load(+d.p),
  expand: () => openPlayer(true), collapse: () => openPlayer(false),
  shuffle: () => {
    shuffle = !shuffle; const id = queue[pos];
    queue = shuffle ? mix(queue, id) : [...order]; pos = queue.indexOf(id);
    save(); paint(); prime();
  },
  repeat: () => { repeat = { off: 'all', all: 'one', one: 'off' }[repeat]; save(); paint(); prime(); },
  menu: (d) => menu(d.id),
  fav: async (d) => { const t = tracks.get(d.id); t.fav = !t.fav; await put('tracks', t); closeSheet(); toast(t.fav ? 'Zu Favoriten hinzugefügt' : 'Aus Favoriten entfernt'); render(); },
  queuenext: (d) => {
    closeSheet();
    if (pos < 0) return playFrom([d.id]);
    if (queue[pos] === d.id) return toast('Läuft gerade');
    const id = queue[pos];
    for (const k of [queue, order]) { const i = k.indexOf(d.id); if (i >= 0) k.splice(i, 1); k.splice(k.indexOf(id) + 1, 0, d.id); }
    pos = queue.indexOf(id); toast('Kommt als Nächstes'); save(); paint(); prime();
  },
  tolist: (d) => sheet(`<h2>Zu Playlist</h2>${lists.map((l) => opt('list', 'addto', esc(l.name), `data-id="${d.id}" data-l="${l.id}"`)).join('')}${opt('add', 'newlist', 'Neue Playlist', `data-id="${d.id}"`)}`),
  addto: async (d) => { const l = findList(d.l); closeSheet(); if (l.ids.includes(d.id)) return toast('Ist schon in der Playlist'); l.ids.push(d.id); await put('lists', l); toast(`Zu „${l.name}“ hinzugefügt`); render(); },
  newlist: (d) => form('Neue Playlist', [['name', 'Name', '']], async ({ name }) => { const l = { id: uid(), name: name || 'Playlist', ids: d.id ? [d.id] : [] }; lists.push(l); await put('lists', l); toast('Playlist erstellt'); }, 'Erstellen'),
  listmenu: (d) => sheet(`<h2>${esc(findList(d.id).name)}</h2>${opt('edit', 'rename', 'Umbenennen', `data-id="${d.id}"`)}${opt('bin', 'dellist', 'Playlist löschen', `data-id="${d.id}"`, 'bad')}`),
  rename: (d) => { const l = findList(d.id); form('Umbenennen', [['name', 'Name', l.name]], ({ name }) => { if (name) { l.name = name; return put('lists', l); } }); },
  dellist: async (d) => { closeSheet(); if (!confirm('Playlist löschen? Die Titel bleiben erhalten.')) return; lists = lists.filter((l) => l.id !== d.id); await tx('lists', 'readwrite', (x) => { x.objectStore('lists').delete(d.id); }); sub = null; render(0); },
  unlist: async (d) => { const l = findList(sub.key); l.ids = l.ids.filter((i) => i !== d.id); await put('lists', l); closeSheet(); render(); },
  moveup: async (d) => { await move(d.id, -1); closeSheet(); render(); },
  movedown: async (d) => { await move(d.id, 1); closeSheet(); render(); },
  edit: (d) => {
    const t = tracks.get(d.id);
    form('Angaben bearbeiten', [['title', 'Titel', t.title], ['artist', 'Künstler', t.artist], ['album', 'Album', t.album]], async (n) => {
      if (n.artist !== t.artist && t.albumArtist === t.artist) t.albumArtist = n.artist;
      Object.assign(t, { title: n.title || t.title, artist: n.artist || 'Unbekannt', album: n.album });
      await put('tracks', t); if (cur()?.id === t.id) session();
    });
  },
  del: async (d) => { closeSheet(); if (!confirm(`„${tracks.get(d.id).title}“ löschen?`)) return; await remove(d.id); toast('Gelöscht'); render(); },
  genre: (d) => webSearch(d.g), witem: (d) => webItem(d.id),
  wback: () => { web.item = null; renderWeb(0); },
  get: (d) => grab(web.item.files[d.i], web.item),
  getall: async () => { const it = web.item; navigator.storage?.persist?.().catch(() => {}); for (const f of it.files) await grab(f, it); toast('Fertig'); },
};
document.addEventListener('click', (e) => {
  if (e.target.id === 'shade') return closeSheet();
  const b = e.target.closest('[data-act]');
  if (b) act[b.dataset.act](b.dataset);
});
let typing;
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    q = e.target.value;
    clearTimeout(typing);
    typing = setTimeout(() => {
      if (!$('#body')) return;
      for (const k of pages.keys()) if (k !== page.k) pages.delete(k);
      building = page; page.want = 0; page.rest = []; page.plays = [];
      $('#body').innerHTML = libBody();
    }, 120);
  }
});
document.addEventListener('submit', (e) => { if (e.target.id === 'wf') { e.preventDefault(); const v = $('#wq').value; $('#wq').blur(); webSearch(v); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#sheet').hidden) closeSheet(); else openPlayer(false); } });
$('#pick').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importMany(f); });
document.addEventListener('visibilitychange', () => { log(document.hidden ? 'gesperrt' : 'geöffnet'); store.set('log', events); if (document.hidden) save(); else paint(); });

/* ---------- Start ---------- */
(async () => {
  try {
    for (const t of await all('tracks')) tracks.set(t.id, t);
    lists = await all('lists');
    lists.sort((a, b) => cmp(a.name, b.name));
    await tx('covers', 'readonly', (x) => { x.objectStore('covers').openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { covers.set(c.key, URL.createObjectURL(c.value)); c.continue(); } }; });
  } catch { toast('Speicher nicht verfügbar. Ist der private Modus an?'); }
  const p = store.get('player', null);
  if (p) {
    ({ shuffle, repeat } = p);
    const id = p.queue[p.pos];
    queue = p.queue.filter((i) => tracks.has(i)); order = p.order.filter((i) => tracks.has(i)); pos = queue.indexOf(id);
    if (pos >= 0) { resumeAt = p.at; load(pos, false); }
  }
  render(0);
  if (store.get('v', 0) !== VERSION) { if (tracks.size) toast(`Funkloch ist aktualisiert (Version ${VERSION})`); store.set('v', VERSION); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setTimeout(async () => {
    for (const ck of [...covers.keys()]) if (!ck.startsWith(THUMB) && !covers.has(THUMB + ck)) {
      try { await addThumb(ck, await get('covers', ck)); } catch { break; }
      await new Promise((ok) => setTimeout(ok, 60));
    }
  }, 2500);
})();
