# Phase 7 — people: rigged-character quality (rounds 24–26+)

Continue from round-23 (backup `index-round23.html.bak`). Work ONLY inside
/home/hatch/workspace/threejs-skate-test. Turbo. At least 3 rounds
(`screenshots/round-24.png` … `round-26.png`), `?t=6` 1600x900, 0 console
errors, no regressions, `__setTime`/`__ready`/`?hud=0` keep working,
serve/screenshot/inspect/fix yourself, sequential one Chrome.
(Note: phase 6 used rounds 19–23, so numbering shifted from roadmap.)

## 1. CC0 rigged human check (quick, honest)

Check Poly Haven models + ambientCG 3DModel catalogs for a rigged human
glTF. Phase 6 already found ambientCG has no people and Poly Haven is
mostly props; verify quickly for human/character entries. Only use one if
clearly CC0, rigged, and posable with the existing deterministic animation
in one round without breaking the scene; keep whichever looks better and
record in ASSETS.md. Otherwise say why and do §2. No accounts/purchases.

## 2. Procedural character quality pass

Skater + seated residents:
- Proportions/anatomy: head-to-body ratio, neck/shoulder line, pelvis,
  limb segment lengths; no mannequin stiffness in pose silhouette.
- Joint deformation: elbows/knees/shoulders/hips without candy-wrapper
  twist or collapsing volume — add joint filler spheres/capsules blended
  into sleeves/jeans, crease geometry at inner elbow/knee, correct
  rotation axes so flexion looks anatomical at t=1 (push), t=6, t=12.
- Hands/feet: finger segmentation and curl, thumb opposition, knuckles;
  shoes with toe box, sole tread edge, laces, ankle collar; feet locked
  to board grip without floating/clipping through carves.
- Clothing: wrinkle normal/crease detail that follows flexion (procedural
  crease lines at elbows/knees/waist driven by joint angle), hoodie
  pocket/cuffs/hem (keep Verlet hem/drawstrings), jeans seams/pockets,
  backpack straps over shoulders without clipping.
- Hair: skater hair cards peeking under helmet edges (nape/sideburns),
  residents keep phase-4 hair cards, varied.
- Face at `?cam=skater`: brow/eye/nose/lip/jaw refinement, ears, skin
  wrap-SSS from phase 4 kept, helmet strap/vents; avoid uncanny — stylized
  clean beats almost-real. Residents' faces varied skin tones/features.
- Contact: board contact shadow, stoep sitting contact, hand-on-knee etc.

Verify close-ups `?cam=skater`, `?cam=people` each round plus main frame,
and timeline spot checks t=1/12 in final round.

## Reporting

Append Phase 7 to REPORT.md: CC0 human search result, per-round
findings/fixes, honest remaining-CG list. Kill server/Chrome.
