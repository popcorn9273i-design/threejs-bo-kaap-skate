import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LoadedAssets } from './assetLoader';
import { clonePBRSet } from './assetLoader';
import {
  mulberry32,
  roadY,
  smoothstep,
  SLOPE_ANGLE,
  type SkaterState,
  type VerletCloth,
} from './timeline';
import {
  createHairCardTexture,
  createPigeonPlumageTexture,
  createPigeonWingTexture,
} from './textures';
import {
  createHeroDrawstringCloths,
  createHeroHemCloth,
  createWovenFabricPBR,
  type DrawstringClothItem,
} from './cloth';

export interface HairCardItem {
  pivot: THREE.Group;
  baseRx: number;
  baseRz: number;
  phase: number;
  amp: number;
}

export interface SculpedHeadOpts {
  dirZ?: number;
  headRadius?: number;
  jawWidth?: number;
  noseWidth?: number;
  browScale?: number;
  eyeColor?: string;
  heroDetail?: boolean;
  eyeMat?: THREE.Material;
  bodySkinMat?: THREE.Material;
}

export interface SkinnedJeansRig {
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bones: {
    pelvisBone: THREE.Bone;
    hipLBone: THREE.Bone;
    kneeLBone: THREE.Bone;
    ankleLBone: THREE.Bone;
    hipRBone: THREE.Bone;
    kneeRBone: THREE.Bone;
    ankleRBone: THREE.Bone;
  };
}

export interface SkinnedHoodieOpts {
  shortSleeve?: boolean;
  hasPocket?: boolean;
  pocketMat?: THREE.Material;
}

export interface SkinnedHoodieRig {
  mesh: THREE.SkinnedMesh;
  pocketMesh: THREE.SkinnedMesh | null;
  skeleton: THREE.Skeleton;
  bones: {
    spineLowerBone: THREE.Bone;
    chestBone: THREE.Bone;
    shL: THREE.Bone;
    elL: THREE.Bone;
    faL: THREE.Bone;
    wrL: THREE.Bone;
    shR: THREE.Bone;
    elR: THREE.Bone;
    faR: THREE.Bone;
    wrR: THREE.Bone;
  };
  aPoseRad: number;
}

export type DrawstringCloth = DrawstringClothItem;

export interface HeroSkaterHandle {
  skaterRoot: THREE.Group;
  hemCloth: VerletCloth;
  drawstringCloths: DrawstringCloth[];
  update: (t: number, state: SkaterState) => void;
}

export interface PigeonsHandle {
  update: (t: number, state: SkaterState) => void;
}

export type AddGroundContactShadowFn = (
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  opacity?: number,
  sloped?: boolean,
  yaw?: number,
) => THREE.Mesh;

export function addResidentHairCards(
  headGrp: THREE.Group,
  hairStyle: string,
  hairHex: string,
  variantIdx: number,
): HairCardItem[] {
  const cardTex = createHairCardTexture(hairHex, 6100 + variantIdx * 47);
  const cardMat = new THREE.MeshPhysicalMaterial({
    map: cardTex.map,
    normalMap: cardTex.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.62,
    sheen: 0.26,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#4a382c'),
  });

  const hairCards: HairCardItem[] = [];
  const makeCard = (w: number, h: number, curve = 0.016) => {
    const geo = new THREE.PlaneGeometry(w, h, 3, 4);
    geo.translate(0, -h * 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const t = -y / h;
      const arch = -((x / (w * 0.5)) ** 2) * curve;
      const flare = Math.sin(t * Math.PI * 0.8) * curve * 0.8;
      pos.setZ(i, pos.getZ(i) + arch + flare);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, cardMat);
    m.castShadow = false;
    return m;
  };

  const placeCard = (
    w: number,
    h: number,
    pos: [number, number, number],
    rot: [number, number, number],
    curve = 0.016,
    swayAmp = 0.03,
  ) => {
    const pivot = new THREE.Group();
    pivot.position.set(pos[0], pos[1], pos[2]);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.set(rot[0], rot[1], rot[2]);
    pivot.add(makeCard(w, h, curve));
    headGrp.add(pivot);
    hairCards.push({
      pivot,
      baseRx: rot[0],
      baseRz: rot[2],
      phase: hairCards.length * 1.15 + variantIdx * 0.9,
      amp: swayAmp,
    });
  };

  if (hairStyle === 'curly') {
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const y = 0.062 + (i % 3) * 0.01;
      placeCard(
        0.072,
        0.088,
        [Math.sin(ang) * 0.086, y, Math.cos(ang) * 0.094 - 0.006],
        [-0.32 - (i % 2) * 0.14, ang, 0],
        0.022,
        0.028,
      );
    }
    placeCard(0.082, 0.082, [0, 0.096, 0.018], [-1.05, 0, 0], 0.02, 0.024);
  } else if (hairStyle === 'bun') {
    for (let i = 0; i < 10; i++) {
      const ang = Math.PI * 0.28 + (i / 9) * Math.PI * 1.44;
      placeCard(
        0.066,
        0.102,
        [Math.sin(ang) * 0.086, 0.054, Math.cos(ang) * 0.094 - 0.006],
        [-0.18, ang, 0],
        0.016,
        0.025,
      );
    }
    for (const sx of [-1, 1]) {
      placeCard(
        0.048,
        0.094,
        [sx * 0.078, 0.028, 0.056],
        [-0.14, sx * 0.88, sx * 0.1],
        0.013,
        0.044,
      );
    }
    placeCard(0.07, 0.078, [0, 0.01, -0.095], [0.22, Math.PI, 0], 0.015, 0.036);
  } else if (hairStyle === 'cap' || hairStyle === 'beanie') {
    for (const sx of [-1, 1]) {
      placeCard(
        0.054,
        0.078,
        [sx * 0.084, 0.022, 0.028],
        [-0.16, sx * 1.28, 0],
        0.015,
        0.036,
      );
      placeCard(
        0.06,
        0.084,
        [sx * 0.076, 0.018, -0.05],
        [-0.18, sx * 2.32, 0],
        0.015,
        0.04,
      );
    }
    placeCard(0.082, 0.076, [0, 0.014, -0.092], [-0.2, Math.PI, 0], 0.015, 0.034);
  } else {
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const isFront = Math.cos(ang) > 0.45;
      placeCard(
        isFront ? 0.062 : 0.076,
        isFront ? 0.066 : 0.092,
        [Math.sin(ang) * 0.086, 0.06, Math.cos(ang) * 0.092 - 0.008],
        [-0.26, ang, 0],
        0.016,
        0.032,
      );
    }
  }
  return hairCards;
}

// Layered alpha-cutout hair cards emerging cleanly beneath skater helmet edges (sideburns, temples, nape)
export function addSkaterHelmetHairCards(
  headGrp: THREE.Group,
  hairHex: string,
  seed = 6500,
): HairCardItem[] {
  const cardTex = createHairCardTexture(hairHex, seed);
  const cardMat = new THREE.MeshPhysicalMaterial({
    map: cardTex.map,
    normalMap: cardTex.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.62,
    sheen: 0.24,
    sheenRoughness: 0.54,
    sheenColor: new THREE.Color('#3b2c22'),
  });
  const hairCards: HairCardItem[] = [];
  const makeCard = (w: number, h: number, curve = 0.014) => {
    const geo = new THREE.PlaneGeometry(w, h, 3, 4);
    geo.translate(0, -h * 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = -pos.getY(i) / h;
      const arch = -((x / (w * 0.5)) ** 2) * curve;
      const flare = Math.sin(t * Math.PI * 0.85) * curve * 1.15;
      pos.setZ(i, pos.getZ(i) + arch + flare);
    }
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, cardMat);
  };
  const place = (
    w: number,
    h: number,
    pos: [number, number, number],
    rot: [number, number, number],
    curve = 0.014,
    amp = 0.055,
  ) => {
    const pivot = new THREE.Group();
    pivot.position.set(pos[0], pos[1], pos[2]);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.set(rot[0], rot[1], rot[2]);
    pivot.add(makeCard(w, h, curve));
    headGrp.add(pivot);
    hairCards.push({
      pivot,
      baseRx: rot[0],
      baseRz: rot[2],
      phase: hairCards.length * 1.31,
      amp,
    });
  };
  // Temple wisps & sideburns framing cheeks ahead of ears (head faces +Z inside sculpt group)
  for (const sx of [-1, 1]) {
    place(
      0.038,
      0.058,
      [sx * 0.072, 0.024, 0.044],
      [-0.14, sx * 1.12, sx * 0.06],
      0.012,
      0.055,
    );
    place(
      0.044,
      0.064,
      [sx * 0.078, 0.02, 0.012],
      [-0.18, sx * 1.56, 0],
      0.013,
      0.062,
    );
    place(
      0.052,
      0.074,
      [sx * 0.074, 0.01, -0.04],
      [-0.22, sx * 2.28, 0],
      0.015,
      0.072,
    );
  }
  // Layered nape curls & hairline under rear helmet edge
  for (let i = -2; i <= 2; i++) {
    const ang = Math.PI + i * 0.34;
    place(
      0.054,
      0.078,
      [
        Math.sin(ang) * 0.076,
        -0.002 + (Math.abs(i) % 2) * 0.008,
        Math.cos(ang) * 0.082,
      ],
      [-0.26 - (Math.abs(i) % 2) * 0.08, ang, 0],
      0.016,
      0.08,
    );
  }
  return hairCards;
}

// Hero-only deterministic pore & roughness helpers (zero transmission, zero external downloads)
function buildHeroNormalTex(
  height: Float32Array,
  size: number,
  strength: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xm] - height[y * size + xp]) * strength;
      const dy = (height[ym * size + x] - height[yp * size + x]) * strength;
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
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function hash2Local(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoiseLocal(u: number, v: number, pX: number, pY: number, seed: number): number {
  const x = u * pX;
  const y = v * pY;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const ix0 = ((Math.floor(x) % pX) + pX) % pX;
  const iy0 = ((Math.floor(y) % pY) + pY) % pY;
  const ix1 = (ix0 + 1) % pX;
  const iy1 = (iy0 + 1) % pY;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2Local(ix0, iy0, seed);
  const b = hash2Local(ix1, iy0, seed);
  const c = hash2Local(ix0, iy1, seed);
  const d = hash2Local(ix1, iy1, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function patchHeroSkinSSS(mat: THREE.MeshPhysicalMaterial, cacheKey: string): void {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        `float rawNL = dot( geometryNormal, directLight.direction );
\tfloat dotNL = saturate( rawNL );`,
      )
      .replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `float wrapNL = saturate( ( rawNL + 0.42 ) / 1.42 );
\tfloat sssBand = smoothstep( -0.42, 0.12, rawNL ) * ( 1.0 - smoothstep( 0.04, 0.56, rawNL ) );
\tvec3 sssTint = vec3( 0.94, 0.36, 0.21 ) * ( sssBand * 0.26 );
\treflectedLight.directDiffuse += ( vec3( wrapNL ) + sssTint ) * directLight.color * BRDF_Lambert( material.diffuseColor );`,
      );
  };
}

function createHeroSkinBodyPBR(baseHex: string, seed = 4100): THREE.MeshPhysicalMaterial {
  const size = 256;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = size;
  cCanvas.height = rCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const col = new THREE.Color(baseHex);
  const br = col.r * 255;
  const bg = col.g * 255;
  const bb = col.b * 255;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p4 = idx * 4;
      const tone = tileNoiseLocal(u, v, 6, 6, seed);
      const mottle = tileNoiseLocal(u, v, 14, 14, seed + 19);
      const micro = tileNoiseLocal(u, v, 40, 40, seed + 53);
      const pore = hash2Local(x, y, seed + 97);

      const shade = 0.92 + tone * 0.11 + (micro - 0.5) * 0.04;
      const flush = Math.max(0, mottle - 0.45) * 11;
      cImg.data[p4] = Math.min(255, Math.max(0, br * shade + flush));
      cImg.data[p4 + 1] = Math.min(255, Math.max(0, bg * shade + flush * 0.34));
      cImg.data[p4 + 2] = Math.min(255, Math.max(0, bb * shade + flush * 0.22));
      cImg.data[p4 + 3] = 255;

      const rough = Math.min(0.88, Math.max(0.56, 0.70 + (tone - 0.5) * 0.16 + (pore - 0.5) * 0.08));
      const rb = Math.round(rough * 255);
      rImg.data[p4] = rImg.data[p4 + 1] = rImg.data[p4 + 2] = rb;
      rImg.data[p4 + 3] = 255;

      height[idx] = micro * 0.62 + pore * 0.38;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  const normalMap = buildHeroNormalTex(height, size, 0.32);
  normalMap.repeat.set(2, 2);

  const mat = new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.34,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color('#ea9f82'),
    transmission: 0.0,
    envMapIntensity: 0.34,
  });
  patchHeroSkinSSS(mat, 'bokaap-hero-skin-body-v4');
  return mat;
}

// Anatomical UV-aligned hero face skin texture mapped directly to SphereGeometry(R,34,26) (+Z at u=0.25)
function createHeroFaceSkinPBR(baseHex: string, seed = 4150): THREE.MeshPhysicalMaterial {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = size;
  cCanvas.height = rCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const base = new THREE.Color(baseHex);
  const br = base.r * 255;
  const bg = base.g * 255;
  const bb = base.b * 255;
  const g = (d2: number, s2: number) => Math.exp(-d2 / s2);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta);
    const ny = Math.cos(theta);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const phi = u * Math.PI * 2;
      const nx = -Math.cos(phi) * sinT;
      const nz = Math.sin(phi) * sinT;

      const idx = y * size + x;
      const p4 = idx * 4;
      const macro = tileNoiseLocal(u, v, 8, 8, seed);
      const mid = tileNoiseLocal(u, v, 20, 20, seed + 17);
      const fine = tileNoiseLocal(u, v, 56, 56, seed + 37);
      const pore = hash2Local(x, y, seed + 73);

      let r = br * (0.94 + macro * 0.08 + (mid - 0.5) * 0.035);
      let gr = bg * (0.94 + macro * 0.08 + (mid - 0.5) * 0.032);
      let b = bb * (0.94 + macro * 0.07 + (mid - 0.5) * 0.028);
      let rough = 0.69 + (macro - 0.5) * 0.14 + (fine - 0.5) * 0.06 + (pore - 0.5) * 0.05;
      let poreWeight = 0.65;

      if (nz > -0.05) {
        const fMask = smoothstep(-0.05, 0.45, nz);
        // Subtle warm rosy blush on cheekbones & apples of cheeks
        for (const sx of [-1, 1]) {
          const chD = ((nx - sx * 0.44) / 0.24) ** 2 + ((ny + 0.10) / 0.17) ** 2;
          const cheek = g(chD, 1.0) * fMask;
          r += cheek * 19;
          gr += cheek * 4;
          b += cheek * 2;
          rough -= cheek * 0.05;
          poreWeight += cheek * 0.22;

          // Subtle cooler-warm eye socket AO depth so eyes sit naturally
          const sockD = ((nx - sx * 0.30) / 0.18) ** 2 + ((ny - 0.08) / 0.11) ** 2;
          const sock = g(sockD, 1.0) * smoothstep(0.55, 0.90, nz);
          r -= sock * 18;
          gr -= sock * 17;
          b -= sock * 13;
          poreWeight -= sock * 0.30;
          rough += sock * 0.06;

          // Subtle brow hairline feathering softness
          const browD = ((nx - sx * 0.30) / 0.19) ** 2 + ((ny - 0.225) / 0.036) ** 2;
          const browH = g(browD, 1.0) * smoothstep(0.65, 0.92, nz);
          r -= browH * 28;
          gr -= browH * 26;
          b -= browH * 22;
        }

        // Nose bridge & tip warmer vascular flush + natural T-zone sheen (no plastic hotspot)
        const noseTip =
          g((nx / 0.14) ** 2 + ((ny + 0.17) / 0.10) ** 2, 1.0) * smoothstep(0.75, 0.95, nz);
        const noseBridge =
          g((nx / 0.09) ** 2 + ((ny - 0.02) / 0.20) ** 2, 1.0) * smoothstep(0.75, 0.95, nz);
        r += (noseTip * 22 + noseBridge * 8);
        gr += (noseTip * 5 + noseBridge * 3);
        b += (noseTip * 3 + noseBridge * 2);
        rough -= noseTip * 0.12 + noseBridge * 0.09;
        poreWeight += noseTip * 0.35;

        // Forehead subtle warmth & mid-matte sheen breakup
        const forehead =
          g((nx / 0.42) ** 2 + ((ny - 0.42) / 0.20) ** 2, 1.0) * smoothstep(0.45, 0.85, nz);
        rough -= forehead * 0.06;
        poreWeight += forehead * 0.20;

        // Subtle warm chin flush + under-jaw olive occlusion
        const chin =
          g((nx / 0.22) ** 2 + ((ny + 0.65) / 0.13) ** 2, 1.0) * smoothstep(0.50, 0.82, nz);
        r += chin * 11;
        gr += chin * 3;
        b += chin * 1;
        rough -= chin * 0.04;

        // Warm vermilion lip zone halo seamlessly framing sculpted lips
        const lipZone =
          g((nx / 0.17) ** 2 + ((ny + 0.445) / 0.065) ** 2, 1.0) * smoothstep(0.70, 0.90, nz);
        r = r * (1 - lipZone * 0.55) + 148 * (lipZone * 0.55);
        gr = gr * (1 - lipZone * 0.55) + 74 * (lipZone * 0.55);
        b = b * (1 - lipZone * 0.55) + 64 * (lipZone * 0.55);
        rough -= lipZone * 0.14;
        poreWeight *= 1.0 - lipZone * 0.72;
      }

      // Soft warm shadow under jaw/neck boundary
      if (ny < -0.58) {
        const jawAO = smoothstep(-0.58, -0.92, ny);
        r *= 1.0 - jawAO * 0.18;
        gr *= 1.0 - jawAO * 0.20;
        b *= 1.0 - jawAO * 0.18;
      }

      // Slight warm red undertone near ear attachments (side poles)
      const earZone = smoothstep(0.72, 0.95, Math.abs(nx)) * g(((ny + 0.05) / 0.22) ** 2, 1.0);
      r += earZone * 15;
      gr += earZone * 3;
      b += earZone * 2;

      cImg.data[p4] = Math.min(255, Math.max(0, Math.round(r)));
      cImg.data[p4 + 1] = Math.min(255, Math.max(0, Math.round(gr)));
      cImg.data[p4 + 2] = Math.min(255, Math.max(0, Math.round(b)));
      cImg.data[p4 + 3] = 255;

      const rClamped = Math.min(0.92, Math.max(0.64, rough + 0.08));
      const rb = Math.round(rClamped * 255);
      rImg.data[p4] = rImg.data[p4 + 1] = rImg.data[p4 + 2] = rb;
      rImg.data[p4 + 3] = 255;

      // Crisp micro-pore grain (fine frequency, subtle amplitude, zero orange-peel!)
      const poreGrain = (tileNoiseLocal(u, v, 96, 96, seed + 131) * 0.55 + pore * 0.45 - 0.5);
      const poreSignal = (poreGrain * 0.72 + (fine - 0.5) * 0.28) * Math.max(0.25, poreWeight);
      height[idx] = 0.5 + poreSignal;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.anisotropy = 4;
  const normalMap = buildHeroNormalTex(height, size, 0.58);

  const mat = new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#e89c80'),
    transmission: 0.0,
    envMapIntensity: 0.22,
  });
  patchHeroSkinSSS(mat, 'bokaap-hero-face-skin-v4');
  return mat;
}

// Combined single-draw-call eyeball: warm veined sclera + dark limbal ring + fibrous hazel/brown iris + crisp pupil
function createHeroEyePBR(irisHex = '#4a2e1a'): THREE.MeshPhysicalMaterial {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const irisBase = new THREE.Color(irisHex);
  const rng = mulberry32(9241);

  // Seeded radial iris stroma fibers
  const fiberCount = 96;
  const fiberAmp = new Float32Array(fiberCount);
  const fiberWarm = new Float32Array(fiberCount);
  for (let i = 0; i < fiberCount; i++) {
    fiberAmp[i] = 0.72 + rng() * 0.56;
    fiberWarm[i] = rng();
  }

  for (let y = 0; y < H; y++) {
    const theta = (y / H) * Math.PI;
    const sinT = Math.sin(theta);
    const ny = Math.cos(theta);
    for (let x = 0; x < W; x++) {
      const phi = (x / W) * Math.PI * 2;
      const nx = -Math.cos(phi) * sinT;
      const nz = Math.sin(phi) * sinT;
      const ang = Math.acos(Math.max(-1, Math.min(1, nz))); // 0 at exact front +Z
      const idx = (y * W + x) * 4;

      let r = 216;
      let gr = 208;
      let b = 197;

      const pupilR = 0.21;
      const irisR = 0.52;

      if (ang < pupilR) {
        // Deep obsidian pupil with ultra-soft inner edge blend
        const e = smoothstep(pupilR - 0.03, pupilR, ang);
        r = 7 + e * 22;
        gr = 6 + e * 14;
        b = 7 + e * 10;
      } else if (ang < irisR + 0.035) {
        // Fibrous radial iris stroma with warm golden collarette + crisp dark limbal ring
        const tIris = (ang - pupilR) / (irisR - pupilR);
        const radAng = Math.atan2(ny, nx);
        const fIdx = (((radAng / (Math.PI * 2)) + 1.0) % 1.0) * fiberCount;
        const fi0 = Math.floor(fIdx) % fiberCount;
        const fi1 = (fi0 + 1) % fiberCount;
        const ff = fIdx - Math.floor(fIdx);
        const fiber = fiberAmp[fi0] * (1 - ff) + fiberAmp[fi1] * ff;
        const warm = fiberWarm[fi0] * (1 - ff) + fiberWarm[fi1] * ff;

        const collarette = Math.exp(-(((tIris - 0.32) / 0.19) ** 2));
        const crypt = 0.85 + 0.15 * Math.sin(tIris * 18.0 + radAng * 9.0);
        const limbal = smoothstep(0.76, 0.99, tIris);
        const scleraBlend = smoothstep(irisR - 0.015, irisR + 0.035, ang);

        let ir = irisBase.r * 255 * fiber * crypt * (1.0 + collarette * 0.55 + warm * 0.22);
        let ig = irisBase.g * 255 * fiber * crypt * (1.0 + collarette * 0.44 + warm * 0.14);
        let ib = irisBase.b * 255 * fiber * crypt * (1.0 + collarette * 0.18);

        // Darken crisp outer limbal ring separating iris from sclera
        ir *= 1.0 - limbal * 0.72;
        ig *= 1.0 - limbal * 0.76;
        ib *= 1.0 - limbal * 0.78;

        r = ir * (1 - scleraBlend) + 216 * scleraBlend;
        gr = ig * (1 - scleraBlend) + 208 * scleraBlend;
        b = ib * (1 - scleraBlend) + 197 * scleraBlend;
      } else {
        // Sclera with delicate episcleral veining & corner caruncle warmth
        const veinAng = Math.atan2(ny, nx);
        const veinWave =
          Math.pow(Math.max(0, Math.sin(veinAng * 13.0 + ang * 9.0)), 14) *
          smoothstep(0.68, 1.15, ang);
        const cornerWarm = smoothstep(0.62, 1.08, Math.abs(nx)) * smoothstep(0.62, 1.0, ang);
        r = 216 + cornerWarm * 14 - veinWave * 4;
        gr = 208 - cornerWarm * 26 - veinWave * 38;
        b = 197 - cornerWarm * 30 - veinWave * 42;
      }

      // Soft ambient upper-eyelid shadow across top of eyeball
      const lidAO = smoothstep(0.28, 0.72, ny);
      r *= 1.0 - lidAO * 0.26;
      gr *= 1.0 - lidAO * 0.28;
      b *= 1.0 - lidAO * 0.26;

      img.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      img.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gr)));
      img.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;

  return new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.032,
    envMapIntensity: 1.75,
    transmission: 0.0,
  });
}

// Continuous vertex-sculpted anatomical head facing +Z
export function createSculptedHeadGroup(
  skinMat: THREE.Material,
  hairMat: THREE.Material,
  baseSkinHex: string,
  opts: SculpedHeadOpts = {},
): THREE.Group {
  const root = new THREE.Group();
  const yawWrap = new THREE.Group();
  if (opts.dirZ !== undefined && opts.dirZ < 0) yawWrap.rotation.y = Math.PI;
  root.add(yawWrap);

  const R = opts.headRadius || 0.088;
  const jawW = opts.jawWidth ?? 1.0;
  const noseW = opts.noseWidth ?? 1.0;
  const browBoost = opts.browScale ?? 1.0;

  const geo = new THREE.SphereGeometry(R, 34, 26);
  const pos = geo.attributes.position;
  const gauss = (d2: number, s2: number) => Math.exp(-d2 / Math.max(1e-5, s2));

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / R;
    const ny = y / R;
    const nz = z / R;

    let sx = 0.87;
    let sy = 1.09;
    let sz = 0.99;
    if (ny < 0.0) {
      const jT = Math.min(1.0, -ny);
      sx *= 1.0 - 0.14 * jT * (2.0 - jawW);
      if (nz > 0.0) sz *= 1.0 + 0.05 * Math.sin(jT * Math.PI * 0.7);
    }
    x *= sx;
    y *= sy;
    z *= sz;

    if (nz > 0.05) {
      for (const side of [-1, 1]) {
        const dx = nx - side * 0.34;
        const dy = ny - 0.08;
        const dz = nz - 0.88;
        const dEye = dx * dx * 1.4 + dy * dy * 2.1 + dz * dz * 0.7;
        z -= 0.0115 * gauss(dEye, 0.068);
      }

      const browD =
        (ny - 0.25) * (ny - 0.25) * 4.5 +
        Math.max(0, Math.abs(nx) - 0.45) * 1.2 +
        (nz - 0.86) * (nz - 0.86);
      z += 0.0055 * browBoost * gauss(browD, 0.075);

      for (const side of [-1, 1]) {
        const dx = nx - side * 0.56;
        const dy = ny + 0.12;
        const dz = nz - 0.72;
        z += 0.0072 * gauss(dx * dx + dy * dy * 1.6 + dz * dz, 0.085);
        x += side * 0.0042 * gauss(dx * dx + dy * dy * 1.6 + dz * dz, 0.085);
      }

      const noseProfile = Math.sin(smoothstep(-0.24, 0.16, ny) * Math.PI * 0.78);
      const noseMask =
        gauss((nx / (0.15 * noseW)) ** 2 + Math.max(0, 0.55 - nz) * 4.0, 1.1) *
        smoothstep(-0.26, -0.14, ny) *
        (1.0 - smoothstep(0.14, 0.28, ny));
      z += (0.008 + 0.02 * noseProfile) * noseMask;
      const alarMask =
        gauss((nx / (0.21 * noseW)) ** 2 + ((ny + 0.18) / 0.075) ** 2, 1.0) *
        smoothstep(0.7, 0.92, nz);
      z += 0.0075 * alarMask;

      const mouthMask =
        gauss((nx / 0.34) ** 2 + ((ny + 0.4) / 0.16) ** 2, 1.0) *
        smoothstep(0.65, 0.88, nz);
      z += 0.0046 * mouthMask;
      const chinMask =
        gauss((nx / 0.28) ** 2 + ((ny + 0.74) / 0.18) ** 2, 1.0) *
        smoothstep(0.45, 0.78, nz);
      z += 0.0068 * chinMask;
    }

    if (ny < -0.58 && nz < 0.25) {
      y += (-0.58 - ny) * 0.018;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();

  const sampleFrontZ = (fx: number, fy: number) => {
    let bestZ = R * 0.92;
    let bestD2 = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const vz = pos.getZ(i);
      if (vz <= 0) continue;
      const dx = pos.getX(i) - fx;
      const dy = pos.getY(i) - fy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestZ = vz;
      }
    }
    return bestZ;
  };

  const headMesh = new THREE.Mesh(geo, skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = false;
  yawWrap.add(headMesh);

  const sCol = new THREE.Color(baseSkinHex);
  const lipCol = opts.heroDetail
    ? sCol.clone().lerp(new THREE.Color('#7c3832'), 0.46).multiplyScalar(0.84)
    : sCol.clone().multiplyScalar(0.42).lerp(new THREE.Color('#4a2420'), 0.25);
  const creaseSkinCol = opts.heroDetail
    ? sCol.clone().lerp(new THREE.Color('#6b3026'), 0.45).multiplyScalar(0.68)
    : sCol.clone().multiplyScalar(0.62);
  const earInnerCol = opts.heroDetail
    ? sCol.clone().lerp(new THREE.Color('#8a3c2e'), 0.48).multiplyScalar(0.76)
    : creaseSkinCol;
  const lidMat = new THREE.MeshStandardMaterial({ color: creaseSkinCol, roughness: 0.7 });
  const earInnerMat = opts.heroDetail
    ? new THREE.MeshStandardMaterial({ color: earInnerCol, roughness: 0.68 })
    : lidMat;
  const lashMat = opts.heroDetail
    ? new THREE.MeshStandardMaterial({ color: '#1a1310', roughness: 0.74 })
    : lidMat;

  const useCombinedEye = Boolean(opts.heroDetail && opts.eyeMat);
  const scleraMat = useCombinedEye
    ? null
    : new THREE.MeshPhysicalMaterial({
        color: '#d8d1c5',
        roughness: 0.26,
        clearcoat: 0.75,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.1,
      });
  const irisMat = useCombinedEye
    ? null
    : new THREE.MeshPhysicalMaterial({
        color: opts.eyeColor || '#261811',
        roughness: 0.16,
        clearcoat: 0.95,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.6,
      });
  const pupilMat = useCombinedEye
    ? null
    : new THREE.MeshStandardMaterial({ color: '#0b0908', roughness: 0.12 });

  const bodySkinForExtras = opts.bodySkinMat ?? skinMat;

  for (const sx of [-1, 1]) {
    const ex = sx * (R * 0.3);
    const ey = R * 0.075;
    const ez = opts.heroDetail ? R * 0.875 : R * 0.84;

    const eyeGrp = new THREE.Group();
    eyeGrp.position.set(ex, ey, ez);
    eyeGrp.rotation.y = sx * 0.16;
    yawWrap.add(eyeGrp);

    if (useCombinedEye && opts.eyeMat) {
      // Unified wet-cornea eyeball (saves 1 draw call vs separate sclera+iris+pupil)
      const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.0102, 18, 14), opts.eyeMat);
      eyeball.scale.set(1.12, 0.80, 0.72);
      eyeGrp.add(eyeball);
    } else if (scleraMat && irisMat && pupilMat) {
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0082, 10, 8), scleraMat);
      sclera.scale.set(1.18, 0.72, 0.65);
      eyeGrp.add(sclera);

      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0048, 10, 8), irisMat);
      iris.scale.set(1.0, 1.0, 0.45);
      iris.position.set(0, 0, 0.0038);
      eyeGrp.add(iris);

      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 8, 6), pupilMat);
      pupil.scale.set(1.0, 1.0, 0.45);
      pupil.position.set(0, 0, 0.0052);
      eyeGrp.add(pupil);
    }

    const upperLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-sx * 0.0104, -0.0008, 0.0016),
      new THREE.Vector3(0, opts.heroDetail ? 0.0040 : 0.0055, 0.0064),
      new THREE.Vector3(sx * 0.0104, 0.0002, 0.0012),
    ]);
    const upperLid = new THREE.Mesh(
      new THREE.TubeGeometry(upperLidCurve, 12, opts.heroDetail ? 0.0024 : 0.0022, 6, false),
      opts.heroDetail ? lashMat : lidMat,
    );
    eyeGrp.add(upperLid);

    if (opts.heroDetail) {
      // Crisp subtle upper lash-line rim softly framing upper edge of iris
      const lashCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-sx * 0.0088, 0.0001, 0.0044),
        new THREE.Vector3(0, 0.0036, 0.0074),
        new THREE.Vector3(sx * 0.0108, 0.0008, 0.0026),
      ]);
      const lashStrip = new THREE.Mesh(
        new THREE.TubeGeometry(lashCurve, 10, 0.0012, 5, false),
        lashMat,
      );
      eyeGrp.add(lashStrip);
    }

    const lowerLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-sx * 0.0092, -0.0024, 0.0012),
      new THREE.Vector3(0, -0.0046, 0.0054),
      new THREE.Vector3(sx * 0.0092, -0.002, 0.0008),
    ]);
    const lowerLid = new THREE.Mesh(
      new THREE.TubeGeometry(lowerLidCurve, 8, 0.0014, 5, false),
      bodySkinForExtras,
    );
    eyeGrp.add(lowerLid);

    const browInnerY = opts.heroDetail ? R * 0.172 : R * 0.212;
    const browMidY = opts.heroDetail ? R * 0.205 : R * 0.252;
    const browOuterY = opts.heroDetail ? R * 0.162 : R * 0.198;
    const browZPad = opts.heroDetail ? 0.0026 : 0.0012;
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(
        sx * (R * 0.13),
        browInnerY,
        sampleFrontZ(sx * (R * 0.13), browInnerY) + browZPad,
      ),
      new THREE.Vector3(
        sx * (R * 0.30),
        browMidY,
        sampleFrontZ(sx * (R * 0.30), browMidY) + browZPad + 0.0004,
      ),
      new THREE.Vector3(
        sx * (R * 0.46),
        browOuterY,
        sampleFrontZ(sx * (R * 0.46), browOuterY) + browZPad - 0.0004,
      ),
    ]);
    const brow = new THREE.Mesh(
      new THREE.TubeGeometry(browCurve, 12, (opts.heroDetail ? 0.0033 : 0.0028) * browBoost, 6, false),
      hairMat,
    );
    brow.scale.set(1.0, 0.82, 0.68);
    yawWrap.add(brow);
  }

  for (const sx of [-1, 1]) {
    const nyN = opts.heroDetail ? -R * 0.215 : -R * 0.23;
    const nxN = sx * (opts.heroDetail ? 0.0062 : 0.0055) * noseW;
    const nzN = sampleFrontZ(nxN, nyN);
    const nostril = new THREE.Mesh(
      new THREE.SphereGeometry(opts.heroDetail ? 0.0028 : 0.0022, 6, 5),
      opts.heroDetail ? lashMat : lidMat,
    );
    nostril.scale.set(1.15, 0.62, 0.85);
    nostril.position.set(nxN, nyN, nzN + (opts.heroDetail ? 0.0018 : -0.001));
    yawWrap.add(nostril);
  }

  const lipMat = new THREE.MeshStandardMaterial({
    color: lipCol,
    roughness: opts.heroDetail ? 0.50 : 0.64,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });
  const zLipC = sampleFrontZ(0, -R * 0.43);
  const zLipLow = sampleFrontZ(0, -R * 0.48);
  const upperLipPad = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 14, 9), lipMat);
  upperLipPad.scale.set(0.94, 0.24, 0.34);
  upperLipPad.position.set(0, -R * 0.424, zLipC - 0.0022);
  yawWrap.add(upperLipPad);

  const lowerLipPad = new THREE.Mesh(new THREE.SphereGeometry(0.0122, 14, 9), lipMat);
  lowerLipPad.scale.set(0.86, 0.26, 0.34);
  lowerLipPad.position.set(0, -R * 0.468, zLipLow - 0.0018);
  yawWrap.add(lowerLipPad);

  const zLipE = sampleFrontZ(0.013, -R * 0.445);
  const mouthPartCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.013, -R * 0.448, zLipE + 0.0005),
    new THREE.Vector3(0.0, -R * 0.448, zLipC + 0.0022),
    new THREE.Vector3(0.013, -R * 0.448, zLipE + 0.0005),
  ]);
  yawWrap.add(
    new THREE.Mesh(new THREE.TubeGeometry(mouthPartCurve, 10, 0.00075, 5, false), lidMat),
  );

  for (const sx of [-1, 1]) {
    const earGrp = new THREE.Group();
    earGrp.position.set(sx * (R * 0.88), -R * 0.05, -R * 0.04);
    earGrp.rotation.y = sx * 0.22;
    const helix = new THREE.Mesh(
      new THREE.TorusGeometry(0.0145, 0.0042, 6, 12, Math.PI * 1.48),
      bodySkinForExtras,
    );
    helix.rotation.y = Math.PI / 2;
    helix.rotation.x = 0.42;
    earGrp.add(helix);
    const concha = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 8, 6), earInnerMat);
    concha.scale.set(0.35, 1.0, 0.72);
    earGrp.add(concha);
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 6, 6), bodySkinForExtras);
    lobe.scale.set(0.55, 1.0, 0.85);
    lobe.position.set(0, -0.014, 0.002);
    earGrp.add(lobe);
    yawWrap.add(earGrp);
  }

  root.userData.yawWrap = yawWrap;
  return root;
}

export function addDetailedHand(
  parent: THREE.Object3D,
  side: number,
  skinMat: THREE.Material,
  baseSkinHex: string,
  scale = 1.0,
  poseMode = 'relaxed',
): THREE.Group {
  const nailCol = new THREE.Color(baseSkinHex).lerp(new THREE.Color('#d8b2a0'), 0.24);
  const nailMat = new THREE.MeshStandardMaterial({
    color: nailCol,
    roughness: 0.44,
    metalness: 0.02,
  });
  const hand = new THREE.Group();
  hand.name = 'skaterHand';
  hand.scale.setScalar(scale);
  parent.add(hand);

  const palmGeo = new THREE.CylinderGeometry(0.026, 0.021, 0.056, 12, 5);
  const pPos = palmGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    let x = pPos.getX(i);
    const y = pPos.getY(i);
    let z = pPos.getZ(i);
    const vn = (0.028 - y) / 0.056;
    const widthScale = 0.82 + 0.3 * Math.sin(vn * Math.PI * 0.65);
    const thickScale = 0.56 - 0.14 * vn;
    z *= widthScale;
    x *= thickScale;
    x += side * (0.003 * Math.cos((z / 0.03) * Math.PI * 0.5) * vn);
    pPos.setXYZ(i, x, y - 0.026, z);
  }
  palmGeo.computeVertexNormals();
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.castShadow = true;
  hand.add(palm);

  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), skinMat);
  thenar.scale.set(0.75, 1.35, 0.85);
  thenar.position.set(-side * 0.007, -0.022, -0.017);
  hand.add(thenar);

  const thumbBase = new THREE.Group();
  thumbBase.position.set(-side * 0.009, -0.016, -0.025);
  thumbBase.rotation.set(0.55, -side * 0.42, -side * 0.38);
  const tP1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0064, 0.0074, 0.022, 7), skinMat);
  tP1.position.y = -0.011;
  thumbBase.add(tP1);
  const tK = new THREE.Mesh(new THREE.SphereGeometry(0.0064, 6, 6), skinMat);
  tK.position.y = -0.022;
  thumbBase.add(tK);
  const tP2 = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0062, 0.018, 7), skinMat);
  tP2.position.set(-side * 0.002, -0.03, 0);
  tP2.rotation.z = -side * 0.28;
  thumbBase.add(tP2);
  const tTip = new THREE.Mesh(new THREE.SphereGeometry(0.005, 6, 6), skinMat);
  tTip.position.set(-side * 0.004, -0.038, 0);
  thumbBase.add(tTip);
  const tNail = new THREE.Mesh(new THREE.BoxGeometry(0.0028, 0.0062, 0.0062), nailMat);
  tNail.position.set(side * 0.001, -0.034, -0.0045);
  thumbBase.add(tNail);
  hand.add(thumbBase);

  const curlBias = poseMode === 'knee' ? 0.22 : poseMode === 'brace' ? -0.18 : 0.0;
  const fingerSpecs = [
    { fz: -0.017, len: 0.021, rad: 0.006, curl: 0.36 + curlBias, splay: 0.04 },
    { fz: -0.006, len: 0.023, rad: 0.0062, curl: 0.46 + curlBias, splay: 0.01 },
    { fz: 0.005, len: 0.021, rad: 0.0058, curl: 0.58 + curlBias, splay: -0.02 },
    { fz: 0.016, len: 0.016, rad: 0.005, curl: 0.7 + curlBias, splay: -0.05 },
  ];
  for (const fs of fingerSpecs) {
    const mcp = new THREE.Group();
    mcp.position.set(0, -0.051, fs.fz);
    mcp.rotation.z = -side * Math.max(0.12, fs.curl);
    mcp.rotation.x = fs.splay;

    mcp.add(new THREE.Mesh(new THREE.SphereGeometry(fs.rad * 1.12, 6, 6), skinMat));
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(fs.rad * 0.88, fs.rad, fs.len, 7), skinMat);
    p1.position.y = -fs.len * 0.5;
    mcp.add(p1);

    const pip = new THREE.Group();
    pip.position.y = -fs.len;
    pip.rotation.z = -side * Math.max(0.18, 0.48 + fs.curl * 0.3);
    mcp.add(pip);

    pip.add(new THREE.Mesh(new THREE.SphereGeometry(fs.rad * 0.94, 6, 6), skinMat));
    const p2 = new THREE.Mesh(
      new THREE.CylinderGeometry(fs.rad * 0.72, fs.rad * 0.86, fs.len * 0.76, 7),
      skinMat,
    );
    p2.position.y = -fs.len * 0.38;
    pip.add(p2);

    const dip = new THREE.Group();
    dip.position.y = -fs.len * 0.76;
    dip.rotation.z = -side * Math.max(0.12, 0.28 + fs.curl * 0.16);
    pip.add(dip);

    const p3 = new THREE.Mesh(
      new THREE.CylinderGeometry(fs.rad * 0.54, fs.rad * 0.7, fs.len * 0.56, 7),
      skinMat,
    );
    p3.position.y = -fs.len * 0.28;
    dip.add(p3);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(fs.rad * 0.56, 6, 6), skinMat);
    tip.position.y = -fs.len * 0.56;
    dip.add(tip);

    const nail = new THREE.Mesh(
      new THREE.BoxGeometry(0.0018, fs.len * 0.34, fs.rad * 1.12),
      nailMat,
    );
    nail.position.set(side * (fs.rad * 0.44), -fs.len * 0.38, 0);
    dip.add(nail);

    hand.add(mcp);
  }
  return hand;
}

export function pushOutwardQuad(
  indices: number[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  posArr: number[],
  centerX: number,
  centerY: number,
  centerZ: number,
): void {
  const ax = posArr[a0 * 3];
  const ay = posArr[a0 * 3 + 1];
  const az = posArr[a0 * 3 + 2];
  const bx = posArr[a1 * 3];
  const by = posArr[a1 * 3 + 1];
  const bz = posArr[a1 * 3 + 2];
  const cx = posArr[b0 * 3];
  const cy = posArr[b0 * 3 + 1];
  const cz = posArr[b0 * 3 + 2];
  const dx = posArr[b1 * 3];
  const dy = posArr[b1 * 3 + 1];
  const dz = posArr[b1 * 3 + 2];
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const mx = (ax + bx + cx + dx) * 0.25 - centerX;
  const my = (ay + by + cy + dy) * 0.25 - centerY;
  const mz = (az + bz + cz + dz) * 0.25 - centerZ;
  if (nx * mx + ny * my + nz * mz >= 0) {
    indices.push(a0, a1, b0, a1, b1, b0);
  } else {
    indices.push(a0, b0, a1, a1, b0, b1);
  }
}

export function pushOutwardTri(
  indices: number[],
  a: number,
  b: number,
  c: number,
  posArr: number[],
  outX: number,
  outY: number,
  outZ: number,
): void {
  const ax = posArr[a * 3];
  const ay = posArr[a * 3 + 1];
  const az = posArr[a * 3 + 2];
  const ux = posArr[b * 3] - ax;
  const uy = posArr[b * 3 + 1] - ay;
  const uz = posArr[b * 3 + 2] - az;
  const vx = posArr[c * 3] - ax;
  const vy = posArr[c * 3 + 1] - ay;
  const vz = posArr[c * 3 + 2] - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (nx * outX + ny * outY + nz * outZ >= 0) indices.push(a, b, c);
  else indices.push(a, c, b);
}

export function createSculptedShoeGroup(
  upperMat: THREE.Material,
  soleMat: THREE.Material,
  laceMat: THREE.Material,
  side = -1,
  scale = 1.0,
  accentMat: THREE.Material | null = null,
): THREE.Group {
  const shoe = new THREE.Group();
  shoe.name = 'skaterShoe';
  shoe.scale.setScalar(scale);

  const inner = -side;
  const footPts: [number, number][] = [
    [0.0, 0.068],
    [inner * 0.032, 0.06],
    [inner * 0.037, 0.025],
    [inner * 0.036, -0.02],
    [inner * 0.044, -0.075],
    [inner * 0.043, -0.125],
    [inner * 0.026, -0.162],
    [0.0, -0.172],
    [-inner * 0.028, -0.16],
    [-inner * 0.044, -0.118],
    [-inner * 0.045, -0.068],
    [-inner * 0.038, -0.015],
    [-inner * 0.037, 0.028],
    [-inner * 0.032, 0.06],
  ];
  const soleShape = new THREE.Shape();
  soleShape.moveTo(footPts[0][0], -footPts[0][1]);
  for (let i = 1; i < footPts.length; i++) {
    const p0 = footPts[i];
    const p1 = footPts[(i + 1) % footPts.length];
    soleShape.quadraticCurveTo(p0[0], -p0[1], (p0[0] + p1[0]) * 0.5, -(p0[1] + p1[1]) * 0.5);
  }
  soleShape.closePath();

  const soleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.017,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.0025,
    bevelThickness: 0.002,
  });
  soleGeo.rotateX(-Math.PI / 2);
  const soleMesh = new THREE.Mesh(soleGeo, soleMat);
  soleMesh.position.y = -0.066;
  soleMesh.castShadow = true;
  soleMesh.receiveShadow = true;
  shoe.add(soleMesh);

  const treadMat =
    accentMat || new THREE.MeshStandardMaterial({ color: '#3b342d', roughness: 0.92 });
  const treadGeo = new THREE.ExtrudeGeometry(soleShape, { depth: 0.004, bevelEnabled: false });
  treadGeo.rotateX(-Math.PI / 2);
  const treadMesh = new THREE.Mesh(treadGeo, treadMat);
  treadMesh.position.y = -0.068;
  shoe.add(treadMesh);

  const bumperCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-inner * 0.041, -0.056, -0.13),
    new THREE.Vector3(-inner * 0.025, -0.055, -0.165),
    new THREE.Vector3(0.0, -0.055, -0.175),
    new THREE.Vector3(inner * 0.024, -0.055, -0.166),
    new THREE.Vector3(inner * 0.041, -0.056, -0.132),
  ]);
  shoe.add(new THREE.Mesh(new THREE.TubeGeometry(bumperCurve, 14, 0.0065, 6, false), soleMat));

  const N = footPts.length;
  const uPos: number[] = [];
  const uIdx: number[] = [];
  const uUv: number[] = [];
  const layers = [
    { t: 0.0, sx: 0.96, sz: 0.98, yBase: -0.051, yToeDrop: 0.0, zShift: 0.0 },
    { t: 0.28, sx: 0.94, sz: 0.96, yBase: -0.026, yToeDrop: -0.012, zShift: 0.003 },
    { t: 0.58, sx: 0.87, sz: 0.9, yBase: -0.003, yToeDrop: -0.028, zShift: 0.01 },
    { t: 0.85, sx: 0.72, sz: 0.78, yBase: 0.014, yToeDrop: -0.044, zShift: 0.02 },
    { t: 1.0, sx: 0.54, sz: 0.62, yBase: 0.016, yToeDrop: -0.048, zShift: 0.024 },
  ];
  const rings: number[][] = [];
  for (let r = 0; r < layers.length; r++) {
    const L = layers[r];
    const ring: number[] = [];
    for (let k = 0; k < N; k++) {
      const fp = footPts[k];
      const toeFactor = smoothstep(-0.02, -0.17, fp[1]);
      const px = fp[0] * L.sx;
      const pz = (fp[1] + 0.052) * L.sz - 0.052 + L.zShift * (1.0 - toeFactor * 0.4);
      const py = L.yBase + L.yToeDrop * toeFactor;
      ring.push(uPos.length / 3);
      uPos.push(px, py, pz);
      uUv.push(k / N, L.t);
    }
    rings.push(ring);
  }
  for (let r = 0; r < layers.length - 1; r++) {
    const rA = rings[r];
    const rB = rings[r + 1];
    let cy = 0;
    let cz = 0;
    for (let k = 0; k < N; k++) {
      cy += (uPos[rA[k] * 3 + 1] + uPos[rB[k] * 3 + 1]) * 0.5;
      cz += (uPos[rA[k] * 3 + 2] + uPos[rB[k] * 3 + 2]) * 0.5;
    }
    cy /= N;
    cz /= N;
    for (let k = 0; k < N; k++) {
      const kNext = (k + 1) % N;
      pushOutwardQuad(uIdx, rA[k], rA[kNext], rB[k], rB[kNext], uPos, 0, cy, cz);
    }
  }
  const topCenterIdx = uPos.length / 3;
  uPos.push(0, 0.004, 0.015);
  uUv.push(0.5, 1.0);
  const topRing = rings[layers.length - 1];
  for (let k = 0; k < N; k++) {
    pushOutwardTri(uIdx, topRing[k], topRing[(k + 1) % N], topCenterIdx, uPos, 0, 1, 0);
  }
  const upperGeo = new THREE.BufferGeometry();
  upperGeo.setAttribute('position', new THREE.Float32BufferAttribute(uPos, 3));
  upperGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uUv, 2));
  upperGeo.setIndex(uIdx);
  upperGeo.computeVertexNormals();
  const upperMesh = new THREE.Mesh(upperGeo, upperMat);
  upperMesh.castShadow = true;
  upperMesh.receiveShadow = true;
  shoe.add(upperMesh);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.01, 7, 16), upperMat);
  collar.rotation.x = Math.PI / 2 - 0.14;
  collar.scale.set(0.95, 1.18, 1.0);
  collar.position.set(0, 0.014, 0.016);
  shoe.add(collar);

  const tongueCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.025, -0.105),
    new THREE.Vector3(0, -0.004, -0.055),
    new THREE.Vector3(0, 0.022, -0.018),
  ]);
  const tongue = new THREE.Mesh(new THREE.TubeGeometry(tongueCurve, 8, 0.018, 6, false), upperMat);
  tongue.scale.set(1.25, 0.45, 1.0);
  shoe.add(tongue);

  const eyeletMat = new THREE.MeshStandardMaterial({
    color: '#9ea6b2',
    roughness: 0.35,
    metalness: 0.75,
  });
  for (let li = 0; li < 4; li++) {
    const lz = -0.036 - li * 0.018;
    const ly = 0.008 - li * 0.0068;
    const lw = 0.038 + li * 0.002;
    for (const ex of [-1, 1]) {
      const eyelet = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0024, 0.0024, 0.003, 6),
        eyeletMat,
      );
      eyelet.position.set(ex * lw * 0.5, ly + 0.001, lz);
      shoe.add(eyelet);
    }
    for (const cross of [-1, 1]) {
      const laceCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-lw * 0.48, ly, lz),
        new THREE.Vector3(0, ly + 0.0035, lz - cross * 0.008),
        new THREE.Vector3(lw * 0.48, ly - 0.002, lz - cross * 0.016),
      ]);
      shoe.add(new THREE.Mesh(new THREE.TubeGeometry(laceCurve, 6, 0.002, 5, false), laceMat));
    }
  }

  return shoe;
}

export function createSkinnedJeans(
  thighLen: number,
  shinLen: number,
  hipHalfW: number,
  pelvisBindY: number,
  mat: THREE.Material,
  _opts: { tailoredJeans?: boolean } = {},
): SkinnedJeansRig {
  const pos: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const skinIdx: number[] = [];
  const skinWts: number[] = [];
  const flexArr: number[] = [];
  const kneeLDelta: number[] = [];
  const kneeRDelta: number[] = [];

  const addVert = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    si: [number, number, number, number],
    sw: [number, number, number, number],
    fx: number,
    fy: number,
    fz: number,
    fw: number,
    kl: [number, number, number] = [0, 0, 0],
    kr: [number, number, number] = [0, 0, 0],
  ) => {
    const idx = pos.length / 3;
    pos.push(x, y, z);
    uvs.push(u, v);
    skinIdx.push(si[0], si[1], si[2], si[3]);
    skinWts.push(sw[0], sw[1], sw[2], sw[3]);
    flexArr.push(fx, fy, fz, fw);
    kneeLDelta.push(kl[0], kl[1], kl[2]);
    kneeRDelta.push(kr[0], kr[1], kr[2]);
    return idx;
  };

  const hipY = pelvisBindY - 0.02;
  const kneeY = hipY - thighLen;
  const ankleY = kneeY - shinLen;

  const N_PELVIS = 24;
  const pelvisRingsSpec = [
    { y: pelvisBindY + 0.095, rx: 0.144, rz: 0.104, seat: 0.006, v: 0.94, hipW: 0.0 },
    { y: pelvisBindY + 0.072, rx: 0.14, rz: 0.101, seat: 0.008, v: 0.89, hipW: 0.02 },
    { y: pelvisBindY + 0.025, rx: 0.162, rz: 0.116, seat: 0.016, v: 0.82, hipW: 0.1 },
    { y: pelvisBindY - 0.025, rx: 0.172, rz: 0.122, seat: 0.018, v: 0.76, hipW: 0.24 },
    { y: pelvisBindY - 0.068, rx: 0.168, rz: 0.114, seat: 0.01, v: 0.72, hipW: 0.42 },
  ];
  const pelvisRings: number[][] = [];
  for (let r = 0; r < pelvisRingsSpec.length; r++) {
    const S = pelvisRingsSpec[r];
    const ring: number[] = [];
    for (let k = 0; k < N_PELVIS; k++) {
      const ang = (k / N_PELVIS) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const x = ca * S.rx;
      const z = sa * S.rz + (sa > 0 ? Math.pow(sa, 2) * S.seat : 0);
      const sideBone = ca < 0 ? 1 : 4;
      const sideFrac = Math.min(1.0, Math.abs(ca) * 1.35) * S.hipW;
      const si: [number, number, number, number] = [0, sideBone, 0, 0];
      const sw: [number, number, number, number] = [1.0 - sideFrac, sideFrac, 0, 0];
      const hipFlex = sa < -0.15 && r >= 2 ? -sa * 0.55 : 0.0;
      ring.push(
        addVert(x, S.y, z, k / N_PELVIS, S.v, si, sw, 0, 0, hipFlex, ((ang / (Math.PI * 2)) + 1) % 1),
      );
    }
    pelvisRings.push(ring);
  }
  for (let r = 0; r < pelvisRings.length - 1; r++) {
    const rA = pelvisRings[r];
    const rB = pelvisRings[r + 1];
    const cy = (pelvisRingsSpec[r].y + pelvisRingsSpec[r + 1].y) * 0.5;
    for (let k = 0; k < N_PELVIS; k++) {
      pushOutwardQuad(indices, rA[k], rA[(k + 1) % N_PELVIS], rB[k], rB[(k + 1) % N_PELVIS], pos, 0, cy, 0);
    }
  }

  const pLast = pelvisRings[pelvisRings.length - 1];
  const sY = pelvisBindY - 0.095;
  const s1 = addVert(0, sY, 0.026, 0.5, 0.69, [0, 1, 4, 0], [0.76, 0.12, 0.12, 0], 0, 0, 0.3, 0.25);
  const s2 = addVert(0, sY - 0.004, 0.0, 0.5, 0.68, [0, 1, 4, 0], [0.74, 0.13, 0.13, 0], 0, 0, 0.4, 0.25);
  const s3 = addVert(0, sY, -0.026, 0.5, 0.69, [0, 1, 4, 0], [0.76, 0.12, 0.12, 0], 0, 0, 0.5, 0.75);

  const ringL0: number[] = [];
  for (let k = 6; k <= 18; k++) ringL0.push(pLast[k]);
  ringL0.push(s3, s2, s1);

  const ringR0: number[] = [];
  for (let k = 18; k < 24; k++) ringR0.push(pLast[k]);
  for (let k = 0; k <= 6; k++) ringR0.push(pLast[k]);
  ringR0.push(s1, s2, s3);

  const buildLegTube = (side: number, ring0: number[]) => {
    const isLeft = side < 0;
    const hipB = isLeft ? 1 : 4;
    const kneeB = isLeft ? 2 : 5;
    const ankleB = isLeft ? 3 : 6;
    const cx = side * hipHalfW;
    const N = 16;

    const stations = [
      { y: hipY - 0.09, rx: 0.08, rz: 0.082, wPel: 0.2, wHip: 0.8, wKnee: 0.0, wAnk: 0.0, v: 0.63 },
      { y: hipY - 0.17, rx: 0.075, rz: 0.076, wPel: 0.0, wHip: 1.0, wKnee: 0.0, wAnk: 0.0, v: 0.56 },
      { y: hipY - 0.26, rx: 0.068, rz: 0.07, wPel: 0.0, wHip: 1.0, wKnee: 0.0, wAnk: 0.0, v: 0.5 },
      { y: kneeY + 0.056, rx: 0.064, rz: 0.066, wPel: 0.0, wHip: 0.92, wKnee: 0.08, wAnk: 0.0, v: 0.46 },
      { y: kneeY + 0.028, rx: 0.062, rz: 0.065, wPel: 0.0, wHip: 0.74, wKnee: 0.26, wAnk: 0.0, v: 0.445 },
      { y: kneeY, rx: 0.061, rz: 0.066, wPel: 0.0, wHip: 0.5, wKnee: 0.5, wAnk: 0.0, v: 0.43 },
      { y: kneeY - 0.028, rx: 0.06, rz: 0.063, wPel: 0.0, wHip: 0.24, wKnee: 0.76, wAnk: 0.0, v: 0.415 },
      { y: kneeY - 0.056, rx: 0.06, rz: 0.061, wPel: 0.0, wHip: 0.06, wKnee: 0.94, wAnk: 0.0, v: 0.395 },
      { y: kneeY - 0.125, rx: 0.061, rz: 0.063, wPel: 0.0, wHip: 0.0, wKnee: 1.0, wAnk: 0.0, v: 0.31 },
      { y: kneeY - 0.22, rx: 0.054, rz: 0.055, wPel: 0.0, wHip: 0.0, wKnee: 1.0, wAnk: 0.0, v: 0.2 },
      { y: ankleY + 0.032, rx: 0.049, rz: 0.051, wPel: 0.0, wHip: 0.0, wKnee: 0.92, wAnk: 0.08, v: 0.08 },
      { y: ankleY + 0.012, rx: 0.054, rz: 0.056, wPel: 0.0, wHip: 0.0, wKnee: 0.75, wAnk: 0.25, v: 0.04 },
      { y: ankleY - 0.01, rx: 0.051, rz: 0.053, wPel: 0.0, wHip: 0.0, wKnee: 0.6, wAnk: 0.4, v: 0.01 },
      { y: ankleY - 0.014, rx: 0.039, rz: 0.041, wPel: 0.0, wHip: 0.0, wKnee: 0.6, wAnk: 0.4, v: 0.0 },
    ];

    const rings: number[][] = [ring0];
    for (const st of stations) {
      const ring: number[] = [];
      for (let k = 0; k < N; k++) {
        const ang = isLeft
          ? Math.PI * 0.5 + (k / N) * Math.PI * 2
          : Math.PI * 1.5 + (k / N) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const px = cx + ca * st.rx;
        const pz = sa * st.rz;

        let wH = st.wHip;
        let wK = st.wKnee;
        if (wH > 0 && wK > 0 && st.wPel === 0 && st.wAnk === 0) {
          const patellaBias = Math.max(0, -sa) * 0.08;
          wH = Math.min(1, Math.max(0, wH + (st.y >= kneeY ? patellaBias : -patellaBias)));
          wK = 1.0 - wH;
        }
        const si: [number, number, number, number] = [0, hipB, kneeB, ankleB];
        const sw: [number, number, number, number] = [st.wPel, wH, wK, st.wAnk];

        const dyKnee = st.y - kneeY;
        let kFlex = 0.0;
        const kDelta: [number, number, number] = [0, 0, 0];
        if (Math.abs(dyKnee) < 0.08) {
          const bell = Math.pow(Math.cos((dyKnee / 0.08) * Math.PI * 0.5), 2);
          const frontness = Math.max(0, -sa);
          const backness = Math.max(0, sa);
          kFlex = bell * (0.35 + 0.65 * backness);
          kDelta[2] =
            -0.015 * bell * frontness -
            0.013 * bell * backness +
            0.006 * bell * backness * Math.cos((dyKnee / 0.028) * Math.PI);
          kDelta[1] = -0.003 * bell * frontness;
          kDelta[0] = ca * 0.005 * bell;
        }
        const hipCrease = st.y > hipY - 0.14 && sa < -0.1 ? -sa * 0.65 : 0.0;
        const kl: [number, number, number] = isLeft ? kDelta : [0, 0, 0];
        const kr: [number, number, number] = isLeft ? [0, 0, 0] : kDelta;
        const uvPhase = ((ang / (Math.PI * 2)) + 1.0) % 1.0;
        ring.push(
          addVert(
            px,
            st.y,
            pz,
            uvPhase,
            st.v,
            si,
            sw,
            isLeft ? kFlex : 0.0,
            isLeft ? 0.0 : kFlex,
            hipCrease,
            uvPhase,
            kl,
            kr,
          ),
        );
      }
      rings.push(ring);
    }

    for (let r = 0; r < rings.length - 1; r++) {
      const rA = rings[r];
      const rB = rings[r + 1];
      let ccx = 0;
      let ccy = 0;
      let ccz = 0;
      for (let k = 0; k < N; k++) {
        ccx += (pos[rA[k] * 3] + pos[rB[k] * 3]) * 0.5;
        ccy += (pos[rA[k] * 3 + 1] + pos[rB[k] * 3 + 1]) * 0.5;
        ccz += (pos[rA[k] * 3 + 2] + pos[rB[k] * 3 + 2]) * 0.5;
      }
      ccx /= N;
      ccy /= N;
      ccz /= N;
      for (let k = 0; k < N; k++) {
        pushOutwardQuad(indices, rA[k], rA[(k + 1) % N], rB[k], rB[(k + 1) % N], pos, ccx, ccy, ccz);
      }
    }
  };

  buildLegTube(-1, ringL0);
  buildLegTube(1, ringR0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWts, 4));
  geo.setAttribute('aFlex', new THREE.Float32BufferAttribute(flexArr, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const nVerts = pos.length / 3;
  const basePos = new Float32Array(pos);
  const tPosL = new Float32Array(nVerts * 3);
  const tPosR = new Float32Array(nVerts * 3);
  for (let i = 0; i < nVerts * 3; i++) {
    tPosL[i] = basePos[i] + kneeLDelta[i];
    tPosR[i] = basePos[i] + kneeRDelta[i];
  }
  geo.morphAttributes.position = [
    new THREE.Float32BufferAttribute(tPosL, 3),
    new THREE.Float32BufferAttribute(tPosR, 3),
  ];

  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const pelvisBone = new THREE.Bone();
  pelvisBone.position.set(0, pelvisBindY, 0);
  const hipLBone = new THREE.Bone();
  hipLBone.position.set(-hipHalfW, hipY, 0);
  const kneeLBone = new THREE.Bone();
  kneeLBone.position.set(0, -thighLen, 0);
  const ankleLBone = new THREE.Bone();
  ankleLBone.position.set(0, -shinLen, 0);
  hipLBone.add(kneeLBone);
  kneeLBone.add(ankleLBone);

  const hipRBone = new THREE.Bone();
  hipRBone.position.set(hipHalfW, hipY, 0);
  const kneeRBone = new THREE.Bone();
  kneeRBone.position.set(0, -thighLen, 0);
  const ankleRBone = new THREE.Bone();
  ankleRBone.position.set(0, -shinLen, 0);
  hipRBone.add(kneeRBone);
  kneeRBone.add(ankleRBone);

  const bones = [pelvisBone, hipLBone, kneeLBone, ankleLBone, hipRBone, kneeRBone, ankleRBone];
  const skeleton = new THREE.Skeleton(bones);
  return {
    mesh,
    skeleton,
    bones: { pelvisBone, hipLBone, kneeLBone, ankleLBone, hipRBone, kneeRBone, ankleRBone },
  };
}

export function createSkinnedHoodie(
  upperArmLen: number,
  lowerArmLen: number,
  shoulderHalfW: number,
  torsoH: number,
  mat: THREE.Material,
  opts: SkinnedHoodieOpts = {},
): SkinnedHoodieRig {
  const pos: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const skinIdx: number[] = [];
  const skinWts: number[] = [];
  const flexArr: number[] = [];
  const elLDelta: number[] = [];
  const elRDelta: number[] = [];
  const waistDelta: number[] = [];

  const addVert = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    si: [number, number, number, number],
    sw: [number, number, number, number],
    fx = 0,
    fy = 0,
    fz = 0,
    fw = 0,
    eld: [number, number, number] = [0, 0, 0],
    erd: [number, number, number] = [0, 0, 0],
    wd: [number, number, number] = [0, 0, 0],
  ) => {
    const idx = pos.length / 3;
    pos.push(x, y, z);
    uvs.push(u, v);
    skinIdx.push(si[0], si[1], si[2], si[3]);
    skinWts.push(sw[0], sw[1], sw[2], sw[3]);
    flexArr.push(fx, fy, fz, fw);
    elLDelta.push(eld[0], eld[1], eld[2]);
    elRDelta.push(erd[0], erd[1], erd[2]);
    waistDelta.push(wd[0], wd[1], wd[2]);
    return idx;
  };

  const chestY = torsoH * 0.42;
  const shY = torsoH * 0.84;
  const armpitY = torsoH * 0.62;
  const topShoulderY = torsoH * 0.94;
  const collarY = torsoH * 0.99;

  const N = 28;
  const lowerSpecs = [
    { y: 0.015, rx: 0.148, rz: 0.106, wChest: 0.0, v: 0.02 },
    { y: torsoH * 0.16, rx: 0.142, rz: 0.102, wChest: 0.25, v: 0.16 },
    { y: torsoH * 0.32, rx: 0.148, rz: 0.106, wChest: 0.58, v: 0.32 },
    { y: torsoH * 0.47, rx: 0.158, rz: 0.114, wChest: 0.85, v: 0.47 },
    { y: armpitY, rx: 0.166, rz: 0.114, wChest: 0.96, v: 0.62 },
  ];
  const lowerRings: number[][] = [];
  for (let r = 0; r < lowerSpecs.length; r++) {
    const S = lowerSpecs[r];
    const ring: number[] = [];
    for (let k = 0; k < N; k++) {
      const ang = (k / N) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const fold = Math.sin(ang * 4.0 + S.v * 14.0) * 0.0035;
      const x = ca * S.rx + ca * fold;
      const z =
        sa * S.rz +
        (sa > 0 ? Math.sin(S.v * Math.PI) * 0.012 : -Math.sin(S.v * Math.PI) * 0.008) +
        sa * fold;
      const wBell = Math.max(0, 1.0 - Math.abs(S.v - 0.28) / 0.24);
      const wFlex = wBell * (sa < 0 ? 0.95 : 0.45);
      const wd: [number, number, number] = [
        ca * 0.004 * wBell,
        0,
        sa < 0 ? -0.01 * wBell + 0.005 * wBell * Math.cos(S.v * 42.0) : 0.004 * wBell,
      ];
      ring.push(
        addVert(
          x,
          S.y,
          z,
          k / N,
          S.v,
          [0, 1, 0, 0],
          [1.0 - S.wChest, S.wChest, 0, 0],
          0,
          0,
          wFlex,
          k / N,
          [0, 0, 0],
          [0, 0, 0],
          wd,
        ),
      );
    }
    lowerRings.push(ring);
  }
  for (let r = 0; r < lowerRings.length - 1; r++) {
    const rA = lowerRings[r];
    const rB = lowerRings[r + 1];
    const cy = (lowerSpecs[r].y + lowerSpecs[r + 1].y) * 0.5;
    for (let k = 0; k < N; k++) {
      pushOutwardQuad(indices, rA[k], rA[(k + 1) % N], rB[k], rB[(k + 1) % N], pos, 0, cy, 0);
    }
  }

  const armPitRing = lowerRings[lowerRings.length - 1];
  const uLevels = [
    { y: torsoH * 0.74, xScale: 0.96, zScale: 0.94, v: 0.74 },
    { y: torsoH * 0.86, xScale: 0.9, zScale: 0.82, v: 0.86 },
    { y: collarY, xScale: 0.5, zScale: 0.66, v: 0.99 },
  ];
  const backArcs: number[][] = [Array.from({ length: 9 }, (_, i) => armPitRing[3 + i])];
  const frontArcs: number[][] = [Array.from({ length: 9 }, (_, i) => armPitRing[17 + i])];

  for (let u = 0; u < uLevels.length; u++) {
    const L = uLevels[u];
    const bArc: number[] = [];
    for (let i = 0; i < 9; i++) {
      const k = 3 + i;
      const ang = (k / N) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const x = ca * 0.166 * L.xScale;
      const z = sa * 0.114 * L.zScale + (u < 2 ? 0.01 : 0.012);
      bArc.push(addVert(x, L.y, z, k / N, L.v, [1, 0, 0, 0], [1, 0, 0, 0]));
    }
    backArcs.push(bArc);

    const fArc: number[] = [];
    for (let i = 0; i < 9; i++) {
      const k = 17 + i;
      const ang = (k / N) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const x = ca * 0.166 * L.xScale;
      const z = sa * 0.114 * L.zScale - (u < 2 ? 0.008 : 0.006);
      const neckDip = u === 2 ? Math.cos(((i - 4) / 4) * Math.PI * 0.5) * 0.018 : 0;
      fArc.push(addVert(x, L.y - neckDip, z, k / N, L.v, [1, 0, 0, 0], [1, 0, 0, 0]));
    }
    frontArcs.push(fArc);
  }

  for (let u = 0; u < uLevels.length; u++) {
    const cy = (u === 0 ? armpitY : uLevels[u - 1].y + uLevels[u].y) * 0.5;
    for (let i = 0; i < 8; i++) {
      pushOutwardQuad(
        indices,
        backArcs[u][i],
        backArcs[u][i + 1],
        backArcs[u + 1][i],
        backArcs[u + 1][i + 1],
        pos,
        0,
        cy,
        0,
      );
      pushOutwardQuad(
        indices,
        frontArcs[u][i],
        frontArcs[u][i + 1],
        frontArcs[u + 1][i],
        frontArcs[u + 1][i + 1],
        pos,
        0,
        cy,
        0,
      );
    }
  }

  const topL = addVert(-shoulderHalfW * 0.9, topShoulderY, 0.0, 0.5, 0.91, [1, 2, 0, 0], [0.65, 0.35, 0, 0]);
  const topR = addVert(shoulderHalfW * 0.9, topShoulderY, 0.0, 0.0, 0.91, [1, 6, 0, 0], [0.65, 0.35, 0, 0]);

  pushOutwardTri(indices, backArcs[2][8], topL, backArcs[3][8], pos, -0.35, 1.0, 0.15);
  pushOutwardTri(indices, topL, frontArcs[2][0], frontArcs[3][0], pos, -0.35, 1.0, -0.15);
  pushOutwardTri(indices, topL, frontArcs[3][0], backArcs[3][8], pos, -0.2, 1.0, 0.0);

  pushOutwardTri(indices, backArcs[2][0], backArcs[3][0], topR, pos, 0.35, 1.0, 0.15);
  pushOutwardTri(indices, topR, frontArcs[3][8], frontArcs[2][8], pos, 0.35, 1.0, -0.15);
  pushOutwardTri(indices, topR, backArcs[3][0], frontArcs[3][8], pos, 0.2, 1.0, 0.0);

  const collarLoop = [...backArcs[3], ...frontArcs[3]];
  const collarTop: number[] = [];
  const collarIn: number[] = [];
  for (let i = 0; i < collarLoop.length; i++) {
    const vi = collarLoop[i];
    const x = pos[vi * 3];
    const y = pos[vi * 3 + 1];
    const z = pos[vi * 3 + 2];
    collarTop.push(addVert(x * 0.94, y + 0.018, z * 0.94, i / collarLoop.length, 1.0, [1, 0, 0, 0], [1, 0, 0, 0]));
    collarIn.push(addVert(x * 0.78, y - 0.015, z * 0.78, i / collarLoop.length, 0.96, [1, 0, 0, 0], [1, 0, 0, 0]));
  }
  for (let i = 0; i < collarLoop.length; i++) {
    const iN = (i + 1) % collarLoop.length;
    pushOutwardQuad(indices, collarLoop[i], collarLoop[iN], collarTop[i], collarTop[iN], pos, 0, collarY, 0);
    pushOutwardQuad(indices, collarTop[i], collarTop[iN], collarIn[i], collarIn[iN], pos, 0, collarY + 0.05, 0);
  }

  const armholeL = [
    armPitRing[11], armPitRing[12], armPitRing[13], armPitRing[14], armPitRing[15], armPitRing[16], armPitRing[17],
    frontArcs[1][0], frontArcs[2][0], topL, backArcs[2][8], backArcs[1][8],
  ];
  const armholeR = [
    armPitRing[25], armPitRing[26], armPitRing[27], armPitRing[0], armPitRing[1], armPitRing[2], armPitRing[3],
    backArcs[1][0], backArcs[2][0], topR, frontArcs[2][8], frontArcs[1][8],
  ];

  const A_POSE_RAD = 0.82;
  const buildSleeve = (side: number, holeRing: number[]) => {
    const isLeft = side < 0;
    const shB = isLeft ? 2 : 6;
    const elB = isLeft ? 3 : 7;
    const faB = isLeft ? 4 : 8;
    const wrB = isLeft ? 5 : 9;

    const shOrigin = new THREE.Vector3(side * shoulderHalfW, shY, 0);
    const dir = new THREE.Vector3(side * Math.sin(A_POSE_RAD), -Math.cos(A_POSE_RAD), 0).normalize();
    const axisX = new THREE.Vector3(Math.cos(A_POSE_RAD), side * Math.sin(A_POSE_RAD), 0).normalize();
    const axisZ = new THREE.Vector3(0, 0, 1);

    const maxLen = opts.shortSleeve ? upperArmLen * 0.56 : upperArmLen + lowerArmLen;
    const sleeveSteps = opts.shortSleeve
      ? [
          { d: 0.068, r: 0.056, wChest: 0.42, wSh: 0.58, wEl: 0, wFa: 0, wWr: 0 },
          { d: upperArmLen * 0.36, r: 0.054, wChest: 0.06, wSh: 0.94, wEl: 0, wFa: 0, wWr: 0 },
          { d: upperArmLen * 0.52, r: 0.055, wChest: 0.0, wSh: 1.0, wEl: 0, wFa: 0, wWr: 0 },
          { d: maxLen, r: 0.057, wChest: 0.0, wSh: 1.0, wEl: 0, wFa: 0, wWr: 0 },
          { d: maxLen - 0.012, r: 0.046, wChest: 0.0, wSh: 1.0, wEl: 0, wFa: 0, wWr: 0 },
        ]
      : [
          { d: 0.068, r: 0.057, wChest: 0.42, wSh: 0.58, wEl: 0, wFa: 0, wWr: 0 },
          { d: 0.12, r: 0.053, wChest: 0.08, wSh: 0.92, wEl: 0, wFa: 0, wWr: 0 },
          { d: upperArmLen * 0.68, r: 0.048, wChest: 0, wSh: 1.0, wEl: 0, wFa: 0, wWr: 0 },
          { d: upperArmLen - 0.048, r: 0.047, wChest: 0, wSh: 0.92, wEl: 0.08, wFa: 0, wWr: 0 },
          { d: upperArmLen - 0.024, r: 0.046, wChest: 0, wSh: 0.72, wEl: 0.28, wFa: 0, wWr: 0 },
          { d: upperArmLen, r: 0.046, wChest: 0, wSh: 0.5, wEl: 0.5, wFa: 0, wWr: 0 },
          { d: upperArmLen + 0.024, r: 0.045, wChest: 0, wSh: 0.26, wEl: 0.74, wFa: 0, wWr: 0 },
          { d: upperArmLen + 0.048, r: 0.045, wChest: 0, wSh: 0.06, wEl: 0.94, wFa: 0, wWr: 0 },
          { d: upperArmLen + lowerArmLen * 0.44, r: 0.042, wChest: 0, wSh: 0, wEl: 0.65, wFa: 0.35, wWr: 0 },
          { d: upperArmLen + lowerArmLen * 0.78, r: 0.039, wChest: 0, wSh: 0, wEl: 0.18, wFa: 0.82, wWr: 0 },
          { d: upperArmLen + lowerArmLen - 0.026, r: 0.038, wChest: 0, wSh: 0, wEl: 0, wFa: 0.55, wWr: 0.45 },
          { d: upperArmLen + lowerArmLen - 0.002, r: 0.034, wChest: 0, wSh: 0, wEl: 0, wFa: 0.2, wWr: 0.8 },
          { d: upperArmLen + lowerArmLen - 0.006, r: 0.026, wChest: 0, wSh: 0, wEl: 0, wFa: 0.15, wWr: 0.85 },
        ];

    const N_SL = holeRing.length;
    const holePts = holeRing.map(
      (vi) => new THREE.Vector3(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]),
    );
    const holeAngles = holePts.map((pt) => {
      const rel = pt.clone().sub(shOrigin);
      return Math.atan2(rel.dot(axisZ), rel.dot(axisX));
    });

    const rings: number[][] = [holeRing];
    for (let si = 0; si < sleeveSteps.length; si++) {
      const S = sleeveSteps[si];
      const center = shOrigin.clone().addScaledVector(dir, S.d);
      const ring: number[] = [];
      for (let k = 0; k < N_SL; k++) {
        const ang = holeAngles[k];
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const pt = center.clone().addScaledVector(axisX, ca * S.r).addScaledVector(axisZ, sa * S.r);

        let wSh = S.wSh;
        let wEl = S.wEl;
        const dyEl = S.d - upperArmLen;
        let elFlex = 0.0;
        const elDelta: [number, number, number] = [0, 0, 0];
        if (!opts.shortSleeve && Math.abs(dyEl) < 0.068) {
          const bell = Math.pow(Math.cos((dyEl / 0.068) * Math.PI * 0.5), 2);
          const frontness = Math.max(0, -sa);
          const backness = Math.max(0, sa);
          elFlex = bell * (0.35 + 0.65 * frontness);
          if (wSh > 0 && wEl > 0) {
            const bias = backness * 0.07;
            wSh = Math.min(1, Math.max(0, wSh + (dyEl <= 0 ? bias : -bias)));
            wEl = 1.0 - wSh;
          }
          const disp =
            (0.011 * backness + 0.008 * frontness) * bell +
            0.004 * frontness * bell * Math.cos((dyEl / 0.022) * Math.PI);
          elDelta[2] = disp * (backness > 0 ? 1 : 0.75);
          elDelta[0] = ca * 0.004 * bell;
        }

        let bindIdx: [number, number, number, number] = [shB, elB, faB, wrB];
        let bindWts: [number, number, number, number] = [wSh, wEl, S.wFa, S.wWr];
        if (S.wChest > 0) {
          bindIdx = [1, shB, 0, 0];
          bindWts = [S.wChest, 1.0 - S.wChest, 0, 0];
        }
        const uvPhase = ((ang / (Math.PI * 2)) + 1) % 1;
        ring.push(
          addVert(
            pt.x,
            pt.y,
            pt.z,
            uvPhase,
            Math.max(0, 1.0 - S.d / Math.max(0.1, upperArmLen + lowerArmLen)),
            bindIdx,
            bindWts,
            isLeft ? elFlex : 0,
            isLeft ? 0 : elFlex,
            0,
            uvPhase,
            isLeft ? elDelta : [0, 0, 0],
            isLeft ? [0, 0, 0] : elDelta,
          ),
        );
      }
      rings.push(ring);
    }

    for (let r = 0; r < rings.length - 1; r++) {
      const rA = rings[r];
      const rB = rings[r + 1];
      let ccx = 0;
      let ccy = 0;
      let ccz = 0;
      for (let k = 0; k < N_SL; k++) {
        ccx += (pos[rA[k] * 3] + pos[rB[k] * 3]) * 0.5;
        ccy += (pos[rA[k] * 3 + 1] + pos[rB[k] * 3 + 1]) * 0.5;
        ccz += (pos[rA[k] * 3 + 2] + pos[rB[k] * 3 + 2]) * 0.5;
      }
      ccx /= N_SL;
      ccy /= N_SL;
      ccz /= N_SL;
      for (let k = 0; k < N_SL; k++) {
        pushOutwardQuad(indices, rA[k], rA[(k + 1) % N_SL], rB[k], rB[(k + 1) % N_SL], pos, ccx, ccy, ccz);
      }
    }
  };

  buildSleeve(-1, armholeL);
  buildSleeve(1, armholeR);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWts, 4));
  geo.setAttribute('aFlex', new THREE.Float32BufferAttribute(flexArr, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const nVerts = pos.length / 3;
  const basePos = new Float32Array(pos);
  const tElL = new Float32Array(nVerts * 3);
  const tElR = new Float32Array(nVerts * 3);
  const tWaist = new Float32Array(nVerts * 3);
  for (let i = 0; i < nVerts * 3; i++) {
    tElL[i] = basePos[i] + elLDelta[i];
    tElR[i] = basePos[i] + elRDelta[i];
    tWaist[i] = basePos[i] + waistDelta[i];
  }
  geo.morphAttributes.position = [
    new THREE.Float32BufferAttribute(tElL, 3),
    new THREE.Float32BufferAttribute(tElR, 3),
    new THREE.Float32BufferAttribute(tWaist, 3),
  ];

  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const spineLowerBone = new THREE.Bone();
  spineLowerBone.position.set(0, 0, 0);
  const chestBone = new THREE.Bone();
  chestBone.position.set(0, chestY, 0);
  spineLowerBone.add(chestBone);

  const makeArmBones = (side: number) => {
    const sh = new THREE.Bone();
    sh.position.set(side * shoulderHalfW, shY - chestY, 0);
    sh.rotation.order = 'YXZ';
    sh.rotation.z = side * A_POSE_RAD;
    const el = new THREE.Bone();
    el.position.set(0, -upperArmLen, 0);
    el.rotation.order = 'YXZ';
    const fa = new THREE.Bone();
    fa.position.set(0, -lowerArmLen * 0.55, 0);
    const wr = new THREE.Bone();
    wr.position.set(0, -lowerArmLen * 0.45, 0);
    sh.add(el);
    el.add(fa);
    fa.add(wr);
    chestBone.add(sh);
    return { sh, el, fa, wr };
  };
  const armLBones = makeArmBones(-1);
  const armRBones = makeArmBones(1);

  const bones = [
    spineLowerBone,
    chestBone,
    armLBones.sh,
    armLBones.el,
    armLBones.fa,
    armLBones.wr,
    armRBones.sh,
    armRBones.el,
    armRBones.fa,
    armRBones.wr,
  ];
  const skeleton = new THREE.Skeleton(bones);

  let pocketMesh: THREE.SkinnedMesh | null = null;
  if (opts.hasPocket) {
    const pkPos: number[] = [];
    const pkUv: number[] = [];
    const pkIdx: number[] = [];
    const pkSi: number[] = [];
    const pkSw: number[] = [];
    const pkFl: number[] = [];
    const cols = 10;
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const vr = r / (rows - 1);
      const py = 0.056 + vr * 0.116;
      const vNorm = py / torsoH;
      const halfW = 0.092 - vr * 0.022;
      const rxAtY = 0.144 + Math.max(0, vNorm - 0.16) * 0.042;
      const rzAtY = 0.104 + Math.max(0, vNorm - 0.16) * 0.03;
      const bellyBow = Math.sin(vNorm * Math.PI) * 0.008;
      const wChest =
        py < torsoH * 0.16
          ? ((py - 0.015) / (torsoH * 0.16 - 0.015)) * 0.25
          : py < torsoH * 0.32
            ? 0.25 + ((py - torsoH * 0.16) / (torsoH * 0.16)) * 0.33
            : 0.58 + ((py - torsoH * 0.32) / (torsoH * 0.15)) * 0.27;
      for (let c = 0; c < cols; c++) {
        const uc = c / (cols - 1);
        const px = (uc - 0.5) * 2.0 * halfW;
        const edgeTuck = Math.sin(uc * Math.PI) * Math.sin(vr * Math.PI);
        const pz =
          -Math.sqrt(Math.max(0.01, 1.0 - (px / rxAtY) ** 2)) * rzAtY -
          bellyBow -
          0.01 -
          edgeTuck * 0.009;
        pkPos.push(px, py, pz);
        pkUv.push(uc, vr);
        pkSi.push(0, 1, 0, 0);
        pkSw.push(1.0 - Math.max(0, Math.min(1, wChest)), Math.max(0, Math.min(1, wChest)), 0, 0);
        pkFl.push(0, 0, 0, uc);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = (r + 1) * cols + c;
        const e = d + 1;
        pkIdx.push(a, d, b, b, d, e);
      }
    }
    const pkGeo = new THREE.BufferGeometry();
    pkGeo.setAttribute('position', new THREE.Float32BufferAttribute(pkPos, 3));
    pkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pkUv, 2));
    pkGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(pkSi, 4));
    pkGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(pkSw, 4));
    pkGeo.setAttribute('aFlex', new THREE.Float32BufferAttribute(pkFl, 4));
    pkGeo.setIndex(pkIdx);
    pkGeo.computeVertexNormals();
    pocketMesh = new THREE.SkinnedMesh(pkGeo, opts.pocketMat || mat);
    pocketMesh.castShadow = true;
    pocketMesh.frustumCulled = false;
  }

  return {
    mesh,
    pocketMesh,
    skeleton,
    bones: {
      spineLowerBone,
      chestBone,
      shL: armLBones.sh,
      elL: armLBones.el,
      faL: armLBones.fa,
      wrL: armLBones.wr,
      shR: armRBones.sh,
      elR: armRBones.el,
      faR: armRBones.fa,
      wrR: armRBones.wr,
    },
    aPoseRad: A_POSE_RAD,
  };
}

export function createSkinnedBareArm(
  side: number,
  upperLen: number,
  lowerLen: number,
  shoulderHalfW: number,
  shY: number,
  _chestY: number,
  mat: THREE.Material,
): THREE.SkinnedMesh {
  const A_POSE = 0.82;
  const shOrigin = new THREE.Vector3(side * shoulderHalfW, shY, 0);
  const dir = new THREE.Vector3(side * Math.sin(A_POSE), -Math.cos(A_POSE), 0).normalize();
  const axisX = new THREE.Vector3(Math.cos(A_POSE), side * Math.sin(A_POSE), 0).normalize();
  const axisZ = new THREE.Vector3(0, 0, 1);

  const pos: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const si: number[] = [];
  const sw: number[] = [];
  const fl: number[] = [];
  const elDelta: number[] = [];
  const N = 12;
  const steps = [
    { d: 0.0, r: 0.044, wSh: 1.0, wEl: 0, wFa: 0, wWr: 0 },
    { d: upperLen * 0.45, r: 0.042, wSh: 1.0, wEl: 0, wFa: 0, wWr: 0 },
    { d: upperLen - 0.042, r: 0.039, wSh: 0.9, wEl: 0.1, wFa: 0, wWr: 0 },
    { d: upperLen - 0.02, r: 0.038, wSh: 0.72, wEl: 0.28, wFa: 0, wWr: 0 },
    { d: upperLen, r: 0.038, wSh: 0.5, wEl: 0.5, wFa: 0, wWr: 0 },
    { d: upperLen + 0.02, r: 0.037, wSh: 0.25, wEl: 0.75, wFa: 0, wWr: 0 },
    { d: upperLen + 0.042, r: 0.037, wSh: 0.06, wEl: 0.94, wFa: 0, wWr: 0 },
    { d: upperLen + lowerLen * 0.48, r: 0.034, wSh: 0, wEl: 0.65, wFa: 0.35, wWr: 0 },
    { d: upperLen + lowerLen * 0.85, r: 0.028, wSh: 0, wEl: 0.15, wFa: 0.85, wWr: 0 },
    { d: upperLen + lowerLen, r: 0.025, wSh: 0, wEl: 0, wFa: 0.25, wWr: 0.75 },
  ];
  const rings: number[][] = [];
  for (let s = 0; s < steps.length; s++) {
    const S = steps[s];
    const c = shOrigin.clone().addScaledVector(dir, S.d);
    const ring: number[] = [];
    for (let k = 0; k < N; k++) {
      const ang = (k / N) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pt = c.clone().addScaledVector(axisX, ca * S.r).addScaledVector(axisZ, sa * S.r);
      ring.push(pos.length / 3);
      pos.push(pt.x, pt.y, pt.z);
      uvs.push(k / N, 1.0 - S.d / (upperLen + lowerLen));
      si.push(side < 0 ? 2 : 6, side < 0 ? 3 : 7, side < 0 ? 4 : 8, side < 0 ? 5 : 9);
      sw.push(S.wSh, S.wEl, S.wFa, S.wWr);
      fl.push(0, 0, 0, 0);
      const dyEl = S.d - upperLen;
      if (Math.abs(dyEl) < 0.055) {
        const bell = Math.pow(Math.cos((dyEl / 0.055) * Math.PI * 0.5), 2);
        elDelta.push(
          ca * 0.003 * bell,
          0,
          (0.009 * Math.max(0, sa) + 0.006 * Math.max(0, -sa)) * bell,
        );
      } else {
        elDelta.push(0, 0, 0);
      }
    }
    rings.push(ring);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const rA = rings[r];
    const rB = rings[r + 1];
    let ccx = 0;
    let ccy = 0;
    let ccz = 0;
    for (let k = 0; k < N; k++) {
      ccx += (pos[rA[k] * 3] + pos[rB[k] * 3]) * 0.5;
      ccy += (pos[rA[k] * 3 + 1] + pos[rB[k] * 3 + 1]) * 0.5;
      ccz += (pos[rA[k] * 3 + 2] + pos[rB[k] * 3 + 2]) * 0.5;
    }
    ccx /= N;
    ccy /= N;
    ccz /= N;
    for (let k = 0; k < N; k++) {
      pushOutwardQuad(indices, rA[k], rA[(k + 1) % N], rB[k], rB[(k + 1) % N], pos, ccx, ccy, ccz);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setAttribute('aFlex', new THREE.Float32BufferAttribute(fl, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const tPos = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i++) tPos[i] = pos[i] + elDelta[i];
  geo.morphAttributes.position = [new THREE.Float32BufferAttribute(tPos, 3)];
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export function createTaperedLimbGeo(
  len: number,
  radiiStops: [number, number][],
  radialSegs = 12,
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = radiiStops.length - 1; i >= 0; i--) {
    const [t, r] = radiiStops[i];
    pts.push(new THREE.Vector2(Math.max(0.0, r), -t * len));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

function createHeroDeterministicRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createGripTapeMaps(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const w = 128;
  const h = 256;
  const cCan = document.createElement('canvas');
  cCan.width = w;
  cCan.height = h;
  const rCan = document.createElement('canvas');
  rCan.width = w;
  rCan.height = h;
  const cCtx = cCan.getContext('2d')!;
  const rCtx = rCan.getContext('2d')!;
  const cImg = cCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const rng = createHeroDeterministicRng(7101);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const u = x / (w - 1);
      const v = y / (h - 1);
      // Subtle worn center foot-placement scuff + crisp silicon-carbide grit speckle
      const edgeWear = Math.min(1, Math.min(u, 1 - u) * 7.5);
      const scuff =
        Math.exp(-Math.pow((v - 0.27) / 0.14, 2) - Math.pow((u - 0.5) / 0.34, 2)) * 18 +
        Math.exp(-Math.pow((v - 0.72) / 0.15, 2) - Math.pow((u - 0.5) / 0.34, 2)) * 16;
      const n = rng();
      const grit = n > 0.88 ? 42 : n > 0.62 ? 16 : n < 0.12 ? -10 : 0;
      const base = Math.max(12, Math.min(115, 28 + grit + scuff * 0.55 + (1 - edgeWear) * 14));
      cImg.data[i] = base;
      cImg.data[i + 1] = base + 1;
      cImg.data[i + 2] = base + 3;
      cImg.data[i + 3] = 255;

      const rv = Math.max(185, Math.min(255, Math.round(238 - scuff * 0.9 - (n > 0.9 ? 28 : 0))));
      rImg.data[i] = rv;
      rImg.data[i + 1] = rv;
      rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const roughnessMap = new THREE.CanvasTexture(rCan);
  roughnessMap.anisotropy = 2;
  return { map, roughnessMap };
}

function createUrethaneWheelMaps(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const s = 128;
  const cCan = document.createElement('canvas');
  cCan.width = s;
  cCan.height = s;
  const rCan = document.createElement('canvas');
  rCan.width = s;
  rCan.height = s;
  const cCtx = cCan.getContext('2d')!;
  const rCtx = rCan.getContext('2d')!;
  const rng = createHeroDeterministicRng(7209);
  for (let y = 0; y < s; y++) {
    const v = y / (s - 1);
    const band = Math.abs(v - 0.5) * 2.0; // 0 center contact patch, 1 edges
    const dirt = (1.0 - band) * 0.24;
    const r = Math.round(235 - dirt * 46 + (rng() - 0.5) * 10);
    const g = Math.round(132 - dirt * 38 + (rng() - 0.5) * 8);
    const b = Math.round(38 - dirt * 16 + (rng() - 0.5) * 6);
    cCtx.fillStyle = `rgb(${Math.max(40, r)},${Math.max(25, g)},${Math.max(12, b)})`;
    cCtx.fillRect(0, y, s, 1);

    const rv = Math.round(92 + (1 - band) * 64 + (rng() - 0.5) * 16);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, s, 1);
  }
  // Subtle micro-scuff streaks around wheel circumference
  cCtx.fillStyle = 'rgba(65,38,20,0.16)';
  for (let k = 0; k < 28; k++) {
    cCtx.fillRect(Math.floor(rng() * s), Math.floor(rng() * s), 6 + Math.floor(rng() * 14), 1);
  }
  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  const roughnessMap = new THREE.CanvasTexture(rCan);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  return { map, roughnessMap };
}

function createBoardContactAOTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const can = document.createElement('canvas');
  can.width = w;
  can.height = h;
  const ctx = can.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft wide deck penumbra
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(0.86, 1.0);
  const outer = ctx.createRadialGradient(0, 0, h * 0.05, 0, 0, h * 0.48);
  outer.addColorStop(0.0, 'rgba(6,8,12,0.80)');
  outer.addColorStop(0.32, 'rgba(6,8,12,0.52)');
  outer.addColorStop(0.65, 'rgba(6,8,12,0.18)');
  outer.addColorStop(1.0, 'rgba(6,8,12,0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, h * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Four subtle wheel-contact micro-pools anchoring tires to wet road
  const wheelPts: [number, number][] = [
    [w * 0.27, h * 0.23],
    [w * 0.73, h * 0.23],
    [w * 0.27, h * 0.77],
    [w * 0.73, h * 0.77],
  ];
  for (const [wx, wy] of wheelPts) {
    const wg = ctx.createRadialGradient(wx, wy, 1, wx, wy, 18);
    wg.addColorStop(0.0, 'rgba(4,5,8,0.68)');
    wg.addColorStop(0.55, 'rgba(4,5,8,0.28)');
    wg.addColorStop(1.0, 'rgba(4,5,8,0.0)');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(wx, wy, 18, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(can);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBackpackCanvasMaps(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const s = 256;
  const cCan = document.createElement('canvas');
  cCan.width = s;
  cCan.height = s;
  const rCan = document.createElement('canvas');
  rCan.width = s;
  rCan.height = s;
  const cCtx = cCan.getContext('2d')!;
  const rCtx = rCan.getContext('2d')!;
  const cImg = cCtx.createImageData(s, s);
  const rImg = rCtx.createImageData(s, s);
  const rng = createHeroDeterministicRng(7331);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      // Ripstop/cordura cross-hatch canvas weave with slight sheen breakup
      const warp = Math.sin(x * 1.45) * 0.5 + 0.5;
      const weft = Math.sin(y * 1.45) * 0.5 + 0.5;
      const rip = ((x & 15) === 0 || (y & 15) === 0) ? 16 : 0;
      const grain = (rng() - 0.5) * 14;
      const lum = Math.max(42, Math.min(118, 66 + (warp * 0.5 + weft * 0.5) * 18 + rip + grain));
      cImg.data[i] = Math.round(lum * 0.96);
      cImg.data[i + 1] = Math.round(lum * 1.0);
      cImg.data[i + 2] = Math.round(lum * 1.08);
      cImg.data[i + 3] = 255;

      const rv = Math.max(155, Math.min(248, Math.round(212 - (warp * weft) * 32 - rip * 1.6 + grain * 0.8)));
      rImg.data[i] = rv;
      rImg.data[i + 1] = rv;
      rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.anisotropy = 4;
  const roughnessMap = new THREE.CanvasTexture(rCan);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  return { map, roughnessMap };
}

export function buildHeroSkater(
  assets: LoadedAssets,
  contactShadowTex: THREE.Texture,
  scene: THREE.Scene,
): HeroSkaterHandle {
  const skaterRoot = new THREE.Group();
  scene.add(skaterRoot);

  const boardGroup = new THREE.Group();
  boardGroup.name = 'skaterBoard';
  skaterRoot.add(boardGroup);

  const deckWoodPBR = clonePBRSet(assets.scannedWood, 1, 2, assets.maxAniso);
  const deckWoodMat = new THREE.MeshStandardMaterial({
    map: deckWoodPBR.map,
    roughnessMap: deckWoodPBR.roughnessMap,
    normalMap: deckWoodPBR.normalMap,
    color: new THREE.Color('#c98e54').multiplyScalar(1.45),
    roughness: 0.85,
  });
  const gripMaps = createGripTapeMaps();
  const gripMat = new THREE.MeshStandardMaterial({
    map: gripMaps.map,
    roughnessMap: gripMaps.roughnessMap,
    color: '#d8dbe2',
    roughness: 1.0,
    metalness: 0.04,
    envMapIntensity: 0.35,
  });
  const truckMat = new THREE.MeshStandardMaterial({
    color: '#c8d0d8',
    roughness: 0.25,
    metalness: 0.85,
    envMapIntensity: 1.4,
  });
  const wheelMaps = createUrethaneWheelMaps();
  const wheelMat = new THREE.MeshStandardMaterial({
    map: wheelMaps.map,
    roughnessMap: wheelMaps.roughnessMap,
    color: '#f2f0ec',
    roughness: 0.92,
    metalness: 0.05,
    envMapIntensity: 0.65,
  });

  const deckLen = 1.02;
  const deckW = 0.25;
  const wheelR = 0.038;
  const deckY = wheelR * 2 + 0.032;

  const deckWood = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.016, deckLen), deckWoodMat);
  deckWood.position.y = deckY;
  deckWood.castShadow = true;
  boardGroup.add(deckWood);

  const gripTape = new THREE.Mesh(
    new THREE.BoxGeometry(deckW * 0.95, 0.004, deckLen * 0.96),
    gripMat,
  );
  gripTape.position.y = deckY + 0.01;
  boardGroup.add(gripTape);

  const boardWheels: THREE.Mesh[] = [];
  for (const tz of [-0.36, 0.36]) {
    const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8), truckMat);
    hanger.rotation.z = Math.PI / 2;
    hanger.position.set(0, wheelR, tz);
    boardGroup.add(hanger);

    const baseplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.08), truckMat);
    baseplate.position.set(0, wheelR + 0.032, tz);
    boardGroup.add(baseplate);

    for (const wx of [-0.12, 0.12]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.048, 14), wheelMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, wheelR, tz);
      w.castShadow = true;
      w.userData.noBatch = true;
      boardGroup.add(w);
      boardWheels.push(w);
    }
  }

  const boardAOTex = createBoardContactAOTexture();
  const boardContactMat = new THREE.MeshBasicMaterial({
    map: boardAOTex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const boardContactShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 1.32), boardContactMat);
  boardContactShadow.name = 'boardContactAO';
  boardContactShadow.rotation.x = -Math.PI / 2;
  boardContactShadow.position.set(0, 0.010, 0);
  boardContactShadow.renderOrder = 2;
  boardGroup.add(boardContactShadow);

  const skaterAOShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.88, 1.56),
    new THREE.MeshBasicMaterial({
      map: boardAOTex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  skaterAOShadow.rotation.x = -Math.PI / 2;
  skaterAOShadow.position.set(0, 0.008, 0.02);
  skaterAOShadow.renderOrder = 1;
  boardGroup.add(skaterAOShadow);

  const deckTopY = deckY + 0.012;
  const shoeShadowGeo = new THREE.PlaneGeometry(0.18, 0.3);
  const shoeShadowMatF = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const shoeShadowMatB = shoeShadowMatF.clone();
  const shoeShadowF = new THREE.Mesh(shoeShadowGeo, shoeShadowMatF);
  shoeShadowF.rotation.x = -Math.PI / 2;
  shoeShadowF.position.set(0, deckTopY + 0.001, -0.24);
  shoeShadowF.userData.noBatch = true;
  boardGroup.add(shoeShadowF);
  const shoeShadowB = new THREE.Mesh(shoeShadowGeo, shoeShadowMatB);
  shoeShadowB.rotation.x = -Math.PI / 2;
  shoeShadowB.position.set(0, deckTopY + 0.001, 0.25);
  shoeShadowB.userData.noBatch = true;
  boardGroup.add(shoeShadowB);

  const hoodiePBR = assets.scannedFleece;
  const hoodieMat = createWovenFabricPBR(hoodiePBR, new THREE.Color('#ae1d22'), 'fleece', {
    normalScale: 0.42,
    sheen: 0.48,
    sheenRoughness: 0.62,
    sheenColor: '#f0958e',
    repeatX: 3.2,
    repeatY: 3.2,
  });
  const hoodieLiningMat = new THREE.MeshPhysicalMaterial({
    map: hoodiePBR.map,
    roughnessMap: hoodiePBR.roughnessMap,
    color: new THREE.Color('#701418'),
    roughness: 0.96,
    sheen: 0.40,
    sheenRoughness: 0.66,
    sheenColor: '#c95c57',
    transmission: 0.0,
    envMapIntensity: 0.24,
  });
  const cuffMat = createWovenFabricPBR(hoodiePBR, new THREE.Color('#92191d'), 'rib', {
    normalScale: 0.38,
    doubleSide: true,
    sheen: 0.56,
    sheenRoughness: 0.62,
    sheenColor: '#e07b74',
    repeatX: 2.5,
    repeatY: 1.0,
  });
  const drawStringMat = createWovenFabricPBR(hoodiePBR, new THREE.Color('#ded8ce'), 'cord', {
    normalScale: 0.72,
    sheen: 0.44,
    sheenRoughness: 0.66,
    sheenColor: '#f5f0e8',
    envMapIntensity: 0.34,
    useFlexAttr: false,
  });

  const jeansPBR = assets.scannedDenim;
  const jeansMat = createWovenFabricPBR(jeansPBR, new THREE.Color('#3a4557'), 'denim', {
    normalScale: 0.55,
    tailoredJeans: true,
    sheen: 0.36,
    sheenRoughness: 0.64,
    sheenColor: '#8ca0ba',
    repeatX: 4.0,
    repeatY: 6.0,
  });

  const backpackPBR = clonePBRSet(assets.scannedFleece, 1.8, 1.8, assets.maxAniso);
  const backpackCanvas = createBackpackCanvasMaps();
  const backpackMat = new THREE.MeshStandardMaterial({
    map: backpackCanvas.map,
    roughnessMap: backpackCanvas.roughnessMap,
    normalMap: backpackPBR.normalMap,
    color: new THREE.Color('#a4acb8'),
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 0.90,
    metalness: 0.08,
    envMapIntensity: 0.56,
  });
  const packAccentMat = new THREE.MeshStandardMaterial({
    color: '#a8b0bc',
    roughness: 0.24,
    metalness: 0.86,
    envMapIntensity: 1.38,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: '#ecece6',
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: 0.9,
    clearcoatRoughness: 0.10,
    transmission: 0.0,
    envMapIntensity: 1.05,
  });
  const helmetFoamMat = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.94 });
  const skaterSkinHex = '#9c6644';
  const skinMat = createHeroSkinBodyPBR(skaterSkinHex, 4100);
  const faceSkinMat = createHeroFaceSkinPBR(skaterSkinHex, 4150);
  const heroEyeMat = createHeroEyePBR('#6d4124');
  const hairDarkMat = new THREE.MeshStandardMaterial({ color: '#1f1612', roughness: 0.86 });
  const shoeUpperMat = new THREE.MeshStandardMaterial({
    color: '#24272e',
    roughness: 0.86,
    envMapIntensity: 0.32,
  });
  const shoeSoleMat = new THREE.MeshStandardMaterial({
    color: '#ded9ce',
    roughness: 0.84,
    envMapIntensity: 0.28,
  });
  const shoeLaceMat = new THREE.MeshStandardMaterial({ color: '#f0ede4', roughness: 0.78 });

  const riderRig = new THREE.Group();
  riderRig.name = 'skaterRiderRig';
  boardGroup.add(riderRig);

  const THIGH_LEN = 0.36;
  const SHIN_LEN = 0.36;
  const PELVIS_BIND_Y = deckTopY + 0.56;
  const HIP_HALF_W = 0.095;

  const jeansRig = createSkinnedJeans(THIGH_LEN, SHIN_LEN, HIP_HALF_W, PELVIS_BIND_Y, jeansMat, {
    tailoredJeans: true,
  });
  riderRig.add(jeansRig.bones.pelvisBone);
  riderRig.add(jeansRig.bones.hipLBone);
  riderRig.add(jeansRig.bones.hipRBone);
  riderRig.add(jeansRig.mesh);
  riderRig.updateMatrixWorld(true);
  jeansRig.mesh.bind(jeansRig.skeleton);

  const pelvis = jeansRig.bones.pelvisBone;

  const spine = new THREE.Group();
  spine.position.set(0, 0.04, 0);
  pelvis.add(spine);

  const UPPER_ARM_LEN = 0.26;
  const LOWER_ARM_LEN = 0.235;
  const SHOULDER_HALF_W = 0.174;
  const TORSO_H = 0.455;
  const hoodieRig = createSkinnedHoodie(
    UPPER_ARM_LEN,
    LOWER_ARM_LEN,
    SHOULDER_HALF_W,
    TORSO_H,
    hoodieMat,
    { hasPocket: true, pocketMat: cuffMat },
  );
  spine.add(hoodieRig.bones.spineLowerBone);
  spine.add(hoodieRig.mesh);
  if (hoodieRig.pocketMesh) spine.add(hoodieRig.pocketMesh);
  spine.updateMatrixWorld(true);
  hoodieRig.mesh.bind(hoodieRig.skeleton);
  if (hoodieRig.pocketMesh) hoodieRig.pocketMesh.bind(hoodieRig.skeleton);

  // Deterministic thick-walled Verlet Cloth Hoodie Hem Cuff (28x7 particles, 4 iters, solid bevel rim)
  const hemHandle = createHeroHemCloth(spine, cuffMat);
  const hemCloth = hemHandle.cloth;

  // Deterministic braided Verlet Cloth Hoodie Drawstrings
  const drawstringsHandle = createHeroDrawstringCloths(
    spine,
    hoodieRig.bones.chestBone,
    drawStringMat,
    packAccentMat,
    TORSO_H,
  );
  const drawstringCloths = drawstringsHandle.items;

  // Tailored flat-folded hoodie collar + resting hood
  const chestY = TORSO_H * 0.42;
  const hoodGroup = new THREE.Group();
  hoodGroup.name = 'skaterHood';
  hoodGroup.position.set(0, TORSO_H * 0.96 - chestY, 0.02);
  hoodieRig.bones.chestBone.add(hoodGroup);

  const collarBaseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.028, -0.015, -0.095),
    new THREE.Vector3(-0.072, 0.005, -0.04),
    new THREE.Vector3(-0.076, 0.012, 0.025),
    new THREE.Vector3(0.0, 0.008, 0.068),
    new THREE.Vector3(0.076, 0.012, 0.025),
    new THREE.Vector3(0.072, 0.005, -0.04),
    new THREE.Vector3(0.028, -0.015, -0.095),
  ]);
  const collarRollGeo = new THREE.TubeGeometry(collarBaseCurve, 22, 0.015, 7, false);
  collarRollGeo.setAttribute(
    'aFlex',
    new THREE.BufferAttribute(new Float32Array(collarRollGeo.attributes.position.count * 4), 4),
  );
  const collarRoll = new THREE.Mesh(collarRollGeo, hoodieMat);
  collarRoll.scale.set(1.0, 0.72, 1.0);
  collarRoll.castShadow = true;
  hoodGroup.add(collarRoll);

  const hoodDrapeGeo = new THREE.CylinderGeometry(
    0.074,
    0.112,
    0.145,
    16,
    5,
    true,
    -Math.PI * 0.56,
    Math.PI * 1.12,
  );
  const hdPos = hoodDrapeGeo.attributes.position;
  for (let i = 0; i < hdPos.count; i++) {
    const vx = hdPos.getX(i);
    const vy = hdPos.getY(i);
    const vz = hdPos.getZ(i);
    const t = (0.0725 - vy) / 0.145;
    const flatFold = 1.0 - t * 0.34;
    hdPos.setXYZ(i, vx * (1.0 - t * 0.18), vy, vz * 0.56 * flatFold + t * 0.068);
  }
  hoodDrapeGeo.computeVertexNormals();
  const hoodDrapeMat = createWovenFabricPBR(hoodiePBR, new THREE.Color('#ae1d22'), 'fleece', {
    normalScale: 0.42,
    doubleSide: true,
    sheen: 0.48,
    sheenRoughness: 0.62,
    sheenColor: '#f0958e',
    repeatX: 3.2,
    repeatY: 3.2,
    useFlexAttr: false,
  });
  const hoodDrape = new THREE.Mesh(hoodDrapeGeo, hoodDrapeMat);
  hoodDrape.position.set(0, -0.048, 0.036);
  hoodDrape.rotation.x = 0.58;
  hoodDrape.castShadow = true;
  hoodGroup.add(hoodDrape);

  const hoodInner = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 6), hoodieLiningMat);
  hoodInner.position.set(0, -0.022, 0.046);
  hoodInner.scale.set(1.08, 0.45, 0.85);
  hoodGroup.add(hoodInner);

  // Ergonomic Skater Daypack + Straps
  const backpack = new THREE.Group();
  backpack.name = 'skaterBackpack';
  backpack.position.set(0.0, 0.02, 0.142);
  hoodieRig.bones.chestBone.add(backpack);

  const packGeo = new THREE.CylinderGeometry(0.11, 0.132, 0.33, 18, 8);
  const pkPos = packGeo.attributes.position;
  for (let i = 0; i < pkPos.count; i++) {
    let x = pkPos.getX(i);
    const y = pkPos.getY(i);
    let z = pkPos.getZ(i);
    const vn = (y + 0.165) / 0.33;
    const sagBulge = 1.0 + (1.0 - vn) * 0.22;
    const roundSq = Math.pow(Math.abs(x / 0.132), 2.4) + Math.pow(Math.abs(z / 0.132), 2.4);
    x *=
      1.14 *
      (0.86 + 0.16 * Math.sin(vn * Math.PI)) *
      (1.0 - Math.min(0.12, roundSq * 0.06));
    z *= 0.62 * sagBulge;
    if (z < 0) z *= 0.4;
    pkPos.setXYZ(i, x, y, z);
  }
  packGeo.computeVertexNormals();
  const packMain = new THREE.Mesh(packGeo, backpackMat);
  packMain.castShadow = true;
  backpack.add(packMain);

  const packPocketGeo = new THREE.CylinderGeometry(0.082, 0.094, 0.15, 14);
  const pkpPos = packPocketGeo.attributes.position;
  for (let i = 0; i < pkpPos.count; i++) pkpPos.setZ(i, pkpPos.getZ(i) * 0.42);
  packPocketGeo.computeVertexNormals();
  const packPocket = new THREE.Mesh(packPocketGeo, backpackMat);
  packPocket.position.set(0, -0.062, 0.066);
  packPocket.scale.set(1.16, 1.0, 1.0);
  packPocket.castShadow = true;
  backpack.add(packPocket);

  const weltTopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.085, 0.085, 0.062),
    new THREE.Vector3(0, 0.102, 0.075),
    new THREE.Vector3(0.085, 0.085, 0.062),
  ]);
  backpack.add(
    new THREE.Mesh(new THREE.TubeGeometry(weltTopCurve, 10, 0.0045, 5, false), packAccentMat),
  );
  const weltFrontCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.072, -0.008, 0.088),
    new THREE.Vector3(0, -0.002, 0.098),
    new THREE.Vector3(0.072, -0.008, 0.088),
  ]);
  backpack.add(
    new THREE.Mesh(new THREE.TubeGeometry(weltFrontCurve, 10, 0.004, 5, false), packAccentMat),
  );
  const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.02, 0.008), packAccentMat);
  zipPull.position.set(0.036, -0.016, 0.1);
  backpack.add(zipPull);

  const haulLoop = new THREE.Mesh(
    new THREE.TorusGeometry(0.032, 0.007, 6, 12, Math.PI),
    backpackMat,
  );
  haulLoop.position.set(0, 0.168, 0.018);
  backpack.add(haulLoop);

  for (const sx of [-1, 1]) {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.072, 0.165, 0.132),
      new THREE.Vector3(sx * 0.118, 0.222, 0.024),
      new THREE.Vector3(sx * 0.136, 0.140, -0.118),
      new THREE.Vector3(sx * 0.148, 0.012, -0.124),
      new THREE.Vector3(sx * 0.164, -0.095, -0.008),
      new THREE.Vector3(sx * 0.114, -0.120, 0.126),
    ]);
    const strapMesh = new THREE.Mesh(
      new THREE.TubeGeometry(strapCurve, 18, 0.0105, 6, false),
      backpackMat,
    );
    strapMesh.castShadow = true;
    hoodieRig.bones.chestBone.add(strapMesh);
  }

  // Neck + Sculpted Head + Skate Helmet + Hair Cards + Y-Straps
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, TORSO_H * 0.96 - chestY, -0.01);
  hoodieRig.bones.chestBone.add(neckGroup);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.054, 0.096, 12), skinMat);
  neckMesh.position.set(0, 0.036, 0);
  neckGroup.add(neckMesh);

  const headCenter = new THREE.Group();
  headCenter.name = 'skaterHeadCenter';
  headCenter.position.set(0, 0.124, -0.01);
  neckGroup.add(headCenter);

  const skaterHead = createSculptedHeadGroup(faceSkinMat, hairDarkMat, skaterSkinHex, {
    dirZ: -1,
    headRadius: 0.088,
    jawWidth: 0.98,
    noseWidth: 1.0,
    browScale: 1.02,
    heroDetail: true,
    eyeMat: heroEyeMat,
    bodySkinMat: skinMat,
  });
  headCenter.add(skaterHead);

  // Store world anchors cleanly for debug close-up camera presets (Face 2x / Cloth 2x)
  skaterRoot.userData.headAnchor = headCenter;
  skaterRoot.userData.clothAnchor = spine;

  const skaterHairCards = addSkaterHelmetHairCards(
    skaterHead.userData.yawWrap as THREE.Group,
    '#1b1615',
    6540,
  );
  for (const hc of skaterHairCards) {
    hc.pivot.userData.noBatch = true;
    hc.pivot.traverse((o) => {
      o.userData.noBatch = true;
    });
  }

  const helmetGroup = new THREE.Group();
  // Head faces -Z (dirZ=-1): positive rotation.x tilts front brim UP above eyebrows and hugs back rim to nape
  helmetGroup.position.set(0, 0.050, 0.014);
  helmetGroup.rotation.x = 0.25;
  headCenter.add(helmetGroup);

  const helmetGeo = new THREE.SphereGeometry(0.106, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const hPos = helmetGeo.attributes.position;
  const ventCenters: [number, number, number][] = [
    [-0.038, 0.088, -0.034],
    [0.038, 0.088, -0.034],
    [-0.04, 0.093, 0.016],
    [0.04, 0.093, 0.016],
    [-0.036, 0.074, 0.062],
    [0.036, 0.074, 0.062],
  ];
  for (let i = 0; i < hPos.count; i++) {
    let vx = hPos.getX(i);
    let vy = hPos.getY(i);
    let vz = hPos.getZ(i);
    for (const [cx, cy, cz] of ventCenters) {
      const dx = (vx - cx) / 0.014;
      const dy = (vy - cy) / 0.023;
      const dz = (vz - cz) / 0.021;
      const dist2 = dx * dx + dy * dy + dz * dz;
      if (dist2 < 1.0) {
        const indent = (1.0 - dist2) * 0.01;
        const r = Math.hypot(vx, vy, vz) || 1;
        vx -= (vx / r) * indent;
        vy -= (vy / r) * indent;
        vz -= (vz / r) * indent;
      }
    }
    hPos.setXYZ(i, vx, vy, vz);
  }
  helmetGeo.computeVertexNormals();
  const helmetShell = new THREE.Mesh(helmetGeo, helmetMat);
  helmetShell.scale.set(0.94, 0.92, 1.06);
  helmetShell.castShadow = true;
  helmetGroup.add(helmetShell);

  const helmetLiner = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.59),
    helmetFoamMat,
  );
  helmetLiner.scale.set(0.94, 0.92, 1.06);
  helmetGroup.add(helmetLiner);

  const helmetRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.102, 0.0095, 6, 22),
    helmetFoamMat,
  );
  helmetRim.rotation.x = Math.PI / 2;
  helmetRim.scale.set(0.94, 1.06, 1.0);
  helmetRim.position.set(0, -0.036, 0);
  helmetGroup.add(helmetRim);

  for (const sx of [-1, 1]) {
    const yNode = new THREE.Vector3(sx * 0.076, -0.068, -0.01);
    const strapF = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.084, -0.018, -0.034),
      yNode,
      new THREE.Vector3(sx * 0.036, -0.098, -0.026),
      new THREE.Vector3(0, -0.102, -0.028),
    ]);
    const strapR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.084, -0.018, 0.034),
      yNode,
    ]);
    helmetGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(strapF, 10, 0.0046, 5, false), helmetFoamMat),
    );
    helmetGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(strapR, 6, 0.0046, 5, false), helmetFoamMat),
    );
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.013, 0.011), packAccentMat);
    splitter.position.copy(yNode);
    helmetGroup.add(splitter);
  }

  const handL = addDetailedHand(hoodieRig.bones.wrL, -1, skinMat, skaterSkinHex, 0.96, 'relaxed');
  handL.position.y = 0.008;
  const handR = addDetailedHand(hoodieRig.bones.wrR, 1, skinMat, skaterSkinHex, 0.96, 'relaxed');
  handR.position.y = 0.008;

  const legFront = {
    hipBone: jeansRig.bones.hipLBone,
    kneeBone: jeansRig.bones.kneeLBone,
    ankleBone: jeansRig.bones.ankleLBone,
    shoe: createSculptedShoeGroup(shoeUpperMat, shoeSoleMat, shoeLaceMat, -1, 1.0),
  };
  const legBack = {
    hipBone: jeansRig.bones.hipRBone,
    kneeBone: jeansRig.bones.kneeRBone,
    ankleBone: jeansRig.bones.ankleRBone,
    shoe: createSculptedShoeGroup(shoeUpperMat, shoeSoleMat, shoeLaceMat, 1, 1.0),
  };
  riderRig.add(legFront.shoe);
  riderRig.add(legBack.shoe);

  const _ikD = new THREE.Vector3();
  const _ikDir = new THREE.Vector3();
  const _ikBend = new THREE.Vector3();
  const _ikK = new THREE.Vector3();
  const _ikV = new THREE.Vector3();
  const _ikX = new THREE.Vector3();
  const _ikY = new THREE.Vector3();
  const _ikZ = new THREE.Vector3();
  const _ikMat = new THREE.Matrix4();
  const _ikQThigh = new THREE.Quaternion();
  const _ikQShin = new THREE.Quaternion();
  const _ikYThigh = new THREE.Vector3();
  const _ikYShin = new THREE.Vector3();

  function solveLegIK(
    hipPos: THREE.Vector3,
    anklePos: THREE.Vector3,
    poleDir: THREE.Vector3,
    leg: typeof legFront,
  ): number {
    _ikD.subVectors(anklePos, hipPos);
    const rawDist = _ikD.length();
    const d = Math.max(0.1, Math.min(THIGH_LEN + SHIN_LEN - 0.008, rawDist));
    _ikDir.copy(_ikD).divideScalar(Math.max(1e-5, rawDist));

    _ikBend.copy(poleDir).addScaledVector(_ikDir, -poleDir.dot(_ikDir));
    if (_ikBend.lengthSq() < 1e-5) _ikBend.set(1, 0, 0);
    _ikBend.normalize();

    const cosA = Math.max(
      -1,
      Math.min(1, (THIGH_LEN * THIGH_LEN + d * d - SHIN_LEN * SHIN_LEN) / (2 * THIGH_LEN * d)),
    );
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _ikK
      .copy(hipPos)
      .addScaledVector(_ikDir, THIGH_LEN * cosA)
      .addScaledVector(_ikBend, THIGH_LEN * sinA);

    leg.hipBone.position.copy(hipPos);
    _ikV.subVectors(_ikK, hipPos).normalize();
    _ikY.copy(_ikV).negate();
    _ikYThigh.copy(_ikY);
    _ikZ.copy(_ikBend).negate();
    _ikX.crossVectors(_ikY, _ikZ).normalize();
    _ikZ.crossVectors(_ikX, _ikY).normalize();
    _ikMat.makeBasis(_ikX, _ikY, _ikZ);
    _ikQThigh.setFromRotationMatrix(_ikMat);
    leg.hipBone.quaternion.copy(_ikQThigh);

    leg.kneeBone.position.set(0, -THIGH_LEN, 0);
    _ikV.subVectors(anklePos, _ikK).normalize();
    _ikY.copy(_ikV).negate();
    _ikYShin.copy(_ikY);
    _ikZ.copy(_ikBend).negate().addScaledVector(_ikY, _ikBend.dot(_ikY)).normalize();
    _ikX.crossVectors(_ikY, _ikZ).normalize();
    _ikZ.crossVectors(_ikX, _ikY).normalize();
    _ikMat.makeBasis(_ikX, _ikY, _ikZ);
    _ikQShin.setFromRotationMatrix(_ikMat);
    leg.kneeBone.quaternion.copy(_ikQThigh).invert().multiply(_ikQShin);

    leg.shoe.position.copy(anklePos);
    const kneeAngle = Math.acos(Math.max(-1, Math.min(1, _ikYThigh.dot(_ikYShin))));
    return smoothstep(0.15, 1.9, kneeAngle);
  }

  const update = (t: number, state: SkaterState) => {
    skaterRoot.position.set(state.x, state.y, state.z);
    skaterRoot.rotation.order = 'YXZ';
    skaterRoot.rotation.y = state.yaw;
    skaterRoot.rotation.x = -SLOPE_ANGLE;
    skaterRoot.rotation.z = state.roll;

    const wheelRot = (8.0 - state.z) / wheelR;
    for (const w of boardWheels) {
      w.rotation.x = -wheelRot;
    }

    const pushCycle = t < 1.75 ? Math.sin((t / 1.75) * Math.PI) : 0;
    const crouch = smoothstep(1.4, 2.3, t);
    const microBob = Math.sin(t * 7.5) * 0.012 + Math.sin(t * 17.0) * 0.005;

    const pelvisYaw = -1.16 + (1.0 - crouch) * 0.52;
    pelvis.position.set(
      state.roll * -0.14 + 0.02 * crouch,
      deckTopY + 0.62 - crouch * 0.1 + microBob,
      0.02 + crouch * 0.02,
    );
    pelvis.rotation.order = 'YXZ';
    pelvis.rotation.set(0, pelvisYaw, state.roll * 0.55);

    spine.rotation.order = 'YXZ';
    spine.rotation.set(-(0.18 + crouch * 0.36), 0.14 * crouch, state.roll * 0.35);
    hoodieRig.bones.chestBone.rotation.order = 'YXZ';
    hoodieRig.bones.chestBone.rotation.set(-0.18 * crouch, 0.16 * crouch, 0);

    neckGroup.rotation.order = 'YXZ';
    neckGroup.rotation.set(0.32 + crouch * 0.48, 0.48 * crouch + (1 - crouch) * 0.15, 0);

    const cosP = Math.cos(pelvisYaw);
    const sinP = Math.sin(pelvisYaw);
    const hipF = new THREE.Vector3(
      pelvis.position.x - HIP_HALF_W * cosP,
      pelvis.position.y - 0.02,
      pelvis.position.z + HIP_HALF_W * sinP,
    );
    const hipB = new THREE.Vector3(
      pelvis.position.x + HIP_HALF_W * cosP,
      pelvis.position.y - 0.02,
      pelvis.position.z - HIP_HALF_W * sinP,
    );

    const ankleDeckY = deckTopY + 0.068;
    const frontTarget = new THREE.Vector3(-0.015, ankleDeckY, -0.24);
    const frontPole = new THREE.Vector3(0.78 + 0.08 * crouch, 0.24, -0.56).normalize();
    const kneeFrontFlex = solveLegIK(hipF, frontTarget, frontPole, legFront);
    legFront.shoe.rotation.set(0, -0.45 - 0.58 * crouch, 0);
    shoeShadowF.position.set(frontTarget.x, deckTopY + 0.001, frontTarget.z);
    shoeShadowF.rotation.z = -(-0.45 - 0.58 * crouch);

    let backTarget: THREE.Vector3;
    let backShoePitch = 0;
    const backShoeYaw = -1.24 + (1.0 - crouch) * 0.72;
    if (t < 1.75) {
      const uPush = t / 1.75;
      const plantMask = smoothstep(0.22, 0.42, uPush) * (1.0 - smoothstep(0.62, 0.85, uPush));
      const arcLift = Math.sin(uPush * Math.PI) * (1.0 - plantMask) * 0.075;
      const sweepZ = 0.25 - Math.sin(uPush * Math.PI * 2.0) * 0.14;
      const outX = 0.02 + 0.23 * pushCycle;
      const toeOffPitch =
        -0.1 * smoothstep(0.58, 0.78, uPush) * (1.0 - smoothstep(0.82, 0.96, uPush));
      backShoePitch = toeOffPitch;
      backTarget = new THREE.Vector3(
        outX,
        0.068 +
          arcLift +
          (1.0 - plantMask) * (1.0 - pushCycle) * 0.052 +
          Math.max(0, -toeOffPitch) * 0.15,
        sweepZ,
      );
      shoeShadowB.position.set(backTarget.x, 0.004, backTarget.z);
      shoeShadowMatB.opacity = 0.35 + plantMask * 0.22;
    } else {
      backTarget = new THREE.Vector3(0.015, ankleDeckY, 0.25);
      shoeShadowB.position.set(backTarget.x, deckTopY + 0.001, backTarget.z);
      shoeShadowMatB.opacity = 0.55;
    }
    shoeShadowB.rotation.z = -backShoeYaw;

    const backPole = new THREE.Vector3(0.84, 0.2, -0.5).normalize();
    const kneeBackFlex = solveLegIK(hipB, backTarget, backPole, legBack);
    legBack.shoe.rotation.set(backShoePitch, backShoeYaw, 0);

    const jeansInfluences = jeansRig.mesh.morphTargetInfluences!;
    jeansInfluences[0] = kneeFrontFlex;
    jeansInfluences[1] = kneeBackFlex;
    (jeansMat.userData.uFlex as { value: THREE.Vector4 }).value.set(
      kneeFrontFlex,
      kneeBackFlex,
      0.25 + crouch * 0.75,
      0,
    );

    const armBalance = Math.sin(t * 1.32) * 0.22 * state.carveRamp;
    const shLRx = 0.56 - pushCycle * 0.44 - armBalance * 0.55;
    const shLRz = -0.24 - crouch * 0.14;
    const elLRx = 0.58 + crouch * 0.28;
    hoodieRig.bones.shL.rotation.set(shLRx, 0.1, shLRz);
    hoodieRig.bones.elL.rotation.set(elLRx, 0, 0);
    hoodieRig.bones.faL.rotation.y = 0.12;
    hoodieRig.bones.wrL.rotation.set(0.1, 0.12, 0.06);

    const shRRx = -0.42 + pushCycle * 0.62 + armBalance;
    const shRRz = 0.68 + crouch * 0.22;
    const elRRx = 0.58 + crouch * 0.18;
    hoodieRig.bones.shR.rotation.set(shRRx, -0.12, shRRz);
    hoodieRig.bones.elR.rotation.set(elRRx, 0, 0);
    hoodieRig.bones.faR.rotation.y = -0.14;
    hoodieRig.bones.wrR.rotation.set(0.1, -0.14, -0.06);

    const elLFlex = smoothstep(0.15, 1.45, Math.abs(elLRx));
    const elRFlex = smoothstep(0.15, 1.45, Math.abs(elRRx));
    const waistFlex = 0.22 + crouch * 0.75;
    const hoodieInfluences = hoodieRig.mesh.morphTargetInfluences!;
    hoodieInfluences[0] = elLFlex;
    hoodieInfluences[1] = elRFlex;
    hoodieInfluences[2] = waistFlex;
    (hoodieMat.userData.uFlex as { value: THREE.Vector4 }).value.set(
      elLFlex,
      elRFlex,
      waistFlex,
      0,
    );
    (cuffMat.userData.uFlex as { value: THREE.Vector4 }).value.set(
      elLFlex,
      elRFlex,
      waistFlex,
      0,
    );

    for (const hc of skaterHairCards) {
      const gust = Math.sin(t * (7.5 + state.speed * 0.55) + hc.phase);
      hc.pivot.rotation.x = hc.baseRx + gust * hc.amp * (0.45 + state.speed * 0.06);
      hc.pivot.rotation.z = hc.baseRz + Math.cos(t * 6.2 + hc.phase * 1.4) * hc.amp * 0.45;
    }

    // Deterministic Verlet cloth for thick hoodie hem cuff & braided drawstrings
    hemHandle.update(t, state);
    drawstringsHandle.update(t);
  };

  return { skaterRoot, hemCloth, drawstringCloths, update };
}

export function buildPigeons(
  scene: THREE.Scene,
  addGroundContactShadow: AddGroundContactShadowFn,
): PigeonsHandle {
  const pigeonBodyMats = [0, 1, 2].map(
    (v) =>
      new THREE.MeshStandardMaterial({
        map: createPigeonPlumageTexture(v),
        roughness: 0.72,
      }),
  );
  const pigeonWingMats = [0, 1, 2].map(
    (v) =>
      new THREE.MeshStandardMaterial({
        map: createPigeonWingTexture(v),
        roughness: 0.74,
        side: THREE.DoubleSide,
      }),
  );
  const pigeonPrimaryMat = new THREE.MeshStandardMaterial({
    color: '#2b3038',
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  const pigeonNeckMat = new THREE.MeshStandardMaterial({
    color: '#546b62',
    emissive: '#160d1c',
    emissiveIntensity: 0.08,
    roughness: 0.4,
    metalness: 0.22,
  });
  const pigeonHeadMat = new THREE.MeshStandardMaterial({ color: '#5c6673', roughness: 0.72 });
  const pigeonBeakMat = new THREE.MeshStandardMaterial({ color: '#262426', roughness: 0.45 });
  const pigeonCereMat = new THREE.MeshStandardMaterial({ color: '#d8d2cb', roughness: 0.65 });
  const pigeonEyeMat = new THREE.MeshStandardMaterial({ color: '#14100f', roughness: 0.15 });
  const pigeonFootMat = new THREE.MeshStandardMaterial({ color: '#c4756e', roughness: 0.68 });

  const pigeonTorsoGeo = createTaperedLimbGeo(
    0.2,
    [
      [0.0, 0.0],
      [0.12, 0.038],
      [0.35, 0.058],
      [0.62, 0.054],
      [0.86, 0.034],
      [1.0, 0.0],
    ],
    14,
  );
  pigeonTorsoGeo.translate(0, 0.1, 0);
  pigeonTorsoGeo.rotateX(-Math.PI / 2);

  const pigeonNeckGeo = createTaperedLimbGeo(
    0.072,
    [
      [0.0, 0.021],
      [0.45, 0.028],
      [0.85, 0.037],
      [1.0, 0.043],
    ],
    12,
  );
  pigeonNeckGeo.translate(0, 0.064, 0);

  const innerWingShape = new THREE.Shape();
  innerWingShape.moveTo(0, 0.042);
  innerWingShape.lineTo(0.148, 0.05);
  innerWingShape.lineTo(0.156, -0.04);
  innerWingShape.lineTo(0.05, -0.058);
  innerWingShape.lineTo(0, -0.042);
  innerWingShape.closePath();
  const innerWingGeoR = new THREE.ShapeGeometry(innerWingShape, 4);
  innerWingGeoR.rotateX(-Math.PI / 2);
  const iwPos = innerWingGeoR.attributes.position;
  for (let i = 0; i < iwPos.count; i++) {
    const px = iwPos.getX(i);
    const pz = iwPos.getZ(i);
    iwPos.setY(i, Math.sin((px / 0.145) * Math.PI) * 0.012 - Math.abs(pz) * 0.08);
  }
  innerWingGeoR.computeVertexNormals();
  const innerWingGeoL = innerWingGeoR.clone();
  innerWingGeoL.scale(-1, 1, 1);

  const featherShape = new THREE.Shape();
  featherShape.moveTo(0, 0.012);
  featherShape.lineTo(0.115, 0.016);
  featherShape.lineTo(0.155, 0.003);
  featherShape.lineTo(0.125, -0.012);
  featherShape.lineTo(0, -0.01);
  featherShape.closePath();
  const featherGeoR = new THREE.ShapeGeometry(featherShape);
  featherGeoR.rotateX(-Math.PI / 2);
  const featherGeoL = featherGeoR.clone();
  featherGeoL.scale(-1, 1, 1);

  const tailFeatherShape = new THREE.Shape();
  tailFeatherShape.moveTo(-0.014, 0);
  tailFeatherShape.lineTo(0.014, 0);
  tailFeatherShape.lineTo(0.022, 0.115);
  tailFeatherShape.lineTo(0.0, 0.132);
  tailFeatherShape.lineTo(-0.022, 0.115);
  tailFeatherShape.closePath();
  const tailFeatherGeo = new THREE.ShapeGeometry(tailFeatherShape);
  tailFeatherGeo.rotateX(Math.PI / 2);

  interface PigeonItem {
    group: THREE.Group;
    shadowMesh: THREE.Mesh;
    headPivot: THREE.Group;
    tailGroup: THREE.Group;
    wingL: { shoulder: THREE.Group; wrist: THREE.Group };
    wingR: { shoulder: THREE.Group; wrist: THREE.Group };
    legs: THREE.Group[];
    baseX: number;
    baseZ: number;
    triggerOffset: number;
    vx: number;
    vy: number;
    vz: number;
    flapPhase: number;
    flapFreq: number;
    peckPhase: number;
    yawBase: number;
  }

  const pigeons: PigeonItem[] = [];
  const pigeonRng = mulberry32(9911);
  const PIGEON_COUNT = 16;

  // Build reusable merged geometries per articulated rigid part (vertex-colored where multi-material)
  const bakeGeoPart = (
    src: THREE.BufferGeometry,
    mat: THREE.Matrix4 | null,
    color: THREE.Color,
  ): THREE.BufferGeometry => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (mat) g.applyMatrix4(mat);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const count = g.getAttribute('position').count;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = color.r;
      cols[i * 3 + 1] = color.g;
      cols[i * 3 + 2] = color.b;
    }
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    return g;
  };

  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpS = new THREE.Vector3();
  const tmpP = new THREE.Vector3();

  // Head assembly (neck + head + cere + beak + 2 eyes) merged into 1 vertex-colored geometry
  const headParts: THREE.BufferGeometry[] = [];
  tmpM.compose(tmpP.set(0, 0.002, 0.002), tmpQ.setFromEuler(tmpE.set(0.22, 0, 0)), tmpS.set(1, 1, 1));
  headParts.push(bakeGeoPart(pigeonNeckGeo, tmpM, pigeonNeckMat.color));
  tmpM.compose(tmpP.set(0, 0.068, -0.022), tmpQ.identity(), tmpS.set(0.88, 0.96, 1.12));
  headParts.push(bakeGeoPart(new THREE.SphereGeometry(0.03, 10, 8), tmpM, pigeonHeadMat.color));
  tmpM.compose(tmpP.set(0, 0.066, -0.049), tmpQ.identity(), tmpS.set(1, 1, 1));
  headParts.push(bakeGeoPart(new THREE.SphereGeometry(0.011, 6, 6), tmpM, pigeonCereMat.color));
  tmpM.compose(
    tmpP.set(0, 0.062, -0.061),
    tmpQ.setFromEuler(tmpE.set(-Math.PI / 2 + 0.15, 0, 0)),
    tmpS.set(1, 1, 1),
  );
  headParts.push(bakeGeoPart(new THREE.ConeGeometry(0.0075, 0.026, 6), tmpM, pigeonBeakMat.color));
  for (const ex of [-0.022, 0.022]) {
    tmpM.compose(tmpP.set(ex, 0.073, -0.034), tmpQ.identity(), tmpS.set(1, 1, 1));
    headParts.push(bakeGeoPart(new THREE.SphereGeometry(0.0055, 6, 6), tmpM, pigeonEyeMat.color));
  }
  const mergedHeadGeo = mergeGeometries(headParts, false)!;
  headParts.forEach((g) => g.dispose());
  const headInstMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.14,
  });

  // Tail assembly (5 feathers) merged into 1 geometry
  const tailParts: THREE.BufferGeometry[] = [];
  for (let tf = -2; tf <= 2; tf++) {
    tmpM.compose(
      tmpP.set(0, Math.abs(tf) * -0.0015, 0),
      tmpQ.setFromEuler(tmpE.set(0, tf * 0.13, 0)),
      tmpS.set(1, 1, 1),
    );
    const col = tf === 0 || Math.abs(tf) === 2 ? pigeonPrimaryMat.color : pigeonBodyMats[0].color;
    tailParts.push(bakeGeoPart(tailFeatherGeo, tmpM, col));
  }
  const mergedTailGeo = mergeGeometries(tailParts, false)!;
  tailParts.forEach((g) => g.dispose());
  const tailInstMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });

  // Outer wing feather cluster (5 feathers) per side
  const buildOuterWingGeo = (sideSign: number) => {
    const fParts: THREE.BufferGeometry[] = [];
    const baseGeo = sideSign < 0 ? featherGeoL : featherGeoR;
    for (let f = 0; f < 5; f++) {
      tmpM.compose(
        tmpP.set(0, -f * 0.0012, -0.016 + f * 0.012),
        tmpQ.setFromEuler(tmpE.set(0, sideSign * (0.12 - f * 0.16), 0)),
        tmpS.set(1.0 - f * 0.09, 1, 1),
      );
      fParts.push(bakeGeoPart(baseGeo, tmpM, pigeonPrimaryMat.color));
    }
    const mg = mergeGeometries(fParts, false)!;
    fParts.forEach((g) => g.dispose());
    return mg;
  };
  const outerWingGeoL = buildOuterWingGeo(-1);
  const outerWingGeoR = buildOuterWingGeo(1);
  const outerWingInstMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });

  // Leg assembly (tarsus + 3 toes) merged into 1 geometry
  const legParts: THREE.BufferGeometry[] = [];
  tmpM.compose(tmpP.set(0, -0.028, 0), tmpQ.identity(), tmpS.set(1, 1, 1));
  legParts.push(bakeGeoPart(new THREE.CylinderGeometry(0.0045, 0.0038, 0.056, 6), tmpM, pigeonFootMat.color));
  for (const ta of [-0.35, 0, 0.35]) {
    tmpM.compose(
      tmpP.set(Math.sin(ta) * 0.008, -0.055, -0.01),
      tmpQ.setFromEuler(tmpE.set(Math.PI / 2, 0, ta)),
      tmpS.set(1, 1, 1),
    );
    legParts.push(bakeGeoPart(new THREE.CylinderGeometry(0.0025, 0.002, 0.024, 5), tmpM, pigeonFootMat.color));
  }
  const mergedLegGeo = mergeGeometries(legParts, false)!;
  legParts.forEach((g) => g.dispose());
  const legInstMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.55,
  });

  // Shared InstancedMeshes (9 draw calls total for all 16 fully articulated pigeons!)
  const pigeonRoot = new THREE.Group();
  pigeonRoot.name = 'InstancedPigeons';
  const bodyInst = new THREE.InstancedMesh(pigeonTorsoGeo, pigeonBodyMats[0], PIGEON_COUNT);
  bodyInst.castShadow = true;
  bodyInst.frustumCulled = false;
  const headInst = new THREE.InstancedMesh(mergedHeadGeo, headInstMat, PIGEON_COUNT);
  headInst.frustumCulled = false;
  const tailInst = new THREE.InstancedMesh(mergedTailGeo, tailInstMat, PIGEON_COUNT);
  tailInst.frustumCulled = false;
  const innerWingInstL = new THREE.InstancedMesh(innerWingGeoL, pigeonWingMats[0], PIGEON_COUNT);
  innerWingInstL.frustumCulled = false;
  const innerWingInstR = new THREE.InstancedMesh(innerWingGeoR, pigeonWingMats[0], PIGEON_COUNT);
  innerWingInstR.frustumCulled = false;
  const outerWingInstL = new THREE.InstancedMesh(outerWingGeoL, outerWingInstMat, PIGEON_COUNT);
  outerWingInstL.frustumCulled = false;
  const outerWingInstR = new THREE.InstancedMesh(outerWingGeoR, outerWingInstMat, PIGEON_COUNT);
  outerWingInstR.frustumCulled = false;
  const legInst = new THREE.InstancedMesh(mergedLegGeo, legInstMat, PIGEON_COUNT * 2);
  legInst.frustumCulled = false;
  const bodyMatScale = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, 0, 0)),
    new THREE.Vector3(0.86, 1.0, 1.08),
  );
  const tmpWorld = new THREE.Matrix4();

  pigeonRoot.add(
    bodyInst,
    headInst,
    tailInst,
    innerWingInstL,
    innerWingInstR,
    outerWingInstL,
    outerWingInstR,
    legInst,
  );
  scene.add(pigeonRoot);

  const variantTints = [
    new THREE.Color(1.0, 1.0, 1.0),
    new THREE.Color(0.84, 0.85, 0.89),
    new THREE.Color(1.12, 1.11, 1.09),
  ];

  for (let i = 0; i < PIGEON_COUNT; i++) {
    const variant = i % 3;
    const pGroup = new THREE.Group();
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.032, -0.072);
    pGroup.add(headPivot);

    const tailGroup = new THREE.Group();
    tailGroup.position.set(0, -0.024, 0.088);
    tailGroup.rotation.x = -0.18;
    pGroup.add(tailGroup);

    const buildWing = (sideSign: number) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(sideSign * 0.034, 0.026, -0.015);
      const wrist = new THREE.Group();
      wrist.position.set(sideSign * 0.132, 0.004, 0.002);
      shoulder.add(wrist);
      pGroup.add(shoulder);
      return { shoulder, wrist };
    };

    const wingL = buildWing(-1);
    const wingR = buildWing(1);

    const legs: THREE.Group[] = [];
    for (const lx of [-0.022, 0.022]) {
      const legGrp = new THREE.Group();
      legGrp.position.set(lx, -0.036, 0.012);
      pGroup.add(legGrp);
      legs.push(legGrp);
    }

    bodyInst.setColorAt(i, variantTints[variant]);
    innerWingInstL.setColorAt(i, variantTints[variant]);
    innerWingInstR.setColorAt(i, variantTints[variant]);

    const pShadow = addGroundContactShadow(0, 0, 0, 0.24, 0.28, 0.5, true);
    pShadow.visible = false;
    pigeons.push({
      group: pGroup,
      shadowMesh: pShadow,
      headPivot,
      tailGroup,
      wingL,
      wingR,
      legs,
      baseX: -2.4 + pigeonRng() * 4.8,
      baseZ: -44 - pigeonRng() * 14,
      triggerOffset: 3.5 + pigeonRng() * 5.0,
      vx: (pigeonRng() - 0.5) * 4.2 + (pigeonRng() > 0.5 ? 1.8 : -1.8),
      vy: 1.8 + pigeonRng() * 2.2,
      vz: -4.5 - pigeonRng() * 3.8,
      flapPhase: pigeonRng() * 6.28,
      flapFreq: 25.0 + pigeonRng() * 7.0,
      peckPhase: pigeonRng() * 6.28,
      yawBase: (pigeonRng() - 0.5) * Math.PI * 2,
    });
  }
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
  if (innerWingInstL.instanceColor) innerWingInstL.instanceColor.needsUpdate = true;
  if (innerWingInstR.instanceColor) innerWingInstR.instanceColor.needsUpdate = true;

  const sampleShadowMat = (pigeons[0].shadowMesh.material as THREE.MeshBasicMaterial).clone();
  sampleShadowMat.opacity = 0.45;
  const shadowInst = new THREE.InstancedMesh(
    pigeons[0].shadowMesh.geometry,
    sampleShadowMat,
    PIGEON_COUNT,
  );
  shadowInst.frustumCulled = false;
  shadowInst.renderOrder = 2;
  pigeonRoot.add(shadowInst);
  for (const p of pigeons) {
    if (p.shadowMesh.parent) p.shadowMesh.parent.remove(p.shadowMesh);
  }

  const shadowMatTmp = new THREE.Matrix4();
  const shadowRotQ = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-Math.PI / 2 - SLOPE_ANGLE, 0, 0),
  );
  const shadowPosV = new THREE.Vector3();
  const shadowScaleV = new THREE.Vector3();

  const update = (t: number, state: SkaterState) => {
    for (let i = 0; i < pigeons.length; i++) {
      const p = pigeons[i];
      const triggerZ = p.baseZ + p.triggerOffset;
      let sx = p.baseX;
      let sz = p.baseZ;
      let sAlpha = 0.5;
      if (state.z > triggerZ) {
        const walkStep = Math.sin(t * 6.5 + p.peckPhase) * 0.025;
        const px = p.baseX + Math.cos(p.yawBase) * walkStep;
        const pz = p.baseZ - Math.sin(p.yawBase) * walkStep;
        const peckDip = Math.max(0, Math.sin(t * 4.5 + p.peckPhase));
        p.group.position.set(px, roadY(pz) + 0.074, pz);
        p.group.rotation.set(peckDip * 0.28, p.yawBase, 0);
        p.headPivot.rotation.x = peckDip * 0.58;
        p.wingL.shoulder.rotation.set(0, 0.42, 0.88);
        p.wingL.wrist.rotation.set(0, 0.45, 0.12);
        p.wingR.shoulder.rotation.set(0, -0.42, -0.88);
        p.wingR.wrist.rotation.set(0, -0.45, -0.12);
        p.tailGroup.rotation.x = -0.18;
        p.legs[0].rotation.x = Math.sin(t * 6.5 + p.peckPhase) * 0.28;
        p.legs[1].rotation.x = -Math.sin(t * 6.5 + p.peckPhase) * 0.28;
        sx = px;
        sz = pz;
        sAlpha = 1.0;
      } else {
        const dt = (triggerZ - state.z) / Math.max(4.5, state.speed * 0.85);
        const px = p.baseX + p.vx * dt;
        const pz = p.baseZ + p.vz * dt;
        const py = roadY(p.baseZ) + 0.14 + p.vy * dt + 0.85 * dt * dt * 0.5;
        p.group.position.set(px, py, pz);
        p.group.rotation.set(
          -0.28,
          Math.atan2(-p.vx, -p.vz),
          Math.sin(t * 4.0 + p.flapPhase) * 0.12,
        );
        p.headPivot.rotation.x = -0.12;
        const sFlap = Math.sin(t * p.flapFreq + p.flapPhase);
        const flap = sFlap * 0.88;
        const wristFlex = Math.cos(t * p.flapFreq + p.flapPhase) * 0.42;
        p.wingL.shoulder.rotation.set(0, 0, flap);
        p.wingL.wrist.rotation.set(0, 0, wristFlex);
        p.wingR.shoulder.rotation.set(0, 0, -flap);
        p.wingR.wrist.rotation.set(0, 0, -wristFlex);
        p.tailGroup.rotation.x = 0.08;
        p.legs[0].rotation.x = -1.28;
        p.legs[1].rotation.x = -1.28;
        const hAboveRoad = Math.max(0, py - roadY(pz));
        sx = px;
        sz = pz;
        sAlpha = 1.0 - smoothstep(0.05, 0.55, hAboveRoad);
      }

      p.group.updateMatrixWorld(true);
      tmpWorld.multiplyMatrices(p.group.matrixWorld, bodyMatScale);
      bodyInst.setMatrixAt(i, tmpWorld);
      headInst.setMatrixAt(i, p.headPivot.matrixWorld);
      tailInst.setMatrixAt(i, p.tailGroup.matrixWorld);
      innerWingInstL.setMatrixAt(i, p.wingL.shoulder.matrixWorld);
      innerWingInstR.setMatrixAt(i, p.wingR.shoulder.matrixWorld);
      outerWingInstL.setMatrixAt(i, p.wingL.wrist.matrixWorld);
      outerWingInstR.setMatrixAt(i, p.wingR.wrist.matrixWorld);
      legInst.setMatrixAt(i * 2, p.legs[0].matrixWorld);
      legInst.setMatrixAt(i * 2 + 1, p.legs[1].matrixWorld);

      const sScale = sAlpha > 0.02 ? 0.24 + (1.0 - sAlpha) * 0.08 : 0;
      shadowPosV.set(sx, roadY(sz) + 0.005, sz);
      shadowScaleV.set(sScale, sScale * 1.16, sScale);
      shadowMatTmp.compose(shadowPosV, shadowRotQ, shadowScaleV);
      shadowInst.setMatrixAt(i, shadowMatTmp);
    }

    bodyInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    tailInst.instanceMatrix.needsUpdate = true;
    innerWingInstL.instanceMatrix.needsUpdate = true;
    innerWingInstR.instanceMatrix.needsUpdate = true;
    outerWingInstL.instanceMatrix.needsUpdate = true;
    outerWingInstR.instanceMatrix.needsUpdate = true;
    legInst.instanceMatrix.needsUpdate = true;
    shadowInst.instanceMatrix.needsUpdate = true;
  };

  return { update };
}
