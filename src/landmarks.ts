/**
 * Famous places that appear on a trip's real terrain.
 *  - Buildings & monuments: real, geo-located CC0 3D models from the OpenStreetMap 3D Model Repository (https://3dmr.eu),
 *    fetched on demand and cached on the phone.
 *  - A few icons that aren't in that repository are built here: Chenab Bridge (steel arch), waterfalls, famous summits.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import CATALOG from './landmarks-3dmr.json';
import { project } from './geo';
import { esc } from './util';
import { BUILDERS, compact, type BuilderKey } from './india';

export type Kind = 'model' | 'built' | 'arch-bridge' | 'waterfall' | 'peak';
export interface Landmark { name: string; lat: number; lon: number; kind: Kind; id?: number; realH?: number; elev?: number; build?: BuilderKey; size?: number; icon?: string; orient?: 'river' }

/** India: built in code from real proportions (see india.ts). `size` = how big it reads on the map. */
const INDIA: Landmark[] = ([
  ['India Gate', 28.6129, 77.2295, 'indiaGate', 7.5, '🏛'], ['Golden Temple (Harmandir Sahib)', 31.62, 74.8765, 'goldenTemple', 10, '🛕'], ['Gateway of India', 18.922, 72.8347, 'gatewayOfIndia', 7.5, '🏛'],
  ['Qutub Minar', 28.5245, 77.1855, 'qutubMinar', 8.5, '🏛'], ['Charminar', 17.3616, 78.4747, 'charminar', 7.5, '🕌'], ['Lotus Temple', 28.5535, 77.2588, 'lotusTemple', 8, '🪷'],
  ['Hawa Mahal', 26.9239, 75.8267, 'hawaMahal', 7.5, '🏛'], ['Victoria Memorial', 22.5448, 88.3426, 'victoriaMemorial', 8.5, '🏛'], ['Howrah Bridge', 22.5851, 88.3468, 'howrahBridge', 10, '🌉'],
  ['Meenakshi Amman Temple', 9.9195, 78.1193, 'meenakshiTemple', 10, '🛕'],
] as const).map(([name, lat, lon, build, size, icon]) => ({ name, lat, lon, build, size, icon, kind: 'built' as const, orient: build === 'howrahBridge' ? ('river' as const) : undefined }));

const EXTRA: Landmark[] = [
  ...INDIA,
  { name: 'Chenab Bridge', lat: 33.1513, lon: 74.8833, kind: 'arch-bridge' },
  { name: 'Niagara Falls', lat: 43.0773, lon: -79.0757, kind: 'waterfall' },
  { name: 'Victoria Falls', lat: -17.9244, lon: 25.8567, kind: 'waterfall' },
  { name: 'Iguazu Falls', lat: -25.6953, lon: -54.4367, kind: 'waterfall' },
  ...([['Mount Everest', 27.9881, 86.925, 8849], ['K2', 35.8808, 76.5155, 8611], ['Kangchenjunga', 27.7025, 88.1475, 8586], ['Nanda Devi', 30.3755, 79.9706, 7816], ['Aconcagua', -32.6532, -70.0109, 6961],
    ['Denali', 63.0692, -151.007, 6190], ['Kilimanjaro', -3.0674, 37.3556, 5895], ['Mont Blanc', 45.8326, 6.8652, 4806], ['Matterhorn', 45.9763, 7.6586, 4478], ['Mount Fuji', 35.3606, 138.7274, 3776]] as const)
    .map(([name, lat, lon, elev]) => ({ name, lat, lon, elev, kind: 'peak' as const })),
];
export const ALL: Landmark[] = [...(CATALOG as { id: number; name: string; lat: number; lon: number }[]).map((c) => ({ ...c, kind: 'model' as const, realH: c.id === 74 ? 93 : undefined })), ...EXTRA];

/** Landmarks inside the trip's terrain tile (same projection as the elevation window: 512 px at zoom 10 = SIZE units). */
export function inWindow(lat: number, lon: number, size: number) {
  const c = project(lat, lon, 10), out: { lm: Landmark; x: number; z: number }[] = [];
  for (const lm of ALL) { const p = project(lm.lat, lm.lon, 10), x = ((p.x - c.x) * 256 / 512) * size, z = ((p.y - c.y) * 256 / 512) * size; if (Math.abs(x) < size * 0.4 && Math.abs(z) < size * 0.4) out.push({ lm, x, z }); }
  for (const a of out) { const d = Math.min(...out.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.z - b.z))); if (isFinite(d)) (a as { room?: number }).room = Math.max(2.4, d * 1.3); }
  return out as { lm: Landmark; x: number; z: number; room?: number }[];
}

async function fetchModel(id: number): Promise<ArrayBuffer> {
  const url = `https://3dmr.eu/api/model/${id}`;
  if ('caches' in self) { const cache = await caches.open('vp-landmarks-v1'); let r = await cache.match(url); if (!r) { r = await fetch(url); if (!r.ok) throw new Error('model ' + r.status); await cache.put(url, r.clone()); } return r.arrayBuffer(); }
  const r = await fetch(url); if (!r.ok) throw new Error('model ' + r.status); return r.arrayBuffer();
}
const gltf = new GLTFLoader();

function label(text: string, cls = '') { const el = document.createElement('div'); el.className = 'lm-label ' + cls; el.innerHTML = text; return new CSS2DObject(el); }
const shadows = (o: THREE.Object3D) => o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });

/** Visible size on the map: big things bigger, but everything readable (it's a diorama, not 1:1). */
const targetSize = (realMax: number) => Math.min(14, Math.max(5.2, 5.2 + 3.4 * Math.log10(Math.max(realMax, 40) / 40)));

type HeightAt = (x: number, z: number) => number;
export interface Placed { root: THREE.Group; name: string; pickables: THREE.Object3D[]; update?: (dt: number, t: number) => void }

const objCache = new Map<string, Promise<THREE.Group | null>>();
/**
 * A landmark as a 3D object: largest dimension = 1, standing on y = 0, centred; userData.realMax = real size in metres.
 * Downloads (3dmr.eu) are cached on the phone; each call returns a fresh clone.
 */
export async function landmarkObject(lm: Landmark): Promise<THREE.Group | null> {
  if (lm.kind !== 'model' && lm.kind !== 'built') return null;
  const key = lm.kind + (lm.id ?? lm.build);
  if (!objCache.has(key)) objCache.set(key, (async () => {
    const g = lm.kind === 'model' ? (await gltf.parseAsync(await fetchModel(lm.id!), '')).scene : compact(BUILDERS[lm.build!]());
    const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3()), maxDim = Math.max(size.x, size.y, size.z) || 1, c = box.getCenter(new THREE.Vector3());
    const inner = new THREE.Group(); g.position.set(-c.x, -box.min.y, -c.z); inner.add(g); inner.scale.setScalar(1 / maxDim);
    const outer = new THREE.Group(); outer.add(inner); outer.userData.realMax = lm.realH ? maxDim * (lm.realH / size.y) : maxDim; shadows(outer); return outer;
  })().catch((e) => { objCache.delete(key); throw e; }));
  const base = await objCache.get(key)!; if (!base) return null;
  const c = base.clone(true); c.userData = { ...base.userData }; return c;
}

export async function placeLandmark(item: { lm: Landmark; x: number; z: number; room?: number }, heightAt: HeightAt): Promise<Placed | null> {
  const { lm, x, z } = item, root = new THREE.Group(); root.position.set(x, 0, z);
  if (lm.kind === 'model' || lm.kind === 'built') {
    const g = await landmarkObject(lm); if (!g) return null;
    const box0 = new THREE.Box3().setFromObject(g), size0 = box0.getSize(new THREE.Vector3()), real = (g.userData.realMax as number) ?? 1;
    const fit = Math.min(lm.size ?? targetSize(real), item.room ?? 99); g.scale.multiplyScalar(fit); // crowded skylines shrink to fit their neighbours
    const box = new THREE.Box3().setFromObject(g), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5); void size0;
    if (lm.orient === 'river') { // turn the bridge so both ends land on the banks and the middle crosses the water
      let best = 0, bestScore = -1e9; for (let a = 0; a < Math.PI; a += Math.PI / 36) { const dx = Math.cos(a) * half.x, dz = Math.sin(a) * half.x, e1 = heightAt(x + dx, z + dz), e2 = heightAt(x - dx, z - dz), mid = heightAt(x, z);
        const score = Math.min(e1, e2) - mid * 2 - Math.abs(e1 - e2) * 0.3; if (score > bestScore) { bestScore = score; best = a; } }
      root.rotation.y = -best;
    }
    const samples = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => heightAt(x + a * half.x, z + b * half.z));
    root.position.y = Math.max(0.05, lm.orient === 'river' ? heightAt(x, z) : Math.min(...samples)) - 0.02; root.add(g);
    const lab = label(`${lm.icon ?? '🏛'} ${esc(lm.name)}`); lab.position.set(0, box.max.y - box.min.y + 0.8, 0); root.add(lab);
    return { root, name: lm.name, pickables: [g] };
  }
  if (lm.kind === 'peak') { // find the true summit nearby on the elevation model and plant a flag
    let bx = x, bz = z, bh = -1e9; for (let dz = -3; dz <= 3; dz += 0.25) for (let dx = -3; dx <= 3; dx += 0.25) { const h = heightAt(x + dx, z + dz); if (h > bh) { bh = h; bx = x + dx; bz = z + dz; } }
    root.position.set(bx, bh, bz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.4 })); pole.position.y = 0.65;
    const fg = new THREE.PlaneGeometry(0.55, 0.34, 8, 1); fg.translate(0.275, 0, 0);
    const flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: 0xe23b3b, side: THREE.DoubleSide, roughness: 0.8 })); flag.position.set(0.02, 1.12, 0); const base = fg.attributes.position.array.slice();
    root.add(pole, flag); shadows(root);
    const lab = label(`⛰ ${esc(lm.name)}<span>${lm.elev!.toLocaleString()} m</span>`, 'peak'); lab.position.set(0, 1.9, 0); root.add(lab);
    return { root, name: lm.name, pickables: [pole, flag], update: (_dt, t) => { const p = fg.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const px = base[i * 3]; p.setZ(i, Math.sin(px * 9 - t * 6) * 0.05 * px * 2); } p.needsUpdate = true; } };
  }
  if (lm.kind === 'arch-bridge') return archBridge(root, item, heightAt);
  return waterfall(root, item, heightAt);
}

// ---------------------------------------------------------------------------------- Chenab-style steel arch bridge
function archBridge(root: THREE.Group, { lm, x, z }: { lm: Landmark; x: number; z: number }, heightAt: HeightAt): Placed {
  const L = 8, span = 3.4; let best = 0, bestScore = -1e9; // orient the bridge across the gorge: high ends, deep middle
  for (let a = 0; a < Math.PI; a += Math.PI / 36) { const cx = Math.cos(a), cz = Math.sin(a), e1 = heightAt(x + cx * L / 2, z + cz * L / 2), e2 = heightAt(x - cx * L / 2, z - cz * L / 2), mid = heightAt(x, z);
    const score = Math.min(e1, e2) - mid - Math.abs(e1 - e2) * 0.3; if (score > bestScore) { bestScore = score; best = a; } }
  const dir = new THREE.Vector2(Math.cos(best), Math.sin(best)), H = (u: number) => heightAt(x + dir.x * u, z + dir.y * u);
  const deckY = Math.max(Math.min(H(L / 2), H(-L / 2)), H(0) + 1.2) + 0.12, footY = Math.max(H(span / 2), H(-span / 2), H(0) + 0.2);
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f94, metalness: 0.65, roughness: 0.42 }), concrete = new THREE.MeshStandardMaterial({ color: 0xc9c4b8, roughness: 0.85 });
  const g = new THREE.Group(); g.rotation.y = -best; root.add(g); root.position.set(x, 0, z);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(L, 0.11, 0.42), concrete); deck.position.y = deckY; g.add(deck);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(L, 0.04, 0.03), steel); rail.position.set(0, deckY + 0.075, 0.19); g.add(rail, rail.clone().translateZ(-0.38));
  const crown = deckY - 0.16, arch = (u: number) => footY + (crown - footY) * (1 - (2 * u / span) ** 2);
  for (const zz of [-0.17, 0.17]) { // twin trussed ribs
    for (const off of [0, -0.22]) { const pts: THREE.Vector3[] = []; for (let i = 0; i <= 40; i++) { const u = -span / 2 + (span * i) / 40; pts.push(new THREE.Vector3(u, arch(u) + off * (1 - Math.abs(2 * u / span) * 0.6), zz)); } g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.035, 6), steel)); }
    for (let i = 0; i <= 16; i++) { const u = -span / 2 + (span * i) / 16, a = arch(u), b = a - 0.22 * (1 - Math.abs(2 * u / span) * 0.6), m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, a - b, 4), steel); m.position.set(u, (a + b) / 2, zz); g.add(m); }
  }
  for (let u = -span / 2 + 0.2; u <= span / 2 - 0.2; u += 0.34) { const h = deckY - arch(u); if (h > 0.03) { const col = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, 0.36), steel); col.position.set(u, arch(u) + h / 2, 0); g.add(col); } }
  for (let u = span / 2 + 0.45; u < L / 2; u += 0.75) for (const s of [1, -1]) { const ground = H(u * s), h = deckY - ground; if (h > 0.05) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, h, 0.3), concrete); p.position.set(u * s, ground + h / 2, 0); g.add(p); } }
  shadows(g); const lab = label(`🌉 ${esc(lm.name)}`); lab.position.set(0, deckY + 1.1, 0); root.add(lab);
  return { root, name: lm.name, pickables: [g] };
}

// ---------------------------------------------------------------------------------- animated waterfall with mist
function waterfall(root: THREE.Group, { lm, x, z }: { lm: Landmark; x: number; z: number }, heightAt: HeightAt): Placed {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d')!; g.fillStyle = 'rgb(150,200,215)'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.5})`; g.fillRect(Math.random() * 128, Math.random() * 256, 1 + Math.random() * 2.5, 18 + Math.random() * 60); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(6, 1); tex.colorSpace = THREE.SRGBColorSpace;
  const top = Math.max(0.3, heightAt(x, z)) + 0.9, drop = 1.15, R = 1.5;
  const fall = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.06, drop, 48, 1, true, Math.PI * 0.15, Math.PI * 0.9), new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.93, roughness: 0.25, side: THREE.DoubleSide }));
  fall.position.y = top - drop / 2;
  const river = new THREE.Mesh(new THREE.CircleGeometry(R, 48, Math.PI * 0.15, Math.PI * 0.9), new THREE.MeshStandardMaterial({ color: 0x2f7f93, roughness: 0.15, metalness: 0.1 })); river.rotation.x = -Math.PI / 2; river.position.y = top;
  const foamTex = tex.clone(); foamTex.repeat.set(3, 3);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(R * 1.9, 48), new THREE.MeshStandardMaterial({ map: foamTex, color: 0xdff3f7, roughness: 0.3 })); pool.rotation.x = -Math.PI / 2; pool.position.y = top - drop;
  const mist = new THREE.Group(), mt = new THREE.CanvasTexture((() => { const m = document.createElement('canvas'); m.width = m.height = 64; const q = m.getContext('2d')!, gr = q.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = gr; q.fillRect(0, 0, 64, 64); return m; })());
  for (let i = 0; i < 26; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mt, transparent: true, depthWrite: false, opacity: 0.6 })); const a = Math.PI * (0.15 + Math.random() * 0.9); sp.position.set(Math.cos(a) * R * 0.9, top - drop + Math.random() * 0.8, -Math.sin(a) * R * 0.9); sp.scale.setScalar(0.8 + Math.random() * 0.9); sp.userData.p = Math.random() * 6; mist.add(sp); }
  root.add(fall, river, pool, mist); shadows(fall);
  const lab = label(`💧 ${esc(lm.name)}`); lab.position.set(0, top + 1.2, 0); root.add(lab);
  return { root, name: lm.name, pickables: [fall, pool], update: (dt, t) => { tex.offset.y += dt * 0.9; foamTex.offset.x += dt * 0.05; mist.children.forEach((s) => { const k = (t * 0.4 + s.userData.p) % 1; s.position.y = top - drop + k * 1.2; (s as THREE.Sprite).material.opacity = 0.6 * (1 - k); }); } };
}
