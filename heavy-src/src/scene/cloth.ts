import * as THREE from 'three';
import type { PBRSet } from './assetLoader';
import {
  VerletCloth,
  buildClothConstraints,
  getSkaterState,
  mulberry32,
  type SkaterState,
} from './timeline';

export type WeaveKind = 'fleece' | 'rib' | 'denim' | 'cord';

export interface WovenFabricOptions {
  normalScale?: number;
  envMapIntensity?: number;
  doubleSide?: boolean;
  tailoredJeans?: boolean;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: string;
  repeatX?: number;
  repeatY?: number;
  useFlexAttr?: boolean;
}

export interface WeaveMaps {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const weaveCache = new Map<WeaveKind, WeaveMaps>();

function buildNormalFromHeightLocal(
  heightArr: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heightArr[y * size + xm] - heightArr[y * size + xp]) * strength;
      const dy = (heightArr[ym * size + x] - heightArr[yp * size + x]) * strength;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * Generates deterministic, tileable directional woven fabric normal + roughness maps.
 * Zero external downloads; cached per weave kind for minimal memory use.
 */
export function getDirectionalWeaveMaps(kind: WeaveKind): WeaveMaps {
  const cached = weaveCache.get(kind);
  if (cached) return cached;

  const size = 256;
  const height = new Float32Array(size * size);
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);
  const rng = mulberry32(kind === 'fleece' ? 8111 : kind === 'rib' ? 8221 : kind === 'denim' ? 8331 : 8441);

  // Pre-seed per-thread tonal jitter deterministically
  const threadJitter = new Float32Array(size);
  for (let i = 0; i < size; i++) threadJitter[i] = (rng() - 0.5) * 0.14;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      let h = 0.5;
      let r = 0.86;

      if (kind === 'fleece') {
        // Fine soft cotton fleece knit (subtle tight jersey loops + brushed micro-nap, no chunky zig-zags)
        const col = u * 64.0;
        const row = v * 72.0;
        const colCell = Math.floor(col);
        const cx = (col - colCell) * 2.0 - 1.0;
        const vLoop = Math.sin((row + Math.abs(cx) * 0.25) * Math.PI * 2.0);
        const yarn = Math.cos(cx * Math.PI * 0.9) * 0.5 + 0.5;
        const cross = Math.sin(row * Math.PI * 2.0) * 0.5 + 0.5;
        const nap = tileNoiseWeight(x, y, size, threadJitter);
        h = 0.42 + yarn * 0.20 + vLoop * 0.06 + cross * 0.06 + nap * 0.14;
        r = 0.92 - yarn * 0.05 + (1.0 - cross) * 0.04;
      } else if (kind === 'rib') {
        // Pure clean vertical 1x1 ribbed knit cuff for hoodie hem (no horizontal plaid moire)
        const rib = Math.cos(u * Math.PI * 2.0 * 14.0);
        const course = Math.sin(v * Math.PI * 2.0 * 24.0) * 0.014;
        const fuzz = threadJitter[(x * 5 + y) % size] * 0.14;
        h = 0.5 + rib * 0.26 + course + fuzz;
        r = 0.91 - Math.max(0, rib) * 0.06;
      } else if (kind === 'denim') {
        // Fine tight 3/1 diagonal twill denim aligned to leg UVs (no wide zebra stripes)
        const diag = (u * 72.0 + v * 72.0) % 1.0;
        const twill = Math.sin(diag * Math.PI * 2.0) * 0.5 + 0.5;
        const warp = Math.cos(u * Math.PI * 2.0 * 72.0) * 0.5 + 0.5;
        const weft = Math.cos(v * Math.PI * 2.0 * 72.0) * 0.5 + 0.5;
        const slub = threadJitter[y % size] * 0.35;
        h = 0.38 + twill * 0.22 + warp * 0.12 + weft * 0.06 + slub;
        r = 0.86 - twill * 0.06 + (1.0 - warp) * 0.05;
      } else {
        // Fine braided cotton drawstring cord
        const plaitA = Math.sin((u * 16.0 + v * 36.0) * Math.PI * 2.0);
        const plaitB = Math.sin((u * 16.0 - v * 36.0) * Math.PI * 2.0);
        const braid = Math.max(plaitA, plaitB) * 0.5 + 0.5;
        h = 0.36 + braid * 0.42;
        r = 0.88 - braid * 0.08;
      }

      height[idx] = Math.min(1.0, Math.max(0.0, h));
      const rb = Math.round(Math.min(0.98, Math.max(0.58, r)) * 255);
      const p4 = idx * 4;
      rImg.data[p4] = rb;
      rImg.data[p4 + 1] = rb;
      rImg.data[p4 + 2] = rb;
      rImg.data[p4 + 3] = 255;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;

  const strength = kind === 'rib' ? 1.25 : kind === 'denim' ? 1.45 : kind === 'cord' ? 1.9 : 1.1;
  const normalMap = buildNormalFromHeightLocal(height, size, strength, 1, 1);

  const maps = { normalMap, roughnessMap };
  weaveCache.set(kind, maps);
  return maps;
}

function tileNoiseWeight(x: number, y: number, size: number, tbl: Float32Array): number {
  return (tbl[(x * 7 + y * 3) % size] + tbl[(y * 11 + x * 5) % size]) * 0.5;
}

/**
 * Upgraded MeshPhysicalMaterial with directional woven fabric normal/roughness,
 * grazing-angle sheen for fold rim catchlights, and zero transmission.
 */
export function createWovenFabricPBR(
  basePBR: PBRSet,
  tintColor: THREE.Color,
  kind: WeaveKind,
  opts: WovenFabricOptions = {},
): THREE.MeshPhysicalMaterial {
  const isDenim = kind === 'denim';
  const weave = getDirectionalWeaveMaps(kind);
  const repX = opts.repeatX ?? (kind === 'rib' ? 3.0 : kind === 'denim' ? 4.0 : 3.2);
  const repY = opts.repeatY ?? (kind === 'rib' ? 1.0 : kind === 'denim' ? 6.0 : 3.2);

  // Clone texture handle sharing the same canvas image so repeat matches garment UV scale cleanly
  const normalTex = weave.normalMap.clone();
  normalTex.repeat.set(repX, repY);
  normalTex.needsUpdate = true;

  const defaultSheen = kind === 'rib' ? 0.58 : kind === 'fleece' ? 0.48 : kind === 'cord' ? 0.44 : 0.36;
  const defaultSheenColor =
    kind === 'fleece'
      ? '#f0958e'
      : kind === 'rib'
        ? '#df7c75'
        : kind === 'denim'
          ? '#8ca0ba'
          : '#f4efe6';

  const ns = opts.normalScale ?? (kind === 'rib' ? 0.38 : kind === 'denim' ? 0.55 : kind === 'cord' ? 0.72 : 0.42);
  const mat = new THREE.MeshPhysicalMaterial({
    map: basePBR.map,
    roughnessMap: basePBR.roughnessMap,
    normalMap: normalTex,
    aoMap: basePBR.aoMap || null,
    aoMapIntensity: isDenim ? 0.52 : 0.44,
    color: tintColor.clone(),
    normalScale: new THREE.Vector2(ns, ns),
    roughness: 0.96,
    metalness: 0.0,
    sheen: opts.sheen ?? defaultSheen,
    sheenRoughness: opts.sheenRoughness ?? (kind === 'rib' ? 0.64 : 0.62),
    sheenColor: new THREE.Color(opts.sheenColor ?? defaultSheenColor),
    transmission: 0.0,
    envMapIntensity: opts.envMapIntensity ?? 0.30,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });

  const uFlex = { value: new THREE.Vector4(0, 0, 0, 0) };
  const uWeaveScale = { value: new THREE.Vector2(repX, repY) };
  mat.userData.uFlex = uFlex;
  const tailoredJeans = Boolean(isDenim && opts.tailoredJeans);
  const useFlexAttr = opts.useFlexAttr ?? true;

  mat.customProgramCacheKey = () =>
    `bokaap-woven-${kind}-${tailoredJeans ? 'tailored' : 'std'}-${useFlexAttr ? 'fx' : 'static'}-v6`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlex = uFlex;
    shader.uniforms.uWeaveScale = uWeaveScale;
    shader.uniforms.uWeaveRough = { value: weave.roughnessMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <uv_pars_vertex>',
        `#include <uv_pars_vertex>
${useFlexAttr ? 'attribute vec4 aFlex;' : ''}
varying vec4 vFlex;
varying vec2 vFlexUv;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vFlex = ${useFlexAttr ? 'aFlex' : 'vec4(0.0, 0.0, 0.0, 0.0)'};
vFlexUv = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <bumpmap_pars_fragment>',
        `#include <bumpmap_pars_fragment>
uniform vec4 uFlex;
uniform vec2 uWeaveScale;
uniform sampler2D uWeaveRough;
varying vec4 vFlex;
varying vec2 vFlexUv;
vec3 flexPerturbNormal( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
  vec3 rawX = dFdx( surf_pos );
  vec3 rawY = dFdy( surf_pos );
  vec3 vSigmaX = rawX / max( length( rawX ), 1e-5 );
  vec3 vSigmaY = rawY / max( length( rawY ), 1e-5 );
  vec3 R1 = cross( vSigmaY, surf_norm );
  vec3 R2 = cross( surf_norm, vSigmaX );
  float fDet = dot( vSigmaX, R1 ) * faceDirection;
  if ( abs( fDet ) < 1e-6 ) return surf_norm;
  vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
  return normalize( abs( fDet ) * surf_norm - vGrad );
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float flexW = clamp( vFlex.x * uFlex.x + vFlex.y * uFlex.y + vFlex.z * uFlex.z, 0.0, 1.35 );
float chevronPhase = abs( vFlex.w - 0.5 ) * 2.0;
${
  kind === 'rib'
    ? `
float creaseH = 0.0;
float ribBand = cos( vFlexUv.x * uWeaveScale.x * 14.0 * 6.283185 );
diffuseColor.rgb *= ( 0.96 + ribBand * 0.04 );
float hemTipAO = smoothstep( 0.0, 0.16, vFlexUv.y );
diffuseColor.rgb *= ( 0.87 + 0.13 * hemTipAO );
`
    : kind === 'fleece'
      ? `
float creaseH = sin( vFlexUv.y * 34.0 + vFlexUv.x * 11.0 + chevronPhase * 3.4 ) * 0.58
              + sin( vFlexUv.y * 62.0 - vFlexUv.x * 15.0 - vFlex.w * 9.42 ) * 0.42;
float macroFold = sin( vFlexUv.y * 15.0 + vFlexUv.x * 8.5 ) * 0.5 + 0.5;
diffuseColor.rgb *= ( 1.0 - flexW * ( 0.06 + 0.145 * max( 0.0, -creaseH ) ) );
diffuseColor.rgb *= ( 0.935 + 0.085 * macroFold );
`
      : `
float creaseH = sin( vFlexUv.y * 34.0 + vFlexUv.x * 11.0 + chevronPhase * 3.4 ) * 0.58
              + sin( vFlexUv.y * 62.0 - vFlexUv.x * 15.0 - vFlex.w * 9.42 ) * 0.42;
diffuseColor.rgb *= ( 1.0 - flexW * ( 0.055 + 0.105 * max( 0.0, -creaseH ) ) );
`
}
${
  tailoredJeans
    ? `
float seamOut = smoothstep( 0.0065, 0.0014, min( abs( vFlexUv.x - 0.02 ), abs( vFlexUv.x - 0.98 ) ) );
float seamIn = smoothstep( 0.0060, 0.0014, abs( vFlexUv.x - 0.50 ) );
float legMask = 1.0 - smoothstep( 0.72, 0.80, vFlexUv.y );
float stitchLine = max( seamOut, seamIn ) * legMask;
float seamCreviceAO = max(
  smoothstep( 0.022, 0.003, min( abs( vFlexUv.x - 0.02 ), abs( vFlexUv.x - 0.98 ) ) ),
  smoothstep( 0.020, 0.003, abs( vFlexUv.x - 0.50 ) )
) * legMask;
float waistBand = smoothstep( 0.86, 0.88, vFlexUv.y ) * ( 1.0 - smoothstep( 0.92, 0.935, vFlexUv.y ) );
float beltStitch = smoothstep( 0.0030, 0.0008, abs( vFlexUv.y - 0.872 ) ) + smoothstep( 0.0030, 0.0008, abs( vFlexUv.y - 0.922 ) );
float kneeWear = smoothstep( 0.18, 0.0, abs( vFlexUv.y - 0.43 ) ) * smoothstep( 0.32, 0.0, abs( vFlex.w - 0.75 ) );
float kneeBackAO = smoothstep( 0.14, 0.0, abs( vFlexUv.y - 0.43 ) ) * smoothstep( 0.30, 0.0, abs( vFlex.w - 0.25 ) );
float thighWear = smoothstep( 0.20, 0.0, abs( vFlexUv.y - 0.64 ) ) * smoothstep( 0.35, 0.0, abs( vFlex.w - 0.75 ) );
float cuffAO = 1.0 - smoothstep( 0.0, 0.10, vFlexUv.y );
diffuseColor.rgb *= mix( 1.0, 1.15, ( kneeWear * 0.68 + thighWear * 0.48 ) );
diffuseColor.rgb *= ( 1.0 - kneeBackAO * 0.18 - seamCreviceAO * 0.12 - cuffAO * 0.14 );
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.14 + vec3( 0.036, 0.024, 0.013 ), clamp( stitchLine * 0.48 + beltStitch * 0.48, 0.0, 0.58 ) );
diffuseColor.rgb *= ( 1.0 - waistBand * 0.12 );
`
    : ''
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float weaveRough = texture2D( uWeaveRough, vFlexUv * uWeaveScale ).g;
roughnessFactor = clamp( roughnessFactor * ( ${
  kind === 'fleece' ? '0.74 + weaveRough * 0.30' : '0.78 + weaveRough * 0.28'
} ), ${kind === 'fleece' ? '0.58' : '0.62'}, 0.98 );
${
  tailoredJeans
    ? `
float denimWearRough = smoothstep( 0.22, 0.0, abs( vFlexUv.y - 0.43 ) ) * 0.11 + smoothstep( 0.22, 0.0, abs( vFlexUv.y - 0.64 ) ) * 0.07;
roughnessFactor = clamp( roughnessFactor - denimWearRough * smoothstep( 0.38, 0.0, abs( vFlex.w - 0.75 ) ), 0.58, 0.98 );
`
    : ''
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
${
  kind === 'rib'
    ? ''
    : `if ( flexW > 0.01 ) {
  vec2 creaseGrad = vec2( dFdx( creaseH ), dFdy( creaseH ) ) * ( flexW * ${isDenim ? '2.8' : kind === 'fleece' ? '2.55' : '2.15'} );
  normal = flexPerturbNormal( -vViewPosition, normal, creaseGrad, faceDirection );
}`
}`,
      );
  };

  return mat;
}

export interface HeroHemClothHandle {
  cloth: VerletCloth;
  mesh: THREE.Mesh;
  update: (t: number, state: SkaterState) => void;
}

/**
 * Deterministic thick-walled Verlet cloth hoodie hem cuff (28 x 7 = 196 particles, 4 iters).
 * Renders outer wall, inner wall, rounded bottom folded rim bevel, and top tuck inside ONE single
 * draw call so the hem shows genuine 3D thickness and rim sheen at Cloth 2x close-ups.
 */
export function createHeroHemCloth(
  spine: THREE.Group,
  cuffMat: THREE.Material,
): HeroHemClothHandle {
  const COLS = 28;
  const ROWS = 7;
  const COUNT = COLS * ROWS;
  const REST_H = 0.088;
  const TOP_Y = 0.056;
  const BASE_RX = 0.156;
  const BASE_RZ = 0.114;
  const WALL_THICK = 0.0072; // ~7.2mm heavy folded ribbed cotton fleece cuff

  const rng = mulberry32(7319);
  const colSeedPhase = new Float32Array(COLS);
  const colSeedPleat = new Float32Array(COLS);
  for (let c = 0; c < COLS; c++) {
    const ang = (c / COLS) * Math.PI * 2;
    colSeedPhase[c] = (rng() - 0.5) * 1.1;
    // Sculpted outward vertical garment pleats wrapping back & sides (4–5 unmistakable folds at t=6.0s)
    colSeedPleat[c] =
      0.007 +
      Math.sin(ang * 7.0 + 0.35) * 0.0155 +
      Math.cos(ang * 5.0 - 0.55) * 0.0085 +
      (rng() - 0.5) * 0.0018;
  }

  const restFlat = new Float32Array(COUNT * 3);
  const pinned = new Uint8Array(COUNT);
  for (let r = 0; r < ROWS; r++) {
    const vr = r / (ROWS - 1);
    const y = TOP_Y - vr * REST_H;
    // Gentle fitted rib drape with natural resting pleat ripples (no stiff shelf flare)
    const flare = Math.pow(vr, 0.9) * 0.008;
    const pleatEnv = Math.pow(vr, 0.95);
    for (let c = 0; c < COLS; c++) {
      const ang = (c / COLS) * Math.PI * 2;
      const pleat = colSeedPleat[c] * pleatEnv;
      const rx = BASE_RX + flare + pleat;
      const rz = BASE_RZ + flare * 0.9 + pleat * 1.05;
      const idx = r * COLS + c;
      restFlat[idx * 3] = Math.cos(ang) * rx;
      restFlat[idx * 3 + 1] = y;
      restFlat[idx * 3 + 2] = Math.sin(ang) * rz;
      if (r === 0) pinned[idx] = 1;
    }
  }

  const cloth = new VerletCloth(
    restFlat,
    pinned,
    buildClothConstraints(COLS, ROWS, restFlat, true),
    0.922,
  );

  // Build closed double-walled thick shell:
  // outer ring grid: (ROWS) x (COLS+1)
  // inner ring grid: (ROWS) x (COLS+1)
  // bottom bevel mid ring: (COLS+1) (rounds the bottom edge cleanly!)
  const ringStride = COLS + 1;
  const wallVerts = ROWS * ringStride;
  const outerOffset = 0;
  const innerOffset = wallVerts;
  const lipOffset = wallVerts * 2;
  const totalVerts = wallVerts * 2 + ringStride;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const flexAttr = new Float32Array(totalVerts * 4);
  const indices: number[] = [];

  for (let r = 0; r < ROWS; r++) {
    const v = 1.0 - r / (ROWS - 1);
    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS;
      const oIdx = outerOffset + r * ringStride + c;
      const iIdx = innerOffset + r * ringStride + c;
      uvs[oIdx * 2] = u;
      uvs[oIdx * 2 + 1] = v;
      uvs[iIdx * 2] = u;
      uvs[iIdx * 2 + 1] = v;
      // Subtle flex hint so woven rib shader shades deeper inside lower fold troughs
      flexAttr[oIdx * 4 + 2] = (1.0 - v) * 0.45;
      flexAttr[iIdx * 4 + 2] = 0.65;
    }
  }
  for (let c = 0; c <= COLS; c++) {
    const lIdx = lipOffset + c;
    uvs[lIdx * 2] = c / COLS;
    uvs[lIdx * 2 + 1] = 0.02;
    flexAttr[lIdx * 4 + 2] = 0.35;
  }

  // Outer wall (outward winding)
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = outerOffset + r * ringStride + c;
      const b = a + 1;
      const d = outerOffset + (r + 1) * ringStride + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  // Inner wall (reversed winding so inside faces toward torso/hips properly)
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = innerOffset + r * ringStride + c;
      const b = a + 1;
      const d = innerOffset + (r + 1) * ringStride + c;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }
  // Rounded bottom lip connecting outer bottom -> lip mid -> inner bottom
  const lastR = ROWS - 1;
  for (let c = 0; c < COLS; c++) {
    const oA = outerOffset + lastR * ringStride + c;
    const oB = oA + 1;
    const mA = lipOffset + c;
    const mB = mA + 1;
    const iA = innerOffset + lastR * ringStride + c;
    const iB = iA + 1;
    indices.push(oA, mA, oB, oB, mA, mB);
    indices.push(mA, iA, mB, mB, iA, iB);
  }
  // Top tuck seam closing outer top to inner top
  for (let c = 0; c < COLS; c++) {
    const oA = outerOffset + c;
    const oB = oA + 1;
    const iA = innerOffset + c;
    const iB = iA + 1;
    indices.push(oA, oB, iA, oB, iB, iA);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aFlex', new THREE.BufferAttribute(flexAttr, 4));
  geo.setIndex(indices);

  const mesh = new THREE.Mesh(geo, cuffMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.noBatch = true;
  spine.add(mesh);

  // Scratch buffers for smooth radial/surface normals (zero per-frame GC)
  const normBuf = new Float32Array(COUNT * 3);

  const syncGeometry = () => {
    const p = cloth.pos;
    // Compute smooth outward normals per particle from neighbor tangents
    for (let r = 0; r < ROWS; r++) {
      const rUp = Math.max(0, r - 1);
      const rDn = Math.min(ROWS - 1, r + 1);
      for (let c = 0; c < COLS; c++) {
        const cL = (c - 1 + COLS) % COLS;
        const cR = (c + 1) % COLS;
        const idx = r * COLS + c;
        const iL = (r * COLS + cL) * 3;
        const iR = (r * COLS + cR) * 3;
        const iU = (rUp * COLS + c) * 3;
        const iD = (rDn * COLS + c) * 3;

        const tx = p[iR] - p[iL];
        const ty = p[iR + 1] - p[iL + 1];
        const tz = p[iR + 2] - p[iL + 2];
        const vx = p[iD] - p[iU];
        const vy = p[iD + 1] - p[iU + 1];
        const vz = p[iD + 2] - p[iU + 2];

        // Cross (down x right) points outward for CCW ang around Y
        let nx = vy * tz - vz * ty;
        let ny = vz * tx - vx * tz;
        let nz = vx * ty - vy * tx;
        const nl = Math.hypot(nx, ny, nz);
        if (nl > 1e-5) {
          nx /= nl;
          ny /= nl;
          nz /= nl;
          // Guarantee outward radial orientation
          if (nx * p[idx * 3] + nz * p[idx * 3 + 2] < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
        } else {
          const rad = Math.hypot(p[idx * 3], p[idx * 3 + 2]) || 1;
          nx = p[idx * 3] / rad;
          ny = 0;
          nz = p[idx * 3 + 2] / rad;
        }
        normBuf[idx * 3] = nx;
        normBuf[idx * 3 + 1] = ny;
        normBuf[idx * 3 + 2] = nz;
      }
    }

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;

    for (let r = 0; r < ROWS; r++) {
      // Thick rounded cuff bead flares thicker near the bottom folded edge
      const vr = r / (ROWS - 1);
      const thick = WALL_THICK * (0.68 + 0.42 * Math.sin(vr * Math.PI * 0.72));
      for (let c = 0; c <= COLS; c++) {
        const cm = c % COLS;
        const src = (r * COLS + cm) * 3;
        const px = p[src];
        const py = p[src + 1];
        const pz = p[src + 2];
        const nx = normBuf[src];
        const ny = normBuf[src + 1];
        const nz = normBuf[src + 2];

        const o3 = (outerOffset + r * ringStride + c) * 3;
        const i3 = (innerOffset + r * ringStride + c) * 3;
        arr[o3] = px + nx * (thick * 0.35);
        arr[o3 + 1] = py + ny * (thick * 0.35);
        arr[o3 + 2] = pz + nz * (thick * 0.35);

        arr[i3] = px - nx * (thick * 0.65);
        arr[i3 + 1] = py - ny * (thick * 0.65);
        arr[i3 + 2] = pz - nz * (thick * 0.65);

        if (r === lastR) {
          const l3 = (lipOffset + c) * 3;
          // Rounded downward fold bead gives genuine thick fleece silhouette from underneath
          arr[l3] = px - nx * (thick * 0.15);
          arr[l3 + 1] = py - thick * 0.48;
          arr[l3 + 2] = pz - nz * (thick * 0.15);
        }
      }
    }

    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
  };

  syncGeometry();

  const update = (t: number, _state: SkaterState) => {
    cloth.syncToTime(t, 1.35, (c, simT) => {
      const sSim = getSkaterState(simT);
      const speedWind = sSim.speed * 0.56;
      const omega = (Math.PI * 2) / 16.0;

      c.step(
        (idx, x, _y, z) => {
          const col = idx % COLS;
          const row = Math.floor(idx / COLS);
          const vr = row / (ROWS - 1);
          const ang = Math.atan2(z, x);
          const ph = colSeedPhase[col];

          // Seeded multi-harmonic vortex shedding so rear & side hem show >= 4 distinct natural folds
          const foldWaveA = Math.sin(simT * 8.4 + ang * 7.0 + ph) * 3.4;
          const foldWaveB = Math.cos(simT * 12.8 - ang * 5.0 - ph * 1.3) * 2.1;
          const foldWaveC = Math.sin(ang * 7.0 + 0.35) * (4.4 + speedWind * 0.55);
          const backMask = Math.max(0.0, z / Math.max(0.06, BASE_RZ));
          const gust = (foldWaveA + foldWaveB) * (0.45 + vr * 0.78);
          const breezeX = Math.sin(simT * omega * 5.0 + ph) * 0.50 - sSim.dxDt * 1.0;

          // Anisotropic drag pulls trailing back hem softly backward with gentle vertical waves
          const liftY = backMask * speedWind * 0.44 * vr + Math.sin(simT * 11.2 + ang * 7.0 + ph) * 0.65;
          const ax = breezeX + Math.cos(ang) * (gust * 0.78 + foldWaveC * 0.92);
          const ay = -11.9 + liftY;
          const az = speedWind * (0.58 + 0.32 * backMask) + gust * 0.88 + Math.sin(ang) * foldWaveC * 1.05;
          return [ax, ay, az];
        },
        (posArr, p3, idx) => {
          const row = Math.floor(idx / COLS);
          const vr = row / (ROWS - 1);
          const px = posArr[p3];
          const py = posArr[p3 + 1];
          const pz = posArr[p3 + 2];

          // Inner torso + glute collision keeps all pleat troughs strictly clear of jeans waistband
          const glutePad = pz > 0 ? 0.022 * vr : 0.006 * vr;
          const minRx = BASE_RX + 0.002;
          const minRz = BASE_RZ + 0.008 + glutePad;
          const er = Math.hypot(px / minRx, pz / minRz);
          if (er < 1.0 && er > 1e-4) {
            posArr[p3] = px / er;
            posArr[p3 + 2] = pz / er;
          } else if (er > 1.28) {
            // Soft outer limit preserves distinct outward ridges while avoiding stiff shelf flare
            const s = 1.28 / er;
            posArr[p3] = px * s;
            posArr[p3 + 2] = pz * s;
          }

          // Floor/deck clamp (spine sits ~0.6m above deck, never drops below waist)
          const minY = TOP_Y - REST_H - 0.022;
          if (py < minY) posArr[p3 + 1] = minY;
        },
        4,
      );
    });
    syncGeometry();
  };

  return { cloth, mesh, update };
}

export interface DrawstringClothItem {
  sim: VerletCloth;
  geo: THREE.BufferGeometry;
  aglet: THREE.Mesh;
  side: number;
}

export interface HeroDrawstringsHandle {
  items: DrawstringClothItem[];
  update: (t: number) => void;
}

/**
 * Deterministic braided hoodie drawstrings with seeded turbulence & chest collision padding.
 */
export function createHeroDrawstringCloths(
  spine: THREE.Group,
  chestBone: THREE.Bone,
  drawStringMat: THREE.Material,
  grommetMat: THREE.Material,
  torsoH: number,
): HeroDrawstringsHandle {
  const DS_NODES = 8;
  const DS_SIDES = 7;
  const rng = mulberry32(7421);
  const items: DrawstringClothItem[] = [];

  for (const dx of [-0.026, 0.026]) {
    const phase = (rng() - 0.5) * 0.8;
    const grommet = new THREE.Mesh(
      new THREE.TorusGeometry(0.0044, 0.0015, 6, 12),
      grommetMat,
    );
    grommet.position.set(dx, 0.422 - torsoH * 0.42, -0.078);
    chestBone.add(grommet);

    const restFlat = new Float32Array(DS_NODES * 3);
    const pinnedMask = new Uint8Array(DS_NODES);
    pinnedMask[0] = 1;
    for (let i = 0; i < DS_NODES; i++) {
      const u = i / (DS_NODES - 1);
      restFlat[i * 3] = dx * (1.0 + u * 0.14);
      restFlat[i * 3 + 1] = 0.422 - u * 0.168;
      restFlat[i * 3 + 2] = -0.08 - Math.sin(u * Math.PI * 0.55) * 0.03 - u * 0.028;
    }

    const constraints: [number, number, number, number][] = [];
    for (let i = 0; i < DS_NODES - 1; i++) {
      const len = Math.hypot(
        restFlat[(i + 1) * 3] - restFlat[i * 3],
        restFlat[(i + 1) * 3 + 1] - restFlat[i * 3 + 1],
        restFlat[(i + 1) * 3 + 2] - restFlat[i * 3 + 2],
      );
      constraints.push([i, i + 1, len, 0.98]);
      if (i + 2 < DS_NODES) {
        const len2 = Math.hypot(
          restFlat[(i + 2) * 3] - restFlat[i * 3],
          restFlat[(i + 2) * 3 + 1] - restFlat[i * 3 + 1],
          restFlat[(i + 2) * 3 + 2] - restFlat[i * 3 + 2],
        );
        constraints.push([i, i + 2, len2, 0.55]);
      }
    }

    const sim = new VerletCloth(restFlat, pinnedMask, constraints, 0.946);
    const tubePos = new Float32Array(DS_NODES * DS_SIDES * 3);
    const tubeUvs = new Float32Array(DS_NODES * DS_SIDES * 2);
    const tubeIdx: number[] = [];
    for (let i = 0; i < DS_NODES; i++) {
      const v = i / (DS_NODES - 1);
      for (let s = 0; s < DS_SIDES; s++) {
        const uvI = (i * DS_SIDES + s) * 2;
        tubeUvs[uvI] = s / DS_SIDES;
        tubeUvs[uvI + 1] = v;
      }
    }
    for (let i = 0; i < DS_NODES - 1; i++) {
      for (let s = 0; s < DS_SIDES; s++) {
        const sNext = (s + 1) % DS_SIDES;
        const a = i * DS_SIDES + s;
        const b = i * DS_SIDES + sNext;
        const c = (i + 1) * DS_SIDES + s;
        const d = (i + 1) * DS_SIDES + sNext;
        tubeIdx.push(a, c, b, b, c, d);
      }
    }

    const dsGeo = new THREE.BufferGeometry();
    dsGeo.setAttribute('position', new THREE.BufferAttribute(tubePos, 3));
    dsGeo.setAttribute('uv', new THREE.BufferAttribute(tubeUvs, 2));
    dsGeo.setIndex(tubeIdx);

    const dsMesh = new THREE.Mesh(dsGeo, drawStringMat);
    dsMesh.castShadow = true;
    dsMesh.userData.noBatch = true;
    spine.add(dsMesh);

    const aglet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0036, 0.0031, 0.013, 7),
      grommetMat,
    );
    aglet.userData.noBatch = true;
    spine.add(aglet);
    items.push({ sim, geo: dsGeo, aglet, side: Math.sign(dx) + phase * 0.0 });
    // Store seeded phase cleanly in mesh userData
    dsMesh.userData.windPhase = phase;
    aglet.userData.windPhase = phase;
  }

  const syncDrawstring = (ds: DrawstringClothItem) => {
    const p = ds.sim.pos;
    const pAttr = ds.geo.attributes.position as THREE.BufferAttribute;
    const arr = pAttr.array as Float32Array;
    const r = 0.0034;
    for (let i = 0; i < DS_NODES; i++) {
      const px = p[i * 3];
      const py = p[i * 3 + 1];
      const pz = p[i * 3 + 2];
      const iPrev = Math.max(0, i - 1);
      const iNext = Math.min(DS_NODES - 1, i + 1);
      let tx = p[iNext * 3] - p[iPrev * 3];
      let ty = p[iNext * 3 + 1] - p[iPrev * 3 + 1];
      let tz = p[iNext * 3 + 2] - p[iPrev * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      let bx = tz;
      let by = 0;
      let bz = -tx;
      let bl = Math.hypot(bx, by, bz);
      if (bl < 1e-4) {
        bx = 1;
        by = 0;
        bz = 0;
        bl = 1;
      }
      bx /= bl;
      by /= bl;
      bz /= bl;
      const nx = ty * bz - tz * by;
      const ny = tz * bx - tx * bz;
      const nz = tx * by - ty * bx;
      for (let s = 0; s < DS_SIDES; s++) {
        const ang = (s / DS_SIDES) * Math.PI * 2;
        const ca = Math.cos(ang) * r;
        const sa = Math.sin(ang) * r;
        const vIdx = (i * DS_SIDES + s) * 3;
        arr[vIdx] = px + bx * ca + nx * sa;
        arr[vIdx + 1] = py + by * ca + ny * sa;
        arr[vIdx + 2] = pz + bz * ca + nz * sa;
      }
    }
    pAttr.needsUpdate = true;
    ds.geo.computeVertexNormals();
    const last = (DS_NODES - 1) * 3;
    ds.aglet.position.set(p[last], p[last + 1] - 0.006, p[last + 2]);
  };

  for (const ds of items) syncDrawstring(ds);

  const update = (t: number) => {
    for (const ds of items) {
      const phase = Number(ds.aglet.userData.windPhase ?? 0);
      ds.sim.syncToTime(t, 1.35, (c, simT) => {
        const sSim = getSkaterState(simT);
        const drag = sSim.speed * 1.25;
        c.step(
          (idx) => {
            const flutter =
              Math.sin(simT * 13.5 + idx * 1.1 + ds.side * 1.4 + phase) *
              (2.5 + sSim.speed * 0.34);
            return [
              flutter - sSim.dxDt * 1.9 + ds.side * 0.42,
              -9.4,
              drag * 0.56 + Math.cos(simT * 10.5 + idx * 0.9 + phase) * 1.75,
            ];
          },
          (posArr, p3, idx) => {
            const u = idx / (DS_NODES - 1);
            const minFrontZ = -0.118 - Math.sin(u * Math.PI * 0.75) * 0.024;
            if (posArr[p3 + 2] > minFrontZ) posArr[p3 + 2] = minFrontZ;
          },
          4,
        );
      });
      syncDrawstring(ds);
    }
  };

  return { items, update };
}
