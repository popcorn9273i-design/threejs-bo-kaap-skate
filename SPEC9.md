# Phase 9 — light & post: cinematic finish (rounds 32–34+)

Continue from round-31 (backup `index-round31.html.bak`). Work ONLY inside
/home/hatch/workspace/threejs-skate-test. Turbo. At least 3 rounds
(`screenshots/round-32.png` … `round-34.png`), `?t=6` 1600x900, 0 console
errors, no regressions, deterministic `__setTime` (all post effects driven
by scene time / fixed seed, never wall clock or Math.random per frame),
`__ready`/`?hud=0` keep working, serve/screenshot/inspect/fix yourself,
sequential one Chrome. Verify timeline t=1/6/12/15 in final round.
Render cost matters: phase-10 re-export is 480 SwiftShader frames at
1280x720; keep added passes cheap (half-res where sensible) and note cost.

## Scope

1. **Motion blur**: velocity-based if feasible cheaply (camera+skater
   velocity reprojection approximation), else improve current radial edge
   blur: scale with skater speed/carve, protect center subject, no smearing
   HUD/static foreground poles into streaks. Judge at t=6/12.
2. **Depth of field**: subtle, focus locked on skater distance; background
   CBD/harbor softens slightly, foreground curb slight softness; no halo
   bleeding around skater silhouette. Half-res blur composite acceptable.
3. **Film finish**: fine grain (deterministic per-frame seed from t),
   halation around bright sky/windows, warm late-afternoon grade (lifted
   shadows slightly teal, warm highlights, protect Bo-Kaap colors from
   clipping), gentle vignette, very subtle chromatic aberration at edges.
   Keep it tasteful — film, not filter demo. Compare round-31 vs final.
4. **Light/shadow**: shadow map quality/contact shadows under skater/cars/
   props, sun intensity/angle vs HDRI agreement, bloom threshold tuning so
   only sky/speculars bloom, exposure/ACES balance, wet-road reflection
   intensity sanity (not a lake).

Vendor any extra three addons locally (no CDN). CC0-only assets if any,
ASSETS.md.

## Reporting

Append Phase 9 to REPORT.md: per-round findings/fixes, post chain order,
render-cost note, honest remaining-CG list. Kill server/Chrome.
