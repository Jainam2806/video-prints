/**
 * The world: a real Earth — Sentinel-2 colour, depth-shaded oceans, real relief (displaced + normal-mapped, exaggerated),
 * shiny water, soft clouds, atmosphere. Trips are glowing pins; famous places show up as you zoom in, as labels and then
 * as small 3D monuments standing on the ground. Controls slow down and the camera tilts toward the horizon near the surface.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { type Engine, type View, pick, tex, asset, disposeScene } from './engine';
import { ALL, landmarkObject, type Landmark } from './landmarks';
import { smoothstep } from './noise';
import { DEM, SAT, mosaic, project } from './geo';
import { esc } from './util';
import type { Trip } from './store';

export const R = 10, DISP = 0.2; // relief: Everest (8.8 km) rises 0.2 units ≈ 30× exaggerated
export const latLon = (lat: number, lon: number, r = R) => { const phi = THREE.MathUtils.degToRad(lon + 180), th = THREE.MathUtils.degToRad(90 - lat); return new THREE.Vector3(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th)); };

/** CPU copy of the height map so pins & monuments sit exactly on the displaced surface. */
let heightData: { w: number; h: number; d: Uint8ClampedArray } | null = null;
const heightReady = new Promise<void>((res) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0); heightData = { w: i.width, h: i.height, d: g.getImageData(0, 0, i.width, i.height).data }; res(); }; i.onerror = () => res(); i.src = asset('earth_height.png'); });
const ground = (lat: number, lon: number) => { if (!heightData) return 0; const { w, h, d } = heightData, x = Math.min(w - 1, Math.max(0, Math.floor(((lon + 180) / 360) * w))), y = Math.min(h - 1, Math.max(0, Math.floor(((90 - lat) / 180) * h))); return (d[(y * w + x) * 4] / 255) * DISP; };
let EX = 1; // live relief factor: 1 = full (30×) in orbit, ~0.1 (3×) near the ground
const surface = (lat: number, lon: number, lift = 0) => latLon(lat, lon, R + ground(lat, lon) * EX + lift);
export const exaggeration = (alt: number) => { const a = THREE.MathUtils.clamp((Math.log(alt) - Math.log(0.03)) / (Math.log(2) - Math.log(0.03)), 0, 1); return 0.06 + 0.94 * a * a; }; // 30× in orbit → ~2× near the ground
/** Orientation for an object standing on the globe: up = surface normal, -z = north. */
function standUp(dir: THREE.Vector3) {
  const up = dir.clone().normalize(), north = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y); if (north.lengthSq() < 1e-6) north.set(0, 0, -1); north.normalize();
  const z = north.clone().negate(), x = new THREE.Vector3().crossVectors(up, z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z));
}

/**
 * Detail layers: stream real elevation + Sentinel-2 imagery for wherever you're looking, at a zoom level that matches your
 * altitude, and drape it on the globe. Heights live in a displacement map (never below the globe's own surface), so the
 * live relief factor applies to it exactly like to the globe.
 */
async function detailPatch(lat: number, lon: number, satZ: number) {
  const demZ = Math.min(12, satZ - 2), WIN = 384, SWIN = WIN * 4, [dem, sat] = await Promise.all([mosaic(DEM, demZ, lat, lon, WIN), mosaic(SAT, satZ, lat, lon, SWIN)]);
  if (dem.ok < dem.total || sat.ok === 0) return null;
  const c = project(lat, lon, demZ), px0 = c.x * 256 - WIN / 2, py0 = c.y * 256 - WIN / 2, world = 256 * 2 ** demZ;
  const toLL = (fx: number, fy: number) => { const mx = (px0 + fx) / world, my = (py0 + fy) / world; return [(Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI, mx * 360 - 180] as const; };
  const dp = dem.cv.getContext('2d')!.getImageData(0, 0, WIN, WIN).data, hm = new Float32Array(WIN * WIN);
  for (let i = 0; i < hm.length; i++) hm[i] = dp[i * 4] * 256 + dp[i * 4 + 1] + dp[i * 4 + 2] / 256 - 32768;
  const H = (x: number, y: number) => hm[Math.min(WIN - 1, Math.max(0, Math.round(y))) * WIN + Math.min(WIN - 1, Math.max(0, Math.round(x)))];
  // displacement (normalised like the globe's: 8850 m = 1) and a normal map for the relief shading
  const nrm = document.createElement('canvas'); nrm.width = nrm.height = WIN; const ng = nrm.getContext('2d')!, ni = ng.createImageData(WIN, WIN), mpp = dem.mpp, E = 5;
  for (let y = 0; y < WIN; y++) for (let x = 0; x < WIN; x++) {
    const k = (y * WIN + x) * 4;
    const de = (Math.max(0, H(x + 1, y)) - Math.max(0, H(x - 1, y))) / (2 * mpp), dn = (Math.max(0, H(x, y - 1)) - Math.max(0, H(x, y + 1))) / (2 * mpp), nx = -de * E, ny = -dn * E, L = Math.hypot(nx, ny, 1);
    ni.data[k] = (nx / L + 1) * 127.5; ni.data[k + 1] = (ny / L + 1) * 127.5; ni.data[k + 2] = (1 / L + 1) * 127.5; ni.data[k + 3] = 255;
  }
  ng.putImageData(ni, 0, 0);
  // imagery: recolour open sea like the baked globe; soft transparent border
  const sg = sat.cv.getContext('2d', { willReadFrequently: true })!, im = sg.getImageData(0, 0, SWIN, SWIN), a = im.data;
  for (let y = 0; y < SWIN; y++) for (let x = 0; x < SWIN; x++) { const i = (y * SWIN + x) * 4, h = H(x / 4, y / 4), lum = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2];
    if (h < -8 && (lum < 70 || (a[i + 2] > a[i] + 4 && lum < 120))) { const d = Math.min(1, -h / 6000), t1 = Math.min(1, d / 0.04), t2 = Math.max(0, Math.min(1, (d - 0.04) / 0.6)); let r = 46 + (18 - 46) * t1, g = 128 + (70 - 128) * t1, b = 152 + (112 - 152) * t1; r += (8 - r) * t2; g += (30 - g) * t2; b += (68 - b) * t2; const k = Math.min(1, Math.max(0, (lum - 20) / 60)) * 0.35; a[i] = r * (1 - k) + a[i] * k; a[i + 1] = g * (1 - k) + a[i + 1] * k; a[i + 2] = b * (1 - k) + a[i + 2] * k; }
    else { a[i] = Math.min(255, a[i] * 1.12); a[i + 1] = Math.min(255, a[i + 1] * 1.12); a[i + 2] = Math.min(255, a[i + 2] * 1.12); }
    const u = x / (SWIN - 1), v = y / (SWIN - 1), e = Math.min(u, v, 1 - u, 1 - v); a[i + 3] = 255 * smoothstep(0, 0.1, e); }
  sg.putImageData(im, 0, 0);
  const n = 192, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx: number[] = [], dirs = new Float32Array(n * n * 3), hts = new Float32Array(n * n);
  const Hb = (fx: number, fy: number) => { const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0; return (H(x0, y0) * (1 - tx) + H(x0 + 1, y0) * tx) * (1 - ty) + (H(x0, y0 + 1) * (1 - tx) + H(x0 + 1, y0 + 1) * tx) * ty; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const fx = (i / (n - 1)) * (WIN - 1), fy = (j / (n - 1)) * (WIN - 1), [la, lo] = toLL(fx, fy), d = latLon(la, lo, 1), k = j * n + i;
    dirs.set([d.x, d.y, d.z], k * 3); hts[k] = Math.max(Math.max(0, Hb(fx, fy)) / 8850 * DISP, ground(la, lo)); uv.set([i / (n - 1), 1 - j / (n - 1)], k * 2); } // never below the globe's own surface
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const q = j * n + i; idx.push(q, q + n, q + 1, q + 1, q + n, q + n + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
  const lift = 0.0004 + (satZ - 8) * 0.00025; // finer layers sit a hair above coarser ones so they always win
  let lastEx = -1; const relief = (ex: number) => { if (Math.abs(ex - lastEx) < 0.008) return; lastEx = ex; for (let k = 0; k < n * n; k++) { const r = R + hts[k] * ex + lift; pos[k * 3] = dirs[k * 3] * r; pos[k * 3 + 1] = dirs[k * 3 + 1] * r; pos[k * 3 + 2] = dirs[k * 3 + 2] * r; } geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); };
  relief(EX);
  const T = (cv: HTMLCanvasElement, srgb = false) => { const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const mat = new THREE.MeshStandardMaterial({ map: T(sat.cv, true), normalMap: T(nrm), transparent: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 - (satZ - 8) * 2 });
  const mesh = new THREE.Mesh(geo, mat); const zoomW = 2 ** demZ, sampleH = (la: number, lo: number) => { const p = project(la, lo, demZ), fx = p.x * 256 - px0, fy = p.y * 256 - py0; if (fx < 2 || fy < 2 || fx > WIN - 3 || fy > WIN - 3) return null; void zoomW; return Math.max(Math.max(0, Hb(fx, fy)) / 8850 * DISP, ground(la, lo)); };
  mesh.renderOrder = satZ; return { mesh, relief, sampleH, lift, dir: latLon(lat, lon).normalize(), z: satZ, span: (WIN * mpp) / 6371000 * R };
}
type Patch = NonNullable<Awaited<ReturnType<typeof detailPatch>>>;

export function createWorld(eng: Engine, trips: Trip[], counts: Map<string, number>, onOpen: (t: Trip) => void): View {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000); eng.renderer.toneMappingExposure = 1.0; scene.background = new THREE.Color(0x02040a);
  // stars
  const sp = new Float32Array(2400 * 3); for (let i = 0; i < 2400; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(600 + Math.random() * 300); sp.set([v.x, v.y, v.z], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85 })));
  const sun = new THREE.DirectionalLight(0xfff4e6, 3.4); const hemi = new THREE.HemisphereLight(0x9db8e8, 0x3a3226, 0.55); scene.add(sun, sun.target, hemi);

  // earth: real colour + relief + shiny oceans
  const clamp = (t: THREE.Texture) => { t.wrapT = THREE.ClampToEdgeWrapping; return t; };
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 600, 300), new THREE.MeshStandardMaterial({
    map: clamp(tex('earth_color.jpg', { srgb: true })), normalMap: clamp(tex('earth_normal.jpg')), normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: clamp(tex('earth_rough.jpg')), roughness: 1, metalness: 0, displacementMap: clamp(tex('earth_height.png')), displacementScale: DISP }));
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, alphaMap: tex('earth_clouds_soft.jpg'), transparent: true, opacity: 0.6, depthWrite: false, roughness: 1 });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.03, 128, 64), cloudMat);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.14, 96, 64), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vN; void main(){ float i = pow(max(0.0, 0.7 - dot(vN, vec3(0.0,0.0,1.0))), 3.2); gl_FragColor = vec4(0.32,0.6,1.0,1.0) * i * 1.25; }' }));
  scene.add(earth, clouds, atmo);

  // ---- trip pins
  const pins: { trip: Trip; dir: THREE.Vector3; g: THREE.Group; el: HTMLElement; ring: THREE.Mesh; core: THREE.Mesh; hit: THREE.Mesh; lat: number; lon: number }[] = [];
  trips.forEach((t, i) => {
    const has = t.lat != null && t.lon != null, lat = has ? t.lat! : 2 + (i % 4) * 3, lon = has ? t.lon! : -32 - Math.floor(i / 4) * 6, dir = latLon(lat, lon).normalize();
    const g = new THREE.Group(); g.position.copy(latLon(lat, lon)); g.quaternion.copy(standUp(dir)); scene.add(g);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff6b3d })), stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), new THREE.MeshBasicMaterial({ color: 0xffd7c8 }));
    stem.position.y = 0.25; core.position.y = 0.52;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 40), new THREE.MeshBasicMaterial({ color: 0xff8a5e, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.45; hit.userData.trip = t;
    g.add(stem, core, ring, hit);
    const el = document.createElement('div'); el.className = 'island-label'; el.innerHTML = `${esc(t.name)}<span>${counts.get(t.id) ?? 0} photos${has ? '' : ' · set place in ⋯'}</span>`; const lab = new CSS2DObject(el); lab.position.set(0, 0.95, 0); g.add(lab);
    pins.push({ trip: t, dir, g, el, ring, core, hit, lat, lon });
  });
  heightReady.then(() => pins.forEach((p) => p.g.position.copy(surface(p.lat, p.lon))));

  // ---- famous places: label anchors for all; 3D monuments are loaded lazily when you zoom in close to them
  interface LmPin { lm: Landmark; dir: THREE.Vector3; anchor: THREE.Group; el: HTMLElement; obj?: THREE.Object3D; loading?: boolean; failed?: boolean }
  const lms: LmPin[] = ALL.map((lm) => {
    const dir = latLon(lm.lat, lm.lon).normalize(), anchor = new THREE.Group(); anchor.position.copy(latLon(lm.lat, lm.lon)); anchor.quaternion.copy(standUp(dir)); scene.add(anchor);
    const el = document.createElement('div'); el.className = 'lm-label' + (lm.kind === 'peak' ? ' peak' : ''); el.innerHTML = lm.kind === 'peak' ? `⛰ ${esc(lm.name)}<span>${lm.elev!.toLocaleString()} m</span>` : `${lm.icon ?? (lm.kind === 'waterfall' ? '💧' : lm.kind === 'arch-bridge' ? '🌉' : '🏛')} ${esc(lm.name)}`;
    el.style.opacity = '0'; const lab = new CSS2DObject(el); anchor.add(lab); return { lm, dir, anchor, el };
  });
  heightReady.then(() => lms.forEach((l) => l.anchor.position.copy(surface(l.lm.lat, l.lm.lon))));
  const MAX_MODELS = 10;

  // ---- controls: slower when close; tilt toward the horizon near the ground
  const controls = new OrbitControls(camera, eng.labels.domElement); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false; controls.minDistance = R + 0.015; controls.maxDistance = 70; controls.enableZoom = false; // zoom is altitude-based (below)
  let spin = true; // our own idle spin (OrbitControls' autoRotate leaves damping momentum that keeps sliding the globe after you start zooming)
  const focus = trips.length ? pins[pins.length - 1].dir : new THREE.Vector3(0.6, 0.35, 0.7).normalize(), aspect = eng.renderer.domElement.clientWidth / Math.max(1, eng.renderer.domElement.clientHeight);
  camera.position.copy(focus).multiplyScalar(R * (aspect < 0.8 ? 4.4 : 3.2)); camera.lookAt(0, 0, 0);
  // ---- zoom by ALTITUDE (wheel + pinch), smoothed: each step changes height above ground by the same proportion
  const MIN_ALT = 0.012, MAX_ALT = 60, el = eng.labels.domElement; let zoomAlt = camera.position.length() - R;
  const zoomBy = (f: number) => { if (fly) return; zoomAlt = THREE.MathUtils.clamp(zoomAlt * f, MIN_ALT, MAX_ALT); stopSpin(); };
  const onWheel = (e: WheelEvent) => { e.preventDefault(); const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; zoomBy(Math.exp(THREE.MathUtils.clamp(d, -400, 400) * 0.0016)); };
  const touches = new Map<number, { x: number; y: number }>(); let pinch = 0;
  const onDown = (e: PointerEvent) => { if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
  const onMove = (e: PointerEvent) => { if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) zoomBy(pinch / d); pinch = d; } };
  const onUp = (e: PointerEvent) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = 0; };
  el.addEventListener('wheel', onWheel, { passive: false }); el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
  let resume: number | undefined; const stopSpin = () => { spin = false; clearTimeout(resume); resume = window.setTimeout(() => (spin = camera.position.length() > R * 1.8), 8000); };
  controls.addEventListener('start', stopSpin);
  if (location.search.includes('debug')) (window as unknown as { __noSpin: () => void }).__noSpin = () => { spin = false; clearTimeout(resume); };

  let fly: { t: number; q0: THREE.Quaternion; q1: THREE.Quaternion; d0: number; d1: number; trip?: Trip } | null = null, hovered: typeof pins[number] | null = null, frame = 0;
  let tilted = false; const orbitPos = new THREE.Vector3(), cd = new THREE.Vector3(), look = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), focusDir = new THREE.Vector3();
  const layers: { fine: boolean; p: Patch | null; busy: boolean; asked: number }[] = [{ fine: false, p: null, busy: false, asked: -9 }, { fine: true, p: null, busy: false, asked: -9 }]; let disposed = false;
  if (location.search.includes('debug')) (window as unknown as { __layers: unknown }).__layers = layers;
  if (location.search.includes('debug')) setTimeout(() => ((window as unknown as { __lms: unknown }).__lms = lms));
  const startFly = (dir: THREE.Vector3, d1: number, trip?: Trip) => { controls.enabled = false; spin = false; clearTimeout(resume); fly = { t: 0, q0: new THREE.Quaternion().setFromUnitVectors(Z, camera.position.clone().normalize()), q1: new THREE.Quaternion().setFromUnitVectors(Z, dir), d0: camera.position.length(), d1, trip }; };

  return {
    scene, camera, controls,
    update(dt, t) {
      if (tilted && !fly) camera.position.copy(orbitPos); // undo last frame's tilt offset before anything reads the position
      const dist = camera.position.length(), alt = dist - R; EX = exaggeration(alt); hemi.intensity = 0.55 + 0.6 * (1 - EX); (earth.material as THREE.MeshStandardMaterial).displacementScale = DISP * EX; (earth.material as THREE.MeshStandardMaterial).normalScale.setScalar(0.45 + 0.7 * EX);
      controls.rotateSpeed = THREE.MathUtils.clamp((alt / R) * 0.16, 0.0004, 0.55); // a drag moves the ground about as far as your finger moves
      const near = Math.max(0.004, alt * 0.02); if (Math.abs(camera.near - near) > near * 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
      clouds.rotation.y += dt * 0.004; cloudMat.opacity = 0.6 * smoothstep(R * 0.12, R * 0.6, alt); // clouds thin out as you descend
      if (!fly && spin) camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.09);
      if (!fly) { if (Math.abs(zoomAlt - alt) > 1e-5) camera.position.setLength(R + alt + (zoomAlt - alt) * Math.min(1, dt * 9));
        controls.update(); // never go below the ground (mountains included)
        const s0 = camera.position.clone().normalize(), gl = 90 - THREE.MathUtils.radToDeg(Math.acos(s0.y)), gn = THREE.MathUtils.radToDeg(Math.atan2(s0.z, -s0.x)) - 180, minR = R + ground(gl, ((gn + 540) % 360) - 180) * EX + 0.014;
        if (camera.position.length() < minR) { camera.position.setLength(minR); zoomAlt = Math.max(zoomAlt, minR - R); } }
      if (fly) { fly.t = Math.min(1, fly.t + dt / 1.1); const e = fly.t * fly.t * (3 - 2 * fly.t), d = fly.d0 + (fly.d1 - fly.d0) * e; camera.position.copy(Z).applyQuaternion(fly.q0.clone().slerp(fly.q1, e)).multiplyScalar(d); camera.lookAt(0, 0, 0);
        if (fly.t >= 1) { const tr = fly.trip; fly = null; controls.enabled = true; zoomAlt = camera.position.length() - R; if (tr) onOpen(tr); } }
      // horizon tilt near the surface (applied after OrbitControls has aimed at the centre)
      const tilt = fly ? 0 : smoothstep(R * 0.22, R * 0.02, alt), sub0 = camera.position.clone().normalize(); focusDir.copy(sub0); orbitPos.copy(camera.position); tilted = tilt > 0;
      if (tilted) { // swing the camera back (south) so the spot you zoomed into stays in the middle of the screen
        const north = new THREE.Vector3(0, 1, 0).addScaledVector(sub0, -sub0.y).normalize(), back = alt * 1.25 * tilt, tgt = sub0.clone().multiplyScalar(R + ground(90 - THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(sub0.y, -1, 1))), ((THREE.MathUtils.radToDeg(Math.atan2(sub0.z, -sub0.x)) - 180 + 540) % 360) - 180) * EX);
        camera.position.copy(sub0).multiplyScalar(R + alt * (1 - 0.15 * tilt)).addScaledVector(north, -back); camera.up.copy(sub0); camera.lookAt(tgt); camera.up.set(0, 1, 0); }
      // detail layers (sharp imagery + finer relief) for wherever you're looking: coarse (z8) below ~2,900 km, fine (z9–14, by altitude) below ~450 km
      if (!fly) { const la = 90 - THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(focusDir.y, -1, 1))), lo = ((THREE.MathUtils.radToDeg(Math.atan2(focusDir.z, -focusDir.x)) - 180 + 540) % 360) - 180, coslat = Math.cos(THREE.MathUtils.degToRad(la));
        const wantFine = alt < R * 0.07 ? THREE.MathUtils.clamp(Math.round(Math.log2((156543 * coslat * 1536) / (alt * 637100 * 4))), 9, 14) : 0;
        for (const L of layers) { const z = L.fine ? wantFine : alt < R * 0.45 ? 8 : 0;
          const stale = z && (!L.p || L.p.z !== z || L.p.dir.angleTo(focusDir) * R > L.p.span * 0.22);
          if (stale && !L.busy && t - L.asked > 0.5) { L.busy = true; L.asked = t; detailPatch(la, lo, z).then((np) => { L.busy = false; if (!np || disposed) return; if (L.p) { scene.remove(L.p.mesh); L.p.mesh.geometry.dispose(); const m = L.p.mesh.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); } L.p = np; scene.add(np.mesh); }).catch((e) => { L.busy = false; console.warn("detail layer", z, e); }); }
          if (L.p) { L.p.mesh.visible = !!z || (L.fine ? alt < R * 0.1 : alt < R * 0.6); if (L.p.mesh.visible) L.p.relief(EX); (L.p.mesh.material as THREE.MeshStandardMaterial).normalScale.setScalar(0.6); }
        } }

      { const c = camera.position.clone().normalize(), right = new THREE.Vector3().crossVectors(camera.up, c).normalize(); sun.position.copy(c.multiplyScalar(45)).addScaledVector(right, 38).addScaledVector(camera.up, 30); } // oblique light → relief reads
      camera.getWorldDirection(cd); const sub = focusDir.clone(); // the point on the globe you're looking at
      const pinK = THREE.MathUtils.clamp(alt * 0.09, 0.006, 1);
      if ((frame & 1) === 0) { const at = (la: number, lo: number) => { let h = ground(la, lo), lf = 0.0003; for (const L of layers) if (L.p?.mesh.visible) { lf = Math.max(lf, L.p.lift); const v = L.p.sampleH(la, lo); if (v != null) h = Math.max(h, v); } return latLon(la, lo, R + h * EX + lf + 0.0002); }; // stand on the detailed ground
        pins.forEach((p) => p.g.position.copy(at(p.lat, p.lon))); for (const l of lms) if (l.obj?.visible || l.el.style.opacity === '1') l.anchor.position.copy(at(l.lm.lat, l.lm.lon)); }
      pins.forEach((p) => { const facing = p.dir.dot(sub) > 0.22 - (1 - pinK) * 0.2; p.el.style.opacity = fly ? '0' : facing ? '1' : '0'; p.g.scale.setScalar(pinK); const k = 1 + 0.35 * Math.sin(t * 2.4 + p.dir.x * 5); p.ring.scale.setScalar(k); (p.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 - 0.5 * (k - 0.65); p.core.scale.setScalar(fly && fly.trip ? Math.max(0, 1 - fly.t * 1.6) : p === hovered ? 1.5 : 1); p.ring.visible = !fly; });
      // famous places
      const reach = THREE.MathUtils.clamp(alt / R * 1.05, 0.05, 0.75), showLabels = alt < R * 0.9 && !fly, modelAlt = R * 0.4, size = THREE.MathUtils.clamp(0.0015 + alt * 0.06, 0.0028, 0.2);
      const near3d = alt < modelAlt ? lms.filter((l) => (l.lm.kind === 'model' || l.lm.kind === 'built') && !l.failed && Math.acos(Math.min(1, l.dir.dot(sub))) < reach * 0.8).sort((a, b) => b.dir.dot(sub) - a.dir.dot(sub)).slice(0, MAX_MODELS * 2) : [];
      { // monuments too close together at this zoom take turns: the more prominent one is shown
        const shown: LmPin[] = []; for (const l of [...near3d].sort((a, b) => (b.lm.size ?? 7) - (a.lm.size ?? 7))) if (shown.length < MAX_MODELS && shown.every((o) => o.dir.angleTo(l.dir) * R > size * 1.15)) shown.push(l); near3d.length = 0; near3d.push(...shown); }
      for (const l of lms) {
        const ang = Math.acos(Math.min(1, l.dir.dot(sub))), vis = showLabels && ang < reach; l.el.style.opacity = vis ? '1' : '0';
        const want = near3d.includes(l);
        if (want && !l.obj && !l.loading) { l.loading = true; landmarkObject(l.lm).then((o) => { l.loading = false; if (o) { l.obj = o; l.anchor.add(o); o.userData.lmPin = l; } }).catch(() => { l.loading = false; l.failed = true; }); }
        if (l.obj) { l.obj.visible = want; if (want) l.obj.scale.setScalar(size * Math.min(1.6, (l.lm.size ?? 7) / 7)); }
        const lab = l.anchor.children.find((c) => c instanceof CSS2DObject) as CSS2DObject | undefined; if (lab) lab.position.y = l.obj?.visible ? size * 1.25 : Math.min(0.03, 0.002 + alt * 0.01);
      }
      frame++; if (showLabels && frame % 6 === 0) { // declutter: nearer labels win
        const vis = lms.filter((l) => l.el.style.opacity === '1').sort((a, b) => b.dir.dot(sub) - a.dir.dot(sub)), kept: DOMRect[] = [];
        for (const l of vis) { l.el.style.visibility = 'visible'; const r = l.el.getBoundingClientRect(); if (kept.some((k) => !(r.right < k.left - 4 || r.left > k.right + 4 || r.bottom < k.top - 2 || r.top > k.bottom + 2))) l.el.style.visibility = 'hidden'; else kept.push(r); }
      }
    },
    click(ev) {
      if (fly) return; const h = pick(ev, camera, pins.map((p) => p.hit), eng.labels.domElement);
      if (h) { const tr = h.object.userData.trip as Trip, p = pins.find((x) => x.trip === tr)!; return startFly(p.dir, R * 1.85, tr); }
      const objs = lms.filter((l) => l.obj?.visible).map((l) => l.obj!), m = objs.length ? pick(ev, camera, objs, eng.labels.domElement) : null; // tap a monument → swoop down to it
      if (m) { let o: THREE.Object3D | null = m.object; while (o && !o.userData.lmPin) o = o.parent; if (o) startFly((o.userData.lmPin as LmPin).dir, R + 0.45); }
    },
    hover(ev) { const h = pick(ev, camera, pins.map((p) => p.hit), eng.labels.domElement); hovered = h ? pins.find((x) => x.trip === h.object.userData.trip) ?? null : null; return hovered ? hovered.trip.name : null; },
    dispose() { disposed = true; clearTimeout(resume); el.removeEventListener('wheel', onWheel); el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); pins.forEach((p) => p.el.remove()); lms.forEach((l) => l.el.remove()); disposeScene(scene); },
  };
}
