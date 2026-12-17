/**
 * Terrain for a trip: REAL elevation (AWS Terrain Tiles / Terrarium) + REAL satellite imagery (Sentinel-2 cloudless)
 * around the trip's location, blended into the sea at the edges so every trip is an island in the ocean.
 * Falls back to a procedurally generated island (same data shape) when offline or the place is unknown.
 */
import type { Biome, Trip } from './store';
import { getTerrain, saveTerrain } from './store';
import { fbm, seedFrom, smoothstep, lerp } from './noise';

export const N = 257;               // height grid resolution (N x N vertices)
export const SEA_RGB: [number, number, number] = [16, 92, 112];
export const DEM = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
export const SAT = (z: number, x: number, y: number) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`;

export interface TerrainData { n: number; km: number; heights: Float32Array; sat: HTMLCanvasElement; real: boolean; lat?: number; lon?: number }

export function project(lat: number, lon: number, z: number) {
  const n = 2 ** z, s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}
const img = (url: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('tile ' + url)); i.src = url; });
const canvas = (w: number, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** Rounded-square falloff: 0 in the interior → 1 at the border (used to sink the edges into the sea). */
export const edge = (u: number, v: number) => { const x = Math.abs(u * 2 - 1), y = Math.abs(v * 2 - 1), r = Math.pow(x ** 4 + y ** 4, 0.25); return smoothstep(0.5, 0.95, r); };

/** Fetch a window of tiles (z) centred on a lat/lon and composite into one canvas of `win` px. */
export async function mosaic(src: (z: number, x: number, y: number) => string, z: number, lat: number, lon: number, win: number) {
  const c = project(lat, lon, z), px = c.x * 256, py = c.y * 256, x0 = px - win / 2, y0 = py - win / 2;
  const cv = canvas(win), g = cv.getContext('2d', { willReadFrequently: true })!, jobs: Promise<boolean>[] = [];
  g.fillStyle = `rgb(${SEA_RGB})`; g.fillRect(0, 0, win, win);
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + win - 1) / 256); ty++) for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + win - 1) / 256); tx++)
    jobs.push(img(src(z, ((tx % 2 ** z) + 2 ** z) % 2 ** z, ty)).then((im) => { g.drawImage(im, Math.round(tx * 256 - x0), Math.round(ty * 256 - y0)); return true; }, () => false));
  const ok = (await Promise.all(jobs)).filter(Boolean).length;
  return { cv, ok, total: jobs.length, mpp: (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z };
}

export async function fetchRealTerrain(lat: number, lon: number): Promise<TerrainData | null> {
  const [dem, sat] = await Promise.all([mosaic(DEM, 10, lat, lon, 512), mosaic(SAT, 11, lat, lon, 1024)]);
  if (dem.ok < dem.total) return null;                       // elevation is essential; imagery can degrade
  const px = dem.cv.getContext('2d')!.getImageData(0, 0, 512, 512).data, raw = new Float32Array(512 * 512);
  for (let i = 0; i < raw.length; i++) raw[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  // Reclaimed / low-lying land (e.g. South Mumbai) can sit at or below 0 m in the elevation data: if the satellite image says "land", keep it dry.
  if (sat.ok) { const sp = sat.cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, 1024, 1024).data;
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const k = y * 512 + x, h = raw[k]; if (h > 3 || h < -6) continue; const i = ((y * 2) * 1024 + x * 2) * 4, r = sp[i], g = sp[i + 1], b = sp[i + 2], lum = 0.3 * r + 0.59 * g + 0.11 * b;
      const water = lum < 48 || (b > r + 6 && b >= g - 10 && lum < 125); if (!water) raw[k] = Math.max(h, 3); } }
  const heights = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const fx = (i / (N - 1)) * 510, fy = (j / (N - 1)) * 510, x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y;
    const h = lerp(lerp(raw[y * 512 + x], raw[y * 512 + x + 1], tx), lerp(raw[(y + 1) * 512 + x], raw[(y + 1) * 512 + x + 1], tx), ty);
    heights[j * N + i] = lerp(h, -600, edge(i / (N - 1), j / (N - 1)));   // sink the border into the sea
  }
  const sc = sat.cv, sg = sc.getContext('2d', { willReadFrequently: true })!;
  if (sat.ok === 0) return null;
  const d = sg.getImageData(0, 0, 1024, 1024), a = d.data;
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) { // blend imagery into sea colour toward the border
    const i = (y * 1024 + x) * 4, lum = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2];
    if (lum < 75 && a[i + 2] >= a[i] && raw[(y >> 1) * 512 + (x >> 1)] <= 0) { const k = smoothstep(75, 28, lum) * 0.9; a[i] = lerp(a[i], 18, k); a[i + 1] = lerp(a[i + 1], 84, k); a[i + 2] = lerp(a[i + 2], 108, k); } // open sea is near-black in raw imagery → deep teal
    const m = edge(x / 1023, y / 1023) * 1.15; if (m <= 0) continue; const t = Math.min(1, m);
    a[i] = lerp(a[i], SEA_RGB[0], t); a[i + 1] = lerp(a[i + 1], SEA_RGB[1], t); a[i + 2] = lerp(a[i + 2], SEA_RGB[2], t);
  }
  sg.putImageData(d, 0, 0);
  return { n: N, km: (512 * dem.mpp) / 1000, heights, sat: sc, real: true, lat, lon };
}

// ---------------------------------------------------------------------------------------- procedural fallback
const PAL: Record<Biome, { sand: number[]; low: number[]; mid: number[]; rock: number[]; snow: number; relief: number }> = {
  tropical: { sand: [236, 222, 170], low: [58, 132, 58], mid: [34, 98, 44], rock: [110, 104, 90], snow: 9e9, relief: 500 },
  alpine: { sand: [150, 142, 125], low: [86, 128, 70], mid: [70, 100, 62], rock: [128, 124, 118], snow: 1500, relief: 3000 },
  desert: { sand: [226, 190, 130], low: [208, 160, 100], mid: [186, 132, 80], rock: [150, 100, 70], snow: 9e9, relief: 900 },
  arctic: { sand: [214, 224, 232], low: [226, 236, 244], mid: [240, 246, 250], rock: [160, 170, 178], snow: 100, relief: 1400 },
  forest: { sand: [200, 186, 140], low: [60, 118, 52], mid: [34, 86, 42], rock: [96, 92, 84], snow: 9e9, relief: 800 },
};
export function proceduralTerrain(biome: Biome, seedStr: string): TerrainData {
  const seed = seedFrom(seedStr) % 1000, P = PAL[biome], heights = new Float32Array(N * N), km = 40;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / (N - 1), v = j / (N - 1), x = (u - 0.5) * 2, z = (v - 0.5) * 2, d = Math.hypot(x, z) / 0.82;
    const warp = fbm(u * 3 + 9, v * 3 + 3, seed) * 0.35, mask = 1 - smoothstep(0.25, 1 - warp, d);
    const n = fbm(u * 6, v * 6, seed + 7), ridge = 1 - Math.abs(fbm(u * 5, v * 5, seed + 21) * 2 - 1);
    heights[j * N + i] = mask * P.relief * (0.18 + n * 0.9 + (biome === 'alpine' ? ridge * 0.8 : 0.25 * ridge)) - (1 - mask) * 90 - 8;
  }
  const S = 768, cv = canvas(S), g = cv.getContext('2d')!, im = g.createImageData(S, S), D = im.data;
  const H = (fx: number, fy: number) => { const x = Math.min(N - 2, Math.max(0, fx * (N - 1))), y = Math.min(N - 2, Math.max(0, fy * (N - 1))), xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi; return lerp(lerp(heights[yi * N + xi], heights[yi * N + xi + 1], tx), lerp(heights[(yi + 1) * N + xi], heights[(yi + 1) * N + xi + 1], tx), ty); };
  const mpp = (km * 1000) / S;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = x / (S - 1), fy = y / (S - 1), h = H(fx, fy), sl = Math.hypot(H(fx + 1 / S, fy) - H(fx - 1 / S, fy), H(fx, fy + 1 / S) - H(fx, fy - 1 / S)) / (2 * mpp * 2);
    const n1 = fbm(fx * 90, fy * 90, seed + 3), n2 = fbm(fx * 14, fy * 14, seed + 5); let c: number[];
    if (h < 0) { const t = smoothstep(0, 70, -h); c = [lerp(70, SEA_RGB[0], t), lerp(190, SEA_RGB[1], t), lerp(190, SEA_RGB[2], t)]; }
    else if (h < 7 + n2 * 4) c = P.sand;
    else { const patch = fbm(fx * 9 + 5, fy * 9, seed + 11), veg = smoothstep(0.42, 0.14, sl + n2 * 0.22) * (0.55 + 0.45 * smoothstep(0.3, 0.7, patch)), base = [lerp(P.low[0], P.mid[0], smoothstep(0, P.relief * 0.8, h) + n2 * 0.3), lerp(P.low[1], P.mid[1], smoothstep(0, P.relief * 0.8, h) + n2 * 0.3), lerp(P.low[2], P.mid[2], smoothstep(0, P.relief * 0.8, h) + n2 * 0.3)];
      c = [lerp(P.rock[0], base[0], veg), lerp(P.rock[1], base[1], veg), lerp(P.rock[2], base[2], veg)];
      const snow = smoothstep(P.snow, P.snow + 300, h + n2 * 250) * smoothstep(1.2, 0.3, sl); if (snow > 0) c = [lerp(c[0], 245, snow), lerp(c[1], 248, snow), lerp(c[2], 252, snow)]; }
    const k = 0.8 + n1 * 0.4, i = (y * S + x) * 4; D[i] = c[0] * k; D[i + 1] = c[1] * k; D[i + 2] = c[2] * k; D[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return { n: N, km, heights, sat: cv, real: false };
}

// ---------------------------------------------------------------------------------------- orchestration + cache
const withTimeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
export async function getTerrainData(trip: Trip): Promise<TerrainData> {
  if (trip.lat != null && trip.lon != null) {
    const cached = await getTerrain(trip.id).catch(() => undefined);
    if (cached && cached.lat === trip.lat && cached.lon === trip.lon) {
      const bmp = await createImageBitmap(cached.sat), cv = canvas(bmp.width, bmp.height); cv.getContext('2d')!.drawImage(bmp, 0, 0);
      return { n: cached.n, km: cached.km, heights: cached.heights, sat: cv, real: true, lat: cached.lat, lon: cached.lon };
    }
    try {
      const t = await withTimeout(fetchRealTerrain(trip.lat, trip.lon), 20000);
      if (t) { const sat = await new Promise<Blob>((r) => t.sat.toBlob((b) => r(b!), 'image/jpeg', 0.9)); await saveTerrain({ id: trip.id, n: t.n, km: t.km, heights: t.heights, sat, lat: trip.lat, lon: trip.lon }).catch(() => {}); return t; }
    } catch { /* offline / blocked → procedural */ }
  }
  return proceduralTerrain(trip.biome, trip.id);
}
