import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  HILL_MID_Z,
  HILL_SURFACE_LEN,
  HILL_Z_END,
  ROAD_W,
  SIDEWALK_W,
  SLOPE,
  SLOPE_ANGLE,
  SUN_DIR,
  VerletCloth,
  buildClothConstraints,
  hash2,
  mulberry32,
  roadY,
  smoothstep,
  tileableFBM,
} from './timeline';
import {
  type LoadedAssets,
  buildCalatheaPlanterProp,
  buildTrashCanProp,
  clonePBRSet,
  normalizePropToGround,
} from './assetLoader';
import {
  createAsphaltPBR,
  createContactShadowTexture,
  createFlexFabricMaterial,
  createSkinPBR,
  createStreetSignTexture,
  createWarmRoomTexture,
  createWarningDecalTexture,
  createWeatherStreakTexture,
} from './textures';
import {
  type AddGroundContactShadowFn,
  type HairCardItem,
  addDetailedHand,
  addResidentHairCards,
  createSculptedHeadGroup,
  createSculptedShoeGroup,
  createSkinnedBareArm,
  createSkinnedHoodie,
  createSkinnedJeans,
} from './hero';
import { buildParkedVehicles } from './vehicles';
import { buildHarborAndMountain } from './harborAndMountain';

// -----------------------------------------------------------------------------
// Phase 15: Shared Deterministic Bo-Kaap Road Micro-Relief & Wetness Helpers
// -----------------------------------------------------------------------------
const ROAD_WETNESS_GLSL = /* glsl */ `
struct RoadWetState {
  float distFromCurb;
  float gutterMask;
  float gutterDamp;
  float curbCrevice;
  float tireWear;
  float macroPatch;
  float dampZone;
  float shallowWater;
  float coreWater;
};

RoadWetState evalRoadWetness(vec2 worldXZ, float stoneHeight, sampler2D wetNoiseMap, float roadHalfW) {
  RoadWetState s;
  vec4 pnA = texture2D(wetNoiseMap, worldXZ * vec2(0.058, 0.042) + vec2(0.17, 0.31));
  vec4 pnB = texture2D(
    wetNoiseMap,
    worldXZ * vec2(0.165, 0.118) + (pnA.gb - 0.5) * 0.24 + vec2(-0.41, 0.27)
  );
  s.macroPatch = pnA.a * 0.65 + pnB.a * 0.35;

  // Distance to left/right curbs (road width = 10.4m, half = 5.2m)
  s.distFromCurb = max(0.0, roadHalfW - abs(worldXZ.x));
  // Darkened damp runoff strips along both curb edges (0.4-0.78m)
  s.gutterMask = 1.0 - smoothstep(0.28, 0.78, s.distFromCurb);
  s.gutterDamp = 1.0 - smoothstep(0.45, 1.32, s.distFromCurb);
  s.curbCrevice = 1.0 - smoothstep(0.0, 0.24, s.distFromCurb);

  // Subtle longitudinal tire-track wear lanes
  float tL = (worldXZ.x + 2.05) / 0.62;
  float tR = (worldXZ.x - 2.05) / 0.62;
  s.tireWear = clamp(max(exp(-tL * tL), exp(-tR * tR)), 0.0, 1.0);

  // Organic multi-scale puddle basin with wide feathered shoreline breakup
  float basin = pnA.r * 0.50 + pnB.r * 0.30 + pnB.b * 0.20;
  float edgeFuzz = (pnB.b - 0.5) * 0.30 + (pnB.g - 0.5) * 0.18 + (pnA.g - 0.5) * 0.10;

  // Gentle camber bias + curb runoff pooling (avoid blowout pond directly under skater at x~-1.3, z~-46.6)
  float camberBias = smoothstep(0.1, 3.8, worldXZ.x) * 0.10 + s.gutterMask * 0.18 + s.tireWear * 0.05;
  float sx = (worldXZ.x + 1.25) / 1.25;
  float sz = (worldXZ.y + 46.6) / 2.25;
  float underSkaterDamp = exp(-(sx * sx + sz * sz)) * 0.20;

  // Natural foreground & midground pools visible cleanly in Main and Road 2x
  float fx = (worldXZ.x - 2.15) / 2.05;
  float fz = (worldXZ.y + 50.6) / 3.80;
  float fgPool = exp(-(fx * fx + fz * fz)) * 0.32;

  float mx = (worldXZ.x + 2.70) / 1.45;
  float mz = (worldXZ.y + 55.8) / 4.20;
  float midPoolL = exp(-(mx * mx + mz * mz)) * 0.25;

  float dx = (worldXZ.x - 1.35) / 2.15;
  float dz = (worldXZ.y + 65.5) / 5.40;
  float downPool = exp(-(dx * dx + dz * dz)) * 0.24;

  float waterLevel = basin + edgeFuzz + camberBias + fgPool + midPoolL + downPool - underSkaterDamp;

  // Layer 1: Wide outer damp darkened apron
  s.dampZone = smoothstep(0.44, 0.72, waterLevel + s.gutterDamp * 0.26);
  // Layer 2: Shallow wet-stone transition halo (15-35cm) where cobble crowns poke through water film
  float filmBase = smoothstep(0.60, 0.86, waterLevel);
  float stonePoke = smoothstep(0.12, 0.92, stoneHeight);
  s.shallowWater = smoothstep(0.03, 0.92, filmBase - stonePoke * (1.0 - filmBase) * 0.62);
  // Layer 3: Core standing water (mirror-smooth 0.03-0.06 roughness)
  s.coreWater = smoothstep(0.76, 0.95, waterLevel + (1.0 - stoneHeight) * 0.06);
  return s;
}

// Pure deterministic multi-directional wind capillary micro-ripples (zero Math.random)
vec2 evalWaterRippleNormal(vec2 worldXZ, float uTime, float camDist) {
  float distFade = 1.0 - smoothstep(14.0, 68.0, camDist);
  float a1 = worldXZ.x * 6.4 + worldXZ.y * 3.1 + uTime * 1.15;
  float a2 = -worldXZ.x * 4.3 + worldXZ.y * 7.8 - uTime * 0.92;
  float a3 = worldXZ.x * 12.1 - worldXZ.y * 9.4 + uTime * 1.65;
  float rx = cos(a1) * 0.042 + cos(a2) * -0.030 + cos(a3) * 0.014;
  float ry = cos(a1) * 0.025 + cos(a2) * 0.045 + cos(a3) * -0.012;
  return vec2(rx, ry) * (0.40 + 0.60 * distFade);
}
`;

interface BoKaapRoadMaps {
  cobbleColor: THREE.CanvasTexture;
  cobbleData: THREE.CanvasTexture;
  wetNoise: THREE.CanvasTexture;
  dispose: () => void;
}

function createBoKaapRoadMaps(maxAniso: number): BoKaapRoadMaps {
  const size = 512;
  const rows = 10;
  const cols = 8;
  const height = new Float32Array(size * size);
  const roughArr = new Float32Array(size * size);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  // Authentic Cape Town weathered granite setts (warm sandstone grey + cool granite blue-grey + slate)
  const palette: [number, number, number][] = [
    [98, 95, 92],
    [110, 102, 93],
    [88, 90, 95],
    [104, 96, 87],
    [93, 95, 93],
    [114, 106, 97],
  ];
  const stoneRng = mulberry32(1501);
  const stoneTintR = new Float32Array(rows * cols);
  const stoneTintG = new Float32Array(rows * cols);
  const stoneTintB = new Float32Array(rows * cols);
  const stoneHBase = new Float32Array(rows * cols);
  const stoneRoughBase = new Float32Array(rows * cols);
  const stoneShiftX = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const p = palette[Math.floor(stoneRng() * palette.length)];
      const shade = 0.85 + stoneRng() * 0.28;
      stoneTintR[idx] = p[0] * shade;
      stoneTintG[idx] = p[1] * shade;
      stoneTintB[idx] = p[2] * shade;
      stoneHBase[idx] = 0.78 + stoneRng() * 0.22;
      stoneRoughBase[idx] = 0.70 + stoneRng() * 0.14;
      stoneShiftX[idx] = (stoneRng() - 0.5) * 0.10;
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const p4 = i * 4;

      // Subtle hand-laid joint wobble (tileable, more natural historic street irregularity)
      const wobbleU = (tileableFBM(u, v, 8, 2, 9101) - 0.5) * 0.030;
      const wobbleV = (tileableFBM(u, v, 8, 2, 9127) - 0.5) * 0.024;

      const rowF = ((v + wobbleV) % 1 + 1) % 1 * rows;
      const row = Math.floor(rowF) % rows;
      const fv = rowF - Math.floor(rowF);
      const stagger = row % 2 === 1 ? 0.5 : 0.0;

      const colF = (((u + wobbleU) % 1 + 1) % 1) * cols + stagger;
      const col = Math.floor(colF) % cols;
      const fu = colF - Math.floor(colF);

      const sIdx = row * cols + col;
      const shiftedU = fu + stoneShiftX[sIdx];
      const dEdgeU = Math.min(Math.max(0, shiftedU), Math.max(0, 1.0 - shiftedU));
      const dEdgeV = Math.min(fv, 1.0 - fv);
      const jointU = 0.048;
      const jointV = 0.062;

      const edgeU = smoothstep(jointU, jointU + 0.09, dEdgeU);
      const edgeV = smoothstep(jointV, jointV + 0.11, dEdgeV);
      // Flatter traffic-worn granite top profile (avoids bubbly pillow look)
      const cornerFactor = edgeU * edgeV;
      const flatTop = Math.min(1.0, Math.sqrt(Math.max(0.0, cornerFactor)));

      const grain = hash2(x, y, 9203);
      const micro = tileableFBM(u, v, 32, 3, 9241);
      const medium = tileableFBM(u, v, 12, 2, 9277);
      // Mineral quartz/feldspar flecking inside granite stones
      const fleck = grain > 0.87 ? (grain - 0.87) * 165.0 : grain < 0.13 ? (grain - 0.13) * 105.0 : 0.0;

      const stoneMask = smoothstep(0.06, 0.58, cornerFactor);
      const h =
        stoneMask * (0.44 + stoneHBase[sIdx] * (0.34 + flatTop * 0.14) + (micro - 0.5) * 0.18 + (grain - 0.5) * 0.10) +
        (1.0 - stoneMask) * (0.14 + micro * 0.12 + grain * 0.06);
      height[i] = Math.max(0, Math.min(1, h));

      // Dusty warm-charcoal mortar grit (blends naturally into stone instead of harsh black grid)
      const mortarR = 66 + (medium - 0.5) * 16 + (grain - 0.5) * 15;
      const mortarG = 61 + (medium - 0.5) * 14 + (grain - 0.5) * 14;
      const mortarB = 55 + (medium - 0.5) * 12 + (grain - 0.5) * 12;

      const sVar = 0.86 + medium * 0.20 + (micro - 0.5) * 0.16;
      const sr = stoneTintR[sIdx] * sVar + fleck * 0.85;
      const sg = stoneTintG[sIdx] * sVar + fleck * 0.80;
      const sb = stoneTintB[sIdx] * sVar + fleck * 0.70;

      const jointAO = 0.74 + 0.26 * smoothstep(0.0, 0.65, cornerFactor);
      cImg.data[p4] = Math.max(0, Math.min(255, Math.round((mortarR + (sr - mortarR) * stoneMask) * jointAO)));
      cImg.data[p4 + 1] = Math.max(0, Math.min(255, Math.round((mortarG + (sg - mortarG) * stoneMask) * jointAO)));
      cImg.data[p4 + 2] = Math.max(0, Math.min(255, Math.round((mortarB + (sb - mortarB) * stoneMask) * jointAO)));
      cImg.data[p4 + 3] = 255;

      // Matte weathered stone crowns (~0.68-0.84) vs gritty mortar joints (~0.88-0.96)
      const rCrown = stoneRoughBase[sIdx] + (micro - 0.5) * 0.14;
      const rJoint = 0.91 + (grain - 0.5) * 0.06;
      roughArr[i] = Math.max(0.58, Math.min(0.96, rJoint + (rCrown - rJoint) * stoneMask));
    }
  }
  cCtx.putImageData(cImg, 0, 0);

  // Pack Normal XY (RG), Roughness (B), Height/AO (A) into one linear 512x512 map
  const dataCanvas = document.createElement('canvas');
  dataCanvas.width = dataCanvas.height = size;
  const dCtx = dataCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(size, size);
  const strength = 2.0;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const i = y * size + x;
      const p4 = i * 4;
      const hL = height[y * size + xm];
      const hR = height[y * size + xp];
      const hD = height[ym * size + x]; // smaller canvas y = larger UV v = uphill (+B)
      const hU = height[yp * size + x]; // larger canvas y = smaller UV v = downhill (-B)
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      dImg.data[p4] = Math.max(0, Math.min(255, Math.round((dx * invLen * 0.5 + 0.5) * 255)));
      dImg.data[p4 + 1] = Math.max(0, Math.min(255, Math.round((dy * invLen * 0.5 + 0.5) * 255)));
      dImg.data[p4 + 2] = Math.max(0, Math.min(255, Math.round(roughArr[i] * 255)));
      dImg.data[p4 + 3] = Math.max(0, Math.min(255, Math.round(height[i] * 255)));
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  // Tileable 256x256 pre-baked wetness noise map (replaces ~100 sin/fract noise ops per fragment)
  const wSize = 256;
  const wetCanvas = document.createElement('canvas');
  wetCanvas.width = wetCanvas.height = wSize;
  const wCtx = wetCanvas.getContext('2d')!;
  const wImg = wCtx.createImageData(wSize, wSize);
  for (let y = 0; y < wSize; y++) {
    const v = y / wSize;
    for (let x = 0; x < wSize; x++) {
      const u = x / wSize;
      const p4 = (y * wSize + x) * 4;
      const nBasin = tileableFBM(u, v, 3, 4, 3101);
      const nWarp = tileableFBM(u, v, 4, 3, 3209);
      const nFine = tileableFBM(u, v, 10, 3, 3313);
      const nPatch = tileableFBM(u, v, 5, 3, 3407);
      wImg.data[p4] = Math.round(nBasin * 255);
      wImg.data[p4 + 1] = Math.round(nWarp * 255);
      wImg.data[p4 + 2] = Math.round(nFine * 255);
      wImg.data[p4 + 3] = Math.round(nPatch * 255);
    }
  }
  wCtx.putImageData(wImg, 0, 0);

  const cobbleColor = new THREE.CanvasTexture(colorCanvas);
  cobbleColor.colorSpace = THREE.SRGBColorSpace;
  cobbleColor.wrapS = cobbleColor.wrapT = THREE.RepeatWrapping;
  cobbleColor.anisotropy = maxAniso;
  cobbleColor.generateMipmaps = true;
  cobbleColor.minFilter = THREE.LinearMipmapLinearFilter;
  cobbleColor.magFilter = THREE.LinearFilter;

  const cobbleData = new THREE.CanvasTexture(dataCanvas);
  cobbleData.wrapS = cobbleData.wrapT = THREE.RepeatWrapping;
  cobbleData.anisotropy = maxAniso;
  cobbleData.generateMipmaps = true;
  cobbleData.minFilter = THREE.LinearMipmapLinearFilter;
  cobbleData.magFilter = THREE.LinearFilter;

  const wetNoise = new THREE.CanvasTexture(wetCanvas);
  wetNoise.wrapS = wetNoise.wrapT = THREE.RepeatWrapping;
  wetNoise.anisotropy = Math.min(2, maxAniso);
  wetNoise.generateMipmaps = true;
  wetNoise.minFilter = THREE.LinearMipmapLinearFilter;
  wetNoise.magFilter = THREE.LinearFilter;

  return {
    cobbleColor,
    cobbleData,
    wetNoise,
    dispose: () => {
      cobbleColor.dispose();
      cobbleData.dispose();
      wetNoise.dispose();
    },
  };
}

let coastalFogPatched = false;

export function applyCoastalFogPatch(): void {
  if (coastalFogPatched) return;
  coastalFogPatched = true;

  THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
#endif`;
  THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldPos = vec3(
    dot( viewMatrix[ 0 ].xyz, mvPosition.xyz ),
    dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ),
    dot( viewMatrix[ 2 ].xyz, mvPosition.xyz )
  ) + cameraPosition;
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    vec3 fogRay = vFogWorldPos - cameraPosition;
    float fogDist = length( fogRay );
    float effDist = max( 0.0, fogDist - 12.0 );
    float hCam = clamp( cameraPosition.y + 31.4, -8.0, 140.0 );
    float ky = 0.028 * fogRay.y;
    float hInt = abs( ky ) > 0.002 ? ( 1.0 - exp( -ky ) ) / ky : ( 1.0 - 0.5 * ky + ky * ky * 0.166667 );
    float layerW = clamp( exp( -0.028 * hCam ) * hInt, 0.14, 1.35 );
    float opticalDepth = effDist * fogDensity * layerW;
    float fogFactor = 1.0 - exp( -opticalDepth );
    vec3 fogDir = fogRay / max( fogDist, 0.0001 );
    float fogSun = max( dot( fogDir, normalize( vec3( 0.79, 0.22, -0.37 ) ) ), 0.0 );
    vec3 coastalFogCol = fogColor
      + vec3( 0.24, 0.12, 0.03 ) * pow( fogSun, 4.0 )
      + vec3( 0.18, 0.11, 0.04 ) * pow( fogSun, 20.0 );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    vec3 coastalFogCol = fogColor;
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, coastalFogCol, clamp( fogFactor, 0.0, 1.0 ) );
#endif`;
}

export interface LaundryItem {
  cloth: VerletCloth;
  geo: THREE.PlaneGeometry;
  side: number;
  phase: number;
}

export interface StepSitter {
  mesh: THREE.Group;
  baseYaw: number;
  phase: number;
  hairCards: HairCardItem[];
}

export interface EnvironmentHandle {
  skyDome: THREE.Mesh;
  skyMat: THREE.ShaderMaterial;
  roadReflector: Reflector;
  oceanMat: THREE.ShaderMaterial;
  sunLight: THREE.DirectionalLight;
  laundryLines: LaundryItem[][];
  stepSitters: StepSitter[];
  contactShadowTex: THREE.CanvasTexture;
  addGroundContactShadow: AddGroundContactShadowFn;
  envRT: THREE.WebGLRenderTarget;
  update: (t: number) => void;
}

export function buildEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  assets: LoadedAssets,
): EnvironmentHandle {
  const {
    scannedAsphalt,
    scannedStucco,
    scannedConcrete,
    scannedWood,
    scannedFleece,
    scannedDenim,
    hdrEnvTex,
    gltfTrashCan,
    gltfTrashbag,
    gltfPlasticCrate,
    gltfWoodenCrate,
    gltfPottedPlant04,
    gltfCalathea,
    gltfPlanterPot,
    gltfUtilityBox,
    gltfPowerBox,
    gltfManholeCover,
  } = assets;
  const maxAniso = Math.min(assets.maxAniso || 1, 4);

  // Sky Dome
  const skyGeo = new THREE.SphereGeometry(1500, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: SUN_DIR.clone() },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos - cameraPosition);
        float h = clamp(dir.y, -0.2, 1.0);
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);

        vec3 zenithCol = vec3(0.16, 0.33, 0.60);
        vec3 midCol = vec3(0.54, 0.67, 0.80);
        vec3 horizonCol = vec3(0.815, 0.571, 0.371);
        vec3 groundCol = vec3(0.35, 0.29, 0.26);

        vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.25, max(h, 0.0)));
        col = mix(col, zenithCol, smoothstep(0.20, 0.78, max(h, 0.0)));
        if (h < 0.0) {
          col = mix(horizonCol, groundCol, smoothstep(0.0, -0.2, h));
        }

        float horizonBand = 1.0 - smoothstep(0.0, 0.35, abs(h));
        col += vec3(0.24, 0.12, 0.03) * pow(sunDot, 4.0) * (0.85 + 0.30 * horizonBand);
        col += vec3(0.18, 0.11, 0.04) * pow(sunDot, 20.0);
        col += vec3(1.0, 0.88, 0.68) * pow(sunDot, 48.0) * 0.55;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9985, 0.9997, sunDot) * 2.2;

        if (dir.y > 0.04) {
          vec2 cuv = dir.xz / (dir.y + 0.18) * 1.4 + vec2(uTime * 0.002, 0.0);
          float cl = fbm(cuv * 1.2);
          float cloudMask = smoothstep(0.52, 0.78, cl) * smoothstep(0.04, 0.22, dir.y);
          vec3 cloudCol = mix(vec3(0.90, 0.86, 0.84), vec3(1.0, 0.80, 0.60), pow(sunDot, 2.0));
          col = mix(col, cloudCol, cloudMask * 0.42);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.visible = true;
  scene.add(skyDome);

  // PMREM HDRI (Victoria Road, Cape Town sunset)
  hdrEnvTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(hdrEnvTex);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.46;
  scene.environmentRotation = new THREE.Euler(0, -1.07, 0);
  scene.background = null;
  pmrem.dispose();

  // Lights
  const hemiLight = new THREE.HemisphereLight('#9ac3ed', '#966d56', 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#ffc37a', 3.7);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.radius = 2.15;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 160;
  const shSize = 24;
  sunLight.shadow.camera.left = -shSize;
  sunLight.shadow.camera.right = shSize;
  sunLight.shadow.camera.top = shSize;
  sunLight.shadow.camera.bottom = -shSize;
  sunLight.shadow.bias = -0.00032;
  sunLight.shadow.normalBias = 0.016;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const bounceLight = new THREE.DirectionalLight('#ef9e70', 0.72);
  bounceLight.position.set(-1, 0.22, 0.25);
  scene.add(bounceLight);

  const harborFill = new THREE.DirectionalLight('#b6cade', 0.36);
  harborFill.position.set(0.15, 0.35, -1);
  scene.add(harborFill);

  // ---------------------------------------------------------------------------
  // Phase 15: Authentic Bo-Kaap Road Micro-Relief & Feathered Wet Puddles
  // ---------------------------------------------------------------------------
  const asphaltPBR = createAsphaltPBR(2, 34, maxAniso);
  const roadMaps = createBoKaapRoadMaps(maxAniso);
  const roadGeo = new THREE.PlaneGeometry(ROAD_W, HILL_SURFACE_LEN, 1, 1);
  roadGeo.rotateX(-Math.PI / 2);

  const roadMat = new THREE.MeshStandardMaterial({
    map: scannedAsphalt.map,
    roughnessMap: scannedAsphalt.roughnessMap,
    normalMap: scannedAsphalt.normalMap,
    aoMap: scannedAsphalt.aoMap,
    aoMapIntensity: 0.68,
    color: new THREE.Color('#6a6c70'),
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.80,
    metalness: 0.02,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  roadMat.customProgramCacheKey = () => 'bokaap-road-p15-v1';

  const uRoadTime = { value: 0 };
  const slopeSin = Math.sin(SLOPE_ANGLE);
  const slopeCos = Math.cos(SLOPE_ANGLE);

  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailMap = { value: asphaltPBR.detailMap };
    shader.uniforms.uCobbleColor = { value: roadMaps.cobbleColor };
    shader.uniforms.uCobbleData = { value: roadMaps.cobbleData };
    shader.uniforms.uWetNoiseMap = { value: roadMaps.wetNoise };
    shader.uniforms.uRoadTime = uRoadTime;
    shader.uniforms.uRoadHalfW = { value: ROAD_W * 0.5 };
    shader.uniforms.uSlopeSin = { value: slopeSin };
    shader.uniforms.uSlopeCos = { value: slopeCos };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vRoadWorldPos;\nvarying vec2 vRoadUv;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoadUv = uv;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDetailMap;
uniform sampler2D uCobbleColor;
uniform sampler2D uCobbleData;
uniform sampler2D uWetNoiseMap;
uniform float uRoadTime;
uniform float uRoadHalfW;
uniform float uSlopeSin;
uniform float uSlopeCos;
varying vec3 vRoadWorldPos;
varying vec2 vRoadUv;

${ROAD_WETNESS_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Tile ~1.50m across x 1.38m along street -> legible Cape Town setts (~0.25m x 0.17m) with zero moire
vec2 cobbleUv = vec2(vRoadWorldPos.x * 0.667, -vRoadWorldPos.z * 0.725);
vec3 cobbleAlbedo = texture2D(uCobbleColor, cobbleUv).rgb;
vec4 cobbleData = texture2D(uCobbleData, cobbleUv);
vec4 detailSample = texture2D(uDetailMap, vRoadUv * vec2(8.5, 118.0));

RoadWetState ws = evalRoadWetness(vRoadWorldPos.xz, cobbleData.a, uWetNoiseMap, uRoadHalfW);

float roadCamDist = length(cameraPosition - vRoadWorldPos);
// Smoothly blend discrete cobble joints into weathered coarse stone grain in the far distance
float cobbleVis = 1.0 - smoothstep(26.0, 88.0, roadCamDist);
// Subtle worn longitudinal tire-track wear & occasional weathered asphalt patch breakup
float cobbleWeight = mix(0.28, 0.68, cobbleVis) * (1.0 - ws.tireWear * 0.28 - smoothstep(0.45, 0.78, ws.macroPatch) * 0.42);

// Base scanned CC0 asphalt tinted slightly warm-neutral to break up uniform dark blue shadow slab
vec3 tarmacCol = diffuseColor.rgb * (0.94 + (detailSample.r - 0.5) * 0.34);
tarmacCol *= (0.86 + ws.macroPatch * 0.26);
// Subtle warm-grey mineral aggregate speckling visible in shadow
float speck = smoothstep(0.56, 0.92, detailSample.r);
tarmacCol += vec3(0.024, 0.021, 0.017) * speck * (0.55 + 0.45 * cobbleVis);

// Blend granite cobblestones + mortar AO darkening (stronger near foreground & shoulders)
float jointAO = mix(0.72, 1.0, smoothstep(0.02, 0.48, cobbleData.a));
vec3 stoneCol = cobbleAlbedo * (0.92 + (detailSample.r - 0.5) * 0.18) * mix(0.90, 1.0, jointAO);
vec3 dryRoad = mix(tarmacCol, stoneCol, cobbleWeight);

// Subtle worn longitudinal tire-track shading + damp darkened curb-edge gutter runoff (0.4-0.78m)
dryRoad *= (1.0 - ws.tireWear * 0.08);
dryRoad *= mix(1.0, 0.62, ws.gutterMask);
// Crevice grime/moss right against both curbs grounding curbs cleanly into the street
dryRoad = mix(dryRoad, dryRoad * vec3(0.56, 0.58, 0.54), ws.curbCrevice * 0.72);

// Multi-zone wet-stone darkening: dry -> damp (~0.76x) -> wet halo (~0.55x) -> deep standing core (~0.42x)
float wetDarken = mix(1.0, 0.76, ws.dampZone);
wetDarken = mix(wetDarken, 0.55, ws.shallowWater);
wetDarken = mix(wetDarken, 0.44, ws.coreWater);
diffuseColor.rgb = dryRoad * wetDarken;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
// Roughness breakup: stone crowns vs pitted joints, tire tracks (0.42-0.52), crown/shoulders (0.68-0.82)
float dryRough = mix(0.76, 0.68, ws.tireWear * 0.15);
dryRough = mix(dryRough, 0.62 + cobbleData.b * 0.30, mix(0.30, 0.85, cobbleVis));
dryRough += (detailSample.g - 0.5) * 0.11;
// Longitudinal tire-track wear polish (~0.42-0.52)
float tireRough = mix(0.52, 0.42, clamp(ws.macroPatch * 0.6 + (1.0 - cobbleData.b) * 0.5, 0.0, 1.0));
dryRough = mix(dryRough, tireRough, ws.tireWear * 0.88);
// Wet curb gutters & multi-zone puddle roughness transitions
float effRough = mix(dryRough, clamp(dryRough * 0.64, 0.36, 0.56), ws.gutterDamp * 0.72);
effRough = mix(effRough, 0.38 + (1.0 - ws.macroPatch) * 0.10, ws.dampZone * 0.78);
effRough = mix(effRough, mix(0.34, 0.22, ws.shallowWater), ws.shallowWater);
// Core standing water: mirror-smooth 0.03-0.06
effRough = mix(effRough, mix(0.06, 0.03, ws.coreWater), ws.coreWater);
roughnessFactor = clamp(effRough, 0.03, 0.94);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
// World-space sloped road basis (T=+X right, B=uphill along slope, N=road up normal)
vec3 roadT = vec3(1.0, 0.0, 0.0);
vec3 roadB = vec3(0.0, uSlopeSin, uSlopeCos);
vec3 roadN = vec3(0.0, uSlopeCos, -uSlopeSin);

// Decode cobble tangent-space normal & blend cleanly with distance fade to prevent moire
vec2 cNormXY = (cobbleData.rg * 2.0 - 1.0) * mix(0.20, 0.68, cobbleVis) * (1.0 - smoothstep(0.48, 0.80, ws.macroPatch) * 0.38);
// Fine asphalt grit normal perturbation from detailSample
vec2 gritXY = vec2(detailSample.r - 0.5, detailSample.g - 0.5) * mix(0.06, 0.20, cobbleVis);
vec2 dryXY = cNormXY + gritXY;

// Attenuate stone relief progressively: dry (1.0) -> shallow film (stone pokes partially!) -> core water (mirror-flat)
float bumpKeep = mix(1.0, 0.44, ws.shallowWater);
bumpKeep = mix(bumpKeep, 0.05, ws.coreWater);
vec2 finalRoadXY = dryXY * bumpKeep;

// Subtle deterministic wind micro-ripples on core standing water (matches roadReflector!)
if (ws.coreWater > 0.02) {
  vec2 wRip = evalWaterRippleNormal(vRoadWorldPos.xz, uRoadTime, roadCamDist);
  finalRoadXY += wRip * ws.coreWater * 0.85;
}

vec3 worldPerturbN = normalize(roadN + roadT * finalRoadXY.x + roadB * finalRoadXY.y);
normal = normalize((viewMatrix * vec4(worldPerturbN, 0.0)).xyz);`,
      );
  };

  // Ensure procedural road textures are always cleanly disposed with roadMat
  const origRoadDispose = roadMat.dispose.bind(roadMat);
  roadMat.dispose = () => {
    roadMaps.dispose();
    origRoadDispose();
  };

  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.position.set(0, roadY(HILL_MID_Z), HILL_MID_Z);
  roadMesh.rotation.x = -SLOPE_ANGLE;
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const puddleReflectorGeo = new THREE.PlaneGeometry(ROAD_W, HILL_SURFACE_LEN);
  const puddleShader = {
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uCobbleData: { value: roadMaps.cobbleData },
      uWetNoiseMap: { value: roadMaps.wetNoise },
      uRoadHalfW: { value: ROAD_W * 0.5 },
      uTime: { value: 0 },
      uSlopeSin: { value: slopeSin },
      uSlopeCos: { value: slopeCos },
    },
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 vUvRefl;
      varying vec3 vWorldPos;
      void main() {
        vUvRefl = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform sampler2D uCobbleData;
      uniform sampler2D uWetNoiseMap;
      uniform float uRoadHalfW;
      uniform float uTime;
      uniform float uSlopeSin;
      uniform float uSlopeCos;
      varying vec4 vUvRefl;
      varying vec3 vWorldPos;

      ${ROAD_WETNESS_GLSL}

      void main() {
        vec2 cobbleUv = vec2(vWorldPos.x * 0.667, -vWorldPos.z * 0.725);
        vec4 cobbleData = texture2D(uCobbleData, cobbleUv);
        RoadWetState ws = evalRoadWetness(vWorldPos.xz, cobbleData.a, uWetNoiseMap, uRoadHalfW);

        // Quick skip on completely dry road stone
        float activeFilm = max(ws.coreWater, max(ws.shallowWater * 0.85, ws.gutterMask * 0.32));
        if (activeFilm < 0.008) discard;

        float camDist = length(cameraPosition - vWorldPos);
        float cobbleVis = 1.0 - smoothstep(26.0, 88.0, camDist);

        // Deterministic low-frequency wind micro-ripples on standing water
        vec2 ripN = evalWaterRippleNormal(vWorldPos.xz, uTime, camDist);
        // Cobble micro-relief pokes through shallow transition halo, flattens cleanly with wind ripples in core
        vec2 stoneN = (cobbleData.rg * 2.0 - 1.0) * mix(0.14, 0.50, cobbleVis);
        vec2 surfN = mix(stoneN * 0.52, ripN * 1.15, smoothstep(0.12, 0.82, ws.coreWater));

        float distBlur = smoothstep(5.0, 56.0, camDist);
        vec2 distort = surfN * mix(0.011, 0.0085 + distBlur * 0.007, ws.coreWater);
        vec4 projUv = vUvRefl;
        projUv.xy += distort * projUv.w;
        vec3 refl = texture2DProj(tDiffuse, projUv).rgb;

        // Soft highlight clamp so reflected bright sky/clouds never blow out into a white sticker disc
        vec3 softRefl = refl / (1.0 + max(vec3(0.0), refl - 0.92) * 0.85);

        // Perturbed world-space water normal for realistic Schlick Fresnel
        vec3 roadT = vec3(1.0, 0.0, 0.0);
        vec3 roadB = vec3(0.0, uSlopeSin, uSlopeCos);
        vec3 roadN = vec3(0.0, uSlopeCos, -uSlopeSin);
        vec3 waterN = normalize(roadN + roadT * surfN.x * 0.42 + roadB * surfN.y * 0.42);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(waterN, viewDir), 0.0, 1.0);

        // Water F0=0.02 Schlick Fresnel + steep look-down attenuation so no white spotlight disc under skater
        float schlick = 0.02 + 0.98 * pow(1.0 - ndotv, 4.6);
        float steepAtten = smoothstep(0.14, 0.68, 1.0 - ndotv);
        float reflPower = clamp(schlick * mix(0.55, 1.0, steepAtten) + steepAtten * 0.14, 0.02, 0.86);

        // Multi-zone layered alpha: feathered damp sheen -> shallow wet-stone halo -> mirror-smooth puddle core
        float gutterAlpha = ws.gutterMask * reflPower * 0.24;
        float shallowAlpha = ws.shallowWater * (0.04 + reflPower * 0.34);
        float coreAlpha = ws.coreWater * (0.06 + reflPower * 0.64);
        float alpha = max(gutterAlpha, max(shallowAlpha, coreAlpha));

        // Slight cool water absorption tint, stronger reflection fidelity in core water
        vec3 waterTint = mix(vec3(0.76, 0.80, 0.86), vec3(0.92, 0.94, 0.97), ws.coreWater);
        vec3 outCol = softRefl * waterTint * mix(0.55, 0.90, ws.coreWater);

        gl_FragColor = vec4(outCol, clamp(alpha, 0.0, 0.68));
      }
    `,
  };

  const roadReflector = new Reflector(puddleReflectorGeo, {
    clipBias: 0.003,
    textureWidth: 1024,
    textureHeight: 512,
    color: 0xffffff,
    shader: puddleShader,
  });
  roadReflector.rotation.order = 'YXZ';
  roadReflector.rotation.x = -Math.PI / 2 - SLOPE_ANGLE;
  roadReflector.position.set(0, roadY(HILL_MID_Z) + 0.002, HILL_MID_Z);
  const reflMat = roadReflector.material as THREE.ShaderMaterial;
  reflMat.transparent = true;
  reflMat.depthWrite = false;
  reflMat.polygonOffset = true;
  reflMat.polygonOffsetFactor = -1;
  reflMat.polygonOffsetUnits = -1;
  scene.add(roadReflector);

  // Sidewalks & Curbs
  const curbPBR = clonePBRSet(scannedConcrete, 0.35, 74, maxAniso);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: scannedConcrete.map,
    roughnessMap: scannedConcrete.roughnessMap,
    normalMap: scannedConcrete.normalMap,
    aoMap: scannedConcrete.aoMap,
    aoMapIntensity: 0.55,
    color: new THREE.Color('#cfc8bd').multiplyScalar(1.42),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0,
    envMapIntensity: 0.28,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbPBR.map,
    roughnessMap: curbPBR.roughnessMap,
    normalMap: curbPBR.normalMap,
    aoMap: curbPBR.aoMap,
    aoMapIntensity: 0.55,
    color: new THREE.Color('#bab3a8').multiplyScalar(1.38),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0,
    envMapIntensity: 0.28,
  });

  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(
      new THREE.BoxGeometry(SIDEWALK_W, 0.4, HILL_SURFACE_LEN),
      sidewalkMat,
    );
    sw.position.set(
      side * (ROAD_W * 0.5 + SIDEWALK_W * 0.5),
      roadY(HILL_MID_Z) - 0.06,
      HILL_MID_Z,
    );
    sw.rotation.x = -SLOPE_ANGLE;
    sw.receiveShadow = true;
    sw.castShadow = true;
    scene.add(sw);

    const cb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, HILL_SURFACE_LEN), curbMat);
    cb.position.set(side * (ROAD_W * 0.5 + 0.12), roadY(HILL_MID_Z) + 0.04, HILL_MID_Z);
    cb.rotation.x = -SLOPE_ANGLE;
    cb.receiveShadow = true;
    cb.castShadow = true;
    scene.add(cb);
  }

  // ---------------------------------------------------------------------------
  // Phase 16: Bo-Kaap Facade Weathering, Grounding AO & Reflective Windows
  // ---------------------------------------------------------------------------
  const FACADE_WEATHER_BATCH_KEY = 'bokaap-facade-p16';

  interface StuccoPlasterMaps {
    colorMottle: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    aoMap: THREE.CanvasTexture;
    dispose: () => void;
  }

  function createStuccoPlasterMaps(maxAnisoVal: number): StuccoPlasterMaps {
    const size = 512;
    const hField = new Float32Array(size * size);
    const fineField = new Float32Array(size * size);

    // Deterministic seamless hand-troweled Cape Malay lime-plaster heightfield
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // Warp UVs subtly so trowel arcs feel swept rather than isotropic noise
        const wu = u + (tileableFBM(u + 0.13, v + 0.41, 3, 2, 101) - 0.5) * 0.08;
        const wv = v + (tileableFBM(u + 0.67, v + 0.19, 3, 2, 137) - 0.5) * 0.08;
        const broad = tileableFBM(wu, wv, 3, 3, 211);
        const trowel = tileableFBM(wu * 1.4, wv * 0.9, 6, 3, 313);
        const arcWave = Math.sin((wu * 5.0 + Math.cos(wv * Math.PI * 2.0) * 0.42 + trowel * 1.15) * Math.PI * 2.0) * 0.5 + 0.5;
        const sand = tileableFBM(u, v, 18, 2, 419);
        const grain = hash2(x, y, 521);

        // Rare subtle hairline plaster micro-craze
        const crackNoise = Math.abs(tileableFBM(wu + 0.23, wv + 0.71, 4, 3, 607) - 0.5);
        const hairline = crackNoise < 0.009 ? (0.009 - crackNoise) / 0.009 : 0.0;

        const h =
          broad * 0.36 +
          trowel * 0.28 +
          arcWave * 0.16 +
          sand * 0.16 +
          grain * 0.04 -
          hairline * 0.28;
        hField[y * size + x] = h;
        fineField[y * size + x] = sand * 0.6 + grain * 0.4;
      }
    }

    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const colCtx = colCanvas.getContext('2d')!;
    const colImg = colCtx.createImageData(size, size);

    const nrmCanvas = document.createElement('canvas');
    nrmCanvas.width = size;
    nrmCanvas.height = size;
    const nrmCtx = nrmCanvas.getContext('2d')!;
    const nrmImg = nrmCtx.createImageData(size, size);

    const rghCanvas = document.createElement('canvas');
    rghCanvas.width = size;
    rghCanvas.height = size;
    const rghCtx = rghCanvas.getContext('2d')!;
    const rghImg = rghCtx.createImageData(size, size);

    const aoCanvas = document.createElement('canvas');
    aoCanvas.width = size;
    aoCanvas.height = size;
    const aoCtx = aoCanvas.getContext('2d')!;
    const aoImg = aoCtx.createImageData(size, size);

    const normalStrength = 3.2;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) & (size - 1);
      const yp = (y + 1) & (size - 1);
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) & (size - 1);
        const xp = (x + 1) & (size - 1);
        const u = x / size;
        const idx = y * size + x;
        const pi = idx * 4;

        const h = hField[idx];
        const f = fineField[idx];
        const hx = hField[y * size + xp] - hField[y * size + xm];
        const hy = hField[yp * size + x] - hField[ym * size + x];

        // Normal map (tangent space, linear)
        const nx = -hx * normalStrength;
        const ny = hy * normalStrength;
        const nz = 1.0;
        const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nrmImg.data[pi] = Math.max(0, Math.min(255, Math.round((nx * invLen * 0.5 + 0.5) * 255)));
        nrmImg.data[pi + 1] = Math.max(0, Math.min(255, Math.round((ny * invLen * 0.5 + 0.5) * 255)));
        nrmImg.data[pi + 2] = Math.max(0, Math.min(255, Math.round((nz * invLen * 0.5 + 0.5) * 255)));
        nrmImg.data[pi + 3] = 255;

        // Tonal mottling: centered near 0.94 with ±8-10% lime-wash luminance breakup
        // Preserves exact vivid Bo-Kaap palette hues while eliminating flat CG surfaces
        const macroWash = tileableFBM(u, v, 2, 3, 733);
        const chalkSpot = tileableFBM(u + 0.43, v + 0.17, 5, 2, 857);
        const pore = f < 0.24 ? (0.24 - f) * 0.18 : 0.0;
        const luma = Math.max(
          0.80,
          Math.min(1.0, 0.93 + (macroWash - 0.5) * 0.16 + (h - 0.5) * 0.11 + (chalkSpot - 0.5) * 0.06 - pore),
        );
        // Very slight warm lime ridge vs cooler dusty hollow shift
        const warmth = (chalkSpot - 0.5) * 0.032 + (h - 0.5) * 0.018;
        colImg.data[pi] = Math.max(0, Math.min(255, Math.round((luma + warmth) * 255)));
        colImg.data[pi + 1] = Math.max(0, Math.min(255, Math.round((luma + warmth * 0.35) * 255)));
        colImg.data[pi + 2] = Math.max(0, Math.min(255, Math.round((luma - warmth * 0.65) * 255)));
        colImg.data[pi + 3] = 255;

        // Roughness strictly in 0.72 - 0.92 range (184 - 235)
        const rVal = Math.max(0.72, Math.min(0.92, 0.83 - (h - 0.5) * 0.16 + (f - 0.5) * 0.09 + pore * 0.25));
        const rByte = Math.round(rVal * 255);
        rghImg.data[pi] = rByte;
        rghImg.data[pi + 1] = rByte;
        rghImg.data[pi + 2] = rByte;
        rghImg.data[pi + 3] = 255;

        // Subtle cavity AO (0.82 - 1.0)
        const aoVal = Math.max(0.82, Math.min(1.0, 0.93 + (h - 0.48) * 0.22 - pore * 0.35));
        const aoByte = Math.round(aoVal * 255);
        aoImg.data[pi] = aoByte;
        aoImg.data[pi + 1] = aoByte;
        aoImg.data[pi + 2] = aoByte;
        aoImg.data[pi + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    nrmCtx.putImageData(nrmImg, 0, 0);
    rghCtx.putImageData(rghImg, 0, 0);
    aoCtx.putImageData(aoImg, 0, 0);

    const makeTex = (canvas: HTMLCanvasElement, isSrgb: boolean) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = Math.min(8, maxAnisoVal);
      tex.needsUpdate = true;
      return tex;
    };

    const colorMottle = makeTex(colCanvas, true);
    const normalMap = makeTex(nrmCanvas, false);
    const roughnessMap = makeTex(rghCanvas, false);
    const aoMap = makeTex(aoCanvas, false);

    return {
      colorMottle,
      normalMap,
      roughnessMap,
      aoMap,
      dispose: () => {
        colorMottle.dispose();
        normalMap.dispose();
        roughnessMap.dispose();
        aoMap.dispose();
      },
    };
  }

  function createWindowInteriorAtlas(maxAnisoVal: number): THREE.CanvasTexture {
    const size = 256;
    const half = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    // Base dark interior fill to prevent bleed between cells
    ctx.fillStyle = '#121820';
    ctx.fillRect(0, 0, size, size);

    // Note: Canvas y=0 is top; WebGL UV v=1 is top (flipY=true default on CanvasTexture)
    // Cell (col=0, row=0) -> UV [0..0.5, 0..0.5] -> canvas x:[0,128], y:[128,256] : Sheer white curtains over deep room
    {
      const ox = 0;
      const oy = half;
      const bg = ctx.createLinearGradient(ox, oy, ox, oy + half);
      bg.addColorStop(0, '#182028');
      bg.addColorStop(0.5, '#2b323a');
      bg.addColorStop(1, '#12171d');
      ctx.fillStyle = bg;
      ctx.fillRect(ox, oy, half, half);

      // Soft dark room gap right down the center seam
      const gap = ctx.createLinearGradient(ox + half * 0.28, oy, ox + half * 0.72, oy);
      gap.addColorStop(0, 'rgba(8,10,14,0)');
      gap.addColorStop(0.5, 'rgba(6,8,12,0.82)');
      gap.addColorStop(1, 'rgba(8,10,14,0)');
      ctx.fillStyle = gap;
      ctx.fillRect(ox, oy, half, half);

      // Subtle pleated vertical sheer linen folds (brighter at sides, darker inside room)
      for (let x = 0; x < half; x++) {
        const u = x / half;
        const sideDist = Math.abs(u - 0.5) * 2.0;
        const fold = Math.sin(u * Math.PI * 16.0 + Math.sin(u * 9.0) * 0.6) * 0.5 + 0.5;
        const alpha = (0.06 + sideDist * sideDist * 0.36) * (0.40 + fold * 0.60);
        ctx.fillStyle = `rgba(196, 189, 176, ${alpha.toFixed(3)})`;
        ctx.fillRect(ox + x, oy, 1, half);
      }
      // Strong top shadow inside recessed reveal
      const topAo = ctx.createLinearGradient(ox, oy, ox, oy + 36);
      topAo.addColorStop(0, 'rgba(6,8,12,0.84)');
      topAo.addColorStop(1, 'rgba(6,8,12,0)');
      ctx.fillStyle = topAo;
      ctx.fillRect(ox, oy, half, 36);
    }

    // Cell (col=1, row=0) -> UV [0.5..1.0, 0..0.5] -> canvas x:[128,256], y:[128,256] : Venetian blinds over dark room
    {
      const ox = half;
      const oy = half;
      const bg = ctx.createLinearGradient(ox, oy, ox, oy + half);
      bg.addColorStop(0, '#0e1319');
      bg.addColorStop(0.6, '#171e26');
      bg.addColorStop(1, '#0a0e13');
      ctx.fillStyle = bg;
      ctx.fillRect(ox, oy, half, half);

      const slatStep = 8;
      for (let y = 2; y < half; y += slatStep) {
        const depthFade = 0.62 + (1.0 - y / half) * 0.34;
        const cTop = Math.round(148 * depthFade);
        const cBot = Math.round(82 * depthFade);
        ctx.fillStyle = `rgb(${cTop}, ${Math.round(cTop * 0.96)}, ${Math.round(cTop * 0.89)})`;
        ctx.fillRect(ox + 2, oy + y, half - 4, 3);
        ctx.fillStyle = `rgb(${cBot}, ${Math.round(cBot * 0.94)}, ${Math.round(cBot * 0.86)})`;
        ctx.fillRect(ox + 2, oy + y + 3, half - 4, 1.5);
      }
      // Subtle vertical lift cords
      ctx.fillStyle = 'rgba(162,155,142,0.42)';
      ctx.fillRect(ox + 26, oy, 2, half);
      ctx.fillRect(ox + half - 28, oy, 2, half);

      const topAo = ctx.createLinearGradient(ox, oy, ox, oy + 34);
      topAo.addColorStop(0, 'rgba(5,7,10,0.82)');
      topAo.addColorStop(1, 'rgba(5,7,10,0)');
      ctx.fillStyle = topAo;
      ctx.fillRect(ox, oy, half, 34);
    }

    // Cell (col=0, row=1) -> UV [0..0.5, 0.5..1.0] -> canvas x:[0,128], y:[0,128] : Warm draped curtains
    {
      const ox = 0;
      const oy = 0;
      const bg = ctx.createLinearGradient(ox, oy, ox, oy + half);
      bg.addColorStop(0, '#14100d');
      bg.addColorStop(0.55, '#261d17');
      bg.addColorStop(1, '#0e0b09');
      ctx.fillStyle = bg;
      ctx.fillRect(ox, oy, half, half);

      // Faint warm interior room bounce hint
      const glow = ctx.createRadialGradient(ox + half * 0.52, oy + half * 0.58, 6, ox + half * 0.52, oy + half * 0.58, 44);
      glow.addColorStop(0, 'rgba(154, 112, 68, 0.30)');
      glow.addColorStop(1, 'rgba(20, 14, 10, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(ox, oy, half, half);

      // Warm taupe side drapes sweeping softly outward
      for (const side of [-1, 1]) {
        for (let x = 0; x < 42; x++) {
          const px = side < 0 ? x : half - 1 - x;
          const t = x / 42;
          const fold = Math.sin(t * Math.PI * 6.5) * 0.5 + 0.5;
          const alpha = (1.0 - t * 0.78) * (0.42 + fold * 0.44);
          ctx.fillStyle = `rgba(156, 134, 106, ${alpha.toFixed(3)})`;
          ctx.fillRect(ox + px, oy, 1, half);
        }
      }
      const topAo = ctx.createLinearGradient(ox, oy, ox, oy + 34);
      topAo.addColorStop(0, 'rgba(8,6,5,0.84)');
      topAo.addColorStop(1, 'rgba(8,6,5,0)');
      ctx.fillStyle = topAo;
      ctx.fillRect(ox, oy, half, 34);
    }

    // Cell (col=1, row=1) -> UV [0.5..1.0, 0.5..1.0] -> canvas x:[128,256], y:[0,128] : Deep cool shadowed room
    {
      const ox = half;
      const oy = 0;
      const bg = ctx.createLinearGradient(ox, oy, ox, oy + half);
      bg.addColorStop(0, '#080c12');
      bg.addColorStop(0.55, '#111b26');
      bg.addColorStop(1, '#090e14');
      ctx.fillStyle = bg;
      ctx.fillRect(ox, oy, half, half);

      // Subtle back-wall frame & ceiling light bounce for realistic glass depth
      ctx.fillStyle = 'rgba(56, 74, 96, 0.22)';
      ctx.fillRect(ox + 26, oy + 32, 34, 42);
      const bounce = ctx.createRadialGradient(ox + half * 0.62, oy + half * 0.45, 4, ox + half * 0.62, oy + half * 0.45, 50);
      bounce.addColorStop(0, 'rgba(88, 114, 138, 0.24)');
      bounce.addColorStop(1, 'rgba(10, 14, 20, 0)');
      ctx.fillStyle = bounce;
      ctx.fillRect(ox, oy, half, half);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.min(4, maxAnisoVal);
    tex.needsUpdate = true;
    return tex;
  }

  function createContactAOStripTexture(): THREE.CanvasTexture {
    const w = 64;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    // Bottom half (v in [0..0.48], canvas y in [66..128]): soft linear edge-contact AO gradient
    // v=0 (canvas y=128) is darkest seam; fades smoothly to transparent at v=0.46 (canvas y=69)
    const lin = ctx.createLinearGradient(0, h, 0, Math.round(h * 0.54));
    lin.addColorStop(0.0, 'rgba(18, 14, 12, 0.72)');
    lin.addColorStop(0.30, 'rgba(20, 16, 14, 0.40)');
    lin.addColorStop(0.70, 'rgba(22, 19, 16, 0.14)');
    lin.addColorStop(1.0, 'rgba(22, 19, 16, 0.0)');
    ctx.fillStyle = lin;
    ctx.fillRect(0, Math.round(h * 0.52), w, Math.round(h * 0.48));

    // Top half (v in [0.54..0.98], canvas y in [2..58]): soft radial pole-base AO pad
    const rad = ctx.createRadialGradient(w * 0.5, h * 0.23, 2, w * 0.5, h * 0.23, w * 0.46);
    rad.addColorStop(0.0, 'rgba(18, 15, 13, 0.68)');
    rad.addColorStop(0.45, 'rgba(20, 17, 15, 0.30)');
    rad.addColorStop(1.0, 'rgba(22, 19, 17, 0.0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, Math.round(h * 0.48));

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  // Ultra-cheap slope-relative weathering shader (zero fBm/noise ALU for SwiftShader!)
  const applyFacadeWeathering = (mat: THREE.MeshStandardMaterial) => {
    mat.userData.batchGroupKey = FACADE_WEATHER_BATCH_KEY;
    mat.customProgramCacheKey = () => FACADE_WEATHER_BATCH_KEY;
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
varying vec3 vFacadeWPos;
varying vec3 vFacadeWNorm;`,
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `vec4 facadeWp = modelMatrix * vec4(transformed, 1.0);
vFacadeWPos = facadeWp.xyz;
vFacadeWNorm = normalize(mat3(modelMatrix) * objectNormal);
#include <project_vertex>`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
varying vec3 vFacadeWPos;
varying vec3 vFacadeWNorm;`,
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `#include <map_fragment>
// Height relative to sloped Bo-Kaap sidewalk (y = z * ${SLOPE.toFixed(4)} + 0.14)
float fSwY = vFacadeWPos.z * ${SLOPE.toFixed(4)} + 0.14;
float fH = vFacadeWPos.y - fSwY;
float fVert = 1.0 - smoothstep(0.45, 0.85, abs(vFacadeWNorm.y));
// Organic horizontal height breakup with 1 cheap trig wave (no fBm)
float fSplashWave = 0.09 * sin(vFacadeWPos.z * 2.1 + vFacadeWPos.x * 0.8) + 0.04 * sin(vFacadeWPos.z * 5.3);
float fSplash = (1.0 - smoothstep(-0.02, 0.46 + fSplashWave, fH)) * fVert;
// Bottom 0.45m rain-splash grime & rising dampness at stoep/sidewalk seam
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.58, 0.54, 0.49), fSplash * 0.72);
// Subtle underside overhang AO beneath balconies, cornices, window sills & lintels
float fUnderAO = smoothstep(-0.30, -0.82, vFacadeWNorm.y);
diffuseColor.rgb *= (1.0 - fUnderAO * 0.32);
// Gentle horizontal tread dust/wear on upward-facing stoep/step surfaces
float fStepWear = smoothstep(0.68, 0.94, vFacadeWNorm.y) * (1.0 - smoothstep(0.0, 1.35, fH));
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.91, 0.89, 0.86), fStepWear * 0.42);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `#include <roughnessmap_fragment>
float fRghSwY = vFacadeWPos.z * ${SLOPE.toFixed(4)} + 0.14;
float fRghH = vFacadeWPos.y - fRghSwY;
float fRghVert = 1.0 - smoothstep(0.45, 0.85, abs(vFacadeWNorm.y));
float fRghSplash = (1.0 - smoothstep(-0.02, 0.44, fRghH)) * fRghVert;
roughnessFactor = mix(roughnessFactor, max(0.54, roughnessFactor - 0.18), fRghSplash * 0.42);`,
        );
    };
  };

  // Single merged contact-AO strip geometry (curb seams, stoep bases, eaves, balconies, pole bases)
  const aoPosArr: number[] = [];
  const aoNormArr: number[] = [];
  const aoUvArr: number[] = [];
  const aoIdxArr: number[] = [];
  let aoVertCount = 0;

  const pushAOQuad = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    p3: THREE.Vector3,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    nx = 0,
    ny = 1,
    nz = 0,
  ) => {
    aoPosArr.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
    for (let k = 0; k < 4; k++) aoNormArr.push(nx, ny, nz);
    aoUvArr.push(u0, v0, u1, v0, u1, v1, u0, v1);
    const base = aoVertCount;
    aoIdxArr.push(base, base + 1, base + 2, base, base + 2, base + 3);
    aoVertCount += 4;
  };

  // Reusable local->world strip helper for Bo-Kaap houses (eave, belt, balcony, stoep seam)
  const aoTmp0 = new THREE.Vector3();
  const aoTmp1 = new THREE.Vector3();
  const aoTmp2 = new THREE.Vector3();
  const aoTmp3 = new THREE.Vector3();
  const pushLocalAOStrip = (
    group: THREE.Object3D,
    x0: number,
    x1: number,
    yEdge: number,
    yOuter: number,
    zEdge: number,
    zOuter: number,
    alphaScale = 1.0,
  ) => {
    group.updateMatrixWorld(true);
    aoTmp0.set(x0, yEdge, zEdge).applyMatrix4(group.matrixWorld);
    aoTmp1.set(x1, yEdge, zEdge).applyMatrix4(group.matrixWorld);
    aoTmp2.set(x1, yOuter, zOuter).applyMatrix4(group.matrixWorld);
    aoTmp3.set(x0, yOuter, zOuter).applyMatrix4(group.matrixWorld);
    const vFade = 0.46 * (2.0 - Math.max(0.4, Math.min(1.0, alphaScale)));
    pushAOQuad(aoTmp0, aoTmp1, aoTmp2, aoTmp3, 0.5, 0.01, 0.5, Math.min(0.47, vFade));
  };

  // Bo-Kaap House Materials (shared 512x512 seamless stucco plaster PBR maps, repeat=(1,1) for zero cloning!)
  const woodPolePBR = clonePBRSet(scannedWood, 2, 5, maxAniso);
  const roofPBR = clonePBRSet(scannedConcrete, 3, 3, maxAniso);
  const stuccoMaps = createStuccoPlasterMaps(maxAniso);
  const interiorAtlas = createWindowInteriorAtlas(maxAniso);
  const contactAOTex = createContactAOStripTexture();

  const boKaapColors = [
    '#c2586c', '#d0973c', '#448f7d', '#816ca3', '#c2614e',
    '#3d808f', '#c97b8d', '#c49e44', '#5c8f73', '#8a78a2',
  ];
  const plasterMats = boKaapColors.map((hex) => {
    const m = new THREE.MeshStandardMaterial({
      map: stuccoMaps.colorMottle,
      roughnessMap: stuccoMaps.roughnessMap,
      normalMap: stuccoMaps.normalMap,
      aoMap: stuccoMaps.aoMap,
      aoMapIntensity: 0.55,
      color: new THREE.Color(hex).multiplyScalar(1.42),
      normalScale: new THREE.Vector2(1.32, 1.32),
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.85,
    });
    applyFacadeWeathering(m);
    return m;
  });

  const trimWhiteMat = new THREE.MeshStandardMaterial({
    map: stuccoMaps.colorMottle,
    roughnessMap: stuccoMaps.roughnessMap,
    normalMap: stuccoMaps.normalMap,
    aoMap: stuccoMaps.aoMap,
    aoMapIntensity: 0.45,
    color: new THREE.Color('#e6dfd4').multiplyScalar(1.30),
    normalScale: new THREE.Vector2(0.72, 0.72),
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.72,
  });
  applyFacadeWeathering(trimWhiteMat);

  const copingStoneMat = new THREE.MeshStandardMaterial({
    map: stuccoMaps.colorMottle,
    roughnessMap: stuccoMaps.roughnessMap,
    normalMap: stuccoMaps.normalMap,
    aoMap: stuccoMaps.aoMap,
    aoMapIntensity: 0.55,
    color: new THREE.Color('#ccc4b7').multiplyScalar(1.30),
    normalScale: new THREE.Vector2(0.92, 0.92),
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.68,
  });
  applyFacadeWeathering(copingStoneMat);

  const plinthMat = new THREE.MeshStandardMaterial({
    map: stuccoMaps.colorMottle,
    roughnessMap: stuccoMaps.roughnessMap,
    normalMap: stuccoMaps.normalMap,
    aoMap: stuccoMaps.aoMap,
    aoMapIntensity: 0.62,
    color: new THREE.Color('#8c857b').multiplyScalar(1.30),
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.72,
  });
  applyFacadeWeathering(plinthMat);

  const plinthTrimMat = new THREE.MeshStandardMaterial({
    map: stuccoMaps.colorMottle,
    roughnessMap: stuccoMaps.roughnessMap,
    normalMap: stuccoMaps.normalMap,
    aoMap: stuccoMaps.aoMap,
    aoMapIntensity: 0.62,
    color: new THREE.Color('#6f6961').multiplyScalar(1.26),
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.68,
  });
  applyFacadeWeathering(plinthTrimMat);

  const stoepTileMats = ['#99503e', '#c6bfb4', '#7a7770'].map((hex) => {
    const m = new THREE.MeshStandardMaterial({
      map: stuccoMaps.colorMottle,
      roughnessMap: stuccoMaps.roughnessMap,
      normalMap: stuccoMaps.normalMap,
      aoMap: stuccoMaps.aoMap,
      aoMapIntensity: 0.55,
      color: new THREE.Color(hex).multiplyScalar(1.32),
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.72,
    });
    applyFacadeWeathering(m);
    return m;
  });

  const roofMat = new THREE.MeshStandardMaterial({
    map: roofPBR.map,
    roughnessMap: roofPBR.roughnessMap,
    normalMap: roofPBR.normalMap,
    aoMap: roofPBR.aoMap,
    aoMapIntensity: 0.6,
    color: new THREE.Color('#b8b4ac').multiplyScalar(1.65),
    roughness: 1.0,
  });
  const doorMats = ['#6e4329', '#365c52', '#4c596b', '#874632'].map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        map: scannedWood.map,
        roughnessMap: scannedWood.roughnessMap,
        normalMap: scannedWood.normalMap,
        aoMap: scannedWood.aoMap,
        aoMapIntensity: 0.6,
        color: new THREE.Color(hex).multiplyScalar(1.65),
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 1.0,
      }),
  );
  const shutterMats = ['#35594b', '#384c5e', '#495244', '#6d4931'].map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        map: scannedWood.map,
        roughnessMap: scannedWood.roughnessMap,
        normalMap: scannedWood.normalMap,
        color: new THREE.Color(hex).multiplyScalar(1.65),
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 1.0,
      }),
  );
  const poleMat = new THREE.MeshStandardMaterial({
    map: woodPolePBR.map,
    roughnessMap: woodPolePBR.roughnessMap,
    normalMap: woodPolePBR.normalMap,
    aoMap: woodPolePBR.aoMap,
    aoMapIntensity: 0.65,
    color: new THREE.Color('#7a624e').multiplyScalar(1.55),
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 1.0,
  });

  // Reflective fanlight glass (zero transmission)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#1b2b36',
    roughness: 0.07,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.5,
  });
  // Shared reflective recessed window glass over 256x256 interior atlas (zero transmission, 1 draw call!)
  const clearReflectiveGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#2c4459',
    roughness: 0.06,
    metalness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.40,
    depthWrite: false,
    envMapIntensity: 1.85,
  });
  const windowInteriorAtlasMat = new THREE.MeshStandardMaterial({
    map: interiorAtlas,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  const warmLitTex = createWarmRoomTexture();
  const warmRoomMat = new THREE.MeshStandardMaterial({
    map: warmLitTex,
    emissiveMap: warmLitTex,
    emissive: new THREE.Color('#f0a84b'),
    emissiveIntensity: 0.72,
    roughness: 0.85,
  });
  const weatherStreakMat = new THREE.MeshBasicMaterial({
    map: createWeatherStreakTexture(),
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const cornerWearMat = new THREE.MeshStandardMaterial({
    color: '#8f8477',
    roughness: 0.95,
    transparent: true,
    opacity: 0.34,
  });
  const gutterMat = new THREE.MeshStandardMaterial({
    color: '#454a50',
    roughness: 0.58,
    metalness: 0.35,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#c49d4c',
    roughness: 0.35,
    metalness: 0.82,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#24272c',
    roughness: 0.45,
    metalness: 0.75,
  });
  const potMat = new THREE.MeshStandardMaterial({
    map: stuccoMaps.colorMottle,
    roughnessMap: stuccoMaps.roughnessMap,
    normalMap: stuccoMaps.normalMap,
    aoMap: stuccoMaps.aoMap,
    aoMapIntensity: 0.45,
    color: new THREE.Color('#c26b46'),
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1.0,
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: '#2b2017', roughness: 0.96 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: '#396f36',
    roughness: 0.58,
    side: THREE.DoubleSide,
  });
  const leafAltMat = new THREE.MeshStandardMaterial({
    color: '#4d8742',
    roughness: 0.54,
    side: THREE.DoubleSide,
  });
  const flowerMat = new THREE.MeshStandardMaterial({
    color: '#d8437f',
    roughness: 0.58,
    side: THREE.DoubleSide,
  });

  const houseRng = mulberry32(2026);
  const laundryLines: LaundryItem[][] = [];
  const laundryBatches: {
    mesh: THREE.Mesh;
    geo: THREE.BufferGeometry;
    items: { cloth: VerletCloth; offsetX: number; vertOffset: number; vertCount: number }[];
  }[] = [];
  const sharedLaundryMat = new THREE.MeshStandardMaterial({
    map: scannedFleece.map,
    normalMap: scannedFleece.normalMap,
    roughnessMap: scannedFleece.roughnessMap,
    color: '#ffffff',
    vertexColors: true,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    side: THREE.DoubleSide,
  });
  const stepSitters: StepSitter[] = [];
  const contactShadowTex = createContactShadowTexture();
  let sitterVariantCounter = 0;

  function createArchedLeafGeo(len = 0.28, width = 0.068, droop = 0.1) {
    const segs = 6;
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const w = Math.sin(Math.pow(t, 0.65) * Math.PI) * width * 0.5;
      const y = Math.sin(t * Math.PI * 0.72) * (len * 0.55) - t * t * droop;
      const z = t * len;
      pos.push(-w, y + 0.004, z, 0, y + 0.011, z, w, y + 0.004, z);
      uvs.push(0, t, 0.5, t, 1, t);
      if (i < segs) {
        const b = i * 3;
        idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }
  const archedLeafGeoA = createArchedLeafGeo(0.28, 0.072, 0.09);
  const archedLeafGeoB = createArchedLeafGeo(0.21, 0.056, 0.06);
  const terracottaPotGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.115, 0.0),
      new THREE.Vector2(0.125, 0.03),
      new THREE.Vector2(0.168, 0.24),
      new THREE.Vector2(0.195, 0.25),
      new THREE.Vector2(0.195, 0.295),
      new THREE.Vector2(0.172, 0.295),
      new THREE.Vector2(0.156, 0.255),
    ],
    16,
  );

  function createPottedPlant(scale = 1) {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(terracottaPotGeo, potMat);
    pot.scale.setScalar(scale);
    pot.castShadow = true;
    pot.receiveShadow = true;
    g.add(pot);

    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.155 * scale, 0.145 * scale, 0.025 * scale, 14),
      soilMat,
    );
    soil.position.y = 0.248 * scale;
    soil.receiveShadow = true;
    g.add(soil);

    const leafCount = 14;
    for (let i = 0; i < leafCount; i++) {
      const ring = i < 6 ? 0 : 1;
      const a = (i / leafCount) * Math.PI * 2 + houseRng() * 0.4;
      const leaf = new THREE.Mesh(
        ring === 0 ? archedLeafGeoB : archedLeafGeoA,
        i % 5 === 0 && houseRng() > 0.35 ? flowerMat : i % 2 === 0 ? leafMat : leafAltMat,
      );
      const s = scale * (ring === 0 ? 0.85 : 1.05) * (0.88 + houseRng() * 0.26);
      leaf.scale.setScalar(s);
      leaf.position.set(
        Math.sin(a) * 0.035 * scale,
        (0.25 + ring * 0.015) * scale,
        Math.cos(a) * 0.035 * scale,
      );
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = a;
      leaf.rotation.x = ring === 0 ? -0.45 - houseRng() * 0.25 : -0.1 - houseRng() * 0.22;
      leaf.castShadow = true;
      g.add(leaf);
    }
    return g;
  }

  function makeUVBox(w: number, h: number, d: number, mat: THREE.Material) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (nx > 0.5) uv.setXY(i, (z + d * 0.5) / 3.8, (y + h * 0.5) / 3.8);
      else if (ny > 0.5) uv.setXY(i, (x + w * 0.5) / 3.8, (z + d * 0.5) / 3.8);
      else uv.setXY(i, (x + w * 0.5) / 3.8, (y + h * 0.5) / 3.8);
    }
    return new THREE.Mesh(geo, mat);
  }

  function createWindowUnit(
    w = 1.0,
    h = 1.45,
    recessDepth = 0.22,
    hasShutters = true,
    shutterMatIdx = 0,
    glassVariant = 0,
  ) {
    const g = new THREE.Group();
    const jambT = 0.032;
    const jambTop = new THREE.Mesh(new THREE.BoxGeometry(w, jambT, recessDepth), trimWhiteMat);
    jambTop.position.set(0, h * 0.5 - jambT * 0.5, -recessDepth * 0.5);
    jambTop.receiveShadow = true;
    g.add(jambTop);
    const jambBot = new THREE.Mesh(new THREE.BoxGeometry(w, jambT, recessDepth), trimWhiteMat);
    jambBot.position.set(0, -h * 0.5 + jambT * 0.5, -recessDepth * 0.5);
    jambBot.receiveShadow = true;
    g.add(jambBot);
    for (const sx of [-1, 1]) {
      const jambS = new THREE.Mesh(new THREE.BoxGeometry(jambT, h, recessDepth), trimWhiteMat);
      jambS.position.set(sx * (w * 0.5 - jambT * 0.5), 0, -recessDepth * 0.5);
      jambS.receiveShadow = true;
      g.add(jambS);
    }

    // Remap non-emissive recessed interior planes into 256x256 2x2 atlas (1 draw call for all 4 styles!)
    const variant = glassVariant % 5;
    const backGeo = new THREE.PlaneGeometry(w - 0.06, h - 0.06);
    let backMat: THREE.Material = windowInteriorAtlasMat;
    if (variant === 3) {
      backMat = warmRoomMat;
    } else {
      // Cell mapping: 0 -> (1,1) deep room, 1 -> (0,0) sheer curtains, 2 -> (1,0) blinds, 4 -> (0,1) warm curtains
      const cellCol = variant === 0 || variant === 2 ? 1 : 0;
      const cellRow = variant === 0 || variant === 4 ? 1 : 0;
      const uMin = cellCol * 0.5 + 0.02;
      const uMax = cellCol * 0.5 + 0.48;
      const vMin = cellRow * 0.5 + 0.02;
      const vMax = cellRow * 0.5 + 0.48;
      const uvAttr = backGeo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(
          i,
          uMin + uvAttr.getX(i) * (uMax - uMin),
          vMin + uvAttr.getY(i) * (vMax - vMin),
        );
      }
    }
    const interiorBack = new THREE.Mesh(backGeo, backMat);
    interiorBack.position.z = -recessDepth + 0.035;
    g.add(interiorBack);

    // Every recessed window pane receives clearcoat sky/street reflections over interior depth (zero transmission)
    const glassPane = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 0.05, h - 0.05),
      clearReflectiveGlassMat,
    );
    glassPane.position.z = -recessDepth + 0.075;
    g.add(glassPane);

    const sashZ = -recessDepth + 0.095;
    for (const sx of [-1, 1]) {
      const stile = new THREE.Mesh(new THREE.BoxGeometry(0.048, h - 0.05, 0.042), trimWhiteMat);
      stile.position.set(sx * (w * 0.5 - 0.042), 0, sashZ);
      stile.castShadow = true;
      g.add(stile);
    }
    for (const sy of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w - 0.05, 0.052, 0.042), trimWhiteMat);
      rail.position.set(0, sy * (h * 0.5 - 0.042), sashZ);
      rail.castShadow = true;
      g.add(rail);
    }
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.034, h - 0.08, 0.036), trimWhiteMat);
    vBar.position.z = sashZ + 0.004;
    vBar.castShadow = true;
    g.add(vBar);
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, 0.034, 0.036), trimWhiteMat);
    hBar.position.z = sashZ + 0.004;
    hBar.castShadow = true;
    g.add(hBar);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.085, 0.22), copingStoneMat);
    sill.position.set(0, -h * 0.5 - 0.035, 0.04);
    sill.castShadow = true;
    sill.receiveShadow = true;
    g.add(sill);

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 0.09, 0.1), trimWhiteMat);
    lintel.position.set(0, h * 0.5 + 0.04, 0.025);
    lintel.castShadow = true;
    g.add(lintel);

    const streak = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.12, 0.52), weatherStreakMat);
    streak.position.set(0, -h * 0.5 - 0.34, 0.005);
    g.add(streak);

    if (hasShutters) {
      const sMat = shutterMats[shutterMatIdx % shutterMats.length];
      const shW = w * 0.38;
      const shH = h - 0.04;
      for (const s of [-1, 1]) {
        const shGrp = new THREE.Group();
        shGrp.position.set(s * (w * 0.5 + shW * 0.5 + 0.05), 0, 0.028);

        const backBoard = new THREE.Mesh(
          new THREE.BoxGeometry(shW - 0.04, shH - 0.04, 0.012),
          ironMat,
        );
        backBoard.position.z = -0.01;
        shGrp.add(backBoard);

        for (const stx of [-1, 1]) {
          const stile = new THREE.Mesh(new THREE.BoxGeometry(0.048, shH, 0.038), sMat);
          stile.position.x = stx * (shW * 0.5 - 0.024);
          stile.castShadow = true;
          shGrp.add(stile);
        }
        for (const ry of [-shH * 0.5 + 0.03, 0, shH * 0.5 - 0.03]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(shW, 0.06, 0.038), sMat);
          rail.position.y = ry;
          rail.castShadow = true;
          shGrp.add(rail);
        }
        for (let sl = 0; sl < 13; sl++) {
          const t = (sl + 0.5) / 13;
          const sy = -shH * 0.45 + t * shH * 0.9;
          if (Math.abs(sy) < 0.042) continue;
          const slat = new THREE.Mesh(new THREE.BoxGeometry(shW - 0.075, 0.054, 0.016), sMat);
          slat.position.set(0, sy, 0.004);
          slat.rotation.x = 0.52;
          slat.castShadow = true;
          shGrp.add(slat);
        }
        for (const hy of [-shH * 0.34, shH * 0.34]) {
          const hinge = new THREE.Mesh(new THREE.BoxGeometry(shW * 0.48, 0.024, 0.014), ironMat);
          hinge.position.set(-s * (shW * 0.24), hy, 0.022);
          shGrp.add(hinge);
        }
        g.add(shGrp);
      }
    }
    return g;
  }

  function makeSlopeBaseBlock(
    x0: number,
    x1: number,
    yTop: number,
    z0: number,
    z1: number,
    slopeSign: number,
    mat: THREE.Material,
    bottomClearance = -0.18,
  ) {
    const yBot0 = slopeSign * x0 * SLOPE + bottomClearance;
    const yBot1 = slopeSign * x1 * SLOPE + bottomClearance;
    const shape = new THREE.Shape();
    shape.moveTo(x0, yBot0);
    shape.lineTo(x1, yBot1);
    shape.lineTo(x1, Math.max(yTop, yBot1 + 0.04));
    shape.lineTo(x0, Math.max(yTop, yBot0 + 0.04));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
    geo.translate(0, 0, z0);
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      if (Math.abs(norm.getX(i)) > 0.5) uv.setXY(i, pz / 3.8, py / 3.8);
      else if (Math.abs(norm.getY(i)) > 0.5) uv.setXY(i, px / 3.8, pz / 3.8);
      else uv.setXY(i, px / 3.8, py / 3.8);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function createSeatedPerson(
    variantIdx = 0,
    seatWorldY = 0.45,
    footSurfYFn: ((fx: number, fz: number) => number) | null = null,
  ) {
    const g = new THREE.Group();
    const presets = [
      { shirt: '#d7cdb6', pants: '#27303d', skin: '#7a4d34', hair: '#181514', hairStyle: 'curly', posture: 'forward', yaw: -0.18, scale: 1.0, jawW: 0.96, noseW: 1.02 },
      { shirt: '#3e6a87', pants: '#342e29', skin: '#9d6847', hair: '#201916', hairStyle: 'cap', posture: 'back', yaw: 0.22, scale: 1.02, jawW: 1.04, noseW: 1.06 },
      { shirt: '#c96f3c', pants: '#222730', skin: '#583724', hair: '#171413', hairStyle: 'bun', posture: 'side', yaw: -0.32, scale: 0.97, jawW: 0.92, noseW: 0.96 },
      { shirt: '#4d7f63', pants: '#2e3f52', skin: '#b8825d', hair: '#2c1e16', hairStyle: 'beanie', posture: 'forward', yaw: 0.1, scale: 0.99, jawW: 0.98, noseW: 0.94 },
      { shirt: '#b8475d', pants: '#2a2a2e', skin: '#86543a', hair: '#1b1615', hairStyle: 'short', posture: 'back', yaw: -0.14, scale: 1.01, jawW: 1.02, noseW: 1.04 },
    ];
    const p = presets[variantIdx % presets.length];
    g.scale.setScalar(p.scale);
    g.userData.baseYaw = p.yaw;
    g.rotation.y = p.yaw;

    const shirtCol = new THREE.Color(p.shirt);
    const pantCol = new THREE.Color(p.pants);
    const shirtMat = createFlexFabricMaterial(
      scannedFleece,
      new THREE.Color(shirtCol.r * 1.16, shirtCol.g * 1.38, shirtCol.b * 1.68),
      false,
      { normalScale: 1.05 },
    );
    const pantMat = createFlexFabricMaterial(
      scannedDenim,
      new THREE.Color(pantCol.r * 2.1, pantCol.g * 1.65, pantCol.b * 1.38),
      true,
      { normalScale: 1.05 },
    );
    const skinMat = createSkinPBR(p.skin, 4200 + variantIdx * 19);
    const hairMat = new THREE.MeshStandardMaterial({ color: p.hair, roughness: 0.88 });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: variantIdx % 2 === 0 ? '#24262b' : '#5e4636',
      roughness: 0.82,
    });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#ddd8ce', roughness: 0.78 });
    const laceMat = new THREE.MeshStandardMaterial({ color: '#ece8df', roughness: 0.8 });

    const seatShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.36),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    seatShadow.rotation.x = -Math.PI / 2;
    seatShadow.position.set(0, 0.004, -0.02);
    g.add(seatShadow);

    const R_THIGH = 0.37;
    const R_SHIN = 0.39;
    const R_HIP_W = 0.098;
    const R_PELVIS_Y = 0.132;
    const legsFaceWrap = new THREE.Group();
    legsFaceWrap.rotation.y = Math.PI;
    g.add(legsFaceWrap);

    const jeansRig = createSkinnedJeans(R_THIGH, R_SHIN, R_HIP_W, R_PELVIS_Y, pantMat);
    legsFaceWrap.add(jeansRig.bones.pelvisBone);
    legsFaceWrap.add(jeansRig.bones.hipLBone);
    legsFaceWrap.add(jeansRig.bones.hipRBone);
    legsFaceWrap.add(jeansRig.mesh);
    legsFaceWrap.updateMatrixWorld(true);
    jeansRig.mesh.bind(jeansRig.skeleton);

    const legSpread = p.posture === 'forward' ? 0.125 : 0.098;
    const _rD = new THREE.Vector3();
    const _rDir = new THREE.Vector3();
    const _rBend = new THREE.Vector3();
    const _rK = new THREE.Vector3();
    const _rV = new THREE.Vector3();
    const _rX = new THREE.Vector3();
    const _rY = new THREE.Vector3();
    const _rZ = new THREE.Vector3();
    const _rMat = new THREE.Matrix4();

    for (const side of [-1, 1]) {
      const isLeft = side < 0;
      const hipB = isLeft ? jeansRig.bones.hipLBone : jeansRig.bones.hipRBone;
      const kneeB = isLeft ? jeansRig.bones.kneeLBone : jeansRig.bones.kneeRBone;

      const hipPos = new THREE.Vector3(side * legSpread, R_PELVIS_Y - 0.02, -0.02);
      const splayX = side * (p.posture === 'forward' ? 0.05 : 0.02);
      const stepStagger = p.posture === 'back' && side === 1 ? 0.05 : 0.0;
      const footInZ = -(0.32 + stepStagger);
      const footInX = side * legSpread + splayX;

      const footGx = -footInX;
      const footGz = -footInZ;
      const cosY = Math.cos(p.yaw);
      const sinY = Math.sin(p.yaw);
      const fxRot = (footGx * cosY + footGz * sinY) * p.scale;
      const fzRot = (-footGx * sinY + footGz * cosY) * p.scale;
      let targetAnkleY = -0.34;
      if (footSurfYFn) {
        const surfY = footSurfYFn(fxRot, fzRot);
        const drop = Math.max(0.24, Math.min(0.68, (seatWorldY - surfY) / p.scale));
        targetAnkleY = -drop + 0.066;
      }
      const anklePos = new THREE.Vector3(footInX, targetAnkleY, footInZ);
      const poleDir = new THREE.Vector3(splayX * 0.4, 0.28, -0.95).normalize();

      _rD.subVectors(anklePos, hipPos);
      const rawDist = _rD.length();
      const d = Math.max(0.14, Math.min(R_THIGH + R_SHIN - 0.012, rawDist));
      _rDir.copy(_rD).divideScalar(Math.max(1e-5, rawDist));
      _rBend.copy(poleDir).addScaledVector(_rDir, -poleDir.dot(_rDir)).normalize();
      const cosA = Math.max(
        -1,
        Math.min(1, (R_THIGH * R_THIGH + d * d - R_SHIN * R_SHIN) / (2 * R_THIGH * d)),
      );
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      _rK.copy(hipPos).addScaledVector(_rDir, R_THIGH * cosA).addScaledVector(_rBend, R_THIGH * sinA);

      hipB.position.copy(hipPos);
      _rV.subVectors(_rK, hipPos).normalize();
      _rY.copy(_rV).negate();
      _rZ.copy(_rBend).negate();
      _rX.crossVectors(_rY, _rZ).normalize();
      _rZ.crossVectors(_rX, _rY).normalize();
      _rMat.makeBasis(_rX, _rY, _rZ);
      hipB.quaternion.setFromRotationMatrix(_rMat);

      kneeB.position.set(0, -R_THIGH, 0);
      _rV.subVectors(anklePos, _rK).normalize();
      const shinY = _rV.clone().negate();
      const shinZ = _rBend.clone().negate().addScaledVector(shinY, _rBend.dot(shinY)).normalize();
      const shinX = new THREE.Vector3().crossVectors(shinY, shinZ).normalize();
      const qShinWorld = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(shinX, shinY, shinZ),
      );
      const qThighInv = hipB.quaternion.clone().invert();
      kneeB.quaternion.copy(qThighInv.multiply(qShinWorld));

      const kneeFlex = smoothstep(0.15, 1.85, Math.acos(Math.max(-1, Math.min(1, _rY.dot(shinY)))));
      if (jeansRig.mesh.morphTargetInfluences) {
        jeansRig.mesh.morphTargetInfluences[isLeft ? 0 : 1] = kneeFlex;
      }
      if (isLeft) pantMat.userData.uFlex.value.x = kneeFlex;
      else pantMat.userData.uFlex.value.y = kneeFlex;
      pantMat.userData.uFlex.value.z = 0.72;

      const shoeGrp = createSculptedShoeGroup(shoeMat, soleMat, laceMat, side, 0.96);
      shoeGrp.position.copy(anklePos);
      shoeGrp.rotation.y = -splayX * 1.4;
      legsFaceWrap.add(shoeGrp);

      const fShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 0.28),
        new THREE.MeshBasicMaterial({
          map: contactShadowTex,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        }),
      );
      fShadow.rotation.x = -Math.PI / 2;
      fShadow.position.set(anklePos.x, anklePos.y - 0.064, anklePos.z - 0.03);
      fShadow.rotation.z = splayX * 1.4;
      legsFaceWrap.add(fShadow);
    }

    const spine = new THREE.Group();
    spine.position.set(0, R_PELVIS_Y + 0.02, -0.02);
    if (p.posture === 'forward') spine.rotation.x = 0.22;
    else if (p.posture === 'back') spine.rotation.x = -0.14;
    else spine.rotation.set(0.1, 0.14, 0.03);
    g.add(spine);

    const torsoFaceWrap = new THREE.Group();
    torsoFaceWrap.rotation.y = Math.PI;
    spine.add(torsoFaceWrap);

    const R_UARM = 0.255;
    const R_LARM = 0.235;
    const R_SHW = 0.168;
    const R_TORSO_H = 0.44;
    const isShortSleeve = variantIdx % 2 === 0;
    const shirtRig = createSkinnedHoodie(R_UARM, R_LARM, R_SHW, R_TORSO_H, shirtMat, {
      shortSleeve: isShortSleeve,
      hasPocket: false,
    });
    torsoFaceWrap.add(shirtRig.bones.spineLowerBone);
    torsoFaceWrap.add(shirtRig.mesh);

    let bareArmL: THREE.SkinnedMesh | null = null;
    let bareArmR: THREE.SkinnedMesh | null = null;
    if (isShortSleeve) {
      bareArmL = createSkinnedBareArm(
        -1,
        R_UARM,
        R_LARM,
        R_SHW,
        R_TORSO_H * 0.84,
        R_TORSO_H * 0.42,
        skinMat,
      );
      bareArmR = createSkinnedBareArm(
        1,
        R_UARM,
        R_LARM,
        R_SHW,
        R_TORSO_H * 0.84,
        R_TORSO_H * 0.42,
        skinMat,
      );
      torsoFaceWrap.add(bareArmL);
      torsoFaceWrap.add(bareArmR);
    }

    torsoFaceWrap.updateMatrixWorld(true);
    shirtRig.mesh.bind(shirtRig.skeleton);
    if (bareArmL) bareArmL.bind(shirtRig.skeleton);
    if (bareArmR) bareArmR.bind(shirtRig.skeleton);

    for (const side of [-1, 1]) {
      const isLeft = side < 0;
      const shB = isLeft ? shirtRig.bones.shL : shirtRig.bones.shR;
      const elB = isLeft ? shirtRig.bones.elL : shirtRig.bones.elR;
      const faB = isLeft ? shirtRig.bones.faL : shirtRig.bones.faR;
      const wrB = isLeft ? shirtRig.bones.wrL : shirtRig.bones.wrR;

      if (p.posture === 'forward') {
        shB.rotation.set(0.56, side * 0.08, side * 0.12);
        elB.rotation.set(0.62, 0, 0);
        faB.rotation.y = side * 0.22;
        wrB.rotation.set(0.18, side * 0.16, 0);
      } else if (p.posture === 'back') {
        if (side === -1) {
          shB.rotation.set(-0.22, 0, -0.32);
          elB.rotation.set(0.18, 0, 0);
          wrB.rotation.set(0.55, -0.15, 0);
        } else {
          shB.rotation.set(0.48, -0.06, 0.12);
          elB.rotation.set(0.72, 0, 0);
          faB.rotation.y = 0.22;
          wrB.rotation.set(0.2, 0.14, 0);
        }
      } else {
        shB.rotation.set(0.5, side * 0.08, side * 0.12);
        elB.rotation.set(0.66, 0, 0);
        faB.rotation.y = side * 0.22;
        wrB.rotation.set(0.18, side * 0.15, 0);
      }

      const elFlex = smoothstep(0.15, 1.5, Math.abs(elB.rotation.x));
      if (shirtRig.mesh.morphTargetInfluences) {
        shirtRig.mesh.morphTargetInfluences[isLeft ? 0 : 1] = elFlex;
      }
      if (bareArmL?.morphTargetInfluences && isLeft) bareArmL.morphTargetInfluences[0] = elFlex;
      if (bareArmR?.morphTargetInfluences && !isLeft) bareArmR.morphTargetInfluences[0] = elFlex;
      if (isLeft) shirtMat.userData.uFlex.value.x = elFlex;
      else shirtMat.userData.uFlex.value.y = elFlex;

      const poseMode = p.posture === 'back' && side === -1 ? 'brace' : 'knee';
      const hand = addDetailedHand(wrB, side, skinMat, p.skin, 0.88, poseMode);
      hand.position.y = -0.004;
    }
    shirtMat.userData.uFlex.value.z = p.posture === 'forward' ? 0.35 : 0.15;

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.085, 10), skinMat);
    neck.position.set(0, 0.455, 0.005);
    spine.add(neck);

    const headGrp = new THREE.Group();
    headGrp.position.set(0, 0.565, 0.014);
    headGrp.rotation.y = p.posture === 'side' ? -0.35 : variantIdx % 2 === 0 ? 0.18 : -0.15;
    headGrp.rotation.x = p.posture === 'forward' ? -0.16 : 0.05;
    spine.add(headGrp);

    headGrp.add(
      createSculptedHeadGroup(skinMat, hairMat, p.skin, {
        dirZ: 1,
        headRadius: 0.088,
        jawWidth: p.jawW,
        noseWidth: p.noseW,
        browScale: 1.0,
      }),
    );

    if (p.hairStyle === 'curly') {
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(0.092, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
        hairMat,
      );
      crown.position.set(0, 0.018, -0.01);
      crown.rotation.x = -0.22;
      headGrp.add(crown);
    } else if (p.hairStyle === 'bun') {
      const baseHair = new THREE.Mesh(
        new THREE.SphereGeometry(0.092, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
        hairMat,
      );
      baseHair.position.set(0, 0.014, -0.01);
      baseHair.rotation.x = -0.25;
      headGrp.add(baseHair);
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), hairMat);
      bun.position.set(0, 0.018, -0.102);
      headGrp.add(bun);
    } else if (p.hairStyle === 'cap') {
      const capMat = new THREE.MeshStandardMaterial({ color: '#2b4764', roughness: 0.82 });
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.54),
        capMat,
      );
      crown.position.set(0, 0.014, 0);
      headGrp.add(crown);
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.095, 0.014, 12, 1, false, -0.7, 1.4),
        capMat,
      );
      visor.position.set(0, 0.016, 0.06);
      visor.rotation.x = 0.16;
      headGrp.add(visor);
    } else if (p.hairStyle === 'beanie') {
      const beanieMat = new THREE.MeshStandardMaterial({ color: '#2b3440', roughness: 0.92 });
      const beanie = new THREE.Mesh(
        new THREE.SphereGeometry(0.097, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
        beanieMat,
      );
      beanie.position.set(0, 0.032, -0.012);
      beanie.rotation.x = -0.34;
      headGrp.add(beanie);
    } else {
      const shortHair = new THREE.Mesh(
        new THREE.SphereGeometry(0.092, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        hairMat,
      );
      shortHair.position.set(0, 0.016, -0.01);
      shortHair.rotation.x = -0.22;
      headGrp.add(shortHair);
    }

    g.userData.hairCards = addResidentHairCards(headGrp, p.hairStyle, p.hair, variantIdx);
    return g;
  }

  interface HouseOptions {
    doorX: number;
    groundWinX: number[];
    upperWinX: number[];
    shutters: boolean;
    hasBalcony: boolean;
    hasLaundry: boolean;
    hasSitter: boolean;
  }

  function createBoKaapHouse(
    side: number,
    zCenter: number,
    width: number,
    height: number,
    depth: number,
    colorIdx: number,
    options: HouseOptions,
  ) {
    const group = new THREE.Group();
    const groundY = roadY(zCenter) + 0.14;
    const facadeX = side * (ROAD_W * 0.5 + SIDEWALK_W);

    group.position.set(facadeX + side * (depth * 0.5), groundY, zCenter);
    group.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;

    const wallMat = plasterMats[colorIdx % plasterMats.length];
    const foundationDrop = 2.0;
    const RECESS = 0.22;
    const frontZ = depth * 0.5;
    const swY = (x: number) => side * x * SLOPE;
    const upSign = side;

    const stoepW = width * (0.86 + (colorIdx % 3) * 0.03);
    const stoepD = 0.94 + (colorIdx % 3) * 0.08;
    const stoepTopMat = stoepTileMats[colorIdx % stoepTileMats.length];
    const nBays = width > 8.7 ? 3 : 2;
    const bays: { xMin: number; xMax: number; y: number }[] = [];
    for (let b = 0; b < nBays; b++) {
      const u0 = -0.5 + b / nBays;
      const u1 = -0.5 + (b + 1) / nBays;
      const xa = upSign > 0 ? stoepW * (0.5 - (b + 1) / nBays) : stoepW * u0;
      const xb = upSign > 0 ? stoepW * (0.5 - b / nBays) : stoepW * u1;
      const xMin = Math.min(xa, xb);
      const xMax = Math.max(xa, xb);
      const swMax = Math.max(swY(xMin), swY(xMax));
      bays.push({ xMin, xMax, y: swMax + 0.24 + (colorIdx % 3) * 0.05 });
    }

    const bayYAt = (x: number) => {
      for (const b of bays) {
        if (x >= b.xMin - 0.01 && x <= b.xMax + 0.01) return b.y;
      }
      return x * upSign >= 0 ? bays[0].y : bays[bays.length - 1].y;
    };
    const doorStoepY = bayYAt(options.doorX);
    const maxBayY = bays[0].y;

    const rearCore = makeUVBox(width, height + foundationDrop, depth - RECESS, wallMat);
    rearCore.position.set(0, height * 0.5 - foundationDrop * 0.5, -RECESS * 0.5);
    rearCore.castShadow = true;
    rearCore.receiveShadow = true;
    group.add(rearCore);

    const addWallSpan = (x0: number, x1: number, y0: number, y1: number) => {
      const w = x1 - x0;
      const h = y1 - y0;
      if (w <= 0.015 || h <= 0.015) return;
      const mesh = makeUVBox(w, h, RECESS, wallMat);
      mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, frontZ - RECESS * 0.5);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    const addFacadeRow = (
      yRowBot: number,
      yRowTop: number,
      openings: { x0: number; x1: number; y0: number; y1: number }[],
    ) => {
      const sorted = [...openings].sort((a, b) => a.x0 - b.x0);
      let curX = -width * 0.5;
      for (const op of sorted) {
        const ox0 = Math.max(curX, op.x0);
        const ox1 = Math.min(width * 0.5, op.x1);
        if (ox0 > curX + 0.015) addWallSpan(curX, ox0, yRowBot, yRowTop);
        if (op.y0 > yRowBot + 0.015) addWallSpan(ox0, ox1, yRowBot, op.y0);
        if (yRowTop > op.y1 + 0.015) addWallSpan(ox0, ox1, op.y1, yRowTop);
        curX = Math.max(curX, ox1);
      }
      if (width * 0.5 > curX + 0.015) addWallSpan(curX, width * 0.5, yRowBot, yRowTop);
    };

    const floor2Y = 4.08;
    const gWinBot = Math.max(doorStoepY + 0.68, maxBayY + 0.54);
    const gWinTop = Math.min(floor2Y - 0.34, gWinBot + 1.48);
    const gDoorTop = Math.min(floor2Y - 0.28, doorStoepY + 2.48);
    const gRowTop = Math.max(gWinTop + 0.1, gDoorTop + 0.08);
    const gRowBot = Math.min(doorStoepY, gWinBot - 0.2);
    const doorW = 1.02;
    const doorH = Math.min(2.12, gDoorTop - doorStoepY - 0.36);

    const gOpenings = [
      { x0: options.doorX - 0.54, x1: options.doorX + 0.54, y0: doorStoepY + 0.02, y1: gDoorTop },
    ];
    for (const wx of options.groundWinX) {
      gOpenings.push({ x0: wx - 0.525, x1: wx + 0.525, y0: gWinBot, y1: gWinTop });
    }

    const uRowTop = floor2Y + 2.24;
    const uOpenings = options.hasBalcony
      ? [{ x0: -0.7, x1: 0.7, y0: floor2Y + 0.02, y1: floor2Y + 2.18 }]
      : options.upperWinX.map((wx) => ({
          x0: wx - 0.5,
          x1: wx + 0.5,
          y0: floor2Y + 0.54,
          y1: floor2Y + 1.96,
        }));

    addWallSpan(-width * 0.5, width * 0.5, -foundationDrop, gRowBot);
    addFacadeRow(gRowBot, gRowTop, gOpenings);
    addWallSpan(-width * 0.5, width * 0.5, gRowTop, floor2Y);
    addFacadeRow(floor2Y, uRowTop, uOpenings);
    addWallSpan(-width * 0.5, width * 0.5, uRowTop, height);

    const belt = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.11, 0.05), trimWhiteMat);
    belt.position.set(0, floor2Y - 0.22, frontZ + 0.02);
    belt.castShadow = true;
    group.add(belt);

    for (const cx of [-width * 0.5 + 0.025, width * 0.5 - 0.025]) {
      const cWear = new THREE.Mesh(new THREE.BoxGeometry(0.055, height * 0.65, 0.015), cornerWearMat);
      cWear.position.set(cx, height * 0.36, frontZ + 0.004);
      group.add(cWear);
    }

    for (const b of bays) {
      group.add(makeSlopeBaseBlock(b.xMin, b.xMax, b.y + 0.06, frontZ - 0.02, frontZ + 0.035, side, plinthMat));
    }
    const leftMargin = -width * 0.5;
    const rightMargin = width * 0.5;
    if (-stoepW * 0.5 > leftMargin + 0.02) {
      group.add(makeSlopeBaseBlock(leftMargin - 0.02, -stoepW * 0.5, bayYAt(leftMargin) + 0.06, -depth * 0.5, frontZ + 0.035, side, plinthMat));
    }
    if (rightMargin > stoepW * 0.5 + 0.02) {
      group.add(makeSlopeBaseBlock(stoepW * 0.5, rightMargin + 0.02, bayYAt(rightMargin) + 0.06, -depth * 0.5, frontZ + 0.035, side, plinthMat));
    }
    group.add(makeSlopeBaseBlock(-width * 0.5 - 0.02, width * 0.5 + 0.02, -10, frontZ + 0.01, frontZ + 0.042, side, plinthTrimMat, 0.08));

    const roof = new THREE.Mesh(new THREE.BoxGeometry(width - 0.35, 0.12, depth - 0.35), roofMat);
    roof.position.y = height + 0.02;
    roof.receiveShadow = true;
    group.add(roof);

    const parapetH = 0.5 + (colorIdx % 3) * 0.09;
    const parapetFront = makeUVBox(width + 0.12, parapetH, 0.24, wallMat);
    parapetFront.position.set(0, height + parapetH * 0.5, frontZ - 0.12);
    parapetFront.castShadow = true;
    group.add(parapetFront);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.22, 0.16, depth + 0.22), trimWhiteMat);
    cornice.position.y = height - 0.06;
    cornice.castShadow = true;
    group.add(cornice);

    const coping = new THREE.Mesh(new THREE.BoxGeometry(width + 0.26, 0.1, 0.34), copingStoneMat);
    coping.position.set(0, height + parapetH + 0.05, frontZ - 0.12);
    coping.castShadow = true;
    group.add(coping);

    if (colorIdx % 3 === 1) {
      const pedW = width * 0.36;
      const ped = makeUVBox(pedW, 0.38, 0.24, wallMat);
      ped.position.set(0, height + parapetH + 0.22, frontZ - 0.12);
      ped.castShadow = true;
      group.add(ped);
      const pedCap = new THREE.Mesh(new THREE.BoxGeometry(pedW + 0.16, 0.09, 0.34), copingStoneMat);
      pedCap.position.set(0, height + parapetH + 0.44, frontZ - 0.12);
      pedCap.castShadow = true;
      group.add(pedCap);
    }

    for (const sx of [-1, 1]) {
      const sp = makeUVBox(0.22, parapetH * 0.88, depth, wallMat);
      sp.position.set(sx * (width * 0.5 - 0.11), height + parapetH * 0.44, 0);
      sp.castShadow = true;
      group.add(sp);
    }

    const gutter = new THREE.Mesh(new THREE.BoxGeometry(width + 0.14, 0.075, 0.09), gutterMat);
    gutter.position.set(0, height - 0.16, frontZ + 0.08);
    gutter.castShadow = true;
    group.add(gutter);

    const pipeX = (side === -1 ? 1 : -1) * (width * 0.5 - 0.2);
    const pipeBotY = swY(pipeX) - 0.06;
    const pipeH = height - 0.18 - pipeBotY;
    const downpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, pipeH, 8), gutterMat);
    downpipe.position.set(pipeX, pipeBotY + pipeH * 0.5, frontZ + 0.055);
    downpipe.castShadow = true;
    group.add(downpipe);
    for (const by of [1.2, 3.6, 5.8]) {
      if (by > pipeBotY + 0.3 && by < height - 0.3) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.09), ironMat);
        bracket.position.set(pipeX, by, frontZ + 0.03);
        group.add(bracket);
      }
    }

    for (let bi = 0; bi < bays.length; bi++) {
      const b = bays[bi];
      const bw = b.xMax - b.xMin;
      const bxMid = (b.xMin + b.xMax) * 0.5;
      group.add(makeSlopeBaseBlock(b.xMin, b.xMax, b.y, frontZ, frontZ + stoepD, side, plinthMat));

      const sTop = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.04, 0.075, stoepD + 0.05), stoepTopMat);
      sTop.position.set(bxMid, b.y, frontZ + stoepD * 0.5);
      sTop.receiveShadow = true;
      sTop.castShadow = true;
      group.add(sTop);

      if (bi > 0) {
        const prevY = bays[bi - 1].y;
        const riserX = upSign > 0 ? b.xMax : b.xMin;
        if (prevY - b.y > 0.04) {
          const treadCap = new THREE.Mesh(
            new THREE.BoxGeometry(0.16, 0.055, stoepD + 0.04),
            copingStoneMat,
          );
          treadCap.position.set(riserX - upSign * 0.04, (prevY + b.y) * 0.5, frontZ + stoepD * 0.5);
          group.add(treadCap);
        }
      }
    }

    const upEndX = upSign * (stoepW * 0.5 - 0.08);
    const dnEndX = -upSign * (stoepW * 0.5 - 0.08);
    const cheekH = 0.28 + (colorIdx % 2) * 0.08;
    for (const [cx, cyBase, ch] of [
      [upEndX, bays[0].y, cheekH],
      [dnEndX, bays[bays.length - 1].y, cheekH],
    ]) {
      const cheekSlope = new THREE.Shape();
      cheekSlope.moveTo(0, cyBase + 0.03);
      cheekSlope.lineTo(stoepD, cyBase + 0.03);
      cheekSlope.lineTo(stoepD, cyBase + ch * 0.65);
      cheekSlope.lineTo(0, cyBase + ch);
      cheekSlope.closePath();
      const cGeo = new THREE.ExtrudeGeometry(cheekSlope, { depth: 0.15, bevelEnabled: false });
      cGeo.rotateY(-Math.PI / 2);
      cGeo.translate(cx + 0.075, 0, frontZ);
      const cMesh = new THREE.Mesh(cGeo, wallMat);
      cMesh.castShadow = true;
      cMesh.receiveShadow = true;
      group.add(cMesh);

      const capSlope = new THREE.Shape();
      capSlope.moveTo(-0.02, cyBase + ch);
      capSlope.lineTo(stoepD + 0.02, cyBase + ch * 0.65);
      capSlope.lineTo(stoepD + 0.02, cyBase + ch * 0.65 + 0.055);
      capSlope.lineTo(-0.02, cyBase + ch + 0.055);
      capSlope.closePath();
      const capGeo = new THREE.ExtrudeGeometry(capSlope, { depth: 0.19, bevelEnabled: false });
      capGeo.rotateY(-Math.PI / 2);
      capGeo.translate(cx + 0.095, 0, frontZ);
      const cCap = new THREE.Mesh(capGeo, copingStoneMat);
      cCap.castShadow = true;
      cCap.receiveShadow = true;
      group.add(cCap);
    }

    const doorSwY = swY(options.doorX);
    const doorDrop = Math.max(0.2, doorStoepY - doorSwY);
    const nSteps = Math.max(1, Math.min(3, Math.round(doorDrop / 0.24)));
    const stepW = 1.24;
    const stepTread = 0.26;
    for (let st = 0; st < nSteps; st++) {
      const stTopY = doorStoepY - ((st + 1) / (nSteps + 0.35)) * doorDrop;
      const sz0 = frontZ + stoepD + st * stepTread;
      const sz1 = sz0 + stepTread;
      group.add(makeSlopeBaseBlock(options.doorX - stepW * 0.5, options.doorX + stepW * 0.5, stTopY, sz0, sz1, side, copingStoneMat));
      const tread = new THREE.Mesh(
        new THREE.BoxGeometry(stepW + 0.04, 0.048, stepTread + 0.02),
        copingStoneMat,
      );
      tread.position.set(options.doorX, stTopY, (sz0 + sz1) * 0.5);
      tread.receiveShadow = true;
      group.add(tread);
    }

    const stepWear = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.44), weatherStreakMat);
    stepWear.rotation.x = -Math.PI / 2;
    stepWear.position.set(options.doorX, doorStoepY + 0.042, frontZ + stoepD * 0.45);
    group.add(stepWear);

    const dMat = doorMats[colorIdx % doorMats.length];
    const doorAlcoveZ = frontZ - RECESS + 0.08;
    const doorOpenH = gDoorTop - doorStoepY;
    for (const sx of [-1, 1]) {
      const dJamb = new THREE.Mesh(new THREE.BoxGeometry(0.05, doorOpenH, RECESS), trimWhiteMat);
      dJamb.position.set(options.doorX + sx * 0.52, doorStoepY + doorOpenH * 0.5, frontZ - RECESS * 0.5);
      group.add(dJamb);
    }
    const doorLintel = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.1, 0.12), trimWhiteMat);
    doorLintel.position.set(options.doorX, gDoorTop + 0.03, frontZ + 0.02);
    doorLintel.castShadow = true;
    group.add(doorLintel);

    const doorBase = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.06), dMat);
    doorBase.position.set(options.doorX, doorStoepY + doorH * 0.5, doorAlcoveZ);
    doorBase.castShadow = true;
    group.add(doorBase);

    for (const px of [-0.23, 0.23]) {
      for (const py of [doorH * 0.28, doorH * 0.74]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.32, doorH * 0.3, 0.03), dMat);
        panel.position.set(options.doorX + px, doorStoepY + py, doorAlcoveZ + 0.032);
        panel.castShadow = true;
        group.add(panel);
      }
    }
    const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.015), brassMat);
    lockPlate.position.set(options.doorX + 0.38, doorStoepY + 1.0, doorAlcoveZ + 0.04);
    group.add(lockPlate);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.045), brassMat);
    handle.position.set(options.doorX + 0.34, doorStoepY + 1.03, doorAlcoveZ + 0.06);
    group.add(handle);

    const fanH = Math.max(0.2, doorOpenH - doorH - 0.06);
    const fanlight = new THREE.Mesh(
      new THREE.BoxGeometry(doorW, fanH, 0.04),
      colorIdx % 4 === 1 ? warmRoomMat : glassMat,
    );
    fanlight.position.set(options.doorX, doorStoepY + doorH + fanH * 0.5 + 0.02, doorAlcoveZ + 0.01);
    group.add(fanlight);
    const fanBar = new THREE.Mesh(new THREE.BoxGeometry(0.032, fanH, 0.05), trimWhiteMat);
    fanBar.position.set(options.doorX, doorStoepY + doorH + fanH * 0.5 + 0.02, doorAlcoveZ + 0.02);
    group.add(fanBar);

    for (let wi = 0; wi < options.groundWinX.length; wi++) {
      const wx = options.groundWinX[wi];
      const gVar = (colorIdx * 3 + wi * 2 + (side === 1 ? 1 : 0)) % 5;
      const win = createWindowUnit(1.05, gWinTop - gWinBot, RECESS, options.shutters, colorIdx + wi, gVar);
      win.position.set(wx, (gWinBot + gWinTop) * 0.5, frontZ);
      group.add(win);
    }

    if (options.hasBalcony) {
      const balW = Math.min(width * 0.66, 4.4);
      const balD = 1.05;
      const balSlab = new THREE.Mesh(new THREE.BoxGeometry(balW, 0.16, balD), copingStoneMat);
      balSlab.position.set(0, floor2Y - 0.12, frontZ + balD * 0.5);
      balSlab.castShadow = true;
      balSlab.receiveShadow = true;
      group.add(balSlab);

      const railH = 0.92;
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(balW, 0.045, 0.045), ironMat);
      topRail.position.set(0, floor2Y - 0.04 + railH, frontZ + balD - 0.04);
      topRail.castShadow = true;
      group.add(topRail);

      const numPosts = Math.floor(balW / 0.24);
      for (let p = 0; p <= numPosts; p++) {
        const px = -balW * 0.5 + (p / numPosts) * balW;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.025, railH, 0.025), ironMat);
        post.position.set(px, floor2Y - 0.04 + railH * 0.5, frontZ + balD - 0.04);
        post.castShadow = true;
        group.add(post);
      }
      for (const sx of [-1, 1]) {
        const sr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, balD), ironMat);
        sr.position.set(sx * (balW * 0.5 - 0.02), floor2Y - 0.04 + railH, frontZ + balD * 0.5);
        group.add(sr);
      }

      const fWin = createWindowUnit(1.38, 2.12, RECESS, false, 0, (colorIdx + 1) % 5);
      fWin.position.set(0, floor2Y + 1.1, frontZ);
      group.add(fWin);

      if (options.hasLaundry) {
        const lineGroup = new THREE.Group();
        const line = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, balW * 0.92, 6),
          ironMat,
        );
        line.rotation.z = Math.PI / 2;
        line.position.set(0, floor2Y + 1.55, frontZ + balD - 0.14);
        lineGroup.add(line);

        const garmentColors = ['#ece7dc', '#d45c4b', '#3f739a', '#ddb64d', '#cf7fa4'];
        const items: LaundryItem[] = [];
        const batchItems: { cloth: VerletCloth; offsetX: number; vertOffset: number; vertCount: number }[] = [];
        const cols = 7;
        const rows = 9;
        const vertsPerGarment = cols * rows;
        const numGarments = 4;
        const totalVerts = vertsPerGarment * numGarments;
        const mergedPos = new Float32Array(totalVerts * 3);
        const mergedUv = new Float32Array(totalVerts * 2);
        const mergedCol = new Float32Array(totalVerts * 3);
        const mergedIdx: number[] = [];

        for (let g = 0; g < numGarments; g++) {
          const gx = -balW * 0.34 + g * (balW * 0.22);
          const gCol = new THREE.Color(garmentColors[(colorIdx + g) % garmentColors.length]);
          const tinted = new THREE.Color(gCol.r * 1.18, gCol.g * 1.38, gCol.b * 1.65);
          const gw = 0.44 + (g % 2) * 0.12;
          const gh = 0.58 + (g % 3) * 0.14;
          const cGeo = new THREE.PlaneGeometry(gw, gh, cols - 1, rows - 1);
          cGeo.translate(0, -gh * 0.5, 0);
          const restFlat = new Float32Array(cGeo.attributes.position.array);
          const pinnedMask = new Uint8Array(cols * rows);
          for (let c = 0; c < cols; c++) pinnedMask[c] = 1;
          const constraints = buildClothConstraints(cols, rows, restFlat, false);
          const clothSim = new VerletCloth(restFlat, pinnedMask, constraints, 0.962);

          const vertOffset = g * vertsPerGarment;
          const uvArr = cGeo.attributes.uv.array as Float32Array;
          for (let v = 0; v < vertsPerGarment; v++) {
            mergedPos[(vertOffset + v) * 3] = restFlat[v * 3] + gx;
            mergedPos[(vertOffset + v) * 3 + 1] = restFlat[v * 3 + 1];
            mergedPos[(vertOffset + v) * 3 + 2] = restFlat[v * 3 + 2];
            mergedUv[(vertOffset + v) * 2] = uvArr[v * 2];
            mergedUv[(vertOffset + v) * 2 + 1] = uvArr[v * 2 + 1];
            mergedCol[(vertOffset + v) * 3] = tinted.r;
            mergedCol[(vertOffset + v) * 3 + 1] = tinted.g;
            mergedCol[(vertOffset + v) * 3 + 2] = tinted.b;
          }
          const idxArr = cGeo.index!.array;
          for (let k = 0; k < idxArr.length; k++) {
            mergedIdx.push(idxArr[k] + vertOffset);
          }

          for (const px of [-gw * 0.36, gw * 0.36]) {
            const pin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.042, 0.026), ironMat);
            pin.position.set(gx + px, floor2Y + 1.56, frontZ + balD - 0.14);
            lineGroup.add(pin);
          }
          items.push({ cloth: clothSim, geo: cGeo, side, phase: g * 1.4 + zCenter * 0.1 });
          batchItems.push({ cloth: clothSim, offsetX: gx, vertOffset, vertCount: vertsPerGarment });
        }

        const lineClothGeo = new THREE.BufferGeometry();
        lineClothGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
        lineClothGeo.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
        lineClothGeo.setAttribute('color', new THREE.BufferAttribute(mergedCol, 3));
        lineClothGeo.setIndex(mergedIdx);
        lineClothGeo.computeVertexNormals();
        const lineClothMesh = new THREE.Mesh(lineClothGeo, sharedLaundryMat);
        lineClothMesh.position.set(0, floor2Y + 1.55, frontZ + balD - 0.14);
        lineClothMesh.castShadow = false;
        lineClothMesh.userData.noBatch = true;
        lineClothMesh.userData.skipReflector = true;
        lineGroup.add(lineClothMesh);

        group.add(lineGroup);
        laundryLines.push(items);
        laundryBatches.push({ mesh: lineClothMesh, geo: lineClothGeo, items: batchItems });
      }
    } else {
      for (let wi = 0; wi < options.upperWinX.length; wi++) {
        const wx = options.upperWinX[wi];
        const uVar = (colorIdx * 2 + wi * 3 + 1) % 5;
        const win = createWindowUnit(1.0, 1.42, RECESS, options.shutters, colorIdx + wi + 1, uVar);
        win.position.set(wx, floor2Y + 1.25, frontZ);
        group.add(win);
      }
    }

    const numPots = 1 + Math.floor(houseRng() * 2.5);
    for (let p = 0; p < numPots; p++) {
      let pot: THREE.Group;
      const inHeroZone = zCenter < -12 && zCenter > -128;
      if (inHeroZone && (colorIdx + p) % 3 === 0) {
        pot = buildCalatheaPlanterProp(gltfPlanterPot, gltfCalathea, 1.08 + houseRng() * 0.2, maxAniso);
      } else if (inHeroZone && (colorIdx + p) % 3 === 1) {
        pot = normalizePropToGround(gltfPottedPlant04.scene, 2.25 + houseRng() * 0.35, true, 0, maxAniso);
      } else {
        pot = createPottedPlant(0.95 + houseRng() * 0.3);
      }
      const px = (p === 0 ? -stoepW * 0.34 : stoepW * 0.32) + (houseRng() - 0.5) * 0.32;
      if (Math.abs(px - options.doorX) > 0.72) {
        pot.position.set(px, bayYAt(px) + 0.038, frontZ + stoepD * 0.52);
        pot.rotation.y = houseRng() * Math.PI * 2;
        group.add(pot);
      }
    }

    if (zCenter < -18 && zCenter > -118 && colorIdx % 4 === 2) {
      const cx = (options.doorX > 0 ? -1 : 1) * Math.min(stoepW * 0.28, Math.abs(options.doorX) + 0.9);
      if (Math.abs(cx - options.doorX) > 1.05 && Math.abs(cx) < stoepW * 0.42) {
        const crate =
          colorIdx % 8 === 2
            ? normalizePropToGround(gltfPlasticCrate.scene, 0.86, true, 0, maxAniso)
            : normalizePropToGround(gltfWoodenCrate.scene, 0.72, true, 0, maxAniso);
        crate.position.set(cx, bayYAt(cx) + 0.038, frontZ + stoepD * 0.46);
        crate.rotation.y = (houseRng() - 0.5) * 0.35;
        group.add(crate);
      }
    }

    if (options.hasSitter) {
      const upBay = bays[0];
      let sx = (upBay.xMin + upBay.xMax) * 0.5;
      if (Math.abs(sx - options.doorX) < 1.1) {
        sx = upBay.xMin + (upBay.xMax - upBay.xMin) * (options.doorX > sx ? 0.22 : 0.78);
      }
      const seatTopY = bayYAt(sx) + 0.038;
      if (seatTopY - swY(sx) > 0.44) {
        const targetSwY = seatTopY - 0.44;
        const xUphill = Math.max(
          upBay.xMin + 0.32,
          Math.min(upBay.xMax - 0.32, targetSwY / (side * SLOPE)),
        );
        if (Math.abs(xUphill - options.doorX) > 0.9) sx = xUphill;
      }
      const sitterY = bayYAt(sx) + 0.038;
      const sitterZ = frontZ + stoepD - 0.13;
      const footSurfY = (fxLocal: number, fzLocal: number) => {
        const wx = sx + fxLocal;
        const wz = sitterZ + fzLocal;
        if (Math.abs(wx - options.doorX) < stepW * 0.54 && wz >= frontZ + stoepD - 0.04) {
          const stIdx = Math.floor((wz - (frontZ + stoepD)) / stepTread);
          if (stIdx >= 0 && stIdx < nSteps) {
            return doorStoepY - ((stIdx + 1) / (nSteps + 0.35)) * doorDrop + 0.024;
          }
        }
        return swY(wx);
      };
      const sitter = createSeatedPerson(sitterVariantCounter++, sitterY, footSurfY);
      sitter.position.set(sx, sitterY, sitterZ);
      group.add(sitter);
      const hcList: HairCardItem[] = sitter.userData.hairCards || [];
      // Batch all non-skinned sitter parts (including distant stoop sitter hair cards) into ~4 draw calls BEFORE tagging descendants noBatch
      batchRigidChildrenInLocalSpace(sitter, new Set(), {
        unifyShadow: true,
        collapseUntextured: true,
      });
      sitter.userData.noBatch = true;
      sitter.userData.skipReflector = true;
      sitter.traverse((o) => {
        o.userData.noBatch = true;
        o.userData.skipReflector = true;
      });
      stepSitters.push({
        mesh: sitter,
        baseYaw: sitter.userData.baseYaw || 0,
        phase: houseRng() * 6.28,
        hairCards: hcList.filter((hc) => hc.pivot.children.length > 0),
      });
    }

    // Phase 16 architectural grounding contact AO strips (eave, belt, balcony & stoep-to-sidewalk seam)
    // Only add strips for houses visible along the hill
    if (zCenter <= 24 && zCenter >= HILL_Z_END + 10) {
      // Soft crease strip under cornice/eave
      pushLocalAOStrip(group, -width * 0.5, width * 0.5, height - 0.145, height - 0.58, frontZ + 0.028, frontZ + 0.028, 0.96);
      // Soft crease strip under floor2 belt course (slightly proud of belt front face)
      pushLocalAOStrip(group, -width * 0.5, width * 0.5, floor2Y - 0.275, floor2Y - 0.62, frontZ + 0.028, frontZ + 0.028, 0.80);
      // Under-balcony slab AO crease
      if (options.hasBalcony) {
        const balW = Math.min(width * 0.66, 4.4);
        pushLocalAOStrip(group, -balW * 0.5, balW * 0.5, floor2Y - 0.20, floor2Y - 0.86, frontZ + 0.030, frontZ + 0.030, 0.98);
      }
      // Stoep-to-sidewalk base contact AO seam along the sloped curbward face
      const xL = -stoepW * 0.5;
      const xR = stoepW * 0.5;
      const ySwL = swY(xL) + 0.009;
      const ySwR = swY(xR) + 0.009;
      group.updateMatrixWorld(true);
      aoTmp0.set(xL, ySwL, frontZ + stoepD).applyMatrix4(group.matrixWorld);
      aoTmp1.set(xR, ySwR, frontZ + stoepD).applyMatrix4(group.matrixWorld);
      aoTmp2.set(xR, ySwR, frontZ + stoepD + 0.42).applyMatrix4(group.matrixWorld);
      aoTmp3.set(xL, ySwL, frontZ + stoepD + 0.42).applyMatrix4(group.matrixWorld);
      pushAOQuad(aoTmp0, aoTmp1, aoTmp2, aoTmp3, 0.5, 0.01, 0.5, 0.46);
    }

    scene.add(group);
  }

  for (const side of [-1, 1]) {
    let zCursor = 24;
    let idx = side === -1 ? 0 : 4;
    while (zCursor > HILL_Z_END + 10) {
      const w = 7.6 + houseRng() * 2.6;
      const h = 6.7 + houseRng() * 1.6;
      const d = 7.5 + houseRng() * 1.5;
      const zCenter = zCursor - w * 0.5;
      const doorX = (houseRng() > 0.5 ? -1 : 1) * (w * 0.24);
      const winSide = -doorX;
      const hasBalcony = houseRng() > 0.42;
      const hasLaundry =
        hasBalcony &&
        (Math.abs(zCenter + 36) < 12 || Math.abs(zCenter + 60) < 12 || houseRng() > 0.76);
      const hasSitter = zCenter < -10 && zCenter > -90 && houseRng() > 0.62;

      createBoKaapHouse(side, zCenter, w, h, d, idx, {
        doorX,
        groundWinX: [winSide, winSide * 0.15].filter((_, wi) => wi === 0 || w > 8.8),
        upperWinX: [-w * 0.27, w * 0.27],
        shutters: houseRng() > 0.35,
        hasBalcony,
        hasLaundry,
        hasSitter,
      });

      zCursor -= w + 0.12;
      idx += 1 + Math.floor(houseRng() * 2);
    }
  }

  // Utility poles, insulators, transformers & catenary wires
  const insulatorMat = new THREE.MeshStandardMaterial({
    color: '#e4eaee',
    roughness: 0.16,
    metalness: 0.04,
  });
  const galvSteelMat = new THREE.MeshStandardMaterial({
    color: '#9ba2a8',
    roughness: 0.42,
    metalness: 0.78,
  });
  const transformerMat = new THREE.MeshStandardMaterial({
    color: '#5c6664',
    roughness: 0.56,
    metalness: 0.32,
  });
  const wireMat = new THREE.MeshStandardMaterial({
    color: '#1a1b1d',
    roughness: 0.5,
    metalness: 0.4,
  });
  const insulatorGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.016, 0.0),
      new THREE.Vector2(0.022, 0.04),
      new THREE.Vector2(0.062, 0.055),
      new THREE.Vector2(0.026, 0.075),
      new THREE.Vector2(0.056, 0.095),
      new THREE.Vector2(0.024, 0.115),
      new THREE.Vector2(0.048, 0.135),
      new THREE.Vector2(0.022, 0.155),
      new THREE.Vector2(0.0, 0.162),
    ],
    12,
  );
  const hvWarningMat = new THREE.MeshStandardMaterial({
    map: createWarningDecalTexture(),
    roughness: 0.45,
  });

  function addPoleTransformer(poleGroup: THREE.Group, side: number, poleH: number) {
    const txGroup = new THREE.Group();
    const mountSign = -side;
    txGroup.position.set(mountSign * 0.42, poleH - 1.55, 0);

    for (const by of [-0.28, 0.28]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.12), galvSteelMat);
      bracket.position.set(-mountSign * 0.22, by, 0);
      bracket.castShadow = true;
      txGroup.add(bracket);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.014, 6, 16), galvSteelMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.set(-mountSign * 0.42, by, 0);
      txGroup.add(strap);
    }

    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.86, 16), transformerMat);
    tank.castShadow = true;
    tank.receiveShadow = true;
    txGroup.add(tank);
    const lidRim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.045, 16), transformerMat);
    lidRim.position.y = 0.44;
    txGroup.add(lidRim);

    for (const sz of [-1, 1]) {
      for (let fi = -2; fi <= 2; fi++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.62, 0.085), transformerMat);
        fin.position.set(fi * 0.075, -0.02, sz * 0.27);
        fin.castShadow = true;
        txGroup.add(fin);
      }
    }

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.012), hvWarningMat);
    plate.position.set(mountSign * 0.05, 0.06, 0.262);
    txGroup.add(plate);

    const bushingLocalTips: THREE.Vector3[] = [];
    for (const bx of [-0.11, 0.11]) {
      const bush = new THREE.Mesh(insulatorGeo, insulatorMat);
      bush.scale.set(0.85, 1.45, 0.85);
      bush.position.set(bx, 0.46, 0);
      txGroup.add(bush);
      bushingLocalTips.push(new THREE.Vector3(bx, 0.69, 0));
    }
    for (const bz of [-0.09, 0, 0.09]) {
      const lv = new THREE.Mesh(insulatorGeo, insulatorMat);
      lv.scale.set(0.6, 0.85, 0.6);
      lv.rotation.z = -mountSign * 1.15;
      lv.position.set(mountSign * 0.26, 0.26, bz);
      txGroup.add(lv);
    }

    poleGroup.add(txGroup);
    poleGroup.updateMatrixWorld(true);
    return bushingLocalTips.map((pt) => txGroup.localToWorld(pt.clone()));
  }

  interface PoleInfo {
    tipLeft: THREE.Vector3;
    tipMid: THREE.Vector3;
    tipRight: THREE.Vector3;
    z: number;
  }
  const polesLeft: PoleInfo[] = [];
  const polesRight: PoleInfo[] = [];
  const transformerJumpers: [THREE.Vector3, THREE.Vector3][] = [];

  for (let z = 22; z >= HILL_Z_END + 16; z -= 24) {
    for (const side of [-1, 1]) {
      const px = side * (ROAD_W * 0.5 + 0.65);
      const py = roadY(z) + 0.14;
      const poleH = 8.4;
      const poleGroup = new THREE.Group();
      poleGroup.position.set(px, py, z);
      poleGroup.rotation.z = (houseRng() - 0.5) * 0.025;

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, poleH, 12), poleMat);
      pole.position.y = poleH * 0.5;
      pole.castShadow = true;
      pole.receiveShadow = true;
      poleGroup.add(pole);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.07, 10), galvSteelMat);
      cap.position.y = poleH + 0.03;
      poleGroup.add(cap);

      const crossArm = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.1, 0.11), poleMat);
      crossArm.position.y = poleH - 0.35;
      crossArm.castShadow = true;
      poleGroup.add(crossArm);

      for (const sx of [-1, 1]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.68, 0.018), galvSteelMat);
        brace.position.set(sx * 0.28, poleH - 0.58, 0.065);
        brace.rotation.z = -sx * 0.72;
        poleGroup.add(brace);
      }

      for (const ix of [-0.66, 0, 0.66]) {
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.08, 6), galvSteelMat);
        pin.position.set(ix, poleH - 0.27, 0);
        poleGroup.add(pin);
        const ins = new THREE.Mesh(insulatorGeo, insulatorMat);
        ins.position.set(ix, poleH - 0.24, 0);
        poleGroup.add(ins);
      }

      for (let sy = 2.6, si = 0; sy <= 7.4; sy += 0.45, si++) {
        const stepSide = si % 2 === 0 ? -1 : 1;
        const step = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.16, 6), galvSteelMat);
        step.rotation.z = Math.PI / 2;
        step.position.set(stepSide * 0.19, sy, 0);
        poleGroup.add(step);
        const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 6), galvSteelMat);
        lip.position.set(stepSide * 0.265, sy + 0.015, 0);
        poleGroup.add(lip);
      }

      if (
        Math.abs(z + 26) < 2 ||
        Math.abs(z + 50) < 2 ||
        Math.abs(z + 74) < 2 ||
        Math.abs(z + 98) < 2
      ) {
        const boxMount = new THREE.Group();
        boxMount.rotation.y = side === -1 ? 0.45 : -0.45;
        const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.016), ironMat);
        backPlate.position.set(0, 1.72, 0.14);
        boxMount.add(backPlate);

        const jBox = normalizePropToGround(gltfPowerBox.scene, 0.72, true, 0, maxAniso);
        jBox.position.set(0, 1.54, 0.155);
        boxMount.add(jBox);
        poleGroup.add(boxMount);

        for (const by of [1.6, 1.85]) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.01, 5, 14), galvSteelMat);
          band.rotation.x = Math.PI / 2;
          band.position.y = by;
          poleGroup.add(band);
        }
        const conduit = new THREE.Mesh(
          new THREE.CylinderGeometry(0.018, 0.018, poleH - 0.55, 8),
          galvSteelMat,
        );
        conduit.position.set(-side * 0.08, (poleH - 0.55) * 0.5, 0.11);
        poleGroup.add(conduit);
      }

      scene.add(poleGroup);
      poleGroup.updateMatrixWorld(true);

      const tipLeft = poleGroup.localToWorld(new THREE.Vector3(-0.66, poleH - 0.09, 0));
      const tipMid = poleGroup.localToWorld(new THREE.Vector3(0, poleH - 0.09, 0));
      const tipRight = poleGroup.localToWorld(new THREE.Vector3(0.66, poleH - 0.09, 0));

      if ((side === 1 && Math.abs(z + 50) < 2) || (side === -1 && Math.abs(z + 98) < 2)) {
        const bTips = addPoleTransformer(poleGroup, side, poleH);
        transformerJumpers.push([bTips[0], tipLeft], [bTips[1], tipRight]);
      }

      if (side === -1) polesLeft.push({ tipLeft, tipMid, tipRight, z });
      else polesRight.push({ tipLeft, tipMid, tipRight, z });
    }
  }

  function addCatenaryWire(pA: THREE.Vector3, pB: THREE.Vector3, sag = 0.85, radius = 0.015) {
    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(pA, mid, pB);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, radius, 5, false), wireMat));
  }

  for (let i = 0; i < polesLeft.length - 1; i++) {
    addCatenaryWire(polesLeft[i].tipLeft, polesLeft[i + 1].tipLeft, 0.65);
    addCatenaryWire(polesLeft[i].tipRight, polesLeft[i + 1].tipRight, 0.72);
    addCatenaryWire(polesRight[i].tipLeft, polesRight[i + 1].tipLeft, 0.68);
    addCatenaryWire(polesRight[i].tipRight, polesRight[i + 1].tipRight, 0.75);
  }
  for (let i = 0; i < polesLeft.length; i++) {
    addCatenaryWire(polesLeft[i].tipMid, polesRight[i].tipMid, 0.95, 0.016);
    if (i + 1 < polesRight.length && i % 2 === 0) {
      addCatenaryWire(polesLeft[i].tipRight, polesRight[i + 1].tipLeft, 1.15, 0.014);
    }
  }
  for (const [bTip, cTip] of transformerJumpers) {
    addCatenaryWire(bTip, cTip, -0.18, 0.012);
  }

  // Contact shadows & CC0 street props
  const propContactShadowGeo = new THREE.PlaneGeometry(1, 1);
  const addGroundContactShadow: AddGroundContactShadowFn = (
    x,
    y,
    z,
    w,
    d,
    opacity = 0.5,
    sloped = true,
    yaw = 0,
  ) => {
    const m = new THREE.Mesh(
      propContactShadowGeo,
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    m.position.set(x, y, z);
    m.scale.set(w, d, 1);
    m.rotation.order = 'YXZ';
    m.rotation.y = yaw;
    m.rotation.x = -Math.PI / 2 - (sloped ? SLOPE_ANGLE : 0);
    scene.add(m);
    return m;
  };

  for (let z = 22; z >= HILL_Z_END + 16; z -= 24) {
    for (const side of [-1, 1]) {
      // Grounding AO pad at utility pole base (merged into single contactAOStripMesh)
      const px = side * (ROAD_W * 0.5 + 0.65);
      const py = roadY(z) + 0.148;
      const pr = 0.44;
      const dy = Math.sin(SLOPE_ANGLE) * pr;
      const dz = Math.cos(SLOPE_ANGLE) * pr;
      aoTmp0.set(px - pr, py + dy, z + dz);
      aoTmp1.set(px + pr, py + dy, z + dz);
      aoTmp2.set(px + pr, py - dy, z - dz);
      aoTmp3.set(px - pr, py - dy, z - dz);
      pushAOQuad(aoTmp0, aoTmp1, aoTmp2, aoTmp3, 0.02, 0.54, 0.98, 0.98);
    }
  }

  // Curb-to-sidewalk rear grounding AO seam along both sides of street
  for (const side of [-1, 1]) {
    const xInner = side * (ROAD_W * 0.5 + 0.24);
    const xOuter = side * (ROAD_W * 0.5 + 0.62);
    const zNear = 24;
    const zFar = HILL_Z_END;
    const yNear = roadY(zNear) + 0.146;
    const yFar = roadY(zFar) + 0.146;
    aoTmp0.set(xInner, yNear, zNear);
    aoTmp1.set(xInner, yFar, zFar);
    aoTmp2.set(xOuter, yFar, zFar);
    aoTmp3.set(xOuter, yNear, zNear);
    pushAOQuad(aoTmp0, aoTmp1, aoTmp2, aoTmp3, 0.5, 0.01, 0.5, 0.46);
  }

  // Build ONE single merged Contact AO strip mesh (1 draw call total, zero z-fighting)
  const contactAOGeo = new THREE.BufferGeometry();
  contactAOGeo.setAttribute('position', new THREE.Float32BufferAttribute(aoPosArr, 3));
  contactAOGeo.setAttribute('normal', new THREE.Float32BufferAttribute(aoNormArr, 3));
  contactAOGeo.setAttribute('uv', new THREE.Float32BufferAttribute(aoUvArr, 2));
  contactAOGeo.setIndex(aoIdxArr);
  const contactAOMat = new THREE.MeshBasicMaterial({
    map: contactAOTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const contactAOStripMesh = new THREE.Mesh(contactAOGeo, contactAOMat);
  contactAOStripMesh.name = 'BoKaapContactAOStrips';
  contactAOStripMesh.renderOrder = 1;
  contactAOStripMesh.castShadow = false;
  contactAOStripMesh.receiveShadow = false;
  contactAOStripMesh.matrixAutoUpdate = false;
  contactAOStripMesh.updateMatrix();
  contactAOStripMesh.userData.noBatch = true;
  contactAOStripMesh.userData.skipReflector = true;
  scene.add(contactAOStripMesh);

  const placeSidewalkProp = (obj: THREE.Object3D, side: number, xFromCurb: number, zPos: number, yaw = 0) => {
    obj.position.set(side * (ROAD_W * 0.5 + xFromCurb), roadY(zPos) + 0.14, zPos);
    obj.rotation.y = yaw;
    scene.add(obj);
    return obj;
  };

  const binSpots = [
    { side: -1, z: -15.5, rust: false, ajar: false, bag: false, yaw: 0.4 },
    { side: 1, z: -31.2, rust: true, ajar: true, bag: true, yaw: -0.6 },
    { side: 1, z: -52.8, rust: false, ajar: false, bag: true, yaw: -0.8 },
    { side: -1, z: -61.8, rust: true, ajar: true, bag: true, yaw: 0.7 },
    { side: 1, z: -77.5, rust: false, ajar: false, bag: false, yaw: -1.1 },
    { side: -1, z: -90.5, rust: false, ajar: true, bag: true, yaw: 0.3 },
    { side: 1, z: -114.0, rust: true, ajar: false, bag: false, yaw: -0.5 },
  ];
  for (const bs of binSpots) {
    const bin = buildTrashCanProp(gltfTrashCan, bs.rust, bs.ajar, 0.86, maxAniso);
    placeSidewalkProp(bin, bs.side, 0.62, bs.z, bs.yaw);
    addGroundContactShadow(bs.side * (ROAD_W * 0.5 + 0.62), roadY(bs.z) + 0.146, bs.z, 0.7, 0.7, 0.54, true);
    if (bs.bag) {
      const bag = normalizePropToGround(gltfTrashbag.scene, 0.88, true, 0, maxAniso);
      placeSidewalkProp(bag, bs.side, 1.06, bs.z - 0.4, bs.yaw + 1.2);
      addGroundContactShadow(bs.side * (ROAD_W * 0.5 + 1.06), roadY(bs.z - 0.4) + 0.146, bs.z - 0.4, 0.6, 0.6, 0.46, true);
    }
  }

  const crateSpots = [
    { side: -1, z: -53.4, type: 'plastic', stack: 2, xOff: 0.72 },
    { side: 1, z: -51.7, type: 'wooden', stack: 1, xOff: 1.18 },
    { side: -1, z: -70.4, type: 'wooden', stack: 1, xOff: 0.85 },
    { side: 1, z: -78.8, type: 'plastic', stack: 2, xOff: 0.82 },
  ];
  for (const cs of crateSpots) {
    for (let st = 0; st < cs.stack; st++) {
      const cr =
        cs.type === 'plastic'
          ? normalizePropToGround(gltfPlasticCrate.scene, 0.96, true, 0, maxAniso)
          : normalizePropToGround(gltfWoodenCrate.scene, 0.74, true, 0, maxAniso);
      cr.position.set(cs.side * (ROAD_W * 0.5 + cs.xOff), roadY(cs.z) + 0.14 + st * 0.24, cs.z);
      cr.rotation.y = (cs.side === -1 ? 0.18 : -0.15) + st * 0.22;
      scene.add(cr);
    }
    addGroundContactShadow(cs.side * (ROAD_W * 0.5 + cs.xOff), roadY(cs.z) + 0.146, cs.z, 0.8, 0.8, 0.5, true);
  }

  for (const [side, zPos] of [
    [-1, -25.2],
    [1, -50.8],
    [-1, -74.6],
    [-1, -122.6],
  ]) {
    const cab = normalizePropToGround(gltfUtilityBox.scene, 0.88, true, 0, maxAniso);
    placeSidewalkProp(cab, side, 2.08, zPos, side === -1 ? Math.PI / 2 : -Math.PI / 2);
    addGroundContactShadow(side * (ROAD_W * 0.5 + 2.08), roadY(zPos) + 0.146, zPos, 0.92, 0.74, 0.48, true);
  }

  for (const [mx, mz, ry] of [
    [-1.35, -23.5, 0.2],
    [1.45, -48.5, 1.1],
    [-1.2, -76.0, 2.4],
    [1.3, -104.0, 0.7],
  ]) {
    const mh = normalizePropToGround(gltfManholeCover.scene, 0.95, true, 0.042, maxAniso);
    mh.position.set(mx, roadY(mz) + 0.002, mz);
    mh.rotation.order = 'YXZ';
    mh.rotation.x = -SLOPE_ANGLE;
    mh.rotation.y = ry;
    scene.add(mh);
  }

  function createStreetSign(
    kind: string,
    side: number,
    zPos: number,
    yaw = 0,
    extraBlade: string | null = null,
  ) {
    const grp = new THREE.Group();
    const signPostH = extraBlade ? 2.75 : 2.45;
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.032, signPostH, 10),
      galvSteelMat,
    );
    post.position.y = signPostH * 0.5;
    post.castShadow = true;
    grp.add(post);

    const postCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.025, 10),
      galvSteelMat,
    );
    postCap.position.y = signPostH + 0.012;
    grp.add(postCap);

    const baseCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.068, 0.06, 10),
      galvSteelMat,
    );
    baseCollar.position.y = 0.03;
    grp.add(baseCollar);

    const faceMat = new THREE.MeshStandardMaterial({
      map: createStreetSignTexture(kind),
      transparent: kind !== 'STOP',
      alphaTest: 0.5,
      roughness: 0.42,
      metalness: 0.25,
    });
    const backMat = new THREE.MeshStandardMaterial({
      color: '#8f9499',
      roughness: 0.55,
      metalness: 0.65,
    });

    const faceY = 2.26;
    if (kind === 'STOP') {
      const geo = new THREE.CylinderGeometry(0.32, 0.32, 0.012, 8);
      geo.rotateX(Math.PI / 2);
      geo.rotateZ(Math.PI / 8);
      const plate = new THREE.Mesh(geo, backMat);
      plate.position.set(0, faceY, 0.038);
      plate.castShadow = true;
      grp.add(plate);
      const front = new THREE.Mesh(new THREE.CircleGeometry(0.32, 8), faceMat);
      front.rotation.z = Math.PI / 8;
      front.position.set(0, faceY, 0.046);
      grp.add(front);
    } else {
      const geo = new THREE.CylinderGeometry(0.28, 0.28, 0.012, 20);
      geo.rotateX(Math.PI / 2);
      const plate = new THREE.Mesh(geo, backMat);
      plate.position.set(0, faceY, 0.038);
      plate.castShadow = true;
      grp.add(plate);
      const front = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), faceMat);
      front.position.set(0, faceY, 0.046);
      grp.add(front);
    }

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.036, 0.022), galvSteelMat);
    rail.position.set(0, faceY, 0.022);
    grp.add(rail);

    if (extraBlade) {
      const bladeMat = new THREE.MeshStandardMaterial({
        map: createStreetSignTexture(extraBlade),
        roughness: 0.4,
        metalness: 0.2,
      });
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.19, 0.022), [
        backMat, backMat, backMat, backMat, bladeMat, bladeMat,
      ]);
      blade.position.set(0, signPostH - 0.1, 0.038);
      blade.rotation.y = 0.26;
      blade.castShadow = true;
      grp.add(blade);
    }

    placeSidewalkProp(grp, side, 0.42, zPos, yaw);
    addGroundContactShadow(side * (ROAD_W * 0.5 + 0.42), roadY(zPos) + 0.146, zPos, 0.38, 0.38, 0.42, true);
  }

  createStreetSign('NO_STOPPING', -1, -30.0, 0.12);
  createStreetSign('STOP', 1, -55.2, -0.1, 'NAME_WALE');
  createStreetSign('SPEED_30', -1, -72.0, 0.08, 'NAME_CHIAPPINI');
  createStreetSign('NO_STOPPING', 1, -104.0, -0.08);

  const { carTrimDarkMat } = buildParkedVehicles(scene, ironMat);
  const { oceanMat } = buildHarborAndMountain({
    scene,
    assets,
    curbMat,
    copingStoneMat,
    ironMat,
    poleMat,
    galvSteelMat,
    carTrimDarkMat,
  });

  // Combine all balcony laundry Verlet lines into 1 dynamic world-space draw call
  scene.updateMatrixWorld(true);
  let worldLaundryVertCount = 0;
  for (const b of laundryBatches) {
    worldLaundryVertCount += b.geo.attributes.position.count;
  }
  const worldLaundryPos = new Float32Array(worldLaundryVertCount * 3);
  const worldLaundryUv = new Float32Array(worldLaundryVertCount * 2);
  const worldLaundryCol = new Float32Array(worldLaundryVertCount * 3);
  const worldLaundryIdx: number[] = [];
  const worldLaundrySlots: {
    cloth: VerletCloth;
    offsetX: number;
    vertOffset: number;
    vertCount: number;
    mat: THREE.Matrix4;
  }[] = [];
  let runningVert = 0;
  const tmpLaundryVec = new THREE.Vector3();
  for (const b of laundryBatches) {
    const mWorld = b.mesh.matrixWorld.clone();
    const uvArr = b.geo.attributes.uv.array as Float32Array;
    const colArr = b.geo.attributes.color.array as Float32Array;
    const idxArr = b.geo.index!.array;
    const pArr = b.geo.attributes.position.array as Float32Array;
    const vCount = b.geo.attributes.position.count;
    for (let v = 0; v < vCount; v++) {
      tmpLaundryVec.set(pArr[v * 3], pArr[v * 3 + 1], pArr[v * 3 + 2]).applyMatrix4(mWorld);
      worldLaundryPos[(runningVert + v) * 3] = tmpLaundryVec.x;
      worldLaundryPos[(runningVert + v) * 3 + 1] = tmpLaundryVec.y;
      worldLaundryPos[(runningVert + v) * 3 + 2] = tmpLaundryVec.z;
      worldLaundryUv[(runningVert + v) * 2] = uvArr[v * 2];
      worldLaundryUv[(runningVert + v) * 2 + 1] = uvArr[v * 2 + 1];
      worldLaundryCol[(runningVert + v) * 3] = colArr[v * 3];
      worldLaundryCol[(runningVert + v) * 3 + 1] = colArr[v * 3 + 1];
      worldLaundryCol[(runningVert + v) * 3 + 2] = colArr[v * 3 + 2];
    }
    for (let k = 0; k < idxArr.length; k++) {
      worldLaundryIdx.push(idxArr[k] + runningVert);
    }
    for (const bi of b.items) {
      worldLaundrySlots.push({
        cloth: bi.cloth,
        offsetX: bi.offsetX,
        vertOffset: runningVert + bi.vertOffset,
        vertCount: bi.vertCount,
        mat: mWorld,
      });
    }
    runningVert += vCount;
    if (b.mesh.parent) b.mesh.parent.remove(b.mesh);
    b.geo.dispose();
  }
  const worldLaundryGeo = new THREE.BufferGeometry();
  const worldLaundryPosAttr = new THREE.BufferAttribute(worldLaundryPos, 3);
  worldLaundryGeo.setAttribute('position', worldLaundryPosAttr);
  worldLaundryGeo.setAttribute('uv', new THREE.BufferAttribute(worldLaundryUv, 2));
  worldLaundryGeo.setAttribute('color', new THREE.BufferAttribute(worldLaundryCol, 3));
  worldLaundryGeo.setIndex(worldLaundryIdx);
  worldLaundryGeo.computeVertexNormals();
  if (worldLaundryVertCount > 0) {
    const worldLaundryMesh = new THREE.Mesh(worldLaundryGeo, sharedLaundryMat);
    worldLaundryMesh.name = 'InstancedOrMergedLaundry';
    worldLaundryMesh.castShadow = false;
    worldLaundryMesh.frustumCulled = false;
    worldLaundryMesh.userData.noBatch = true;
    worldLaundryMesh.userData.skipReflector = true;
    scene.add(worldLaundryMesh);
  }

  // Mark dynamic objects so static geometry batcher leaves them untouched
  skyDome.userData.noBatch = true;
  roadMesh.userData.noBatch = true;
  roadReflector.userData.noBatch = true;
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.material === oceanMat) {
      mesh.userData.noBatch = true;
    }
  });

  // Optimize shadows, deduplicate/vertex-color batch static world meshes, cap anisotropy at 4
  capTextureAnisotropy(scene, 4);
  batchStaticEnvironment(scene, {
    sunLight,
    excludedMaterials: new Set<THREE.Material>([skyMat, oceanMat, reflMat]),
  });

  const omega16 = (Math.PI * 2) / 16.0;
  function update(t: number) {
    for (let li = 0; li < laundryLines.length; li++) {
      const line = laundryLines[li];
      for (const item of line) {
        item.cloth.syncToTime(t, 1.5, (c, simT) => {
          const gustMain = Math.sin(simT * omega16 * 3.0 + item.phase) * 0.5 + 0.5;
          const gustFast = Math.sin(simT * omega16 * 7.0 + item.phase * 1.7);
          const windBase = 3.8 + gustMain * 5.2 + gustFast * 1.9;
          c.step(
            (_idx, x, y, _z) => {
              const ripple =
                Math.sin(simT * omega16 * 11.0 + x * 7.5 + y * 5.2 + item.phase) * 2.8;
              return [
                item.side * (windBase * 0.52 + ripple * 0.45),
                -9.6 + Math.abs(ripple) * 0.25,
                windBase * 0.78 + ripple,
              ];
            },
            null,
            4,
          );
        });
      }
    }
    if (worldLaundryVertCount > 0) {
      const arr = worldLaundryPosAttr.array as Float32Array;
      for (const slot of worldLaundrySlots) {
        const src = slot.cloth.pos;
        const base = slot.vertOffset * 3;
        const ox = slot.offsetX;
        const e = slot.mat.elements;
        for (let v = 0; v < slot.vertCount; v++) {
          const lx = src[v * 3] + ox;
          const ly = src[v * 3 + 1];
          const lz = src[v * 3 + 2];
          arr[base + v * 3] = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
          arr[base + v * 3 + 1] = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
          arr[base + v * 3 + 2] = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
        }
      }
      worldLaundryPosAttr.needsUpdate = true;
      worldLaundryGeo.computeVertexNormals();
    }

    for (const s of stepSitters) {
      s.mesh.rotation.y = s.baseYaw + Math.sin(t * 0.8 + s.phase) * 0.05;
      for (const hc of s.hairCards) {
        hc.pivot.rotation.x = hc.baseRx + Math.sin(t * 2.8 + hc.phase) * hc.amp;
        hc.pivot.rotation.z = hc.baseRz + Math.cos(t * 2.2 + hc.phase * 1.3) * hc.amp * 0.6;
      }
    }

    skyMat.uniforms.uTime.value = t;
    uRoadTime.value = t;
    reflMat.uniforms.uTime.value = t;
    oceanMat.uniforms.uTime.value = t;
  }

  return {
    skyDome,
    skyMat,
    roadReflector,
    oceanMat,
    sunLight,
    laundryLines,
    stepSitters,
    contactShadowTex,
    addGroundContactShadow,
    envRT,
    update,
  };
}

// -----------------------------------------------------------------------------
// Static Geometry Batching & Draw-Call Audit Helpers
// -----------------------------------------------------------------------------

export function capTextureAnisotropy(root: THREE.Object3D, maxAniso = 4): void {
  const seen = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
    if (!mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      for (const v of Object.values(m)) {
        const tex = v as THREE.Texture | null | undefined;
        if (tex && tex.isTexture && !seen.has(tex)) {
          seen.add(tex);
          if (tex.anisotropy > maxAniso) {
            tex.anisotropy = maxAniso;
          }
        }
      }
      const sm = m as THREE.ShaderMaterial;
      if (sm.uniforms) {
        for (const u of Object.values(sm.uniforms)) {
          const tex = u?.value as THREE.Texture | null | undefined;
          if (tex && tex.isTexture && !seen.has(tex)) {
            seen.add(tex);
            if (tex.anisotropy > maxAniso) {
              tex.anisotropy = maxAniso;
            }
          }
        }
      }
    }
  });
}

interface UvTransform {
  rx: number;
  ry: number;
  ox: number;
  oy: number;
}

function texKeyBase(tex: THREE.Texture | null | undefined): string {
  if (!tex) return '0';
  const srcId = tex.source?.uuid ?? tex.uuid;
  return `${srcId}_${tex.colorSpace}_${tex.wrapS}_${tex.wrapT}`;
}

function texKey(tex: THREE.Texture | null | undefined): string {
  if (!tex) return '0';
  const rx = Math.round(tex.repeat.x * 100);
  const ry = Math.round(tex.repeat.y * 100);
  const ox = Math.round(tex.offset.x * 100);
  const oy = Math.round(tex.offset.y * 100);
  return `${texKeyBase(tex)}_${rx}_${ry}_${ox}_${oy}`;
}

function getUniformRepeatTransform(mat: THREE.Material): UvTransform | null {
  const std = mat as THREE.MeshPhysicalMaterial;
  const maps = [
    std.map,
    std.normalMap,
    std.roughnessMap,
    std.metalnessMap,
    std.emissiveMap,
    std.aoMap,
  ].filter((t): t is THREE.Texture => Boolean(t));
  if (maps.length === 0) return null;

  const first = maps[0];
  if (
    first.wrapS !== THREE.RepeatWrapping ||
    first.wrapT !== THREE.RepeatWrapping ||
    Math.abs(first.rotation) > 1e-4
  ) {
    return null;
  }
  const rx = first.repeat.x;
  const ry = first.repeat.y;
  const ox = first.offset.x;
  const oy = first.offset.y;

  for (let i = 1; i < maps.length; i++) {
    const t = maps[i];
    if (
      t.wrapS !== THREE.RepeatWrapping ||
      t.wrapT !== THREE.RepeatWrapping ||
      Math.abs(t.rotation) > 1e-4 ||
      Math.abs(t.repeat.x - rx) > 1e-3 ||
      Math.abs(t.repeat.y - ry) > 1e-3 ||
      Math.abs(t.offset.x - ox) > 1e-3 ||
      Math.abs(t.offset.y - oy) > 1e-3
    ) {
      return null;
    }
  }
  return { rx, ry, ox, oy };
}

function quant(v: number | undefined, step = 5): string {
  return String(Math.round((v ?? 0) * step));
}

function isSimpleOnBeforeCompile(mat: THREE.Material): boolean {
  if (mat.userData?.batchGroupKey) return true;
  const fn = mat.onBeforeCompile;
  if (!fn) return true;
  return fn === THREE.Material.prototype.onBeforeCompile;
}

interface BatchBucket {
  key: string;
  material: THREE.Material;
  geos: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  bakeColor: boolean;
  bakeUvTransform: UvTransform | null;
  needUv: boolean;
  needUv1: boolean;
  ownerGroup?: THREE.Object3D;
}

function canVertexColorBatch(
  mat: THREE.Material,
): mat is THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.MeshLambertMaterial | THREE.MeshPhysicalMaterial {
  if (!isSimpleOnBeforeCompile(mat)) return false;
  if (mat.transparent || mat.alphaTest > 0 || !mat.depthWrite || !mat.depthTest) return false;
  const std = mat as THREE.MeshPhysicalMaterial;
  if (std.emissiveMap) return false;
  if (
    std.emissive &&
    (std.emissive.r > 0.001 || std.emissive.g > 0.001 || std.emissive.b > 0.001) &&
    (std.emissiveIntensity ?? 1) > 0.001
  ) {
    return false;
  }
  if (std.envMap || std.lightMap || std.alphaMap || std.bumpMap || std.displacementMap || std.metalnessMap) {
    return false;
  }
  if (mat.type === 'MeshPhysicalMaterial') {
    if ((std.transmission ?? 0) > 0.01) return false;
  }
  return (
    mat.type === 'MeshStandardMaterial' ||
    mat.type === 'MeshBasicMaterial' ||
    mat.type === 'MeshLambertMaterial' ||
    mat.type === 'MeshPhysicalMaterial'
  );
}

function canStandardMapBatch(
  mat: THREE.Material,
): mat is THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  if (!isSimpleOnBeforeCompile(mat)) return false;
  if (mat.transparent || mat.alphaTest > 0 || !mat.depthWrite || !mat.depthTest) return false;
  const std = mat as THREE.MeshPhysicalMaterial;
  if (std.envMap || std.lightMap || std.alphaMap || std.bumpMap || std.displacementMap) {
    return false;
  }
  if (mat.type === 'MeshPhysicalMaterial' && (std.transmission ?? 0) > 0.01) return false;
  return mat.type === 'MeshStandardMaterial' || mat.type === 'MeshPhysicalMaterial';
}

function canBatchTransparentBasic(mat: THREE.Material): mat is THREE.MeshBasicMaterial {
  if (!isSimpleOnBeforeCompile(mat)) return false;
  return mat.type === 'MeshBasicMaterial' && mat.transparent && mat.alphaTest === 0;
}

function getMatBucketInfo(
  mat: THREE.Material,
  castShadow: boolean,
  _receiveShadow: boolean,
  renderOrder: number,
  groupKeyPrefix = '',
): {
  key: string;
  bakeColor: boolean;
  bakeUvTransform: UvTransform | null;
  needUv: boolean;
  needUv1: boolean;
} {
  const std = mat as THREE.MeshPhysicalMaterial;
  const needUv = Boolean(
    std.map || std.normalMap || std.roughnessMap || std.emissiveMap || std.alphaMap || std.bumpMap || std.metalnessMap,
  );
  const needUv1 = Boolean(std.aoMap || std.lightMap);

  if (canVertexColorBatch(mat)) {
    const isPhys = mat.type === 'MeshPhysicalMaterial';
    const hasPhysFx =
      isPhys &&
      ((std.clearcoat ?? 0) > 0.1 || (std.sheen ?? 0) > 0.1 || (std.transmission ?? 0) > 0.01);
    const isStd = mat.type === 'MeshStandardMaterial' || isPhys;
    const uvT = needUv ? getUniformRepeatTransform(mat) : null;
    const tk = uvT ? texKeyBase : texKey;
    const baseParts = [
      groupKeyPrefix,
      mat.userData?.batchGroupKey || '',
      'VC',
      hasPhysFx ? 'PHYS' : isStd ? 'MeshStandardMaterial' : mat.type,
      mat.side,
      mat.polygonOffset ? 'PO' : '0',
      isStd ? (std.roughness <= 0.55 ? 'S' : 'M') : '-',
      isStd ? (std.metalness >= 0.45 ? 'M' : 'D') : '-',
      hasPhysFx ? ((std.clearcoat ?? 0) > 0.1 ? 'C' : 'S') : '-',
      tk(std.map),
      tk(std.normalMap),
      tk(std.roughnessMap),
      tk(std.aoMap),
      castShadow ? 1 : 0,
      renderOrder,
    ];
    return {
      key: baseParts.join('|'),
      bakeColor: true,
      bakeUvTransform: uvT,
      needUv,
      needUv1,
    };
  }

  // Collapse repeat-cloned emissiveMap/metalnessMap PBR materials (e.g. 57 CBD towers -> 8 archetypes)
  if (canStandardMapBatch(mat)) {
    const uvT = needUv ? getUniformRepeatTransform(mat) : null;
    const tk = uvT ? texKeyBase : texKey;
    const hasEmissive =
      Boolean(std.emissiveMap) ||
      Boolean(
        std.emissive &&
          (std.emissive.r > 0.001 || std.emissive.g > 0.001 || std.emissive.b > 0.001) &&
          (std.emissiveIntensity ?? 1) > 0.001,
      );
    const emHex = hasEmissive && std.emissive ? std.emissive.getHexString() : '000000';
    const baseParts = [
      groupKeyPrefix,
      'VCMAP',
      mat.type,
      mat.side,
      mat.polygonOffset ? 'PO' : '0',
      std.roughness <= 0.55 ? 'S' : 'M',
      std.metalness >= 0.45 ? 'M' : 'D',
      emHex,
      hasEmissive ? quant(std.emissiveIntensity, 10) : '0',
      tk(std.map),
      tk(std.normalMap),
      tk(std.roughnessMap),
      tk(std.metalnessMap),
      tk(std.emissiveMap),
      tk(std.aoMap),
      castShadow ? 1 : 0,
      renderOrder,
    ];
    return {
      key: baseParts.join('|'),
      bakeColor: true,
      bakeUvTransform: uvT,
      needUv,
      needUv1,
    };
  }

  if (canBatchTransparentBasic(mat)) {
    return {
      key: `${groupKeyPrefix}|TRB|${mat.side}|${mat.depthWrite ? 1 : 0}|${quant(mat.opacity, 3)}|${texKey(mat.map)}|${renderOrder}`,
      bakeColor: true,
      bakeUvTransform: null,
      needUv: Boolean(mat.map),
      needUv1: false,
    };
  }

  return {
    key: `${groupKeyPrefix}|UUID|${mat.uuid}|${castShadow ? 1 : 0}|${renderOrder}`,
    bakeColor: false,
    bakeUvTransform: null,
    needUv,
    needUv1,
  };
}

function flipWindingAndNormals(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const uv1 = geo.getAttribute('uv1') as THREE.BufferAttribute | undefined;
  const col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;

  const swapPair = (attr: THREE.BufferAttribute | undefined, a: number, b: number) => {
    if (!attr) return;
    const itemSize = attr.itemSize;
    for (let k = 0; k < itemSize; k++) {
      const tmp = attr.array[a * itemSize + k];
      (attr.array as Float32Array)[a * itemSize + k] = attr.array[b * itemSize + k];
      (attr.array as Float32Array)[b * itemSize + k] = tmp;
    }
  };

  for (let i = 0; i + 2 < pos.count; i += 3) {
    swapPair(pos, i + 1, i + 2);
    swapPair(nor, i + 1, i + 2);
    swapPair(uv, i + 1, i + 2);
    swapPair(uv1, i + 1, i + 2);
    swapPair(col, i + 1, i + 2);
  }
  if (nor) {
    for (let i = 0; i < nor.count; i++) {
      nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
    }
  }
}

function prepareGeo(
  srcGeo: THREE.BufferGeometry,
  worldMat: THREE.Matrix4,
  mat: THREE.Material,
  bakeColor: boolean,
  needUv: boolean,
  needUv1: boolean,
  bakeUvTransform: UvTransform | null = null,
): THREE.BufferGeometry | null {
  const posAttr = srcGeo.getAttribute('position');
  if (!posAttr || posAttr.count < 3) return null;

  let g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  g.applyMatrix4(worldMat);

  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  if (worldMat.determinant() < 0) {
    flipWindingAndNormals(g);
  }

  const count = g.getAttribute('position').count;
  const keepAttrs = new Set<string>(['position', 'normal']);

  if (needUv) {
    keepAttrs.add('uv');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    } else if (
      bakeUvTransform &&
      (Math.abs(bakeUvTransform.rx - 1) > 1e-4 ||
        Math.abs(bakeUvTransform.ry - 1) > 1e-4 ||
        Math.abs(bakeUvTransform.ox) > 1e-4 ||
        Math.abs(bakeUvTransform.oy) > 1e-4)
    ) {
      const uvAttr = g.getAttribute('uv') as THREE.BufferAttribute;
      const outUv = new Float32Array(count * 2);
      const { rx, ry, ox, oy } = bakeUvTransform;
      for (let i = 0; i < count; i++) {
        outUv[i * 2] = uvAttr.getX(i) * rx + ox;
        outUv[i * 2 + 1] = uvAttr.getY(i) * ry + oy;
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
    }
  }
  if (needUv1) {
    keepAttrs.add('uv1');
    if (!g.getAttribute('uv1')) {
      const uvAttr = g.getAttribute('uv');
      if (uvAttr) {
        g.setAttribute('uv1', uvAttr.clone());
      } else {
        g.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
      }
    } else if (
      bakeUvTransform &&
      (Math.abs(bakeUvTransform.rx - 1) > 1e-4 ||
        Math.abs(bakeUvTransform.ry - 1) > 1e-4 ||
        Math.abs(bakeUvTransform.ox) > 1e-4 ||
        Math.abs(bakeUvTransform.oy) > 1e-4)
    ) {
      const uv1Attr = g.getAttribute('uv1') as THREE.BufferAttribute;
      const outUv1 = new Float32Array(count * 2);
      const { rx, ry, ox, oy } = bakeUvTransform;
      for (let i = 0; i < count; i++) {
        outUv1[i * 2] = uv1Attr.getX(i) * rx + ox;
        outUv1[i * 2 + 1] = uv1Attr.getY(i) * ry + oy;
      }
      g.setAttribute('uv1', new THREE.Float32BufferAttribute(outUv1, 2));
    }
  }

  if (bakeColor) {
    keepAttrs.add('color');
    const matColor = (mat as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
    const existingCol = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    const useExisting = existingCol && mat.vertexColors;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const er = useExisting ? existingCol.getX(i) : 1;
      const eg = useExisting ? existingCol.getY(i) : 1;
      const eb = useExisting ? existingCol.getZ(i) : 1;
      out[i * 3] = er * matColor.r;
      out[i * 3 + 1] = eg * matColor.g;
      out[i * 3 + 2] = eb * matColor.b;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(out, 3));
  } else if (mat.vertexColors && g.getAttribute('color')) {
    keepAttrs.add('color');
  }

  // Strip unmatched attributes so BufferGeometryUtils.mergeGeometries succeeds consistently
  for (const attrName of Object.keys(g.attributes)) {
    if (!keepAttrs.has(attrName)) {
      g.deleteAttribute(attrName);
    }
  }

  // Normalize Float32 attributes (some glTF attributes can be Int16/Uint8 normalized)
  for (const attrName of keepAttrs) {
    const a = g.getAttribute(attrName) as THREE.BufferAttribute | undefined;
    if (a && !(a.array instanceof Float32Array)) {
      const itemSize = a.itemSize;
      const arr = new Float32Array(a.count * itemSize);
      for (let i = 0; i < a.count; i++) {
        for (let k = 0; k < itemSize; k++) {
          arr[i * itemSize + k] =
            k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i);
        }
      }
      g.setAttribute(attrName, new THREE.Float32BufferAttribute(arr, itemSize));
    }
  }

  return g;
}

function makeMergedMaterial(
  sampleMat: THREE.Material,
  bakeColor: boolean,
  bakeUvTransform: UvTransform | null = null,
): THREE.Material {
  if (!bakeColor && !bakeUvTransform) return sampleMat;
  const cloned = sampleMat.clone() as THREE.MeshPhysicalMaterial;
  if (bakeColor) {
    cloned.color.setRGB(1, 1, 1);
    cloned.vertexColors = true;
  }
  if (bakeUvTransform) {
    const resetRepeat = (tex: THREE.Texture | null | undefined) => {
      if (!tex) return null;
      const c = tex.clone();
      c.repeat.set(1, 1);
      c.offset.set(0, 0);
      c.needsUpdate = true;
      return c;
    };
    if (cloned.map) cloned.map = resetRepeat(cloned.map);
    if (cloned.normalMap) cloned.normalMap = resetRepeat(cloned.normalMap);
    if (cloned.roughnessMap) cloned.roughnessMap = resetRepeat(cloned.roughnessMap);
    if (cloned.metalnessMap) cloned.metalnessMap = resetRepeat(cloned.metalnessMap);
    if (cloned.emissiveMap) cloned.emissiveMap = resetRepeat(cloned.emissiveMap);
    if (cloned.aoMap) cloned.aoMap = resetRepeat(cloned.aoMap);
  }
  if (sampleMat.userData?.batchGroupKey) {
    cloned.userData.batchGroupKey = sampleMat.userData.batchGroupKey;
    cloned.onBeforeCompile = sampleMat.onBeforeCompile;
    cloned.customProgramCacheKey = sampleMat.customProgramCacheKey;
  }
  cloned.needsUpdate = true;
  return cloned;
}

function classifyGroupName(obj: THREE.Object3D, scene: THREE.Scene): string {
  let p: THREE.Object3D = obj;
  while (p.parent && p.parent !== scene) p = p.parent;
  if (p.name) return p.name;
  const ch = p.children?.length ?? 0;
  if (ch >= 60) return `BoKaapHouse(${ch}ch)`;
  if (ch >= 15) return `PoleOrVehicle(${ch}ch)`;
  if (ch >= 5) return `StreetGroup(${ch}ch)`;
  return `${p.type}(${ch}ch)`;
}

function isTinyOrDecorativeForShadow(mesh: THREE.Mesh, box: THREE.Box3, size: THREE.Vector3): boolean {
  const maxDim = Math.max(size.x, size.y, size.z);
  const center = new THREE.Vector3();
  box.getCenter(center);

  // Anything far from the active street shadow frustum never needs shadows
  if (center.z < -165 || center.z > 40 || Math.abs(center.x) > 19) {
    return true;
  }
  // Tiny fasteners, wires, handles, hinges, leaves, mullions, signs trim
  if (maxDim < 0.22) return true;
  const mat = mesh.material as THREE.MeshStandardMaterial;
  if (mat && (mat.transparent || mat.alphaTest > 0)) return true;
  return false;
}

export function batchRigidChildrenInLocalSpace(
  root: THREE.Object3D,
  excludeRoots: Set<THREE.Object3D> = new Set(),
  opts: { unifyShadow?: boolean; collapseUntextured?: boolean } = {},
): void {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, BatchBucket>();
  const toRemove: THREE.Mesh[] = [];

  const isExcluded = (o: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = o;
    while (cur && cur !== root) {
      if (excludeRoots.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };

  root.traverse((obj) => {
    if (obj === root || isExcluded(obj)) return;
    const mesh = obj as THREE.Mesh;
    if (
      !mesh.isMesh ||
      (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
      (mesh as THREE.InstancedMesh).isInstancedMesh ||
      mesh.userData?.noBatch
    ) {
      return;
    }
    if (Array.isArray(mesh.material) || !mesh.material) return;
    const mat = mesh.material;
    const std = mat as THREE.MeshPhysicalMaterial;
    const hasAnyTex = Boolean(
      std.map ||
        std.normalMap ||
        std.roughnessMap ||
        std.metalnessMap ||
        std.emissiveMap ||
        std.aoMap ||
        std.alphaMap ||
        std.bumpMap,
    );
    const canCollapseUntextured =
      Boolean(opts.collapseUntextured) &&
      !hasAnyTex &&
      canVertexColorBatch(mat) &&
      (mat.type === 'MeshStandardMaterial' || mat.type === 'MeshPhysicalMaterial');

    let key: string;
    let bakeColor: boolean;
    let bakeUvTransform: UvTransform | null;
    let needUv: boolean;
    let needUv1: boolean;

    if (canCollapseUntextured) {
      key = `SUB_UNTEX|${mat.side}|${mat.polygonOffset ? 'PO' : '0'}|${opts.unifyShadow ? 'U' : mesh.castShadow ? 1 : 0}|${mesh.renderOrder}`;
      bakeColor = true;
      bakeUvTransform = null;
      needUv = false;
      needUv1 = false;
    } else {
      const info = getMatBucketInfo(
        mat,
        opts.unifyShadow ? false : mesh.castShadow,
        mesh.receiveShadow,
        mesh.renderOrder,
        'SUB',
      );
      key = info.key;
      bakeColor = info.bakeColor;
      bakeUvTransform = info.bakeUvTransform;
      needUv = info.needUv;
      needUv1 = info.needUv1;
    }

    const localMat = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
    const geo = prepareGeo(
      mesh.geometry,
      localMat,
      mat,
      bakeColor,
      needUv,
      needUv1,
      bakeUvTransform,
    );
    if (!geo) return;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        material: canCollapseUntextured
          ? new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0.06, side: mat.side })
          : mat,
        geos: [],
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: mesh.renderOrder,
        bakeColor,
        bakeUvTransform,
        needUv,
        needUv1,
      };
      buckets.set(key, bucket);
    } else {
      if (mesh.castShadow) bucket.castShadow = true;
      if (mesh.receiveShadow) bucket.receiveShadow = true;
    }
    bucket.geos.push(geo);
    toRemove.push(mesh);
  });

  if (toRemove.length === 0) return;

  for (const m of toRemove) {
    if (m.parent) {
      m.parent.remove(m);
    }
  }

  for (const bucket of buckets.values()) {
    const merged = bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
    if (!merged) {
      for (const g of bucket.geos) g.dispose();
      continue;
    }
    if (bucket.geos.length > 1) {
      for (const g of bucket.geos) g.dispose();
    }
    const mergedMat = makeMergedMaterial(bucket.material, bucket.bakeColor, bucket.bakeUvTransform);
    const outMesh = new THREE.Mesh(merged, mergedMat);
    outMesh.castShadow = bucket.castShadow;
    outMesh.receiveShadow = bucket.receiveShadow;
    outMesh.renderOrder = bucket.renderOrder;
    outMesh.userData.noBatch = true;
    root.add(outMesh);
  }
}

export function batchStaticEnvironment(
  scene: THREE.Scene,
  opts: {
    sunLight?: THREE.DirectionalLight;
    excludedMaterials?: Set<THREE.Material>;
  } = {},
): void {
  scene.updateMatrixWorld(true);

  const preGroupCounts = new Map<string, number>();
  const buckets = new Map<string, BatchBucket>();
  const toRemove: THREE.Mesh[] = [];
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();

  let preMeshCount = 0;

  const isNoBatchAncestor = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== scene) {
      if (cur.userData?.noBatch) return true;
      cur = cur.parent;
    }
    return false;
  };

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    preMeshCount++;

    const grpName = classifyGroupName(mesh, scene);
    preGroupCounts.set(grpName, (preGroupCounts.get(grpName) || 0) + 1);

    if (
      (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
      (mesh as THREE.InstancedMesh).isInstancedMesh ||
      isNoBatchAncestor(mesh) ||
      mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
    ) {
      return;
    }
    if (!mesh.material) return;

    // Disable shadow casting/receiving on distant, background, and tiny decorative meshes
    let castShadow = mesh.castShadow;
    let receiveShadow = mesh.receiveShadow;
    if (castShadow || receiveShadow) {
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        tmpBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        tmpBox.getSize(tmpSize);
        if (castShadow && isTinyOrDecorativeForShadow(mesh, tmpBox, tmpSize)) {
          castShadow = false;
        }
        const center = new THREE.Vector3();
        tmpBox.getCenter(center);
        if (receiveShadow && (center.z < -165 || Math.abs(center.x) > 20)) {
          receiveShadow = false;
        }
      }
    }

    const pushToBucket = (subGeo: THREE.BufferGeometry, mat: THREE.Material) => {
      if (opts.excludedMaterials?.has(mat)) {
        subGeo.dispose();
        return;
      }
      const info = getMatBucketInfo(mat, castShadow, receiveShadow, mesh.renderOrder);
      const geo = prepareGeo(
        subGeo,
        mesh.matrixWorld,
        mat,
        info.bakeColor,
        info.needUv,
        info.needUv1,
        info.bakeUvTransform,
      );
      if (!geo) return;
      let bucket = buckets.get(info.key);
      if (!bucket) {
        bucket = {
          key: info.key,
          material: mat,
          geos: [],
          castShadow,
          receiveShadow,
          renderOrder: mesh.renderOrder,
          bakeColor: info.bakeColor,
          bakeUvTransform: info.bakeUvTransform,
          needUv: info.needUv,
          needUv1: info.needUv1,
        };
        buckets.set(info.key, bucket);
      } else if (receiveShadow) {
        bucket.receiveShadow = true;
      }
      bucket.geos.push(geo);
    };

    if (Array.isArray(mesh.material)) {
      const mats = mesh.material;
      const nonIdx = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const groups = mesh.geometry.groups;
      if (!groups || groups.length === 0) return;
      // Verify no material in array is excluded
      if (mats.some((m) => opts.excludedMaterials?.has(m))) return;

      for (const grp of groups) {
        const mat = mats[grp.materialIndex ?? 0];
        if (!mat || grp.count < 3) continue;
        const sub = new THREE.BufferGeometry();
        for (const attrName of Object.keys(nonIdx.attributes)) {
          const srcAttr = nonIdx.getAttribute(attrName) as THREE.BufferAttribute;
          const itemSize = srcAttr.itemSize;
          const slice = new Float32Array(grp.count * itemSize);
          for (let i = 0; i < grp.count; i++) {
            const idx = grp.start + i;
            for (let k = 0; k < itemSize; k++) {
              slice[i * itemSize + k] =
                k === 0
                  ? srcAttr.getX(idx)
                  : k === 1
                    ? srcAttr.getY(idx)
                    : k === 2
                      ? srcAttr.getZ(idx)
                      : srcAttr.getW(idx);
            }
          }
          sub.setAttribute(attrName, new THREE.Float32BufferAttribute(slice, itemSize));
        }
        pushToBucket(sub, mat);
        sub.dispose();
      }
      if (nonIdx !== mesh.geometry) nonIdx.dispose();
      toRemove.push(mesh);
      return;
    }

    const mat = mesh.material;
    if (opts.excludedMaterials?.has(mat)) return;
    pushToBucket(mesh.geometry, mat);
    toRemove.push(mesh);
  });

  // Log top 5 pre-batch draw-call-contributing groups
  const top5 = [...preGroupCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => `${name}: ${count} meshes`);
  console.info(
    `[BoKaap DrawCall Audit] Pre-batch meshes=${preMeshCount} | Top 5 groups: ${top5.join(', ')}`,
  );

  const disposedGeos = new Set<THREE.BufferGeometry>();
  for (const m of toRemove) {
    if (m.parent) m.parent.remove(m);
    if (!disposedGeos.has(m.geometry)) {
      disposedGeos.add(m.geometry);
      m.geometry.dispose();
    }
  }

  // Fold any opaque VC/VCMAP bucket with castShadow=false into its identical castShadow=true twin
  // (0 extra shadow-pass draw calls, saves 2 draw calls per twin across main + puddle reflector)
  for (const [key, bucket] of [...buckets.entries()]) {
    if (bucket.castShadow || !bucket.bakeColor || bucket.material.transparent || bucket.material.alphaTest > 0) {
      continue;
    }
    const parts = key.split('|');
    if (parts[1] !== 'VC' && parts[1] !== 'VCMAP') continue;
    const castIdx = parts.length - 2;
    if (parts[castIdx] !== '0') continue;
    parts[castIdx] = '1';
    const twinKey = parts.join('|');
    const twin = buckets.get(twinKey);
    if (twin) {
      twin.geos.push(...bucket.geos);
      if (bucket.receiveShadow) twin.receiveShadow = true;
      buckets.delete(key);
    }
  }

  const batchGroup = new THREE.Group();
  batchGroup.name = 'StaticBatchedWorld';
  let mergedCount = 0;

  for (const bucket of buckets.values()) {
    const merged = bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
    if (!merged) {
      console.warn('[BoKaap Batch] Skipped failed merge for bucket:', bucket.key);
      for (const g of bucket.geos) g.dispose();
      continue;
    }
    if (bucket.geos.length > 1) {
      for (const g of bucket.geos) g.dispose();
    }
    const mergedMat = makeMergedMaterial(bucket.material, bucket.bakeColor, bucket.bakeUvTransform);
    const outMesh = new THREE.Mesh(merged, mergedMat);
    outMesh.name = `Batched_${mergedCount}`;
    outMesh.castShadow = bucket.castShadow;
    outMesh.receiveShadow = bucket.receiveShadow;
    outMesh.renderOrder = bucket.renderOrder;
    outMesh.userData.noBatch = true;
    // Skip transparent contact shadows/decals & tiny alphaTest cutouts inside wet puddle Reflector
    if (
      (mergedMat.transparent &&
        (mergedMat.type === 'MeshBasicMaterial' || mergedMat.opacity < 0.85)) ||
      mergedMat.alphaTest > 0
    ) {
      outMesh.userData.skipReflector = true;
    }
    batchGroup.add(outMesh);
    mergedCount++;
  }

  // Remove empty leftover static groups so traversal stays lightweight
  const emptyGroups: THREE.Object3D[] = [];
  for (const child of scene.children) {
    if (child.type === 'Group' && !child.userData?.noBatch && child.children.length === 0) {
      emptyGroups.push(child);
    }
  }
  for (const g of emptyGroups) scene.remove(g);

  scene.add(batchGroup);

  let postMeshCount = 0;
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) postMeshCount++;
  });
  const vcReasonCounts = new Map<string, number>();
  for (const bucket of buckets.values()) {
    if (!bucket.bakeColor) {
      const m = bucket.material as THREE.MeshPhysicalMaterial;
      const reasons: string[] = [];
      if (!isSimpleOnBeforeCompile(m)) reasons.push('onBeforeCompile');
      if (m.transparent) reasons.push('transparent');
      if (m.alphaTest > 0) reasons.push('alphaTest');
      if (m.emissiveMap) reasons.push('emissiveMap');
      if (m.emissive && (m.emissive.r > 0.001 || m.emissive.g > 0.001 || m.emissive.b > 0.001)) reasons.push('emissive');
      if (m.metalnessMap) reasons.push('metalnessMap');
      if (m.envMap) reasons.push('envMap');
      if (m.bumpMap) reasons.push('bumpMap');
      if (m.alphaMap) reasons.push('alphaMap');
      if ((m.transmission ?? 0) > 0.01) reasons.push('transmission');
      if (reasons.length === 0) reasons.push(m.type);
      const rk = reasons.join('+');
      vcReasonCounts.set(rk, (vcReasonCounts.get(rk) || 0) + 1);
    }
  }
  const topVcReasons = [...vcReasonCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.info(
    `[BoKaap DrawCall Audit] Post-batch env meshes=${postMeshCount} (merged ${toRemove.length} static meshes into ${mergedCount} draw calls) | Non-VC buckets: ${JSON.stringify(topVcReasons)}`,
  );
}

/**
 * Merges static non-skinned sibling meshes that share the same animated parent Group/Bone.
 * Safe for articulated rigs (keeps every Bone/Group/SkinnedMesh/VerletCloth completely untouched).
 */
export function batchRigidSiblingsInPlace(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const parents: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj.children.length > 1) {
      parents.push(obj);
    }
  });

  const tmpLocal = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();

  for (const parent of parents) {
    const buckets = new Map<string, BatchBucket>();
    const toRemove: THREE.Mesh[] = [];

    for (const child of parent.children) {
      const mesh = child as THREE.Mesh;
      if (
        !mesh.isMesh ||
        (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
        (mesh as THREE.InstancedMesh).isInstancedMesh ||
        mesh.userData?.noBatch ||
        mesh.children.length > 0 ||
        !mesh.material ||
        Array.isArray(mesh.material)
      ) {
        continue;
      }
      const mat = mesh.material;
      const info = getMatBucketInfo(mat, mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, 'SIB');
      tmpPos.copy(mesh.position);
      tmpQuat.copy(mesh.quaternion);
      tmpScale.copy(mesh.scale);
      tmpLocal.compose(tmpPos, tmpQuat, tmpScale);
      const geo = prepareGeo(
        mesh.geometry,
        tmpLocal,
        mat,
        info.bakeColor,
        info.needUv,
        info.needUv1,
        info.bakeUvTransform,
      );
      if (!geo) continue;

      let bucket = buckets.get(info.key);
      if (!bucket) {
        bucket = {
          key: info.key,
          material: mat,
          geos: [],
          castShadow: mesh.castShadow,
          receiveShadow: mesh.receiveShadow,
          renderOrder: mesh.renderOrder,
          bakeColor: info.bakeColor,
          bakeUvTransform: info.bakeUvTransform,
          needUv: info.needUv,
          needUv1: info.needUv1,
        };
        buckets.set(info.key, bucket);
      }
      bucket.geos.push(geo);
      toRemove.push(mesh);
    }

    if (toRemove.length <= 1) {
      for (const b of buckets.values()) {
        for (const g of b.geos) g.dispose();
      }
      continue;
    }

    // Only replace buckets that actually merge 2+ meshes
    const mergeable = [...buckets.values()].filter((b) => b.geos.length > 1);
    if (mergeable.length === 0) {
      for (const b of buckets.values()) {
        for (const g of b.geos) g.dispose();
      }
      continue;
    }

    const removedMeshes = new Set<THREE.Mesh>();
    for (const b of buckets.values()) {
      if (b.geos.length <= 1) {
        for (const g of b.geos) g.dispose();
        continue;
      }
      const merged = mergeGeometries(b.geos, false);
      for (const g of b.geos) g.dispose();
      if (!merged) continue;
      const mergedMat = makeMergedMaterial(b.material, b.bakeColor, b.bakeUvTransform);
      const out = new THREE.Mesh(merged, mergedMat);
      out.castShadow = b.castShadow;
      out.receiveShadow = b.receiveShadow;
      out.renderOrder = b.renderOrder;
      out.userData.noBatch = true;
      parent.add(out);
      for (const m of toRemove) {
        const info = getMatBucketInfo(
          m.material as THREE.Material,
          m.castShadow,
          m.receiveShadow,
          m.renderOrder,
          'SIB',
        );
        if (info.key === b.key) removedMeshes.add(m);
      }
    }

    for (const m of removedMeshes) {
      parent.remove(m);
    }
  }
}
