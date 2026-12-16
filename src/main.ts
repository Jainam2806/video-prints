import './style.css';
import QRCode from 'qrcode';
import { createEngine, createWorld, createTripView, esc, type View, type Engine } from './scenes';
import { listTrips, listMemories, getMemory, saveTrip, saveMemory, deleteMemory, uid, type Trip, type Memory, type Biome } from './store';
import { openPlayer } from './player';
import { startScanner } from './scanner';
import { photoFromBlob, loadDemo } from './demo';
import { BIOMES } from './terrain';
import { openLab } from './lab';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const stage = $('#stage'), hud = $('#hud'), toast = $('#toast'), tip = $('#tip');
const eng: Engine = createEngine(stage);
let view: View | null = null, currentTrip: Trip | null = null;

function say(msg: string, ms = 2600) { toast.textContent = msg; toast.classList.add('on'); setTimeout(() => toast.classList.remove('on'), ms); }
function modal(html: string) { const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="card">${html}</div>`; m.addEventListener('pointerdown', (e) => { if (e.target === m) m.remove(); }); document.body.appendChild(m); return m; }

async function showWorld() {
  const [trips, mems] = await Promise.all([listTrips(), listMemories()]);
  const counts = new Map<string, number>(); mems.forEach((m) => counts.set(m.tripId, (counts.get(m.tripId) ?? 0) + 1));
  view?.dispose(); currentTrip = null; location.hash = '';
  view = createWorld(eng, trips, counts, (t) => showTrip(t));
  hud.innerHTML = `<h1>video-prints <small>${trips.length} trips · ${mems.length} memories</small></h1>`;
  $('#empty').hidden = trips.length > 0; $('#back').hidden = true;
  setView();
}
async function showTrip(t: Trip) {
  const mems = (await listMemories()).filter((m) => m.tripId === t.id).sort((a, b) => a.createdAt - b.createdAt);
  view?.dispose(); currentTrip = t;
  view = createTripView(eng, t, mems, openMemory);
  hud.innerHTML = `<h1>${esc(t.name)} <small>${esc(t.date)} · ${mems.length} memories</small></h1>`;
  $('#empty').hidden = true; $('#back').hidden = false; setView();
}
function setView() { const v = view!; v.camera.aspect = stage.clientWidth / stage.clientHeight; v.camera.updateProjectionMatrix(); }
addEventListener('resize', () => view && setView());
$('#back').onclick = showWorld;

// pointer interaction (click vs drag)
let down = [0, 0];
eng.labels.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
eng.labels.domElement.addEventListener('pointerup', (e) => { if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) view?.click(e); });
eng.labels.domElement.addEventListener('pointermove', (e) => { const n = view?.hover(e); eng.labels.domElement.style.cursor = n ? 'pointer' : 'grab'; tip.textContent = n ?? ''; tip.style.opacity = n ? '1' : '0'; tip.style.transform = `translate(${e.clientX + 14}px,${e.clientY + 14}px)`; });

eng.renderer.setAnimationLoop(() => {
  if (!view) return; const dt = Math.min(eng.clock.getDelta(), 0.1), t = eng.clock.elapsedTime;
  view.update(dt, t); eng.renderer.render(view.scene, view.camera); eng.labels.render(view.scene, view.camera);
});

// ---------- memory detail (view, print QR, delete)
async function openMemory(m: Memory) {
  const url = URL.createObjectURL(m.thumb), link = `${location.origin}${location.pathname}#/m/${m.id}`;
  const qr = await QRCode.toDataURL(link, { margin: 1, width: 240, errorCorrectionLevel: 'M' });
  const has = !!(m.videoUrl || m.videoBlob);
  const md = modal(`<img class="big" src="${url}"><h2>${esc(m.title)}</h2>
    <div class="row"><button id="play" ${has ? '' : 'disabled'}>▶ Play video</button><a class="btn" href="${qr}" download="${esc(m.title)}-qr.png">⬇ Print QR</a><button id="del" class="ghost">Delete</button></div>
    <p class="muted">${has ? 'Scanning the printed photo (or its QR) plays this video.' : 'No video linked yet.'}</p>`);
  md.querySelector('#play')!.addEventListener('click', () => openPlayer(m));
  md.querySelector('#del')!.addEventListener('click', async () => { if (confirm('Delete this memory?')) { await deleteMemory(m.id); md.remove(); currentTrip ? showTrip(currentTrip) : showWorld(); } });
}
addEventListener('hashchange', async () => { const id = location.hash.match(/^#\/m\/([\w-]+)/)?.[1]; if (id) { const m = await getMemory(id); if (m) openPlayer(m); } });

// ---------- new trip
async function geocode(q: string) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`); const j = await r.json();
  return j[0] ? { lat: +j[0].lat, lon: +j[0].lon } : null;
}
$('#new-trip').onclick = () => {
  const md = modal(`<h2>New trip</h2><label>Name<input id="n" placeholder="Maldives 2026"></label><label>Month<input id="d" type="month"></label>
    <label>Place (puts the island on the map)<input id="p" placeholder="Malé, Maldives"></label>
    <label>Landscape<select id="b">${Object.keys(BIOMES).map((b) => `<option>${b}</option>`).join('')}</select></label><div class="row"><button id="ok">Create island</button></div>`);
  md.querySelector('#ok')!.addEventListener('click', async () => {
    const v = (id: string) => (md.querySelector('#' + id) as HTMLInputElement).value.trim(); if (!v('n')) return;
    const t: Trip = { id: uid(), name: v('n'), date: v('d') || new Date().toISOString().slice(0, 7), biome: v('b') as Biome, place: v('p') };
    if (t.place) { try { Object.assign(t, await geocode(t.place)); } catch { /* offline: spiral placement */ } }
    await saveTrip(t); md.remove(); showTrip(t);
  });
};

// ---------- add memories: photo(s) + optional video
$('#add').onclick = async () => {
  const trips = await listTrips(); if (!trips.length) return say('Create a trip first');
  const md = modal(`<h2>Add memory</h2><label>Trip<select id="t">${trips.map((t) => `<option value="${t.id}" ${currentTrip?.id === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    <label>Photo(s) — pick many to import in bulk<input id="ph" type="file" accept="image/*" multiple></label>
    <label>Video — paste a link (YouTube unlisted / Drive / .mp4)<input id="vu" placeholder="https://youtu.be/…"></label>
    <label>…or pick a video file (stays on this device)<input id="vf" type="file" accept="video/*"></label>
    <label>Title<input id="ti" placeholder="Sunset at the pier"></label><div class="row"><button id="ok">Save</button></div>`);
  md.querySelector('#ok')!.addEventListener('click', async () => {
    const q = <T extends HTMLElement>(s: string) => md.querySelector(s) as T, files = [...(q<HTMLInputElement>('#ph').files ?? [])]; if (!files.length) return say('Pick a photo');
    const vf = q<HTMLInputElement>('#vf').files?.[0], vu = q<HTMLInputElement>('#vu').value.trim(), multi = files.length > 1;
    say(`Importing ${files.length}…`, 60000);
    for (const [i, f] of files.entries()) { const { thumb, fp } = await photoFromBlob(f);
      await saveMemory({ id: uid(), tripId: q<HTMLSelectElement>('#t').value, title: (!multi && q<HTMLInputElement>('#ti').value) || f.name.replace(/\.\w+$/, ''), createdAt: Date.now() + i, thumb, fp, videoUrl: multi ? undefined : vu || undefined, videoBlob: multi ? undefined : vf }); }
    md.remove(); say('Saved ✔'); const t = trips.find((x) => x.id === q<HTMLSelectElement>('#t').value)!; showTrip(t);
  });
};

// ---------- scan
$('#scan').onclick = async () => {
  const lib = (await listMemories()).filter((m) => m.videoUrl || m.videoBlob).map((m) => ({ id: m.id, fp: m.fp }));
  const md = modal(`<h2>Scan a print</h2><div class="cam"><div class="frame"></div></div><p id="st" class="muted">Starting camera…</p>`); md.classList.add('scan');
  const cam = md.querySelector('.cam') as HTMLElement; let stop: (() => void) | undefined;
  try {
    stop = await startScanner(cam, { library: () => lib, onStatus: (s) => (md.querySelector('#st')!.textContent = s), onMatch: async (id) => { stop?.(); md.remove(); const m = await getMemory(id); m ? openPlayer(m) : say('Not found on this device'); } });
  } catch (e) { md.querySelector('#st')!.textContent = 'Camera unavailable: ' + (e as Error).message + ' (needs HTTPS and permission)'; }
  new MutationObserver(() => { if (!md.isConnected) stop?.(); }).observe(document.body, { childList: true });
};

$('#lab').onclick = () => openLab(modal);
$('#demo').onclick = async () => { say('Building demo islands…', 8000); await loadDemo(); say('Demo ready'); showWorld(); };
showWorld().then(() => dispatchEvent(new HashChangeEvent('hashchange')));
