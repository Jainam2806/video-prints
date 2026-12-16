# Staying completely free — honest numbers

Volume: ~100s of photo+video pairs/trip × 5–6 trips/yr. Phone videos ≈ 30–300 MB each → **hundreds of GB per year.**
No genuinely free host stores that much *and* serves originals. So we split the problem:

| Thing | Size | Where (free) | Notes |
|---|---|---|---|
| App (static site) | ~1 MB | **Cloudflare Pages** or GitHub Pages | unlimited bandwidth on CF Pages |
| Photo thumbnails + fingerprints + metadata | ~100–200 KB/photo → ~100 MB/yr | v1: your device (IndexedDB). v2: **Cloudflare R2 (10 GB free) + D1/KV** or Supabase free (1 GB) | years of headroom |
| **Videos** | hundreds of GB/yr | **Unlisted YouTube** (free, unlimited, up to 4K/8K) — app stores only the link | re-encoded by YouTube, so "highest quality" = YouTube's 4K, not your bit-exact original |
| Original masters | — | stay in **iPhone Photos / iCloud** + (optional) Google Drive 15 GB | the app never needs to hold them |

## Trade-offs to decide together
- **Highest quality**: bit-exact originals cannot live free at this volume. YouTube 4K is the best free *playback* quality.
  Alternative: self-host on Oracle Cloud "Always Free" (≈200 GB disk, 10 TB/mo egress) — truly original files, but you run a server and the free tier can be reclaimed.
- **Link longevity**: a print lasts decades. The QR/ID points to *your* app, which maps to the video; if YouTube ever changes, you re-link in one place and every printed photo keeps working.
  Keep the exported JSON backup (Settings → Export, planned).
- **Privacy**: unlisted ≠ private; anyone with the link can watch. Fine for family; don't put sensitive clips there.
- **Nominatim** (OpenStreetMap) geocodes trip places; free, rate-limited, called only on trip creation.
