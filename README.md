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
1. **QR** (always reliable): every photo has a printable QR (photo → ⋯ More → Save QR); jsQR reads it from the camera frame.
2. **Print recognition**: each photo gets ORB keypoints (computed the first time you open the scanner, then cached). The camera frame's keypoints are matched against your photos and the match must agree on **one plausible perspective** of the print (RANSAC homography; mirrored/degenerate fits are rejected). Two consecutive confident frames open the video.
   Tested on real photographs photographed-as-prints (tilt, glare, dim, far, blur, paper border): 0 wrong matches, ≥90% of frames matched, ≈5 s from tapping Scan to the video playing in a headless-browser run, including the one-time engine load.
   Very plain photos (empty sky/sea) have no keypoints → the app tells you to use their QR code.
   Engine: OpenCV.js, lazy-loaded only when scanning (≈4 MB over the wire, cached after the first time).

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
