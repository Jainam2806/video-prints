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
export interface Fingerprint { hash: string; color: number[] }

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

export function fingerprint(p: Pixels): Fingerprint {
  const small = resample(p, N, N);
  // luminance, then local contrast normalisation (remove mean/std -> exposure invariant)
  const lum = new Float32Array(N * N);
  let mean = 0;
  for (let i = 0; i < N * N; i++) { lum[i] = 0.299 * small[i * 3] + 0.587 * small[i * 3 + 1] + 0.114 * small[i * 3 + 2]; mean += lum[i]; }
  mean /= N * N;
  let sd = 0; for (let i = 0; i < N * N; i++) sd += (lum[i] - mean) ** 2;
  sd = Math.sqrt(sd / (N * N)) || 1;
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

  // colour layout, normalised by overall brightness per channel
  const g = resample(p, 4, 4);
  const cm = [0, 0, 0];
  for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) cm[c] += g[i * 3 + c] / 16;
  const color: number[] = [];
  for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) color.push(g[i * 3 + c] / (cm[c] || 1) - 1);
  return { hash, color };
}

/** Lower is more similar. ~0 identical, >0.25 different (tune in Phase 0). */
export function distance(a: Fingerprint, b: Fingerprint): number {
  let ham = 0; for (let i = 0; i < a.hash.length; i++) if (a.hash[i] !== b.hash[i]) ham++;
  let col = 0; for (let i = 0; i < a.color.length; i++) col += Math.abs(a.color[i] - b.color[i]);
  col /= a.color.length;
  return (ham / a.hash.length) * 0.75 + Math.min(col, 1) * 0.25;
}

export interface Match { id: string; score: number }
/**
 * Compare several crops of the camera frame against the library.
 * Accept only if best is under `maxScore` AND clearly better than runner-up.
 */
export function bestMatch(queries: Fingerprint[], library: { id: string; fp: Fingerprint }[], maxScore = 0.2, margin = 0.04): Match | null {
  const per = new Map<string, number>();
  for (const item of library) {
    let best = Infinity; for (const q of queries) best = Math.min(best, distance(q, item.fp));
    per.set(item.id, best);
  }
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
