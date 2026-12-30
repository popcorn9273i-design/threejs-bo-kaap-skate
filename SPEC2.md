# Phase 2 — kill the toy look (rounds 6+)

Continue from the existing `index.html` (round 5 state; backup:
`index-round5.html.bak`). Work ONLY inside
/home/hatch/workspace/threejs-skate-test. Turbo mode: run commands, serve
locally, and use Chrome DevTools MCP yourself. Do not rebuild the scene from
scratch; upgrade the three named weaknesses below, in this priority order,
running your own screenshot-review-and-fix loop for at least 4 more rounds
(`screenshots/round-6.png` … `round-9.png`, more if a round still shows a
major defect). Main comparison frame stays `?t=6` at 1600x900 so rounds are
comparable with round 5. You may add a `?cam=close` (or similar) framing for
detail checks, but the numbered rounds are the `?t=6` frame.

## 1. Characters and pigeons (biggest toy factor)

- Skater: replace primitive-looking limbs with tapered, jointed forms
  (lathe/tube segments with varying radius, elbow/knee joints that bend
  naturally in the crouch). Hoodie with a real hood resting on the back,
  fabric fold shading (procedural normal/roughness variation or displaced
  geometry), cuffs, hem, drawstrings. Helmet with vents, rim and chin strap.
  Backpack with shoulder straps over the hoodie, zips, slight sag. Jeans
  with seams, cuffs and knee creasing. Shoes with sole, toe cap and laces.
  Hands with fingers (simple tapered segments are fine), skin tone, and a
  partly visible face/neck under the helmet. Check the pose anatomically in
  the screenshot: weight over the board, arms counterbalancing, no floating
  or interpenetrating parts, contact shadow under board and shoes.
- Seated people: vary skin tone, hair, clothing colors and posture per
  person; heads with hair shapes, arms resting naturally, legs bent over the
  stoep edge with shoes. No two identical mannequins.
- Pigeons: plump body, small head with beak and eye, neck iridescence tint,
  layered tail feathers, wings built from feather-like tapered planes with
  per-bird flap phase; feet tucked in flight, standing birds pecking/walking
  before the burst. They must read as birds at screenshot distance, not
  paper planes.

## 2. Windows and facades (flat, no depth)

- Recess every window into the wall: frame box with depth, sill, lintel,
  mullions, and glass set back behind the facade plane.
- Glass with varied reflectivity: some sky-reflecting, some dark interior,
  some with curtains/blinds (procedural texture), one or two warm-lit
  interiors. No uniform black rectangles.
- Shutters where present get slats and hinges; doors get panels, handle,
  step wear.
- Facade aging: plaster color variation per house (slightly desaturate the
  candy colors), streaks under sills, corner wear, hairline cracks, gutters
  and downpipes, roof parapet coping. Stoeps vary instead of identical
  shelves.

## 3. Asphalt foreground grain (too coarse near camera)

- Raise asphalt texture resolution and shrink aggregate scale so the
  foreground reads as fine wet tarmac, not gravel carpet: higher-res canvas
  (1024+), finer noise octaves, lower normalScale, anisotropy at renderer
  max, correct mipmapping.
- Add a second detail scale (fine grain overlay) so near and far road both
  hold up; keep puddle reflections but with softer, irregular edges and
  roughness variation inside puddles; hairline cracks stay hairline.
- No visible tiling repeat in the `?t=6` frame.

## Overall grade (only after the three above)

- Slightly warmer low sun, softer shadow edges, gentle atmospheric haze so
  the harbor end of the street falls off; house colors rich but not candy.
- Keep 0 console errors, keep the 16s loop and `?t=`/`__setTime` hooks,
  keep headless-CPU performance sane (reuse geometry/materials).

## Reporting

Append a Phase 2 section to `REPORT.md`: per round, what the screenshot
showed, what you changed, and an honest final assessment of what still looks
CG. Do not claim a round unless its PNG exists and is not blank. Kill your
local server when done.
