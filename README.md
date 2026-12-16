# video-prints

Print your best vacation photos. **Scan the print with your phone → its video plays.**
Your trips live in a 3D world: every trip is a procedurally generated island (tropical, alpine, desert, arctic, forest),
placed on an ocean map by its real latitude/longitude. Fly in and every photo–video pair stands on the island as a polaroid.

Personal / family use. **Zero running cost** (printing excluded).

```
npm install
npm run dev        # http://localhost:5173  (camera needs HTTPS or localhost)
npm test           # fingerprint matching tests
npm run build      # static site in dist/ → deploy to Cloudflare Pages / GitHub Pages
```

## How to use it (3 taps)
1. **Add pair** → choose a photo → paste its video link (YouTube *unlisted*) or pick a video file → **Save pair**. Pick many photos at once and it walks you through them one by one.
2. Print the photo.
3. **Scan a print** → point the camera at it → the video plays full-screen.

Each trip is an island (3D) or a **Grid** — tap any photo to play its video; photos without one show a ＋ and a nudge.
Developer tools: add `?lab` to the address for the Phase 0 test lab.

## How scanning works
1. **QR** (always reliable): every memory has a printable QR; jsQR reads it from the camera frame.
2. **Image recognition** (the magic): at upload time each photo gets a fingerprint (DCT perceptual hash + colour layout).
   The scanner compares several crops of the camera frame against your library and requires two consecutive confident hits
   with a margin over the runner-up. Tested against synthetic prints (exposure/colour shifts, noise, white border).
   The scanner tries many views of each frame (aspect × zoom × rotation) and compares with a glare-tolerant trimmed distance.
   Synthetic stress tests: ~100% for rotation/tilt/blur/distance, **0 wrong matches**. `npm run stress` prints the table.
   **Not yet validated on real prints from your local shop — use the 🧪 Test lab (Phase 0), see [docs/PLAN.md](docs/PLAN.md).**

## Deploy free (HTTPS is required for the phone camera)
Repo → Settings → Pages → Source: *GitHub Actions*. Every push to `main` tests, builds and publishes.

## Status (v0.1)
| Area | State |
|---|---|
| 3D world + trip islands, procedural terrain/trees/water | ✅ working |
| Add trip (place search → map position), add memory, local IndexedDB | ✅ working |
| Scanner (QR + image match), player (YouTube / Drive / mp4 / local file) | ✅ built, needs real-phone testing |
| Family sharing across devices, free cloud sync | ⏳ Phase 2 |
| Perspective-robust matching (feature matching/embeddings) | ⏳ only if Phase 0 shows it's needed |

See [docs/PLAN.md](docs/PLAN.md) (roadmap) and [docs/FREE-STACK.md](docs/FREE-STACK.md) (how it stays free, honest limits).
