import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import jpeg from 'jpeg-js';
import * as V from '../src/vision';

// Real photographs (+ simulated "phone photographing the print": paper border, faded colours, tilt, glare, blur, noise).
const px = (f: string): V.Pixels => { const j = jpeg.decode(fs.readFileSync(`tests/fixtures/${f}.jpg`), { useTArray: true, formatAsRGBA: true }); return { data: j.data, width: j.width, height: j.height }; };
const photos = ['astronaut', 'coffee', 'hubble_deep_field', 'rocket'];
let cv: any, lib: { id: string; f: V.Features }[];
beforeAll(async () => { let m = createRequire(import.meta.url)('@techstark/opencv-js'); if (m instanceof Promise) m = await m; if (!m.Mat) await new Promise<void>((r) => (m.onRuntimeInitialized = () => r())); V.setCV(m); ({ cv } = await V.loadCV()); lib = photos.map((id) => ({ id, f: V.extract(cv, px('lib-' + id))! })); }, 120000);
const scan = (idx: V.Index, frame: string) => { const q = V.extract(cv, px(frame), V.QUERY_FEATURES); return q ? idx.query(q) : null; };

describe('recognising a photographed print (real photos)', () => {
  it.each(photos.flatMap((p) => ['tilted', 'glare'].map((c) => [p, c])))('%s — %s', (p, c) => {
    const idx = new V.Index(cv, lib); const h = scan(idx, `frame-${p}-${c}`);
    expect(V.accept(h), JSON.stringify(h)).toBe(true); expect(h!.id).toBe(p); idx.dispose();
  });
  it('works when the library has only ONE photo', () => {
    const idx = new V.Index(cv, [lib[1]]); expect(V.accept(scan(idx, 'frame-coffee-tilted'))).toBe(true); idx.dispose();
  });
  it('never returns a wrong photo, and rejects a print that is not in the library', () => {
    const idx = new V.Index(cv, lib.filter((l) => l.id !== 'coffee'));
    for (const c of ['tilted', 'glare', 'far']) expect(V.accept(scan(idx, `frame-coffee-${c}`))).toBe(false);
    for (const p of ['astronaut', 'hubble_deep_field']) for (const c of ['tilted', 'glare']) { const h = scan(idx, `frame-${p}-${c}`); expect(!V.accept(h) || h!.id === p).toBe(true); }
    idx.dispose();
  });
  it('large libraries use the shortlist path and still find the right photo', () => {
    const many = [...lib, ...Array.from({ length: 40 }, (_, i) => ({ id: 'x' + i, f: { ...lib[i % 4].f, desc: lib[i % 4].f.desc.map((b, k) => (k % 3 === 0 ? b ^ 0xff : b)) } }))];
    const idx = new V.Index(cv, many); const h = scan(idx, 'frame-astronaut-tilted'); expect(V.accept(h) && h!.id === 'astronaut').toBe(true); idx.dispose();
  });
});
