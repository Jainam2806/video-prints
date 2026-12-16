import { describe, it, expect } from 'vitest';
import { youtubeId, cleanUrl, embedFor } from '../src/player';

describe('video links', () => {
  it.each([
    ['https://youtu.be/aqz-KE-bpKQ', 'aqz-KE-bpKQ'], ['https://youtu.be/aqz-KE-bpKQ?si=abc', 'aqz-KE-bpKQ'],
    ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'aqz-KE-bpKQ'], ['https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=10s', 'aqz-KE-bpKQ'],
    ['https://www.youtube.com/watch?feature=shared&v=aqz-KE-bpKQ', 'aqz-KE-bpKQ'], ['https://youtube.com/shorts/aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
    ['https://www.youtube.com/live/aqz-KE-bpKQ?feature=share', 'aqz-KE-bpKQ'], ['youtu.be/aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
  ])('youtube id from %s', (u, id) => expect(youtubeId(cleanUrl(u)!)).toBe(id));
  it('embeds youtube as iframe, mp4 as video, drive as preview', () => {
    expect(embedFor('https://youtu.be/aqz-KE-bpKQ').kind).toBe('iframe');
    expect(embedFor('https://x.com/a.mp4').kind).toBe('video');
    expect(embedFor('https://drive.google.com/file/d/AbC_123/view?usp=sharing').src).toContain('/preview');
  });
  it('cleans what people paste', () => {
    expect(cleanUrl('  youtu.be/aqz-KE-bpKQ ')).toBe('https://youtu.be/aqz-KE-bpKQ');
    expect(cleanUrl('hello')).toBeNull(); expect(cleanUrl('')).toBeNull();
  });
});
