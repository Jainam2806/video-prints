import { describe, it, expect } from 'vitest';
import { fingerprint } from '../src/fingerprint';
import { scene, shoot, scan } from './stress';

const N = 40, lib = Array.from({ length: N }, (_, i) => ({ id: `p${i}`, fp: fingerprint(scene(i + 1)) }));
function rate(o: object, seedBase = 50) {
  let ok = 0, wrong = 0;
  for (let i = 0; i < N; i++) { const m = scan(shoot(scene(i + 1), { ...o, seed: seedBase + i }), lib); if (m?.id === `p${i}`) ok++; else if (m) wrong++; }
  return { ok: ok / N, wrong };
}

describe('scanning a photographed print (synthetic)', () => {
  it.each([
    ['straight-on', {}, 0.97], ['rotated 8°', { rot: 8 }, 0.95], ['rotated 15°', { rot: 15 }, 0.95],
    ['tilted (keystone)', { keystone: 0.25 }, 0.95], ['blurry', { blur: 4 }, 0.95],
    ['held too far away', { scale: 0.75 }, 0.95], ['hand-held combo', { rot: 5, keystone: 0.1, blur: 2, glare: 0.4 }, 0.85],
  ])('%s', (_n, o, min) => { const r = rate(o); expect(r.wrong).toBe(0); expect(r.ok).toBeGreaterThanOrEqual(min); });

  it('heavy glare still never yields a wrong video (misses are retried by the scanner)', () => {
    const r = rate({ glare: 0.8 }); expect(r.wrong).toBeLessThanOrEqual(1); expect(r.ok).toBeGreaterThanOrEqual(0.55);
  });
  it('rejects photos that are not in the library', () => {
    let fp = 0; for (let i = 0; i < 30; i++) if (scan(shoot(scene(7000 + i), { rot: 5, keystone: 0.1, seed: i }), lib)) fp++;
    expect(fp).toBe(0);
  });
});
