# Three.js skate test — Bo-Kaap prompt-pattern experiment

You are the builder agent (Antigravity / agy, Turbo mode). Work ONLY inside this
project folder: /home/hatch/workspace/threejs-skate-test
Do not read or write anything outside it. You may run terminal commands, start a
local static server, and use the Chrome DevTools MCP tools yourself.

## Goal

Build a 16-second looping skateboarding shot in Three.js that looks like real
footage, not a low-poly demo, then run a screenshot-review-and-fix loop on your
own work: build, serve, open in Chrome, screenshot at full resolution, look at
the screenshot, fix anything flat / plastic / toy-like, and repeat for at
least 3 rounds before finishing.

## The scene spec (follow it layer by layer)

The street: a steep hill in Bo-Kaap, Cape Town, running straight down to the
harbor. Two-storey houses on both sides painted in bright pink, yellow, mint
and lilac, flat roofs, small balconies, wooden doors, potted plants on the
steps. Power lines crossing above the road, wooden poles, a few parked old
cars and a white minibus. Table Mountain rises behind the houses, the ocean
and the city sit at the bottom of the hill.

The ground: wet asphalt after rain with puddles that reflect the houses and
the sky, cracks, loose gravel near the curb. Use PBR materials with real
roughness and normal maps on every surface. Generate procedural canvas
textures (asphalt, plaster walls, roof, wood) with matching roughness/normal
variation — no flat untextured color blocks.

The skater: a rider in a red hoodie, black backpack, dark jeans and a white
helmet, crouched low on a longboard. Animate a real riding pose, small balance
shifts, one foot push at the start, slight carve left and right on the way
down. Build the rider from articulated parts (torso, head+helmet, arms with
elbows, legs with knees, shoes) posed crouched — not a capsule or a stick.

Life in the scene: a flock of pigeons on the road that bursts into the air as
he passes, laundry hanging on a balcony, a few people sitting on the steps.

The camera: follow cam behind and slightly above him, moving at his speed,
light shake on the rough parts, the horizon tilting a little in the carves.

The light: late afternoon sun low on the right, long warm shadows, soft haze
over the harbor. Use an HDRI-like sky (procedural gradient sky + environment
lighting is fine), real-time shadows, screen-space-style reflections on the
wet road (a Reflector plane blended under the asphalt, or env-mapped puddles
with mirrored house colors), bloom on the sun glints, filmic tone mapping
(ACES) and subtle motion blur feel (slight camera FOV/speed streaks are an
acceptable substitute if real motion blur is impractical).

## Deliverables in this folder

- `index.html` — the whole scene, self-contained except Three.js from a CDN
  (import map, pinned version). No build step. It must run from a plain static
  server.
- `screenshots/round-1.png`, `round-2.png`, `round-3.png` (and more if you do
  more rounds) — full-resolution screenshots YOU took via Chrome DevTools,
  one per review round, at a good moment of the shot.
- `REPORT.md` — short: what you built, what each screenshot round showed, what
  you fixed each round, and honestly what still looks CG / toy-like.

## Review-loop requirements

1. Add a deterministic frame hook for review: `?t=<seconds>` in the URL (and/or
   `window.__setTime(t)`) freezes the animation at that time so screenshots
   are comparable across rounds. Default (no param) plays the 16s loop.
2. Serve the folder yourself (e.g. `python3 -m http.server 8765` in the
   background) and open `http://localhost:8765/?t=6` (pick a time where the
   skater, houses, wet road and pigeons are all visible) with the Chrome
   DevTools MCP `new_page` tool. Resize the page to at least 1600x900 if the
   tools allow it.
3. Take the screenshot with `take_screenshot`, saving it to
   `screenshots/round-N.png`, and actually LOOK at it. Check the console for
   errors too. If the page is blank or erroring, fix that first — a blank
   screenshot is not a round.
4. Before adding anything new, fix anything that looks flat, plastic or like
   a toy: flat colors, missing shadows, floating objects, wrong scale,
   mirror-too-perfect road, stiff rider, empty sky, missing depth/haze.
5. Repeat for at least 3 rounds total. Each round must change something
   visible based on the previous screenshot, and REPORT.md must say what.

## Constraints

- Stay inside this folder. No git, no publishing, no installing global
  packages. Local server on localhost only, kill it when done.
- Keep it performant enough for headless Chrome on CPU: cap pixel ratio,
  reuse geometries/materials, no thousand-object shadow maps.
- If a CDN is unreachable from the browser, download the Three.js module into
  this folder with curl and reference it locally instead — and note it in
  REPORT.md.
