# Phase 3 — cars, background, stoep geometry, road mirror (rounds 10+)

Continue from the existing round-9 `index.html` (backup:
`index-round9.html.bak`). Work ONLY inside
/home/hatch/workspace/threejs-skate-test. Turbo mode: serve locally and use
Chrome DevTools MCP yourself. At least 4 more screenshot-review rounds
(`screenshots/round-10.png` … `round-13.png`), main frame `?t=6` at
1600x900 for direct comparison with round 9, plus close-ups as needed.
0 console errors. Do not regress phases 1–2 (recessed windows, fine asphalt,
articulated skater/pigeons).

Targets, in priority order (from the honest round-9 assessment):

## 1. Parked cars and the white minibus

They still read as clean extruded silhouettes. Give each car: rounded body
panels with panel gaps (doors, hood, trunk), wheel arches with real wheels
(tire tread ring, rim with spokes/hub, brake disc hint), side mirrors,
door handles, headlights/taillights with lens detail and slight emissive,
license plates, window glass with sky reflection and dark interior +
headrest silhouettes, bumpers integrated not glued on, subtle paint
clearcoat variation and dust on lower panels, contact shadow and wet-road
reflection under each car. Vary the 5 sedans (age, color fade, one with a
roof rack or sunroof). Minibus taxi: sliding door rail, side windows row,
route sign, mudflaps, worn white paint.

## 2. Road too mirror-like

Round 9's wet road reflects almost like still water; the reflection is
stronger than the road itself. Dial the Reflector/puddle blend back so
asphalt texture and roughness read through the reflection, break reflections
with ripple distortion scaled by distance, and keep puddle edges irregular.
Target: wet street after rain, not a lake. Compare directly against
round-9.png in your round notes.

## 3. Stoep / sidewalk slope intersection

Level stoep slabs meet the sloped sidewalk leaving dark triangular plinth
bases. Rework so each house frontage resolves cleanly: stepped stoep levels
following the slope, cheek walls that taper with the hill, plinth height
varying per house instead of one slab, and no floating or buried corners.
Check both sides of the street in the frame.

## 4. Background CBD, harbor, mountain

Distant towers/cranes are minimal blocks. Add: window-grid emissive/texture
variation on CBD towers with a few lit windows, rooftop details, harbor
quay edge, container stacks in muted colors, a moored ship silhouette with
superstructure, crane lattice detail, shoreline foam/waterline, and Table
Mountain rock strata + vegetation texture variation so it stops reading as
a smooth ramp. Keep haze so it stays background, not foreground.

## 5. Faces / hands / fabric micro-detail (close-up pass)

Skater and residents: eyes/brows/mouth hints that survive at close range
without going uncanny, ear shapes, skin roughness variation; fingers with
knuckle segmentation and nails hint; hoodie/jeans fold normal detail
stronger at elbows/knees/waist. Verify with `?cam=skater` close-up but do
not sacrifice the main frame.

## 6. Motion feel

Replace peripheral speed-streak boxes with a subtler treatment: slight
radial/post blur at frame edges if feasible in the composer, or remove
streaks entirely and rely on FOV + camera shake + pigeon burst. Judge from
the screenshot: if it reads as scratches on the lens, remove it.

## Reporting

Append a Phase 3 section to REPORT.md: per round what the screenshot
showed, what changed, and an honest final list of what still looks CG and
what the next phase would need (e.g. real cloth, scanned textures).
Do not claim a round unless its PNG exists and is not blank. Kill your
local server when done.
