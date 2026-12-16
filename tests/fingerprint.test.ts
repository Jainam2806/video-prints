import { describe, it, expect } from 'vitest';
import { fingerprint, bestMatch, cropCenter, type Pixels } from '../src/fingerprint';

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

/** Synthetic "photo": gradient sky + random blobs/rects. */
function scene(seed: number, w = 320, h = 240): Pixels {
  const r = rng(seed), data = new Uint8ClampedArray(w * h * 4);
  const top = [r() * 255, r() * 255, r() * 255], bot = [r() * 255, r() * 255, r() * 255];
  const shapes = Array.from({ length: 7 }, () => ({ x: r() * w, y: r() * h, rad: 20 + r() * 70, c: [r() * 255, r() * 255, r() * 255], rect: r() > 0.5 }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = y / h, i = (y * w + x) * 4;
    let c = [0, 1, 2].map((k) => top[k] * (1 - t) + bot[k] * t);
    for (const s of shapes) {
      const inside = s.rect ? Math.abs(x - s.x) < s.rad && Math.abs(y - s.y) < s.rad * 0.7 : (x - s.x) ** 2 + (y - s.y) ** 2 < s.rad ** 2;
      if (inside) c = s.c;
    }
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

/** Simulate a print photographed: brightness/contrast shift, colour cast, noise, white border. */
function simulatePrint(p: Pixels, seed: number, border = 0.06): Pixels {
  const r = rng(seed), bw = Math.floor(p.width * border), bh = Math.floor(p.height * border);
  const w = p.width + 2 * bw, h = p.height + 2 * bh, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const gain = 0.8 + r() * 0.4, cast = [1 + (r() - 0.5) * 0.12, 1, 1 + (r() - 0.5) * 0.12];
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const s = (y * p.width + x) * 4, d = ((y + bh) * w + x + bw) * 4;
    for (let c = 0; c < 3; c++) data[d + c] = Math.max(0, Math.min(255, p.data[s + c] * gain * cast[c] + (r() - 0.5) * 18));
  }
  return { data, width: w, height: h };
}

describe('fingerprint matching', () => {
  const lib = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, fp: fingerprint(scene(i + 1)) }));

  it('finds the right photo from a degraded, bordered "print"', () => {
    let ok = 0;
    for (let i = 0; i < 60; i++) {
      const print = simulatePrint(scene(i + 1), 100 + i);
      const qs = [1, 0.92, 0.86].map((f) => fingerprint(cropCenter(print, f)));
      const m = bestMatch(qs, lib);
      if (m?.id === `p${i}`) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(57); // >= 95%
  });

  it('never confidently returns a wrong photo', () => {
    let wrong = 0;
    for (let i = 0; i < 60; i++) {
      const m = bestMatch([fingerprint(simulatePrint(scene(i + 1), 7 + i))], lib);
      if (m && m.id !== `p${i}`) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('rejects a photo that is not in the library', () => {
    let false_pos = 0;
    for (let i = 0; i < 30; i++) if (bestMatch([fingerprint(simulatePrint(scene(5000 + i), i))], lib)) false_pos++;
    expect(false_pos).toBe(0);
  });
});
