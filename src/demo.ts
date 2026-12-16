import { fingerprint } from './fingerprint';
import { saveTrip, saveMemory, uid, type Biome, type Trip } from './store';
import { rng } from './terrain';

export async function photoFromBlob(blob: Blob, max = 1024) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(bmp, 0, 0, w, h);
  const thumb = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85));
  return { thumb, fp: fingerprint(x.getImageData(0, 0, w, h)) };
}

async function paint(seed: number, biome: Biome): Promise<Blob> {
  const r = rng(seed), c = document.createElement('canvas'); c.width = 600; c.height = 450; const x = c.getContext('2d')!;
  const sky: Record<Biome, string[]> = { tropical: ['#47c8ff', '#fff2c2'], alpine: ['#6aa6e8', '#e8f2ff'], desert: ['#ffb066', '#ffe9b8'], arctic: ['#9ecbf0', '#ffffff'], forest: ['#7ccf9a', '#f0ffd8'] };
  const g = x.createLinearGradient(0, 0, 0, 300); g.addColorStop(0, sky[biome][0]); g.addColorStop(1, sky[biome][1]); x.fillStyle = g; x.fillRect(0, 0, 600, 450);
  x.fillStyle = '#fff6b0'; x.beginPath(); x.arc(80 + r() * 440, 60 + r() * 80, 26 + r() * 20, 0, 7); x.fill();
  for (let l = 0; l < 3; l++) { x.fillStyle = `hsl(${r() * 360},${25 + l * 8}%,${55 - l * 14}%)`; x.beginPath(); x.moveTo(0, 450); for (let i = 0; i <= 12; i++) x.lineTo(i * 50, 200 + l * 50 + r() * 110); x.lineTo(600, 450); x.fill(); }
  x.fillStyle = '#1d93b8'; x.fillRect(0, 380, 600, 70);
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.85));
}

export async function loadDemo() {
  const defs: [string, Biome, string, number, number][] = [['Maldives', 'tropical', '2024-03', 3.2, 73.2], ['Swiss Alps', 'alpine', '2024-12', 46.8, 8.2], ['Rajasthan', 'desert', '2025-02', 26.9, 75.8], ['Lapland', 'arctic', '2025-12', 68.4, 25.8], ['Kerala', 'forest', '2025-08', 10.5, 76.3]];
  let s = 1;
  for (const [name, biome, date, lat, lon] of defs) {
    const trip: Trip = { id: uid(), name, biome, date, lat, lon, place: name }; await saveTrip(trip);
    for (let i = 0; i < 9; i++) {
      const blob = await paint(s++ * 17, biome), { thumb, fp } = await photoFromBlob(blob);
      await saveMemory({ id: uid(), tripId: trip.id, title: `${name} #${i + 1}`, createdAt: Date.now() + s, thumb, fp, videoUrl: i % 2 ? 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' : undefined });
    }
  }
}
