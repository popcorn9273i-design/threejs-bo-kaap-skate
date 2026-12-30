# Phase 4 — real assets: scanned textures + HDRI, cloth/hair, skin (rounds 14+)

Continue from round-13 `index.html` (backup `index-round13.html.bak`). Work
ONLY inside /home/hatch/workspace/threejs-skate-test. Turbo mode. At least
4 screenshot rounds (`screenshots/round-14.png` … `round-17.png`), main
frame `?t=6` 1600x900, 0 console errors, no regressions to phases 1–3.

## 1. Real scanned PBR textures + real HDRI (biggest jump)

Download CC0 assets yourself via the public APIs (no key, no account, no
scraping — use the APIs with a descriptive User-Agent):
- Poly Haven: `https://api.polyhaven.com/assets?t=textures` / `?t=hdris`,
  files via `https://api.polyhaven.com/files/<id>`
- ambientCG: `https://ambientcg.com/api/v2/full_json?type=Material&...`

Get 2K (1K where 2K is huge) diffuse+roughness+normal (+AO/displacement if
present) for: wet/dry asphalt, plaster/stucco wall, concrete sidewalk,
rock/mountain, wood (doors/poles), fabric (hoodie fleece + denim if a good
match exists). Plus one late-afternoon/sunset HDRI (2K .hdr) whose sun
direction roughly matches the scene; rotate it (`scene.environmentRotation`
/ background rotation) so light and reflections agree with the existing sun.

Rules:
- Save everything under `assets/` in this folder and reference it with
  relative paths. No hotlinking at runtime.
- Write `ASSETS.md`: every asset's name, source, source URL, license (CC0),
  resolution, and where it is used. Only CC0 assets; if a source's license
  for a specific item is not clearly CC0, do not use it.
- Keep total `assets/` under ~60 MB; prefer jpg maps.
- Tint the plaster texture per house so Bo-Kaap colors stay, with real
  plaster detail underneath. Blend scanned asphalt with the existing puddle
  system; keep the round-13 mirror dial-back (road must not go back to a
  lake).
- Use the HDRI for `scene.environment` (PMREM) and, if it looks right, as
  background with the existing haze; otherwise keep the gradient sky as
  background but environment/reflections from the HDRI. Judge from the
  screenshot and say which you chose in REPORT.md.
- If a download fails, retry once via the other source; if both fail for a
  material, keep the procedural texture for that one and report it honestly.
  Do not claim a scanned texture is in use unless its file exists in
  `assets/` and is referenced by index.html.

## 2. Cloth and hair (light simulation)

- Verlet cloth (your own small solver, fixed timestep, deterministic):
  hoodie hem/drawstrings and balcony laundry flutter with wind + skater
  speed; laundry pinned at the line, free at the hem. Pre-roll the sim to
  time `t` so `?t=6` screenshots are reproducible, and `__setTime` stays
  deterministic.
- Hair cards for seated residents: alpha-textured cards (procedural alpha
  strands are fine) layered over the head, slight wind sway; vary per
  person. Skater hair stays under the helmet.
- No full-body cloth sim, no physics engine dependency.

## 3. Skin / face approximation

- MeshPhysicalMaterial skin with sheen, thickness/transmission hint, and
  wrap-lighting feel (custom onBeforeCompile wrap diffuse or equivalent);
  wet eye specular (clearcoat), lip roughness contrast. Verify with
  `?cam=skater` close-up; do not make the main frame uncanny. This is an
  approximation — say so in the report; no scanned head in this phase.

## 4. Timeline verification (final round)

After the last fix round, save `screenshots/timeline-t0.png`, `t4`, `t8`,
`t12`, `t15` (same camera, `?t=` values) and check them for animation
defects: foot push, carve, pigeon burst timing, cloth behavior, camera
path, loop seam at 16s→0. Fix anything major you find, or report it.

## Reporting

Append Phase 4 to REPORT.md: per round findings/fixes, which assets landed
(and any that failed), HDRI choice, cloth/hair/skin results, timeline check
results, honest remaining-CG list. Kill your local server when done.
