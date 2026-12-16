/**
 * Print recognition with local features (ORB) + geometric verification (RANSAC homography).
 * Why: global hashes can't tell real photos apart reliably; "this exact image, seen at an angle" is what
 * keypoint matching is built for. OpenCV.js is loaded lazily (≈13 MB, cached by the browser) only when scanning.
 */
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
/** Compact per-photo feature set, stored in IndexedDB (~20 KB/photo). */
export interface Features { w: number; h: number; n: number; desc: Uint8Array; pts: Float32Array }

export const LIB_FEATURES = 500, QUERY_FEATURES = 700, MAX_W = 640, MIN_INLIERS = 18, DIRECT_VERIFY_MAX = 30, SHORTLIST = 5;

let cvp: Promise<{ cv: any }> | null = null;
/** Resolves to a wrapper so the (thenable) OpenCV module is never auto-unwrapped by `await`. */
export function loadCV(): Promise<{ cv: any }> {
  return (cvp ??= import('@techstark/opencv-js').then(async (m: any) => {
    let cv = m.default ?? m; if (cv instanceof Promise) cv = await cv;
    if (!cv.Mat) await new Promise<void>((r) => { const prev = cv.onRuntimeInitialized; cv.onRuntimeInitialized = () => { prev?.(); r(); }; });
    return { cv };
  }));
}

/** Test hook: inject an already-loaded OpenCV (Node test runners can't `import()` this thenable module). */
export function setCV(cv: any) { cvp = Promise.resolve({ cv }); }

export function extract(cv: any, p: Pixels, n = LIB_FEATURES): Features | null {
  const src = cv.matFromArray(p.height, p.width, cv.CV_8UC4, p.data instanceof Uint8Array ? p.data : new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.byteLength));
  let g = new cv.Mat(); cv.cvtColor(src, g, cv.COLOR_RGBA2GRAY); src.delete();
  if (g.cols > MAX_W) { const s = new cv.Mat(); cv.resize(g, s, new cv.Size(MAX_W, Math.round((g.rows * MAX_W) / g.cols)), 0, 0, cv.INTER_AREA); g.delete(); g = s; }
  const orb = new cv.ORB(n), kp = new cv.KeyPointVector(), d = new cv.Mat(), mask = new cv.Mat();
  try {
    orb.detectAndCompute(g, mask, kp, d);
    if (d.rows < 8) return null;
    const pts = new Float32Array(d.rows * 2); for (let i = 0; i < d.rows; i++) { const pt = kp.get(i).pt; pts[i * 2] = pt.x; pts[i * 2 + 1] = pt.y; }
    return { w: g.cols, h: g.rows, n: d.rows, desc: new Uint8Array(d.data), pts };
  } finally { g.delete(); orb.delete(); kp.delete(); d.delete(); mask.delete(); }
}

interface Item { id: string; f: Features; mat: any }
export interface Hit { id: string; inliers: number; second: number }

export class Index {
  private items: Item[] = []; private all: any = null; private owner: Uint16Array | null = null; private bf: any;
  constructor(private cv: any, lib: { id: string; f: Features }[]) {
    const { cv: c } = this; this.bf = new c.BFMatcher(c.NORM_HAMMING, false);
    this.items = lib.map(({ id, f }) => ({ id, f, mat: c.matFromArray(f.n, 32, c.CV_8U, f.desc) }));
    if (this.items.length > DIRECT_VERIFY_MAX) { // one big descriptor matrix → one knn pass → vote for images
      const total = this.items.reduce((a, i) => a + i.f.n, 0), buf = new Uint8Array(total * 32); this.owner = new Uint16Array(total); let o = 0;
      this.items.forEach((it, k) => { buf.set(it.f.desc, o * 32); this.owner!.fill(k, o, o + it.f.n); o += it.f.n; });
      this.all = c.matFromArray(total, 32, c.CV_8U, buf);
    }
  }
  dispose() { this.items.forEach((i) => i.mat.delete()); this.all?.delete(); this.bf.delete(); }

  /** Geometric check: how many matches agree on ONE plausible planar mapping (a print seen from some angle). */
  private verify(q: Features, qMat: any, it: Item): number {
    const { cv } = this, mm = new cv.DMatchVectorVector(); const src: number[] = [], dst: number[] = [];
    try {
      this.bf.knnMatch(qMat, it.mat, mm, 2);
      for (let i = 0; i < mm.size(); i++) { const m = mm.get(i); if (m.size() < 2) continue; const a = m.get(0), b = m.get(1);
        if (a.distance < 0.75 * b.distance) { src.push(it.f.pts[a.trainIdx * 2], it.f.pts[a.trainIdx * 2 + 1]); dst.push(q.pts[a.queryIdx * 2], q.pts[a.queryIdx * 2 + 1]); } }
    } finally { mm.delete(); }
    const good = src.length / 2; if (good < 8) return 0;
    const S = cv.matFromArray(good, 1, cv.CV_32FC2, src), D = cv.matFromArray(good, 1, cv.CV_32FC2, dst), mask = new cv.Mat(); let H: any;
    try {
      H = cv.findHomography(S, D, cv.RANSAC, 3, mask); if (H.empty()) return 0;
      let inl = 0; for (let i = 0; i < mask.rows; i++) inl += mask.data[i];
      const h = H.data64F, P = [[0, 0], [it.f.w, 0], [it.f.w, it.f.h], [0, it.f.h]].map(([x, y]) => { const z = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; });
      let area = 0; const cr: number[] = [];
      for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], c = P[(i + 2) % 4]; cr.push((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])); area += a[0] * b[1] - b[0] * a[1]; }
      area = Math.abs(area) / 2; const convex = cr.every((x) => x > 0); // convex AND not mirrored: a print can't look like its own reflection
      return convex && area > 0.01 * q.w * q.h && area < 6 * q.w * q.h ? inl : 0; // degenerate fits are not a match
    } finally { S.delete(); D.delete(); mask.delete(); H?.delete(); }
  }

  /** Best library photo for this camera frame, or null. */
  query(q: Features): Hit | null {
    const { cv } = this; if (!this.items.length) return null;
    const qMat = cv.matFromArray(q.n, 32, cv.CV_8U, q.desc);
    try {
      let cand = this.items.map((_, i) => i);
      if (this.all) {
        const mm = new cv.DMatchVectorVector(), votes = new Uint16Array(this.items.length);
        try { this.bf.knnMatch(qMat, this.all, mm, 2);
          for (let i = 0; i < mm.size(); i++) { const m = mm.get(i); if (m.size() >= 2 && m.get(0).distance < 0.8 * m.get(1).distance) votes[this.owner![m.get(0).trainIdx]]++; } } finally { mm.delete(); }
        cand = cand.sort((a, b) => votes[b] - votes[a]).slice(0, SHORTLIST).filter((i) => votes[i] >= 4);
      }
      const scored = cand.map((i) => ({ id: this.items[i].id, inl: this.verify(q, qMat, this.items[i]) })).sort((a, b) => b.inl - a.inl);
      if (!scored.length) return null;
      const best = scored[0], second = scored[1]?.inl ?? 0;
      return { id: best.id, inliers: best.inl, second };
    } finally { qMat.delete(); }
  }
}
/** Accept only a confident, unambiguous hit. */
export const accept = (h: Hit | null): h is Hit => !!h && h.inliers >= MIN_INLIERS && h.second <= 0.6 * h.inliers;
