import type { Memory } from './store';
import { esc } from './scenes';

/** Where a video link points. Phase 0/1 supports YouTube (unlisted), Google Drive and direct files. */
export function embedFor(url: string): { kind: 'iframe' | 'video'; src: string } {
  const yt = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{11})/);
  if (yt) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1&playsinline=1&rel=0` };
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
  wrap.innerHTML = `<button class="close" aria-label="Close">✕</button><div class="stage">${media}</div><div class="cap">${esc(m.title)}</div>`;
  const close = () => { wrap.remove(); if (objUrl) URL.revokeObjectURL(objUrl); };
  wrap.querySelector('.close')!.addEventListener('click', close);
  document.body.appendChild(wrap);
  const v = wrap.querySelector('video'); v?.play().catch(() => {}); // user gesture (scan/tap) usually allows this
  return close;
}
