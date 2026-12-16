import { listMemories, saveMemory } from './store';
import { loadCV, extract, type Features } from './vision';

async function blobPixels(b: Blob) {
  const bmp = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(bmp, 0, 0); return x.getImageData(0, 0, c.width, c.height);
}
/** Keypoints are computed once per photo (first scan after adding it), then cached in the database. */
export async function prepareLibrary(progress: (done: number, total: number) => void, onPlain?: (n: number) => void): Promise<{ id: string; f: Features }[]> {
  const mems = await listMemories(), need = mems.filter((m) => !m.feat && !m.nofeat); let done = 0;
  if (need.length) { const { cv } = await loadCV(); for (const m of need) { const f = extract(cv, await blobPixels(m.thumb)); m.feat = f ?? undefined; m.nofeat = !f; await saveMemory(m); progress(++done, need.length); } }
  const plain = mems.filter((m) => m.nofeat).length; if (plain) onPlain?.(plain);
  return mems.filter((m) => m.feat).map((m) => ({ id: m.id, f: m.feat! }));
}
