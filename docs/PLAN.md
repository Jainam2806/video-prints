# Plan

## Principles
Free to run · works on iPhone + Android browsers (PWA) · local-first · scanning must feel instant · prints keep working for decades.

## Phase 0 — prove scanning on real prints (do this before anything else)
**Status:** tooling done (in-app 🧪 Test lab + `npm run stress`); real-print measurement is waiting for you.
**Lesson learned:** the first matcher (global perceptual hash) passed synthetic benchmarks but failed on real photos (correct and wrong photos scored alike → "nothing happens"). Replaced with ORB keypoints + homography verification (`src/vision.ts`), tested on real photographs (`tests/vision.test.ts`, fixtures in `tests/fixtures`). Still to measure: YOUR prints from your shop on YOUR phone — use `?lab`.
Known limits: textureless photos; libraries beyond a few thousand photos need a faster index (embeddings/LSH).

1. Deploy (push to `main` → GitHub Pages, needs HTTPS for the phone camera). Import ~40 photos from iPhone Photos with **＋ Memory** (multi-select).
2. 🧪 → **Print test sheet** → print at your Xerox shop (once with QR, once without). Scan them in daylight/indoor, tilted, with glare, using the lab; copy the results JSON back to me.
3. Record: success rate, time-to-match, false positives. Target ≥95% / <1.5 s / 0.
4. If <95%: upgrade `compare()` to ORB/AKAZE feature matching (OpenCV.js) or a small on-device embedding model — API in `src/fingerprint.ts` is isolated for this. Else keep the QR-in-border as primary.

## Phase 1 — personal MVP (this repo, v0.1)  ✅ mostly done
3D world, trips, memories, QR + image scan, player, local storage.
Remaining: PWA manifest + offline cache, bulk import (many photos at once), export/import backup, edit/relink video.

## Phase 2 — family sharing (free cloud)
Cloudflare Pages Functions + D1 (metadata) + R2 (thumbnails). Share a read-only link per trip/memory so a relative's phone can scan a print without an account.

## Phase 3 — delight
Real terrain from Natural Earth/elevation tiles for known places, day/night + weather matching the trip season, walking camera, print-sheet export (PDF with QR in margin), iOS "add to Home Screen" polish.
