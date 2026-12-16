/** A trip: its real place on Earth (satellite imagery draped on real elevation) in a physically-lit sky and ocean, with your photos standing on it. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { type Engine, type View, pick, tex, asset, addClouds, disposeScene } from './engine';
import { getTerrainData, type TerrainData } from './geo';
import { rng, seedFrom } from './noise';
import { inWindow, placeLandmark, type Placed } from './landmarks';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Trip, Memory } from './store';

export const SIZE = 100, FLOOR = -1.6;
export function buildTerrain(d: TerrainData) {
  const { n, km, heights } = d, unit = SIZE / (km * 1000);
  let peak = 0; for (const h of heights) if (h > peak) peak = h;
  const raw = peak * unit, peakUnits = d.real ? Math.min(13, Math.max(0.6, raw * 2.2)) : Math.min(12, Math.max(6.5, raw * 2.4)), ex = Math.min(40, peakUnits / Math.max(raw, 1e-6));
  const ys = new Float32Array(n * n);
  for (let i = 0; i < ys.length; i++) { const h = heights[i]; ys[i] = h >= 0 ? h * unit * ex + 0.16 * Math.min(1, h / 4) : Math.max(h * unit * Math.min(ex, 3) * 0.6, FLOOR); }
  const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; pos[k * 3] = (i / (n - 1) - 0.5) * SIZE; pos[k * 3 + 1] = ys[k]; pos[k * 3 + 2] = (j / (n - 1) - 0.5) * SIZE; uv[k * 2] = i / (n - 1); uv[k * 2 + 1] = 1 - j / (n - 1); }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, e = c + 1; idx.push(a, c, b, b, c, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const heightAt = (x: number, z: number) => { const fx = Math.min(n - 1.001, Math.max(0, (x / SIZE + 0.5) * (n - 1))), fz = Math.min(n - 1.001, Math.max(0, (z / SIZE + 0.5) * (n - 1))), i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    return (ys[j * n + i] * (1 - tx) + ys[j * n + i + 1] * tx) * (1 - tz) + (ys[(j + 1) * n + i] * (1 - tx) + ys[(j + 1) * n + i + 1] * tx) * tz; };
  return { geometry: g, heightAt, ex, peakUnits };
}

export async function createTripView(eng: Engine, trip: Trip, mems: Memory[], onOpen: (m: Memory) => void): Promise<View> {
  const data = await getTerrainData(trip), scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 6000), renderer = eng.renderer; renderer.toneMappingExposure = 0.55;

  // --- physically based sky + image-based lighting from it
  const sky = new Sky(); sky.scale.setScalar(4500); const su = sky.material.uniforms; su.turbidity.value = 2.2; su.rayleigh.value = 2.4; su.mieCoefficient.value = 0.003; su.mieDirectionalG.value = 0.8;
  const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 34), THREE.MathUtils.degToRad(150)); su.sunPosition.value.copy(sun); scene.add(sky);
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(); envScene.add(sky.clone()); const envRT = pm.fromScene(envScene); scene.environment = envRT.texture; scene.environmentIntensity = 0.55; scene.fog = new THREE.FogExp2(0x9fc6ea, 0.0011);
  const dir = new THREE.DirectionalLight(0xfff0dc, 3.3); dir.position.copy(sun).multiplyScalar(160); dir.castShadow = true; dir.shadow.mapSize.set(2048, 2048);
  const sc = dir.shadow.camera; sc.left = sc.bottom = -62; sc.right = sc.top = 62; sc.near = 20; sc.far = 400; dir.shadow.bias = -0.0004; dir.shadow.normalBias = 0.35; scene.add(dir);

  // --- terrain: real satellite colour on real elevation, + fine rock detail normal for close-ups
  const { geometry, heightAt } = buildTerrain(data), satTex = new THREE.CanvasTexture(data.sat); satTex.colorSpace = THREE.SRGBColorSpace; satTex.anisotropy = 8;
  const detail = tex('Rock020_512_Normal.jpg', { repeat: 22 });
  const terrain = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: satTex, color: new THREE.Color(1.45, 1.45, 1.45), roughness: 0.93, metalness: 0, normalMap: detail, normalScale: new THREE.Vector2(0.55, 0.55) }));
  terrain.receiveShadow = true; terrain.castShadow = true; scene.add(terrain);

  // --- ocean: reflective animated water that lets the sea floor / reefs show through near the coast
  const water = new Water(new THREE.PlaneGeometry(6000, 6000), { textureWidth: 512, textureHeight: 512, waterNormals: tex('waternormals.jpg'), sunDirection: sun.clone(), sunColor: 0xfff4e0, waterColor: 0x0d6a86, distortionScale: 2.6, fog: true, alpha: 0.78 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: new THREE.Color('rgb(16,92,112)').multiplyScalar(1.45), roughness: 0.93, metalness: 0 })); floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR - 0.02; scene.add(floor); // uniform seabed: hides the edge of the terrain tile
  const wm = water.material as THREE.ShaderMaterial; // deeper, bluer ocean: tint what the water mirrors instead of a washed-out pale sky
  wm.fragmentShader = wm.fragmentShader.replace('vec3( 0.1 ) + reflectionSample * 0.9 + reflectionSample * specularLight', 'vec3( 0.01, 0.07, 0.10 ) + reflectionSample * vec3( 0.5, 0.78, 1.0 ) * 0.9 + reflectionSample * specularLight');
  water.rotation.x = -Math.PI / 2; water.position.y = 0.04; (water.material as THREE.ShaderMaterial).transparent = true; scene.add(water);

  // --- where to put the photos: land spots around the land's centre of mass
  let cx = 0, cz = 0, cnt = 0; for (let j = 0; j < data.n; j += 4) for (let i = 0; i < data.n; i += 4) { const x = (i / (data.n - 1) - 0.5) * SIZE, z = (j / (data.n - 1) - 0.5) * SIZE; if (heightAt(x, z) > 0.4 && Math.hypot(x, z) < 38) { cx += x; cz += z; cnt++; } }
  if (cnt) { cx /= cnt; cz /= cnt; } else { cx = cz = 0; }
  const lmItems = data.real && data.lat != null && data.lon != null ? inWindow(data.lat, data.lon, SIZE) : [], placed: Placed[] = [];
  let disposed = false, frame = 0;
  for (const it of lmItems) placeLandmark(it, heightAt).then((p) => { if (!p || disposed) return; scene.add(p.root); placed.push(p); }).catch((e) => console.warn('landmark', it.lm.name, e));
  if (lmItems.length) { const main = lmItems.reduce((a, b) => (Math.hypot(a.x, a.z) <= Math.hypot(b.x, b.z) ? a : b)); cx = main.x; cz = main.z; }
  const nearLm = (x: number, z: number) => lmItems.some((l) => Math.hypot(l.x - x, l.z - z) < 8 || (z > l.z && z < l.z + 30 && Math.abs(x - l.x) < 7)); // keep photos off the landmark and out of the line of sight to it
  const spots: THREE.Vector3[] = [], slope = (x: number, z: number) => Math.hypot(heightAt(x + 1, z) - heightAt(x - 1, z), heightAt(x, z + 1) - heightAt(x, z - 1)) / 2;
  for (let k = 0; k < 2500 && spots.length < Math.max(1, mems.length); k++) {
    const a = k * 2.39996, r = 3.0 * Math.sqrt(k + 1), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (Math.abs(x) > 40 || Math.abs(z) > 40) continue; const y = heightAt(x, z);
    if (y > 0.5 && slope(x, z) < 0.9 && !nearLm(x, z) && spots.every((p) => Math.hypot(p.x - x, p.z - z) > 4.6)) spots.push(new THREE.Vector3(x, y, z));
  }
  while (spots.length < mems.length) spots.push(new THREE.Vector3(cx + (spots.length % 5) * 3.6 - 7, 1, cz + Math.floor(spots.length / 5) * 3.6));

  const pins: THREE.Group[] = [], urls: string[] = [], texLoader = new THREE.TextureLoader();
  const post = new THREE.CylinderGeometry(0.05, 0.07, 1, 8), postMat = new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.8, roughness: 0.35 });
  const paper = new THREE.MeshPhysicalMaterial({ color: 0xfaf7f0, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.35 });
  mems.forEach((m, i) => {
    const g = new THREE.Group(), p = spots[i], url = URL.createObjectURL(m.thumb); urls.push(url);
    const fig = new THREE.Group(), card = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.07), paper); card.castShadow = true;
    const photo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false })); photo.position.z = 0.045;
    const back = photo.clone(); back.position.z = -0.045; back.rotation.y = Math.PI;
    const fit = (w: number, h: number) => { const a = w / h, H = a >= 1 ? 1.9 : 2.5, W = H * a; card.scale.set(W + 0.28, H + 0.28, 1); photo.scale.set(W, H, 1); back.scale.set(W, H, 1); };
    fit(4, 3); (photo.material as THREE.MeshBasicMaterial).map = texLoader.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; fit(t.image.width, t.image.height); (photo.material as THREE.MeshBasicMaterial).needsUpdate = true; });
    back.material = photo.material; fig.add(card, photo, back);
    if (m.videoUrl || m.videoBlob) { const b = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 3), new THREE.MeshBasicMaterial({ color: 0xff5a36 })); b.rotation.z = -Math.PI / 2; b.position.set(0.62, -0.72, 0.1); fig.add(b); }
    const stem = new THREE.Mesh(post, postMat); stem.scale.y = 2.7; stem.position.y = 1.35; stem.castShadow = true; fig.position.y = 3.5;
    g.add(fig, stem); g.position.copy(p); g.userData = { mem: m, phase: i * 1.7 }; scene.add(g); pins.push(g);
  });

  // --- life: soft clouds and a few storks wheeling over the land
  const clouds = addClouds(scene, 16, 70, 260, 26, 55), mixers: THREE.AnimationMixer[] = [], birds: { o: THREE.Object3D; r: number; a: number; s: number; y: number }[] = [];
  new GLTFLoader().load(asset('Stork.glb'), (gltf) => {
    const box = new THREE.Box3().setFromObject(gltf.scene), k = 2.6 / Math.max(box.getSize(new THREE.Vector3()).x, 0.001), rnd = rng(seedFrom(trip.id));
    for (let i = 0; i < 4; i++) { const o = SkeletonUtils.clone(gltf.scene); o.scale.setScalar(k); o.traverse((c) => { c.castShadow = true; }); const mx = new THREE.AnimationMixer(o); mx.clipAction(gltf.animations[0]).play().time = rnd() * 2; mixers.push(mx); scene.add(o); birds.push({ o, r: 14 + rnd() * 22, a: rnd() * 6.28, s: 0.14 + rnd() * 0.1, y: 12 + rnd() * 8 }); }
  });

  const far = (() => { const a = eng.renderer.domElement.clientWidth / Math.max(1, eng.renderer.domElement.clientHeight); return 1 + Math.max(0, 1 / a - 1) * 0.55; })();
  const controls = new OrbitControls(camera, eng.labels.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.485; controls.minDistance = 8; controls.maxDistance = 150 * far;
  controls.target.set(cx, 1.5, cz); const zoom = lmItems.length ? 0.62 : 1; camera.position.set(cx + 8 * zoom, 27 * far * zoom, cz + 66 * far * zoom); controls.update();
  let hot: THREE.Group | null = null; const meshes = () => pins.flatMap((p) => p.children);
  let focus: { t: number; t0: THREE.Vector3; t1: THREE.Vector3; p0: THREE.Vector3; p1: THREE.Vector3 } | null = null;
  const lmPick = (ev: PointerEvent) => { const all = placed.flatMap((p) => p.pickables); const h = all.length ? pick(ev, camera, all, eng.labels.domElement) : null; if (!h) return null; let o: THREE.Object3D | null = h.object; while (o && !placed.some((p) => p.root === o)) o = o.parent; return placed.find((p) => p.root === o) ?? null; };
  return {
    scene, camera, controls,
    update(dt, t) {
      placed.forEach((p) => p.update?.(dt, t));
      if ((frame = (frame + 1) % 8) === 0 && placed.length > 1) { // hide labels that would overlap a nearer one
        const labs = placed.map((p) => { let el: HTMLElement | null = null; p.root.traverse((o) => { if (o instanceof CSS2DObject) el = o.element; }); return { el: el as HTMLElement | null, d: p.root.position.distanceTo(camera.position) }; }).filter((l) => l.el).sort((a, b) => a.d - b.d), kept: DOMRect[] = [];
        for (const l of labs) { l.el!.style.visibility = 'visible'; const r = l.el!.getBoundingClientRect(); if (kept.some((k) => !(r.right < k.left - 4 || r.left > k.right + 4 || r.bottom < k.top - 2 || r.top > k.bottom + 2))) l.el!.style.visibility = 'hidden'; else kept.push(r); }
      }
      if (focus) { focus.t = Math.min(1, focus.t + dt / 1.2); const e = focus.t * focus.t * (3 - 2 * focus.t); controls.target.lerpVectors(focus.t0, focus.t1, e); camera.position.lerpVectors(focus.p0, focus.p1, e); if (focus.t >= 1) focus = null; }
      (water.material as THREE.ShaderMaterial).uniforms['time'].value += dt * 0.45; controls.update(); clouds.update(dt); mixers.forEach((m) => m.update(dt));
      birds.forEach((b) => { b.a += dt * b.s; b.o.position.set(cx + Math.cos(b.a) * b.r, b.y + Math.sin(b.a * 3) * 0.8, cz + Math.sin(b.a) * b.r); b.o.rotation.y = -b.a; });
      pins.forEach((p) => { const fig = p.children[0]; fig.position.y = 3.5 + Math.sin(t * 1.4 + p.userData.phase) * 0.08; fig.lookAt(camera.position.x, fig.getWorldPosition(new THREE.Vector3()).y, camera.position.z); fig.scale.lerp(new THREE.Vector3().setScalar(p === hot ? 1.3 : 1), 0.2); });
    },
    click(ev) {
      const h = pick(ev, camera, meshes(), eng.labels.domElement); if (h) { let o: THREE.Object3D | null = h.object; while (o && !o.userData.mem) o = o.parent; if (o) return onOpen(o.userData.mem); }
      const lm = lmPick(ev); if (lm) { const t1 = lm.root.position.clone().add(new THREE.Vector3(0, 2, 0)), dirv = camera.position.clone().sub(controls.target).normalize(); focus = { t: 0, t0: controls.target.clone(), t1, p0: camera.position.clone(), p1: t1.clone().addScaledVector(dirv, 16) }; }
    },
    hover(ev) { const h = pick(ev, camera, meshes(), eng.labels.domElement); let o: THREE.Object3D | null = h?.object ?? null; while (o && !o.userData.mem) o = o.parent; hot = (o as THREE.Group) ?? null; if (hot) return (hot.userData.mem as Memory).title; return lmPick(ev)?.name ?? null; },
    dispose() { disposed = true; scene.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); }); urls.forEach(URL.revokeObjectURL); envRT.dispose(); pm.dispose(); disposeScene(scene); },
  };
}
