# Plan

## Principles
Free to run · works on iPhone + Android browsers (PWA) · local-first · scanning must feel instant · prints keep working for decades.

## Phase 0 — prove scanning on real prints (do this before anything else)
1. Take ~40 photos from iPhone Photos, get them printed at your usual shop (4x6 + one A4 contact sheet).
2. Upload originals in the app, scan the prints in daylight/indoor, tilted, with glare.
3. Record: success rate, time-to-match, false positives. Target ≥95% / <1.5 s / 0.
4. If <95%: upgrade `compare()` to ORB/AKAZE feature matching (OpenCV.js) or a small on-device embedding model — API in `src/fingerprint.ts` is isolated for this. Else keep the QR-in-border as primary.

## Phase 1 — personal MVP (this repo, v0.1)  ✅ mostly done
3D world, trips, memories, QR + image scan, player, local storage.
Remaining: PWA manifest + offline cache, bulk import (many photos at once), export/import backup, edit/relink video.

## Phase 2 — family sharing (free cloud)
Cloudflare Pages Functions + D1 (metadata) + R2 (thumbnails). Share a read-only link per trip/memory so a relative's phone can scan a print without an account.

## Phase 3 — delight
Real terrain from Natural Earth/elevation tiles for known places, day/night + weather matching the trip season, walking camera, print-sheet export (PDF with QR in margin), iOS "add to Home Screen" polish.
