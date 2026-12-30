# Phase 8 — background: harbor, CBD, ocean, atmosphere (rounds 28–30+)

Continue from round-27 (backup `index-round27.html.bak`). Work ONLY inside
/home/hatch/workspace/threejs-skate-test. Turbo. At least 3 rounds
(`screenshots/round-28.png` … `round-30.png`), `?t=6` 1600x900, 0 console
errors, no regressions, `__setTime`/`__ready`/`?hud=0` keep working,
serve/screenshot/inspect/fix yourself, sequential one Chrome.
Also verify `?t=12` and `?t=15` (background dominates late frames).

## Scope

1. **Harbor apron**: break up the flat bright concrete plane (worst at
   t=15): scanned concrete texture with joints/stains/tire marks, container
   stacks with corrugated sides + doors + markings (procedural canvas or
   CC0 texture), crates, bollards, mooring lines, ship hull detail
   (waterline, rust streaks, superstructure, containers on deck), crane
   lattice + cab + spreader + cables. Keep silhouettes readable in haze.
2. **CBD towers**: facade variety — window grid density/size per tower,
   mullion depth, some lit windows (warm), rooftop units/antennas/water
   tanks, setbacks, varied concrete/glass tint, no two identical towers.
   Keep them behind haze, not competing with foreground.
3. **Ocean (Table Bay)**: water shader — normal-perturbed waves, fresnel
   sky reflection, sun glitter path, depth-ish color gradient to horizon,
   shore foam edge. Deterministic in t (phase from scene time, not wall
   clock) so __setTime stays reproducible.
4. **Atmosphere**: height-layered coastal haze instead of uniform fog —
   denser near harbor/ocean level, thinner at mountain top; warm late-
   afternoon tint; Table Mountain vegetation detail (fynbos speckle/
   strata contrast) so it stops reading as bare rock slab; keep sky/HDRI
   agreement from phase 4.

Only CC0 new assets, recorded in ASSETS.md, local paths. Prefer reusing
existing scanned textures.

## Reporting

Append Phase 8 to REPORT.md: per-round findings/fixes, assets added,
honest remaining-CG list. Kill server/Chrome.
