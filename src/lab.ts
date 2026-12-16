/** Phase 0 "Test lab": prove scanning on YOUR real prints before trusting it. */
import QRCode from 'qrcode';
import { listMemories, type Memory } from './store';
import { startScanner } from './scanner';
import { esc } from './scenes';

export async function printSheet() {
  const mems = await listMemories(); if (!mems.length) return alert('Add some photos first');
  const withQr = confirm('Include a small QR in the corner of each photo\'s caption? (OK = yes, Cancel = photos only: tests pure image recognition)');
  const cells = await Promise.all(mems.map(async (m, i) => {
    const url = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.readAsDataURL(m.thumb); });
    const qr = withQr ? await QRCode.toDataURL(`${location.origin}${location.pathname}#/m/${m.id}`, { margin: 0, width: 120 }) : '';
    return `<figure><img src="${url}"><figcaption>#${i + 1} ${esc(m.title)} ${qr ? `<img class="qr" src="${qr}">` : ''}</figcaption></figure>`;
  }));
  const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups to print');
  w.document.write(`<!doctype html><title>video-prints test sheet</title><style>@page{size:A4;margin:10mm}body{font:11px system-ui;margin:0}
  main{display:grid;grid-template-columns:repeat(2,1fr);gap:8mm}figure{margin:0;break-inside:avoid}img{width:100%;display:block}figcaption{display:flex;justify-content:space-between;align-items:center;padding-top:2mm}.qr{width:14mm;height:14mm}</style><main>${cells.join('')}</main>`);
  w.document.close(); setTimeout(() => w.print(), 400);
}

export function openLab(modal: (h: string) => HTMLElement) {
  const md = modal(`<h2>🧪 Test lab</h2>
    <p class="muted"><b>1.</b> Print the test sheet at your shop (try both with and without QR). <b>2.</b> Pick the photo you are holding, point the camera at the print, and let it run ~5 s. Repeat with tilt, glare, dim light. <b>3.</b> Export results.</p>
    <div class="row"><button id="ps">🖨 Print test sheet</button></div>
    <label>Print you are holding<select id="exp"></select></label>
    <div class="cam"><div class="frame"></div></div><div id="live" class="muted">Starting camera…</div>
    <div class="row"><button id="next">Record this print ▸</button><button id="exp-json" class="ghost">Copy results JSON</button></div><pre id="res" class="muted"></pre>`);
  md.classList.add('scan'); (md.querySelector('.card') as HTMLElement).style.width = 'min(520px,100%)';
  const q = <T extends HTMLElement>(s: string) => md.querySelector(s) as T;
  q('#ps').onclick = printSheet;
  let mems: Memory[] = [], stop: (() => void) | undefined, cur = { frames: 0, ok: 0, wrong: 0, miss: 0, first: null as number | null, t0: performance.now(), scoreSum: 0 };
  const results: any[] = [], reset = () => (cur = { frames: 0, ok: 0, wrong: 0, miss: 0, first: null, t0: performance.now(), scoreSum: 0 });
  listMemories().then(async (m) => {
    mems = m; q<HTMLSelectElement>('#exp').innerHTML = m.map((x, i) => `<option value="${x.id}">#${i + 1} ${esc(x.title)}</option>`).join('');
    try {
      stop = await startScanner(q('.cam'), {
        library: () => mems.map((x) => ({ id: x.id, fp: x.fp })), onMatch() {}, onStatus() {},
        onFrame: (r) => {
          const want = q<HTMLSelectElement>('#exp').value; cur.frames++;
          if (!r.id) cur.miss++; else if (r.id === want) { cur.ok++; cur.first ??= performance.now() - cur.t0; cur.scoreSum += r.score ?? 0; } else cur.wrong++;
          q('#live').textContent = `frames ${cur.frames} · ✔ ${cur.ok} · ✘ wrong ${cur.wrong} · none ${cur.miss} · first hit ${cur.first ? (cur.first / 1000).toFixed(1) + 's' : '–'} · last ${r.ms.toFixed(0)} ms`;
        },
      });
    } catch (e) { q('#live').textContent = 'Camera unavailable: ' + (e as Error).message; }
  });
  q('#exp').addEventListener('change', reset);
  q('#next').onclick = () => {
    const m = mems.find((x) => x.id === q<HTMLSelectElement>('#exp').value)!;
    results.push({ print: m.title, frames: cur.frames, hitRate: +(cur.ok / Math.max(1, cur.frames)).toFixed(2), wrong: cur.wrong, firstHitMs: cur.first && Math.round(cur.first), avgScore: cur.ok ? +(cur.scoreSum / cur.ok).toFixed(3) : null });
    const tot = results.reduce((a, r) => a + r.frames, 0), okp = results.filter((r) => r.firstHitMs).length;
    q('#res').textContent = `${results.length} prints · recognised at least once: ${okp}/${results.length} · wrong frames: ${results.reduce((a, r) => a + r.wrong, 0)}\n` + results.map((r) => `${r.print}: ${r.firstHitMs ? '✔ ' + r.firstHitMs + 'ms' : '✘'} hit-rate ${r.hitRate} wrong ${r.wrong}`).join('\n');
    reset(); const sel = q<HTMLSelectElement>('#exp'); sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
  };
  q('#exp-json').onclick = () => navigator.clipboard.writeText(JSON.stringify({ ua: navigator.userAgent, when: new Date().toISOString(), results }, null, 1)).then(() => alert('Copied'));
  new MutationObserver(() => { if (!md.isConnected) stop?.(); }).observe(document.body, { childList: true });
}
