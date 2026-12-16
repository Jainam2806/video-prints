/** Local-first storage in IndexedDB (free, private, no server). Export/import gives backup + family sharing in v1. */
import type { Features } from './vision';
export type Biome = 'tropical' | 'alpine' | 'desert' | 'arctic' | 'forest';
export interface Trip { id: string; name: string; biome: Biome; date: string; lat?: number; lon?: number; place?: string }
export interface Memory {
  id: string; tripId: string; title: string; createdAt: number;
  thumb: Blob;
  feat?: Features;        // keypoints for print recognition (computed lazily, first time the scanner opens)
  nofeat?: boolean;       // photo too plain/smooth to recognise → use its QR code
  videoUrl?: string;      // YouTube (unlisted) / Drive / direct link
  videoBlob?: Blob;       // video kept on this device
}

const DB = 'video-prints', VER = 2;
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { for (const n of ['trips', 'memories', 'terrain']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => { const r = fn(d.transaction(store, mode).objectStore(store)); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
export const listTrips = () => tx<Trip[]>('trips', 'readonly', (s) => s.getAll());
export const saveTrip = (t: Trip) => tx('trips', 'readwrite', (s) => s.put(t));
export const listMemories = () => tx<Memory[]>('memories', 'readonly', (s) => s.getAll());
export const getMemory = (id: string) => tx<Memory | undefined>('memories', 'readonly', (s) => s.get(id));
export const saveMemory = (m: Memory) => tx('memories', 'readwrite', (s) => s.put(m));
export const deleteMemory = (id: string) => tx('memories', 'readwrite', (s) => s.delete(id));
/** Cached real-world terrain for a trip (elevation + satellite), so it works offline after the first visit. */
export interface TerrainRec { id: string; n: number; km: number; heights: Float32Array; sat: Blob; lat: number; lon: number }
export const getTerrain = (id: string) => tx<TerrainRec | undefined>('terrain', 'readonly', (s) => s.get(id));
export const saveTerrain = (r: TerrainRec) => tx('terrain', 'readwrite', (s) => s.put(r));
export const deleteTerrain = (id: string) => tx('terrain', 'readwrite', (s) => s.delete(id));
export const deleteTrip = async (id: string) => { await deleteTerrain(id); for (const m of (await listMemories()).filter((m) => m.tripId === id)) await deleteMemory(m.id); await tx('trips', 'readwrite', (s) => s.delete(id)); };
