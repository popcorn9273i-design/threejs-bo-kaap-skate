# Phase 6 — vehicles & street props as real models (rounds 19–21+)

Continue from round-18 scene (backup `index-round18-vendored.html.bak`;
phase 5 vendored three.js into `vendor/`, added `?hud=0`, `window.__ready`,
`export-video.mjs`, and exported `bo-kaap-skate.mp4` 1280x720).
Work ONLY inside /home/hatch/workspace/threejs-skate-test. Turbo mode.
At least 3 screenshot rounds (`screenshots/round-19.png` … `round-21.png`),
main frame `?t=6` 1600x900, 0 console errors, no regressions to phases
1–5, deterministic `__setTime`/`__ready`/`?hud=0` must keep working.
Serve/screenshot/inspect/fix yourself. Memory care: sequential, one Chrome.

## 1. Check for CC0 vehicle/prop models first

Query Poly Haven models API (`https://api.polyhaven.com/assets?t=models`)
and ambientCG (`type=3DModel`) with descriptive User-Agent for cars,
minibus/van, bins, crates, plant pots, signs. Only CC0, no accounts, no
scraping. If a good glTF car/van exists at sane polycount/size, download to
`assets/models/`, record in ASSETS.md (name, source, URL, license, size,
where used), load via vendored GLTFLoader (vendor it + deps if needed),
scale/orient/paint to match the parked sedans/minibus, keep contact shadows
and wet-road reflection behavior.
If no suitable CC0 car/minibus exists, say so honestly in REPORT.md and do
the deep procedural pass in §2 instead. Do not use a model whose license is
not clearly CC0, and do not claim a real model is in use unless its file is
in `assets/` and referenced by index.html.

## 2. Deep procedural vehicle pass (fallback or complement)

Sedans + white minibus: curved body panels (beveled/lathed profiles, not
slabs), glasshouse with pillars and reflective glass + interior seats/
headrests/steering wheel, wheel arches/wells, tires with tread normal,
rims/brake discs, emissive-lens headlights/taillights, plates, mirrors,
handles, panel gaps, bumpers, dust/wear gradient low on body, contact
shadow discs, varied colors/ages. Minibus: sliding-door rail, window row,
route sign, mudflaps, worn paint. Verify with close-up cams (add
`?cam=car` / `?cam=minibus` if missing) plus main frame.

## 3. Street props

Bins (lids, ribs, wear), crates, plant pots with better foliage, street
signs, power-line hardware: insulators, junction boxes, pole steps,
transformer can on one pole. Scanned CC0 textures from existing `assets/`
where they fit; new downloads only CC0 + ASSETS.md entries, total assets
stay reasonable (<~80MB).

## Reporting

Append Phase 6 to REPORT.md: model search result (what existed / didn't),
per-round findings/fixes, assets added, honest remaining-CG list. Kill your
server/Chrome when done.
