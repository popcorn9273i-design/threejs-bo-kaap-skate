# Bo-Kaap Skate Scene — Build & Verification Report

## What Was Built in `index.html`

- **Steep Bo-Kaap Street & Environment**: Self-contained Three.js (`0.170.0` loaded cleanly from `unpkg.com` via import map, no build step) downhill street (`SLOPE = 0.165`) lined with terraced two-storey Bo-Kaap houses in pink, yellow, mint, lilac, coral, and green with recessed wooden doors, shuttered/muntined windows, wrought-iron balconies, swaying laundry lines, fronded potted plants on stepped stoeps, people seated on steps, wooden utility poles with catenary overhead power lines, sculpted parked sedans, and a white minibus taxi.
- **Wet Asphalt & Planar Reflections**: Procedural 512x512 canvas PBR maps (diffuse, roughness, normal map from height field, hairline cracks, curb gravel, and puddle mask) paired with a Three.js `Reflector` (`roadReflector`) using Fresnel-weighted planar reflections and subtle breeze ripples.
- **Table Mountain, CBD & Harbor Ocean**: Sculpted Table Mountain massif with vertical cliff buttresses, flat plateau, and tablecloth cloud wisps behind the right-hand houses, Signal Hill/Lion's Head on the left flank, lower Cape Town CBD buildings, red harbor cranes, and normal-mapped Table Bay ocean water at the bottom of the hill.
- **Articulated Skater & Life**: Articulated rider in a red hoodie, contoured black backpack, dark jeans, skate shoes, and white helmet riding a longboard down a deterministic `0–16s` loop (`?t=<seconds>` and `window.__setTime(t)`), with 16 swept-wing pigeons that burst into flight as the skater approaches.
- **Lighting & Post-Processing**: Procedural late-afternoon gradient sky dome + `PMREMGenerator` environment map, tracking directional sun shadows (`2048x2048`), warm street-wall bounce and harbor fill lights, `FogExp2` coastal haze, `EffectComposer` with `UnrealBloomPass` and `ACESFilmicToneMapping`, and a speed-reactive follow cam with carve roll and road shake.

## Screenshot Review Loop

All review screenshots were captured at `1600x900` via Chrome DevTools MCP at `http://127.0.0.1:8765/?t=6` with **0 console errors**.

### Round 1 (`screenshots/round-1.png` — prior checkpoint)
- **What it showed**: Nearly completely black frame showing only a few thin pale speed-streak lines and the bottom-left HUD (`Bo-Kaap, Cape Town · 6.00s / 16.00s`). `index.html` had been edited after that capture before the previous session was interrupted.

### Round 2 (`screenshots/round-2.png` — baseline verification)
- **What it showed**: The scene rendered without console errors, exposing two major geometry/lighting bugs and several toy-like defects:
  1. **Inverted hill slope sign**: `roadY(z) = z * SLOPE` descends along `-Z`, but `roadMesh`, `roadReflector`, sidewalks, curbs, cars, minibus, and `skaterRoot` used `+SLOPE_ANGLE` instead of `-SLOPE_ANGLE`, turning the road into an uphill ramp into the sky that hid Table Mountain, the CBD, and the ocean while clipping parked cars.
  2. **Black PMREM environment map**: `PMREMGenerator.fromScene(envScene, 0.02)` clipped the radius-1100 `skyGeo` at its default `far = 100`, leaving `scene.environment` pitch black and crushing shadowed plinths, stoeps, and the skater's dark clothing.
  3. **Visual defects**: Milky high-coverage puddles with excessive `0.032` UV distortion, boxy 2-cube cars, flat plank-wing pigeons, dodecahedron potted plants, blocky backpack, and stray stick-like speed streaks cutting across houses.

### Round 3 (`screenshots/round-3.png`)
- **What was fixed**:
  - Corrected slope rotation to `-SLOPE_ANGLE` across the road, reflector (`-Math.PI / 2 - SLOPE_ANGLE`), sidewalks, curbs, slope-anchored cars/minibus, and skater; fixed `puddleShader` world normal to `(0, cos, -sin)`.
  - Fixed PMREM capture using a radius-42 `envSkyGeo` inside `far = 100`, raised `hemiLight` / `bounceLight`, added `harborFill`, and lifted crushed dark material albedos (`plinthMat`, `jeansMat`, `backpackMat`).
  - Sculpted sedans and minibus with `ExtrudeGeometry` profiles, replaced pigeon wing planks with tapered swept wing shapes, upgraded plants to multi-frond clusters, rounded the backpack with pocket/zipper detail, and pushed speed streaks to subtle viewport edges.
- **What it showed**: The downhill street, wet house reflections, and harbor framing now worked properly, but new visual flaws stood out:
  - Table Mountain loomed too close as an overly smooth green-brown diagonal ramp whose flat top was cropped above the viewport.
  - The 260m-deep harbor apron hid the ocean completely.
  - The `1x14` asphalt texture looked coarse/marbled with thick brown crack troughs.
  - Car windshields and side windows were swallowed inside the `0.05` extrusion bevel, leaving the yellow sedan looking painted solid yellow; skater hands were orange spheres and left shoe clipped slightly into the deck edge.

### Round 4 (`screenshots/round-4.png`)
- **What was fixed**:
  - Moved Table Mountain back (`z = -395`, `h <= 86`) with vertical cliff fluting so its flat tabletop and tablecloth cloud wisps read clearly in the upper-right sky.
  - Shortened `harborApron` to `82m` so Table Bay ocean is visible past the red harbor cranes.
  - Tightened asphalt PBR tiling (`2x34`) with finer grain, 1px hairline tar cracks, lower `normalScale` (`0.55`), and separate `1x12` puddle mask tiling.
  - Offset car windshields/side glass outside the extrusion bevel and added B-pillars and wheel-arch shadows; added hoodie cuffs, box hands, and raised pelvis clearance slightly on the board.
- **What it showed**: Major improvement across Table Mountain, ocean visibility, wet road reflections, and the yellow sedan—but `repeatX = 2` on the asphalt texture duplicated the baked road edge lines right down the center of the street.

### Round 5 (`screenshots/round-5.png`)
- **What was fixed**:
  - Removed the baked curb edge lines from the tiled asphalt diffuse generator so `repeatX = 2` tiles seamlessly without duplicate lines down the middle of the road.
  - Verified `?t=6` (`1600x900`) and tested `window.__setTime(1.0)`, `12.0`, and `6.0` with 0 console errors.

## What Still Looks CG / Toy-Like (Honest Assessment)

- **Characters & birds**: The skater, seated residents, and pigeons are still built from smooth geometric primitives (capsules, boxes, cones, spheres) without clothing wrinkles, facial features, or articulated hands/feathers.
- **Architecture & street trim**: Bo-Kaap house facades have uniform flat-plane windows and solid dark glass without interior depth/curtains, rain gutters, or architectural corner wear, and the level stoeps sit as crisp horizontal shelves above the sloped sidewalk.
- **Background city & harbor**: Distant Cape Town CBD towers are simple flat-shaded/textured boxes, and the harbor lacks detailed quayside structures, vessels, or shoreline foam.
- **Motion blur**: Peripheral speed streaks are thin 3D boxes near the camera edges rather than true post-process velocity motion blur.

---

## Phase 2 — Kill the Toy Look (Rounds 6–9)

Continuing from `index-round5.html.bak` inside `/home/hatch/workspace/threejs-skate-test`, all Phase 2 comparison frames were captured at `1600x900` via Chrome DevTools MCP at `http://127.0.0.1:8765/?t=6` with **0 console errors** (`?cam=skater`, `?cam=people`, `?cam=pigeons`, and `?cam=facade` close-ups plus `?t=1.0` and `?t=12.0` checks were also inspected during iteration).

### Round 6 (`screenshots/round-6.png` — Priority 1: Characters & Pigeons)
- **What was changed**:
  - Replaced capsule/box skater limbs with tapered anatomical `LatheGeometry` sleeves and denim legs driven by a 2-bone analytical IK solver locking both skate shoes onto the longboard grip tape (plus tarmac push at `t < 1.75s`) and added soft contact shadows under the board and shoes.
  - Upgraded the skater with procedural woven fleece & diagonal twill denim PBR textures (`createFabricPBR`), deformed torso fabric folds, ribbed hem/cuffs, kangaroo pocket, drawstrings, draped rear hood, sagged backpack with curved `TubeGeometry` shoulder straps and zippers, sculpted face/jaw/nose/ears/neck under a vented helmet with Y-chin straps, articulated palm/thumb/4-finger hands, and detailed skate shoes with vulcanized sole, toe cap, and laces.
  - Rebuilt `createSeatedPerson` with 5 distinct resident presets (varied skin tones, curly/bun/cap/beanie/short hair shapes, fabric-textured outfits, and varied forward/back/side postures) placed on the front stoep edge.
  - Rebuilt the 16 pigeons with sculpted `LatheGeometry` bodies, plumage & barred-wing textures, iridescent neck rings, heads with beaks/ceres/eyes, 5-feather fanned tails, 2-segment cambered covert + 5-blade primary flight feathers with wrist flex, and pink legs/3-toed feet (foraging/pecking before burst, tucked in flight).
- **What the screenshot & close-ups showed**:
  - The overall `?t=6` skater silhouette, asymmetrical arm counterbalance, and feathered pigeons read far more naturally, and close-up inspection exposed four concrete defects:
    1. `createTaperedLimbGeo` built `LatheGeometry` from `y = 0` down to `-len`, inverting triangle winding so limbs and pigeon chests were inside-out (leaving a hollow ring on pigeon chests and making the denim ankle cuff look detached).
    2. `createSeatedPerson` used `+Math.PI / 2` for `hip.rotation.x`, rotating thighs backward into the stoep/wall instead of forward over the stoep edge.
    3. The skater's helmet vents protruded above the shell as dark boxes, IK pole vectors had `-Y` causing knees to drop down near the ankles, and hands looked slightly paddle-like.
    4. `seamT` on the thigh floated slightly outside the tapered leg mesh.

### Round 7 (`screenshots/round-7.png` — Priority 1 Fixes + Priority 2: Recessed Windows & Aged Facades)
- **What was changed**:
  - Fixed `createSeatedPerson` leg kinematics (`hip.rotation.x = -(Math.PI / 2 - 0.14)`, `knee.rotation.x = +(Math.PI / 2 - 0.18)`) so residents sit naturally with shins and shoes hanging cleanly over the stoep edge.
  - Fixed the skater's helmet vents by sculpting indented smooth recesses directly into the shell vertices above the dark EPS liner, raised the crouch pelvis height and positive-Y IK knee poles for a natural athletic skate tuck, curled the fingers into 2-segment relaxed hands, rounded the backpack front pocket, removed the floating `seamT` rod, and refined pigeon wing overlap and foraging ground height.
  - Rebuilt Bo-Kaap house facades with a true `0.22m` thick front masonry wall constructed from world-meter UV-scaled piers and spandrels around recessed door and window openings (`RECESS = 0.22`).
  - Upgraded `createWindowUnit` with painted reveal jambs, 5 varied recessed glass/interior treatments (dark sky-reflective glass, parted sheer curtains, Venetian blinds, warm-lit room glow, warm curtains), inner recessed sash frames and cross mullions, projecting stone sills and lintels, under-sill rain drip streaks, and louvered wooden shutters with angled slats and iron strap hinges.
  - Added 4-panel recessed timber doors with brass lever handles and threshold step wear, rainwater gutters and vertical downpipes with mounting brackets, varied roof parapet heights/Bo-Kaap pediments, corner wear, hairline plaster cracks, varied stoep heights/tile tops/cheek walls, and a desaturated heritage Bo-Kaap color palette.
- **What the screenshot & close-ups showed**:
  - Deep recessed windows, curtains/blinds, warm-lit interiors, seated residents' legs over stoep edges, and the athletic skate crouch transformed the mid-ground and architecture.
  - Close-ups showed the `LatheGeometry` inside-out winding bug still affecting pigeon bodies and limbs, gaps between the 7 shutter slats, downpipes ending slightly above the sloped sidewalk, and confirmed Priority 3's coarse `512x512` asphalt gravel carpet near the camera.

### Round 8 (`screenshots/round-8.png` — Winding/Shutter Fixes + Priority 3: Fine Asphalt Foreground Grain)
- **What was changed**:
  - Fixed `createTaperedLimbGeo` point ordering (bottom `-len` up to top `0`, `r >= 0`) so all `LatheGeometry` limbs, seated torsos, and closed pigeon bodies have outward front-facing normals; refined pigeon neck taper, skater shoe toe/collar fit, denser 13-slat louvered shutters with inset backing board, and extended downpipes into the sloped sidewalk.
  - Upgraded `createAsphaltPBR` to `1024x1024` with high-frequency tarmac aggregate octaves (`freq 64` and `192` + pixel grit, removing coarse macro height mounds), `1px` hairline tar cracks, lower normal height contrast (`0.85`), `normalScale (0.24, 0.24)`, `renderer.capabilities.getMaxAnisotropy()` (`16`), and proper mipmapping.
  - Added a second non-harmonic `512x512` micro-grain `detailMap` (`9.7 x 131.3` UV scale) and world-space FBM anti-tiling macro modulation via `roadMat.onBeforeCompile`, plus world-space domain-warped irregular puddle rims and interior puddle roughness variation in `puddleShader`.
- **What the screenshot & close-ups showed**:
  - The foreground asphalt now reads as fine wet tarmac with hairline cracks, organic feathered puddles, and no visible tiling repeat; pigeon chests, denim legs, and shutters look solid and properly lit.
  - Close-up skater inspection spotted a small crescent seam at the skater's back hip-to-thigh socket, and the overall scene lighting could use slightly warmer golden-hour sun, softer shadow edges, richer non-candy left/right facade hues, and gentle coastal haze toward the harbor.

### Round 9 (`screenshots/round-9.png` — Overall Grade & Final Polish)
- **What was changed**:
  - Added hip-socket and pelvis seat geometry on the skater to close the hip-to-thigh crescent seam, nudged the draped hood collar fuller behind the neck, relaxed wrist rotation, and smoothed pigeon neck color/taper blending.
  - Applied the final overall grade: slightly lower/warmer sun (`SUN_DIR (0.79, 0.22, -0.37)`, `#ffc988` at `3.55`, `#f5ba82` golden horizon), softer `PCFSoftShadowMap` shadow edges (`shadow.radius = 3.2`), gentle coastal `FogExp2('#e4c6a8', 0.0033)` haze so the harbor cranes, CBD, and Table Bay fall off naturally, `toneMappingExposure = 1.03`, slightly subdued puddle peak opacity, and richer heritage plaster tones.
- **Verification**:
  - Confirmed `screenshots/round-9.png` at `1600x900` (`?t=6`), plus `?cam=skater`, `?t=1.0` (one-foot push), and `?t=12.0` (downhill carve) with **0 console errors**.

## Honest Final CG Assessment (Post-Phase 2)

- **What improved dramatically**: The skater now reads as a natural human rider with folded fleece, denim jeans, curved backpack straps, articulated fingers, skate shoes locked onto the deck, and a believable downhill tuck; seated residents hang naturally over varied stoeps; pigeons read as plump barred rock doves with fanned flight feathers; Bo-Kaap facades have real `0.22m` recessed windows with curtains, blinds, and warm interiors; and the wet tarmac foreground holds up smoothly without gravel blobs or repeating tiles.
- **What still looks CG**:
  - **Parked cars & background CBD/harbor**: The 5 parked sedans and white minibus still use clean flat-shaded extruded silhouettes with simple box bumpers/lights, and distant Cape Town CBD towers and harbor cranes remain minimal geometric blocks without quay details or shoreline foam.
  - **Faces, hands & fabric micro-detail**: Up very close, the skater's and residents' faces lack detailed eyes/mouth/skin pores, fingers are still articulated capsule segments, and hoodie/jeans folds are vertex/normal approximations rather than dynamic cloth simulation.
  - **Stoep slope intersection**: Although stoep heights, tops, and cheek walls vary, each stoep remains a level horizontal slab meeting an angled `SLOPE = 0.165` sidewalk, leaving dark triangular plinth bases toward the downhill end of each house.
  - **Camera motion blur**: Speed is conveyed through peripheral edge streaks and subtle FOV widening rather than true per-object velocity motion blur.


---

## Phase 3 — Cars, Background, Stoep Geometry, Road Mirror, Micro-Detail & Motion (Rounds 10–13)

Continuing from `index-round9.html.bak` inside `/home/hatch/workspace/threejs-skate-test`, all Phase 3 comparison frames were captured at `1600x900` via Chrome DevTools MCP at `http://127.0.0.1:8765/?t=6` with **0 console errors** (`?t=1.0`, `?t=12.0`, plus close-up checks across cars, minibus, stoeps, background harbor/CBD/mountain, skater, and seated residents were also verified).

### Round 10 (`screenshots/round-10.png` — Priority 1: Parked Cars & Minibus + Priority 2: Wet Road Mirror Dial-Back)
- **What was changed**:
  - **Parked cars & white minibus (`createOldSedan`, `createWhiteMinibus`, `addCarWheel`)**: Replaced flat beveled extruded silhouettes with sculpted 3D-contoured lower hulls featuring semicircular wheel-arch cutouts, inner wheel-well tubs, flared arch moldings, integrated wraparound bumpers, hood/trunk/door panel gap seams, door handles, side mirrors, multi-element headlights/taillights with slight emissive lenses, Western Cape license plates (`createLicensePlateTexture`), tapered cabin greenhouses (A/B/C pillars + windshield wipers), sky-reflective tinted glass over dark cabin interiors with seat/headrest silhouettes and RHD steering wheels, `MeshPhysicalMaterial` paint clearcoat variation + lower-panel road dust vertex tinting (`createCarPaintPBR`), grooved tire tread PBR + rounded sidewalls + alloy spokes / steelie hubcaps + brake discs/calipers, and grounded road contact shadows. Varied 5 sedans across age/fade/roof rack/sunroof/hatchback/steel vs. alloy wheels, and repositioned the detailed white minibus taxi (`z = -64` on the right) with sliding door rail, row of sliding-vent side windows with passenger headrests, Cape Town route sign (`createTaxiRouteSignTexture`), blue/gold taxi stripes, mudflaps, and worn white paint.
  - **Wet road dial-back vs. `round-9.png`**: Rebalanced `createAsphaltPBR`, `roadMat`, and `puddleShader` so tarmac aggregate and roughness dominate instead of a glassy lake reflection. Reduced non-puddle `dampAlpha` to near zero (`0.012–0.032 * grainBreakup`), capped `puddleAlpha` (`<= 0.46` in Round 10, tuned to `0.50` max in Round 11), raised puddle inner roughness (`0.10–0.20`), domain-warped puddle rims for irregular organic edges, and scaled ripple/normal distortion smoothly with camera distance (`smoothstep(4.0, 52.0, camDist)`).
- **What the screenshot & close-ups showed**:
  - Compared directly against `round-9.png`, the mirror-like reflection sheet across the lower-right and foreground road is gone: wet tarmac aggregate, hairline cracks, and damp wheel tracks read clearly underneath discrete shallow puddles.
  - The mustard sedan on the left and white minibus on the right read as detailed vehicles rather than extruded blocks; close-up inspection spotted slightly protruding vertical door-seam tips near the wheel arches on the sedan and the minibus's rear license plate/taillights recessed slightly inside the `0.065` rear bevel.

### Round 11 (`screenshots/round-11.png` — Car/Road Polish + Priority 3: Stoep/Sidewalk Slope Intersections + Priority 4: CBD, Harbor & Table Mountain)
- **What was changed**:
  - Polished sedan door-seam lengths/heights and pushed minibus rear taillights and license plates cleanly outside the rear bevel; deepened `roadMat` puddle darkening (`rPuddle * 0.36`) so dark silhouettes reflect with slightly cleaner contrast inside shallow puddles.
  - **Stoep / sidewalk slope intersections (`createBoKaapHouse`, `makeSlopeBaseBlock`)**: Replaced single horizontal stoep slabs and dark rectangular plinths with `2–3` stepped terrace bays per house following `swY(x) = side * x * SLOPE`. Built each bay base and facade plinth with `makeSlopeBaseBlock` so its bottom edge hugs the sloped sidewalk cleanly (`-0.18m` into concrete) with zero hanging triangles or buried uphill corners, added tapered cheek walls along the slope, slope-grounded entry steps matched to `doorSwY`, and a weathered sandstone-grey `plinthMat` (`#878077`) with damp-course trim.
  - **Background CBD, harbor & Table Mountain**: Upgraded CBD towers with procedural window-grid diffuse/emissive maps (`createCityTowerPBR`), setbacks, rooftop penthouses, parapets, and antenna beacons; replaced minimal crane boxes with open-lattice gantry container cranes (`buildLatticeCrane`), added concrete quay seawall + bollards/fenders, muted corrugated container stacks, a moored cargo ship with flared bow and multi-tier white bridge superstructure, shoreline foam strip (`createShoreFoamTexture`), and higher-res `1024x1024` `createMountainPBR` + vertex-colored Table Mountain sandstone strata and fynbos slopes (`buildTableMountain`).
- **What the screenshot & close-ups showed**:
  - Stepped Bo-Kaap stoeps cascade cleanly down both sides of the street without dark triangular plinth cliffs, and the harbor cranes, container stacks, and CBD skyline read far richer.
  - Inspection exposed four issues: (1) `cCap.rotation.x` tilted cheek-wall stone coping opposite the cheek wall slope, (2) a right-side resident sat behind a taller uphill bay that occluded their waist/legs, (3) CBD office windows were too large/bright (`emissiveIntensity: 0.95`) for late afternoon and right-side towers partially obscured Table Mountain, and (4) shifting Table Mountain to `mOffsetX = 96` moved its smooth flank across the central harbor horizon.

### Round 12 (`screenshots/round-12.png` — Stoep/Mountain/CBD Fixes + Priority 5: Faces/Hands/Fabric + Priority 6: Motion Feel)
- **What was changed**:
  - Fixed sitter placement onto the unobstructed uphill bay (`bays[0]`) and attempted `-capAngle` on cheek caps; refined CBD towers to finer `14x36` grids with subtle late-afternoon warm window glints (`emissiveIntensity: 0.38`, `litRatio = 0.04–0.07`) and lower right-side heights; adjusted Table Mountain noise/couloir shading; brought the moored ship forward along the central quay corridor.
  - **Faces, hands & fabric (`createSkinPBR`, `addFaceDetails`, `addDetailedHand`, `createFabricPBR`)**: Added skin tonal/pore/roughness variation (`0.40–0.72` across forehead/knuckles/matte skin); added sculpted nasal bridges/tips, subtle almond eyes (sclera/iris/pupil/eyelid), brows, contoured lips, and helix/concha ears on both skater and residents; replaced coarse grid fabric weave with diagonal denim twill & fine fleece knit plus stronger draped normal/crease folds, waist bunching, elbow sleeve folds, and knee denim honeycombs; rebuilt hands with dorsal palms, 3-phalanx knuckle-segmented fingers, and fingernail hints.
  - **Motion feel**: Removed the 3D `streakGroup` box lines from the camera and added a custom `ShaderPass` (`radialMotionBlurShader`) in `EffectComposer` masked strictly to outer viewport edges (`smoothstep(0.32, 0.80, r)`), disabled in close-up `?cam=` inspections, working alongside speed-reactive FOV, carve roll, road shake, and pigeon burst.
- **What the screenshot & close-ups showed**:
  - Right-side stoep sitters are fully visible, CBD windows and edge motion blur read cleanly without lens scratches, and hoodie/jeans elbow/waist/knee folds look much more natural.
  - Close-up inspection caught three subtle defects: (1) Table Mountain still extended across the harbor horizon and lacked baked shadow contrast in its cliffs/couloirs, (2) `addFaceDetails` had eyes/mouth recessed too close to the cranium/jaw radius, `-capAngle` tilted cheek caps upward on close inspection, and `torsoGeo` left a flat top shoulder disc on the skater, and (3) `addDetailedHand` finger curl curled outward (`+side`) instead of inward toward the palm (`-side`), making pale nail tips catch light on the side.

### Round 13 (`screenshots/round-13.png` — Final Polish & Verification)
- **What was changed**:
  - Restored Table Mountain (`mOffsetX = 148, mRotY = -0.34`) so the Table Bay harbor and ocean horizon stay cleanly open down the street while Table Mountain rises behind the right-side houses with jagged ridged western cliff buttresses, `repeat(9, 7)` rock strata/fynbos texture, and baked directional sun + couloir crevice AO in vertex colors.
  - Extruded cheek-wall coping caps (`capSlope`) directly from the cheek-wall top slope vertices so zero angle mismatch is possible.
  - Pushed `addFaceDetails` features (`zSurf = 0.095`) cleanly onto the facial surface with rounded muted lip spheres (no box specular glare), lifted resident beanies off eyebrows, rounded skater `torsoGeo` shoulder slopes and resident shoulder caps, tilted the skater helmet slightly back (`-0.02`), and reversed finger curl to `-side * curl` with subtle keratin nails on the dorsal distal phalanges.
- **Verification**:
  - Verified `screenshots/round-13.png` at `1600x900` (`?t=6`), close-up skater/face/resident renders, plus `window.__setTime(1.0)`, `12.0`, and `6.0` with **0 console errors** and no regressions to recessed windows, fine asphalt foreground grain, or articulated skater/pigeons.

## Honest Final CG Assessment (Post-Phase 3)

- **What improved dramatically**: Parked sedans and the white minibus taxi now read as detailed vehicles with real wheel arches, spokes/brake discs, door seams, tinted sky-reflective glass over visible seats/headrests, and grounded contact shadows; the wet road reads as post-rain Bo-Kaap asphalt with broken shallow puddles rather than a mirror lake; terraced stoeps cascade along the hillside slope cleanly on both sides; the harbor/CBD/Table Mountain skyline gains lattice cranes, a moored ship, containers, shoreline foam, subtle windowed towers, and stratified cliffs; and peripheral motion blur replaces 3D lens streaks.
- **What still looks CG & what a next phase would need**:
  - **Cloth & hair dynamics**: Clothing folds at elbows, knees, and waist are sculpted static/normal-mapped geometry rather than simulated cloth (`Cloth`/`SkinnedMesh` blendshapes driven by joint flexion), and hair/beanies remain rigid sculpted shells.
  - **Facial realism & skin subsurface scattering**: Eyes, lips, and skin roughness survive mid/close checks without going uncanny, but true photoreal close-ups would require high-res scanned facial normal/albedo maps, true subsurface scattering (`MeshPhysicalMaterial` transmission/thickness or custom SSS), eye cornea refraction/wetness, and rigged facial blendshapes.
  - **Procedural vs. scanned world assets**: Procedural canvas plaster, asphalt, ocean, and mountain textures still lack the high-frequency irregularity of megascans/photogrammetry (real weathered paint peeling, varied rooftop satellite dishes/pipes, unique car chassis curves per make/model, and volumetric atmospheric scattering for Table Mountain's distant haze).
  - **Post-process velocity blur**: Screen-space radial edge blur conveys forward speed cleanly without artifacting, whereas cinema-grade footage would render a per-pixel velocity buffer (`G-buffer` motion vectors) so passing parked cars and foreground curb blur differentially relative to the tracked skater.

---

## Phase 4 — Real Scanned Assets, HDRI, Verlet Cloth/Hair & Skin SSS (Rounds 14–18)

Continuing from `index-round13.html.bak` inside `/home/hatch/workspace/threejs-skate-test`, all Phase 4 comparison frames were captured at `1600x900` via Chrome DevTools MCP at `http://127.0.0.1:8765/?t=6` with **0 console errors**, alongside `?cam=skater` and `?cam=people` close-ups and a 5-frame timeline verification pass (`timeline-t0.png`, `t4`, `t8`, `t12`, `t15`).

### Downloaded CC0 Assets (`assets/` & `ASSETS.md`)
All 7 scanned PBR texture sets and 1 sunset HDRI downloaded cleanly into `assets/` (`~52 MB` total on disk) via the public Poly Haven API (`CC0 1.0 Universal`), with **zero download failures** and full local relative references (`./assets/...`):
- **Asphalt**: `asphalt_04` (`2K` Diffuse, Rough, Normal GL + `1K` AO) — chosen over an initial `asphalt_02` download after visual inspection revealed a heavy longitudinal tar crack near the left edge of `asphalt_02` that repeated down the center of the street; `asphalt_02` was removed cleanly. Blended with the procedural `puddleMap`, micro-detail map, world-space FBM anti-tiling shader, and round-13 `Reflector` puddle layer (no lake mirror regression).
- **Plaster / Stucco**: `white_stucco_02` (`2K` Diffuse, Rough, Normal GL + `1K` AO) — tinted per house across the heritage Bo-Kaap palette (`plasterMats`), trim, coping, plinths, and stoep bases.
- **Concrete Sidewalks / Curbs / Roofs / Harbor**: `concrete_floor_worn_001` (`2K` Diffuse, Rough, Normal GL, AO) — chosen over an initial `concrete_floor_02` download whose mossy patches looked too dark and muddy on Cape Town sidewalks; `concrete_floor_02` was removed cleanly.
- **Rock / Mountain**: `cliff_side` (`2K` Diffuse, Rough, Normal GL, AO) — warm sedimentary sandstone rock layered with Table Mountain fynbos/strata vertex colors and couloir AO.
- **Wood**: `rough_wood` (`2K` Diffuse, Rough, Normal GL, AO) — utility poles (`poleMat`), front doors (`doorMats`), louvered shutters (`shutterMats`), and longboard deck edges (`deckWoodMat`).
- **Clothing Fabrics**: `polar_fleece` (`1K` Diffuse, Rough, Normal GL, AO) for the skater's red hoodie, Verlet hem skirt, backpack textile, balcony laundry, and seated residents' shirts; `denim_fabric_04` (`1K` Diffuse, Rough, Normal GL, AO) for the skater's dark indigo jeans and residents' trousers. (`1K` used for character textiles to keep total `assets/` under ~60 MB.)
- **Sunset HDRI**: `victoria_sunset_2k.hdr` (`2K` `.hdr`, photographed on Victoria Road, Cape Town) — rotated via `scene.environmentRotation = new THREE.Euler(0, -1.07, 0)` after decoding the equirectangular `.hdr` sun peak (`u = 0.600, v = 0.476`) so HDRI highlights align with `SUN_DIR`.

### HDRI Background vs. Gradient Sky Decision
- **Tested in Round 14 (`scene.background = hdrEnvTex`) and rejected for background**: Because `victoria_sunset_2k.hdr` was captured along a coastal hillside road, using it directly as `scene.background` placed a blurry green/brown roadside hill and foliage behind the Cape Town CBD towers and left of Table Mountain.
- **Final choice**: Use `victoria_sunset_2k.hdr` for `scene.environment` (`PMREMGenerator`, `environmentIntensity = 0.50`, rotated `-1.07 rad` around `Y`), and keep the procedural late-afternoon gradient `skyDome` + `FogExp2('#e4c6a8', 0.00255)` as the background so the CBD, harbor cranes, ocean, and Table Mountain blend cleanly into coastal haze.

### Screenshot Rounds (Main Frame `?t=6` at `1600x900`)
- **Round 14 (`screenshots/round-14.png` — Initial Scanned Textures, HDRI, Verlet Cloth, Hair Cards & Skin SSS)**:
  - **What was changed**: Wired all 7 scanned PBR texture sets and `victoria_sunset_2k.hdr` (PMREM + background), replaced static laundry boxes and hoodie hem/drawstrings with a deterministic fixed-timestep `VerletCloth` solver (`DT = 1/60s`, pre-rolled `1.4–1.5s` on jumps), added procedural alpha-cutout hair cards with subtle wind sway for seated residents, and upgraded `createSkinPBR` / `addFaceDetails` to `MeshPhysicalMaterial` with sheen, thickness hint, `onBeforeCompile` wrap-diffuse + hemoglobin terminator scatter, wet clearcoat eyes, and lip roughness contrast.
  - **What the screenshot & close-ups showed**: Stucco walls, wooden poles, asphalt tarmac, and billowing balcony laundry jumped sharply in realism, while close inspection flagged six concrete issues: (1) `victoria_sunset` HDRI hillside intruding behind the CBD sky, (2) excessive `environmentIntensity` (`0.92`) + `UnrealBloomPass` causing glare on shoe soles, minibus, sedan, and overly pale glossy concrete sidewalks / light-blue jeans, (3) `cliff_side` planar XZ UVs stretching into diagonal zebra stripes on Table Mountain's vertical cliffs, (4) skater hoodie hem flaring outward too stiffly like a skirt, (5) resident hair cards buried inside `cranium` radius (`0.086–0.092m`) and a terracotta beanie looking like a bald orange head at mid-distance, and (6) `?cam=skater` positioned behind the skater's back instead of showing face/drawstrings/hem.
- **Round 15 (`screenshots/round-15.png`)**:
  - **What was changed**: Switched background back to `skyDome` while retaining `victoria_sunset_2k.hdr` for `scene.environment` at `0.50` intensity; raised `bloomPass.threshold` to `1.12`; darkened and desaturated sidewalks, dark indigo jeans (`#3b4658`), and red hoodie fleece (`#b01e22`); added slope-aware elevation UVs on Table Mountain so sandstone strata run horizontally across vertical cliffs; tightened Verlet hoodie hem radius/gravity/constraints; moved resident hair card roots cleanly outside `cranium` (`0.096–0.108m`) with dark charcoal beanie color (`#2b3440`); and moved `?cam=skater` to a front-right 3/4 view.
  - **What the screenshot & close-ups showed**: Sky haze, Table Mountain sandstone strata, dark wet road, sidewalks, and seated residents' hair cards all read far cleaner, while `?cam=skater` exposed four remaining character flaws: (1) `helmetGroup.rotation.x = -0.09` tilted the helmet brow *down* over the skater's eyes, (2) pale lip highlight and rigid rectangular kangaroo pocket, (3) wide `torsoGeo` shoulder flare causing backpack shoulder straps to clip through the red shoulder cap, and (4) slight glossy specular on parked car paint.
- **Round 16 (`screenshots/round-16.png`)**:
  - **What was changed**: Tuned lip roughness/color (`#6a322b` blend, `roughness: 0.42`), lowered parked sedan paint `clearcoat` and `envMapIntensity`, sculpted a curved beveled kangaroo pocket, thinned drawstrings (`r = 0.0034`), tightened backpack straps inward, and adjusted `neckGroup` lift.
  - **What the screenshot & close-ups showed**: Car clearcoat, kangaroo pocket, and drawstrings looked much cleaner, while `?cam=skater` confirmed `-0.09` still pitched the helmet brow down across the eyes (due to `-Z` face forward orientation) and the wide `torsoGeo` shoulder saucer still clipped the backpack strap.
- **Round 17 (`screenshots/round-17.png`)**:
  - **What was changed**: Flipped helmet tilt to `+0.16 rad` (`+X` rotates `-Z` brow upward) and increased neck pitch lift so eyes/brows clear the helmet rim; narrowed `torsoGeo` top shoulder flare smoothly (`vn > 0.72`), added `shCap` shoulder spheres on `armL`/`armR`, and routed `strapCurve` cleanly over the hoodie exterior.
  - **What the screenshot & close-ups showed**: Eyes with wet clearcoat catchlights, eyebrows, nose, lips, and wrap-lit SSS skin read cleanly below the helmet rim and backpack straps rode cleanly outside the hoodie; close-up inspection spotted a slight serrated z-fighting edge where `shCap` (`r = 0.058`) met the sleeve (`0.056`), a slightly protruding sclera/jaw crease, and a small flat top rim on `torsoGeo`.
- **Round 18 (`screenshots/round-18.png` — Final Phase 4 Frame)**:
  - **What was changed**: Tucked eye sclera/iris/pupil `0.003m` deeper into orbital sockets, smoothed `jaw` blend, tapered `torsoGeo` collar smoothly inside `cowlMesh`, and tucked `shCap` (`r = 0.0552`) cleanly inside the sleeve top (`0.056`).
  - **Verification**: Confirmed `screenshots/round-18.png` (`?t=6`, `1600x900`) and `?cam=skater` close-up with **0 console errors** and verified deterministic `VerletCloth` bit-for-bit equality (`hemMaxDiff = 0`, `dsMaxDiff = 0`, `laundryMaxDiff = 0` across `window.__setTime(6) -> 12 -> 0 -> 6`).

### Cloth, Hair & Skin Results
- **Deterministic Verlet Cloth**: `VerletCloth` (`DT = 1/60s`, 4–5 constraint iterations, deterministic `1.4–1.5s` pre-roll on jumps) drives:
  1. **Balcony laundry** (`7x9` grids pinned at the clothesline wire with clothespins, billowing with periodic 16s-harmonic wind gusts).
  2. **Skater hoodie hem skirt** (`16x4` wrapped cylinder pinned at the hoodie waist with elliptical hip-collision clamping so it ripples with skater speed without clipping jeans).
  3. **Skater chest drawstrings** (two `7`-node chains with aglet tips and chest surface clamping).
- **Hair Cards**: Seated residents wear 10–17 layered procedural alpha-cutout strand cards (`alphaTest: 0.28`, normal relief, sheen) tailored per style (`curly`, `bun`, `short`, plus peeking temple/nape locks under `cap` and `beanie`) with gentle wind tip sway; skater hair remains tucked under the helmet.
- **Skin / Face Approximation**: `createSkinPBR` uses `MeshPhysicalMaterial` (`sheen: 0.36`, `thickness: 0.35`, `attenuationColor: #c84d36`) plus custom `onBeforeCompile` wrap-diffuse (`0.36`) and warm hemoglobin terminator scatter on `RE_Direct_Physical`, paired with `clearcoat: 0.90–1.0` wet sclera/iris catchlights and `roughness: 0.42` lip contrast. **Honest note**: This is a real-time shader/geometry approximation—no scanned head textures, subsurface raytracing, or rigged facial blendshapes are used in this phase.

### Timeline Verification (`screenshots/timeline-t0.png`, `t4`, `t8`, `t12`, `t15`)
All 5 timeline frames were captured sequentially at `1600x900` via URL `?t=` with **0 console errors** (plus an extra `t = 0.85s` push-phase check):
- **`timeline-t0.png` (`0.00s`)**: Upright push-off posture at top of hill (`z = 8.0`); front foot locked on grip tape, back foot just lifting off tail ready for tarmac push (`t = 0.85s` confirmed clean back-shoe tarmac contact mid-stride).
- **`timeline-t4.png` (`4.00s`)**: Smooth crouch & right carve, purple balcony laundry billowing in 3D, seated residents visible on both stoeps, and pigeons foraging ahead on the wet road ahead of the trigger zone.
- **`timeline-t8.png` (`8.00s`)**: Skater carving past the white minibus and flushed pigeons, realistic wet asphalt specular & house reflections, Table Mountain framing, and subtle peripheral motion blur.
- **`timeline-t12.png` (`12.00s`)**: Deep lower-hill S-carve with camera roll tilting smoothly into the turn, sunlight glinting across scanned tarmac cracks, and balcony laundry fluttering on the left.
- **`timeline-t15.png` (`15.00s`)**: Approaching the foot of the hill (`z ≈ -135`) cleanly before the `15.45s -> 16.00s -> 0.45s` live-playback crossfade loop transition; `VerletCloth` resets and pre-rolls deterministically on wrap with zero velocity explosion. **Observed minor visual note**: at `t = 15s`, the `700x82m` harbor quay concrete apron (`harborGroundMat`) looks slightly brighter/uniform grey between the two bottom CBD office blocks than the dark wet hill asphalt.

### Honest Remaining-CG Assessment
- **Harbor apron & distant CBD**: The bottom quay apron (`t = 15s`) remains a relatively bright flat concrete plane with minimal port clutter, and distant CBD towers use procedural grid boxes rather than real architectural facades.
- **Vehicles & street props**: Parked sedans and the white minibus still use procedurally painted body shells and box-trimmed interiors rather than scanned/photogrammetry vehicles, and utility power lines remain simple catenary tubes without insulators or junction hardware.
- **Character hands, faces & cloth scope**: Even with `MeshPhysicalMaterial` wrap-SSS skin, clearcoat eyes, hair cards, and Verlet hoodie hem/drawstrings, close-ups (`?cam=skater`) still show stylized geometric limb joints and a non-simulated upper torso/sleeve silhouette (`hoodie` sleeves and jeans do not dynamically wrinkle with elbow/knee flexion).
- **Ocean water & atmospheric depth**: Table Bay water uses a flat normal-mapped plane without real wave geometry/fresnel sky-depth absorption, and Table Mountain haze relies on uniform `FogExp2` rather than height-stratified coastal mist.

---

## Phase 5 — Offline Vendoring & 16-Second MP4 Export

Continuing from `index-round18.html.bak` inside `/home/hatch/workspace/threejs-skate-test` (no scene redesign):

### Offline Vendoring & Deterministic Export Setup
- **Local Three.js (`vendor/`)**: Downloaded `three@0.170.0` (`build/three.module.js`, `addons/loaders/RGBELoader.js`, `addons/objects/Reflector.js`, `addons/postprocessing/{EffectComposer,OutputPass,Pass,MaskPass,RenderPass,ShaderPass,UnrealBloomPass}.js`, and `addons/shaders/{CopyShader,LuminosityHighPassShader}.js`) into `vendor/` and pointed the import map in `index.html` to `./vendor/...` (`screenshots/vendor-check-t6.png` verified identical `?t=6` rendering with 0 console errors).
- **Export Hooks (`index.html`)**: Added `?hud=0` support hiding `#hud` (`display: none`) and `window.__ready = true` after initial scene setup and first frame render alongside `window.__setTime(t)`.
- **Export Pipeline (`export-video.mjs`)**: Built-in Node HTTP static server (`127.0.0.1`, ephemeral port) + single headless Chrome instance (`--headless --no-sandbox --disable-dev-shm-usage --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`) driven sequentially over CDP (`Runtime.evaluate` calling `window.__setTime(i/30)` + double `requestAnimationFrame`, followed by `Page.captureScreenshot` streamed directly to disk).

### Checkpoint Restart, Resume & Final Resolution
- **Initial Run & Restart**: In the initial export run, `1600x900` exceeded the 45-minute projection threshold on the first 10 frames, triggering the automatic drop to **`1280x720`**. After rendering the first `38` valid `1280x720` frames (`frame-0000.png` through `frame-0037.png`, ~`9.6 s/frame` across ~`357s`), the run was killed by a runtime restart.
- **Resume Implementation**: Verified all 38 checkpoint PNGs (`1280x720`, `rgb24`, valid headers/`IEND`, non-black), updated `export-video.mjs` with `isValidFramePng` checkpoint skipping, atomic `.tmp` writes, and direct `1280x720` startup, and resumed sequentially for the remaining `442` frames (`frame-0038.png` through `frame-0479.png`).
- **Render Performance**: Remaining `442` frames completed in **`3967.23s`** (~66.1 min, `8975.6 ms/frame`) with **`0` browser/console/network errors** (combined with the initial 38 frames, total render time at `1280x720` was ~`4324s` / ~72.1 min). Final video resolution is **`1280x720`** (rather than `1600x900` due to SwiftShader CPU WebGL render cost).

### Encoding & Stream Verification
- **Command**: `ffmpeg -y -framerate 30 -i frames/frame-%04d.png -c:v libx264 -pix_fmt yuv420p -crf 17 -preset medium -movflags +faststart bo-kaap-skate.mp4`
- **`ffprobe` Results (`bo-kaap-skate.mp4`)**:
  - **Codec / Format**: `h264` (`yuv420p`), `moov` atom relocated via `+faststart`
  - **Resolution**: `1280x720`
  - **Frame Rate / Count / Duration**: `30/1` fps, `480` frames, `16.000000s`
  - **File Size / Bitrate**: `24,870,054` bytes (`24M`), `12,435,027` bit/s (`~12.4 Mbps`)

### Motion & Visual Verification
- **Check Frames Extracted & Inspected**: `screenshots/video-check-t0.5.png`, `t3.png`, `t6.png`, `t9.png`, `t12.png`, and `t15.png`. Visual inspection confirmed:
  - Zero HUD overlay (`#hud` hidden across all frames) and zero black/corrupted frames (`YAVG` `79.59–90.52`).
  - Smooth, physically consistent progression: tarmac push-off at `t=0.5s`, right carve past parked cars/seated residents/billowing laundry at `t=3s`, pigeon burst scattering in flight past the mustard sedan and white minibus at `t=6s`, right carve past the dark-blue sedan at `t=9s`, deep lower-hill S-carve with camera roll and tarmac sun glint at `t=12s`, and harbor crane approach at `t=15s`.
- **Frame-to-Frame Continuity Stats**:
  - `ffmpeg freezedetect` (`n=0.001:d=0.1`): **0** frozen/duplicated segments detected.
  - `ffmpeg signalstats` (`YDIF` across all 480 frames): `min = 6.3535` (frame 24), `max = 18.0676` (frame 238), `mean = 11.9967`, **0** frames with `YDIF < 0.25`.
  - Checkpoint resume boundary (`frames 35..41`): `YDIF = 10.80–11.55` (seamless across `frame-0037` -> `frame-0038`, confirmed by `VerletCloth` deterministic pre-roll).
  - Pre-cleanup PNG sizes (`frames/frame-0000..0479.png`): `957,643` to `1,126,903` bytes, **0** adjacent identical byte sizes.
- **Honest Observed Defects**:
  - **Loop seam cut**: Under deterministic frozen stepping (`window.__setTime`), `fadeOverlay` is intentionally disabled so individual frames render cleanly without darkening; because the skater travels linearly from the top of the street (`z = 8.0`) to the foot (`z ≈ -135`), looping from `t=15.967s` back to `t=0.000s` produces a hard jump cut (`YDIF = 25.70`) rather than a seamless spatial loop.
  - **Harbor apron brightness (`t=15s`)**: As noted in Phase 4, the lower concrete quay apron (`harborGroundMat`) appears somewhat flat and bright between the bottom CBD towers at the end of the run.
  - **Output resolution**: Exported at `1280x720` (per the `> 45 min` projection rule) rather than `1600x900`.

### Cleanup
- Verified `bo-kaap-skate.mp4` and all 6 `screenshots/video-check-*.png` frames, then deleted the temporary `frames/` directory (`480` PNGs) and confirmed no export HTTP server or headless Chrome processes remain running.

---

## Phase 6 — Vehicles & Street Props (Rounds 19–23)

Continuing from `index-round18-vendored.html.bak` inside `/home/hatch/workspace/threejs-skate-test`, all Phase 6 frames were rendered sequentially via a single headless Chrome instance at `1600x900` (`?t=6` main frame plus `?cam=car`, `?cam=minibus`, `?cam=props`, `?cam=propsleft`, and `?hud=0` checks) with **0 console/network errors**.

### CC0 Model Catalog Search Results
- **ambientCG (`https://ambientcg.com/api/v2/full_json`)**: Paginated all `2,975` catalog items and found `34` `3DModel` assets total—exclusively fruit, bread/pastry, `3DStick001`, and `3DTreeStump001`. **Zero** cars, vans/minibuses, bins, crates, plant pots, or street signs exist.
- **Poly Haven (`https://api.polyhaven.com/assets?t=models`)**: Inspected all `522` CC0 models.
  - **Vehicles (honest negative result)**: Only `covered_car` (a workshop tarp-covered car) exists, with **zero** uncovered sedans and **zero** minibuses/vans. Because `covered_car` cannot serve as visible parked sedans or a Cape Town minibus taxi, we kept procedural vehicles and executed the **deep procedural vehicle pass (§2)** instead of misusing a tarp prop.
  - **Street props (CC0 glTF models downloaded)**: Poly Haven provides high-quality CC0 scanned street props at `1k` glTF resolution (`~23 MB` added, keeping total `assets/` at `75 MB` on disk): `metal_trash_can` (`4.8 MB`), `trashbag` (`1.7 MB`), `plastic_crate_02` (`1.8 MB`), `wooden_crate_02` (`2.2 MB`), `potted_plant_04` (`2.1 MB`), `calathea_orbifolia_01` (`1.8 MB`), `planter_pot_clay` (`1.8 MB`), `utility_box_01` (`1.9 MB`), `power_box_01` (`2.7 MB`), and `water_manhole_cover` (`2.3 MB`). Vendored `GLTFLoader.js` and `BufferGeometryUtils.js` (`three@0.170.0`) into `vendor/examples/jsm/`.

### What Was Built (Deep Procedural Vehicles + Real CC0 & Procedural Street Props)
- **Deep Procedural Sedans & White Minibus Taxi (`createOldSedan`, `createWhiteMinibus`, `buildLoftedSurface`, `buildClosedRoofGeo`)**:
  - Replaced flat extruded side slabs and box roofs with multi-station 3D lofted lower body hulls featuring arched nose/tail taper, fender flares around semicircular wheel-arch cutouts, inner wheel-well tubs/bulkheads, and lower-body road-dust/spray vertex colors.
  - Built watertight closed 3D roof slabs (`buildClosedRoofGeo`) with domed painted outer sheet metal and dark interior headliners, curved Bezier A/B/C pillars, curved grid windshields & rear backlights, cowl-mounted wipers, teardrop side mirrors, multi-element halogen headlamps & segmented taillights, RHD interior (dash, steering wheel, seats, headrests, rearview mirror), and elongated rounded-rectangle vehicle contact shadows (`createVehicleContactShadowTexture`).
  - Upgraded the white Cape Town minibus taxi with a curved cab nose, domed roof, rounded D-pillar corners, full tailgate header with high-mount 3rd brake light & lift handle, dark privacy sliding-vent window ribbon with flush tumbled mullions, recessed sliding-door guide track, contoured blue/gold stripes, illuminated `CAPE TOWN` route sign, mudflaps, and steel wheels.
- **Street Props, Stoep Foliage, Street Signs & Pole Power-Line Hardware**:
  - Loaded and normalized all 10 CC0 glTF models via vendored `GLTFLoader` (`buildTrashCanProp` separating galvanized & rusted variants with lids, `buildCalatheaPlanterProp` seating `calathea_orbifolia_01_b` inside `planter_pot_clay`, `potted_plant_04` aloe/succulent pots, `plastic_crate_02` & `wooden_crate_02` crates, `trashbag`, `utility_box_01` sidewalk cabinets, `power_box_01` pole junction boxes, and `water_manhole_cover` flush on the sloped wet tarmac).
  - Upgraded remaining procedural `createPottedPlant` instances to `LatheGeometry` terracotta pots with soil discs and cambered arched botanical leaf blades (`createArchedLeafGeo`).
  - Added procedural Cape Town street signs (`STOP`, `NO_STOPPING`, `30`, `WALE ST`, `CHIAPPINI ST`) on galvanized steel posts with stiffening channels and weathered canvas faces, plus pole hardware across all utility poles: 3-skirt `LatheGeometry` ceramic pin insulators, diagonal galvanized crossarm V-braces, staggered climbing pole steps, `power_box_01` junction boxes with full-height conduit risers, and cylindrical ribbed pole-mounted distribution transformer cans (cooling radiator fins, porcelain HV/LV bushings, HV warning plate, and catenary jumper drip-loops) on poles at `z = -50` (right) and `z = -98` (left).
  - Added `?cam=car` (aliasing `?cam=cars`), `?cam=props`, and `?cam=propsleft` alongside `?cam=minibus`.

### Per-Round Findings & Fixes
- **Round 19 (`screenshots/round-19.png`, `round-19-car.png`, `round-19-minibus.png`, `round-19-props.png`)**:
  - *Observed*: The transformer can, cooling fins, bushings, climbing steps, manhole cover, galvanized bin, and `STOP` sign read cleanly, while close-ups exposed: (1) zero-thickness single-sided `roofGeo`/`vRoofGeo` disappearing via backface culling from eye-level `?cam=car`/`?cam=minibus` views, (2) protruding sedan wipers & round bright headlight spheres, (3) bumper-edge contact shadow fade leaving the front nose slightly perched, (4) protruding cylindrical minibus mullions, (5) `WALE ST` sign blade floating 8 cm above the sign post, and (6) sidewalk crates/bins mostly outside `?t=6` framing or behind stoep steps.
- **Round 20 (`screenshots/round-20.png`, `round-20-car.png`, `round-20-minibus.png`, `round-20-props.png`, `round-20-propsleft.png`)**:
  - *Fixed*: Switched both vehicle roofs to watertight closed `buildClosedRoofGeo` with dark headliner undersides, fixed minibus tumbled mullions & roof drip rails, extended sign posts behind `WALE ST`/`CHIAPPINI ST` blades, lowered sedan front chin apron & expanded rectangular vehicle contact shadows, upgraded sedan rectangular halogen headlamps, scaled glTF stoep plants, and placed bins/crates/manholes in the visible `z = -50..-80` corridor.
  - *Observed*: Minibus roof, flush mullions, galvanized trash can, manhole cover, and `STOP`/`WALE ST` sign looked clean; `round-20-car.png` and `round-20-props.png` revealed a 5 cm air gap under the sedan roof-rack rails, curved windshield header crescent gaps, protruding `hoodSeam` lines (`rotation.x = +0.17` pitching up above the hood nose), and an oversized grey backing plate behind `power_box_01`.
- **Round 21 (`screenshots/round-21.png`, `round-21-car.png`, `round-21-minibus.png`, `round-21-props.png`, `round-21-propsleft.png`, `round-21-hud0-check.png`)**:
  - *Fixed*: Seated roof-rack rails with mounting feet onto curved bow-matched sedan roof headers, slimmed `power_box_01` backing plate & rotated box mounts toward the camera, slimmed minibus sliding-door rail & D-pillar gap, and moved sidewalk crates out from behind stoep steps.
  - *Observed*: Right-side `wooden_crate_02`, `metal_trash_can`, `calathea`, `STOP`/`WALE ST`, and manhole read cleanly; `round-21-car.png` still showed the two `hoodSeam` lines sticking off the nose (`+0.17` pitch sign), and `round-21.png` showed the left `plastic_crate_02` stack at `z = -51.4` clipping the green house's doorway steps.
- **Round 22 (`screenshots/round-22.png`, `round-22-car.png`, `round-22-minibus.png`, `round-22-props.png`, `round-22-hud0.png`)**:
  - *Fixed*: Flipped `hoodSeam.rotation.x = -0.178` so hood panel lines hug the curved hood seamlessly, and moved stoep crates to non-door bays.
  - *Observed*: Protruding hood lines were completely gone; spotted the front license plates sitting slightly flush/recessed against the thicker `0.026` front bumper bevel and `crateSpots[0]` (`z = -51.4`) still overlapping the green house's doorstep.
- **Round 23 (`screenshots/round-23.png`, `round-23-car.png`, `round-23-hud0.png`)**:
  - *Fixed*: Nudged front license plates outward (`z = -2.138` sedan / `-2.418` minibus) and moved `crateSpots[0]` to `z = -53.4, xOff = 0.72` on open flat sidewalk clear of doorway steps.
  - *Verified*: Confirmed `?t=6` `1600x900`, `?cam=car`, `?hud=0` (`#hud` display `none`), `window.__ready === true`, deterministic `window.__setTime(0 -> 6 -> 12 -> 15 -> 6)` repeatability (`zMatch: true`, `hemMaxDiff: 0`), and **0 console/network errors** across all views.

### Honest Remaining-CG Assessment (Post-Phase 6)
- **Vehicles remain procedural**: Without suitable CC0 sedan/minibus glTF models in Poly Haven or ambientCG, the parked sedans and white minibus taxi remain procedural meshes—close-ups (`?cam=car`, `?cam=minibus`) still show simplified grille slats, flat wiper/mirror stalks, uniform window tinting, and generic chassis forms rather than production-grade scanned/CAD automotive geometry.
- **Street signs & transformer cans are procedural**: `STOP`, `NO_STOPPING`, `30`, street name blades, and the ribbed pole-mounted transformer cans use procedural meshes and canvas textures rather than photogrammetry models.
- **People, background & post-processing**: Skater/resident character rigging/deformations, distant CBD facades, harbor quay apron clutter, ocean water shaders, height-layered fog, and per-pixel velocity/DOF post-processing remain unchanged from Phase 4/5 ahead of Phases 7–9.

---

## Phase 7 — People: Rigged-Character Quality (Rounds 24–27)

Resumed Phase 7 cleanly after the prior runtime restart (checkpoint verified at `index-round23.html.bak`, unmodified round-23 `index.html`, and baseline close-ups `screenshots/baseline-round23-{skater,people,skaterback,t1}.png` with no Phase 7 section in `REPORT.md` yet). All Phase 7 rounds were served locally and rendered sequentially via a single headless Chrome instance at `1600x900` (`?t=6` main frame plus `?cam=skater`, `?cam=skaterback`, `?cam=people`, timeline checks `?t=1` & `?t=12`, and `?hud=0` / `__setTime` verification) with **0 console/network errors**.

### CC0 Rigged Human Check (§1)
- **Poly Haven (`https://api.polyhaven.com/assets?t=models`)**: Queried all `522` CC0 3D models. Only `15` models carry the `rigged` tag (clocks, workshop tools, `power_box_01`, `electric_stove`, `cannon_01`, `ship_pinnace`, `security_camera_01/02`) and `1` carries `creature` (`street_rat`), with **0** human/character models.
- **ambientCG (`https://ambientcg.com/api/v2/full_json`)**: Queried across `2,975` catalog items for `human`, `person`, `people`, `character`, `mannequin`, `skeleton`, and `body` (returning **0** human 3D models; Phase 6 confirmed all `34` `3DModel` assets are fruit, bread/pastry, `3DStick001`, and `3DTreeStump001`).
- **Decision**: Because no CC0 rigged human glTF exists in Poly Haven or ambientCG, we proceeded directly with the **procedural rigged-character quality pass (§2)** inside `index.html` and left `ASSETS.md` unchanged.

### What Was Built (Deep Procedural Rigged-Character Pass §2)
- **Continuous Watertight `SkinnedMesh` Garments & Corrective Joint Morphs (`createSkinnedJeans`, `createSkinnedHoodie`, `createSkinnedBareArm`)**:
  - Replaced separate ball-jointed cylinder limbs (`shCap`, `elbowCap`, `kneeCap`, `hipBall`, `seatBulge`) with continuous watertight `THREE.SkinnedMesh` shells: pelvis-to-crotch-saddle-to-legs (`16`-vert tubes with `5` dense knee rings and rolled ankle cuffs) and torso-to-armhole-to-sleeves (`47°` A-pose bind with `5` dense elbow rings, forearm twist bone distribution `faL/faR`, and ribbed cuffs; short-sleeved residents pair flared cuffs seamlessly over continuous bare-skin `SkinnedMesh` arms).
  - Added pose-space corrective morph targets (`kneeL_flex`/`kneeR_flex` on jeans, `elbowL_flex`/`elbowR_flex`/`waist_flex` on hoodies/shirts) to preserve patella/olecranon volume on outer bends while tucking clean inner-crease folds without collapsing or candy-wrapper twisting.
- **Joint-Driven Flexion Wrinkle Shader (`createFlexFabricMaterial`)**:
  - Added custom `aFlex` vertex attributes and per-frame `uFlex` uniforms on `MeshStandardMaterial.onBeforeCompile`, computing screen-space derivative normal perturbation (`flexPerturbNormal`) and subtle crease-trough AO darkening driven directly by live elbow, knee, and waist flexion angles, plus subtle tailored denim topstitching and thigh/knee wash detail on `jeansMat`.
- **Sculpted Faces, Helmet Hair Cards, Anatomical Hands & Vulcanized Skate Shoes**:
  - Replaced intersecting sphere+ball-nose faces with `createSculptedHeadGroup`: single continuous `34x26` vertex-sculpted cranium, supraorbital brow arch, recessed orbital sockets, cheekbones, integrated nasal bridge/tip/alar wings, jaw/chin contour, almond eyes with curved eyelids and brows, matte-satin sculpted lips sampled directly onto the mouth mound surface, and sculpted ears (`helix`, `concha`, `lobe`), paired with tuned `createSkinPBR` wrap-SSS shading (`bokaap-skin-sss-v3`).
  - Added `addSkaterHelmetHairCards` (11 layered alpha-cutout hair cards peeking from beneath helmet sideburns, temples, and nape curls with speed-driven wind flutter) alongside varied Phase-4 resident hair cards (`addResidentHairCards`), plus a refined `0.106` skate helmet with ear-routed Y-straps and Y-splitter buckles.
  - Upgraded `addDetailedHand` with tapered dorsal-arched palms, fleshy thenar pads, opposed thumbs, and naturally curled 3-phalanx fingers with keratin nail hints; replaced boxy shoes with `createSculptedShoeGroup` (mirrored anatomical sneaker footprints, vulcanized foxing/tread sole, wrap toe bumper, lofted upper, padded ankle collar, tongue, eyelets, and crossed laces).
  - Upgraded `createSeatedPerson` & `createBoKaapHouse` sitter placement to ground every resident's feet via 2-bone IK onto the exact local sidewalk or door-step tread (`footSurfY`) with pelvis-on-stoep and shoe-on-ground contact shadows and relaxed hand-on-thigh/knee or stoep-brace poses.

### Per-Round Findings & Fixes
- **Round 24 (`screenshots/round-24.png`, `round-24-skater.png`, `round-24-skaterback.png`, `round-24-people.png`, `round-24-t1.png`, `round-24-t12.png`)**:
  - *Observed*: Continuous `SkinnedMesh` shoulders/elbows/knees, sculpted skate sneakers, helmet hair cards, and resident step grounding eliminated mannequin ball-joints and floating shoes; however, inspection exposed: (1) skater lips buried inside the deformed mouth mound and low-contrast dark facial shading, (2) wide bright-tan `stitchLine` racing stripes on jeans and dark horizontal `uFlex.z` belly bands on hoodies/shirts, (3) a small armpit pinch on the green-shirt resident (`A_POSE_RAD = 0.52`), (4) `pelvisBone.rotation.y = Math.PI` twisting resident thighs and `sTop` stoep slab clipping mid-thigh, (5) `0.58m` drop cap leaving the foreground right resident's shoes slightly off the sidewalk, and (6) jagged waist hem intersections and chest strap gap on the skater.
- **Round 25 (`screenshots/round-25.png`, `round-25-skater.png`, `round-25-skaterback.png`, `round-25-people.png`, `round-25-t1.png`, `round-25-t12.png`)**:
  - *Fixed*: Wrapped resident `jeansRig` in `legsFaceWrap` (`Math.PI`), edged sitters forward (`stoepD - 0.13`) and slightly uphill (`maxDrop = 0.44`, IK cap `0.68`) so thighs clear the stoep and both feet plant solidly, widened sleeve A-pose bind to `0.82` rad (`47°`) clearing armpits cleanly, refined `createFlexFabricMaterial` to thin muted denim seams and organic diagonal folds, tucked backpack straps and Verlet hem (`0.153/0.110`), and sampled lip/brow positions directly onto `sampleFrontZ`.
  - *Observed*: Jeans stripes, belly zebra bands, armpit gap, and resident thigh/foot issues were resolved; close-ups revealed: (1) `headMesh.receiveShadow = true` causing low-res helmet self-shadowing across the skater's face and an `O`-ring lip highlight, and (2) negative `+X` shoulder/elbow rotation signs swinging resident arms backward behind the stoep and hyperextending the skater's elbow backward.
- **Round 26 (`screenshots/round-26.png`, `round-26-skater.png`, `round-26-skaterback.png`, `round-26-people.png`, `round-26-t1.png`, `round-26-t12.png`, `round-26-hud0.png`)**:
  - *Fixed*: Set `headMesh.receiveShadow = false`, boosted sculpted nasal bridge relief (`+0.020`), replaced hollow lip tubes with filled sculpted upper/lower lip pads, flipped shoulder/elbow flexion signs (`+X` forward flexion for natural hands-on-thighs on residents and forward-bent skater elbows), and tightened Verlet hem damping (`0.916`).
  - *Observed*: Resident hands rested naturally on thighs/knees (`round-26-people.png`), skater nose/face/hair/hands/knees read cleanly (`round-26-skater.png`, `round-26-skaterback.png`); spotted slightly light lip tint (`sCol * 0.68`), low trailing right arm angle, and 1–2 mm waistband poke-through at the skater's back-left hip.
- **Round 27 (`screenshots/round-27.png`, `round-27-skater.png`, `round-27-skaterback.png`, `round-27-people.png`, `round-27-t1.png`, `round-27-t12.png`, `round-27-hud0.png`)**:
  - *Fixed*: Harmonized lip color (`sCol * 0.42` blended with `#4a2420`) and sleeker lip scale, widened trailing arm abduction (`shRRz = 0.68 + crouch * 0.22`), and expanded `hemRestFlat` (`rx = 0.155..0.163`, `rz = 0.111..0.118`) to cover the jeans waistband cleanly.
  - *Verified*: Confirmed `?t=6` `1600x900`, `?cam=skater`, `?cam=skaterback`, `?cam=people`, timeline `?t=1` push & `?t=12` carve, `?hud=0` (`#hud` `display: none`), `window.__ready === true`, deterministic `window.__setTime(0 -> 6 -> 12 -> 15 -> 6)` repeatability (`zMatch: true`, `hemMaxDiff: 0`), and **0 console/network errors**.

### Honest Remaining-CG Assessment (Post-Phase 7)
- **Characters remain procedural**: Without CC0 rigged human glTF models in Poly Haven or ambientCG, the skater and seated residents use procedural `SkinnedMesh` geometry and `CanvasTexture` skin/hair cards—extreme close-ups (`?cam=skater`) still show stylized sculpted facial planes, uniform vertex-deformed clothing creases, and simplified sneaker/lace detail rather than 4D-scanned photogrammetry/Marvelous Designer cloth simulation.
- **Background & post-processing**: Harbor quay apron clutter, distant CBD building facades, ocean water shaders, height-layered coastal haze, Table Mountain vegetation detail, and per-pixel velocity/DOF/grain/halation post-processing remain unchanged ahead of Phases 8–9.

---

## Phase 8 — Background: Harbor, CBD, Ocean, Atmosphere (Rounds 28–31)

Continuing from `index-round27.html.bak` inside `/home/hatch/workspace/threejs-skate-test`, all Phase 8 rounds were served locally and rendered sequentially via a single headless Chrome instance at `1600x900` (`?t=6` main frame, `?t=6&cam=bg` background framing, `?t=12`, `?t=15`, and `?hud=0` / `__setTime` determinism verification) with **0 console/network errors** and **0 warnings**.

### Assets Added (`ASSETS.md`)
- **`box_profile_metal_sheet` (`1K` Diffuse, Rough, Normal GL, AO — `~1.8 MB`)**: Downloaded via Poly Haven (`https://polyhaven.com/a/box_profile_metal_sheet`, **CC0 1.0 Universal**) into `assets/box_profile_metal_sheet/` and logged in `ASSETS.md` (bringing total `assets/` disk size to `~77 MB`). Paired with procedural container side decals/ISO codes and locking-bar end-door textures for corrugated shipping containers on both the harbor quay and the moored ship deck.
- **Reused existing CC0 assets**: `concrete_floor_worn_001` (`harborGroundMat`), `asphalt_04` (`harborRoadMat`), `cliff_side` (`mountainMat`), `rough_wood` (cable reels), plus existing glTF `wooden_crate_02` and `plastic_crate_02` props clustered on the harbor apron.

### What Was Built
1. **Harbor Apron, Quay & Container Port (`index.html`)**:
   - Added a coastal perimeter cross-road (`harborRoad`) with dashed markings and yellow-topped safety jersey barriers at `z = -185..-196`, transitioning into a `37m`-deep weathered concrete port apron (`quayZ = -233`) using `concrete_floor_worn_001` plus `harborGroundMat.onBeforeCompile` (`5.5m` saw-cut expansion joints, per-slab tone variation, damp/oil stains, forklift tire-turn arcs, rail wear, faded yellow quay hazard stripes, and yard lane dashes).
   - Added steel crane rails on concrete rail beds, rubber quay fenders, `LatheGeometry` T-head mooring bollards with taut catenary `TubeGeometry` mooring lines tied to the ship's bow/stern chocks, corrugated container stacks (`box_profile_metal_sheet` normal/roughness/AO + ISO stenciled sides + locking-bar cargo doors), CC0 wooden/plastic cargo crates, wooden cable reels, and high-mast yard floodlights.
   - Detailed the moored container ship (`CAPE FLATS` weathered hull canvas with plate welds, vertical rust streaks, red anti-fouling boot-top, Plimsoll mark, flared bow with anchor, cargo hatches, stacked corrugated deck containers, 4-tier white bridge superstructure, lifeboat, funnel, and radar mast) and detailed lattice STS gantry cranes (rail bogie trucks, full X-braced portal trusses, machinery house, glass operator cab, stay cables, yellow spreader, and hoisted container) plus an angled slewing jib crane on the left berth.
2. **CBD Tower Variety (`createCityTowerArchetype`, `makeTowerMaterial`, `addTowerRooftopUnits`)**:
   - Replaced uniform window boxes with `8` distinct procedural `512x512` PBR archetypes (diffuse, roughness, metalness, normal-mapped mullions/spandrels, and sparse warm late-afternoon emissive windows) scaled dynamically to each building's span, across `42` Foreshore towers featuring `5` structural massing styles (podium+shaft, stepped triple setbacks, L-wings, and 3D projecting vertical structural pilasters/spandrel belts) topped with varied parapets, HVAC chiller units with fan shrouds, elevated water tanks on stilts, communication dishes, lattice masts, and beacons.
3. **Table Bay Ocean Water Shader (`oceanMat`)**:
   - Replaced the static ocean `MeshStandardMaterial` with a custom `ShaderMaterial` driven strictly by scene time `uTime = t` (harmonic swell vertex displacement + multi-octave analytical derivative normal perturbation, inshore turquoise-teal to deep Atlantic cobalt depth gradient, subsurface wave-crest scatter, Schlick Fresnel sky reflection, late-afternoon golden sun glitter path, and deterministic breaking surf foam along `quayZ` and the rotated ship waterline), blended into the exact height-layered coastal haze.
4. **Height-Layered Coastal Haze & Table Mountain Vegetation/Strata (`THREE.ShaderChunk.fog_*`, `mountainMat`)**:
   - Replaced uniform `FogExp2` across all built-in and loaded glTF materials via `THREE.ShaderChunk.fog_{pars_vertex,vertex,pars_fragment,fragment}`, integrating exponential vertical density falloff (`k = 0.028` above sea level `y = -31.4m`, denser warm coastal mist with directional sun Mie glow over harbor/sea level and clearer afternoon air over Table Mountain's upper cliffs) aligned with `skyMat` and `victoria_sunset_2k.hdr`.
   - Upgraded `mountainMat.onBeforeCompile` and `buildTableMountain()` (`180x150` segments) with high-frequency Cape fynbos shrub speckle across lower scree aprons, vertical couloir gullies, and horizontal sandstone strata ledges, plus deeper rock bedding contrast and rounded Signal Hill / Lion's Head shoulder geometry.

### Per-Round Findings & Fixes
- **Round 28 (`screenshots/round-28.png`, `round-28-bg.png`, `round-28-t12.png`, `round-28-t15.png`)**:
  - *Observed*: Verified `0` errors/warnings, new harbor props, CBD 3D mullions/setbacks, and coastal haze depth gradient. Inspection uncovered five concrete defects: (1) a rogue western foothill spur of Table Mountain projected into `x ≈ 0` behind the moored ship, blocking the central ocean horizon at `t=15`; (2) `wetApron` roughness (`0.32`) caused pale bright specular glare across the center of the harbor apron; (3) the moored ship's superstructure sat outside the `[-18.5, +18.5]` street sightline and blocked water behind `quayZ`; (4) foreground CBD towers (`z ≈ -201, x ≈ ±19.5`) crowded `t=15` with overly bright yellow window dots; and (5) Table Mountain's fynbos shader ran before `#include <color_fragment>` and faded above `y = +22m`, leaving visible upper cliffs mostly uniform tan.
- **Round 29 (`screenshots/round-29.png`, `round-29-bg.png`, `round-29-t12.png`, `round-29-t15.png`)**:
  - *Fixed*: Clipped Table Mountain's western edge cleanly out of the `[-30, +32]` bay channel, darkened `harborGroundMat` (`#5a5752`, `roughness 0.44..0.96`) with stronger `5.5m` expansion joints and tire/oil wear, moved fynbos shading after `#include <color_fragment>`, fixed `deckWoodMat` TDZ on cable reels (`poleMat`), repositioned the ship left-center (`shipX = -6.5`), and softened CBD lit-window confetti.
  - *Observed*: `round-29-t15.png` showed crisp apron slab joints, crates, reels, containers, mooring lines, and `CAPE FLATS` hull detail with the rogue mountain peak gone—however, the ship's 2-tier containers (`y ≈ -22.5m`) still filled the horizon strip, `SUN_DIR` at `+65°` put direct specular outside FOV so ocean water blended into pale peach horizon haze, `lionsHead` formed a sharp cone tip, and fynbos stayed too low on the cliffs.
- **Round 30 (`screenshots/round-30.png`, `round-30-bg.png`, `round-30-t12.png`, `round-30-t15.png`, `round-30-hud0.png`)**:
  - *Fixed*: Pulled `quayZ` to `-233`, berthed the ship at `shipX = -11.5, yaw = 0.20` with lower container tiers so wide Table Bay opens on the right, deepened ocean water/Fresnel contrast + sunward glitter column, extended Table Mountain fynbos onto ledges/couloirs up to `y = 34m`, and reshaped `lionsHead` into a dome.
  - *Observed*: Wide Table Bay water, ship bow, mooring lines, and fynbos read clearly; inspection flagged three polish items: (1) the enlarged `lionsHead` sphere covered the left Foreshore CBD skyline and mirrored Table Mountain into a V-canyon, (2) a small green mountain edge still peeked at `x ≈ +28` at `t=15`, (3) grazing ocean water still leaned pale silver-grey and fynbos patches looked slightly soft, and (4) the left crane's hoisted container hovered near the ship's bridge instead of cargo bays.
- **Round 31 (`screenshots/round-31.png`, `round-31-bg.png`, `round-31-t12.png`, `round-31-t15.png`, `round-31-hud0.png`)**:
  - *Fixed*: Pushed `lionsHead` to `(-178, -14, -395)` with `smoothstep(-64, -108, wx)` so the stepped Cape Town CBD skyline reads cleanly on the left; shifted Table Mountain bay clearance to `wx = 40..74`; deepened ocean Atlantic cobalt-teal (`inshoreCol`, `deepCol`, capped Fresnel `0.50`, richer sun glitter + foam); sharpened high-frequency fynbos shrub speckle & cliff strata contrast; and aligned the left STS crane (`x = -5.5`) over the ship's cargo hatch.
  - *Verified*: Confirmed `?t=6` `1600x900`, `?cam=bg`, `?t=12`, `?t=15`, `?hud=0` (`display: none`), `window.__ready === true`, deterministic `window.__setTime(6 -> 12 -> 15 -> 0 -> 6)` repeatability (`zMatch: true`, `hemDiff: 0`, `skyMatch: true`, `reflMatch: true`), and **0 console/network errors** / **0 warnings**.

### Honest Remaining-CG Assessment (Post-Phase 8)
- **Harbor & CBD geometric simplification**: Harbor cranes, moored ship hull/superstructure, and distant CBD towers are still built from clean procedural box/cylinder assemblies and canvas textures rather than scanned 3D architectural/industrial glTF models; up close (especially at `t=15`), the ship bow cone (`ConeGeometry`), gantry trusses, and CBD rooftop chillers show crisp geometric silhouettes.
- **Ocean & shoreline interaction**: Table Bay uses analytical multi-octave normal perturbation and deterministic foam masks on a single height-displaced plane rather than full 3D cresting waves, spray particles, or true wake/reflection of the moored ship and quay cranes onto the water surface.
- **Atmospheric scattering & mountain silhouette**: Height-layered coastal haze is an analytical single-scattering approximation (no volumetric shadow shafts/crepuscular rays around Table Mountain buttresses), and Table Mountain relies on procedural noise displacement + fynbos shader masking rather than DEM photogrammetry with individual 3D rock outcrops or tree geometry.
- **Post-processing & foreground vehicles/people**: Radial edge blur, bloom, depth-of-field, film grain/halation, and procedural vehicles/characters remain ahead of Phase 9.

---

## Phase 9 — Light & Post: Cinematic Finish (Rounds 32–34)

- **Model / Interruption Notes**:
  - **Initial quota interruption**: The first Phase 9 Hydrogen XHigh attempt implemented the custom post pipeline (`SceneToTargetPass`, `VelocityMotionBlurPass`, `HalfResDofPass`, `FilmOutputPass`), produced black `10 KB` round-32 screenshots, and then hit Antigravity quota (`RESOURCE_EXHAUSTED 429` at ~04:12 UTC, resetting ~07:11 UTC / 10:41 Asia/Tehran). The coordinator restored `index-round31.html.bak` and archived the failing build as `index-round32-broken.html.bak`.
  - **Resume & model switch (Hydrogen XHigh → Helium High)**: After quota reset, a resumed Hydrogen XHigh run fixed the black frame and captured the round-32 checkpoint (`index-round32.html.bak`, non-black `screenshots/round-32*.png`), then a runtime restart terminated that run. Per Pop's switch (29 Dec 2026, 10:52 Asia/Tehran), all subsequent work switched to **Helium High** (`gemini-helium-high`), resuming from the round-32 checkpoint to complete visual critique, rounds 33–34 tuning, final timeline/determinism/benchmark verification, and this report entry.
- **Black-Frame Root Cause & Fix**:
  - In `index-round32-broken.html.bak`, `FilmOutputPass` used `THREE.ShaderMaterial` while manually including `#include <tonemapping_pars_fragment>` and `#include <colorspace_pars_fragment>`, colliding with Three.js's built-in shader chunks and failing to render the final image.
  - **Fix**: Switched `FilmOutputPass` to `THREE.RawShaderMaterial` (matching Three.js's `OutputPass.js`, with explicit `precision highp float`, `modelViewMatrix`, `projectionMatrix`, `position`, and `uv`), updated `uCurrInvViewProj` in `FilmOutputPass` to use `cameraInvViewProjMat` (fixing detail cameras where `motionCamCurr` was skipped), and moved `HalfResDofPass` after `UnrealBloomPass` so bloom operates on crisp linear HDR before defocusing and its pyramid is reused for halation.

### Post-Processing Chain Order
1. `SceneToTargetPass` → `sceneRT` (`HalfFloatType` linear HDR color + `UnsignedIntType` `DepthTexture`)
2. `VelocityMotionBlurPass` → camera + skater 3D depth reprojection (`motionCamCurr`/`motionCamPrev` deterministic at `t` and `t - 0.018s`, skater + board silhouette protected, 8-tap symmetric centered 180° shutter, depth-tapered `maxVel`, depth-edge rejection)
3. `UnrealBloomPass` → high-threshold specular/sky bloom (`strength: 0.095`, `radius: 0.48`, `threshold: 1.12`); vertical mips `[1]` and `[2]` reused for film halation (no extra blur pass)
4. `HalfResDofPass` → half-res (`w>>1 × h>>1`) separable 7-tap depth-aware blur (`dofRT_A`/`dofRT_B`) locked on skater distance, rejecting in-focus taps to prevent silhouette halos
5. `FilmOutputPass` (`RawShaderMaterial`) → DOF composite (`subjProtect` zeroed on skater + board) + subtle edge CA (`0.00075`, masked off skater) + warm Kodak-style emulsion halation (`0.105`) + `ACESFilmicToneMapping` + `sRGBTransferOETF` + late-afternoon grade (subtle cool-teal shadow lift, warm highlights, gentle S-curve, Bo-Kaap gamut shoulder at `0.89`) + gentle vignette (`0.115`) + deterministic 35mm fine grain (`0.015`, seeded solely by `floor(uTime * 30.0 + 0.5)`)

### Per-Round Findings & Fixes
- **Round 32 (`screenshots/round-32.png`, `round-32-t12.png`, `round-32-t15.png`, `round-32-skater.png`, `round-32-props.png`)** *(Hydrogen XHigh checkpoint, resumed & audited on Helium High)*:
  - *Baseline changes vs round-31*: Tightened sun shadow frustum (`shSize: 30 → 24`, `shadow.radius: 3.2 → 2.1`, `bias: -0.00045 → -0.00032`, `normalBias: 0.025 → 0.016`), balanced sun/hemi/env (`sunLight: 3.55 → 3.75`, `hemiLight: 1.12 → 1.00`, `environmentIntensity: 0.50 → 0.46`, `exposure: 1.03 → 1.00`), added contact shadows beneath utility poles, bins, bags, crates, and pigeons, toned down wet-road puddle mirror sheen (`roughness` floor `0.08 → 0.15`, `puddleAlpha` cap `0.50 → 0.42`), and brought the full Phase 9 post pipeline online non-black.
  - *Observed in audit*: Skater silhouette and `round-32-props.png` looked clean, and highlight clipping dropped to `0.00%`, **but** three issues stood out: (1) `VelocityMotionBlurPass` used an asymmetric trailing shutter (`u ∈ [-0.80, +0.16]`) with `maxVel = 0.0130` (~21 px at 1600w), causing visible double-image streaking/smearing on foreground wooden poles, left window trim/crate, right STOP sign, and trash can; (2) midtones dropped ~15% (`p50: 57.9 → 49.2`) and saturation rose (`satMean: 0.339 → 0.370`) due to `sCurve = 0.15`, low `hemiLight = 1.00`, and `exposure = 1.00`, darkening skater jeans/asphalt shadows; (3) `farCoc` began slightly close (`focusDist + 1.95`).
- **Round 33 (`screenshots/round-33.png`, `round-33-t12.png`, `round-33-t15.png`, `round-33-skater.png`)** *(Helium High)*:
  - *Fixed*: Switched `VelocityMotionBlurPass` to a centered 180° shutter (`[-0.5, +0.5]`) with depth-tapered `maxVel = mix(0.0036, 0.0068, smoothstep(1.8, 5.2, centerZ))`, lower speed floor (`0.22 + 0.78 * smoothstep(4.2, 9.8, state.speed)`), softer carve boost (`0.24`), and foreground-to-far bleed rejection (`if (!centerIsBg && tz > centerZ + 4.0) w *= 0.20`). Pushed `farCoc` start back to `focusDist + 3.20` with tighter halo rejection (`uFocusDist + 1.55`, radius `1.55`). Opened lighting/grade (`exposure: 1.02`, `hemiLight: 1.05`, `sunLight: 3.70`, `shadow.radius: 2.15`, black lift `0.013`, softer teal/warm split, `sCurve: 0.09`, gamut shoulder knee `0.86 → 0.89`), refined `bloomPass` (`0.095 / 0.48 / 1.12`), `uHalationStrength: 0.105`, `uCaStrength: 0.00075`, `uGrainStrength: 0.015`, `uVignetteStrength: 0.115`.
  - *Observed*: Massive cleanup on foreground poles, white door frame, crate, trash can, and `STOP` sign; 0 DOF halos on skater silhouette (`cmp-skater` inspection); `clipAny = 0.00%`, `crush = 0.00–0.07%`, `p50 = 52.1`. Zoomed 3× side-by-side crops (`round-32` vs `round-33`) caught only subtle per-pixel IGN stippling along sharp high-contrast vertical edges (left pole metal strap, pink/teal wall seam).
- **Round 34 — Final (`screenshots/round-34.png`, `round-34-t1.png`, `round-34-t12.png`, `round-34-t15.png`, `round-34-skater.png`, `round-34-props.png`, `round-34-hud0.png`)** *(Helium High)*:
  - *Fixed*: Removed per-pixel IGN jitter from `VelocityMotionBlurPass`, using a smooth symmetric 8-tap filter (`u = i/7 - 0.5`) with tighter depth-tapered `maxVel = mix(0.0028, 0.0056, smoothstep(2.0, 6.0, centerZ))` and triangular weighting (`1.0 - 0.45 * |u| * 2.0`) so adjacent taps sit ~0.8–1.25 px apart with zero stippling or double-imaging. Nudged `toneMappingExposure` to `1.03` and black lift to `0.014` for slightly airier late-afternoon radiance.
  - *Verified*: Clean silky motion blur on poles/signs/shutters at `t=6` and `t=12`; crisp Bo-Kaap stucco across `t=1/6/12/15` with zero clipping (`clipAny: 0.00%` on every tested frame); zero DOF halos on `skater` and `props` views; realistic non-lake wet-road puddle reflections; `?hud=0` (`display: none`); determinism `{"zMatch":true,"hemDiff":0,"pxDiff":0}`; and **0 console/network errors, 0 warnings**.

### Quantitative Frame Comparison (1600×900)
| Frame | lum p1 | p5 | p50 | p95 | p99 | clipAny | crush | satMean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `round-31.png` (`t=6`, Phase 8) | 13.7 | 21.4 | 57.9 | 211.2 | 224.1 | 0.08% | 0.09% | 0.339 |
| `round-32.png` (`t=6`) | 12.5 | 18.4 | 49.2 | 214.2 | 218.5 | 0.00% | 0.06% | 0.370 |
| `round-33.png` (`t=6`) | 13.5 | 20.2 | 52.1 | 214.3 | 219.7 | 0.00% | 0.02% | 0.358 |
| `round-34.png` (`t=6`, final) | 13.7 | 20.4 | 52.8 | 215.0 | 220.6 | **0.00%** | **0.01%** | 0.356 |
| `round-34-t1.png` (`t=1`) | 16.2 | 20.7 | 55.8 | 215.2 | 218.9 | **0.00%** | 0.14% | 0.337 |
| `round-34-t12.png` (`t=12`) | 15.4 | 20.6 | 54.0 | 213.8 | 217.4 | **0.00%** | 0.06% | 0.366 |
| `round-34-t15.png` (`t=15`) | 17.7 | 20.4 | 61.1 | 213.2 | 217.8 | **0.00%** | **0.00%** | 0.369 |

### Render Cost Note (SwiftShader 1280×720)
- Export-style benchmark in `_phase9_capture.mjs` (2× `requestAnimationFrame` + `Page.captureScreenshot` PNG encode per frame, after 2 warm-up frames): **`16176.8 ms`, `17001.8 ms`, `15897.8 ms` → avg `16358.8 ms` (~16.4 s/frame)**.
- Post-chain overhead is intentionally kept lean: `HalfResDofPass` runs at quarter pixel count (`640×360` at 720p), halation reuses `UnrealBloomPass` vertical mip textures (`[1]` and `[2]`) with zero extra blur passes, and `VelocityMotionBlurPass` uses 8 taps (zero jitter/prepass). Most SwiftShader cost remains full-scene rendering (planar `Reflector`, `2048×2048` PCFSoft shadow map, high-poly facades/props) + the double-`rAF`/PNG capture round-trip. For Phase 10's 480-frame export, `export-video.mjs` should be benchmarked without redundant `rAF` waits (and/or run chunked with resume) because `480 × 16.4 s ≈ 2.2 h` if left unoptimized.

### Honest Remaining-CG Assessment (Post-Phase 9)
- **Skater anatomy & cloth micro-realism**: Up close (`round-34-skater.png`), the skater's facial features, helmet rim, flat red hoodie shading, dark jeans crease shading, and simplified backpack/hand geometry still read as clean stylized CG rather than scanned/mocap human footage.
- **Procedural geometry in mid/background**: Parked cars, minibus, pedestrians, pigeons/gulls, STS harbor cranes, moored ship bow (`ConeGeometry`), and CBD towers remain clean procedural/low-detail assemblies with canvas/procedural textures; close framing exposes crisp polygonal silhouettes and repeated window grids.
- **Motion blur & DOF approximations**: `VelocityMotionBlurPass` models camera motion plus skater rigid-body delta (not per-object velocity for flying birds, moving cars, or swinging cloth/legs), and `HalfResDofPass` uses a single-layer depth-aware separable Gaussian rather than physical circular/cat-eye bokeh with full foreground-bleeding scatter.
- **Lighting & atmospherics**: Shadows remain single-cascade `2048×2048` centered on the skater (distant props rely on baked/contact shadows), coastal haze is analytical single-scattering (no volumetric god rays/crepuscular shafts), and Table Bay water uses a height-displaced normal-mapped plane without true planar reflections of cranes/ship or 3D breaking waves.

---

## Phase 10 — Final Polish, Re-Export & Package (Rounds 35–36 + Video)

- **Model / Restart-Resume Notes**:
  - Ran on **Helium High** (`gemini-helium-high`, per Pop's 29 Dec 2026 model switch).
  - Rounds 35–36 completed cleanly from `index-round34.html.bak`. During the subsequent 480-frame `1280×720` export (`_export-phase10.log`), a runtime restart terminated the run at **`390/480`** valid PNG frames (`frame-0000.png`..`frame-0389.png`, `5992.9s` elapsed, `15367 ms/frame` avg).
  - Resumed `export-video.mjs` without restarting: `isValidFramePng` skipped all `390` existing frames, rendered the remaining **`90` frames** (`frame-0390.png`..`frame-0479.png`) in **`1031.19s`** (`11457.6 ms/frame` avg, **`18m47s`** wall time including startup/settle) with **`0` browser/console/network errors**.

### Final Polish Rounds (35–36, diff vs `index-round34.html.bak`)
- Only cheap, low-risk garment/clipping wins were applied (no new systems):
  1. **Contoured flush hoodie kangaroo pocket (`hasPocket`)**: Aligned pocket ellipse radii (`rxAtY`, `rzAtY`) and `bellyBow` to match the torso profile, refined `wChest` skinning weights across torso bands, increased forward offset (`-0.010`), and zeroed fold ripple displacement (`pkFl = 0`) to prevent z-fighting/clipping.
  2. **Verlet hem skirt clearance**: Shifted rest skirt slightly higher/wider (`y = 0.052 - vr * 0.062`, `rx = 0.156 + vr * 0.008`, `rz = 0.113 + vr * 0.007`) for cleaner waist clearance over the jeans.
  3. **Wrist/cuff tuck**: Raised `handL.position.y` and `handR.position.y` from `-0.004` to `0.008` so sculpted hands tuck cleanly into the hoodie sleeve cuffs.
- **Screenshots Verified**: `screenshots/round-35.png`, `round-35-hud0.png`, `round-35-skater.png`, `round-36.png`, and `round-36-skater.png`. Clean HUD-off state, crisp hero composition, and zero new defects; at extreme close-up (`round-36-skater.png`), stylized procedural facial planes/wrist cuffs remain an acknowledged gap documented in `FINAL-REPORT.md`.

### Encoding & Stream Verification (`bo-kaap-skate.mp4`)
- Encoded safely to `bo-kaap-skate.new.mp4`, then replaced `bo-kaap-skate.mp4` (keeping `bo-kaap-skate-phase5.mp4` until verified):
  `ffmpeg -y -framerate 30 -i frames/frame-%04d.png -c:v libx264 -pix_fmt yuv420p -crf 17 -preset medium -movflags +faststart bo-kaap-skate.new.mp4`
- **`ffprobe` Results**:
  - **Codec / PixFmt**: `h264`, `yuv420p`, `+faststart` verified (`ftyp` @ `0`, `moov` @ `32`, `free` @ `6811`, `mdat` @ `6819`)
  - **Resolution / Rate / Count / Duration**: `1280×720`, `30/1 fps`, `480` frames, `16.000000s`
  - **Size / Bitrate**: `19,061,291` bytes (`19M`), `9,530,645` bit/s (`~9.53 Mbps`)
- **Frame Continuity & Integrity Sanity**:
  - `ffmpeg freezedetect=n=0.001:d=0.1`: **0** frozen/duplicate segments.
  - `ffmpeg signalstats`: `YAVG` min `80.83`, max `89.39`, mean `84.56`; `YDIF` (frames `1..479`) min `5.7046` (`f24`), max `15.4792` (`f239`), mean `10.7906`, **`0`** frames `< 0.25`.
  - **Restart/Resume boundary (`f387..f393`)**: `YDIF = 13.49, 12.76, 11.71, 11.29, 11.14, 11.52, 11.71` (`frame-0389.png` vs `frame-0390.png` verified byte-distinct and visually seamless).
  - **Pre-cleanup PNGs**: `480` files, `1,066,082`–`1,178,596` bytes (`frame-0340.png` and `frame-0341.png` coincided at `1,119,738` bytes, verified distinct via `cmp`).
  - **Loop seam (`frame-0479.png → frame-0000.png`)**: `YAVG` diff `24.2961` (expected hard cut under deterministic stepping with `fadeOverlay` disabled).
- **Extracted Check Frames Visually Inspected**: `screenshots/final-check-t{0.5,3,6,9,12,15}.png` — all HUD-off, zero black/corrupted frames, crisp progression from push-off (`t=0.5`), right carve past parked sedan/resident (`t=3`), mid-hill pigeon burst past mustard sedan/white minibus/STOP sign/bin/manhole (`t=6`), dark-blue sedan (`t=9`), deep lower-hill S-carve with wet tarmac sun glint (`t=12`), to harbor apron, containers, STS cranes, moored `CAPE FLATS` ship, CBD skyline, and Table Bay horizon (`t=15`).

### Cleanup & Packaging
- Deleted temporary `frames/` (`480` PNGs) and `bo-kaap-skate-phase5.mp4` only after all verification checks passed; confirmed no export HTTP server or headless Chrome processes remain running.
- Wrote [`FINAL-REPORT.md`](FINAL-REPORT.md) with full Phases 1–10 summary, models/interruptions, run instructions, CC0 asset licenses (`ASSETS.md` pointer), deliverable sizes, honest remaining gaps, and extracted reusable spec template.
