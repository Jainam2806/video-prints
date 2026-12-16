import type { Memory } from './store';
import { esc } from './scenes';

/** Where a video link points. Phase 0/1 supports YouTube (unlisted), Google Drive and direct files. */
export function youtubeId(url: string): string | null {
  return url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:shorts\/|embed\/|live\/|v\/))([\w-]{11})/)?.[1]
    ?? url.match(/youtube\.com\/watch\?(?:[^#]*&)?v=([\w-]{11})/)?.[1] ?? null;
}
/** Accepts what people actually paste: trims, adds https://, rejects non-links. */
export function cleanUrl(raw: string): string | null {
  let u = raw.trim(); if (!u) return null; if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { const x = new URL(u); return x.hostname.includes('.') || x.hostname === 'localhost' ? x.href : null; } catch { return null; }
}
export function embedFor(url: string): { kind: 'iframe' | 'video'; src: string } {
  const id = youtubeId(url);
  if (id) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0` };
  const dr = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (dr) return { kind: 'iframe', src: `https://drive.google.com/file/d/${dr[1]}/preview` };
  return { kind: 'video', src: url };
}

export function openPlayer(m: Memory) {
  const wrap = document.createElement('div'); wrap.className = 'player';
  let objUrl = '';
  let media = '<p class="muted">No video linked to this photo yet.</p>';
  if (m.videoBlob) { objUrl = URL.createObjectURL(m.videoBlob); media = `<video src="${objUrl}" controls autoplay playsinline></video>`; }
  else if (m.videoUrl) { const e = embedFor(m.videoUrl); media = e.kind === 'iframe' ? `<iframe src="${e.src}" allow="autoplay; fullscreen; encrypted-media" allowfullscreen></iframe>` : `<video src="${esc(e.src)}" controls autoplay playsinline></video>`; }
  const ext = m.videoUrl && !m.videoBlob ? `<a class="btn" target="_blank" rel="noopener" href="${esc(m.videoUrl)}">Open in YouTube / browser ↗</a>` : '';
  wrap.innerHTML = `<button class="close" aria-label="Close">✕</button><div class="stage">${media}</div><div class="cap">${esc(m.title)} ${ext}</div>`;
  const close = () => { wrap.remove(); if (objUrl) URL.revokeObjectURL(objUrl); };
  wrap.querySelector('.close')!.addEventListener('click', close);
  document.body.appendChild(wrap);
  const v = wrap.querySelector('video'); v?.play().catch(() => {}); // user gesture (scan/tap) usually allows this
  return close;
}
