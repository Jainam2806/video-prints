import jsQR from 'jsqr';
import { fingerprint, bestMatch, cropCenter, type Fingerprint } from './fingerprint';

export interface ScanOptions { library: () => { id: string; fp: Fingerprint }[]; onMatch(id: string, how: 'qr' | 'image'): void; onStatus(msg: string): void }

/** Camera scanner: QR (guaranteed) + image recognition (magic). Needs HTTPS (or localhost). */
export async function startScanner(host: HTMLElement, opt: ScanOptions) {
  const video = document.createElement('video'); video.setAttribute('playsinline', ''); video.muted = true; host.appendChild(video);
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
  video.srcObject = stream; await video.play();
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true })!;
  let stop = false, streak = { id: '', n: 0 };
  const tick = () => {
    if (stop) return;
    if (video.videoWidth) {
      cv.width = video.videoWidth; cv.height = video.videoHeight; ctx.drawImage(video, 0, 0);
      const full = ctx.getImageData(0, 0, cv.width, cv.height);
      const qr = jsQR(full.data, full.width, full.height, { inversionAttempts: 'dontInvert' });
      const id = qr?.data.match(/#\/m\/([\w-]+)/)?.[1] ?? qr?.data.match(/^vp:([\w-]+)$/)?.[1];
      if (id) { stop = true; opt.onMatch(id, 'qr'); return; }
      // image recognition on the framing guide (centre ~80% of frame), a few tolerance crops
      const guide = cropCenter(full, 0.8);
      const m = bestMatch([1, 0.9, 0.8].map((f) => fingerprint(cropCenter(guide, f))), opt.library());
      if (m) { streak = streak.id === m.id ? { id: m.id, n: streak.n + 1 } : { id: m.id, n: 1 }; opt.onStatus(`Recognising… ${streak.n}/2`); if (streak.n >= 2) { stop = true; opt.onMatch(m.id, 'image'); return; } }
      else { streak = { id: '', n: 0 }; opt.onStatus('Point at a printed photo and fill the frame'); }
    }
    setTimeout(tick, 350);
  };
  tick();
  return () => { stop = true; stream.getTracks().forEach((t) => t.stop()); video.remove(); };
}
