// Benchmark (not a pass/fail test): npx tsx tests/stress.ts  -- how does matching degrade per condition?
import { fingerprint, bestMatch, candidateViews, type Pixels } from '../src/fingerprint';
export function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
export function scene(seed: number, w = 320, h = 240): Pixels {
  const r = rng(seed), data = new Uint8ClampedArray(w * h * 4);
  const top = [r() * 255, r() * 255, r() * 255], bot = [r() * 255, r() * 255, r() * 255];
  const shapes = Array.from({ length: 7 }, () => ({ x: r() * w, y: r() * h, rad: 20 + r() * 70, c: [r() * 255, r() * 255, r() * 255], rect: r() > 0.5 }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = y / h, i = (y * w + x) * 4; let c = [0, 1, 2].map((k) => top[k] * (1 - t) + bot[k] * t);
    for (const s of shapes) { const ins = s.rect ? Math.abs(x - s.x) < s.rad && Math.abs(y - s.y) < s.rad * 0.7 : (x - s.x) ** 2 + (y - s.y) ** 2 < s.rad ** 2; if (ins) c = s.c; }
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}
/** Photograph a print: place it on a larger desk-coloured frame with rotation + keystone, then blur/glare/noise. */
export function shoot(p: Pixels, o: { rot?: number; keystone?: number; blur?: number; glare?: number; scale?: number; seed: number }): Pixels {
  const r = rng(o.seed), W = Math.round(p.width * 1.5), H = Math.round(p.height * 1.5), out = new Uint8ClampedArray(W * H * 4);
  const rot = ((o.rot ?? 0) * Math.PI) / 180, ks = o.keystone ?? 0, sc = o.scale ?? 1, gain = 0.85 + r() * 0.3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x - W / 2) / (p.width / 2) / sc, ny = (y - H / 2) / (p.height / 2) / sc;
    const persp = 1 + ks * ny; // perspective: far edge compressed
    const ux = nx / persp, uy = ny, cx = ux * Math.cos(rot) + uy * Math.sin(rot), cy = -ux * Math.sin(rot) + uy * Math.cos(rot);
    const sx = (cx + 1) * (p.width / 2), sy = (cy + 1) * (p.height / 2), d = (y * W + x) * 4;
    if (sx < 0 || sy < 0 || sx >= p.width - 1 || sy >= p.height - 1) { out[d] = 90; out[d + 1] = 70; out[d + 2] = 55; out[d + 3] = 255; continue; }
    const s = (Math.floor(sy) * p.width + Math.floor(sx)) * 4;
    for (let c = 0; c < 3; c++) out[d + c] = Math.min(255, p.data[s + c] * gain + (r() - 0.5) * 16); out[d + 3] = 255;
  }
  let img: Pixels = { data: out, width: W, height: H };
  if (o.glare) { const gx = W * (0.3 + r() * 0.4), gy = H * (0.3 + r() * 0.4), gr = W * 0.18; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = Math.max(0, 1 - Math.hypot(x - gx, y - gy) / gr) * o.glare, d = (y * W + x) * 4; for (let c = 0; c < 3; c++) out[d + c] = out[d + c] + (255 - out[d + c]) * k; } }
  if (o.blur) { // box blur
    const k = o.blur, tmp = new Uint8ClampedArray(out.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0, n = 0; for (let j = -k; j <= k; j++) { const xx = Math.min(W - 1, Math.max(0, x + j)); s += out[(y * W + xx) * 4 + c]; n++; } tmp[(y * W + x) * 4 + c] = s / n; }
    for (let i = 3; i < tmp.length; i += 4) tmp[i] = 255; img = { data: tmp, width: W, height: H };
  }
  return img;
}
/** What the scanner does: take guide crop of frame, then a few tolerance crops. */
export function scan(frame: Pixels, lib: { id: string; fp: any }[]) {
  return bestMatch(candidateViews(frame), lib);
}
if (process.argv[1]?.endsWith('stress.ts')) {
  const N = 80, lib = Array.from({ length: N }, (_, i) => ({ id: `p${i}`, fp: fingerprint(scene(i + 1)) }));
  const cases: [string, any][] = [['straight', {}], ['rot 3°', { rot: 3 }], ['rot 8°', { rot: 8 }], ['rot 15°', { rot: 15 }], ['tilt (keystone .1)', { keystone: 0.1 }], ['tilt (keystone .25)', { keystone: 0.25 }],
    ['blur', { blur: 4 }], ['glare', { glare: 0.8 }], ['too far (scale .75)', { scale: 0.75 }], ['hand-held combo', { rot: 5, keystone: 0.1, blur: 2, glare: 0.4 }]];
  for (const [name, o] of cases) { let ok = 0, wrong = 0, none = 0; for (let i = 0; i < N; i++) { const m = scan(shoot(scene(i + 1), { ...o, seed: 50 + i }), lib); if (!m) none++; else if (m.id === `p${i}`) ok++; else wrong++; } console.log(name.padEnd(22), `ok ${(ok / N * 100).toFixed(0).padStart(3)}%  missed ${none}  WRONG ${wrong}`); }
}
