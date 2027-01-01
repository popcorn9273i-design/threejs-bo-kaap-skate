import * as THREE from 'three';
import {
  DEFAULT_TIME,
  LOOP_DURATION,
  SUN_DIR,
  clampTime,
  getSkaterState,
  roadY,
  smoothstep,
} from './timeline';
import {
  type AssetLoadStatus,
  type LoadedAssets,
  loadBoKaapAssets,
} from './assetLoader';
import {
  applyCoastalFogPatch,
  batchRigidChildrenInLocalSpace,
  buildEnvironment,
  capTextureAnisotropy,
} from './environment';
import { buildHeroSkater, buildPigeons } from './hero';
import { loadHeavyAssets, installHeavyVehicles, installHeavySkater } from './heavy';
import { createPostPipeline } from './post';

export const RENDER_WIDTH = 1280;
export const RENDER_HEIGHT = 720;
export const LOCKED_ASPECT = RENDER_WIDTH / RENDER_HEIGHT;

export interface FrameInfo {
  time: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  playing: boolean;
  fadeOpacity: number;
  rendererApi: 'WebGL2' | 'WebGL1';
  gpuRenderer: string;
  rtType: 'HalfFloat' | 'UnsignedByte';
  camPos: [number, number, number];
  camTarget: [number, number, number];
  fov: number;
  aspect: number;
  skaterPos: [number, number, number];
}

export interface DebugCameraInfo {
  t: number;
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  aspect: number;
  skaterPos: [number, number, number];
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  canvasW: number;
  canvasH: number;
  rendererApi: 'WebGL2' | 'WebGL1';
  gpuRenderer: string;
  rtType: 'HalfFloat' | 'UnsignedByte';
}

export interface BoKaapController {
  setTime: (t: number) => void;
  setPlaying: (playing: boolean) => void;
  jumpToSix: () => void;
  getTime: () => number;
  isPlaying: () => boolean;
  getDebugCamera: () => DebugCameraInfo;
  hashCanvasPixels: () => string;
  dispose: () => void;
}

declare global {
  interface Window {
    __camMode?: string | null;
    __ready?: boolean;
    __assetsLoaded?: boolean;
    __setTime?: (t: number) => void;
    __setHud?: (visible: boolean) => void;
    __debugCamera?: () => DebugCameraInfo;
    __dbg?: Record<string, unknown>;
  }
}

export interface CreateBoKaapSceneOptions {
  container: HTMLElement;
  preloadedAssets?: Promise<LoadedAssets> | LoadedAssets;
  isCancelled?: () => boolean;
  onAssetStatus: (status: AssetLoadStatus) => void;
  onFrameInfo: (info: FrameInfo) => void;
  onFatalError: (err: Error) => void;
  onContextLost?: () => void;
  onReady?: () => void;
}

export interface SafeRendererResult {
  renderer: THREE.WebGLRenderer;
  context: WebGLRenderingContext | WebGL2RenderingContext;
  apiLabel: 'WebGL2' | 'WebGL1';
  gpuRenderer: string;
  isSoftwareGl: boolean;
}

// Strict singleton guard so React StrictMode double-mounts never hold two live WebGL contexts
let activeDisposeFn: (() => void) | null = null;

function readGpuRendererString(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').trim();
      if (unmasked) return unmasked;
    }
    const fallback = String(gl.getParameter(gl.RENDERER) || '').trim();
    if (fallback) return fallback;
  } catch {
    // Ignore extension lookup failures in restricted sandboxes
  }
  return 'Unavailable';
}

export function createSafeRenderer(canvas: HTMLCanvasElement): {
  result: SafeRendererResult | null;
  error: string | null;
} {
  const attempts: {
    id: 'webgl2' | 'webgl' | 'experimental-webgl';
    attrs: WebGLContextAttributes;
  }[] = [
    {
      id: 'webgl2',
      attrs: {
        antialias: false,
        alpha: false,
        depth: true,
        stencil: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      },
    },
    {
      id: 'webgl',
      attrs: {
        antialias: false,
        alpha: false,
        depth: true,
        stencil: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      },
    },
    {
      id: 'experimental-webgl',
      attrs: {
        failIfMajorPerformanceCaveat: false,
      },
    },
  ];

  const failureReasons: string[] = [];
  for (const attempt of attempts) {
    let ctx: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    try {
      ctx = canvas.getContext(attempt.id, attempt.attrs) as
        | WebGLRenderingContext
        | WebGL2RenderingContext
        | null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failureReasons.push(`${attempt.id}: threw (${msg})`);
      continue;
    }
    if (!ctx) {
      failureReasons.push(`${attempt.id}: returned null`);
      continue;
    }
    try {
      const renderer = new THREE.WebGLRenderer({
        canvas,
        context: ctx,
        antialias: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      });
      renderer.setPixelRatio(1);
      renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
      const apiLabel: 'WebGL2' | 'WebGL1' = renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL1';
      const gpuRenderer = readGpuRendererString(ctx);
      const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(gpuRenderer);
      return {
        result: {
          renderer,
          context: ctx,
          apiLabel,
          gpuRenderer,
          isSoftwareGl,
        },
        error: null,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failureReasons.push(`${attempt.id} THREE.WebGLRenderer threw (${msg})`);
    }
  }

  return {
    result: null,
    error: `Host browser WebGL unavailable (${failureReasons.join('; ')})`,
  };
}

function disposeObjectResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of list) {
        if (!m) continue;
        materials.add(m);
        for (const value of Object.values(m)) {
          if (value && (value as THREE.Texture).isTexture) {
            textures.add(value as THREE.Texture);
          }
        }
        const shaderMat = m as THREE.ShaderMaterial;
        if (shaderMat.uniforms) {
          for (const u of Object.values(shaderMat.uniforms)) {
            const val = u?.value as THREE.Texture | undefined;
            if (val && val.isTexture) {
              textures.add(val);
            }
          }
        }
      }
    }
  });

  for (const t of textures) t.dispose();
  for (const m of materials) m.dispose();
  for (const g of geometries) g.dispose();
}

export async function createBoKaapScene(
  opts: CreateBoKaapSceneOptions,
): Promise<BoKaapController> {
  const {
    container,
    preloadedAssets,
    isCancelled,
    onAssetStatus,
    onFrameInfo,
    onFatalError,
    onContextLost,
    onReady,
  } = opts;

  // Enforce single live WebGL context across React StrictMode / manual retries
  if (activeDisposeFn) {
    activeDisposeFn();
    activeDisposeFn = null;
  }

  let disposed = false;
  let contextLost = false;
  let rafId = 0;
  let softTimerId: number | null = null;
  const aborted = () => disposed || contextLost || Boolean(isCancelled?.());

  const canvas = document.createElement('canvas');
  canvas.width = RENDER_WIDTH;
  canvas.height = RENDER_HEIGHT;
  canvas.className = 'block h-full w-full object-contain';
  canvas.setAttribute('data-testid', 'bokaap-canvas');

  const safeInit = createSafeRenderer(canvas);
  if (!safeInit.result) {
    canvas.remove();
    const error = new Error(safeInit.error || 'Host browser WebGL unavailable (webgl2/webgl returned null)');
    onFatalError(error);
    throw error;
  }

  const { renderer, context: glCtx, apiLabel, gpuRenderer, isSoftwareGl } = safeInit.result;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  renderer.info.autoReset = false;

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    playing = false;
    cancelLoop();
    console.error('[BoKaap WebGL] webglcontextlost', {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      memory: {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      },
    });
    onContextLost?.();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost, false);

  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
  container.appendChild(canvas);

  const cleanupEarly = () => {
    disposed = true;
    canvas.removeEventListener('webglcontextlost', handleContextLost, false);
    if (activeDisposeFn === cleanupEarly) activeDisposeFn = null;
    try {
      renderer.dispose();
    } catch {
      // Ignore disposal errors on lost context
    }
    canvas.remove();
  };
  activeDisposeFn = cleanupEarly;

  let assets: LoadedAssets;
  try {
    assets = preloadedAssets
      ? await preloadedAssets
      : await loadBoKaapAssets(renderer, (status) => {
          if (!aborted()) onAssetStatus(status);
        });
  } catch (err) {
    cleanupEarly();
    if (!isCancelled?.()) {
      const error = err instanceof Error ? err : new Error(String(err));
      onFatalError(error);
    }
    throw err;
  }

  if (aborted()) {
    cleanupEarly();
    throw new Error('Scene disposed during asset loading');
  }

  applyCoastalFogPatch();

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#e9c7a4', 0.0033);

  // Permanently lock aspect ratio to 1280/720 regardless of preview viewport size
  const camera = new THREE.PerspectiveCamera(54, LOCKED_ASPECT, 0.15, 2200);
  camera.aspect = LOCKED_ASPECT;
  camera.updateProjectionMatrix();

  const heavy = await loadHeavyAssets();
  const env = buildEnvironment(renderer, scene, assets);
  const hero = buildHeroSkater(assets, env.contactShadowTex, scene);
  installHeavyVehicles(scene, heavy);
  const heavySkater = installHeavySkater(hero.skaterRoot, heavy);
  const pigeons = buildPigeons(scene, env.addGroundContactShadow);

  // Batch pure rigid non-bone sub-groups inside hero rig (keeps SkinnedMeshes, bones, hairCards, wheels, shoeShadows & Verlet cloths 100% intact)
  const excludeForBoard = new Set<THREE.Object3D>();
  hero.skaterRoot.traverse((o) => {
    if (o.name === 'skaterRiderRig') excludeForBoard.add(o);
  });
  const boardSub = hero.skaterRoot.getObjectByName('skaterBoard');
  if (boardSub) {
    batchRigidChildrenInLocalSpace(boardSub, excludeForBoard, {
      unifyShadow: true,
      collapseUntextured: true,
    });
  }
  const rigidHeroNames = new Set([
    'skaterBackpack',
    'skaterHood',
    'skaterShoe',
    'skaterHand',
    'skaterHeadCenter',
  ]);
  const rigidSubs: THREE.Object3D[] = [];
  hero.skaterRoot.traverse((o) => {
    if (rigidHeroNames.has(o.name)) rigidSubs.push(o);
  });
  for (const sub of rigidSubs) {
    batchRigidChildrenInLocalSpace(sub, new Set(), {
      unifyShadow: true,
      collapseUntextured: true,
    });
  }
  // Tiny hair cards, drawstrings, and transparent contact shadows inside skaterRoot are invisible in the wet puddle reflection
  hero.skaterRoot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial | undefined;
    if (mat && (mat.transparent || mat.alphaTest > 0)) {
      m.userData.skipReflector = true;
    }
  });
  for (const ds of hero.drawstringCloths) {
    ds.aglet.userData.skipReflector = true;
  }
  hero.skaterRoot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (
      m.isMesh &&
      !m.castShadow &&
      m.userData?.noBatch &&
      m.geometry?.attributes?.position?.count < 120
    ) {
      m.userData.skipReflector = true;
    }
  });

  // Skip tiny transparent contact shadows/decals, laundry cloths & stoop sitters during puddle Reflector pass
  const refl = env.roadReflector;
  const origReflOnBeforeRender = refl.onBeforeRender.bind(refl);
  const reflHidden: THREE.Object3D[] = [];
  refl.onBeforeRender = (ren, sc, cam, geo, mat, grp) => {
    reflHidden.length = 0;
    sc.traverse((o) => {
      if (o.visible && o.userData?.skipReflector) {
        o.visible = false;
        reflHidden.push(o);
      }
    });
    try {
      origReflOnBeforeRender(ren, sc, cam, geo, mat, grp);
    } finally {
      for (let i = 0; i < reflHidden.length; i++) {
        reflHidden[i].visible = true;
      }
      reflHidden.length = 0;
    }
  };

  // Cap anisotropy across hero, pigeon, and environment textures to 4
  capTextureAnisotropy(scene, 4);

  const post = createPostPipeline(renderer, scene, camera, RENDER_WIDTH, RENDER_HEIGHT);

  const params = new URLSearchParams(window.location.search);
  let currentTime = params.has('t')
    ? clampTime(parseFloat(params.get('t') ?? '') || 0)
    : DEFAULT_TIME;
  let playing = false;
  let lastPerfMs = 0;

  const skaterFocusWorld = new THREE.Vector3();
  const boardFocusWorld = new THREE.Vector3();
  const skaterDeltaWorld = new THREE.Vector3();
  const focusPos = new THREE.Vector3();
  const lastTargetWorld = new THREE.Vector3();

  function applyFollowCamPose(
    camT: number,
    targetCam: THREE.PerspectiveCamera,
    withShake = true,
  ): THREE.Vector3 {
    const s = getSkaterState(camT);
    const roughShakeX = withShake
      ? Math.sin(camT * 31.0) * 0.009 + Math.sin(camT * 53.0) * 0.005
      : 0;
    const roughShakeY = withShake
      ? Math.cos(camT * 37.0) * 0.011 + Math.sin(camT * 61.0) * 0.006
      : 0;
    const camBack = 3.25;
    const camHeight = 1.48;
    const camX = s.x * 0.78 - Math.sin(s.yaw) * 0.45 + roughShakeX;
    const camZ = s.z + camBack;
    const camY = roadY(camZ) + camHeight + roughShakeY;

    targetCam.position.set(camX, camY, camZ);
    const lookZ = s.z - 8.5;
    const lookY = roadY(lookZ) + 0.75;
    const lookX = s.x * 0.55;
    targetCam.lookAt(lookX, lookY, lookZ);
    targetCam.rotation.z += s.roll * 0.42;

    const targetFov = 53 + Math.min(6.5, (s.speed - 4.2) * 0.85);
    if (
      Math.abs(targetCam.fov - targetFov) > 0.05 ||
      Math.abs(targetCam.aspect - LOCKED_ASPECT) > 1e-4
    ) {
      targetCam.aspect = LOCKED_ASPECT;
      targetCam.fov = targetFov;
      targetCam.updateProjectionMatrix();
    }
    return new THREE.Vector3(lookX, lookY, lookZ);
  }

  function updateSceneAtTime(t: number): number {
    const state = getSkaterState(t);

    hero.update(t, state);
    heavySkater.update(t, state);
    pigeons.update(t, state);
    env.update(t);

    const camMode =
      window.__camMode !== undefined
        ? window.__camMode
        : new URLSearchParams(window.location.search).get('cam');

    if (camMode === 'skater') {
      const sy = roadY(state.z);
      camera.position.set(state.x + 0.42, sy + 0.80, state.z - 1.18);
      lastTargetWorld.set(state.x, sy + 0.78, state.z - 0.04);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'skaterback') {
      const sy = roadY(state.z);
      camera.position.set(state.x + 1.15, sy + 1.18, state.z + 1.35);
      lastTargetWorld.set(state.x, sy + 0.72, state.z - 0.10);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'pigeons') {
      const pz = -50.5;
      const py = roadY(pz);
      camera.position.set(0.5, py + 1.45, pz + 4.2);
      lastTargetWorld.set(-0.1, py + 0.85, pz - 2.2);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'people') {
      const sz = -56.0;
      const sy = roadY(sz);
      camera.position.set(3.2, sy + 1.35, sz + 3.2);
      lastTargetWorld.set(7.2, sy + 0.95, sz - 0.5);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'facade') {
      const fz = -56.0;
      const fy = roadY(fz);
      camera.position.set(-1.5, fy + 2.6, fz + 6.0);
      lastTargetWorld.set(8.5, fy + 3.1, fz - 0.5);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'car' || camMode === 'cars') {
      const cz = -56.0;
      const cy = roadY(cz);
      camera.position.set(-0.75, cy + 1.25, cz + 4.1);
      lastTargetWorld.set(-3.7, cy + 0.72, cz - 0.1);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'minibus') {
      const mz = -64.0;
      const my = roadY(mz);
      camera.position.set(-0.3, my + 1.55, mz + 6.0);
      lastTargetWorld.set(3.8, my + 0.90, mz - 0.3);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'props') {
      const pz = -53.5;
      const py = roadY(pz);
      camera.position.set(-1.0, py + 1.85, pz + 6.4);
      lastTargetWorld.set(5.6, py + 1.45, pz - 1.2);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'propsleft') {
      const pz = -56.0;
      const py = roadY(pz);
      camera.position.set(0.6, py + 1.65, pz + 3.2);
      lastTargetWorld.set(-6.2, py + 0.70, pz - 4.8);
      camera.lookAt(lastTargetWorld);
    } else if (camMode === 'bg') {
      camera.position.set(0, -100 * 0.165 + 4.5, -100);
      lastTargetWorld.set(8, -185 * 0.165 + 8, -260);
      camera.lookAt(lastTargetWorld);
    } else {
      lastTargetWorld.copy(applyFollowCamPose(t, camera, true));
    }

    // Ensure aspect stays permanently locked to 1280/720
    if (Math.abs(camera.aspect - LOCKED_ASPECT) > 1e-4) {
      camera.aspect = LOCKED_ASPECT;
      camera.updateProjectionMatrix();
    }

    hero.skaterRoot.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    post.cameraViewProjMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    post.cameraInvViewProjMat.copy(post.cameraViewProjMat).invert();

    skaterFocusWorld.set(state.x, state.y + 0.80, state.z);
    boardFocusWorld.set(state.x, state.y + 0.12, state.z);
    const focusDist = camera.position.distanceTo(skaterFocusWorld);

    const isDetailCam =
      camMode === 'skater' ||
      camMode === 'skaterback' ||
      camMode === 'pigeons' ||
      camMode === 'people' ||
      camMode === 'facade' ||
      camMode === 'car' ||
      camMode === 'cars' ||
      camMode === 'minibus' ||
      camMode === 'props' ||
      camMode === 'propsleft' ||
      camMode === 'bg';

    const shutterDt = 0.018;
    const prevState = getSkaterState(t - shutterDt);
    skaterDeltaWorld.set(
      state.x - prevState.x,
      state.y - prevState.y,
      state.z - prevState.z,
    );

    if (!isDetailCam) {
      post.motionCamCurr.aspect = LOCKED_ASPECT;
      post.motionCamPrev.aspect = LOCKED_ASPECT;
      applyFollowCamPose(t, post.motionCamCurr, false);
      applyFollowCamPose(t - shutterDt, post.motionCamPrev, false);
      post.motionCamCurr.updateMatrixWorld(true);
      post.motionCamPrev.updateMatrixWorld(true);
      post.currViewProjMat.multiplyMatrices(
        post.motionCamCurr.projectionMatrix,
        post.motionCamCurr.matrixWorldInverse,
      );
      post.currInvViewProjMat.copy(post.currViewProjMat).invert();
      post.prevViewProjMat.multiplyMatrices(
        post.motionCamPrev.projectionMatrix,
        post.motionCamPrev.matrixWorldInverse,
      );
    }

    const mbUniforms = post.motionBlurPass.material.uniforms;
    const speedMotion = 0.22 + 0.78 * smoothstep(4.2, 9.8, state.speed);
    const carveBoost = 1.0 + Math.min(0.24, Math.abs(state.roll) * 1.25);
    mbUniforms.uMotionScale.value = isDetailCam ? 0.0 : speedMotion * carveBoost;
    mbUniforms.uCurrInvViewProj.value.copy(post.currInvViewProjMat);
    mbUniforms.uPrevViewProj.value.copy(post.prevViewProjMat);
    mbUniforms.uSkaterCenter.value.copy(skaterFocusWorld);
    mbUniforms.uBoardCenter.value.copy(boardFocusWorld);
    mbUniforms.uSkaterDelta.value.copy(skaterDeltaWorld);
    mbUniforms.uSkaterFocusDist.value = focusDist;
    mbUniforms.uTime.value = t;

    const dofDisabled = camMode === 'bg';
    const dofStrength = dofDisabled ? 0.0 : isDetailCam ? 0.45 : 1.0;
    post.halfResDofPass.setFocus(focusDist, dofStrength);
    post.filmOutputPass.setParams(
      focusDist,
      dofStrength,
      t,
      skaterFocusWorld,
      boardFocusWorld,
      isDetailCam ? 0.0 : 1.0,
    );

    focusPos.set(state.x, state.y, state.z - 8.5);
    env.sunLight.target.position.copy(focusPos);
    env.sunLight.position.copy(focusPos).addScaledVector(SUN_DIR, 65);
    env.sunLight.target.updateMatrixWorld();

    let fadeOpacity = 0;
    if (playing) {
      if (t < 0.45) fadeOpacity = 1.0 - smoothstep(0.0, 0.45, t);
      else if (t > 15.45) fadeOpacity = smoothstep(15.45, 16.0, t);
    }
    return fadeOpacity;
  }

  function renderFrame(t: number): void {
    if (disposed || contextLost) return;
    currentTime = clampTime(t);
    const fadeOpacity = updateSceneAtTime(currentTime);
    renderer.info.reset();
    // Update shadow map exactly once per frame so Reflector does not duplicate the shadow pass
    renderer.shadowMap.needsUpdate = true;
    post.composer.render();
    const r3 = (v: number) => Number(v.toFixed(3));
    onFrameInfo({
      time: currentTime,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      playing,
      fadeOpacity,
      rendererApi: apiLabel,
      gpuRenderer,
      rtType: post.rtTypeLabel,
      camPos: [r3(camera.position.x), r3(camera.position.y), r3(camera.position.z)],
      camTarget: [r3(lastTargetWorld.x), r3(lastTargetWorld.y), r3(lastTargetWorld.z)],
      fov: Number(camera.fov.toFixed(2)),
      aspect: Number(camera.aspect.toFixed(4)),
      skaterPos: [
        r3(hero.skaterRoot.position.x),
        r3(hero.skaterRoot.position.y),
        r3(hero.skaterRoot.position.z),
      ],
    });
  }

  function cancelLoop(): void {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (softTimerId !== null) {
      window.clearTimeout(softTimerId);
      softTimerId = null;
    }
  }

  function scheduleNextTick(): void {
    if (disposed || contextLost || !playing) return;
    if (isSoftwareGl) {
      softTimerId = window.setTimeout(() => {
        softTimerId = null;
        tick();
      }, 0);
    } else {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        tick();
      });
    }
  }

  function tick(): void {
    if (disposed || contextLost || !playing) return;
    const now = performance.now();
    const dt = lastPerfMs > 0 ? Math.min(0.1, (now - lastPerfMs) / 1000) : 0;
    lastPerfMs = now;
    const nextT = (currentTime + dt) % LOOP_DURATION;
    renderFrame(nextT);
    scheduleNextTick();
  }

  function setPlaying(nextPlaying: boolean): void {
    if (disposed || contextLost) return;
    if (nextPlaying === playing) return;
    playing = nextPlaying;
    cancelLoop();
    if (playing) {
      lastPerfMs = performance.now();
      scheduleNextTick();
    } else {
      renderFrame(currentTime);
    }
  }

  function setTime(t: number): void {
    if (disposed || contextLost) return;
    playing = false;
    cancelLoop();
    const clamped = clampTime(Number.isFinite(Number(t)) ? Number(t) : 0);
    renderFrame(clamped);
  }

  function jumpToSix(): void {
    setTime(DEFAULT_TIME);
  }

  const pixelBuf = new Uint8Array(RENDER_WIDTH * RENDER_HEIGHT * 4);
  function hashCanvasPixels(): string {
    if (disposed || contextLost) return 'context-lost';
    try {
      glCtx.readPixels(0, 0, RENDER_WIDTH, RENDER_HEIGHT, glCtx.RGBA, glCtx.UNSIGNED_BYTE, pixelBuf);
    } catch {
      return 'read-error';
    }
    // FNV-1a 32-bit hash over full 1280x720 RGBA buffer
    let h = 0x811c9dc5;
    for (let i = 0; i < pixelBuf.length; i += 4) {
      h ^= pixelBuf[i];
      h = Math.imul(h, 0x01000193);
      h ^= pixelBuf[i + 1];
      h = Math.imul(h, 0x01000193);
      h ^= pixelBuf[i + 2];
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function getDebugCamera(): DebugCameraInfo {
    const r3 = (v: number) => Number(v.toFixed(3));
    return {
      t: r3(currentTime),
      pos: [r3(camera.position.x), r3(camera.position.y), r3(camera.position.z)],
      target: [r3(lastTargetWorld.x), r3(lastTargetWorld.y), r3(lastTargetWorld.z)],
      fov: Number(camera.fov.toFixed(2)),
      aspect: Number(camera.aspect.toFixed(4)),
      skaterPos: [
        r3(hero.skaterRoot.position.x),
        r3(hero.skaterRoot.position.y),
        r3(hero.skaterRoot.position.z),
      ],
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      canvasW: canvas.width,
      canvasH: canvas.height,
      rendererApi: apiLabel,
      gpuRenderer,
      rtType: post.rtTypeLabel,
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    playing = false;
    cancelLoop();
    if (activeDisposeFn === dispose) activeDisposeFn = null;

    canvas.removeEventListener('webglcontextlost', handleContextLost, false);

    delete window.__setTime;
    delete window.__debugCamera;
    delete window.__dbg;
    window.__ready = false;
    window.__assetsLoaded = false;

    try {
      post.dispose();
      env.envRT.dispose();
      disposeObjectResources(scene);
      renderer.dispose();
    } catch {
      // Ignore cleanup errors if WebGL context is already lost
    }
    canvas.remove();
  }
  activeDisposeFn = dispose;

  window.__assetsLoaded = true;
  window.__debugCamera = getDebugCamera;
  window.__dbg = {
    scene,
    camera,
    renderer,
    composer: post.composer,
    roadReflector: env.roadReflector,
    bloomPass: post.bloomPass,
    sceneRT: post.sceneRT,
    dofRT_A: post.dofRT_A,
    dofRT_B: post.dofRT_B,
    motionBlurPass: post.motionBlurPass,
    halfResDofPass: post.halfResDofPass,
    filmOutputPass: post.filmOutputPass,
    skyDome: env.skyDome,
    skaterRoot: hero.skaterRoot,
    hemCloth: hero.hemCloth,
    drawstringCloths: hero.drawstringCloths,
    laundryLines: env.laundryLines,
    renderFrame,
    THREE,
  };

  // Render exactly 1 initial frame paused at t=6.0 (or ?t=) — NO rAF loop while paused!
  renderFrame(currentTime);
  console.info('[BoKaap Init]', getDebugCamera());
  window.__ready = true;
  onReady?.();

  return {
    setTime,
    setPlaying,
    jumpToSix,
    getTime: () => currentTime,
    isPlaying: () => playing,
    getDebugCamera,
    hashCanvasPixels,
    dispose,
  };
}
