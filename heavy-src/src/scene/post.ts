import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SUN_DIR } from './timeline';

export type PostMode = 'full' | 'raw' | 'diag';

const POST_MODE_INT: Record<PostMode, number> = {
  full: 0,
  raw: 1,
  diag: 2,
};

// Shared optical math so Full, HalfRes DOF, and Diag stay 100% consistent
const OPTICAL_COMMON_GLSL = `
  float linearizeOpticalZ(float d, float nearP, float farP) {
    float z = d * 2.0 - 1.0;
    return (2.0 * nearP * farP) / max(0.0001, farP + nearP - z * (farP - nearP));
  }

  float computeDofCoc(float z, float focusDist, float strength) {
    // Ease near-field ramp so extreme foreground cobblestones stay crisp directional speed streaks
    float nearCoc = (1.0 - smoothstep(0.65, max(1.05, focusDist - 1.25), z)) * 0.16;
    float farCoc = clamp((z - (focusDist + 5.80)) / (z + 36.0), 0.0, 1.0) * 0.54;
    return clamp(max(nearCoc, farCoc) * strength, 0.0, 0.62);
  }

  float computeHeroProtect(vec3 wp, vec3 skaterCenter, vec3 boardCenter) {
    vec3 ds = wp - skaterCenter;
    // Slightly generous vertically & along board axes so helmet, backpack, arms & deck are 100% crisp
    float sd = length(vec3(ds.x / 0.64, (ds.y - 0.06) / 0.98, ds.z / 0.72));
    vec3 db = wp - boardCenter;
    float bd = length(vec3(db.x / 0.38, db.y / 0.25, db.z / 0.68));
    return max(1.0 - smoothstep(0.76, 1.18, sd), 1.0 - smoothstep(0.78, 1.16, bd));
  }

  // Deterministic interleaved gradient noise seeded by discrete 30fps frame index
  float opticalIGN(vec2 px, float frameSeed) {
    vec2 p = px + vec2(frameSeed * 5.588238, frameSeed * 7.131917);
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  // Computes clamped, hero-protected screen-space velocity (UV units) from analytic reprojection
  vec2 computeScreenVelocity(
    vec2 uv,
    float depth,
    float centerZ,
    float protect,
    mat4 currInvVP,
    mat4 prevVP,
    vec3 skaterDelta,
    float motionScale,
    vec2 invResolution
  ) {
    if (motionScale <= 0.001 || depth >= 0.9999 || protect >= 0.995) {
      return vec2(0.0);
    }
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 wpH = currInvVP * ndc;
    vec3 wp = wpH.xyz / max(wpH.w, 0.0001);

    // Tracked-subject compensation: skater stays locked across shutter interval
    vec3 prevWp = wp - skaterDelta * protect;
    vec4 prevClip = prevVP * vec4(prevWp, 1.0);
    if (prevClip.w <= 0.01) {
      return vec2(0.0);
    }
    vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;
    // ~180-degree shutter (~1.85x downhill velocity stretch); force exact zero velocity across hero mask
    vec2 vel = (uv - prevUv) * motionScale * 1.15 * (1.0 - protect);

    float vLen = length(vel);
    if (vLen < 0.00022) {
      return vec2(0.0);
    }

    // Distance-aware soft clamp (<= 27px near foreground cobblestones/curbs, <= 7.5px mid-street facades)
    float maxPx = mix(27.0, 7.5, smoothstep(3.5, 19.0, centerZ));
    float maxUv = maxPx * max(invResolution.x, invResolution.y);
    float softLen = maxUv * vLen / (vLen + maxUv * 0.68);
    return vel * (softLen / vLen);
  }
`;

export interface RenderTargetSupport {
  rtType: THREE.TextureDataType;
  label: 'HalfFloat' | 'UnsignedByte';
  hasDepthTexture: boolean;
}

export function detectRenderTargetSupport(renderer: THREE.WebGLRenderer): RenderTargetSupport {
  const isWebGL2 = Boolean(renderer.capabilities.isWebGL2);
  let canHalfFloat = false;
  let hasDepthTexture = isWebGL2;

  try {
    if (isWebGL2) {
      const hasColorBufFloat = Boolean(
        renderer.extensions.has('EXT_color_buffer_float') ||
          renderer.extensions.has('EXT_color_buffer_half_float'),
      );
      canHalfFloat = hasColorBufFloat;
      hasDepthTexture = true;
    } else {
      const gl = renderer.getContext();
      const hasOesHalf = Boolean(
        gl.getExtension('OES_texture_half_float') &&
          gl.getExtension('OES_texture_half_float_linear'),
      );
      const hasExtColorHalf = Boolean(gl.getExtension('EXT_color_buffer_half_float'));
      canHalfFloat = hasOesHalf && hasExtColorHalf;
      hasDepthTexture = Boolean(gl.getExtension('WEBGL_depth_texture'));
    }
  } catch {
    canHalfFloat = false;
    hasDepthTexture = isWebGL2;
  }

  return {
    rtType: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    label: canHalfFloat ? 'HalfFloat' : 'UnsignedByte',
    hasDepthTexture,
  };
}

function makeFallbackDepthTexture(): THREE.DataTexture {
  const data = new Uint8Array([255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeSceneRT(
  w: number,
  h: number,
  rtType: THREE.TextureDataType,
  hasDepthTexture: boolean,
): THREE.WebGLRenderTarget {
  const opts: THREE.RenderTargetOptions = {
    type: rtType,
    depthBuffer: true,
  };
  if (hasDepthTexture) {
    const depthTex = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;
    opts.depthTexture = depthTex;
  }
  return new THREE.WebGLRenderTarget(w, h, opts);
}

class SceneToTargetPass extends Pass {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  target: THREE.WebGLRenderTarget;

  constructor(sc: THREE.Scene, cam: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget) {
    super();
    this.scene = sc;
    this.camera = cam;
    this.target = rt;
    this.needsSwap = false;
  }

  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
  }

  render(ren: THREE.WebGLRenderer): void {
    const oldTarget = ren.getRenderTarget();
    ren.setRenderTarget(this.target);
    ren.clear();
    ren.render(this.scene, this.camera);
    ren.setRenderTarget(oldTarget);
  }
}

export class VelocityMotionBlurPass extends Pass {
  srcRT: THREE.WebGLRenderTarget;
  fallbackDepthTex: THREE.Texture | null;
  material: THREE.ShaderMaterial;
  fsQuad: FullScreenQuad;
  postMode: PostMode = 'full';
  hasDepthTexture: boolean;

  constructor(
    srcRT: THREE.WebGLRenderTarget,
    camera: THREE.PerspectiveCamera,
    fallbackDepthTex: THREE.Texture | null = null,
    hasDepthTexture = true,
  ) {
    super();
    this.srcRT = srcRT;
    this.fallbackDepthTex = fallbackDepthTex;
    this.hasDepthTexture = hasDepthTexture;
    this.needsSwap = true;
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: srcRT.texture },
        tDepth: { value: srcRT.depthTexture ?? fallbackDepthTex },
        uCurrInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uSkaterCenter: { value: new THREE.Vector3() },
        uBoardCenter: { value: new THREE.Vector3() },
        uSkaterDelta: { value: new THREE.Vector3() },
        uSkaterFocusDist: { value: 3.6 },
        uMotionScale: { value: 0.0 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uTime: { value: 0.0 },
        uInvResolution: { value: new THREE.Vector2(1 / Math.max(1, srcRT.width), 1 / Math.max(1, srcRT.height)) },
        uPostMode: { value: 0 },
        uHasDepth: { value: hasDepthTexture ? 1.0 : 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform mat4 uCurrInvViewProj;
        uniform mat4 uPrevViewProj;
        uniform vec3 uSkaterCenter;
        uniform vec3 uBoardCenter;
        uniform vec3 uSkaterDelta;
        uniform float uSkaterFocusDist;
        uniform float uMotionScale;
        uniform float uNear;
        uniform float uFar;
        uniform float uTime;
        uniform vec2 uInvResolution;
        uniform int uPostMode;
        uniform float uHasDepth;
        varying vec2 vUv;
        ${OPTICAL_COMMON_GLSL}

        void main() {
          vec4 base = texture2D(tDiffuse, vUv);
          // Bypass velocity blur in Raw / Diag or when depth texture unavailable
          if (uPostMode != 0 || uHasDepth < 0.5 || uMotionScale <= 0.001) {
            gl_FragColor = base;
            return;
          }

          float depth = texture2D(tDepth, vUv).r;
          if (depth >= 0.9999) {
            gl_FragColor = base;
            return;
          }

          vec4 ndc = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 wpH = uCurrInvViewProj * ndc;
          vec3 wp = wpH.xyz / max(wpH.w, 0.0001);

          float protect = computeHeroProtect(wp, uSkaterCenter, uBoardCenter);
          if (protect >= 0.995) {
            gl_FragColor = base;
            return;
          }

          float centerZ = linearizeOpticalZ(depth, uNear, uFar);
          vec2 vel = computeScreenVelocity(
            vUv,
            depth,
            centerZ,
            protect,
            uCurrInvViewProj,
            uPrevViewProj,
            uSkaterDelta,
            uMotionScale,
            uInvResolution
          );

          float vLen = length(vel);
          if (vLen < 0.0003) {
            gl_FragColor = base;
            return;
          }

          // Deterministic frame-seeded Interleaved Gradient Noise jitter eliminates 16-tap banding
          float frameSeed = floor(uTime * 30.0 + 0.5);
          float jitter = (opticalIGN(gl_FragCoord.xy, frameSeed) - 0.5) * 0.92;

          bool centerIsBg = (protect < 0.12) && (centerZ > uSkaterFocusDist + 0.38);
          bool centerIsFg = (protect < 0.12) && (centerZ < uSkaterFocusDist - 0.35);

          vec3 acc = base.rgb * 0.95;
          float wSum = 0.95;
          const int TAPS = 16;
          for (int i = 0; i < TAPS; i++) {
            float tNorm = (float(i) + 0.5 + jitter) / float(TAPS) - 0.5;
            vec2 suv = clamp(vUv + vel * tNorm, 0.001, 0.999);
            float td = texture2D(tDepth, suv).r;
            if (td >= 0.9999 && !centerIsBg) {
              continue;
            }
            float tz = linearizeOpticalZ(td, uNear, uFar);
            float w = 1.0 - 0.36 * abs(tNorm) * 2.0;

            // Depth-aware occlusion prevents hero/foreground smears & halo fringes
            if (centerIsBg && tz < uSkaterFocusDist + 0.30) {
              w = 0.0;
            } else if (protect > 0.05 && tz > uSkaterFocusDist + 0.35) {
              w = 0.0;
            } else if (centerIsFg && tz > centerZ + 3.0) {
              w *= 0.14;
            } else if (!centerIsBg && !centerIsFg && tz > centerZ + 3.5) {
              w *= 0.20;
            }

            if (w > 0.001) {
              acc += texture2D(tDiffuse, suv).rgb * w;
              wSum += w;
            }
          }
          gl_FragColor = vec4(acc / wSum, base.a);
        }
      `,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  setSize(w: number, h: number): void {
    this.material.uniforms.uInvResolution.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
  }

  render(ren: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms.tDiffuse.value = this.srcRT.texture;
    this.material.uniforms.tDepth.value = this.srcRT.depthTexture ?? this.fallbackDepthTex;
    this.material.uniforms.uPostMode.value = POST_MODE_INT[this.postMode];
    ren.setRenderTarget(writeBuffer);
    this.fsQuad.render(ren);
  }

  dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

export class HalfResDofPass extends Pass {
  depthTex: THREE.Texture;
  rtA: THREE.WebGLRenderTarget;
  rtB: THREE.WebGLRenderTarget;
  focusDist = 3.6;
  dofStrength = 1.0;
  time = 0.0;
  postMode: PostMode = 'full';
  hasDepthTexture: boolean;
  matBokeh: THREE.ShaderMaterial;
  fsQuad: FullScreenQuad;

  constructor(
    depthTex: THREE.Texture,
    rtA: THREE.WebGLRenderTarget,
    rtB: THREE.WebGLRenderTarget,
    camera: THREE.PerspectiveCamera,
    hasDepthTexture = true,
  ) {
    super();
    this.depthTex = depthTex;
    this.rtA = rtA;
    this.rtB = rtB;
    this.hasDepthTexture = hasDepthTexture;
    this.needsSwap = false;

    // Single-pass half-res 20-tap golden-angle Vogel disc bokeh gather (circular glints, zero boxy cross!)
    this.matBokeh = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depthTex },
        uInvSize: { value: new THREE.Vector2(1 / rtA.width, 1 / rtA.height) },
        uFocusDist: { value: 3.6 },
        uDofStrength: { value: 1.0 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uTime: { value: 0.0 },
        uHasDepth: { value: hasDepthTexture ? 1.0 : 0.0 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uInvSize;
        uniform float uFocusDist;
        uniform float uDofStrength;
        uniform float uNear;
        uniform float uFar;
        uniform float uTime;
        uniform float uHasDepth;
        varying vec2 vUv;
        ${OPTICAL_COMMON_GLSL}

        void main() {
          vec3 cCol = texture2D(tDiffuse, vUv).rgb;
          if (uHasDepth < 0.5 || uDofStrength <= 0.001) {
            gl_FragColor = vec4(cCol, 0.0);
            return;
          }
          float cd = texture2D(tDepth, vUv).r;
          float cz = linearizeOpticalZ(cd, uNear, uFar);
          float cc = computeDofCoc(cz, uFocusDist, uDofStrength);

          // Early-out on tack-sharp mid-street region (huge SwiftShader win)
          if (cc < 0.015) {
            gl_FragColor = vec4(cCol, cc);
            return;
          }

          bool isSky = cd >= 0.9999;
          bool isFar = cz > uFocusDist + 1.80;
          bool isNear = cz < uFocusDist - 0.65;

          // Max half-res disc radius = ~3.8 px (~7.6 px subtle circular bokeh diameter at 720p)
          float maxRadius = mix(0.60, 3.8, cc);
          float frameSeed = floor(uTime * 30.0 + 0.5);
          float rotAngle = opticalIGN(gl_FragCoord.xy, frameSeed) * 6.2831853;
          float cR = cos(rotAngle);
          float sR = sin(rotAngle);

          // Subtle specular highlight energy boost so car chrome/windows/water glints read as crisp circular bokeh discs
          float cLuma = dot(cCol, vec3(0.2126, 0.7152, 0.0722));
          float cW = 1.0 + smoothstep(0.68, 2.2, cLuma) * 0.65;
          vec3 sum = cCol * cW;
          float wSum = cW;

          const int BOKEH_TAPS = 20;
          const float GOLDEN_ANGLE = 2.39996323;
          for (int i = 1; i <= BOKEH_TAPS; i++) {
            float fi = float(i);
            float rNorm = sqrt(fi / float(BOKEH_TAPS));
            float theta = fi * GOLDEN_ANGLE;
            vec2 dir = vec2(cos(theta), sin(theta));
            vec2 rotDir = vec2(dir.x * cR - dir.y * sR, dir.x * sR + dir.y * cR);
            vec2 suv = clamp(vUv + rotDir * (rNorm * maxRadius) * uInvSize, 0.001, 0.999);

            float td = texture2D(tDepth, suv).r;
            float tz = linearizeOpticalZ(td, uNear, uFar);
            float tc = computeDofCoc(tz, uFocusDist, uDofStrength);

            float w = 1.0;
            // Sky gathers only sky/far haze so rooftops never bleed dark rims into sky
            if (isSky) {
              w = (td >= 0.9999 || tz > uFocusDist + 16.0) ? 1.0 : 0.0;
            } else if (isFar) {
              // Background rejects sharp foreground/hero taps (prevents silhouette halo bleed)
              if (tz < uFocusDist + 1.50) {
                w = 0.0;
              } else {
                w = smoothstep(0.02, 0.16, tc + 0.05);
              }
            } else if (isNear) {
              // Near foreground rejects tack-sharp mid-ground hero
              if (tz >= uFocusDist - 0.55 && tz <= uFocusDist + 1.85) {
                w = 0.08;
              }
            } else {
              // Soft transition zone blends smoothly only with similar CoC
              w = smoothstep(0.0, 0.25, tc) * (1.0 - smoothstep(0.0, 6.0, abs(tz - cz) - 2.0));
            }

            if (w > 0.001) {
              vec3 tapCol = texture2D(tDiffuse, suv).rgb;
              float tLuma = dot(tapCol, vec3(0.2126, 0.7152, 0.0722));
              float specW = 1.0 + smoothstep(0.68, 2.2, tLuma) * 0.85;
              // Energy-balanced disc rim weight (clean soft circular bokeh edge)
              float discEdge = 1.0 - smoothstep(0.84, 1.02, rNorm) * 0.28;
              float tw = w * specW * discEdge;
              sum += tapCol * tw;
              wSum += tw;
            }
          }

          vec3 outCol = sum / max(wSum, 0.0001);
          gl_FragColor = vec4(outCol, cc);
        }
      `,
    });
    this.fsQuad = new FullScreenQuad(this.matBokeh);
  }

  setFocus(dist: number, strength: number): void {
    this.focusDist = dist;
    this.dofStrength = strength;
  }

  setTime(t: number): void {
    this.time = t;
  }

  setSize(w: number, h: number): void {
    const hw = Math.max(2, w >> 1);
    const hh = Math.max(2, h >> 1);
    this.rtA.setSize(hw, hh);
    this.rtB.setSize(hw, hh);
    this.matBokeh.uniforms.uInvSize.value.set(1 / hw, 1 / hh);
  }

  render(
    ren: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    // Skip expensive gather completely in Raw / Diag modes or when DOF disabled
    if (this.postMode !== 'full' || !this.hasDepthTexture || this.dofStrength <= 0.001) {
      return;
    }
    const u = this.matBokeh.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depthTex;
    u.uFocusDist.value = this.focusDist;
    u.uDofStrength.value = this.dofStrength;
    u.uTime.value = this.time;
    this.fsQuad.material = this.matBokeh;
    ren.setRenderTarget(this.rtB);
    this.fsQuad.render(ren);
  }

  dispose(): void {
    this.matBokeh.dispose();
    this.fsQuad.dispose();
  }
}

export class FilmOutputPass extends Pass {
  material: THREE.RawShaderMaterial;
  fsQuad: FullScreenQuad;
  camera: THREE.PerspectiveCamera;
  getInvViewProj: () => THREE.Matrix4;
  motionBlurPass: VelocityMotionBlurPass;
  postMode: PostMode = 'full';
  hasDepthTexture: boolean;

  constructor(
    depthTex: THREE.Texture,
    dofTex: THREE.Texture,
    halTex1: THREE.Texture,
    halTex2: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    getInvViewProj: () => THREE.Matrix4,
    motionBlurPass: VelocityMotionBlurPass,
    hasDepthTexture = true,
  ) {
    super();
    this.needsSwap = true;
    this.camera = camera;
    this.getInvViewProj = getInvViewProj;
    this.motionBlurPass = motionBlurPass;
    this.hasDepthTexture = hasDepthTexture;
    this.material = new THREE.RawShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depthTex },
        tDof: { value: dofTex },
        tHalation1: { value: halTex1 },
        tHalation2: { value: halTex2 },
        toneMappingExposure: { value: 1.0 },
        uFocusDist: { value: 3.6 },
        uDofStrength: { value: 1.0 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uTime: { value: 0.0 },
        uCaStrength: { value: 0.0024 },
        uHalationStrength: { value: 0.11 },
        uGrainStrength: { value: 0.016 },
        uVignetteStrength: { value: 0.115 },
        uSkaterCenter: { value: new THREE.Vector3() },
        uBoardCenter: { value: new THREE.Vector3() },
        uCurrInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uSkaterDelta: { value: new THREE.Vector3() },
        uCameraPos: { value: camera.position.clone() },
        uSunDir: { value: SUN_DIR.clone().normalize() },
        uMotionScale: { value: 0.0 },
        uInvResolution: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uCaMask: { value: 1.0 },
        uPostMode: { value: 0 },
        uHasDepth: { value: hasDepthTexture ? 1.0 : 0.0 },
      },
      vertexShader: `
        precision highp float;
        uniform mat4 modelViewMatrix;
        uniform mat4 projectionMatrix;
        attribute vec3 position;
        attribute vec2 uv;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        #include <tonemapping_pars_fragment>
        #include <colorspace_pars_fragment>
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform sampler2D tDof;
        uniform sampler2D tHalation1;
        uniform sampler2D tHalation2;
        uniform float uFocusDist;
        uniform float uDofStrength;
        uniform float uNear;
        uniform float uFar;
        uniform float uTime;
        uniform float uCaStrength;
        uniform float uHalationStrength;
        uniform float uGrainStrength;
        uniform float uVignetteStrength;
        uniform vec3 uSkaterCenter;
        uniform vec3 uBoardCenter;
        uniform mat4 uCurrInvViewProj;
        uniform mat4 uPrevViewProj;
        uniform vec3 uSkaterDelta;
        uniform vec3 uCameraPos;
        uniform vec3 uSunDir;
        uniform float uMotionScale;
        uniform vec2 uInvResolution;
        uniform float uCaMask;
        uniform int uPostMode;
        uniform float uHasDepth;
        varying vec2 vUv;
        ${OPTICAL_COMMON_GLSL}

        float filmHash(vec2 p, float frameSeed) {
          vec3 p3 = fract(vec3(p.xyx + frameSeed * vec3(19.19, 47.73, 31.41)) * vec3(0.1031, 0.1030, 0.0973));
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          float d = uHasDepth > 0.5 ? texture2D(tDepth, vUv).r : 1.0;
          float z = linearizeOpticalZ(d, uNear, uFar);
          float coc = (uHasDepth > 0.5 && uPostMode != 1) ? computeDofCoc(z, uFocusDist, uDofStrength) : 0.0;

          vec2 uvOff = vUv - 0.5;
          float r2 = dot(uvOff, uvOff);
          float subjProtect = 0.0;
          vec3 worldPos = uCameraPos;
          if (uHasDepth > 0.5 && d < 0.9999) {
            vec4 wpH = uCurrInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
            worldPos = wpH.xyz / max(wpH.w, 0.0001);
            subjProtect = computeHeroProtect(worldPos, uSkaterCenter, uBoardCenter);
          }
          coc *= (1.0 - subjProtect);

          // Diagnostic false-color view: R = velocity magnitude/direction, G = hero mask, B = CoC
          if (uPostMode == 2) {
            vec3 sceneRgb = texture2D(tDiffuse, vUv).rgb;
            vec3 baseTm = sRGBTransferOETF(vec4(ACESFilmicToneMapping(sceneRgb), 1.0)).rgb;
            float baseLum = dot(baseTm, vec3(0.299, 0.587, 0.114));

            vec2 vel = vec2(0.0);
            if (uHasDepth > 0.5) {
              vel = computeScreenVelocity(
                vUv,
                d,
                z,
                subjProtect,
                uCurrInvViewProj,
                uPrevViewProj,
                uSkaterDelta,
                uMotionScale,
                uInvResolution
              );
            }
            float velPx = length(vel / max(uInvResolution, vec2(1e-6)));
            // Clean smooth velocity magnitude heatmap scaled to 26px peak streak
            float velNorm = clamp(velPx / 26.0, 0.0, 1.0);
            float cocNorm = clamp(coc / 0.54, 0.0, 1.0);

            vec3 diagCol = vec3(baseLum * 0.20);
            diagCol.r = clamp(diagCol.r + velNorm * 0.94, 0.0, 1.0);
            diagCol.g = clamp(diagCol.g + subjProtect * 0.96, 0.0, 1.0);
            diagCol.b = clamp(diagCol.b + cocNorm * 0.94, 0.0, 1.0);
            gl_FragColor = vec4(diagCol, 1.0);
            return;
          }

          // Radial edge-weighted CA (0 on center/hero/STOP sign, ~1.0px max at extreme corners in Full)
          float caEdgeMask = smoothstep(0.08, 0.50, r2);
          float activeCa = (uPostMode == 0) ? uCaStrength * caEdgeMask : 0.0;
          vec2 caShift = uvOff * activeCa * uCaMask * (1.0 - subjProtect);
          vec3 sharpCol;
          sharpCol.r = texture2D(tDiffuse, clamp(vUv + caShift, 0.001, 0.999)).r;
          sharpCol.g = texture2D(tDiffuse, vUv).g;
          sharpCol.b = texture2D(tDiffuse, clamp(vUv - caShift, 0.001, 0.999)).b;

          vec3 linCol = sharpCol;
          if (uPostMode == 0 && uHasDepth > 0.5 && uDofStrength > 0.001 && coc > 0.004) {
            vec3 dofCol = texture2D(tDof, vUv).rgb;
            linCol = mix(sharpCol, dofCol, coc);
          }

          // Height-based Rayleigh/Mie aerial perspective (Full only; zero haze on sky or near facades/hero)
          if (uPostMode == 0 && uHasDepth > 0.5 && d < 0.9999) {
            vec3 rayVec = worldPos - uCameraPos;
            float rayDist = length(rayVec);
            vec3 rayDir = rayVec / max(rayDist, 0.0001);
            // Foreground (<20m) stays 100% crisp & saturated; mid-street gently veiled; harbor/CBD/mountain most veiled
            float startFade = smoothstep(22.0, 56.0, rayDist);
            float avgH = max(0.0, 0.5 * (worldPos.y + uCameraPos.y) + 31.0);
            float heightPool = exp(-avgH * 0.024);
            float opticalDepth = max(0.0, rayDist - 22.0) * 0.0020 * (0.40 + 0.60 * heightPool);
            float aerialAmt = clamp((1.0 - exp(-opticalDepth)) * startFade, 0.0, 0.30) * (1.0 - subjProtect);

            float sunAlign = max(dot(rayDir, normalize(uSunDir)), 0.0);
            vec3 coolHaze = vec3(0.46, 0.54, 0.68);
            vec3 warmMie = vec3(0.96, 0.72, 0.46);
            vec3 hazeCol = mix(coolHaze, warmMie, pow(sunAlign, 3.5) * 0.48);
            linCol = mix(linCol, hazeCol, aerialAmt);
          }

          // Highlight halation (warm red-orange glow from high-luminance glints; suppressed on open sky/hero disc)
          float skyHalSuppress = (d >= 0.9999) ? 0.18 : 1.0;
          vec3 halBlur = texture2D(tHalation1, vUv).rgb * 0.58 + texture2D(tHalation2, vUv).rgb * 0.42;
          float baseLuma = dot(linCol, vec3(0.2126, 0.7152, 0.0722));
          float halEdgeMask = (1.0 - smoothstep(0.55, 1.30, baseLuma)) * skyHalSuppress;
          float halGain = (uPostMode == 0) ? uHalationStrength : (uHalationStrength * 0.95);
          linCol += halBlur * vec3(1.0, 0.28, 0.08) * halGain * halEdgeMask;

          // Subtle exposure headroom boost in Full so tiny sunlit glints sparkle into 252-255 without blowing sky
          vec3 gradedLin = (uPostMode == 0) ? (linCol * 1.24) : linCol;
          vec3 tmCol = ACESFilmicToneMapping(gradedLin);
          vec3 col = sRGBTransferOETF(vec4(tmCol, 1.0)).rgb;

          if (uPostMode == 0) {
            float luma = dot(col, vec3(0.299, 0.587, 0.114));
            float shadowW = pow(clamp(1.0 - luma, 0.0, 1.0), 2.2);
            float hiW = smoothstep(0.46, 0.95, luma);

            // Clean zero-lift black floor + gentle Atlantic slate shadow / Cape Town golden-hour highlight split grade
            col = max(col - vec3(0.027), vec3(0.0)) * 1.055;
            col += vec3(-0.010, 0.002, 0.016) * shadowW;
            col += vec3(0.026, 0.012, -0.010) * hiW;

            // Calibrated filmic S-curve adds shadow depth (P1 ~ 12-13) while keeping Bo-Kaap midtones punchy
            vec3 sCurve = col * col * (3.0 - 2.0 * col);
            col = mix(col, sCurve, 0.27);

            // Subtle midtone color punch so Bo-Kaap houses stay vibrant against deeper shadows
            float lumaSat = dot(col, vec3(0.299, 0.587, 0.114));
            float midMask = smoothstep(0.06, 0.28, lumaSat) * (1.0 - smoothstep(0.75, 0.96, lumaSat));
            col = mix(vec3(lumaSat), col, 1.0 + 0.08 * midMask);

            // Selective specular glint lift above luma 0.86 so puddle/chrome/helmet glints sparkle into 0.05%-1.50% (>=252) without blowing sky
            col += vec3(0.022) * smoothstep(0.86, 0.99, lumaSat);

            // Open upper filmic shoulder (tiny specular puddle/chrome/helmet glints sparkle cleanly)
            float maxCh = max(col.r, max(col.g, col.b));
            if (maxCh > 0.97) {
              float excess = maxCh - 0.97;
              float newPeak = 0.97 + excess / (1.0 + excess * 0.25);
              col *= (newPeak / maxCh);
            }
            col = clamp(col, 0.0, 1.0);

            float vigDist = length(uvOff * vec2(1.0, 0.84));
            float vignette = 1.0 - smoothstep(0.44, 0.98, vigDist) * uVignetteStrength;
            col *= vignette;

            // Minimal safety black-toe guard (prevents flat crushed 0 blacks while keeping P1 cleanly in 10-15)
            vec3 toeGuard = clamp(1.0 - col / 0.072, 0.0, 1.0);
            col += vec3(0.006) * (toeGuard * toeGuard);
          } else {
            // Raw bypass: neutral ACES + sRGB with no cinema grade, lift, or vignette
            col = clamp(col, 0.0, 1.0);
          }

          // Fine monochrome 35mm film grain (~1px scale, luminance-weighted, frame-seeded strictly by Math.round(t*30))
          if (uPostMode == 0) {
            float frameSeed = floor(uTime * 30.0 + 0.5);
            float gFine = filmHash(gl_FragCoord.xy, frameSeed) - 0.5;
            float gMicro = filmHash(gl_FragCoord.xy + vec2(37.2, 17.9), frameSeed + 41.0) - 0.5;
            float lumaNow = dot(col, vec3(0.299, 0.587, 0.114));
            float skyGrainSuppress = (d >= 0.9999) ? 0.18 : 1.0;
            // Strongest in shadows/midtones, near zero in peak highlights & clean sky
            float grainEnv = smoothstep(0.95, 0.38, lumaNow) * (0.28 + 0.72 * (1.0 - smoothstep(0.02, 0.72, lumaNow))) * skyGrainSuppress;
            float lumaGrain = (gFine * 0.72 + gMicro * 0.28) * uGrainStrength * grainEnv;
            col += vec3(lumaGrain);
          }

          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  setParams(
    focusDist: number,
    dofStrength: number,
    t: number,
    skaterCenter: THREE.Vector3,
    boardCenter: THREE.Vector3,
    caMask: number,
  ): void {
    const u = this.material.uniforms;
    u.uFocusDist.value = focusDist;
    u.uDofStrength.value = dofStrength;
    u.uTime.value = t;
    u.uSkaterCenter.value.copy(skaterCenter);
    u.uBoardCenter.value.copy(boardCenter);
    u.uCaMask.value = caMask;
  }

  setSize(w: number, h: number): void {
    this.material.uniforms.uInvResolution.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
  }

  render(
    ren: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const u = this.material.uniforms;
    const mbU = this.motionBlurPass.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.toneMappingExposure.value = ren.toneMappingExposure;
    u.uCurrInvViewProj.value.copy(this.getInvViewProj());
    u.uPrevViewProj.value.copy(mbU.uPrevViewProj.value);
    u.uSkaterDelta.value.copy(mbU.uSkaterDelta.value);
    u.uCameraPos.value.copy(this.camera.position);
    u.uMotionScale.value = mbU.uMotionScale.value;
    u.uPostMode.value = POST_MODE_INT[this.postMode];
    this.fsQuad.material = this.material;
    if (this.renderToScreen) {
      ren.setRenderTarget(null);
    } else {
      ren.setRenderTarget(writeBuffer);
      if (this.clear) ren.clear();
    }
    this.fsQuad.render(ren);
  }

  dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

export interface PostPipeline {
  composer: EffectComposer;
  sceneRT: THREE.WebGLRenderTarget;
  dofRT_A: THREE.WebGLRenderTarget;
  dofRT_B: THREE.WebGLRenderTarget;
  motionBlurPass: VelocityMotionBlurPass;
  bloomPass: UnrealBloomPass;
  halfResDofPass: HalfResDofPass;
  filmOutputPass: FilmOutputPass;
  cameraInvViewProjMat: THREE.Matrix4;
  cameraViewProjMat: THREE.Matrix4;
  currViewProjMat: THREE.Matrix4;
  currInvViewProjMat: THREE.Matrix4;
  prevViewProjMat: THREE.Matrix4;
  motionCamCurr: THREE.PerspectiveCamera;
  motionCamPrev: THREE.PerspectiveCamera;
  rtTypeLabel: 'HalfFloat' | 'UnsignedByte';
  hasDepthTexture: boolean;
  setPostMode: (mode: PostMode) => void;
  dispose: () => void;
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): PostPipeline {
  const support = detectRenderTargetSupport(renderer);
  const { rtType, label: rtTypeLabel, hasDepthTexture } = support;

  const motionCamCurr = new THREE.PerspectiveCamera(54, camera.aspect, camera.near, camera.far);
  const motionCamPrev = new THREE.PerspectiveCamera(54, camera.aspect, camera.near, camera.far);
  const cameraViewProjMat = new THREE.Matrix4();
  const cameraInvViewProjMat = new THREE.Matrix4();
  const currViewProjMat = new THREE.Matrix4();
  const currInvViewProjMat = new THREE.Matrix4();
  const prevViewProjMat = new THREE.Matrix4();

  const fallbackDepthTex = hasDepthTexture ? null : makeFallbackDepthTexture();
  const sceneRT = makeSceneRT(width, height, rtType, hasDepthTexture);
  const dofRT_A = new THREE.WebGLRenderTarget(Math.max(2, width >> 1), Math.max(2, height >> 1), {
    type: rtType,
    depthBuffer: false,
  });
  const dofRT_B = new THREE.WebGLRenderTarget(Math.max(2, width >> 1), Math.max(2, height >> 1), {
    type: rtType,
    depthBuffer: false,
  });

  // Pass a typed render target so EffectComposer ping-pong buffers match detected rtType
  const composerRT = new THREE.WebGLRenderTarget(width, height, {
    type: rtType,
    depthBuffer: true,
  });
  const composer = new EffectComposer(renderer, composerRT);
  const sceneRenderPass = new SceneToTargetPass(scene, camera, sceneRT);
  composer.addPass(sceneRenderPass);

  const motionBlurPass = new VelocityMotionBlurPass(
    sceneRT,
    camera,
    fallbackDepthTex,
    hasDepthTexture,
  );
  composer.addPass(motionBlurPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.095,
    0.48,
    1.12,
  );
  // UnrealBloomPass hardcodes HalfFloatType internally; downgrade before first render if unsupported
  if (rtType !== THREE.HalfFloatType) {
    bloomPass.renderTargetBright.texture.type = rtType;
    for (const rt of bloomPass.renderTargetsHorizontal) {
      rt.texture.type = rtType;
    }
    for (const rt of bloomPass.renderTargetsVertical) {
      rt.texture.type = rtType;
    }
  }
  composer.addPass(bloomPass);

  const depthTex: THREE.Texture | null = sceneRT.depthTexture ?? fallbackDepthTex;
  if (!depthTex) {
    throw new Error('Failed to allocate depth texture for post-processing');
  }

  const halfResDofPass = new HalfResDofPass(
    depthTex,
    dofRT_A,
    dofRT_B,
    camera,
    hasDepthTexture,
  );
  composer.addPass(halfResDofPass);

  const filmOutputPass = new FilmOutputPass(
    depthTex,
    dofRT_B.texture,
    bloomPass.renderTargetsVertical[1].texture,
    bloomPass.renderTargetsVertical[2].texture,
    camera,
    () => cameraInvViewProjMat,
    motionBlurPass,
    hasDepthTexture,
  );
  filmOutputPass.setSize(width, height);
  composer.addPass(filmOutputPass);

  const setPostMode = (mode: PostMode) => {
    motionBlurPass.postMode = mode;
    halfResDofPass.postMode = mode;
    filmOutputPass.postMode = mode;
  };

  // Graceful fallback to Raw if depth texture is unsupported
  if (!hasDepthTexture) {
    setPostMode('raw');
  }

  const dispose = () => {
    fallbackDepthTex?.dispose();
    sceneRT.depthTexture?.dispose();
    sceneRT.dispose();
    dofRT_A.dispose();
    dofRT_B.dispose();
    composerRT.dispose();
    motionBlurPass.dispose();
    bloomPass.dispose();
    halfResDofPass.dispose();
    filmOutputPass.dispose();
    composer.dispose();
  };

  return {
    composer,
    sceneRT,
    dofRT_A,
    dofRT_B,
    motionBlurPass,
    bloomPass,
    halfResDofPass,
    filmOutputPass,
    cameraInvViewProjMat,
    cameraViewProjMat,
    currViewProjMat,
    currInvViewProjMat,
    prevViewProjMat,
    motionCamCurr,
    motionCamPrev,
    rtTypeLabel,
    hasDepthTexture,
    setPostMode,
    dispose,
  };
}
