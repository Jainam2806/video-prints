/** Procedural, textured-by-height low-poly islands. No external assets: everything is generated, so it is free & offline. */
import * as THREE from 'three';
import type { Biome } from './store';

function hash2(x: number, y: number, s: number) { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s: number, oct = 5) { let a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { t += a * vnoise(x * f, y * f, s + i); a *= 0.5; f *= 2; } return t; }
export function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
export function seedFrom(str: string) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

interface BiomeDef { scale: number; rough: number; sand: number; low: number; mid: number; high: number; peak: number; tree: number; trunk: number; density: number; sea: number; sky: number }
export const BIOMES: Record<Biome, BiomeDef> = {
  tropical: { scale: 3.2, rough: 1.6, sand: 0xf0dfa0, low: 0x3f9b3a, mid: 0x2f7d32, high: 0x6b6a52, peak: 0x8d8a78, tree: 0x1f8f45, trunk: 0x7a5a36, density: 260, sea: 0x1aa6c8, sky: 0x9fe3ff },
  alpine:   { scale: 9.0, rough: 2.4, sand: 0x9a9380, low: 0x4f8a45, mid: 0x6d7d5a, high: 0x8b8b88, peak: 0xf4f7fb, tree: 0x1f5b34, trunk: 0x5a4028, density: 220, sea: 0x2b7fa6, sky: 0xbfd8f0 },
  desert:   { scale: 4.5, rough: 1.2, sand: 0xe2b66b, low: 0xd69a4d, mid: 0xc27c3a, high: 0x9c5b2e, peak: 0x7e4626, tree: 0x6f8f3a, trunk: 0x6f8f3a, density: 70, sea: 0x2fa6b5, sky: 0xffe3b0 },
  arctic:   { scale: 6.0, rough: 1.8, sand: 0xdde9f2, low: 0xeaf3fa, mid: 0xffffff, high: 0xcfdbe6, peak: 0xffffff, tree: 0x2d5f55, trunk: 0x4a3a2c, density: 90, sea: 0x3a86a8, sky: 0xdceaf7 },
  forest:   { scale: 5.0, rough: 1.8, sand: 0xc9b98a, low: 0x3d7d34, mid: 0x2b6a2f, high: 0x5b6150, peak: 0x8a8a80, tree: 0x1d5a2a, trunk: 0x5d4128, density: 520, sea: 0x2a8aa0, sky: 0xb7e2c9 },
};

export interface Island { group: THREE.Group; heightAt(x: number, z: number): number; radius: number; def: BiomeDef; terrain: THREE.Mesh }

export function createIsland(biome: Biome, seed: number, radius: number, detail = 110): Island {
  const def = BIOMES[biome], group = new THREE.Group();
  const size = radius * 2.6;
  const heightAt = (x: number, z: number) => {
    const d = Math.hypot(x, z) / radius;
    const warp = fbm(x * 0.08 + 9, z * 0.08 + 3, seed) * 0.35;
    const mask = 1 - THREE.MathUtils.smoothstep(d, 0.3, 1.0 - warp);        // 1 at centre → 0 at the shore
    const n = fbm(x * 0.09 * def.rough * 0.6, z * 0.09 * def.rough * 0.6, seed + 7);
    const ridge = 1 - Math.abs(fbm(x * 0.07, z * 0.07, seed + 21) * 2 - 1);
    const h = mask * (def.scale * (0.35 + n * 1.1 + (biome === 'alpine' ? ridge * 0.9 : 0)));
    return h - (1 - mask) * 7 - 0.35;
  };
  const geo = new THREE.PlaneGeometry(size, size, detail, detail); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  const seaC = new THREE.Color(def.sea).multiplyScalar(0.8), cs = [def.sand, def.low, def.mid, def.high, def.peak].map((x) => new THREE.Color(x));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z);
    pos.setY(i, h);
    const t = h / (def.scale * 1.5), jitter = (hash2(x * 3, z * 3, seed) - 0.5) * 0.06;
    if (h < 0.35) c.copy(cs[0]); else if (t < 0.28) c.lerpColors(cs[0], cs[1], THREE.MathUtils.smoothstep(t, 0.1, 0.28)); else if (t < 0.55) c.lerpColors(cs[1], cs[2], (t - 0.28) / 0.27);
    else if (t < 0.8) c.lerpColors(cs[2], cs[3], (t - 0.55) / 0.25); else c.lerpColors(cs[3], cs[4], Math.min(1, (t - 0.8) / 0.2));
    c.lerp(seaC, 1 - THREE.MathUtils.smoothstep(h, -3.2, -0.1));
    col[i * 3] = c.r + jitter; col[i * 3 + 1] = c.g + jitter; col[i * 3 + 2] = c.b + jitter;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  terrain.receiveShadow = true; terrain.castShadow = true; group.add(terrain);

  // scatter vegetation / boulders
  const r = rng(seed ^ 0x9e3779b9), spots: THREE.Vector3[] = [];
  for (let tries = 0; tries < def.density * 8 && spots.length < def.density; tries++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * radius * 1.0, x = Math.cos(a) * d, z = Math.sin(a) * d, h = heightAt(x, z);
    const lim = biome === 'desert' ? 0.9 : 0.6;
    if (h > 0.5 && h / def.scale < lim) spots.push(new THREE.Vector3(x, h, z));
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  if (biome === 'desert') {
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: def.mid, flatShading: true }), spots.length);
    const cacti = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.16, 0.9, 3, 6), new THREE.MeshStandardMaterial({ color: def.tree, flatShading: true }), spots.length);
    spots.forEach((p, i) => { const k = 0.4 + r() * 0.9;
      m.compose(p.clone().add(new THREE.Vector3(0, 0.15 * k, 0)), q.setFromEuler(new THREE.Euler(r(), r() * 6, r())), s.set(k, k * 0.7, k)); rocks.setMatrixAt(i, i % 3 ? m : new THREE.Matrix4().makeScale(0, 0, 0));
      m.compose(p.clone().add(new THREE.Vector3(0.4, 0.5, 0.2)), q.identity(), s.set(1, 0.8 + r() * 0.8, 1)); cacti.setMatrixAt(i, i % 3 === 0 ? m : new THREE.Matrix4().makeScale(0, 0, 0)); });
    rocks.castShadow = cacti.castShadow = true; group.add(rocks, cacti);
  } else {
    const fol = new THREE.InstancedMesh(new THREE.ConeGeometry(0.55, 1.5, 7), new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true }), spots.length);
    const trk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 0.6, 5), new THREE.MeshStandardMaterial({ color: def.trunk }), spots.length);
    spots.forEach((p, i) => { const k = 0.7 + r() * 0.9, tint = new THREE.Color(def.tree).offsetHSL((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.1);
      m.compose(p.clone().add(new THREE.Vector3(0, 0.3 * k + 0.75 * k, 0)), q.setFromEuler(new THREE.Euler(0, r() * 6, 0)), s.set(k, k, k)); fol.setMatrixAt(i, m); fol.setColorAt(i, tint);
      m.compose(p.clone().add(new THREE.Vector3(0, 0.3 * k, 0)), q.identity(), s.set(k, k, k)); trk.setMatrixAt(i, m); });
    fol.castShadow = trk.castShadow = true; group.add(fol, trk);
  }
  return { group, heightAt, radius, def, terrain };
}

export function createWater(size: number, color: number, seg = 80) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const base = Float32Array.from(g.attributes.position.array);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.93, roughness: 0.18, metalness: 0.15, flatShading: true }));
  mesh.receiveShadow = true;
  const update = (t: number) => {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const x = base[i * 3], z = base[i * 3 + 2]; p.setY(i, Math.sin(x * 0.35 + t * 1.2) * 0.08 + Math.cos(z * 0.3 + t * 0.9) * 0.08); }
    p.needsUpdate = true; g.computeVertexNormals();
  };
  return { mesh, update };
}

export function createClouds(count: number, spread: number, seed = 5, y = 14) {
  const r = rng(seed), group = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.92 });
  for (let i = 0; i < count; i++) {
    const c = new THREE.Group();
    for (let j = 0; j < 4 + Math.floor(r() * 4); j++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 + r() * 1.4, 0), mat); b.position.set(j * 1.6 - 3, r() * 0.8, (r() - 0.5) * 2); b.scale.y = 0.6; c.add(b); }
    c.position.set((r() - 0.5) * spread, y + r() * 8, (r() - 0.5) * spread); group.add(c);
  }
  const update = (dt: number) => group.children.forEach((c) => { c.position.x += dt * 0.6; if (c.position.x > spread / 2) c.position.x = -spread / 2; });
  return { group, update };
}
