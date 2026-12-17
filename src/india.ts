/**
 * Indian landmarks built in code (no open 3D models exist for them). Real-world proportions in metres,
 * y = up, north = -z, east = +x, origin = centre of the footprint on the ground.
 * Each builder returns a Group; `compact()` merges meshes per material so a whole monument costs a few draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------------------------------------ materials
const std = (color: number, roughness = 0.8, metalness = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (repeat) t.repeat.set(...repeat); t.anisotropy = 4; return t;
};
/** A facade texture: rows of (pointed) arched openings on a stone colour. */
const arches = (stone: string, dark: string, cols: number, rows: number, pointed = true, trim = 'rgba(255,255,255,.35)') => canvasTex(64 * cols, 96 * rows, (g) => {
  g.fillStyle = stone; g.fillRect(0, 0, 64 * cols, 96 * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * 64 + 14, y = r * 96 + 20, w = 36, h = 64; g.fillStyle = dark; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + 22);
    if (pointed) { g.quadraticCurveTo(x, y + 2, x + w / 2, y); g.quadraticCurveTo(x + w, y + 2, x + w, y + 22); } else g.arc(x + w / 2, y + 22, w / 2, Math.PI, 0);
    g.lineTo(x + w, y + h); g.closePath(); g.fill(); g.strokeStyle = trim; g.lineWidth = 2; g.stroke();
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(c * 64, r * 96 + 92, 64, 4);
  }
});
const marbleTiles = () => canvasTex(128, 128, (g) => { g.fillStyle = '#efece4'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#d8d3c8'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) g.fillRect(i * 32, j * 32, 32, 32); }, [30, 30]);

// ------------------------------------------------------------------------------------------------ geometry helpers
type G = THREE.Group;
const add = (g: G, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); return o; };
/** Box standing on y. */
const box = (g: G, w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0) => add(g, new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z, ry);
const cyl = (g: G, rt: number, rb: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 28) => add(g, new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y + h / 2, z);
const lathe = (pts: [number, number][], seg = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
/** Onion dome (Mughal / Sikh), base radius r, height h. */
const onion = (r: number, h: number, bulge = 1.28, seg = 40) => lathe(Array.from({ length: 25 }, (_, i) => { const t = i / 24; return [r * (1 + (bulge - 1) * Math.sin(Math.PI * Math.min(1, t * 1.45))) * Math.pow(1 - t, 0.9), h * t] as [number, number]; }), seg);
const hemi = (r: number, h: number, seg = 40) => lathe(Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * Math.PI / 2; return [r * Math.cos(a), h * Math.sin(a)] as [number, number]; }), seg);
/** Flutes/ribs around a lathe or cylinder: radial scale by a periodic function of the angle. */
function flute(geo: THREE.BufferGeometry, n: number, depth: number, shape: (u: number) => number = (u) => Math.abs(Math.cos(u * Math.PI))) {
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), u = ((a / (2 * Math.PI)) * n) % 1, k = 1 + depth * shape(u < 0 ? u + 1 : u); p.setX(i, x * k); p.setZ(i, z * k); }
  geo.computeVertexNormals(); return geo;
}
const finial = (g: G, m: THREE.Material, x: number, y: number, z: number, h: number) => { add(g, new THREE.SphereGeometry(h * 0.16, 12, 8), m, x, y + h * 0.18, z); add(g, new THREE.SphereGeometry(h * 0.11, 12, 8), m, x, y + h * 0.5, z); add(g, new THREE.ConeGeometry(h * 0.06, h * 0.45, 8), m, x, y + h * 0.78, z); };
/** Small domed kiosk on 4 pillars. */
function chhatri(g: G, r: number, h: number, x: number, y: number, z: number, pillar: THREE.Material, dome: THREE.Material) {
  const s = r * 0.8; for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cyl(g, r * 0.1, r * 0.12, h * 0.45, pillar, x + a * s, y, z + b * s, 8);
  box(g, r * 2.1, h * 0.08, r * 2.1, pillar, x, y + h * 0.45, z); add(g, onion(r * 0.95, h * 0.4, 1.22, 24), dome, x, y + h * 0.53, z); finial(g, dome, x, y + h * 0.9, z, h * 0.2);
}
/** Wall with an arched opening, facing ±z, standing on y=0, centred. */
function archWall(w: number, h: number, t: number, aw: number, ah: number, pointed = true) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, h), new THREE.Vector2(-w / 2, h)]), hole = new THREE.Path(), spring = ah - aw * (pointed ? 0.62 : 0.5);
  hole.moveTo(-aw / 2, 0); hole.lineTo(-aw / 2, spring);
  if (pointed) { hole.quadraticCurveTo(-aw / 2, ah - aw * 0.12, 0, ah); hole.quadraticCurveTo(aw / 2, ah - aw * 0.12, aw / 2, spring); } else hole.absarc(0, spring, aw / 2, Math.PI, 0, true);
  hole.lineTo(aw / 2, 0); hole.lineTo(-aw / 2, 0); s.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 16 }); geo.translate(0, 0, -t / 2); return geo;
}
/** Many straight members (trusses) as one instanced mesh. */
function members(g: G, segs: [THREE.Vector3, THREE.Vector3][], r: number, m: THREE.Material) {
  const geo = new THREE.CylinderGeometry(r, r, 1, 6), im = new THREE.InstancedMesh(geo, m, segs.length), up = new THREE.Vector3(0, 1, 0), M4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  segs.forEach(([a, b], i) => { const d = b.clone().sub(a), len = d.length(); q.setFromUnitVectors(up, d.normalize()); M4.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1)); im.setMatrixAt(i, M4); });
  g.add(im); return im;
}
/** Merge all plain meshes per material (keeps instanced meshes) → few draw calls. */
export function compact(root: G): G {
  root.updateMatrixWorld(true); const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>(), keep: THREE.Object3D[] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if ((o as THREE.InstancedMesh).isInstancedMesh || (m.isMesh && Array.isArray(m.material))) { keep.push(o); return; } if (!m.isMesh) return;
    let geo = m.geometry.clone().applyMatrix4(m.matrixWorld); if (geo.index) geo = geo.toNonIndexed(); for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    const mat = m.material as THREE.Material; if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat)!.push(geo); });
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) { const merged = mergeGeometries(geos, false); if (merged) out.add(new THREE.Mesh(merged, mat)); }
  for (const k of keep) { k.updateMatrixWorld(true); const c = k.clone(); c.matrix.copy(k.matrixWorld); c.matrix.decompose(c.position, c.quaternion, c.scale); out.add(c); }
  return out;
}

// ================================================================================================ the monuments
const SAND_BUFF = 0xd8bb92, SAND_RED = 0xa9573c, MARBLE = 0xf1eee6, GOLD = 0xe2a93b, PINK = 0xe4917a, BASALT = 0xcbb07e, GRANITE = 0xdacdaf, STEEL = 0x8e969d;

export function indiaGate(): G {
  const g = new THREE.Group(), buff = std(SAND_BUFF, 0.85), red = std(SAND_RED, 0.9), dark = std(0x3b2f27, 0.9);
  box(g, 22, 1.6, 40, red); box(g, 16, 1.2, 34, red, 0, 1.6);                           // stepped red plinth
  // main body: two great piers either side of a round-arched passage running east-west; small arches north-south
  const W = 30, D = 11, H = 30, AW = 9.2, AH = 21;
  for (const s of [1, -1]) { const pier = box(g, D, H, (W - AW) / 2, buff, 0, 2.8, s * (AW / 2 + (W - AW) / 4)); void pier; }
  const front = archWall(W, H, 0.6, AW, AH, false); for (const s of [1, -1]) add(g, front, buff, s * (D / 2 + 0.2), 2.8, 0, Math.PI / 2);
  const side = archWall(D, 15, 0.6, 4.2, 11, false); for (const s of [1, -1]) add(g, side, buff, 0, 2.8, s * (W / 2 + 0.2));
  box(g, D, H - AH - 0.5, AW, buff, 0, 2.8 + AH + 0.5);                                   // over the arch
  for (const s of [1, -1]) box(g, 0.9, 0.9, W + 1.2, buff, s * (D / 2 + 0.5), 2.8 + H - 3); // cornice bands
  box(g, D + 2, 1.2, W + 2, buff, 0, 2.8 + H);
  // attic with the INDIA inscription, then receding tiers and the shallow bowl on top
  const ins = canvasTex(512, 96, (c) => { c.fillStyle = '#d8bb92'; c.fillRect(0, 0, 512, 96); c.fillStyle = '#5a4634'; c.font = 'bold 54px serif'; c.textAlign = 'center'; c.fillText('I N D I A', 256, 66); });
  const attic = new THREE.MeshStandardMaterial({ map: ins, roughness: 0.85 }), attGeo = new THREE.BoxGeometry(D - 1, 4.5, W - 4);
  add(g, attGeo, [buff, buff, buff, buff, buff, buff].map((m, i) => (i === 0 || i === 1 ? attic : m)) as unknown as THREE.Material, 0, 2.8 + H + 1.2 + 2.25);
  box(g, D - 3, 2.6, 18, buff, 0, 2.8 + H + 5.7); box(g, D - 5, 1.6, 11, buff, 0, 2.8 + H + 8.3);
  add(g, hemi(4.2, 1.8), buff, 0, 2.8 + H + 9.9); add(g, new THREE.CylinderGeometry(3.4, 3.4, 0.2, 32), dark, 0, 2.8 + H + 11.6);
  return g;
}

export function goldenTemple(): G {
  const g = new THREE.Group(), white = std(MARBLE, 0.35), gold = std(GOLD, 0.28, 1, { envMapIntensity: 1.4 }), water = std(0x285e6a, 0.06, 0.35),
    tiles = new THREE.MeshStandardMaterial({ map: marbleTiles(), roughness: 0.4 }), facade = new THREE.MeshStandardMaterial({ map: arches('#f1eee6', '#6b6258', 22, 2, true), roughness: 0.5 });
  const P = 62, WALK = 9;                                                                // compressed sarovar (pool) & parikrama (walkway)
  box(g, P + 2 * WALK, 0.6, P + 2 * WALK, tiles); add(g, new THREE.BoxGeometry(P, 0.2, P), water, 0, 0.55, 0);
  // ring of white two-storey buildings around the walkway
  for (const s of [1, -1]) { add(g, new THREE.BoxGeometry(P + 2 * WALK + 12, 8, 6), facade, 0, 4, s * (P / 2 + WALK + 3)); add(g, new THREE.BoxGeometry(6, 8, P + 2 * WALK), facade, s * (P / 2 + WALK + 3), 4, 0); }
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) chhatri(g, 1.4, 5, x * (P / 2 + WALK + 3), 8, z * (P / 2 + WALK + 3), white, white);
  // Darshani Deori (gilded gateway on the west rim) + causeway to the sanctum
  const gx = -(P / 2 + WALK + 3); box(g, 9, 10, 12, gold, gx, 0); for (const z of [-4, 4]) chhatri(g, 1.2, 4, gx, 10, z, gold, gold); add(g, onion(2.2, 3.4), gold, gx, 10, 0);
  const cw = P / 2 - 7; box(g, cw, 0.9, 5, white, -(7 + cw / 2), 0.4); for (let x = -8; x > -P / 2; x -= 5) for (const z of [-2.6, 2.6]) { cyl(g, 0.12, 0.12, 2.2, gold, x, 1.3, z, 6); add(g, new THREE.SphereGeometry(0.35, 10, 8), gold, x, 3.6, z); }
  // Harmandir Sahib: marble lower storey, gilded upper storey, parapet kiosks, fluted lotus dome
  box(g, 14, 1.3, 14, white, 0, 0.4); const base = new THREE.MeshStandardMaterial({ map: arches('#f1eee6', '#8c7a5a', 4, 1, true, 'rgba(226,169,59,.9)'), roughness: 0.4 }); box(g, 12.4, 6, 12.4, base, 0, 1.7);
  box(g, 13.2, 0.6, 13.2, gold, 0, 7.7); const up = new THREE.MeshStandardMaterial({ map: arches('#e2a93b', '#7a5414', 4, 1, true, 'rgba(255,240,200,.8)'), metalness: 0.9, roughness: 0.3 }); box(g, 11.4, 5.2, 11.4, up, 0, 8.3);
  box(g, 12.4, 0.5, 12.4, gold, 0, 13.5);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) chhatri(g, 0.9, 3.6, x * 5.2, 14, z * 5.2, gold, gold);
  for (const [x, z] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) chhatri(g, 0.6, 2.6, x * 5.2, 14, z * 5.2, gold, gold);
  cyl(g, 3.7, 3.9, 1.6, gold, 0, 14, 0, 40); add(g, flute(onion(4.1, 6.6, 1.16, 64), 16, 0.06), gold, 0, 15.6, 0); finial(g, gold, 0, 22, 0, 3);
  return g;
}

export function gatewayOfIndia(): G {
  const g = new THREE.Group(), stone = std(BASALT, 0.85), dark = std(0x5c4a33, 0.9), jali = new THREE.MeshStandardMaterial({ map: arches('#cbb07e', '#4d3f2b', 8, 1, true), roughness: 0.85 });
  box(g, 18, 1, 46, stone); // platform at the waterfront
  const H = 18.5, AW = 10, AH = 15.5;
  for (const s of [1, -1]) add(g, archWall(20, H, 1.2, AW, AH, true), stone, s * 6.5, 1, 0, Math.PI / 2);
  for (const s of [1, -1]) box(g, 13, H, 5, stone, 0, 1, s * 7.5);
  box(g, 14, 2, 20, jali, 0, 1 + H); box(g, 15, 0.8, 21, stone, 0, 3 + H);               // lattice band + cornice
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { cyl(g, 1.9, 2.1, 22, stone, x * 6, 1, z * 9.2, 12); add(g, onion(2.1, 3.6, 1.2, 20), stone, x * 6, 23, z * 9.2); finial(g, dark, x * 6, 26.4, z * 9.2, 1.6); }
  add(g, onion(3.2, 3.2, 1.1), stone, 0, 3.8 + H); // low central dome
  for (const s of [1, -1]) { const wing = new THREE.MeshStandardMaterial({ map: arches('#cbb07e', '#4d3f2b', 3, 2, true), roughness: 0.85 }); add(g, new THREE.BoxGeometry(11, 11, 10), wing, 0, 6.5, s * 17); add(g, hemi(3, 2.4), stone, 0, 12, s * 17); }
  return g;
}

export function qutubMinar(): G {
  const g = new THREE.Group(), red = std(SAND_RED, 0.85), buff = std(0xc98a62, 0.85), marble = std(MARBLE, 0.4), band = std(0x7a3b28, 0.9);
  box(g, 22, 1, 22, std(0xb9a58a, 0.95));
  const storeys: [number, number, THREE.Material, 'mixed' | 'round' | 'angular' | 'plain'][] = [[29.5, 0, red, 'mixed'], [15.5, 0, red, 'round'], [12, 0, buff, 'angular'], [8, 0, marble, 'plain'], [7.5, 0, marble, 'plain']];
  let y = 1; const R0 = 7.15, R1 = 1.6, TOP = 72.5, rAt = (yy: number) => R0 + (R1 - R0) * ((yy - 1) / TOP);
  storeys.forEach(([h, , m, kind]) => {
    const geo = new THREE.CylinderGeometry(rAt(y + h), rAt(y), h, 120, 6, true);
    if (kind === 'mixed') flute(geo, 24, 0.07, (u) => (Math.floor(u * 2) % 2 ? Math.abs(Math.cos(u * 2 * Math.PI)) : 1 - Math.abs(2 * ((u * 2) % 1) - 1)));
    if (kind === 'round') flute(geo, 24, 0.07); if (kind === 'angular') flute(geo, 20, 0.07, (u) => 1 - Math.abs(2 * u - 1));
    add(g, geo, m, 0, y + h / 2, 0);
    for (const k of [0.25, 0.5, 0.75]) if (kind !== 'plain') add(g, new THREE.CylinderGeometry(rAt(y + h * k) * 1.085, rAt(y + h * k) * 1.085, 0.7, 64), band, 0, y + h * k, 0);
    y += h; const r = rAt(y);
    add(g, new THREE.CylinderGeometry(r * 1.32, r * 1.02, 1.6, 48), m === marble ? marble : buff, 0, y - 0.8, 0);   // corbelled balcony
    add(g, new THREE.TorusGeometry(r * 1.3, 0.12, 6, 48), marble, 0, y + 0.6, 0).rotation.x = Math.PI / 2;
  });
  add(g, hemi(R1 * 1.1, 1.4), marble, 0, y, 0); return g;
}

export function charminar(): G {
  const g = new THREE.Group(), stone = std(GRANITE, 0.85), dark = std(0x6b5f48, 0.9), gallery = new THREE.MeshStandardMaterial({ map: arches('#dacdaf', '#4f4535', 7, 1, true), roughness: 0.85 });
  box(g, 24, 1, 24, std(0xb7aa8c, 0.95)); const S = 20, H = 21;
  for (const [x, z, ry] of [[0, S / 2, 0], [0, -S / 2, 0], [S / 2, 0, Math.PI / 2], [-S / 2, 0, Math.PI / 2]] as const) add(g, archWall(S, H, 1.6, 11, 18.5, true), stone, x, 1, z, ry);
  box(g, S + 0.6, 1, S + 0.6, stone, 0, 1 + H); add(g, new THREE.BoxGeometry(S, 5, S), gallery, 0, 1 + H + 1 + 2.5); box(g, S + 0.8, 0.8, S + 0.8, stone, 0, 1 + H + 6);
  box(g, S - 6, 3, S - 6, gallery, 0, 1 + H + 6.8);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const cx = x * S / 2, cz = z * S / 2; add(g, flute(new THREE.CylinderGeometry(2.4, 2.7, H + 8, 24, 1), 12, 0.08, (u) => 1 - Math.abs(2 * u - 1)), stone, cx, 1 + (H + 8) / 2, cz);
    let yy = 1 + H + 8; for (const h of [11, 9]) { add(g, new THREE.CylinderGeometry(3.3, 2.3, 1.3, 24), stone, cx, yy, cz); add(g, new THREE.CylinderGeometry(2.0, 2.2, h, 20), stone, cx, yy + h / 2, cz); yy += h; }
    add(g, new THREE.CylinderGeometry(3.0, 2.0, 1.2, 24), stone, cx, yy, cz); add(g, flute(onion(2.0, 4.2, 1.25, 32), 12, 0.07), stone, cx, yy + 0.6, cz); finial(g, dark, cx, yy + 4.6, cz, 2.6);
  }
  return g;
}

export function lotusTemple(): G {
  const g = new THREE.Group(), white = std(0xf4f2ec, 0.32, 0, { side: THREE.DoubleSide }), water = std(0x2d6c86, 0.05, 0.3), plinth = std(0xe8e3d8, 0.6);
  cyl(g, 40, 41, 1.2, plinth, 0, 0, 0, 72); add(g, new THREE.RingGeometry(26, 37, 72), water, 0, 1.22, 0).rotation.x = -Math.PI / 2;
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; box(g, 2.6, 0.2, 11, plinth, Math.cos(a) * 31.5, 1.2, Math.sin(a) * 31.5, -a + Math.PI / 2); } // walkways between the 9 pools
  // a petal = a spherical lune (pointed at the pole), scaled into a long leaf and tilted
  const petal = (r: number, h: number, width: number, tiltOut: number, dist: number, angle: number, y0: number) => {
    const geo = new THREE.SphereGeometry(1, 28, 20, -width / 2, width, 0, Math.PI / 2); geo.scale(r, h, r);
    const m = new THREE.Mesh(geo, white), piv = new THREE.Group(); m.rotation.y = Math.PI / 2; piv.add(m);
    piv.position.set(Math.cos(angle) * dist, y0, Math.sin(angle) * dist); piv.rotation.y = -angle; piv.rotateZ(-tiltOut); g.add(piv);
  };
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2;
    petal(13.5, 33, ((2 * Math.PI) / 9) * 0.82, 0.0, 0.5, a, 1.2);                        // inner bud: 9 petals closing to the top
    petal(9, 22, 1.15, 0.42, 9.5, a + Math.PI / 9, 1.2);                                  // middle ring opening outward
    petal(6.5, 12, 1.25, 1.1, 18.5, a, 1.2);                                              // outer entrance petals arching over the doors
  }
  return g;
}

export function hawaMahal(): G {
  const g = new THREE.Group(), pink = std(PINK, 0.8), trim = std(0xf6eee6, 0.6), jali = new THREE.MeshStandardMaterial({ map: canvasTex(32, 48, (c) => { c.fillStyle = '#e4917a'; c.fillRect(0, 0, 32, 48); c.fillStyle = '#3f2a22'; for (let y = 8; y < 44; y += 6) for (let x = 6; x < 28; x += 6) c.fillRect(x, y, 3, 3); c.strokeStyle = '#f6eee6'; c.lineWidth = 2; c.strokeRect(3, 4, 26, 41); }), roughness: 0.8 });
  const W = 34, FLOORS = 5, FH = 3.1; box(g, 10, FH * 2, W + 4, pink, -3, 0);              // ground floors + body behind the screen facade
  const bayGeo = new THREE.BoxGeometry(1.2, 2.3, 1.5), capGeo = hemi(0.85, 0.8, 16), mats = new THREE.Matrix4(); void mats;
  const bays: THREE.Vector3[] = [];
  for (let f = 0; f < FLOORS; f++) {
    const y = FH * 2 + f * FH, width = f < 2 ? W : W - (f - 1) * 6.5, cols = Math.round(width / 1.75);
    box(g, 4 + (f < 2 ? 2 : 0), FH, width, pink, -1, y); box(g, 0.4, 0.25, width + 0.4, trim, 1.3, y);
    for (let c = 0; c < cols; c++) { const z = -width / 2 + (c + 0.5) * (width / cols), proud = c % 3 === 1 ? 1.25 : c % 2 ? 0.95 : 0.7; bays.push(new THREE.Vector3(1 + proud, y + 0.35, z)); }
  }
  const imB = new THREE.InstancedMesh(bayGeo, jali, bays.length), imC = new THREE.InstancedMesh(capGeo, pink, bays.length), M4 = new THREE.Matrix4();
  bays.forEach((p, i) => { M4.makeTranslation(p.x, p.y + 1.15, p.z); imB.setMatrixAt(i, M4); M4.makeTranslation(p.x, p.y + 2.3, p.z); imC.setMatrixAt(i, M4); }); g.add(imB, imC);
  const topY = FH * 2 + FLOORS * FH; box(g, 3, 3.2, 6, pink, 0.5, topY); add(g, onion(1.2, 2.2, 1.18, 20), pink, 0.5, topY + 3.2, 0); finial(g, trim, 0.5, topY + 5.4, 0, 1.4);
  for (const z of [-1, 1]) chhatri(g, 0.8, 3, 0.5, topY, z * 5.5, pink, pink);
  box(g, 1.4, FH * 2, W + 4, std(0xc8755f, 0.85), 1.6, 0);                                   // shop arcade at street level
  return g;
}

export function victoriaMemorial(): G {
  const g = new THREE.Group(), marble = std(0xf4f1ea, 0.38), facade = new THREE.MeshStandardMaterial({ map: arches('#f4f1ea', '#8a8378', 10, 2, false), roughness: 0.4 }), bronze = std(0x3c3a33, 0.5, 0.7);
  box(g, 76, 1.5, 110, std(0xe4dfd3, 0.7));                                                  // terrace
  add(g, new THREE.BoxGeometry(62, 18, 96), facade, 0, 10.5, 0); box(g, 64, 1, 98, marble, 0, 19.5);
  add(g, new THREE.BoxGeometry(34, 8, 34), facade, 0, 24.5, 0); box(g, 36, 1, 36, marble, 0, 28.5);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { box(g, 11, 26, 11, marble, x * 28, 1.5, z * 44); add(g, hemi(4.5, 5.5), marble, x * 28, 27.5, z * 44); finial(g, marble, x * 28, 33, z * 44, 2.5); }
  for (const z of [1, -1]) { box(g, 20, 2.5, 8, marble, 0, 19.5, z * 50); for (let x = -8; x <= 8; x += 4) cyl(g, 0.7, 0.7, 16, marble, x, 3.5, z * 51, 12); }
  cyl(g, 12, 12.5, 8, facade, 0, 29.5, 0, 48); add(g, hemi(12.5, 15, 64), marble, 0, 37.5, 0); cyl(g, 2.2, 2.6, 4, marble, 0, 52, 0, 16); add(g, hemi(2.4, 2.2, 16), marble, 0, 56, 0);
  add(g, new THREE.ConeGeometry(0.9, 3.2, 8), bronze, 0, 59.6, 0); add(g, new THREE.SphereGeometry(0.5, 10, 8), bronze, 0, 61.4, 0); // Angel of Victory (silhouette)
  return g;
}

export function howrahBridge(): G {
  const g = new THREE.Group(), steel = std(STEEL, 0.45, 0.7), concrete = std(0xc4beb2, 0.85), road = std(0x4a4a4a, 0.9);
  const L = 705, PIER = 228, DECK = 9, W = 22, segs: [THREE.Vector3, THREE.Vector3][] = [];
  const top = (x: number) => { const a = Math.abs(x); if (a > PIER) return 30 + (82 - 30) * (L / 2 - a) / (L / 2 - PIER); return 82 - (82 - 46) * Math.pow((PIER - a) / PIER, 0.8); };
  const bot = (x: number) => { const a = Math.abs(x); return a > PIER - 18 && a < PIER + 18 ? DECK - 6 * (1 - Math.abs(a - PIER) / 18) : DECK; };
  const xs: number[] = []; for (let x = -L / 2; x <= L / 2 + 0.1; x += 705 / 40) xs.push(x);
  for (const z of [-W / 2, W / 2]) for (let i = 0; i < xs.length; i++) {
    const x = xs[i], T = new THREE.Vector3(x, top(x), z), B = new THREE.Vector3(x, bot(x), z); segs.push([B, T]);
    if (i + 1 < xs.length) { const x2 = xs[i + 1], T2 = new THREE.Vector3(x2, top(x2), z), B2 = new THREE.Vector3(x2, bot(x2), z); segs.push([T, T2], [B, B2], [i % 2 ? B : T, i % 2 ? T2 : B2]); }
  }
  for (const x of xs) segs.push([new THREE.Vector3(x, top(x), -W / 2), new THREE.Vector3(x, top(x), W / 2)]);
  members(g, segs, 1.1, steel); box(g, L, 1.2, W, road, 0, DECK - 0.6);
  for (const s of [1, -1]) { box(g, 24, DECK - 2, 34, concrete, s * PIER, 0); box(g, 30, DECK + 2, 40, concrete, s * L / 2, 0); }
  return g;
}

export function meenakshiTemple(): G {
  const g = new THREE.Group(), granite = std(0xb9ab92, 0.9), gold = std(GOLD, 0.3, 1), water = std(0x3a6b6a, 0.08, 0.3),
    painted = new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (c) => { const pal = ['#2f6fb2', '#d8463b', '#f2c94c', '#3c9a5f', '#f4efe6', '#e07a2f', '#8e44ad', '#5ec0d8']; c.fillStyle = '#e9dcc2'; c.fillRect(0, 0, 256, 256);
      for (let r = 0; r < 16; r++) { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, r * 16 + 14, 256, 2); for (let i = 0; i < 26; i++) { c.fillStyle = pal[(Math.random() * pal.length) | 0]; const x = i * 10 + Math.random() * 3, w = 6 + Math.random() * 3; c.fillRect(x, r * 16 + 2, w, 11); c.beginPath(); c.arc(x + w / 2, r * 16 + 3, 2.4, 0, 7); c.fill(); } } }, [1, 1]), roughness: 0.7 });
  const C = 120; box(g, C, 0.8, C, std(0xcfc3aa, 0.9));
  for (const s of [1, -1]) { box(g, C, 7, 2.5, granite, 0, 0.8, s * C / 2); box(g, 2.5, 7, C, granite, s * C / 2, 0.8, 0); }
  const gopuram = (x: number, z: number, ry: number, H: number) => {
    const t = new THREE.Group(); box(t, 30, 9, 18, granite);
    const tiers = 9; let w = 28, d = 15; const th = (H - 9 - 4) / tiers;
    for (let i = 0; i < tiers; i++) { const geo = new THREE.BoxGeometry(w, th, d); add(t, geo, painted, 0, 9 + i * th + th / 2); box(t, w + 0.8, 0.35, d + 0.8, std(0xf4efe6, 0.7), 0, 9 + (i + 1) * th - 0.2); w *= 0.88; d *= 0.86; }
    const vault = new THREE.CylinderGeometry(d / 2, d / 2, w, 20, 1, false, 0, Math.PI); vault.rotateZ(Math.PI / 2); vault.rotateX(-Math.PI / 2); add(t, vault, painted, 0, H - 4, 0);
    for (let k = 0; k < 9; k++) { const fx = -w / 2 + 1 + (k * (w - 2)) / 8; finial(t, gold, fx, H - 4 + d / 2 - 0.3, 0, 2.2); }
    t.position.set(x, 0.8, z); t.rotation.y = ry; g.add(t);
  };
  gopuram(0, C / 2, 0, 52); gopuram(0, -C / 2, 0, 46); gopuram(C / 2, 0, Math.PI / 2, 48); gopuram(-C / 2, 0, Math.PI / 2, 46);
  add(g, new THREE.BoxGeometry(26, 0.3, 20), water, -22, 0.7, 18); box(g, 30, 0.5, 2, granite, -22, 0.8, 29); // Golden Lotus tank
  box(g, 16, 8, 16, granite, 14, 0.8, -6); box(g, 10, 4, 10, gold, 14, 8.8, -6); add(g, hemi(4, 4.5), gold, 14, 12.8, -6); finial(g, gold, 14, 17.2, -6, 2); // gilded vimana
  return g;
}

export const BUILDERS = { indiaGate, goldenTemple, gatewayOfIndia, qutubMinar, charminar, lotusTemple, hawaMahal, victoriaMemorial, howrahBridge, meenakshiTemple };
export type BuilderKey = keyof typeof BUILDERS;
