# Roadmap phases 6–10 (Pop approved 29 Dec 2026 ~04:25, autonomous overnight)

Context: Bo-Kaap Three.js skate scene, phases 1–4 done (rounds 1–18),
phase 5 = 16s video export (SPEC5.md, running when this was written).
Pop said: continue the project to phase 10 while he sleeps. No questions
to Pop; make reasonable choices, checkpoint everything in files.

## Rules for every phase
- Work only in /home/hatch/workspace/threejs-skate-test, agy Turbo
  (GEMINI_FORCE_FILE_STORAGE=true ~/.local/bin/agy, Hydrogen XHigh for
  scene phases), agy serves/screenshots/inspects/fixes itself.
- Backup index.html before each phase (index-round<N>.html.bak).
- Write SPEC<N>.md first, at least 3 screenshot rounds per scene phase at
  ?t=6 1600x900, 0 console errors, no regressions, append phase to
  REPORT.md with honest remaining-CG list. Verify final screenshot
  yourself (coordinator) before next phase.
- Only CC0/clearly-licensed assets, recorded in ASSETS.md, local relative
  paths, no hotlinking, no accounts, no purchases, no publishing/git push.
- Memory care: sequential work only, one Chrome, stream frames to disk;
  a previous run was OOM-killed after finishing. If a phase run dies,
  check what landed, resume from checkpoint once; if it fails twice,
  record honestly in REPORT.md and move to next phase (restore backup if
  index.html is broken).
- Deterministic __setTime must keep working after every phase.

## Phase 6 — vehicles & street props as real models
Replace/improve procedural sedans + minibus with CC0 glTF models if good
ones exist via Poly Haven/ambientCG APIs (check models catalog); if no
suitable CC0 car/minibus exists, say so honestly and instead do a deep
procedural vehicle pass: body panel curvature, glasshouse, wheels/tires,
lights with emissive lenses, plates, mirrors, dust/wear, contact shadows.
Same for street props: bins, crates, plant pots, signs, power-line
hardware (insulators, junction boxes). Rounds 19–21+.

## Phase 7 — people: rigged character quality
Improve skater + residents toward rigged-character quality: proportions,
joint deformation (no candy-wrapper elbows/knees), hands/feet, clothing
wrinkle normal detail that follows flexion, hair cards for skater under
helmet edges, face detail at ?cam=skater. If a clearly-CC0 rigged human
glTF is available via the APIs and can be posed with existing animation
without breaking determinism, evaluate it in one round and keep whichever
looks better; otherwise procedural pass and say why. Rounds 22–24+.

## Phase 8 — background: harbor, CBD, ocean, atmosphere
Harbor apron clutter (containers with scanned texture, crates, bollards,
ship hull detail), CBD facade variety (window grids, rooftop units, lit
windows), ocean water shader (waves, fresnel, sun glitter, shore foam),
height-layered coastal haze instead of uniform fog, Table Mountain
vegetation detail. Rounds 25–27+.

## Phase 9 — light & post: cinematic finish
Velocity-based motion blur (or improved approximation), subtle depth of
field focused on skater, film grain + halation, color grade toward late
afternoon film, shadow quality/contact shadows, bloom tuning, lens
vignette/chromatic aberration kept subtle. Verify ?t=6 and timeline
frames; performance must still render deterministically. Rounds 28–30+.

## Phase 10 — final: re-export + package
Final polish pass from phase 9's weakness list (1–2 rounds), re-export
bo-kaap-skate.mp4 with export-video.mjs (16s/30fps, HUD off), verify
ffprobe + check frames, write FINAL-REPORT.md (what was built phases
1–10, how to run, asset licenses, honest remaining gaps vs real footage,
reusable prompt/spec template extracted from SPEC.md–SPEC10.md), update
REPORT.md. Deliverables: index.html, bo-kaap-skate.mp4, FINAL-REPORT.md,
screenshots.
