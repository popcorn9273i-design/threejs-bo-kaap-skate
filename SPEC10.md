# Phase 10 — final polish, re-export, package (rounds 35–36 + video)

Continue from round-34 (backup `index-round34.html.bak`). Model: Helium High
(Pop switched 29 Dec; note in REPORT/FINAL-REPORT). Work ONLY inside
/home/hatch/workspace/threejs-skate-test. Turbo, sequential one Chrome,
quota-efficient. 0 console errors, deterministic __setTime/__ready/?hud=0.

## 1. Final polish (1–2 rounds, round-35/36 at ?t=6 1600x900)

From phase-9 weakness list, only cheap wins that cannot break the scene:
any obvious silhouette/clipping/grade defect visible in round-34 views,
loop-seam check t=15.9→0, HUD-off check. No new systems. If nothing is
clearly broken, one verification round is enough — say so honestly.
Serve/screenshot/look/fix yourself.

## 2. Re-export video

Use existing export-video.mjs (resume-capable, 1280x720, HUD off):
render 480 frames 30fps deterministic, encode bo-kaap-skate.mp4
(libx264, yuv420p, crf 17, faststart), overwriting phase-5 mp4 only after
successful encode (keep phase-5 copy as bo-kaap-skate-phase5.mp4 until
verified, then delete it). Benchmark was ~16.4s/frame SwiftShader, so
expect ~2h; stream frames to disk, sequential, log progress. If killed,
resume from frames/ (do not restart). Verify ffprobe (16.0s, 480 frames,
1280x720, h264), extract screenshots/final-check-t{0.5,3,6,9,12,15}.png,
LOOK at them, freezedetect/signalstats sanity, delete frames/ after verify.

## 3. FINAL-REPORT.md

Write FINAL-REPORT.md: what was built phases 1–10 (rounds, models used incl.
Hydrogen→Helium switch, quota/restart interruptions honestly), how to run
(index.html local server, ?t=, ?hud=0, export-video.mjs), asset licenses
(summary + ASSETS.md pointer), deliverables list with sizes, honest
remaining gaps vs real footage, and the reusable prompt/spec template
extracted from SPEC.md–SPEC10.md (layered scene spec + screenshot-fix loop
+ deterministic frame hook + real CC0 assets + weakness-list-driven phases).

Append Phase 10 to REPORT.md. Kill server/Chrome when done.
