import jsQR from 'jsqr';
import { loadCV, extract, Index, accept, QUERY_FEATURES, type Features } from './vision';

export interface ScanOptions {
  /** Returns the library's keypoints (computes any that are missing, reporting progress). */
  prepare: (progress: (done: number, total: number) => void) => Promise<{ id: string; f: Features }[]>;
  onMatch(id: string, how: 'qr' | 'image'): void; onStatus(msg: string): void; onDebug?(s: string): void;
  /** Lab mode: never stop; report every frame's raw outcome. */
  onFrame?: (r: { id: string | null; how?: 'qr' | 'image'; inliers?: number; ms: number }) => void;
}

/** Camera scanner: QR (guaranteed) + print recognition (ORB keypoints). Needs HTTPS (or localhost). Resolves once the camera is live; recognition warms up behind it. */
export async function startScanner(host: HTMLElement, opt: ScanOptions) {
  const video = document.createElement('video'); video.setAttribute('playsinline', ''); video.muted = true; host.prepend(video);
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
  video.srcObject = stream; await video.play();
  let stop = false, index: Index | null = null;
  const cv_ = document.createElement('canvas'), ctx = cv_.getContext('2d', { willReadFrequently: true })!, streak = { id: '', n: 0 };
  const finish = (id: string, how: 'qr' | 'image') => { stop = true; opt.onMatch(id, how); };

  (async () => {
    opt.onStatus('Loading recognition… (first time takes a few seconds)');
    const { cv } = await loadCV(); if (stop) return;
    const lib = await opt.prepare((d, t) => opt.onStatus(`Preparing your photos… ${d}/${t}`)); if (stop) return;
    index = new Index(cv, lib); opt.onStatus(lib.length ? 'Point at a printed photo' : 'Nothing to recognise yet — scan a QR code');
    let tickN = 0;
    const tick = () => {
      if (stop) return;
      if (video.videoWidth) {
        const t0 = performance.now(); cv_.width = video.videoWidth; cv_.height = video.videoHeight; ctx.drawImage(video, 0, 0);
        const frame = ctx.getImageData(0, 0, cv_.width, cv_.height);
        const qr = tickN++ % 2 === 0 ? jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' }) : null;
        const qid = qr?.data.match(/#\/m\/([\w-]+)/)?.[1] ?? qr?.data.match(/^vp:([\w-]+)$/)?.[1];
        if (qid) { if (opt.onFrame) opt.onFrame({ id: qid, how: 'qr', ms: performance.now() - t0 }); else return finish(qid, 'qr'); }
        const q = extract(cv, frame, QUERY_FEATURES), hit = q && index ? index.query(q) : null, ok = accept(hit), ms = performance.now() - t0;
        opt.onDebug?.(hit ? `match strength ${hit.inliers} (need ${18}) · ${Math.round(ms)}ms` : `no keypoints matched · ${Math.round(ms)}ms`);
        if (opt.onFrame) { opt.onFrame({ id: ok ? hit!.id : null, how: 'image', inliers: hit?.inliers, ms }); setTimeout(tick, 100); return; }
        if (ok) { Object.assign(streak, streak.id === hit!.id ? { n: streak.n + 1 } : { id: hit!.id, n: 1 }); opt.onStatus('Recognising…'); if (streak.n >= 2) return finish(hit!.id, 'image'); }
        else { streak.id = ''; streak.n = 0; opt.onStatus('Point at a printed photo and fill the frame'); }
      }
      setTimeout(tick, 120);
    };
    tick();
  })().catch((e) => opt.onStatus('Could not start recognition: ' + (e?.message ?? e)));

  return () => { stop = true; stream.getTracks().forEach((t) => t.stop()); video.remove(); index?.dispose(); index = null; };
}
