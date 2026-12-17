import { describe, it, expect } from 'vitest';
import { inWindow, ALL } from '../src/landmarks';

const names = (lat: number, lon: number) => inWindow(lat, lon, 100).map((i) => i.lm.name);
describe('famous places on a trip', () => {
  it('a trip to Agra shows the Taj Mahal', () => expect(names(27.1767, 78.0081)).toContain('Taj Mahal'));
  it('a trip to New York shows the Statue of Liberty and the Empire State Building', () => { const n = names(40.7, -74.02); expect(n).toContain('Statue of Liberty'); expect(n).toContain('Empire State Building'); });
  it('Paris → Eiffel Tower; Reasi → Chenab Bridge; Everest base → Mount Everest; Niagara → falls', () => {
    expect(names(48.8566, 2.3522)).toContain('Eiffel Tower'); expect(names(33.15, 74.88)).toContain('Chenab Bridge');
    expect(names(27.99, 86.93)).toContain('Mount Everest'); expect(names(43.08, -79.07)).toContain('Niagara Falls');
  });
  it('places far away are not included', () => { expect(names(27.1767, 78.0081)).not.toContain('Eiffel Tower'); expect(names(-33.86, 151.21)).toEqual(['Sydney Opera House']); });
  it('positions put the landmark where it really is (north = -z, east = +x)', () => {
    const taj = inWindow(27.1767, 78.0081, 100).find((i) => i.lm.name === 'Taj Mahal')!; expect(taj.x).toBeGreaterThan(0); expect(taj.z).toBeLessThan(1); // Taj is east of Agra centre
  });
  it('crowded skylines get less room so models do not overlap', () => { const mid = inWindow(40.75, -73.98, 100).filter((i) => ['Empire State Building', 'Chrysler Building'].includes(i.lm.name)); mid.forEach((m) => expect((m as { room?: number }).room).toBeLessThan(6)); });
  it.each([
    ['Delhi', 28.6139, 77.209, ['India Gate', 'Qutub Minar', 'Lotus Temple']], ['Amritsar', 31.634, 74.8723, ['Golden Temple (Harmandir Sahib)']],
    ['Mumbai', 18.94, 72.835, ['Gateway of India']], ['Hyderabad', 17.385, 78.4867, ['Charminar']], ['Jaipur', 26.9124, 75.7873, ['Hawa Mahal']],
    ['Kolkata', 22.5726, 88.3639, ['Victoria Memorial', 'Howrah Bridge']], ['Madurai', 9.9252, 78.1198, ['Meenakshi Amman Temple']], ['Agra', 27.1767, 78.0081, ['Taj Mahal']],
  ] as const)('India: a trip to %s shows %j', (_c, lat, lon, want) => { const n = names(lat, lon); for (const w of want) expect(n).toContain(w); });
  it('catalogue has 60+ landmarks', () => expect(ALL.length).toBeGreaterThan(60));
});
