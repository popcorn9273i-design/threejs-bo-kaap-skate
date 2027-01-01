import { useCallback, useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import {
  type BoKaapController,
  type FrameInfo,
  RENDER_HEIGHT,
  RENDER_WIDTH,
  createBoKaapScene,
} from './scene/createBoKaapScene';
import {
  type AssetLoadStatus,
  type LoadedAssets,
  loadBoKaapAssets,
} from './scene/assetLoader';
import { DEFAULT_TIME, LOOP_DURATION, roadY } from './scene/timeline';
import type { PostMode } from './scene/post';

const INITIAL_STATUS: AssetLoadStatus = {
  loaded: 0,
  total: 0,
  errors: 0,
  failedPaths: [],
  done: false,
};

interface DeterminismResult {
  status: 'idle' | 'running' | 'pass' | 'fail';
  hashA: string;
  hashB: string;
  detail?: string;
}

interface LockAuditResult {
  status: 'idle' | 'running' | 'pass' | 'fail';
  text: string;
}

type CamPreset = 'main' | 'face2x' | 'cloth2x' | 'cars2x' | 'harbor2x' | 'road2x' | 'facade2x';

interface DbgSceneHandle {
  THREE: typeof THREE;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  composer: { render: () => void };
  skaterRoot: THREE.Group;
  motionBlurPass: {
    postMode?: PostMode;
    material: { uniforms: { uMotionScale: { value: number } } };
  };
  halfResDofPass: {
    postMode?: PostMode;
    focusDist: number;
    setFocus: (dist: number, strength: number) => void;
    setTime?: (t: number) => void;
  };
  filmOutputPass: {
    postMode?: PostMode;
    setParams: (
      focusDist: number,
      dofStrength: number,
      t: number,
      skaterFocus: THREE.Vector3,
      boardFocus: THREE.Vector3,
      motionFlag: number,
    ) => void;
  };
}

interface TelemetrySnapshot {
  rendererApi: string;
  gpuRenderer: string;
  rtType: string;
  triangles: number;
  drawCalls: number;
  geometries: number;
  textures: number;
  camPos: [number, number, number];
  camTarget: [number, number, number];
  fov: number;
  aspect: number;
  skaterPos: [number, number, number];
  t: number;
}

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  rendererApi: '—',
  gpuRenderer: '—',
  rtType: '—',
  triangles: 0,
  drawCalls: 0,
  geometries: 0,
  textures: 0,
  camPos: [0, 0, 0],
  camTarget: [0, 0, 0],
  fov: 0,
  aspect: Number((RENDER_WIDTH / RENDER_HEIGHT).toFixed(4)),
  skaterPos: [0, 0, 0],
  t: DEFAULT_TIME,
};

// Minimal shim so loadBoKaapAssets starts immediately on mount even if WebGL is unavailable
const ANISO_SHIM_RENDERER = {
  capabilities: {
    getMaxAnisotropy: () => 4,
  },
} as unknown as THREE.WebGLRenderer;

function fmtVec3(v: [number, number, number]): string {
  return `(${v[0].toFixed(3)}, ${v[1].toFixed(3)}, ${v[2].toFixed(3)})`;
}

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<BoKaapController | null>(null);
  const mountGenRef = useRef(0);
  const assetsGenRef = useRef(0);
  const assetsPromiseRef = useRef<Promise<LoadedAssets> | null>(null);
  const loadedAssetsRef = useRef<LoadedAssets | null>(null);

  const fadeOverlayRef = useRef<HTMLDivElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const drawCallsRef = useRef<HTMLSpanElement | null>(null);
  const memTextRef = useRef<HTMLSpanElement | null>(null);
  const scrubberRef = useRef<HTMLInputElement | null>(null);

  const renderMsRef = useRef<HTMLSpanElement | null>(null);
  const focusDistRef = useRef<HTMLSpanElement | null>(null);
  const presetRef = useRef<CamPreset>('main');
  const postModeRef = useRef<PostMode>('full');
  const lastRenderMsRef = useRef<number | null>(null);
  const lastFocusDistRef = useRef<number | null>(null);
  const origComposerRenderRef = useRef<(() => void) | null>(null);

  const [assetStatus, setAssetStatus] = useState<AssetLoadStatus>(INITIAL_STATUS);
  const [ready, setReady] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [debugOpen, setDebugOpen] = useState(false);
  const [camPreset, setCamPreset] = useState<CamPreset>('main');
  const [postMode, setPostMode] = useState<PostMode>('full');
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [determinism, setDeterminism] = useState<DeterminismResult>({
    status: 'idle',
    hashA: '',
    hashB: '',
  });
  const [lockAudit, setLockAudit] = useState<LockAuditResult>({
    status: 'idle',
    text: 'Lock: not run',
  });
  const [hudVisible, setHudVisible] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('hud') !== '0';
  });

  const applyFrameInfo = useCallback((info: FrameInfo) => {
    if (fadeOverlayRef.current) {
      fadeOverlayRef.current.style.opacity = info.fadeOpacity.toFixed(3);
    }
    if (timeTextRef.current) {
      timeTextRef.current.textContent = `${info.time.toFixed(2)}s / ${LOOP_DURATION.toFixed(2)}s`;
    }
    if (drawCallsRef.current) {
      drawCallsRef.current.textContent = String(info.drawCalls);
    }
    if (memTextRef.current) {
      memTextRef.current.textContent = `${info.geometries}/${info.textures}`;
    }
    if (scrubberRef.current) {
      scrubberRef.current.value = info.time.toFixed(2);
    }
    setPlaying((prev) => (prev === info.playing ? prev : info.playing));
    setTelemetry({
      rendererApi: info.rendererApi,
      gpuRenderer: info.gpuRenderer,
      rtType: info.rtType,
      triangles: info.triangles,
      drawCalls: info.drawCalls,
      geometries: info.geometries,
      textures: info.textures,
      camPos: info.camPos,
      camTarget: info.camTarget,
      fov: info.fov,
      aspect: info.aspect,
      skaterPos: info.skaterPos,
      t: info.time,
    });
    if (renderMsRef.current && lastRenderMsRef.current !== null) {
      renderMsRef.current.textContent = `${lastRenderMsRef.current.toFixed(1)} ms`;
    }
    if (focusDistRef.current && lastFocusDistRef.current !== null) {
      focusDistRef.current.textContent = `${lastFocusDistRef.current.toFixed(2)} m`;
    }
  }, []);

  // Re-sync Render ms and Focus readouts whenever Gate 0 Debug panel or HUD toggles visible
  useEffect(() => {
    if (hudVisible && debugOpen && renderMsRef.current) {
      renderMsRef.current.textContent =
        lastRenderMsRef.current !== null ? `${lastRenderMsRef.current.toFixed(1)} ms` : '—';
    }
    if (hudVisible && debugOpen && focusDistRef.current) {
      focusDistRef.current.textContent =
        lastFocusDistRef.current !== null ? `${lastFocusDistRef.current.toFixed(2)} m` : '—';
    }
  }, [debugOpen, hudVisible]);

  // Wrap composer.render once scene is ready to measure single-frame Render ms and apply close-up presets in-place (1 frame per render!)
  useEffect(() => {
    if (!ready) return;
    const dbg = window.__dbg as unknown as DbgSceneHandle | undefined;
    if (!dbg || !dbg.composer || !dbg.THREE) return;

    const composer = dbg.composer;
    const origRender = composer.render;
    origComposerRenderRef.current = origRender;

    const T = dbg.THREE;
    const anchorPos = new T.Vector3();
    const anchorQuat = new T.Quaternion();
    const fwd = new T.Vector3();
    const right = new T.Vector3();
    const worldUp = new T.Vector3(0, 1, 0);
    const targetPos = new T.Vector3();
    const camPos = new T.Vector3();

    const applyPresetCamera = (preset: CamPreset) => {
      if (preset === 'main') return;
      const root = dbg.skaterRoot;
      root.updateMatrixWorld(true);
      const tNow = controllerRef.current?.getTime() ?? DEFAULT_TIME;

      if (preset === 'face2x') {
        const headObj = (root.userData.headAnchor as THREE.Object3D | undefined) ?? root;
        headObj.getWorldPosition(anchorPos);
        headObj.getWorldQuaternion(anchorQuat);
        // Sculpted head faces local -Z inside headCenter; right is local +X
        fwd.set(0, 0, -1).applyQuaternion(anchorQuat).normalize();
        right.set(1, 0, 0).applyQuaternion(anchorQuat).normalize();
        targetPos.copy(anchorPos).addScaledVector(worldUp, -0.024);
        camPos
          .copy(targetPos)
          .addScaledVector(fwd, 0.48)
          .addScaledVector(right, 0.16)
          .addScaledVector(worldUp, -0.02);
        dbg.camera.fov = 34;
        dbg.camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
        dbg.camera.position.copy(camPos);
        dbg.camera.up.set(0, 1, 0);
        dbg.camera.lookAt(targetPos);
        dbg.camera.updateProjectionMatrix();
        dbg.camera.updateMatrixWorld(true);
        const focusDist = camPos.distanceTo(targetPos);
        dbg.motionBlurPass.material.uniforms.uMotionScale.value = 0.0;
        dbg.halfResDofPass.setFocus(focusDist, 0.14);
        dbg.filmOutputPass.setParams(focusDist, 0.14, tNow, targetPos, targetPos, 0.0);
      } else if (preset === 'cloth2x') {
        const clothObj = (root.userData.clothAnchor as THREE.Object3D | undefined) ?? root;
        clothObj.getWorldPosition(anchorPos);
        clothObj.getWorldQuaternion(anchorQuat);
        // Rear-side 3/4 view frames thick ribbed hoodie hem cuff pleats & indigo twill jeans cleanly
        fwd.set(0, 0, 1).applyQuaternion(anchorQuat).normalize();
        right.set(1, 0, 0).applyQuaternion(anchorQuat).normalize();
        targetPos.copy(anchorPos).addScaledVector(worldUp, 0.01);
        camPos
          .copy(targetPos)
          .addScaledVector(fwd, 0.68)
          .addScaledVector(right, 0.34)
          .addScaledVector(worldUp, -0.06);
        dbg.camera.fov = 38;
        dbg.camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
        dbg.camera.position.copy(camPos);
        dbg.camera.up.set(0, 1, 0);
        dbg.camera.lookAt(targetPos);
        dbg.camera.updateProjectionMatrix();
        dbg.camera.updateMatrixWorld(true);
        const focusDist = camPos.distanceTo(targetPos);
        dbg.motionBlurPass.material.uniforms.uMotionScale.value = 0.0;
        dbg.halfResDofPass.setFocus(focusDist, 0.16);
        dbg.filmOutputPass.setParams(focusDist, 0.16, tNow, targetPos, targetPos, 0.0);
      } else if (preset === 'cars2x') {
        targetPos.set(-1.4, -9.85, -57.8);
        camPos.set(1.0, -7.25, -48.6);
        dbg.camera.fov = 48;
        dbg.camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
        dbg.camera.position.copy(camPos);
        dbg.camera.up.set(0, 1, 0);
        dbg.camera.lookAt(targetPos);
        dbg.camera.updateProjectionMatrix();
        dbg.camera.updateMatrixWorld(true);
        const focusDist = camPos.distanceTo(targetPos);
        dbg.motionBlurPass.material.uniforms.uMotionScale.value = 0.0;
        dbg.halfResDofPass.setFocus(focusDist, 0.04);
        dbg.filmOutputPass.setParams(focusDist, 0.04, tNow, targetPos, targetPos, 0.0);
      } else if (preset === 'harbor2x') {
        targetPos.set(2.0, -21.0, -234.0);
        camPos.set(0.0, -11.8, -158.0);
        dbg.camera.fov = 44;
        dbg.camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
        dbg.camera.position.copy(camPos);
        dbg.camera.up.set(0, 1, 0);
        dbg.camera.lookAt(targetPos);
        dbg.camera.updateProjectionMatrix();
        dbg.camera.updateMatrixWorld(true);
        const focusDist = camPos.distanceTo(targetPos);
        dbg.motionBlurPass.material.uniforms.uMotionScale.value = 0.0;
        dbg.halfResDofPass.setFocus(focusDist, 0.0);
        dbg.filmOutputPass.setParams(focusDist, 0.0, tNow, targetPos, targetPos, 0.0);
      } else if (preset === 'road2x') {
        const camZ = -44.6;
        const tgtZ = -51.4;
        targetPos.set(2.15, roadY(tgtZ) + 0.12, tgtZ);
        camPos.set(-0.15, roadY(camZ) + 0.90, camZ);
        dbg.camera.fov = 44;
        dbg.camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
        dbg.camera.position.copy(camPos);
        dbg.camera.up.set(0, 1, 0);
        dbg.camera.lookAt(targetPos);
        dbg.camera.updateProjectionMatrix();
        dbg.camera.updateMatrixWorld(true);
        const focusDist = camPos.distanceTo(targetPos);
        dbg.motionBlurPass.material.uniforms.uMotionScale.value = 0.0;
        dbg.halfResDofPass.setFocus(focusDist, 0.08);
        dbg.filmOutputPass.setParams(focusDist, 0.08, tNow, targetPos, targetPos, 0.0);
      } else if (preset === 'facade2x') {
        // Frame left green/orange & right magenta/teal Bo-Kaap facades, windows, balconies, and stoep-to-curb seams
        const camZ = -40.6;
        const tgtZ = -52.2;
        targetPos.set(0.0, roadY(tgtZ) + 2.30, tgtZ);
        camPos.set(0.0, roadY(camZ) + 2.00, camZ);
        dbg.camera.fov = 42;
        dbg.camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
        dbg.camera.position.copy(camPos);
        dbg.camera.up.set(0, 1, 0);
        dbg.camera.lookAt(targetPos);
        dbg.camera.updateProjectionMatrix();
        dbg.camera.updateMatrixWorld(true);
        const focusDist = camPos.distanceTo(targetPos);
        dbg.motionBlurPass.material.uniforms.uMotionScale.value = 0.0;
        dbg.halfResDofPass.setFocus(focusDist, 0.04);
        dbg.filmOutputPass.setParams(focusDist, 0.04, tNow, targetPos, targetPos, 0.0);
      }
    };

    const wrappedRender = () => {
      applyPresetCamera(presetRef.current);
      const tNow = controllerRef.current?.getTime() ?? DEFAULT_TIME;
      // Sync Post mode & deterministic frame-seeded bokeh rotation across all post passes
      const mode = postModeRef.current;
      dbg.motionBlurPass.postMode = mode;
      dbg.halfResDofPass.postMode = mode;
      dbg.halfResDofPass.setTime?.(tNow);
      dbg.filmOutputPass.postMode = mode;

      const t0 = performance.now();
      origRender.call(composer);
      const elapsed = performance.now() - t0;
      lastRenderMsRef.current = elapsed;
      lastFocusDistRef.current = dbg.halfResDofPass.focusDist;
      if (renderMsRef.current) {
        renderMsRef.current.textContent = `${elapsed.toFixed(1)} ms`;
      }
      if (focusDistRef.current) {
        focusDistRef.current.textContent = `${dbg.halfResDofPass.focusDist.toFixed(2)} m`;
      }
    };

    composer.render = wrappedRender;
    return () => {
      composer.render = origRender;
      origComposerRenderRef.current = null;
    };
  }, [ready]);

  const applyCameraPreset = useCallback(
    (next: CamPreset) => {
      const ctrl = controllerRef.current;
      presetRef.current = next;
      setCamPreset(next);
      // 'skater' sets isDetailCam=true (disables motion blur cleanly), null restores exact Gate 0 Main camera
      window.__camMode = next === 'main' ? null : 'skater';
      if (ctrl && !contextLost) {
        ctrl.setTime(ctrl.getTime());
      }
    },
    [contextLost],
  );

  const applyPostMode = useCallback(
    (next: PostMode) => {
      const ctrl = controllerRef.current;
      postModeRef.current = next;
      setPostMode(next);
      if (ctrl && !contextLost) {
        // Render exactly one frame without changing t or camera
        ctrl.setTime(ctrl.getTime());
      }
    },
    [contextLost],
  );

  // Expose window.__setHud and 'H' keyboard shortcut to toggle HUD + Gate 0 debug strip
  useEffect(() => {
    window.__setHud = (visible: boolean) => {
      setHudVisible(Boolean(visible));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (event.key === 'h' || event.key === 'H') {
        setHudVisible((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      delete window.__setHud;
    };
  }, []);

  // Decoupled asset loading: starts IMMEDIATELY on mount, completely independent of WebGL creation
  const ensureAssetsPromise = useCallback((): Promise<LoadedAssets> => {
    if (loadedAssetsRef.current) {
      return Promise.resolve(loadedAssetsRef.current);
    }
    if (assetsPromiseRef.current) {
      return assetsPromiseRef.current;
    }

    const myAssetGen = ++assetsGenRef.current;
    setAssetError(null);
    setAssetStatus(INITIAL_STATUS);

    const promise = loadBoKaapAssets(ANISO_SHIM_RENDERER, (status) => {
      if (assetsGenRef.current === myAssetGen) {
        setAssetStatus(status);
      }
    })
      .then((loaded) => {
        if (assetsGenRef.current === myAssetGen) {
          loadedAssetsRef.current = loaded;
        }
        return loaded;
      })
      .catch((err) => {
        if (assetsGenRef.current === myAssetGen) {
          assetsPromiseRef.current = null;
          setAssetError(err instanceof Error ? err.message : String(err));
        }
        throw err;
      });

    assetsPromiseRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    ensureAssetsPromise().catch(() => {
      // Errors surfaced cleanly via assetStatus.failedPaths and assetError state
    });
  }, [ensureAssetsPromise]);

  // WebGL initialization effect (re-runs only when user clicks manual "Retry WebGL Init")
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const myGen = ++mountGenRef.current;
    let cancelled = false;
    let instance: BoKaapController | null = null;

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    setReady(false);
    setWebglError(null);
    setContextLost(false);
    setPlaying(false);
    presetRef.current = 'main';
    setCamPreset('main');
    window.__camMode = null;
    lastRenderMsRef.current = null;
    setDeterminism({ status: 'idle', hashA: '', hashB: '' });

    const isActive = () => !cancelled && mountGenRef.current === myGen;
    const assetsPromise = ensureAssetsPromise();

    createBoKaapScene({
      container,
      preloadedAssets: assetsPromise,
      isCancelled: () => !isActive(),
      onAssetStatus: (status) => {
        if (isActive()) {
          setAssetStatus(status);
        }
      },
      onFrameInfo: (info) => {
        if (isActive()) {
          applyFrameInfo(info);
        }
      },
      onFatalError: (err) => {
        if (isActive()) {
          setWebglError(err.message);
        }
      },
      onContextLost: () => {
        if (isActive()) {
          setContextLost(true);
          setPlaying(false);
          // Clear cached assets so a manual retry reloads textures onto the fresh context
          loadedAssetsRef.current = null;
          assetsPromiseRef.current = null;
          setWebglError('WebGL context was lost. Click "Retry WebGL Init" or reload to recover.');
        }
      },
      onReady: () => {
        if (isActive()) {
          setReady(true);
        }
      },
    })
      .then((ctrl) => {
        if (!isActive()) {
          ctrl.dispose();
          return;
        }
        instance = ctrl;
        controllerRef.current = ctrl;
        window.__setTime = (t: number) => {
          if (isActive()) {
            ctrl.setTime(t);
          }
        };
      })
      .catch((err) => {
        if (isActive()) {
          const msg = err instanceof Error ? err.message : String(err);
          // Avoid overwriting specific WebGL error if asset error already surfaced
          setWebglError((prev) => prev ?? msg);
        }
      });

    return () => {
      cancelled = true;
      delete window.__setTime;
      controllerRef.current = null;
      if (instance) {
        instance.dispose();
        instance = null;
      }
      while (container.firstChild) {
        container.removeChild(container.firstChild);
      }
    };
  }, [applyFrameInfo, ensureAssetsPromise, retryNonce]);

  const handleRetryWebGL = () => {
    setWebglError(null);
    setContextLost(false);
    if (assetError) {
      loadedAssetsRef.current = null;
      assetsPromiseRef.current = null;
      setAssetError(null);
    }
    setRetryNonce((n) => n + 1);
  };

  const handleTogglePlay = () => {
    const ctrl = controllerRef.current;
    if (!ctrl || contextLost) return;
    const next = !ctrl.isPlaying();
    ctrl.setPlaying(next);
    setPlaying(next);
  };

  const jumpToTime = useCallback(
    (targetT: number) => {
      const ctrl = controllerRef.current;
      if (!ctrl || contextLost) return;
      const clamped = Math.max(0, Math.min(LOOP_DURATION, Number.isFinite(targetT) ? targetT : 0));
      if (scrubberRef.current) {
        scrubberRef.current.value = clamped.toFixed(2);
      }
      if (timeTextRef.current) {
        timeTextRef.current.textContent = `${clamped.toFixed(2)}s / ${LOOP_DURATION.toFixed(2)}s`;
      }
      if (typeof window.__setTime === 'function') {
        window.__setTime(clamped);
      } else {
        ctrl.setTime(clamped);
      }
    },
    [contextLost],
  );

  const handleScrub = (event: React.FormEvent<HTMLInputElement> | React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(event.currentTarget.value);
    jumpToTime(val);
  };

  const handleJumpToSix = () => {
    jumpToTime(6.0);
  };

  const handleRunLockAudit = () => {
    const ctrl = controllerRef.current;
    const dbg = window.__dbg as unknown as DbgSceneHandle | undefined;
    if (!ctrl || !dbg || !dbg.renderer || contextLost || !window.__setTime) {
      setLockAudit({ status: 'fail', text: 'Lock: FAIL | Renderer not ready' });
      return;
    }

    const startGen = mountGenRef.current;
    const isStillValid = () =>
      mountGenRef.current === startGen &&
      controllerRef.current === ctrl &&
      typeof window.__setTime === 'function';

    const prevTime = ctrl.getTime();
    const prevPreset = presetRef.current;
    const prevPostMode = postModeRef.current;
    const prevCamMode = window.__camMode;

    setLockAudit({ status: 'running', text: 'Lock: running 4-Pt audit...' });

    window.setTimeout(() => {
      if (!isStillValid()) return;
      try {
        const gl = dbg.renderer.getContext();
        const buf = new Uint8Array(RENDER_WIDTH * RENDER_HEIGHT * 4);
        const hist = new Uint32Array(256);

        // Temporarily switch to Main + Post: Full for production lock audit
        presetRef.current = 'main';
        postModeRef.current = 'full';
        window.__camMode = null;

        let p1 = 0;
        let clipPct = 0;
        let nanErrors = 0;
        let fourPtBad: string | null = null;
        const checkpoints = [0.0, 6.0, 12.0, 15.9];

        for (const tp of checkpoints) {
          ctrl.setTime(tp);
          const sPos = dbg.skaterRoot.position;
          const cPos = dbg.camera.position;
          const focusD = dbg.halfResDofPass.focusDist;
          if (
            !Number.isFinite(sPos.x) ||
            !Number.isFinite(sPos.y) ||
            !Number.isFinite(sPos.z) ||
            !Number.isFinite(cPos.x) ||
            !Number.isFinite(cPos.y) ||
            !Number.isFinite(cPos.z) ||
            !Number.isFinite(focusD) ||
            focusD <= 0.1
          ) {
            nanErrors++;
            fourPtBad = `t=${tp.toFixed(1)} non-finite`;
          }

          gl.readPixels(0, 0, RENDER_WIDTH, RENDER_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          const totalPx = RENDER_WIDTH * RENDER_HEIGHT;
          let lumSum = 0;
          if (tp === 6.0) {
            hist.fill(0);
            let clipped = 0;
            for (let i = 0; i < buf.length; i += 4) {
              const y = Math.min(
                255,
                Math.round(0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]),
              );
              hist[y]++;
              lumSum += y;
              if (y >= 252) clipped++;
            }
            const p1Target = Math.floor(totalPx * 0.01);
            let acc = 0;
            for (let bin = 0; bin < 256; bin++) {
              acc += hist[bin];
              if (acc >= p1Target) {
                p1 = bin;
                break;
              }
            }
            clipPct = (clipped / totalPx) * 100;
          } else {
            // Fast stride check on 0.0, 12.0, 15.9 for black/white frame failure
            let sampled = 0;
            for (let i = 0; i < buf.length; i += 64) {
              lumSum += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
              sampled++;
            }
            const meanY = lumSum / Math.max(1, sampled);
            if (!Number.isFinite(meanY) || meanY < 8 || meanY > 252) {
              fourPtBad = `t=${tp.toFixed(1)} meanY=${meanY.toFixed(1)}`;
            }
            continue;
          }
          const meanY6 = lumSum / totalPx;
          if (!Number.isFinite(meanY6) || meanY6 < 8 || meanY6 > 252) {
            fourPtBad = `t=6.0 meanY=${meanY6.toFixed(1)}`;
          }
        }

        // Canonical deterministic hash check at t=6.0 -> 0.0 -> 6.0
        window.__setTime!(6.0);
        const hashA = ctrl.hashCanvasPixels();
        window.__setTime!(0.0);
        window.__setTime!(6.0);
        const hashB = ctrl.hashCanvasPixels();
        const hashOk =
          hashA !== 'read-error' && hashA !== 'context-lost' && hashA === hashB;

        const fourPtOk = nanErrors === 0 && fourPtBad === null;
        const p1Ok = p1 >= 10 && p1 <= 16;
        const pass = p1Ok && clipPct < 2.0 && fourPtOk && hashOk;
        const fourPtLabel = fourPtOk
          ? `OK (${nanErrors} NaN)`
          : `FAIL (${fourPtBad ?? `${nanErrors} NaN`})`;
        const hashLabel = hashOk ? hashA : `FAIL(${hashA}!=${hashB})`;

        setLockAudit({
          status: pass ? 'pass' : 'fail',
          text: `Lock: ${pass ? 'PASS' : 'FAIL'} | P1 ${p1} | Clip ${clipPct.toFixed(2)}% | 4-Pt: ${fourPtLabel} | Hash ${hashLabel}`,
        });
      } catch (err) {
        setLockAudit({
          status: 'fail',
          text: `Lock: FAIL | ${err instanceof Error ? err.message : String(err)}`,
        });
      } finally {
        // Restore exact user preset, Post mode, camMode, and t
        presetRef.current = prevPreset;
        postModeRef.current = prevPostMode;
        window.__camMode = prevCamMode;
        ctrl.setTime(prevTime);
      }
    }, 30);
  };

  const handleVerifyDeterminism = () => {
    const ctrl = controllerRef.current;
    if (!ctrl || contextLost || !window.__setTime) {
      setDeterminism({
        status: 'fail',
        hashA: 'n/a',
        hashB: 'n/a',
        detail: 'Renderer not ready',
      });
      return;
    }

    const startGen = mountGenRef.current;
    const isStillValid = () =>
      mountGenRef.current === startGen &&
      controllerRef.current === ctrl &&
      typeof window.__setTime === 'function';

    const prevTime = ctrl.getTime();
    const prevPreset = presetRef.current;
    const prevPostMode = postModeRef.current;
    const prevCamMode = window.__camMode;
    const restoreState = () => {
      if (!isStillValid()) return;
      presetRef.current = prevPreset;
      postModeRef.current = prevPostMode;
      window.__camMode = prevCamMode;
      ctrl.setTime(prevTime);
    };

    setDeterminism({ status: 'running', hashA: '...', hashB: '...' });

    // Yield between steps so the UI paints "checking..." immediately and never blocks the click handler
    window.setTimeout(() => {
      if (!isStillValid()) return;
      try {
        // Force Main + Post: Full for canonical determinism verification
        presetRef.current = 'main';
        postModeRef.current = 'full';
        window.__camMode = null;

        window.__setTime!(6);
        const hashA = ctrl.hashCanvasPixels();
        window.setTimeout(() => {
          if (!isStillValid()) return;
          try {
            window.__setTime!(0);
            window.setTimeout(() => {
              if (!isStillValid()) return;
              try {
                window.__setTime!(6);
                const hashB = ctrl.hashCanvasPixels();
                const valid = hashA !== 'read-error' && hashA !== 'context-lost';
                const pass = valid && hashA === hashB;
                setDeterminism({
                  status: pass ? 'pass' : 'fail',
                  hashA,
                  hashB,
                  detail: pass ? `hash ${hashA} === ${hashB}` : `hash ${hashA} !== ${hashB}`,
                });
              } catch (e) {
                setDeterminism({
                  status: 'fail',
                  hashA,
                  hashB: 'err',
                  detail: e instanceof Error ? e.message : String(e),
                });
              } finally {
                restoreState();
              }
            }, 0);
          } catch (e) {
            setDeterminism({
              status: 'fail',
              hashA,
              hashB: 'err',
              detail: e instanceof Error ? e.message : String(e),
            });
            restoreState();
          }
        }, 0);
      } catch (e) {
        setDeterminism({
          status: 'fail',
          hashA: 'err',
          hashB: 'err',
          detail: e instanceof Error ? e.message : String(e),
        });
        restoreState();
      }
    }, 20);
  };

  const fatalMessage = webglError ?? assetError;
  const hasErrors = assetStatus.errors > 0 || fatalMessage !== null || contextLost;

  return (
    <main
      className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[#141115] select-none"
      data-state={
        fatalMessage || contextLost ? 'error' : ready ? (playing ? 'playing' : 'paused') : 'loading'
      }
    >
      <div
        className="relative aspect-video max-h-full max-w-full overflow-hidden bg-[#120e0c]"
        style={{
          width: 'min(100vw, calc(100vh * 16 / 9))',
          height: 'min(100vh, calc(100vw * 9 / 16))',
        }}
      >
        <div ref={containerRef} className="h-full w-full" />

        <div
          ref={fadeOverlayRef}
          className="pointer-events-none fixed inset-0 z-10 bg-[#120e0c]"
          style={{ opacity: 0 }}
        />

        {!ready && !fatalMessage && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#120e0c]/90 px-6 text-center text-[#f5efe8]">
            <p className="text-sm font-medium tracking-wide">
              Loading Bo-Kaap assets...
            </p>
            <p className="mt-2 font-mono text-xs text-[#d6c9bc]">
              Assets: {assetStatus.loaded}/{assetStatus.total} (Errors: {assetStatus.errors})
            </p>
          </div>
        )}

        {fatalMessage && (
          <div
            role="alert"
            data-testid="webgl-error-panel"
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#160808]/95 p-6 font-mono text-[#ffe5e5]"
          >
            <div className="w-full max-w-2xl border-2 border-red-500 bg-[#240b0b] p-5 shadow-2xl">
              <div className="text-sm font-bold tracking-wide text-red-300 uppercase">
                WebGL / Scene Diagnostic Error
              </div>
              <p className="mt-3 break-words text-xs leading-relaxed text-red-100">
                {fatalMessage}
              </p>
              <div
                data-testid="error-asset-status"
                className="mt-3 border-t border-red-500/40 pt-3 text-xs text-red-200"
              >
                Assets: {assetStatus.loaded}/{assetStatus.total}, Errors: {assetStatus.errors}
              </div>
              {assetStatus.failedPaths.length > 0 && (
                <ul className="mt-2 max-h-36 list-disc space-y-0.5 overflow-auto pl-5 text-[11px] text-red-300">
                  {assetStatus.failedPaths.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              <div className="mt-4 flex items-center gap-3">
                <button
                  type="button"
                  data-testid="retry-webgl-btn"
                  onClick={handleRetryWebGL}
                  className="cursor-pointer border border-red-300 bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-500"
                >
                  Retry WebGL Init
                </button>
              </div>
            </div>
          </div>
        )}

        {!fatalMessage && assetStatus.errors > 0 && (
          <div
            role="alert"
            className="absolute inset-x-4 top-4 z-30 border border-red-500/70 bg-[#1a0d0d]/95 p-3 font-mono text-xs text-red-200"
          >
            <div className="font-semibold text-red-300">
              Assets: {assetStatus.loaded}/{assetStatus.total} (Errors: {assetStatus.errors})
            </div>
            {assetStatus.failedPaths.length > 0 && (
              <ul className="mt-2 max-h-36 list-disc space-y-0.5 overflow-auto pl-5 text-red-400">
                {assetStatus.failedPaths.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {hudVisible && (
          <div className="fixed right-3 bottom-3 left-3 z-20 mx-auto flex max-w-[1256px] flex-col gap-1.5 font-mono text-[12px] text-[#f5efe8]">
            {debugOpen && (
              <div
                id="gate0Debug"
                data-testid="gate0-debug-panel"
                className="flex flex-col gap-1.5 border border-white/20 bg-[#120e0c]/92 px-3.5 py-2.5 text-[11px] leading-snug text-[#e8dfd6]"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span data-testid="debug-renderer">
                    Renderer: <span className="text-white">{telemetry.rendererApi}</span>
                  </span>
                  <span className="text-white/30">|</span>
                  <span data-testid="debug-gpu" className="max-w-[420px] truncate" title={telemetry.gpuRenderer}>
                    GPU: <span className="text-white">{telemetry.gpuRenderer}</span>
                  </span>
                  <span className="text-white/30">|</span>
                  <span data-testid="debug-rt">
                    RT: <span className="text-white">{telemetry.rtType}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                  <span className={hasErrors ? 'text-red-400' : ''}>
                    Assets: {assetStatus.loaded}/{assetStatus.total} (Errors: {assetStatus.errors})
                  </span>
                  <span className="text-white/30">|</span>
                  <span>Draw Calls: {telemetry.drawCalls}</span>
                  <span className="text-white/30">|</span>
                  <span>Triangles: {telemetry.triangles.toLocaleString()}</span>
                  <span className="text-white/30">|</span>
                  <span>
                    Mem: {telemetry.geometries}/{telemetry.textures}
                  </span>
                  <span className="text-white/30">|</span>
                  <span>
                    Canvas: {RENDER_WIDTH}x{RENDER_HEIGHT}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                  <span>t={telemetry.t.toFixed(2)}s</span>
                  <span className="text-white/30">|</span>
                  <span data-testid="debug-render-ms">
                    Render: <span ref={renderMsRef} className="text-white">—</span>
                  </span>
                  <span className="text-white/30">|</span>
                  <span data-testid="debug-focus-dist">
                    Focus: <span ref={focusDistRef} className="text-white">—</span>
                  </span>
                  <span className="text-white/30">|</span>
                  <span>Cam pos {fmtVec3(telemetry.camPos)}</span>
                  <span className="text-white/30">|</span>
                  <span>target {fmtVec3(telemetry.camTarget)}</span>
                  <span className="text-white/30">|</span>
                  <span>fov {telemetry.fov.toFixed(2)}</span>
                  <span className="text-white/30">|</span>
                  <span>aspect {telemetry.aspect.toFixed(4)}</span>
                  <span className="text-white/30">|</span>
                  <span>skater {fmtVec3(telemetry.skaterPos)}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <div className="flex items-center gap-1" role="group" aria-label="Debug camera presets">
                    {(
                      [
                        { id: 'main', label: 'Main' },
                        { id: 'face2x', label: 'Face 2x' },
                        { id: 'cloth2x', label: 'Cloth 2x' },
                        { id: 'cars2x', label: 'Cars 2x' },
                        { id: 'harbor2x', label: 'Harbor 2x' },
                        { id: 'road2x', label: 'Road 2x' },
                        { id: 'facade2x', label: 'Facade 2x' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`cam-preset-${p.id}`}
                        onClick={() => applyCameraPreset(p.id)}
                        disabled={!ready || contextLost}
                        aria-pressed={camPreset === p.id}
                        className={`cursor-pointer border px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          camPreset === p.id
                            ? 'border-[#e0523d] bg-[#e0523d]/30 text-white'
                            : 'border-white/25 bg-white/10 text-[#e8dfd6] hover:bg-white/20'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />
                  <div className="flex items-center gap-1" role="group" aria-label="Post-processing mode">
                    {(
                      [
                        { id: 'full', label: 'Post: Full' },
                        { id: 'raw', label: 'Post: Raw' },
                        { id: 'diag', label: 'Post: Diag' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`post-mode-${m.id}`}
                        onClick={() => applyPostMode(m.id)}
                        disabled={!ready || contextLost}
                        aria-pressed={postMode === m.id}
                        className={`cursor-pointer border px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          postMode === m.id
                            ? 'border-[#38bdf8] bg-[#38bdf8]/25 text-white'
                            : 'border-white/25 bg-white/10 text-[#e8dfd6] hover:bg-white/20'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {postMode === 'diag' && (
                    <span
                      data-testid="post-diag-legend"
                      className="text-[11px] text-[#d8cfc6]"
                    >
                      Diag: <span className="text-red-400">R=vel</span>{' '}
                      <span className="text-emerald-400">G=hero</span>{' '}
                      <span className="text-sky-400">B=CoC</span>
                    </span>
                  )}
                  <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />
                  <button
                    type="button"
                    data-testid="verify-determinism-btn"
                    onClick={handleVerifyDeterminism}
                    disabled={!ready || contextLost}
                    className="cursor-pointer border border-white/30 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Verify Determinism (6→0→6)
                  </button>
                  <span
                    data-testid="determinism-result"
                    className={
                      determinism.status === 'pass'
                        ? 'font-semibold text-emerald-400'
                        : determinism.status === 'fail'
                          ? 'font-semibold text-red-400'
                          : 'text-[#c9beb3]'
                    }
                  >
                    {determinism.status === 'idle' && 'Determinism: not checked'}
                    {determinism.status === 'running' && 'Determinism: checking...'}
                    {determinism.status === 'pass' &&
                      `Determinism: PASS (hash ${determinism.hashA} === hash ${determinism.hashB})`}
                    {determinism.status === 'fail' &&
                      `Determinism: FAIL (${determinism.detail ?? `${determinism.hashA} !== ${determinism.hashB}`})`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="run-lock-audit-btn"
                    onClick={handleRunLockAudit}
                    disabled={!ready || contextLost || lockAudit.status === 'running'}
                    className="cursor-pointer border border-white/30 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Run Range &amp; 16s Lock Audit
                  </button>
                  <span
                    data-testid="lock-audit-result"
                    className={
                      lockAudit.status === 'pass'
                        ? 'font-semibold text-emerald-400'
                        : lockAudit.status === 'fail'
                          ? 'font-semibold text-red-400'
                          : 'text-[#c9beb3]'
                    }
                  >
                    {lockAudit.text}
                  </span>
                </div>
              </div>
            )}

            <div
              id="hud"
              data-testid="hud"
              className="flex flex-wrap items-center gap-3 border border-white/15 bg-[#120e0c]/86 px-3.5 py-2"
            >
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={!ready || contextLost}
                aria-label={playing ? 'Pause playback' : 'Play playback'}
                className="min-w-[60px] cursor-pointer border border-white/25 bg-white/10 px-2.5 py-1 text-[12px] font-medium text-[#f5efe8] transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {playing ? 'Pause' : 'Play'}
              </button>

              <input
                ref={scrubberRef}
                type="range"
                min="0"
                max={LOOP_DURATION}
                step="0.01"
                defaultValue={DEFAULT_TIME.toFixed(2)}
                disabled={!ready || contextLost}
                onInput={handleScrub}
                onChange={handleScrub}
                aria-label="Timeline scrubber"
                className="min-w-[120px] flex-1 cursor-pointer accent-[#e0523d] disabled:cursor-not-allowed disabled:opacity-45"
              />

              <div className="flex items-center gap-1" role="group" aria-label="Quick jump timestamps">
                {[0, 6, 12, 15.9].map((jt) => (
                  <button
                    key={jt}
                    type="button"
                    data-testid={`jump-${String(jt).replace('.', '_')}`}
                    onClick={() => (jt === 6 ? handleJumpToSix() : jumpToTime(jt))}
                    disabled={!ready || contextLost}
                    aria-label={`Jump to ${jt} seconds`}
                    className="cursor-pointer border border-white/25 bg-white/10 px-2 py-1 text-[11px] font-medium tabular-nums text-[#f5efe8] transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {jt}s
                  </button>
                ))}
              </div>

              <span
                id="timeLabel"
                ref={timeTextRef}
                className="min-w-[104px] text-right tabular-nums text-[#e8dfd6]"
              >
                {DEFAULT_TIME.toFixed(2)}s / {LOOP_DURATION.toFixed(2)}s
              </span>

              <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />

              <span
                data-testid="asset-counter"
                className={hasErrors ? 'text-red-400' : 'text-[#e8dfd6]'}
              >
                Assets: {assetStatus.loaded}/{assetStatus.total} (Errors: {assetStatus.errors})
              </span>

              <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />

              <span data-testid="draw-calls" className="tabular-nums text-[#e8dfd6]">
                Draw Calls: <span ref={drawCallsRef}>0</span>
              </span>

              <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />

              <span data-testid="mem-counter" className="tabular-nums text-[#e8dfd6]">
                Mem: <span ref={memTextRef}>0/0</span>
              </span>

              <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />

              <span data-testid="canvas-size" className="tabular-nums text-[#d6c9bc]">
                Canvas: {RENDER_WIDTH}x{RENDER_HEIGHT}
              </span>

              <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />

              <button
                type="button"
                data-testid="gate0-debug-toggle"
                onClick={() => setDebugOpen((prev) => !prev)}
                aria-expanded={debugOpen}
                className={`cursor-pointer border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  debugOpen
                    ? 'border-[#e0523d]/80 bg-[#e0523d]/25 text-white'
                    : 'border-white/25 bg-white/10 text-[#e8dfd6] hover:bg-white/20'
                }`}
              >
                Gate 0 Debug
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
