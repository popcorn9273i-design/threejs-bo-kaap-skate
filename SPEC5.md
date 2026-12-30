# Phase 5 — export the 16-second video (no scene redesign)

Work ONLY inside /home/hatch/workspace/threejs-skate-test. Turbo mode.
Goal: `bo-kaap-skate.mp4` — 16.0s, 30fps, 1600x900, H.264, no HUD text,
rendered deterministically frame by frame from the round-18 scene.
Do not redesign the scene. Backup first: `index-round18.html.bak`.

## Steps

1. **Vendor Three.js locally.** Download three@0.170.0 `build/three.module.js`
   and the used addons (`loaders/RGBELoader.js`, `objects/Reflector.js`,
   `postprocessing/{EffectComposer,OutputPass,RenderPass,ShaderPass,UnrealBloomPass}.js`
   plus their internal imports, e.g. `shaders/*`, `Pass.js`, `MaskPass.js`,
   `CopyShader.js`, `LuminosityHighPassShader.js`) into `vendor/`, preserving
   relative structure, and point the import map at `./vendor/...`. Verify
   `?t=6` still renders identical to round-18 (screenshot, compare visually,
   0 console errors). This makes the page fully offline/self-contained.
2. **HUD off switch.** Add `?hud=0` support hiding the bottom-left caption.
   Default behavior unchanged.
3. **Export script** `export-video.mjs` (Node, no new npm installs):
   - Serve the folder on 127.0.0.1 (any free port) from the script itself.
   - Launch headless Chrome at
     `/home/hatch/workspace/antigravity/browsers/chrome/linux-159.0.8154.112/chrome-linux64/chrome`
     with `--headless --no-sandbox --disable-dev-shm-usage
     --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader
     --window-size=1600,900 --remote-debugging-port=<free>`.
     NEVER `--disable-gpu` (kills WebGL).
   - Drive it over CDP with Node's built-in WebSocket/fetch (no puppeteer
     install). Load `/?hud=0`, wait until assets loaded and first frame
     rendered (poll a readiness flag or `window.__setTime` existence plus a
     settle delay; add a `window.__ready` flag in index.html if needed).
   - For frame i in 0..479: `window.__setTime(i/30)`, wait for render
     completion (double rAF or the synchronous render __setTime triggers —
     verify which), capture PNG via CDP `Page.captureScreenshot`, write to
     `frames/frame-%04d.png`. Sequential only, one frame at a time
     (memory: a previous run was OOM-killed; keep peak low, stream to disk,
     log progress every 30 frames with elapsed time).
   - Time the first 10 frames: if projected total > 45 min, drop to
     1280x720 and say so in the report; otherwise stay 1600x900.
4. **Encode** with ffmpeg (installed): 
   `ffmpeg -framerate 30 -i frames/frame-%04d.png -c:v libx264 -pix_fmt yuv420p -crf 17 -preset medium -movflags +faststart bo-kaap-skate.mp4`
   Verify with ffprobe: duration 16.0s, 480 frames, 30fps, resolution.
5. **Verify motion**: extract 6 frames from the mp4 (t=0.5,3,6,9,12,15) into
   `screenshots/video-check-*.png`, LOOK at them, confirm no black frames,
   no HUD, skater/pigeons/cloth progress sensibly, loop seam sane. Also
   check frame-to-frame difference stats (ffmpeg signalstats or file sizes)
   for frozen/duplicated stretches. Report any motion defect you spot
   honestly; fix only export-pipeline defects, not scene design.
6. Delete `frames/` after successful encode (keep the mp4 + check frames).
   Append Phase 5 to REPORT.md: method, resolution, render time, file size,
   verification results, motion defects observed. Kill servers/Chrome.
