import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { createIsland, createWater, createClouds, seedFrom, rng, BIOMES, type Island } from './terrain';
import type { Trip, Memory } from './store';

export interface Engine { renderer: THREE.WebGLRenderer; labels: CSS2DRenderer; clock: THREE.Clock }
export interface View { scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; update(dt: number, t: number): void; click(ev: PointerEvent): void; hover(ev: PointerEvent): string | null; dispose(): void }

export function createEngine(host: HTMLElement): Engine {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer(); labels.domElement.className = 'labels'; host.appendChild(labels.domElement);
  const resize = () => { renderer.setSize(host.clientWidth, host.clientHeight); labels.setSize(host.clientWidth, host.clientHeight); };
  addEventListener('resize', resize); resize();
  return { renderer, labels, clock: new THREE.Clock() };
}

function baseScene(sky: number, fogNear: number, fogFar: number) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(sky); scene.fog = new THREE.Fog(sky, fogNear, fogFar);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a6a58, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d0, 2.6); sun.position.set(60, 90, 40); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = sc.bottom = -80; sc.right = sc.top = 80; sc.far = 300; sc.updateProjectionMatrix();
  scene.add(sun); return { scene, sun };
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(ev: PointerEvent, cam: THREE.Camera, targets: THREE.Object3D[], el: HTMLElement) {
  const r = el.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, cam); return ray.intersectObjects(targets, true)[0];
}

/** World: every trip is an island placed on a map of the ocean (real lat/lon when known). */
export function createWorld(eng: Engine, trips: Trip[], counts: Map<string, number>, onOpen: (t: Trip) => void): View {
  const { scene } = baseScene(0xa9dcf0, 120, 520);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1500);
  const water = createWater(1400, 0x1aa6c8, 90); water.mesh.position.y = 0; scene.add(water.mesh);
  const grid = new THREE.GridHelper(1400, 70, 0xffffff, 0xffffff); (grid.material as THREE.Material).opacity = 0.12; (grid.material as THREE.Material).transparent = true; grid.position.y = 0.05; scene.add(grid);
  const clouds = createClouds(14, 260); scene.add(clouds.group);

  // placement: lat/lon → map plane, spiral fallback, then relax overlaps
  const R = 12, pts = trips.map((t, i) => t.lat != null && t.lon != null ? new THREE.Vector2(t.lon * 1.1, -t.lat * 1.6) : new THREE.Vector2(Math.cos(i * 2.4) * (22 + 20 * Math.sqrt(i)), Math.sin(i * 2.4) * (22 + 20 * Math.sqrt(i))));
  for (let it = 0; it < 80; it++) for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
    const d = pts[a].distanceTo(pts[b]); if (d < R * 2.6) { const push = pts[b].clone().sub(pts[a]); if (!push.length()) push.set(1, 0); push.setLength((R * 2.6 - d) / 2); pts[b].add(push); pts[a].sub(push); }
  }
  const islands: { trip: Trip; isl: Island }[] = [];
  trips.forEach((t, i) => {
    const isl = createIsland(t.biome, seedFrom(t.id), R, 70); isl.group.position.set(pts[i].x, 0, pts[i].y);
    isl.group.userData.trip = t; scene.add(isl.group); islands.push({ trip: t, isl });
    const el = document.createElement('div'); el.className = 'island-label';
    el.innerHTML = `${esc(t.name)}<span>${counts.get(t.id) ?? 0} photos</span>`;
    const lab = new CSS2DObject(el); lab.position.set(0, BIOMES[t.biome].scale + 3, 0); isl.group.add(lab);
  });
  const box = new THREE.Box3(); pts.forEach((p) => box.expandByPoint(new THREE.Vector3(p.x, 0, p.y)));
  const c = box.getCenter(new THREE.Vector3()), span = Math.max(30, box.getSize(new THREE.Vector3()).length());
  const controls = new OrbitControls(camera, eng.labels.domElement); controls.target.copy(c); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.47; controls.minDistance = 15; controls.maxDistance = 450;
  const asp = eng.renderer.domElement.clientWidth / Math.max(1, eng.renderer.domElement.clientHeight), far = 1 + Math.max(0, 1 / asp - 1) * 0.5;
  camera.position.set(c.x + span * 0.35 * far, Math.max(40, span * 0.65) * far, c.z + span * 0.9 * far);
  let hovered: THREE.Group | null = null;
  return {
    scene, camera, controls,
    update(dt, t) { water.update(t); clouds.update(dt); controls.update(); islands.forEach(({ isl }) => { isl.group.scale.lerp(new THREE.Vector3().setScalar(isl.group === hovered ? 1.07 : 1), 0.15); }); },
    click(ev) { const h = pick(ev, camera, islands.map((i) => i.isl.terrain), eng.labels.domElement); if (h) onOpen(h.object.parent!.userData.trip); },
    hover(ev) { const h = pick(ev, camera, islands.map((i) => i.isl.terrain), eng.labels.domElement); hovered = (h?.object.parent as THREE.Group) ?? null; return hovered ? (hovered.userData.trip as Trip).name : null; },
    dispose() { scene.traverse((o) => { (o as THREE.Mesh).geometry?.dispose?.(); if (o instanceof CSS2DObject) o.element.remove(); }); },
  };
}

/** Trip: one big island; each photo-video pair stands on it as a polaroid pin you can walk (orbit) around. */
export function createTripView(eng: Engine, trip: Trip, mems: Memory[], onOpen: (m: Memory) => void): View {
  const def = BIOMES[trip.biome], { scene } = baseScene(def.sky, 60, 260);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.3, 800);
  const R = 24, isl = createIsland(trip.biome, seedFrom(trip.id), R, 150); scene.add(isl.group);
  const water = createWater(700, def.sea, 100); scene.add(water.mesh); const clouds = createClouds(10, 160, seedFrom(trip.id), 42); scene.add(clouds.group);

  const pins: THREE.Group[] = [], urls: string[] = [], r = rng(seedFrom(trip.id + 'pins'));
  const post = new THREE.CylinderGeometry(0.05, 0.05, 1, 6), frameGeo = new THREE.BoxGeometry(1.5, 1.2, 0.06);
  const placed: THREE.Vector2[] = [];
  mems.forEach((m, i) => {
    // phyllotaxis spiral, then nudge to land (height > 0.8) and away from other pins
    let x = 0, z = 0, h = 0;
    for (let k = 0; k < 60; k++) {
      const idx = i + k * 3, a = idx * 2.39996, d = Math.sqrt(idx + 1.5) * R * 0.19;
      x = Math.cos(a) * d; z = Math.sin(a) * d; h = isl.heightAt(x, z);
      if (h > 0.8 && placed.every((p) => p.distanceTo(new THREE.Vector2(x, z)) > 2.1)) break;
    }
    placed.push(new THREE.Vector2(x, z));
    const g = new THREE.Group(), tex = new THREE.TextureLoader(); const url = URL.createObjectURL(m.thumb); urls.push(url);
    const photo = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.98), new THREE.MeshBasicMaterial({ map: tex.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; }) }));
    photo.position.set(0, 0.05, 0.04);
    const frame = new THREE.Mesh(frameGeo, new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.6 })); frame.castShadow = true;
    const back = photo.clone(); back.position.z = -0.04; back.rotation.y = Math.PI;
    const stem = new THREE.Mesh(post, new THREE.MeshStandardMaterial({ color: 0x5a4028 })); stem.scale.y = 2.4; stem.position.y = -1.9;
    const fig = new THREE.Group(); fig.add(frame, photo, back); fig.position.y = 1.0; fig.scale.setScalar(1.7); g.add(fig, stem);
    // a little video "play" badge
    if (m.videoUrl || m.videoBlob) { const badge = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 3), new THREE.MeshBasicMaterial({ color: 0xff4d4d })); badge.rotation.z = -Math.PI / 2; badge.position.set(0.5, -0.38, 0.09); fig.add(badge); }
    g.position.set(x, h + 2.4, z); g.userData = { mem: m, phase: r() * 6 }; scene.add(g); pins.push(g);
  });
  const controls = new OrbitControls(camera, eng.labels.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 6; controls.maxDistance = 90;
  controls.target.set(0, def.scale * 0.4, 0); const asp = eng.renderer.domElement.clientWidth / Math.max(1, eng.renderer.domElement.clientHeight), far = 1 + Math.max(0, 1 / asp - 1) * 0.6;
  camera.position.set(0, 22 * far, 38 * far); controls.maxDistance = 90 * far;
  let hot: THREE.Group | null = null;
  const meshes = () => pins.flatMap((p) => p.children);
  return {
    scene, camera, controls,
    update(dt, t) {
      water.update(t); clouds.update(dt); controls.update();
      pins.forEach((p) => { const fig = p.children[0]; fig.position.y = 1.0 + Math.sin(t * 1.5 + p.userData.phase) * 0.06; fig.lookAt(camera.position.x, fig.getWorldPosition(new THREE.Vector3()).y, camera.position.z); fig.scale.lerp(new THREE.Vector3().setScalar(p === hot ? 2.3 : 1.7), 0.2); });
    },
    click(ev) { const h = pick(ev, camera, meshes(), eng.labels.domElement); if (h) { let o: THREE.Object3D | null = h.object; while (o && !o.userData.mem) o = o.parent; if (o) onOpen(o.userData.mem); } },
    hover(ev) { const h = pick(ev, camera, meshes(), eng.labels.domElement); let o: THREE.Object3D | null = h?.object ?? null; while (o && !o.userData.mem) o = o.parent; hot = (o as THREE.Group) ?? null; return hot ? (hot.userData.mem as Memory).title : null; },
    dispose() { urls.forEach(URL.revokeObjectURL); },
  };
}
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
