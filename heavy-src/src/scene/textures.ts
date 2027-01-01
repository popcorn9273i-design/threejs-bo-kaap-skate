import * as THREE from 'three';
import { hash2, mulberry32, tileableFBM } from './timeline';
import type { PBRSet } from './assetLoader';

export function buildNormalTextureFromHeight(
  heightArr: Float32Array,
  size: number,
  strength = 2.4,
  repeatX = 1,
  repeatY = 1,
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
      const hL = heightArr[y * size + xm];
      const hR = heightArr[y * size + xp];
      const hD = heightArr[ym * size + x];
      const hU = heightArr[yp * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 16;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function createAsphaltDetailTexture(maxAniso = 8): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const micro = hash2(x, y, 717);
      const chip = tileableFBM(u, v, 32, 2, 733);
      const lum = Math.min(255, Math.max(0, Math.round(128 + (micro - 0.5) * 48 + (chip - 0.5) * 28)));
      const rMod = Math.min(255, Math.max(0, Math.round(128 + (chip - 0.5) * 56 - (micro - 0.5) * 24)));
      img.data[idx] = lum;
      img.data[idx + 1] = rMod;
      img.data[idx + 2] = lum;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export interface AsphaltMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  puddleMap: THREE.CanvasTexture;
  detailMap: THREE.CanvasTexture;
}

export function createAsphaltPBR(repeatX = 2, repeatY = 34, maxAniso = 8): AsphaltMaps {
  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const puddleCanvas = document.createElement('canvas');
  colorCanvas.width = roughCanvas.width = puddleCanvas.width = size;
  colorCanvas.height = roughCanvas.height = puddleCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const pCtx = puddleCanvas.getContext('2d')!;

  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const pImg = pCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const crackMask = new Float32Array(size * size);
  const rng = mulberry32(4201);
  for (let c = 0; c < 14; c++) {
    let cx = rng() * size;
    let cy = rng() * size;
    let angle = (rng() - 0.5) * 1.4 + Math.PI * 0.5;
    const steps = 110 + Math.floor(rng() * 160);
    for (let s = 0; s < steps; s++) {
      angle += (rng() - 0.5) * 0.36;
      cx = (cx + Math.cos(angle) * 1.3 + size) % size;
      cy = (cy + Math.sin(angle) * 1.3 + size) % size;
      const ix = Math.floor(cx);
      const iy = Math.floor(cy);
      crackMask[iy * size + ix] = 1.0;
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p4 = idx * 4;

      const macro = tileableFBM(u, v, 3, 2, 101);
      const fineCluster = tileableFBM(u, v, 64, 3, 202);
      const microChip = tileableFBM(u, v, 192, 2, 309);
      const grit = hash2(x, y, 303);

      const edgeDist = Math.min(u, 1.0 - u);
      const gravelZone = Math.max(0, 1.0 - edgeDist / 0.095);
      const gravelPebble = grit > 0.94 - gravelZone * 0.18 ? grit : 0;

      const trackL = Math.exp(-Math.pow((u - 0.3) / 0.085, 2));
      const trackR = Math.exp(-Math.pow((u - 0.7) / 0.085, 2));
      const tireWear = Math.max(trackL, trackR);

      const wX = tileableFBM(u, v, 4, 2, 511) - 0.5;
      const wY = tileableFBM(u, v, 4, 2, 523) - 0.5;
      const puddleNoise = tileableFBM(u + wX * 0.09, v + wY * 0.09, 3, 4, 555);
      const edgeDetail = tileableFBM(u, v, 24, 2, 577);
      const gutterBias = Math.exp(-Math.pow((edgeDist - 0.14) / 0.055, 2)) * 0.11;
      const pVal = puddleNoise + (edgeDetail - 0.5) * 0.1 + tireWear * 0.11 + gutterBias;
      const pT = Math.max(0, Math.min(1, (pVal - 0.62) / 0.15));
      const puddle = pT * pT * (3 - 2 * pT);

      const crack = crackMask[idx];

      let base =
        44 +
        (macro - 0.5) * 7 +
        (fineCluster - 0.5) * 10 +
        (microChip - 0.5) * 9 +
        (grit - 0.5) * 13;
      if (gravelPebble > 0) base += 16 + gravelPebble * 16;
      base *= 1.0 - puddle * 0.28 - tireWear * 0.08;
      base *= 1.0 - crack * 0.48;

      cImg.data[p4] = Math.min(255, Math.max(0, base * 1.0));
      cImg.data[p4 + 1] = Math.min(255, Math.max(0, base * 0.99));
      cImg.data[p4 + 2] = Math.min(255, Math.max(0, base * 1.03));
      cImg.data[p4 + 3] = 255;

      const puddleInner = 0.1 + edgeDetail * 0.1;
      let rough = 0.62 + (fineCluster - 0.5) * 0.14 + (grit - 0.5) * 0.12;
      rough -= tireWear * 0.1;
      rough += gravelZone * 0.14;
      rough = rough * (1.0 - puddle) + puddleInner * puddle;
      rough = Math.max(0.08, Math.min(0.96, rough));
      const rByte = Math.round(rough * 255);
      rImg.data[p4] = rImg.data[p4 + 1] = rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;

      const pByte = Math.round(puddle * 255);
      pImg.data[p4] = pImg.data[p4 + 1] = pImg.data[p4 + 2] = pByte;
      pImg.data[p4 + 3] = 255;

      let h = fineCluster * 0.25 + microChip * 0.35 + grit * 0.4;
      if (gravelPebble > 0) h += 0.22;
      h = h * (1.0 - puddle * 0.94) + 0.5 * puddle * 0.94;
      h -= crack * 0.42;
      height[idx] = h;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  pCtx.putImageData(pImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = maxAniso;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.anisotropy = maxAniso;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;

  const puddleMap = new THREE.CanvasTexture(puddleCanvas);
  puddleMap.wrapS = puddleMap.wrapT = THREE.RepeatWrapping;
  puddleMap.repeat.set(1, 10);
  puddleMap.anisotropy = maxAniso;
  puddleMap.generateMipmaps = true;
  puddleMap.minFilter = THREE.LinearMipmapLinearFilter;
  puddleMap.magFilter = THREE.LinearFilter;

  const normalMap = buildNormalTextureFromHeight(height, size, 0.85, repeatX, repeatY);
  normalMap.anisotropy = maxAniso;

  const detailMap = createAsphaltDetailTexture(maxAniso);

  return { map, roughnessMap, normalMap, puddleMap, detailMap };
}

export function createCurtainTexture(style = 0, tintHex = '#e9e2d3'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0c1118';
  ctx.fillRect(0, 0, size, size);

  const col = new THREE.Color(tintHex);
  const r0 = Math.round(col.r * 255);
  const g0 = Math.round(col.g * 255);
  const b0 = Math.round(col.b * 255);

  if (style === 0) {
    for (let y = 0; y < size; y++) {
      const vy = y / size;
      const gather = 0.26 + 0.1 * Math.sin(vy * Math.PI);
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const dEdge = Math.min(u, 1.0 - u);
        if (dEdge < gather) {
          const pleat = Math.sin(u * 42.0 + Math.sin(vy * 5.0) * 1.4) * 0.5 + 0.5;
          const shade = 0.58 + pleat * 0.34 - vy * 0.1;
          ctx.fillStyle = `rgb(${Math.round(r0 * shade)},${Math.round(g0 * shade)},${Math.round(b0 * shade)})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  } else {
    const dropH = Math.round(size * 0.64);
    for (let y = 0; y < dropH; y++) {
      const slat = (y % 8) / 8;
      const shade = slat < 0.72 ? 0.65 + slat * 0.28 : 0.22;
      ctx.fillStyle = `rgb(${Math.round(r0 * shade)},${Math.round(g0 * shade)},${Math.round(b0 * shade)})`;
      ctx.fillRect(4, y, size - 8, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWarmRoomTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.52,
    size * 0.42,
    6,
    size * 0.5,
    size * 0.5,
    size * 0.68,
  );
  grad.addColorStop(0, '#ffd894');
  grad.addColorStop(0.45, '#d98a3b');
  grad.addColorStop(1, '#3b2416');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(28, 16, 10, 0.45)';
  ctx.fillRect(0, 0, 18, size);
  ctx.fillRect(size - 18, 0, 18, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWeatherStreakTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const vFade = Math.pow(1.0 - v, 1.45);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const edge = Math.sin(u * Math.PI);
      const streak = tileableFBM(u * 3.0, v * 0.35, 6, 2, 771);
      const alpha = Math.max(0, Math.min(1, vFade * edge * (streak * 1.15 - 0.15))) * 110;
      const idx = (y * size + x) * 4;
      img.data[idx] = 42;
      img.data[idx + 1] = 36;
      img.data[idx + 2] = 32;
      img.data[idx + 3] = Math.round(alpha);
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

export function createSkinPBR(baseHex: string, seed = 4100): THREE.MeshPhysicalMaterial {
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
      const tone = tileableFBM(u, v, 4, 3, seed);
      const capillary = tileableFBM(u, v, 9, 2, seed + 19);
      const pore = hash2(x, y, seed + 29);
      const fine = tileableFBM(u, v, 24, 2, seed + 53);

      const shade = 0.91 + tone * 0.13 + (fine - 0.5) * 0.04;
      const warmFlush = Math.max(0, tone - 0.48) * 10 + Math.max(0, capillary - 0.52) * 7;
      cImg.data[p4] = Math.min(255, Math.max(0, br * shade + warmFlush + (pore - 0.5) * 4));
      cImg.data[p4 + 1] = Math.min(
        255,
        Math.max(0, bg * shade + warmFlush * 0.38 + (pore - 0.5) * 4),
      );
      cImg.data[p4 + 2] = Math.min(
        255,
        Math.max(0, bb * shade + warmFlush * 0.22 + (pore - 0.5) * 3),
      );
      cImg.data[p4 + 3] = 255;

      const rough = Math.min(0.88, Math.max(0.54, 0.68 + (tone - 0.5) * 0.16 + (pore - 0.5) * 0.1));
      const rb = Math.round(rough * 255);
      rImg.data[p4] = rImg.data[p4 + 1] = rImg.data[p4 + 2] = rb;
      rImg.data[p4 + 3] = 255;

      height[idx] = fine * 0.55 + pore * 0.45;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  const normalMap = buildNormalTextureFromHeight(height, size, 0.38, 2, 2);

  const mat = new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.72,
    sheen: 0.3,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#e8a388'),
    thickness: 0.32,
    attenuationColor: new THREE.Color('#c64c36'),
    attenuationDistance: 0.22,
    envMapIntensity: 0.38,
  });
  mat.customProgramCacheKey = () => 'bokaap-skin-sss-v3';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        `float rawNL = dot( geometryNormal, directLight.direction );
\tfloat dotNL = saturate( rawNL );`,
      )
      .replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `float wrapNL = saturate( ( rawNL + 0.44 ) / 1.44 );
\tfloat sssBand = smoothstep( -0.40, 0.14, rawNL ) * ( 1.0 - smoothstep( 0.04, 0.54, rawNL ) );
\tvec3 sssTint = vec3( 0.96, 0.44, 0.26 ) * ( sssBand * 0.21 );
\treflectedLight.directDiffuse += ( vec3( wrapNL ) + sssTint ) * directLight.color * BRDF_Lambert( material.diffuseColor );`,
      );
  };
  return mat;
}

export interface FlexFabricOptions {
  normalScale?: number;
  envMapIntensity?: number;
  doubleSide?: boolean;
  tailoredJeans?: boolean;
  isSkin?: boolean;
}

export function createFlexFabricMaterial(
  basePBR: PBRSet,
  tintColor: THREE.Color,
  isDenim = false,
  opts: FlexFabricOptions = {},
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: basePBR.map,
    roughnessMap: basePBR.roughnessMap,
    normalMap: basePBR.normalMap,
    aoMap: basePBR.aoMap || null,
    aoMapIntensity: isDenim ? 0.52 : 0.44,
    color: tintColor.clone(),
    normalScale: new THREE.Vector2(opts.normalScale || 1.12, opts.normalScale || 1.12),
    roughness: 1.0,
    envMapIntensity: opts.envMapIntensity ?? 0.25,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  const uFlex = { value: new THREE.Vector4(0, 0, 0, 0) };
  mat.userData.uFlex = uFlex;
  const tailoredJeans = Boolean(isDenim && opts.tailoredJeans);
  const isBareSkin = Boolean(opts.isSkin);
  mat.customProgramCacheKey = () =>
    `bokaap-flex-${isDenim ? 'denim' : isBareSkin ? 'skin' : 'fleece'}-${tailoredJeans ? 'tailored' : 'std'}-v2`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlex = uFlex;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <uv_pars_vertex>',
        `#include <uv_pars_vertex>
attribute vec4 aFlex;
varying vec4 vFlex;
varying vec2 vFlexUv;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vFlex = aFlex;
vFlexUv = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <bumpmap_pars_fragment>',
        `#include <bumpmap_pars_fragment>
uniform vec4 uFlex;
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
float creaseH = sin( vFlexUv.y * 34.0 + vFlexUv.x * 11.0 + chevronPhase * 3.4 ) * 0.58
              + sin( vFlexUv.y * 62.0 - vFlexUv.x * 15.0 - vFlex.w * 9.42 ) * 0.42;
diffuseColor.rgb *= ( 1.0 - flexW * ( 0.04 + 0.065 * max( 0.0, -creaseH ) ) );
${
  tailoredJeans
    ? `
float seamOut = smoothstep( 0.0055, 0.0012, min( abs( vFlexUv.x - 0.02 ), abs( vFlexUv.x - 0.98 ) ) );
float seamIn = smoothstep( 0.0050, 0.0012, abs( vFlexUv.x - 0.50 ) );
float legMask = 1.0 - smoothstep( 0.72, 0.80, vFlexUv.y );
float stitchLine = max( seamOut, seamIn ) * legMask;
float waistBand = smoothstep( 0.86, 0.88, vFlexUv.y ) * ( 1.0 - smoothstep( 0.92, 0.935, vFlexUv.y ) );
float beltStitch = smoothstep( 0.0030, 0.0008, abs( vFlexUv.y - 0.872 ) ) + smoothstep( 0.0030, 0.0008, abs( vFlexUv.y - 0.922 ) );
float kneeWear = smoothstep( 0.18, 0.0, abs( vFlexUv.y - 0.43 ) ) * smoothstep( 0.32, 0.0, abs( vFlex.w - 0.75 ) );
float thighWear = smoothstep( 0.20, 0.0, abs( vFlexUv.y - 0.64 ) ) * smoothstep( 0.35, 0.0, abs( vFlex.w - 0.75 ) );
diffuseColor.rgb *= mix( 1.0, 1.12, ( kneeWear * 0.65 + thighWear * 0.45 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.12 + vec3( 0.032, 0.022, 0.012 ), clamp( stitchLine * 0.42 + beltStitch * 0.45, 0.0, 0.55 ) );
diffuseColor.rgb *= ( 1.0 - waistBand * 0.10 );
`
    : ''
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if ( flexW > 0.01 ) {
  vec2 creaseGrad = vec2( dFdx( creaseH ), dFdy( creaseH ) ) * ( flexW * ${isDenim ? '2.5' : '2.0'} );
  normal = flexPerturbNormal( -vViewPosition, normal, creaseGrad, faceDirection );
}`,
      );
  };
  return mat;
}

export function createHairCardTexture(
  baseHex: string,
  seed = 6100,
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const size = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = cCanvas.height = size;
  const ctx = cCanvas.getContext('2d')!;
  const rng = mulberry32(seed);
  const base = new THREE.Color(baseHex);
  const height = new Float32Array(size * size);

  ctx.clearRect(0, 0, size, size);
  const strandCount = 160;
  for (let s = 0; s < strandCount; s++) {
    const x0 = (s / strandCount) * size + (rng() - 0.5) * 4;
    const tipLen = size * (0.6 + rng() * 0.38);
    const wave = (rng() - 0.5) * 16;
    const lw = 1.5 + rng() * 2.1;
    const lum = 0.72 + rng() * 0.42;
    const cr = Math.min(255, Math.round(base.r * 255 * lum + 12));
    const cg = Math.min(255, Math.round(base.g * 255 * lum + 8));
    const cb = Math.min(255, Math.round(base.b * 255 * lum + 6));

    const grad = ctx.createLinearGradient(x0, 0, x0 + wave, tipLen);
    grad.addColorStop(
      0.0,
      `rgba(${Math.round(cr * 0.65)},${Math.round(cg * 0.65)},${Math.round(cb * 0.65)},0.96)`,
    );
    grad.addColorStop(0.55, `rgba(${cr},${cg},${cb},0.94)`);
    grad.addColorStop(0.88, `rgba(${cr},${cg},${cb},0.65)`);
    grad.addColorStop(1.0, `rgba(${cr},${cg},${cb},0.0)`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(x0 + wave * 0.55, tipLen * 0.52, x0 + wave, tipLen);
    ctx.stroke();
  }
  const imgData = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    const a = imgData[i * 4 + 3] / 255;
    const lum = (imgData[i * 4] + imgData[i * 4 + 1] + imgData[i * 4 + 2]) / (3 * 255);
    height[i] = a * (0.4 + lum * 0.6);
  }
  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const normalMap = buildNormalTextureFromHeight(height, size, 1.8, 1, 1);
  return { map, normalMap };
}

export function createPigeonPlumageTexture(variant = 0): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const feather = tileableFBM(u, v, 14, 3, 990 + variant * 17);
      let r = 108;
      let g = 116;
      let b = 128;
      if (variant === 1) {
        r = 82;
        g = 88;
        b = 98;
      } else if (variant === 2) {
        r = 166;
        g = 170;
        b = 174;
      }

      if (v > 0.72 && v < 0.88) {
        const wBlend = Math.sin(((v - 0.72) / 0.16) * Math.PI);
        r = r + (222 - r) * wBlend * 0.75;
        g = g + (226 - g) * wBlend * 0.75;
        b = b + (230 - b) * wBlend * 0.75;
      }
      const speck = (feather - 0.5) * 26;
      img.data[idx] = Math.min(255, Math.max(0, r + speck));
      img.data[idx + 1] = Math.min(255, Math.max(0, g + speck));
      img.data[idx + 2] = Math.min(255, Math.max(0, b + speck));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPigeonWingTexture(variant = 0): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = variant === 1 ? '#5e6572' : variant === 2 ? '#b8bec5' : '#85909d';
  ctx.fillRect(0, 0, size, size);
  const grad = ctx.createLinearGradient(size * 0.35, 0, size, size * 0.8);
  grad.addColorStop(0, 'rgba(42, 46, 54, 0)');
  grad.addColorStop(0.55, 'rgba(42, 46, 54, 0.58)');
  grad.addColorStop(1, 'rgba(28, 31, 37, 0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(24, 26, 32, 0.88)';
  ctx.lineWidth = 14;
  for (const bx of [size * 0.32, size * 0.48]) {
    ctx.beginPath();
    ctx.moveTo(bx, 8);
    ctx.lineTo(bx - 22, size - 8);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(215, 222, 230, 0.16)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    ctx.beginPath();
    ctx.moveTo(10, i * 16);
    ctx.lineTo(size - 6, i * 16 + 18);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0, 'rgba(8, 8, 12, 0.85)');
  grad.addColorStop(0.45, 'rgba(10, 10, 14, 0.45)');
  grad.addColorStop(1, 'rgba(10, 10, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export function createWarningDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5b82e';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#181a1c';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);
  ctx.fillStyle = '#181a1c';
  ctx.beginPath();
  ctx.moveTo(74, 18);
  ctx.lineTo(42, 68);
  ctx.lineTo(64, 68);
  ctx.lineTo(50, 110);
  ctx.lineTo(86, 58);
  ctx.lineTo(64, 58);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStreetSignTexture(kind: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  const isBlade = kind === 'NAME_WALE' || kind === 'NAME_CHIAPPINI';
  c.width = isBlade ? 512 : 256;
  c.height = isBlade ? 128 : 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  if (kind === 'STOP') {
    ctx.fillStyle = '#ba2025';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * (Math.PI / 4);
      const px = 128 + Math.cos(a) * 120;
      const py = 128 + Math.sin(a) * 120;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#efeae0';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.fillStyle = '#f2ede2';
    ctx.font = 'bold 74px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', 128, 132);
  } else if (kind === 'NO_STOPPING' || kind === 'SPEED_30') {
    ctx.fillStyle = kind === 'NO_STOPPING' ? '#1e4a84' : '#ece8de';
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c42429';
    ctx.lineWidth = 24;
    ctx.stroke();
    if (kind === 'NO_STOPPING') {
      ctx.beginPath();
      ctx.moveTo(46, 46);
      ctx.lineTo(210, 210);
      ctx.moveTo(210, 46);
      ctx.lineTo(46, 210);
      ctx.lineWidth = 22;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#181a1e';
      ctx.font = 'bold 104px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('30', 128, 134);
    }
  } else {
    const label = kind === 'NAME_WALE' ? 'WALE ST' : 'CHIAPPINI ST';
    ctx.fillStyle = '#174882';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#efeae0';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, c.width - 12, c.height - 12);
    ctx.fillStyle = '#f4f0e8';
    ctx.font = 'bold 58px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, c.width * 0.5, c.height * 0.53);
  }

  ctx.fillStyle = 'rgba(180, 165, 145, 0.08)';
  for (let i = 0; i < 45; i++) {
    ctx.fillRect((i * 73) % c.width, (i * 41) % c.height, 6, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCarPaintPBR(
  colorHex: string,
  age = 0.45,
  seed = 5100,
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = roughCanvas.width = size;
  colorCanvas.height = roughCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const col = new THREE.Color(colorHex);
  const fadeCol = col.clone().lerp(new THREE.Color('#c8c2b6'), 0.22 * age);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p4 = idx * 4;
      const blotch = tileableFBM(u, v, 3, 3, seed);
      const peel = tileableFBM(u, v, 24, 2, seed + 19);
      const micro = hash2(x, y, seed + 73);
      const sunFade = Math.max(0, Math.min(1, (blotch - 0.35) * 1.4)) * age;
      const r =
        (col.r * (1 - sunFade) + fadeCol.r * sunFade) *
        (0.94 + blotch * 0.12 + (micro - 0.5) * 0.03);
      const g =
        (col.g * (1 - sunFade) + fadeCol.g * sunFade) *
        (0.94 + blotch * 0.12 + (micro - 0.5) * 0.03);
      const b =
        (col.b * (1 - sunFade) + fadeCol.b * sunFade) *
        (0.94 + blotch * 0.12 + (micro - 0.5) * 0.03);
      cImg.data[p4] = Math.min(255, Math.round(r * 255));
      cImg.data[p4 + 1] = Math.min(255, Math.round(g * 255));
      cImg.data[p4 + 2] = Math.min(255, Math.round(b * 255));
      cImg.data[p4 + 3] = 255;

      const rough = Math.min(
        0.88,
        Math.max(0.14, 0.2 + age * 0.28 + (blotch - 0.5) * 0.18 + (peel - 0.5) * 0.08),
      );
      const rb = Math.round(rough * 255);
      rImg.data[p4] = rImg.data[p4 + 1] = rImg.data[p4 + 2] = rb;
      rImg.data[p4 + 3] = 255;
      height[idx] = peel * 0.7 + micro * 0.3;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  const normalMap = buildNormalTextureFromHeight(height, size, 0.55, 2, 2);
  return { map, roughnessMap, normalMap };
}

export function createTireTreadPBR(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const size = 128;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = cCanvas.height = size;
  const ctx = cCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const groove =
        Math.abs(u - 0.28) < 0.055 || Math.abs(u - 0.5) < 0.045 || Math.abs(u - 0.72) < 0.055
          ? 1
          : 0;
      const sipe =
        Math.floor(((v * 22 + (u < 0.5 ? u : 1 - u) * 3) % 1) * 2) === 0 && u > 0.12 && u < 0.88
          ? 0.55
          : 0;
      const h = Math.max(0, 1.0 - groove * 0.85 - sipe * 0.45);
      const shade = Math.round(22 + h * 20 + (hash2(x, y, 811) - 0.5) * 8);
      const idx = (y * size + x) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = shade;
      img.data[idx + 3] = 255;
      height[y * size + x] = h;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 3);
  const normalMap = buildNormalTextureFromHeight(height, size, 2.2, 1, 3);
  return { map, normalMap };
}

export function createLicensePlateTexture(plateStr: string, isYellow = false): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = isYellow ? '#e5bf42' : '#ece9df';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1b1d21';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = '#1d4f8a';
  ctx.fillRect(6, 6, 22, h - 12);
  ctx.fillStyle = '#f3efe6';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('WC', 8, 36);
  ctx.fillStyle = '#181a1e';
  ctx.font = 'bold 32px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateStr, w * 0.55, h * 0.54);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTaxiRouteSignTexture(text = 'CAPE TOWN'): THREE.CanvasTexture {
  const w = 256;
  const h = 56;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#142642';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#e7b532';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w * 0.5, h * 0.53);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createVehicleContactShadowTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  for (let y = 0; y < h; y++) {
    const ny = (y / (h - 1)) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const nx = (x / (w - 1)) * 2 - 1;
      const dx = Math.max(0, Math.abs(nx) - 0.68) / 0.32;
      const dy = Math.max(0, Math.abs(ny) - 0.84) / 0.16;
      const d = Math.hypot(dx, dy);
      let a = Math.max(0, 1 - d);
      a = a * a * (3 - 2 * a) * 0.9;
      for (const wx of [-0.66, 0.66]) {
        for (const wy of [-0.56, 0.56]) {
          const wd = Math.hypot((nx - wx) / 0.24, (ny - wy) / 0.14);
          if (wd < 1) a = Math.max(a, (1 - wd * wd) * 0.96);
        }
      }
      ctx.fillStyle = `rgba(6, 7, 10, ${a.toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return new THREE.CanvasTexture(canvas);
}

export interface CityTowerArchetypeOpts {
  frameHex: string;
  glassHex: string;
  frameRough: number;
  frameMetal: number;
  glassMetal: number;
  cols: number;
  rows: number;
  mullionRatioX: number;
  spandrelRatioY: number;
  litRatio: number;
  spandrelAccent: boolean;
  tileW: number;
  tileH: number;
  seed: number;
}

export interface CityTowerArchetype {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  frameHex: string;
  frameRough: number;
  tileW: number;
  tileH: number;
}

export function createCityTowerArchetype(opts: CityTowerArchetypeOpts): CityTowerArchetype {
  const w = 512;
  const h = 512;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const mCanvas = document.createElement('canvas');
  const eCanvas = document.createElement('canvas');
  const hField = new Float32Array(w * h);
  cCanvas.width = rCanvas.width = mCanvas.width = eCanvas.width = w;
  cCanvas.height = rCanvas.height = mCanvas.height = eCanvas.height = h;
  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const mCtx = mCanvas.getContext('2d')!;
  const eCtx = eCanvas.getContext('2d')!;

  const frameCol = new THREE.Color(opts.frameHex);
  const glassCol = new THREE.Color(opts.glassHex);
  cCtx.fillStyle = `#${frameCol.getHexString()}`;
  cCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = `rgb(${Math.round(opts.frameRough * 255)},${Math.round(opts.frameRough * 255)},${Math.round(opts.frameRough * 255)})`;
  rCtx.fillRect(0, 0, w, h);
  mCtx.fillStyle = `rgb(${Math.round(opts.frameMetal * 255)},${Math.round(opts.frameMetal * 255)},${Math.round(opts.frameMetal * 255)})`;
  mCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  hField.fill(0.75);
  const rng = mulberry32(opts.seed);
  const cols = opts.cols;
  const rows = opts.rows;
  const cw = w / cols;
  const ch = h / rows;
  const padX = Math.max(2, cw * opts.mullionRatioX);
  const padY = Math.max(2, ch * opts.spandrelRatioY);

  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor(r * ch);
    if (opts.spandrelAccent && r % 4 === 0) {
      cCtx.fillStyle = 'rgba(255,248,236,0.12)';
      cCtx.fillRect(0, y0, w, Math.max(2, Math.floor(padY * 0.6)));
    }
    for (let c = 0; c < cols; c++) {
      const x = Math.floor(c * cw + padX * 0.5);
      const y = Math.floor(r * ch + padY * 0.5);
      const ww = Math.max(2, Math.floor(cw - padX));
      const wh = Math.max(2, Math.floor(ch - padY));
      const v = rng();
      const skyGrad = 0.78 + 0.34 * (1.0 - r / rows);
      const roomShift = 0.8 + rng() * 0.38;

      if (v < opts.litRatio) {
        cCtx.fillStyle = v < opts.litRatio * 0.45 ? '#e4be78' : '#b88f56';
        cCtx.fillRect(x, y, ww, wh);
        eCtx.fillStyle = v < opts.litRatio * 0.45 ? '#ffd485' : '#ba843e';
        eCtx.fillRect(x, y, ww, wh);
      } else {
        const rr = Math.min(255, Math.round(glassCol.r * 255 * skyGrad * roomShift));
        const gg = Math.min(255, Math.round(glassCol.g * 255 * skyGrad * roomShift));
        const bb = Math.min(255, Math.round(glassCol.b * 255 * skyGrad * roomShift));
        cCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
        cCtx.fillRect(x, y, ww, wh);
      }
      const gRough = Math.round((0.12 + rng() * 0.14) * 255);
      const gMetal = Math.round(opts.glassMetal * (0.85 + rng() * 0.2) * 255);
      rCtx.fillStyle = `rgb(${gRough},${gRough},${gRough})`;
      rCtx.fillRect(x, y, ww, wh);
      mCtx.fillStyle = `rgb(${gMetal},${gMetal},${gMetal})`;
      mCtx.fillRect(x, y, ww, wh);

      for (let py = y; py < Math.min(h, y + wh); py++) {
        for (let px = x; px < Math.min(w, x + ww); px++) {
          hField[py * w + px] = 0.12;
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  const metalnessMap = new THREE.CanvasTexture(mCanvas);
  metalnessMap.wrapS = metalnessMap.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;

  const normalMap = buildNormalTextureFromHeight(hField, w, 2.6, 1, 1);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    emissiveMap,
    frameHex: opts.frameHex,
    frameRough: opts.frameRough,
    tileW: opts.tileW,
    tileH: opts.tileH,
  };
}

export function createContainerCanvasSet(
  hex: string,
  codeStr: string,
  seed: number,
): { sideMap: THREE.CanvasTexture; doorMap: THREE.CanvasTexture } {
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 512;
  sCanvas.height = 256;
  const sCtx = sCanvas.getContext('2d')!;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = 256;
  dCanvas.height = 256;
  const dCtx = dCanvas.getContext('2d')!;
  const rng = mulberry32(seed);
  const col = new THREE.Color(hex);
  const r0 = Math.round(col.r * 255);
  const g0 = Math.round(col.g * 255);
  const b0 = Math.round(col.b * 255);

  sCtx.fillStyle = `rgb(${r0},${g0},${b0})`;
  sCtx.fillRect(0, 0, 512, 256);
  sCtx.fillStyle = 'rgba(20,22,25,0.28)';
  sCtx.fillRect(0, 0, 512, 16);
  sCtx.fillRect(0, 238, 512, 18);
  for (let i = 0; i < 28; i++) {
    const rx = rng() * 512;
    const rw = 4 + rng() * 14;
    const rh = 30 + rng() * 120;
    sCtx.fillStyle = rng() > 0.35 ? 'rgba(92,46,24,0.22)' : 'rgba(28,30,32,0.16)';
    sCtx.fillRect(rx, rng() * 90, rw, rh);
  }
  sCtx.fillStyle = 'rgba(242,238,230,0.82)';
  sCtx.fillRect(28, 64, 150, 14);
  sCtx.font = 'bold 28px monospace';
  sCtx.fillText(codeStr, 315, 76);
  sCtx.font = 'bold 16px monospace';
  sCtx.fillText('45G1  TARE 3820 KG', 315, 102);

  dCtx.fillStyle = `rgb(${r0},${g0},${b0})`;
  dCtx.fillRect(0, 0, 256, 256);
  dCtx.strokeStyle = '#1b1d20';
  dCtx.lineWidth = 8;
  dCtx.strokeRect(4, 4, 248, 248);
  dCtx.fillStyle = '#181a1c';
  dCtx.fillRect(125, 10, 6, 236);
  dCtx.fillStyle = '#adb4bc';
  for (const lx of [52, 92, 162, 202]) {
    dCtx.fillRect(lx - 4, 14, 8, 228);
    dCtx.fillStyle = '#4e545b';
    dCtx.fillRect(lx - 7, 134, 14, 16);
    dCtx.fillStyle = '#adb4bc';
  }
  dCtx.fillStyle = '#e8e2d4';
  dCtx.fillRect(168, 42, 62, 34);
  dCtx.fillStyle = '#1f2328';
  dCtx.font = 'bold 12px monospace';
  dCtx.fillText(codeStr.slice(0, 4), 174, 58);

  const sideMap = new THREE.CanvasTexture(sCanvas);
  sideMap.colorSpace = THREE.SRGBColorSpace;
  sideMap.anisotropy = 4;
  const doorMap = new THREE.CanvasTexture(dCanvas);
  doorMap.colorSpace = THREE.SRGBColorSpace;
  doorMap.anisotropy = 4;
  return { sideMap, doorMap };
}

export function createShipHullTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(9411);

  ctx.fillStyle = '#202832';
  ctx.fillRect(0, 0, w, 172);
  ctx.fillStyle = '#dfe2e5';
  ctx.fillRect(0, 168, w, 7);
  ctx.fillStyle = '#6b2520';
  ctx.fillRect(0, 175, w, 81);

  ctx.strokeStyle = 'rgba(12,16,20,0.45)';
  ctx.lineWidth = 2;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 168);
    ctx.stroke();
  }
  for (let y = 36; y < 168; y += 42) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  for (let i = 0; i < 42; i++) {
    const sx = 24 + rng() * (w - 48);
    const sy = 18 + rng() * 65;
    const sw = 4 + rng() * 14;
    const sh = 65 + rng() * 115;
    const grad = ctx.createLinearGradient(0, sy, 0, sy + sh);
    grad.addColorStop(0, 'rgba(148,68,32,0.52)');
    grad.addColorStop(0.55, 'rgba(116,52,26,0.34)');
    grad.addColorStop(1, 'rgba(72,38,22,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(sx, sy, sw, sh);
  }
  const scum = ctx.createLinearGradient(0, 152, 0, 198);
  scum.addColorStop(0, 'rgba(200,202,198,0)');
  scum.addColorStop(0.45, 'rgba(186,184,174,0.22)');
  scum.addColorStop(1, 'rgba(32,48,34,0.42)');
  ctx.fillStyle = scum;
  ctx.fillRect(0, 152, w, 46);

  ctx.strokeStyle = 'rgba(235,232,226,0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(512, 134, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(486, 134);
  ctx.lineTo(538, 134);
  ctx.stroke();
  ctx.fillStyle = 'rgba(235,232,226,0.85)';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('CAPE TOWN', 140, 62);
  ctx.fillText('CAPE FLATS', 760, 62);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
