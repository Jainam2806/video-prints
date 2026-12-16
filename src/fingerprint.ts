/**
 * Visual fingerprint of a photo, used to recognise a *printed* copy of it.
 * Pure functions on raw RGBA pixels so they run in the browser and in tests.
 *
 *  - `hash`:  64-bit DCT perceptual hash (structure, robust to blur/exposure)
 *  - `color`: 4x4 grid of exposure-normalised RGB (robust to lab colour shifts)
 *
 * v0 is deliberately simple. Phase 0 (see docs/PLAN.md) measures it on real
 * prints; if it is not good enough we swap in feature matching/embeddings
 * behind the same `compare` API.
 */
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export interface Fingerprint { hash: string; color: number[]; grid?: number[] }

/** Area-average resample into w*h cells; returns RGB floats (0..255). */
function resample(p: Pixels, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h * 3);
  for (let cy = 0; cy < h; cy++) {
    const y0 = Math.floor((cy * p.height) / h), y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * p.height) / h));
    for (let cx = 0; cx < w; cx++) {
      const x0 = Math.floor((cx * p.width) / w), x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * p.width) / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * p.width + x) * 4; r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; n++;
      }
      const o = (cy * w + cx) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return out;
}

const N = 32, K = 8;
const COS = Array.from({ length: K }, (_, u) => Array.from({ length: N }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N))));

export function fingerprint(p: Pixels): Fingerprint { return fromSmall(resample(p, N, N)); }

/** Core: build a fingerprint from a 32x32 RGB float grid (so rotated/zoomed views can feed it directly). */
export function fromSmall(small: Float32Array): Fingerprint {
  // luminance, then local contrast normalisation (remove mean/std -> exposure invariant)
  const lum = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) lum[i] = 0.299 * small[i * 3] + 0.587 * small[i * 3 + 1] + 0.114 * small[i * 3 + 2];
  let mean = 0; for (let i = 0; i < N * N; i++) mean += lum[i]; mean /= N * N;
  let sd = 0; for (let i = 0; i < N * N; i++) sd += (lum[i] - mean) ** 2; sd = Math.sqrt(sd / (N * N)) || 1;
  for (let i = 0; i < N * N; i++) lum[i] = (lum[i] - mean) / sd;

  // separable 2D DCT, keep the KxK low frequencies
  const tmp = new Float32Array(K * N);
  for (let u = 0; u < K; u++) for (let y = 0; y < N; y++) {
    let s = 0; for (let x = 0; x < N; x++) s += lum[y * N + x] * COS[u][x];
    tmp[u * N + y] = s;
  }
  const coef: number[] = [];
  for (let v = 0; v < K; v++) for (let u = 0; u < K; u++) {
    let s = 0; for (let y = 0; y < N; y++) s += tmp[u * N + y] * COS[v][y];
    coef.push(s);
  }
  const ac = coef.slice(1);
  const med = [...ac].sort((a, b) => a - b)[Math.floor(ac.length / 2)];
  const hash = coef.map((c, i) => (i === 0 ? (c > 0 ? '1' : '0') : c > med ? '1' : '0')).join('');

  // trimmed-comparison grid: 8x8 z-scored luminance (robust to local glare when compared with a trimmed mean)
  const grid: number[] = [];
  for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) { let a = 0; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) a += lum[(gy * 4 + y) * N + gx * 4 + x]; grid.push(a / 16); }
  // colour layout, normalised by overall brightness per channel
  const g = new Float32Array(48);
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) for (let c = 0; c < 3; c++) { let a = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) a += small[((cy * 8 + y) * N + cx * 8 + x) * 3 + c]; g[(cy * 4 + cx) * 3 + c] = a / 64; }
  const cm = [0, 0, 0];
  for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) cm[c] += g[i * 3 + c] / 16;
  const color: number[] = [];
  for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) color.push(g[i * 3 + c] / (cm[c] || 1) - 1);
  return { hash, color, grid };
}

/** Weights/threshold calibrated with tests/stress.ts. */
export const TRIM = 0.7;
export const W = { h: 0.3, g: 0.55, c: 0.15 };
/** Lower is more similar. */
export function distance(a: Fingerprint, b: Fingerprint): number {
  let ham = 0; for (let i = 0; i < a.hash.length; i++) if (a.hash[i] !== b.hash[i]) ham++;
  const cd: number[] = []; for (let i = 0; i < 16; i++) cd.push((Math.abs(a.color[i * 3] - b.color[i * 3]) + Math.abs(a.color[i * 3 + 1] - b.color[i * 3 + 1]) + Math.abs(a.color[i * 3 + 2] - b.color[i * 3 + 2])) / 3);
  cd.sort((x, y) => x - y); let col = 0; for (let i = 0; i < 11; i++) col += cd[i]; col = Math.min(col / 11, 1);
  let grid = 0.5;
  if (a.grid && b.grid) { // trimmed mean: ignore the worst 30% of cells (glare, a thumb, a fold)
    const d = a.grid.map((v, i) => Math.abs(v - b.grid![i])).sort((x, y) => x - y);
    const keep = Math.floor(d.length * TRIM); let t = 0; for (let i = 0; i < keep; i++) t += d[i]; grid = Math.min(t / keep / 1.2, 1);
  }
  return (ham / a.hash.length) * W.h + grid * W.g + col * W.c;
}

export interface Match { id: string; score: number }
/**
 * Compare several crops of the camera frame against the library.
 * Accept only if best is under `maxScore` AND clearly better than runner-up.
 */
export function bestMatch(queries: Fingerprint[], library: { id: string; fp: Fingerprint }[], maxScore = 0.2, margin = 0.04): Match | null {
  let pool = library;
  if (library.length > 60 && queries.length > 4) { // stage 1: cheap hash-only shortlist so big libraries stay fast on phones
    const ham = (a: string, b: string) => { let d = 0; for (let i = 0; i < a.length; i++) if (a.charCodeAt(i) !== b.charCodeAt(i)) d++; return d; };
    pool = library.map((l) => ({ l, h: Math.min(...queries.map((q) => ham(q.hash, l.fp.hash))) })).sort((x, y) => x.h - y.h).slice(0, 40).map((x) => x.l);
  }
  const per = new Map<string, number>();
  for (const item of pool) { let best = Infinity; for (const q of queries) best = Math.min(best, distance(q, item.fp)); per.set(item.id, best); }
  const ranked = [...per.entries()].sort((a, b) => a[1] - b[1]);
  if (!ranked.length || ranked[0][1] > maxScore) return null;
  if (ranked.length > 1 && ranked[1][1] - ranked[0][1] < margin) return null;
  return { id: ranked[0][0], score: ranked[0][1] };
}

/** Centre-crop helper (fraction 0..1) used for tolerant matching of imperfectly framed prints. */
export function cropCenter(p: Pixels, frac: number): Pixels {
  const w = Math.floor(p.width * frac), h = Math.floor(p.height * frac);
  const x0 = Math.floor((p.width - w) / 2), y0 = Math.floor((p.height - h) / 2);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((y0 + y) * p.width + x0 + x) * 4, d = (y * w + x) * 4;
    data[d] = p.data[s]; data[d + 1] = p.data[s + 1]; data[d + 2] = p.data[s + 2]; data[d + 3] = 255;
  }
  return { data, width: w, height: h };
}

/** Downscale once so view generation is cheap (≈200px wide). */
export function shrink(p: Pixels, maxW = 200): Pixels {
  const k = Math.min(1, maxW / p.width), w = Math.max(8, Math.round(p.width * k)), h = Math.max(8, Math.round(p.height * k));
  const f = resample(p, w, h), data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = f[i * 3]; data[i * 4 + 1] = f[i * 3 + 1]; data[i * 4 + 2] = f[i * 3 + 2]; data[i * 4 + 3] = 255; }
  return { data, width: w, height: h };
}

/**
 * Candidate views of the camera frame: for each plausible print aspect ratio, zoom and small rotation,
 * sample a rotated rectangle straight into a 32x32 grid and fingerprint it. This replaces precise print detection
 * for v0: the right view lines up with the stored photo, wrong views simply score badly.
 */
export function candidateViews(frame: Pixels, aspects = [1.5, 1 / 1.5, 4 / 3, 3 / 4], zooms = [0.9, 0.72, 0.56, 0.42], rots = [-14, -7, 0, 7, 14]): Fingerprint[] {
  const f = shrink(frame), out: Fingerprint[] = [], cx = f.width / 2, cy = f.height / 2;
  const px = (x: number, y: number, c: number) => { // bilinear
    x = Math.min(f.width - 1.001, Math.max(0, x)); y = Math.min(f.height - 1.001, Math.max(0, y));
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0, i = (y0 * f.width + x0) * 4, j = i + f.width * 4;
    return (f.data[i + c] * (1 - tx) + f.data[i + 4 + c] * tx) * (1 - ty) + (f.data[j + c] * (1 - tx) + f.data[j + 4 + c] * tx) * ty;
  };
  for (const asp of aspects) for (const z of zooms) {
    // largest rect of this aspect inside the frame, scaled by zoom
    let w = f.width, h = w / asp; if (h > f.height) { h = f.height; w = h * asp; } w *= z; h *= z;
    for (const deg of rots) {
      const r = (deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r), small = new Float32Array(N * N * 3);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = ((x + 0.5) / N - 0.5) * w, v = ((y + 0.5) / N - 0.5) * h, sx = cx + u * cs - v * sn, sy = cy + u * sn + v * cs;
        for (let c = 0; c < 3; c++) small[(y * N + x) * 3 + c] = px(sx, sy, c);
      }
      out.push(fromSmall(small));
    }
  }
  return out;
}
