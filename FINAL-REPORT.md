# Bo-Kaap Skate Scene — Final Report (Phases 1–10)

A self-contained, offline-ready, deterministic Three.js (`0.170.0`) WebGL scene depicting a 16-second downhill longboard skate run through Bo-Kaap, Cape Town toward Table Bay Harbor, paired with a frame-accurate headless Chrome/SwiftShader MP4 export (`bo-kaap-skate.mp4`).

---

## 1. What Was Built (Phases 1–10)

| Phase | Rounds | Summary of Changes | Key Backups / Artifacts |
| :--- | :--- | :--- | :--- |
| **1 — Core Scene & Loop** (`SPEC.md`) | Rounds 1–5 | Built steep Bo-Kaap street (`SLOPE = 0.165`) with colorful two-storey houses, wet asphalt PBR + planar `Reflector`, Table Mountain massif, CBD blocks, harbor cranes, Table Bay ocean, articulated skater, 16 pigeons, late-afternoon sky dome + `PMREMGenerator`, `EffectComposer` + `UnrealBloomPass`. Fixed inverted slope sign and black PMREM capture (`far = 100`), tightened asphalt tiling, removed duplicate road center lines. | `index-round5.html.bak`, `screenshots/round-1..5.png` |
| **2 — Kill the Toy Look** (`SPEC2.md`) | Rounds 6–9 | Upgraded skater to 2-bone IK limbs, woven fleece/twill PBR, helmet/hood/backpack, sculpted hands/shoes; rebuilt 5 seated resident presets and feathered pigeons; built `0.22m` thick recessed walls with curtains/blinds/warm rooms, 13-slat shutters, gutters/downpipes; upgraded asphalt to `1024×1024` + micro-grain anti-tiling shader + organic feathered puddles. Fixed `LatheGeometry` inside-out winding and seated hip orientation. | `index-round9.html.bak`, `screenshots/round-6..9.png` |
| **3 — Vehicles, Stoeps, Background & Motion** (`SPEC3.md`) | Rounds 10–13 | Sculpted parked sedans & white Cape Town minibus taxi with wheel-arch cutouts, clearcoat paint, RHD interiors, lights, Western Cape plates, contact shadows; dialed back wet road mirror effect to broken shallow puddles; replaced slab stoeps with slope-hugging stepped terrace bays (`makeSlopeBaseBlock`); added lattice gantry cranes, moored ship, container stacks, shoreline foam, subtle CBD window grids, stratified Table Mountain; replaced 3D edge streaks with `radialMotionBlurShader`. | `index-round13.html.bak`, `screenshots/round-10..13.png` |
| **4 — Real Scanned Assets, HDRI, Cloth & Skin** (`SPEC4.md`) | Rounds 14–18 | Downloaded 7 Poly Haven CC0 scanned PBR texture sets + `victoria_sunset_2k.hdr` (used for `scene.environment`, rotated `-1.07 rad` to match `SUN_DIR`; procedural sky kept as background to avoid roadside hillside behind CBD). Added deterministic fixed-timestep `VerletCloth` (balcony laundry, skater hoodie hem skirt, chest drawstrings), resident alpha-cutout hair cards, and `MeshPhysicalMaterial` wrap-SSS skin + clearcoat wet eyes. Verified timeline `t=0/4/8/12/15`. | `index-round18.html.bak`, `screenshots/round-14..18.png`, `timeline-t*.png` |
| **5 — Offline Vendoring & First MP4** (`SPEC5.md`) | — | Vendored Three.js `0.170.0` + addons into `vendor/`. Added `?hud=0` and `window.__ready`. Built `export-video.mjs` (local HTTP server + single headless Chrome/SwiftShader CDP + atomic frame writes + resume validation). Rendered 480 frames at `1280×720` (dropped from `1600×900` due to `>45 min` projection) and encoded initial `bo-kaap-skate.mp4` (`24.87 MB`, replaced in Phase 10). | `index-round18-vendored.html.bak`, `export-video.mjs`, `vendor/`, `video-check-t*.png` |
| **6 — Vehicles & Street Props** (`SPEC6.md`) | Rounds 19–23 | Audited ambientCG (`2,975` items, 0 vehicles/props) and Poly Haven (`522` models, only `covered_car`). Downloaded 10 CC0 Poly Haven glTF street props (`assets/models/`): trash cans, trashbags, plastic/wooden crates, potted plants, calathea/clay planters, utility/power boxes, manhole cover. Executed deep procedural vehicle upgrade (multi-station lofted hulls, watertight closed roofs, curved windshields, mirrors, wipers, headlights, contact shadows). Added Cape Town street signs (`STOP`, `WALE ST`, `CHIAPPINI ST`, `NO_STOPPING`, `30`) and pole power-line hardware (insulators, V-braces, climbing steps, transformer cans). | `index-round23.html.bak`, `screenshots/round-19..23.png` |
| **7 — Rigged-Character Quality** (`SPEC7.md`) | Rounds 24–27 | Confirmed 0 CC0 rigged human glTF models in Poly Haven & ambientCG. Rebuilt skater and residents as continuous watertight `SkinnedMesh` garments (pelvis-to-legs, torso-to-sleeves, 47° A-pose bind, dense elbow/knee rings, forearm twist bones) with pose-space corrective morph targets and joint-driven flexion wrinkle shaders (`createFlexFabricMaterial`). Added vertex-sculpted heads, helmet hair cards with wind flutter, anatomical hands, vulcanized sneakers, and 2-bone IK foot grounding on local stoep/sidewalk height. | `index-round27.html.bak`, `screenshots/round-24..27.png` |
| **8 — Harbor, CBD, Ocean & Atmosphere** (`SPEC8.md`) | Rounds 28–31 | Downloaded CC0 `box_profile_metal_sheet` for corrugated shipping containers. Built coastal perimeter road, jersey barriers, weathered `concrete_floor_worn_001` harbor apron with `5.5m` expansion joints/tire wear/quay stripes, crane rails, bollards + mooring lines, detailed `CAPE FLATS` ship hull, lattice STS cranes + slewing jib crane. Expanded Foreshore CBD to 42 towers across 8 PBR archetypes and 5 massing styles with rooftop HVAC/tanks/dishes. Added time-driven Table Bay ocean `ShaderMaterial` (swells, Fresnel, sun glitter, shore foam), height-layered coastal haze (`THREE.ShaderChunk.fog_*`), and Table Mountain fynbos speckle/strata. | `index-round31.html.bak`, `screenshots/round-28..31.png` |
| **9 — Light & Post: Cinematic Finish** (`SPEC9.md`) | Rounds 32–34 | Replaced simple radial blur with custom post pipeline: `SceneToTargetPass`, `VelocityMotionBlurPass` (8-tap symmetric, depth-tapered, zero jitter stippling), `UnrealBloomPass`, `HalfResDofPass` (quarter-pixel cost, zero skater halo), and `FilmOutputPass` (`THREE.RawShaderMaterial` matching Three.js output stage: late-afternoon grade, halation reusing bloom mips, subtle chromatic aberration, film grain, vignette). Verified `clipAny: 0.00%` across `t=1/6/12/15`, determinism, and `~16.4 s/frame` SwiftShader benchmark. | `index-round32-broken.html.bak`, `index-round32.html.bak`, `index-round34.html.bak`, `screenshots/round-32..34.png` |
| **10 — Final Polish, Re-Export & Package** (`SPEC10.md`) | Rounds 35–36 | Targeted cheap clothing/clipping wins only: aligned kangaroo pocket contour (`rxAtY`/`rzAtY`/`bellyBow`, `wChest` weights, removed fold ripples), raised/widened Verlet hoodie hem skirt (`y=0.052..0.062`, `rx=0.156..0.164`, `rz=0.113..0.120`), tucked skater hands cleanly into sleeve cuffs (`y=+0.008`), verified `?hud=0`. Re-exported 480 deterministic `1280×720` frames via `export-video.mjs` (resumed from 390/480 after restart), encoded `bo-kaap-skate.mp4` (`19.06 MB`, `h264`, `yuv420p`, `crf 17`, `+faststart`), verified `ffprobe`, `freezedetect`, `signalstats`, and 6 extracted `final-check-t*.png` frames. Deleted `frames/` and `bo-kaap-skate-phase5.mp4`. | `index.html`, `bo-kaap-skate.mp4`, `screenshots/round-35..36*.png`, `screenshots/final-check-t*.png`, `FINAL-REPORT.md` |

### Models Used & Operational Interruptions (Honest Log)

- **Phases 1–8**: **Hydrogen XHigh** (per `ROADMAP-PHASES-6-10.md`).
  - *Phase 1*: Round 1 ended with an interrupted session leaving a black capture before `index.html` was patched and fixed in rounds 2–5.
  - *Phase 5*: Initial `1600×900` export exceeded the 45-min projection threshold and automatically switched to `1280×720`; a runtime restart killed the run at `38/480` frames. `export-video.mjs` gained `isValidFramePng` resume support and atomic `.tmp` writes, completing the remaining `442` frames cleanly.
  - *Phase 7*: Resumed cleanly after a runtime restart from the verified `index-round23.html.bak` checkpoint.
- **Phase 9**: **Hydrogen XHigh → Helium High (`gemini-helium-high`)**.
  - First Hydrogen XHigh attempt introduced `SceneToTargetPass` / `VelocityMotionBlurPass` / `HalfResDofPass` / `FilmOutputPass`, produced black `10 KB` round-32 PNGs (shader chunk collision in `FilmOutputPass` using `ShaderMaterial` instead of `RawShaderMaterial`), and hit Antigravity quota (`RESOURCE_EXHAUSTED 429` at ~04:12 UTC, resetting ~07:11 UTC). Coordinator restored `index-round31.html.bak` and preserved `index-round32-broken.html.bak` as evidence.
  - After quota reset, a resumed Hydrogen XHigh run fixed the black frame and captured the round-32 checkpoint (`index-round32.html.bak`), then hit a runtime restart.
  - Per Pop's switch (29 Dec 2026, 10:52 Asia/Tehran), remaining Phase 9 rounds (33–34) and all of Phase 10 ran on **Helium High**.
- **Phase 10**: **Helium High (`gemini-helium-high`)**.
  - Completed rounds 35–36 polish and started the 480-frame `1280×720` export (`_export-phase10.log`). A runtime restart killed the export at **`390/480`** valid frames (`5992.9s` elapsed, `~15.4 s/frame`).
  - Resumed `export-video.mjs` skipping all `390` existing frames; rendered the remaining **`90` frames** (`390..479`) in **`1031.19s`** (~17.2 min render, 18m47s wall including launch/settle, **`11.5 s/frame`**, `0` errors). Encoded, verified, inspected `final-check-t*.png`, cleaned up `frames/` and `bo-kaap-skate-phase5.mp4`, and packaged deliverables.

---

## 2. How to Run

### Interactive Viewing (Offline Local Server)
Because `index.html` loads local ES modules (`./vendor/...`), PBR textures, HDRI, and glTF props via relative URLs, serve the folder over HTTP rather than opening `file://`:

```bash
cd /home/hatch/workspace/threejs-skate-test
python3 -m http.server 8765
```

Then open in a WebGL-capable browser:
- **Live 16s loop**: `http://127.0.0.1:8765/`
- **Freeze at exact timestamp** (`0–16s`): `http://127.0.0.1:8765/?t=6`
- **Hide HUD overlay**: `http://127.0.0.1:8765/?t=6&hud=0`
- **Camera inspection presets**: append `&cam=skater`, `&cam=skaterback`, `&cam=people`, `&cam=car`, `&cam=minibus`, `&cam=props`, `&cam=propsleft`, or `&cam=bg`
- **Programmatic determinism hooks**: once `window.__ready === true`, call `window.__setTime(t)` to jump deterministically to time `t` (updates skater, IK, `VerletCloth`, pigeons, ocean waves, post-processing, and renders synchronously).

### Deterministic MP4 Export (`export-video.mjs`)
Requires Node.js, headless Chrome (path configured in `CHROME_PATH` inside `export-video.mjs`), and `ffmpeg`:

```bash
cd /home/hatch/workspace/threejs-skate-test
node export-video.mjs   # Renders 480 deterministic 1280x720 frames to frames/, auto-resuming valid PNGs
ffmpeg -y -framerate 30 -i frames/frame-%04d.png \
  -c:v libx264 -pix_fmt yuv420p -crf 17 -preset medium -movflags +faststart \
  bo-kaap-skate.mp4
```

*(Delete `frames/` and verify with `ffprobe` after encoding.)*

---

## 3. Asset Licenses & Third-Party Code

- **All textures, HDRI, and 3D prop models (`assets/`, `~77 MB`)** are from [Poly Haven](https://polyhaven.com/) under the **CC0 1.0 Universal (Public Domain)** license — no attribution legally required, safe for offline redistribution, zero hotlinking. Full per-asset manifest (URLs, resolutions, local paths, usage) is in [`ASSETS.md`](ASSETS.md):
  - *PBR Textures (8)*: `asphalt_04`, `white_stucco_02`, `concrete_floor_worn_001`, `cliff_side`, `rough_wood`, `box_profile_metal_sheet`, `polar_fleece`, `denim_fabric_04`
  - *HDRI (1)*: `victoria_sunset_2k.hdr`
  - *glTF Street Props (10)*: `metal_trash_can`, `trashbag`, `plastic_crate_02`, `wooden_crate_02`, `potted_plant_04`, `calathea_orbifolia_01`, `planter_pot_clay`, `utility_box_01`, `power_box_01`, `water_manhole_cover`
- **Vendored Three.js (`vendor/`, `1.5 MB`)**: `three@0.170.0` (`build/three.module.js`, `GLTFLoader`, `RGBELoader`, `Reflector`, `EffectComposer`, `OutputPass`, `Pass`, `MaskPass`, `RenderPass`, `ShaderPass`, `UnrealBloomPass`, `CopyShader`, `LuminosityHighPassShader`, `OutputShader`, `BufferGeometryUtils`) — **MIT License**.
- **Vehicles, humans, pigeons, harbor cranes, ship, CBD towers, street signs, and Table Mountain geometry** are custom procedural code inside `index.html`. (Poly Haven and ambientCG contained no suitable CC0 uncovered sedans, minibuses, or rigged human models.)

---

## 4. Deliverables & Disk Sizes

Total workspace size: **`318 MB`** (temporary `frames/` and `bo-kaap-skate-phase5.mp4` removed after verification).

| Deliverable | Size | Verification Notes |
| :--- | ---: | :--- |
| `bo-kaap-skate.mp4` | **`19,061,291` B (`19 MB`)** | `h264`, `yuv420p`, `1280×720`, `30/1 fps`, `480` frames, `16.000000s`, `~9.53 Mbps`, `+faststart` (`moov` at byte `32` before `mdat` at byte `6819`), `0` freezedetect events, `YAVG` `80.83–89.39` (mean `84.56`), `YDIF` `5.7046–15.4792` (mean `10.7906`), `0` low-diff frames, seamless resume across `f389→f390` (`YDIF` `11.71→11.29`) |
| `index.html` | **`424,487` B (`415 KB`)** | Self-contained app, offline `./vendor/` & `./assets/`, `0` console/network errors, deterministic `__setTime`/`__ready`/`?hud=0` |
| `export-video.mjs` | **`12,259` B (`12 KB`)** | Resume-capable headless Chrome/SwiftShader CDP frame exporter |
| `assets/` | **`77 MB`** | Local CC0 PBR textures, HDRI, and 10 glTF props |
| `vendor/` | **`1.5 MB`** | Local Three.js `0.170.0` core + addons |
| `screenshots/` | **`218 MB` (`134` PNGs)** | Full audit trail (`round-1..36`, close-ups, `timeline-t*`, `video-check-t*`, `final-check-t{0.5,3,6,9,12,15}.png`) |
| `ASSETS.md` | **`7,364` B (`7.2 KB`)** | Full CC0 asset manifest & URLs |
| `REPORT.md` | **`~86 KB`** | Phase-by-phase build log, metrics, and honest assessments (Phases 1–10) |
| `FINAL-REPORT.md` | this file | Executive summary, run instructions, licenses, gaps, reusable template |
| `SPEC.md`–`SPEC10.md`, `ROADMAP-PHASES-6-10.md`, `PHASE9-STATUS.md` | ~`36 KB` | Complete prompt/spec history |

---

## 5. Honest Remaining Gaps vs. Real Footage

1. **Procedural characters & close-up anatomy**: At hero chase framing (`?t=6`), the skater silhouette, hoodie hem, hair cards, backpack, and IK stance read cleanly; at extreme close-up (`?cam=skater`, `round-36-skater.png`), the face, wrist cuffs, flat red hoodie creases, jeans shading, and simplified hands/sneakers still read as stylized procedural CG rather than scanned/mocap human footage or Marvelous Designer cloth simulation.
2. **Procedural vehicles & mid/background assets**: Parked sedans, Cape Town minibus taxi, pigeons/gulls, STS harbor gantry cranes, moored `CAPE FLATS` container ship bow (`ConeGeometry`), and 42 Foreshore CBD towers remain clean procedural assemblies with canvas textures rather than scanned CAD/photogrammetry models.
3. **Hard spatial loop cut**: Under deterministic frame stepping (`__setTime`), `fadeOverlay` is disabled so individual frames don't darken; because the skater travels downhill from `z = 8.0` to `z ≈ -135`, looping `frame-0479 → frame-0000` is a hard cut (`YAVG` diff `24.30`) rather than a seamless spatial loop. (Live browser playback crossfades at the wrap.)
4. **Post-processing & lighting approximations**: `VelocityMotionBlurPass` models camera motion plus skater rigid-body delta (not per-object motion vectors for passing cars, birds, or swinging cloth). `HalfResDofPass` is a single-layer depth-aware separable Gaussian rather than physical bokeh with foreground scatter. Shadows are single-cascade `2048×2048` centered on the skater. Coastal haze is analytical single scattering (no volumetric crepuscular shafts), and Table Bay water lacks true planar reflections of cranes/ship or 3D breaking waves.
5. **Output resolution (`1280×720`)**: Exported at 720p rather than 1600×900/1080p due to headless SwiftShader CPU WebGL rendering cost (`~11.5–15.4 s/frame` at 720p).
6. **Audio**: Video export is silent (`0` audio streams); real street skate footage relies heavily on urethane wheel rumble, asphalt cracks, wind rush, distant harbor horns, and pigeon wings.

---

## 6. Reusable Prompt / Spec Template (Extracted from `SPEC.md`–`SPEC10.md`)

Use this structure when building ambitious single-file WebGL/Three.js shots autonomously with an agent:

```markdown
# Phase <N> — <Focus> (rounds <A>–<B>)

Continue from <checkpoint-file> (backup `index-round<prev>.html.bak`).
Model: <model>. Work ONLY inside <project-dir>.
Sequential execution, one headless browser, quota-efficient.
Invariants: 0 console/network errors, no regressions to prior phases,
deterministic `window.__setTime(t)` / `window.__ready` / `?hud=0`.

## 1. Layered Scope (pick 1–3 concrete systems per phase)
- Asset check first: query public CC0 APIs (Poly Haven / ambientCG);
  download verified CC0 files locally to `assets/` and log in `ASSETS.md`.
  If a category doesn't exist, state so honestly and run a deep procedural pass.
- Prioritize fixes from the previous phase's **honest remaining-CG list**.
- Drive all animation, cloth, waves, particles, and post FX strictly from
  scene time `t` or a fixed seed (never `Date.now()` / `Math.random()` per frame).

## 2. Screenshot-Review-and-Fix Loop (at least 3 rounds)
- Serve locally via HTTP, capture `<W>x<H>` at canonical hero timestamp (`?t=6`)
  plus dedicated inspection angles (`?cam=<closeup>`).
- **Look at every screenshot** before editing. List concrete defects with
  exact visual location, fix them, re-screenshot, and verify no regression.
- Verify timeline spread (`?t=1`, `t=6`, `t=12`, `t=15`), HUD-off (`?hud=0`),
  and determinism (`__setTime(a -> b -> a)` pixel/state equality).

## 3. Checkpoint & Export Rules
- Keep `index-round<N>.html.bak` before each phase.
- Export via resume-capable CDP script (`export-video.mjs`) writing frames
  atomically to `frames/` and validating PNG headers/dimensions/IEND on resume.
- Encode with `ffmpeg` (`libx264`, `yuv420p`, `crf 17`, `+faststart`) to a temp
  filename before replacing the prior video.
- Verify with `ffprobe`, `freezedetect`, `signalstats` (`YDIF`/`YAVG`), and
  visually inspect extracted check frames before deleting `frames/`.

## 4. Reporting
- Append Phase <N> to `REPORT.md`: changes, per-round defects & fixes,
  quantitative stats/render cost, model/interruption notes, and an **honest
  remaining-CG list** that becomes the input queue for Phase <N+1>.
```
