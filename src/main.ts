import './style.css';
import QRCode from 'qrcode';
import { createEngine, type View, type Engine } from './engine';
import { createWorld } from './world3d';
import { createTripView } from './trip3d';
import { esc } from './util';
import { listTrips, listMemories, getMemory, saveTrip, saveMemory, deleteMemory, deleteTrip, uid, type Trip, type Memory, type Biome } from './store';
import { openPlayer, cleanUrl, youtubeId } from './player';
import { startScanner } from './scanner';
import { prepareLibrary } from './library';
import { photoFromBlob, loadDemo } from './demo';
import { openLab } from './lab';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const loading = $('#loading'), stage = $('#stage'), title = $('#title'), toast = $('#toast'), grid = $('#grid'), empty = $('#empty'), back = $('#back'), modeBtn = $('#mode');
const eng: Engine = createEngine(stage);
let view: View | null = null, currentTrip: Trip | null = null, tripMode: '3d' | 'grid' = (localStorage.getItem('vp.mode') as '3d' | 'grid') || '3d';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
let navToken = 0; let selecting = false; const selected = new Set<string>();
const hasVideo = (m: Memory) => !!(m.videoUrl || m.videoBlob);

function say(msg: string, ms = 2600) { toast.textContent = msg; toast.classList.add('on'); setTimeout(() => toast.classList.remove('on'), ms); }
function sheet(html: string, cls = '') { const m = document.createElement('div'); m.className = 'modal ' + cls; m.innerHTML = `<div class="card">${html}</div>`; m.addEventListener('pointerdown', (e) => { if (e.target === m) m.remove(); }); document.body.appendChild(m); return m; }
const q = <T extends HTMLElement>(root: ParentNode, s: string) => root.querySelector(s) as T;

function confirmSheet(title: string, body: string, action = 'Delete'): Promise<boolean> {
  return new Promise((res) => {
    const md = sheet(`<h2>${esc(title)}</h2><p class="sub" style="margin:0">${esc(body)}</p><button class="danger-btn" id="yes">${esc(action)}</button><button class="ghost-btn" id="no">Cancel</button>`);
    q(md, '#yes').onclick = () => { md.remove(); res(true); }; q(md, '#no').onclick = () => { md.remove(); res(false); };
    new MutationObserver(() => { if (!md.isConnected) res(false); }).observe(document.body, { childList: true });
  });
}
async function renameTrip(t: Trip) {
  const md = sheet(`<h2>Rename trip</h2><input id="nm" value="${esc(t.name)}" autocomplete="off"><button class="big-btn" id="ok">Save</button>`);
  q(md, '#ok').onclick = async () => { const name = q<HTMLInputElement>(md, '#nm').value.trim(); if (!name) return; await saveTrip({ ...t, name }); md.remove(); const nt = { ...t, name }; currentTrip ? showTrip(nt) : showWorld(); };
}
async function removeTrip(t: Trip) {
  const n = (await listMemories()).filter((m) => m.tripId === t.id).length;
  if (!(await confirmSheet(`Delete “${t.name}”?`, `This removes the trip${n ? ` and its ${n} photo${n === 1 ? '' : 's'}` : ''} from this phone. Your videos (e.g. on YouTube) are not touched. This can't be undone.`, 'Delete trip'))) return;
  await deleteTrip(t.id); say('Trip deleted'); showWorld();
}
function tripMenu(t: Trip) {
  const md = sheet(`<h2>${esc(t.name)}</h2><div class="menu-list"><button class="menu-item" id="m-sel">☑️ Select photos to delete</button><button class="menu-item" id="m-pl">📍 Set place on the map</button><button class="menu-item" id="m-ren">✏️ Rename trip</button><button class="menu-item red" id="m-del">🗑 Delete this trip</button></div>`);
  q(md, '#m-sel').onclick = () => { md.remove(); startSelect(); }; q(md, '#m-pl').onclick = () => { md.remove(); setPlace(t); }; q(md, '#m-ren').onclick = () => { md.remove(); renameTrip(t); }; q(md, '#m-del').onclick = () => { md.remove(); removeTrip(t); };
}
async function worldMenu() {
  const [trips, mems] = await Promise.all([listTrips(), listMemories()]);
  if (!trips.length) return say('No trips yet');
  const md = sheet(`<h2>Your trips</h2><div class="menu-list">${trips.map((t) => `<div class="trow" data-id="${t.id}"><b>${esc(t.name)} <small>${mems.filter((m) => m.tripId === t.id).length} photos</small></b><button class="pl">📍</button><button class="ren">Rename</button><button class="del">Delete</button></div>`).join('')}</div>`);
  md.querySelectorAll<HTMLElement>('.trow').forEach((row) => { const t = trips.find((x) => x.id === row.dataset.id)!; q(row, '.pl').onclick = () => { md.remove(); setPlace(t); }; q(row, '.ren').onclick = () => { md.remove(); renameTrip(t); }; q(row, '.del').onclick = () => { md.remove(); removeTrip(t); }; });
}
$('#menu').onclick = () => (currentTrip ? tripMenu(currentTrip) : worldMenu());

// ---------------------------------------------------------------- albums (trips) — created from just a name
const BIOME_HINTS: [RegExp, Biome][] = [[/maldiv|goa|beach|bali|phuket|island|andaman|kerala|hawaii|cruise|coast|sea/i, 'tropical'], [/alps|swiss|manali|himal|shimla|mountain|ladakh|nepal|trek|hill/i, 'alpine'], [/desert|rajasthan|dubai|jaisalmer|sahara|egypt|safari|oman/i, 'desert'], [/snow|lapland|ice|arctic|kashmir|norway|iceland|ski/i, 'arctic']];
const guessBiome = (name: string): Biome => BIOME_HINTS.find(([r]) => r.test(name))?.[1] ?? (['forest', 'tropical', 'alpine'] as Biome[])[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 3];
async function geocode(q: string): Promise<{ lat: number; lon: number } | null> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q.replace(/\b(19|20)\d\d\b/g, '').trim())}`, { signal: AbortSignal.timeout(6000) }), j = await r.json();
  return j[0] ? { lat: +j[0].lat, lon: +j[0].lon } : null;
}
function setPlace(t: Trip) {
  const md = sheet(`<h2>Where was “${esc(t.name)}”?</h2><p class="sub">Type a place — the trip appears there on the globe, with that place's real terrain.</p><input id="pl" placeholder="e.g. Zermatt, Switzerland" value="${esc(t.place ?? '')}" autocomplete="off"><button class="big-btn" id="ok">Find on the map</button>`);
  q(md, '#ok').onclick = async () => {
    const place = q<HTMLInputElement>(md, '#pl').value.trim(); if (!place) return; const b = q<HTMLButtonElement>(md, '#ok'); b.disabled = true; b.textContent = 'Searching…';
    try { const g = await geocode(place); if (!g) { b.disabled = false; b.textContent = 'Find on the map'; return say("Couldn't find that place — try adding the country"); }
      await saveTrip({ ...t, ...g, place }); md.remove(); say('Placed on the map ✔'); const nt = { ...t, ...g, place }; currentTrip ? showTrip(nt) : showWorld(); }
    catch { b.disabled = false; b.textContent = 'Find on the map'; say("Can't reach the map service — check your connection"); }
  };
}
async function ensureTrip(name: string): Promise<Trip> {
  name = name.trim() || `Trip ${new Date().toISOString().slice(0, 7)}`;
  const found = (await listTrips()).find((t) => t.name.toLowerCase() === name.toLowerCase()); if (found) return found;
  const t: Trip = { id: uid(), name, biome: guessBiome(name), date: new Date().toISOString().slice(0, 7) }; await saveTrip(t);
  // silently find the real place on Earth (best effort, never blocks); the pin + terrain use it
  geocode(name).then((g) => g && saveTrip({ ...t, ...g })).catch(() => {});
  return t;
}

// ---------------------------------------------------------------- screens
async function showWorld() {
  navToken++; loading.hidden = true;
  if (selecting) { selecting = false; selected.clear(); $('#selbar').hidden = true; $('#dock').hidden = false; }
  const [trips, mems] = await Promise.all([listTrips(), listMemories()]);
  const counts = new Map<string, number>(); mems.forEach((m) => counts.set(m.tripId, (counts.get(m.tripId) ?? 0) + 1));
  view?.dispose(); currentTrip = null; grid.hidden = true; document.body.classList.remove('grid'); location.hash = '';
  view = createWorld(eng, trips, counts, (t) => showTrip(t));
  const paired = mems.filter(hasVideo).length;
  title.innerHTML = `My trips${mems.length ? `<small>${paired} of ${plural(mems.length, 'photo')} ${paired === 1 && mems.length === 1 ? 'has' : 'have'} a video</small>` : ''}`;
  back.hidden = modeBtn.hidden = true; renderEmpty(!trips.length); setView();
}
async function showTrip(t: Trip) {
  const mems = (await listMemories()).filter((m) => m.tripId === t.id).sort((a, b) => a.createdAt - b.createdAt);
  view?.dispose(); view = null; currentTrip = t; location.hash = ''; renderEmpty(false);
  const paired = mems.filter(hasVideo).length;
  title.innerHTML = `${esc(t.name)}<small>${plural(mems.length, 'photo')} · ${paired} with video${paired < mems.length ? ` · <u id="fix">${mems.length - paired} need a video</u>` : ''}</small>`;
  back.hidden = false; modeBtn.hidden = false;
  document.body.classList.toggle('grid', tripMode === 'grid');
  if (tripMode === 'grid') { modeBtn.textContent = '🏝 3D'; renderGrid(mems); }
  else {
    modeBtn.textContent = '▦ Grid'; grid.hidden = true; const my = ++navToken; loading.hidden = false;
    try { const v = await createTripView(eng, t, mems, openMemory); if (my !== navToken) { v.dispose(); return; } view = v; setView(); } catch (e) { console.error(e); say('Could not draw this trip in 3D — showing the grid'); tripMode = 'grid'; renderGrid(mems); } finally { if (my === navToken) loading.hidden = true; }
  }
  const fix = document.getElementById('fix'); if (fix) fix.onclick = () => { const first = mems.find((m) => !hasVideo(m)); if (first) openVideoEdit(first); };
}
function renderGrid(mems: Memory[]) {
  grid.hidden = false;
  grid.innerHTML = mems.length ? '' : '<p style="grid-column:1/-1;text-align:center;color:#6b7c88;margin-top:30vh">Nothing here yet — tap “Add pair”.</p>';
  mems.forEach((m) => {
    const b = document.createElement('button'), u = URL.createObjectURL(m.thumb); b.className = 'cell' + (hasVideo(m) ? '' : ' no') + (selected.has(m.id) ? ' sel' : '');
    b.innerHTML = `<img src="${u}" alt="">${selecting ? `<span class="tick">${selected.has(m.id) ? '✓' : ''}</span>` : `<b>${hasVideo(m) ? '▶' : '＋'}</b>`}`;
    b.onclick = () => { if (!selecting) return openMemory(m); selected.has(m.id) ? selected.delete(m.id) : selected.add(m.id); renderGrid(mems); syncSelBar(mems); };
    grid.appendChild(b);
  });
}
function syncSelBar(mems: Memory[]) {
  const del = $<HTMLButtonElement>('#selDelete'); del.disabled = !selected.size; del.textContent = selected.size ? `Delete ${selected.size} photo${selected.size === 1 ? '' : 's'}` : 'Select photos';
  $('#selAll').textContent = selected.size === mems.length ? 'None' : 'All';
  $('#selAll').onclick = () => { selected.size === mems.length ? selected.clear() : mems.forEach((m) => selected.add(m.id)); renderGrid(mems); syncSelBar(mems); };
}
async function startSelect() {
  if (!currentTrip) return; tripMode = 'grid'; selecting = true; selected.clear(); await showTrip(currentTrip);
  const mems = (await listMemories()).filter((m) => m.tripId === currentTrip!.id).sort((a, b) => a.createdAt - b.createdAt); syncSelBar(mems);
  $('#selbar').hidden = false; $('#dock').hidden = true;
  $('#selCancel').onclick = stopSelect;
  $('#selDelete').onclick = async () => {
    const n = selected.size; if (!n || !(await confirmSheet(`Delete ${n} photo${n === 1 ? '' : 's'}?`, 'They are removed from this phone. Your videos (e.g. on YouTube) are not touched.', `Delete ${n}`))) return;
    for (const id of selected) await deleteMemory(id); say(`${n} deleted`); stopSelect();
  };
}
function stopSelect() { selecting = false; selected.clear(); $('#selbar').hidden = true; $('#dock').hidden = false; refreshCurrent(); }

function renderEmpty(on: boolean) {
  empty.hidden = !on; if (!on) return;
  empty.innerHTML = `<h2>Make a photo play its video</h2><ol><li><i>＋</i>Add a photo and its video</li><li><i>🖨</i>Print the photo</li><li><i>📷</i>Scan the print — the video plays</li></ol><button class="big-btn" id="e-add">Add your first photo + video</button><button class="link" id="e-demo">or look around with sample trips</button>`;
  $('#e-add').onclick = () => openPair(); $('#e-demo').onclick = async () => { say('Building sample trips…', 9000); await loadDemo(); say('Done'); showWorld(); };
}
const setView = () => { if (view) { view.camera.aspect = stage.clientWidth / stage.clientHeight; view.camera.updateProjectionMatrix(); } };
addEventListener('resize', setView);
back.onclick = showWorld;
modeBtn.onclick = () => { tripMode = tripMode === '3d' ? 'grid' : '3d'; localStorage.setItem('vp.mode', tripMode); if (currentTrip) showTrip(currentTrip); };

// 3D interaction (tap vs drag)
let down = [0, 0]; const dom = eng.labels.domElement;
dom.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
dom.addEventListener('pointerup', (e) => { if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) view?.click(e); });
dom.addEventListener('pointermove', (e) => { dom.style.cursor = view?.hover(e) ? 'pointer' : 'grab'; });
eng.renderer.setAnimationLoop(() => { if (!view) return; const dt = Math.min(eng.clock.getDelta(), 0.1); view.update(dt, eng.clock.elapsedTime); eng.renderer.render(view.scene, view.camera); eng.labels.render(view.scene, view.camera); });

// ---------------------------------------------------------------- the video slot (shared by "add" and "change video")
interface Vid { url?: string; file?: File }
function videoSlot(host: HTMLElement, initial: Vid | null, onChange: () => void) {
  let v: Vid | null = initial;
  const draw = () => {
    const label = v?.file ? v.file.name : v?.url ? (youtubeId(v.url) ? 'YouTube video' : v.url.replace(/^https?:\/\//, '')) : '';
    host.innerHTML = `<button class="tile vid ${v ? 'filled' : ''}" id="vt">${v ? `<span><span class="big">▶</span>${esc(label)}</span><span class="x" id="vx">✕</span>` : '<span><span class="big">🎬</span>Video</span>'}</button>
      <div class="vtools"><input id="vi" inputmode="url" autocapitalize="off" placeholder="Paste video link"><button id="vp" aria-label="Paste copied link">📋 Paste</button><button id="vf" aria-label="Choose a video from this phone">📁 File</button></div>
      <input id="vfile" type="file" accept="video/*" hidden>`;
    const set = (x: Vid | null) => { v = x; draw(); onChange(); };
    const tryUrl = (raw: string) => { const u = cleanUrl(raw); if (u) set({ url: u }); else if (raw.trim()) say("That doesn't look like a link"); };
    q(host, '#vi').addEventListener('input', (e) => { const val = (e.target as HTMLInputElement).value; if (/^(https?:\/\/|youtu|www\.)\S+$/i.test(val.trim())) tryUrl(val); });
    q(host, '#vi').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') tryUrl((e.target as HTMLInputElement).value); });
    q(host, '#vp').onclick = async () => { try { const txt = await navigator.clipboard.readText(); cleanUrl(txt) ? tryUrl(txt) : say('Copy the video link first, then tap 📋'); } catch { say('Long-press the box and choose Paste'); } };
    q(host, '#vf').onclick = () => q<HTMLInputElement>(host, '#vfile').click(); q(host, '#vt').onclick = (e) => { if (!(e.target as HTMLElement).closest('#vx') && !v) q<HTMLInputElement>(host, '#vfile').click(); };
    q<HTMLInputElement>(host, '#vfile').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) set({ file: f }); };
    q(host, '#vx')?.addEventListener('click', (e) => { e.stopPropagation(); set(null); });
  };
  draw(); return { get: () => v };
}

// ---------------------------------------------------------------- ADD: one photo  →  one video
function openPair(opts: { files?: File[]; album?: string } = {}) {
  let queue: File[] = opts.files ?? [], i = 0, saved = 0, album = opts.album ?? currentTrip?.name ?? localStorage.getItem('vp.album') ?? '', slot: ReturnType<typeof videoSlot> | null = null, lastTrip: Trip | null = null;
  getTripsDatalist();
  const md = sheet('');
  const card = q(md, '.card');
  const finish = () => { md.remove(); if (saved) { say(saved === 1 ? 'Saved ✔  Now print it and scan it' : `${saved} photos saved ✔`); if (lastTrip) showTrip(lastTrip); } };
  const draw = () => {
    const f = queue[i], url = f ? URL.createObjectURL(f) : '';
    card.innerHTML = `<h2>${queue.length > 1 ? `Photo ${i + 1} of ${queue.length}` : 'Link a video to a photo'}</h2>
      ${queue.length > 1 ? `<div class="prog"><div style="width:${(i / queue.length) * 100}%"></div></div>` : '<p class="sub">Pick the photo you will print, and the video that goes with it.</p>'}
      <div class="pair"><div class="slot"><button class="tile ${f ? 'filled' : ''}" id="pt">${f ? `<img src="${url}" alt="">` : '<span><span class="big">📷</span>Photo</span>'}</button><button class="ghost-btn" id="pc">${f ? 'Change photo' : 'Choose photo(s)'}</button></div>
      <div class="arrow">→</div><div class="slot" id="vs"></div></div>
      <input id="pf" type="file" accept="image/*" multiple hidden>
      <label>Album<input id="al" list="albums" placeholder="e.g. Goa 2026" value="${esc(album)}" autocomplete="off"></label><datalist id="albums"></datalist>
      <button class="big-btn" id="save" disabled></button>${queue.length > 1 ? '<button class="link-btn" id="skip">Skip this photo</button>' : ''}`;
    listTrips().then((ts) => (q(card, '#albums').innerHTML = ts.map((t) => `<option value="${esc(t.name)}">`).join('')));
    const refresh = () => { const b = q<HTMLButtonElement>(card, '#save'), vid = slot?.get(); b.disabled = !f; b.textContent = !f ? 'Choose a photo first' : vid ? (i < queue.length - 1 ? 'Save pair & next' : 'Save pair') : 'Save photo (add video later)'; };
    slot = videoSlot(q(card, '#vs'), null, refresh); refresh();
    const pick = () => q<HTMLInputElement>(card, '#pf').click(); q(card, '#pt').onclick = pick; q(card, '#pc').onclick = pick;
    q<HTMLInputElement>(card, '#pf').onchange = (e) => { const fs = [...((e.target as HTMLInputElement).files ?? [])]; if (fs.length) { queue = fs; i = 0; draw(); } };
    q<HTMLInputElement>(card, '#al').oninput = (e) => (album = (e.target as HTMLInputElement).value);
    q(card, '#skip')?.addEventListener('click', () => next());
    q(card, '#save').onclick = async () => {
      const b = q<HTMLButtonElement>(card, '#save'); b.disabled = true; b.textContent = 'Saving…';
      const vid = slot!.get(), trip = await ensureTrip(album), { thumb } = await photoFromBlob(f);
      localStorage.setItem('vp.album', trip.name); lastTrip = trip;
      await saveMemory({ id: uid(), tripId: trip.id, title: f.name.replace(/\.\w+$/, ''), createdAt: Date.now() + i, thumb, videoUrl: vid?.url, videoBlob: vid?.file });
      saved++; next();
    };
  };
  const next = () => { i++; if (i < queue.length) draw(); else finish(); };
  draw();
}
function getTripsDatalist() { /* datalist is filled per draw */ }
$('#addBtn').onclick = () => openPair();

// ---------------------------------------------------------------- VIEW a pair: tap → play; if no video, go straight to adding one
function openMemory(m: Memory) { hasVideo(m) ? openPlayerWithMenu(m) : openVideoEdit(m); }
function openPlayerWithMenu(m: Memory) { const close = openPlayer(m); const more = document.createElement('button'); more.className = 'btn'; more.textContent = '⋯ Options'; more.style.cssText = 'background:#ffffff26;border-radius:12px;padding:8px 12px;color:#fff;font-size:14px'; more.onclick = () => { close(); openDetail(m); }; document.querySelector('.player .cap')?.appendChild(more); }
async function openDetail(m: Memory) {
  const url = URL.createObjectURL(m.thumb), link = `${location.origin}${location.pathname}#/m/${m.id}`, qr = await QRCode.toDataURL(link, { margin: 1, width: 400, errorCorrectionLevel: 'M' });
  const md = sheet(`<img class="photo" src="${url}" alt=""><h2>${esc(m.title)}</h2>
    <button class="big-btn" id="play">${hasVideo(m) ? '▶ Play video' : '＋ Add its video'}</button>
    <div class="row"><button class="ghost-btn" id="chg">Change video</button><a class="ghost-btn" style="display:grid;place-items:center;text-decoration:none;color:inherit" href="${qr}" download="${esc(m.title)}-qr.png">Save QR</a></div><button class="danger-txt" id="del">🗑 Delete this photo</button>`);
  q(md, '#play').onclick = () => { md.remove(); hasVideo(m) ? openPlayerWithMenu(m) : openVideoEdit(m); };
  q(md, '#chg').onclick = () => { md.remove(); openVideoEdit(m); };
  q(md, '#del').onclick = async () => { md.remove(); if (await confirmSheet('Delete this photo?', 'It is removed from this phone. Its video (e.g. on YouTube) is not touched.', 'Delete photo')) { await deleteMemory(m.id); say('Photo deleted'); refreshCurrent(); } };
}
function openVideoEdit(m: Memory) {
  const url = URL.createObjectURL(m.thumb); let slot: ReturnType<typeof videoSlot>;
  const md = sheet(`<h2>${hasVideo(m) ? 'Change video' : 'Add the video for this photo'}</h2><div class="pair"><div class="slot"><div class="tile filled"><img src="${url}" alt=""></div></div><div class="arrow">→</div><div class="slot" id="vs"></div></div><button class="big-btn" id="save" disabled>Save</button>`);
  const refresh = () => (q<HTMLButtonElement>(md, '#save').disabled = !slot?.get());
  slot = videoSlot(q(md, '#vs'), m.videoUrl ? { url: m.videoUrl } : null, refresh); refresh();
  q(md, '#save').onclick = async () => { const v = slot.get()!; await saveMemory({ ...m, videoUrl: v.url, videoBlob: v.file }); md.remove(); say('Linked ✔'); refreshCurrent(); };
}
const refreshCurrent = () => (currentTrip ? showTrip(currentTrip) : showWorld());
addEventListener('hashchange', async () => { const id = location.hash.match(/^#\/m\/([\w-]+)/)?.[1]; if (id) { const m = await getMemory(id); if (m) openMemory(m); } });

// ---------------------------------------------------------------- SCAN
$('#scanBtn').onclick = async () => {
  if (!(await listMemories()).length) return say('Add a photo and its video first');
  const ov = document.createElement('div'); ov.className = 'scanner'; ov.innerHTML = `<div class="cam"><div class="frame"></div><button class="icon x" aria-label="Close">✕</button><div class="msg">Starting camera…</div><div class="dbg"></div></div>`; document.body.appendChild(ov);
  let stop: (() => void) | undefined; const close = () => { stop?.(); ov.remove(); }; q(ov, '.x').onclick = close;
  try {
    stop = await startScanner(q(ov, '.cam'), { prepare: (p) => prepareLibrary(p, (n) => say(`${n} photo(s) are too plain to recognise — use their QR code instead`, 5000)), onStatus: (s) => (q(ov, '.msg').textContent = s), onDebug: (s) => (q(ov, '.dbg').textContent = s),
      onMatch: async (id) => { close(); const m = await getMemory(id); if (!m) return say('This print is not on this phone'); if (hasVideo(m)) openPlayerWithMenu(m); else { say('Found the photo — it has no video yet'); openVideoEdit(m); } } });
  } catch (e) { q(ov, '.msg').textContent = 'Camera is blocked. Allow camera for this site and try again.'; }
};

// hidden developer tools: add ?lab to the address
if (new URLSearchParams(location.search).has('lab')) { const b = document.createElement('button'); b.className = 'pill'; b.textContent = '🧪 Lab'; b.style.cssText = 'position:fixed;top:70px;right:14px;z-index:6'; b.onclick = () => { const m = openLab((h) => sheet(h)); m.classList.add('lab'); }; document.body.appendChild(b); }

if (location.search.includes('debug')) (window as any).__vp = { showTrip, showWorld, trips: listTrips, get view() { return view; } };
showWorld().then(() => dispatchEvent(new HashChangeEvent('hashchange')));
