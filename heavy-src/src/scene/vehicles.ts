import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_W, SLOPE_ANGLE, roadY } from './timeline';
import {
  createCarPaintPBR,
  createLicensePlateTexture,
  createTaxiRouteSignTexture,
  createTireTreadPBR,
} from './textures';

export interface VehicleMaterials {
  carTrimDarkMat: THREE.MeshStandardMaterial;
  ironMat: THREE.MeshStandardMaterial;
}

interface MergeBucket {
  geos: THREE.BufferGeometry[];
  needUv: boolean;
  needColor: boolean;
}

function normalizeGeoForMerge(
  src: THREE.BufferGeometry,
  worldMat: THREE.Matrix4,
  needUv: boolean,
  needColor: boolean,
  tint?: THREE.Color,
  multiplyExistingColor = false,
): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position');
  if (!posAttr || posAttr.count < 3) return null;

  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(worldMat);

  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  if (worldMat.determinant() < 0) {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    const swap = (a: THREE.BufferAttribute | undefined, i0: number, i1: number) => {
      if (!a) return;
      for (let k = 0; k < a.itemSize; k++) {
        const tmp = a.array[i0 * a.itemSize + k];
        (a.array as Float32Array)[i0 * a.itemSize + k] = a.array[i1 * a.itemSize + k];
        (a.array as Float32Array)[i1 * a.itemSize + k] = tmp;
      }
    };
    for (let i = 0; i + 2 < pos.count; i += 3) {
      swap(pos, i + 1, i + 2);
      swap(nor, i + 1, i + 2);
      swap(uv, i + 1, i + 2);
      swap(col, i + 1, i + 2);
    }
    for (let i = 0; i < nor.count; i++) {
      nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
    }
  }

  const count = g.getAttribute('position').count;
  const keep = new Set<string>(['position', 'normal']);

  if (needUv) {
    keep.add('uv');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
  }

  if (needColor) {
    keep.add('color');
    const existing = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    const tr = tint ? tint.r : 1;
    const tg = tint ? tint.g : 1;
    const tb = tint ? tint.b : 1;
    const arr = new Float32Array(count * 3);
    if (multiplyExistingColor && existing) {
      for (let i = 0; i < count; i++) {
        arr[i * 3] = existing.getX(i) * tr;
        arr[i * 3 + 1] = existing.getY(i) * tg;
        arr[i * 3 + 2] = existing.getZ(i) * tb;
      }
    } else if (existing && !tint) {
      for (let i = 0; i < count; i++) {
        arr[i * 3] = existing.getX(i);
        arr[i * 3 + 1] = existing.getY(i);
        arr[i * 3 + 2] = existing.getZ(i);
      }
    } else {
      for (let i = 0; i < count; i++) {
        arr[i * 3] = tr;
        arr[i * 3 + 1] = tg;
        arr[i * 3 + 2] = tb;
      }
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  }

  for (const attrName of Object.keys(g.attributes)) {
    if (!keep.has(attrName)) g.deleteAttribute(attrName);
  }
  for (const attrName of keep) {
    const a = g.getAttribute(attrName) as THREE.BufferAttribute | undefined;
    if (a && !(a.array instanceof Float32Array)) {
      const arr = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) {
        for (let k = 0; k < a.itemSize; k++) {
          arr[i * a.itemSize + k] =
            k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : a.getZ(i);
        }
      }
      g.setAttribute(attrName, new THREE.Float32BufferAttribute(arr, a.itemSize));
    }
  }
  return g;
}

class VehicleMergeCollector {
  private buckets = new Map<string, MergeBucket>();

  add(
    key: string,
    mesh: THREE.Mesh,
    needUv: boolean,
    needColor: boolean,
    tint?: THREE.Color,
    multiplyExistingColor = false,
  ) {
    let b = this.buckets.get(key);
    if (!b) {
      b = { geos: [], needUv, needColor };
      this.buckets.set(key, b);
    }
    mesh.updateWorldMatrix(true, false);
    const ng = normalizeGeoForMerge(
      mesh.geometry,
      mesh.matrixWorld,
      needUv,
      needColor,
      tint,
      multiplyExistingColor,
    );
    if (ng) b.geos.push(ng);
  }

  buildAndAttach(
    scene: THREE.Scene,
    key: string,
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    name: string,
    renderOrder = 0,
  ) {
    const b = this.buckets.get(key);
    if (!b || b.geos.length === 0) return;
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) return;
    const out = new THREE.Mesh(merged, mat);
    out.name = name;
    out.castShadow = castShadow;
    out.receiveShadow = receiveShadow;
    out.renderOrder = renderOrder;
    out.userData.noBatch = true;
    scene.add(out);
    for (const g of b.geos) {
      if (g !== merged) g.dispose();
    }
  }
}

function createPlateAtlasTexture(plates: string[]): THREE.CanvasTexture {
  const cols = 3;
  const rows = 2;
  const cellW = 256;
  const cellH = 64;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e7e4db';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < plates.length && i < cols * rows; i++) {
    const pTex = createLicensePlateTexture(plates[i], false);
    const cx = (i % cols) * cellW;
    const cy = Math.floor(i / cols) * cellH;
    ctx.drawImage(pTex.image as HTMLCanvasElement, cx, cy, cellW, cellH);
    pTex.dispose();
  }
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return atlas;
}

function remapPlateBoxUV(geo: THREE.BufferGeometry, plateIndex: number) {
  const cols = 3;
  const rows = 2;
  const cx = plateIndex % cols;
  const cy = Math.floor(plateIndex / cols);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const u0 = cx / cols + 0.004;
  const u1 = (cx + 1) / cols - 0.004;
  // CanvasTexture flipY = true: row 0 sits at top (v in [0.5, 1.0])
  const v0 = 1.0 - (cy + 1) / rows + 0.01;
  const v1 = 1.0 - cy / rows - 0.01;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
}

function createSoftVehicleContactAOTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const can = document.createElement('canvas');
  can.width = w;
  can.height = h;
  const ctx = can.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Broad feathered under-chassis penumbra (Gaussian-like soft ramp so edges never read as cutouts)
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(0.56, 0.98);
  const bodyGrad = ctx.createRadialGradient(0, 0, h * 0.06, 0, 0, h * 0.49);
  bodyGrad.addColorStop(0.0, 'rgba(4,6,10,0.86)');
  bodyGrad.addColorStop(0.36, 'rgba(4,6,10,0.72)');
  bodyGrad.addColorStop(0.64, 'rgba(4,6,10,0.34)');
  bodyGrad.addColorStop(0.84, 'rgba(4,6,10,0.10)');
  bodyGrad.addColorStop(1.0, 'rgba(4,6,10,0.0)');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, 0, h * 0.49, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Four darker tire-contact anchors beneath front/rear axle positions
  const tires: [number, number][] = [
    [w * 0.24, h * 0.24],
    [w * 0.76, h * 0.24],
    [w * 0.24, h * 0.76],
    [w * 0.76, h * 0.76],
  ];
  for (const [tx, ty] of tires) {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(0.75, 1.35);
    const tg = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    tg.addColorStop(0.0, 'rgba(2,3,6,0.68)');
    tg.addColorStop(0.5, 'rgba(2,3,6,0.28)');
    tg.addColorStop(1.0, 'rgba(2,3,6,0.0)');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(can);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildParkedVehicles(
  scene: THREE.Scene,
  ironMat: THREE.MeshStandardMaterial,
): VehicleMaterials {
  // Single shared PBR orange-peel paint base (per-car color baked into vertexColors -> 1 draw call!)
  const sharedPaintPBR = createCarPaintPBR('#f5f5f5', 0.36, 5100);
  sharedPaintPBR.map.repeat.set(1.5, 1.5);
  sharedPaintPBR.roughnessMap.repeat.set(1.5, 1.5);
  sharedPaintPBR.normalMap.repeat.set(3.0, 3.0);

  const sharedPaintMat = new THREE.MeshPhysicalMaterial({
    map: sharedPaintPBR.map,
    roughnessMap: sharedPaintPBR.roughnessMap,
    normalMap: sharedPaintPBR.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.22,
    metalness: 0.48,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    vertexColors: true,
    transmission: 0.0,
    envMapIntensity: 1.55,
  });

  // Shared tire tread texture (1 draw call for all 24 tires!)
  const tireTreadPBR = createTireTreadPBR();
  const tireTreadMat = new THREE.MeshStandardMaterial({
    map: tireTreadPBR.map,
    normalMap: tireTreadPBR.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.86,
  });

  // Shared vertex-colored matte/satin trim, sidewalls, wheel wells, interior, seams & van stripes
  const vehicleTrimVC = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.80,
    metalness: 0.06,
    vertexColors: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.35,
  });

  // Shared vertex-colored metallic rims, chrome trim, lug rings, brake discs, calipers & exhaust
  const vehicleMetalVC = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.22,
    metalness: 0.90,
    vertexColors: true,
    envMapIntensity: 1.68,
  });

  // Shared clearcoat lamp lenses (zero extra passes/lights, subtle red taillight & warm headlight reflector tint)
  const vehicleLensVC = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.08,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    vertexColors: true,
    transmission: 0.0,
    envMapIntensity: 2.05,
  });
  vehicleLensVC.customProgramCacheKey = () => 'bokaap-vehicle-lens-emissive-v2';
  vehicleLensVC.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
float tailMask = step( 0.28, vColor.r ) * step( vColor.g, 0.08 ) * step( vColor.b, 0.08 );
float headMask = step( 0.72, vColor.r ) * step( 0.65, vColor.g ) * step( 0.42, vColor.b );
totalEmissiveRadiance += vec3( 0.26, 0.022, 0.018 ) * tailMask + vec3( 0.055, 0.045, 0.032 ) * headMask;`,
    );
  };

  // Shared tinted automotive glass: clearcoat + opacity + envMap + subtle sky reflection streak (transmission = 0!)
  const vehicleGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.05,
    metalness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.72,
    vertexColors: true,
    transmission: 0.0,
    envMapIntensity: 2.55,
  });
  vehicleGlassMat.customProgramCacheKey = () => 'bokaap-vehicle-glass-streak-v1';
  vehicleGlassMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vGlassWorldPos;\nvarying vec3 vGlassWorldNorm;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvGlassWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGlassWorldNorm = normalize(mat3(modelMatrix) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vGlassWorldPos;\nvarying vec3 vGlassWorldNorm;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 gView = normalize(cameraPosition - vGlassWorldPos);
float gFres = pow(1.0 - max(dot(gView, normalize(vGlassWorldNorm)), 0.0), 3.0);
vec3 gRefl = reflect(-gView, normalize(vGlassWorldNorm));
float skyBand = smoothstep(0.05, 0.55, gRefl.y) * smoothstep(-0.35, 0.45, gRefl.x * 0.65 - gRefl.z * 0.45);
float streak = pow(max(0.0, sin((vGlassWorldPos.x * 1.9 + vGlassWorldPos.z * 0.85 + vGlassWorldPos.y * 2.2) * 2.4)), 14.0) * smoothstep(-0.05, 0.4, gRefl.y);
diffuseColor.rgb += mix(vec3(0.16, 0.25, 0.34), vec3(0.58, 0.62, 0.66), skyBand) * (gFres * 0.58 + streak * 0.32);`,
      );
  };

  // Exposed shared dark trim material for downstream street prop builders
  const carTrimDarkMat = new THREE.MeshStandardMaterial({
    color: '#1e2024',
    roughness: 0.72,
    metalness: 0.08,
  });

  // Color palette baked into vertex colors of the 3 shared material buckets
  const C = {
    sidewall: new THREE.Color('#1a1c1f'),
    well: new THREE.Color('#0d0e11'),
    trim: new THREE.Color('#1e2024'),
    seam: new THREE.Color('#0f1013'),
    interior: new THREE.Color('#16181c'),
    vanBlue: new THREE.Color('#1b508f'),
    vanGold: new THREE.Color('#d49e2c'),
    iron: new THREE.Color('#2c2e33'),
    alloy: new THREE.Color('#c4cacf'),
    steel: new THREE.Color('#7f858d'),
    disc: new THREE.Color('#80858c'),
    caliper: new THREE.Color('#6a2522'),
    chrome: new THREE.Color('#dde2e8'),
    headlight: new THREE.Color('#fff5d8'),
    amber: new THREE.Color('#e38d1c'),
    taillight: new THREE.Color('#cf1d21'),
    reverse: new THREE.Color('#e6e3da'),
    glassSedan: new THREE.Color('#20313d'),
    glassPrivacy: new THREE.Color('#131d25'),
  };

  const vehiclePlates = [
    'CA 312-904',
    'CA 482-119',
    'CA 803-512',
    'CA 719-402',
    'CA 209-645',
    'CA 655-831',
  ];
  const plateAtlasTex = createPlateAtlasTexture(vehiclePlates);
  const plateAtlasMat = new THREE.MeshStandardMaterial({
    map: plateAtlasTex,
    roughness: 0.40,
    metalness: 0.08,
  });

  const vehicleShadowTex = createSoftVehicleContactAOTexture();
  const carShadowMat = new THREE.MeshBasicMaterial({
    map: vehicleShadowTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadowMatrices: THREE.Matrix4[] = [];

  const routeTex = createTaxiRouteSignTexture('CAPE TOWN');
  const routeSignMat = new THREE.MeshStandardMaterial({
    map: routeTex,
    emissiveMap: routeTex,
    emissive: '#ffd54f',
    emissiveIntensity: 0.24,
    roughness: 0.4,
  });

  const collector = new VehicleMergeCollector();
  const push = (
    bucket: 'paint' | 'tread' | 'trim' | 'metal' | 'lens' | 'glass' | 'plate' | 'route',
    mesh: THREE.Mesh,
    tint?: THREE.Color,
    mulExisting = false,
  ) => {
    const needUv = bucket === 'paint' || bucket === 'tread' || bucket === 'plate' || bucket === 'route';
    const needColor = bucket === 'paint' || bucket === 'trim' || bucket === 'metal' || bucket === 'lens' || bucket === 'glass';
    collector.add(bucket, mesh, needUv, needColor, tint, mulExisting);
  };

  // Scratch holder group so world matrices reflect slope/position cleanly without mutating scene
  const buildRoot = new THREE.Group();

  function addCarWheel(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    r = 0.305,
    w = 0.205,
    style = 'alloy5',
  ) {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    parent.add(wg);
    const outSign = x >= 0 ? 1 : -1;

    const tread = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w * 0.78, 22, 1, true));
    tread.rotation.z = Math.PI / 2;
    wg.add(tread);
    push('tread', tread);

    const swProfile = [
      new THREE.Vector2(r * 0.56, -w * 0.48),
      new THREE.Vector2(r * 0.76, -w * 0.5),
      new THREE.Vector2(r * 0.96, -w * 0.44),
      new THREE.Vector2(r, -w * 0.39),
      new THREE.Vector2(r, w * 0.39),
      new THREE.Vector2(r * 0.96, w * 0.44),
      new THREE.Vector2(r * 0.76, w * 0.5),
      new THREE.Vector2(r * 0.56, w * 0.48),
    ];
    const swGeo = new THREE.LatheGeometry(swProfile, 22);
    swGeo.rotateZ(Math.PI / 2);
    const swMesh = new THREE.Mesh(swGeo);
    wg.add(swMesh);
    push('trim', swMesh, C.sidewall);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.57, r * 0.57, w * 0.88, 18, 1, true));
    barrel.rotation.z = Math.PI / 2;
    wg.add(barrel);
    push('trim', barrel, C.well);

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.44, r * 0.44, 0.024, 16));
    disc.rotation.z = Math.PI / 2;
    disc.position.x = outSign * (w * 0.14);
    wg.add(disc);
    push('metal', disc, C.disc);

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.04, r * 0.28, r * 0.18));
    caliper.position.set(outSign * (w * 0.15), r * 0.16, -r * 0.28);
    wg.add(caliper);
    push('metal', caliper, C.caliper);

    const rimCol = style === 'steel' ? C.steel : C.alloy;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.55, 0.018, 8, 20));
    lip.rotation.y = Math.PI / 2;
    lip.position.x = outSign * (w * 0.44);
    wg.add(lip);
    push('metal', lip, rimCol);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.15, r * 0.17, 0.044, 12));
    hub.rotation.z = Math.PI / 2;
    hub.position.x = outSign * (w * 0.42);
    wg.add(hub);
    push('metal', hub, style === 'steel' ? C.chrome : rimCol);

    // Chrome lug nut ring detail (merged into metal bucket — 0 extra draw calls!)
    const lugCount = style === 'steel' ? 6 : 5;
    for (let li = 0; li < lugCount; li++) {
      const a = (li / lugCount) * Math.PI * 2;
      const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.022, 6));
      lug.rotation.z = Math.PI / 2;
      lug.position.set(outSign * (w * 0.435), Math.sin(a) * r * 0.19, Math.cos(a) * r * 0.19);
      wg.add(lug);
      push('metal', lug, C.chrome);
    }

    if (style === 'steel') {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.54, r * 0.48, 0.028, 16));
      dish.rotation.z = Math.PI / 2;
      dish.position.x = outSign * (w * 0.36);
      wg.add(dish);
      push('metal', dish, rimCol);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.034, 8));
        hole.rotation.z = Math.PI / 2;
        hole.position.set(outSign * (w * 0.37), Math.sin(a) * r * 0.4, Math.cos(a) * r * 0.4);
        wg.add(hole);
        push('trim', hole, C.well);
      }
    } else {
      const spokeCount = style === 'alloy6' ? 6 : 5;
      for (let i = 0; i < spokeCount; i++) {
        const a = (i / spokeCount) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.026, r * 0.42, 0.036));
        spoke.position.set(
          outSign * (w * 0.39),
          Math.sin(a) * r * 0.33,
          Math.cos(a) * r * 0.33,
        );
        spoke.rotation.x = -a + Math.PI / 2;
        wg.add(spoke);
        push('metal', spoke, rimCol);
      }
    }
  }

  function createWrapBumper(width: number, height: number, wrapDepth: number, zSign: number) {
    const shape = new THREE.Shape();
    const hw = width * 0.5;
    const rCorner = 0.22;
    shape.moveTo(-hw, 0);
    shape.lineTo(-hw, -wrapDepth + rCorner);
    shape.quadraticCurveTo(-hw, -wrapDepth, -hw + rCorner, -wrapDepth);
    shape.lineTo(hw - rCorner, -wrapDepth);
    shape.quadraticCurveTo(hw, -wrapDepth, hw, -wrapDepth + rCorner);
    shape.lineTo(hw, 0);
    shape.lineTo(hw - 0.12, 0);
    shape.lineTo(hw - 0.12, -wrapDepth + 0.14);
    shape.lineTo(-hw + 0.12, -wrapDepth + 0.14);
    shape.lineTo(-hw + 0.12, 0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.024,
      bevelThickness: 0.026,
    });
    geo.rotateX(Math.PI / 2);
    if (zSign > 0) geo.rotateY(Math.PI);
    return new THREE.Mesh(geo);
  }

  function buildLoftedSurface(
    zStations: number[],
    crossPointFn: (z: number) => [number, number][],
    vertexColorFn: ((x: number, y: number, z: number) => [number, number, number]) | null,
    capEnds = true,
  ) {
    const nZ = zStations.length;
    const nU = crossPointFn(zStations[0]).length;
    const pos: number[] = [];
    const uvs: number[] = [];
    const cols: number[] = [];
    const idx: number[] = [];

    for (let i = 0; i < nZ; i++) {
      const z = zStations[i];
      const ring = crossPointFn(z);
      for (let j = 0; j < nU; j++) {
        const [x, y] = ring[j];
        pos.push(x, y, z);
        uvs.push((j / (nU - 1)) * 2.0, (z + 2.5) * 0.38);
        const [cr, cg, cb] = vertexColorFn ? vertexColorFn(x, y, z) : [1, 1, 1];
        cols.push(cr, cg, cb);
      }
    }

    for (let i = 0; i < nZ - 1; i++) {
      for (let j = 0; j < nU - 1; j++) {
        const p00 = i * nU + j;
        const p10 = (i + 1) * nU + j;
        const p01 = i * nU + (j + 1);
        const p11 = (i + 1) * nU + (j + 1);
        idx.push(p00, p10, p01, p10, p11, p01);
      }
    }

    if (capEnds) {
      const half = Math.floor((nU - 1) / 2);
      for (let j = 0; j < half; j++) {
        const L0 = j;
        const L1 = j + 1;
        const R0 = nU - 1 - j;
        const R1 = nU - 2 - j;
        if (L1 === R1) idx.push(L0, L1, R0);
        else idx.push(L0, L1, R0, L1, R1, R0);
      }
      const off = (nZ - 1) * nU;
      for (let j = 0; j < half; j++) {
        const L0 = off + j;
        const L1 = off + j + 1;
        const R0 = off + nU - 1 - j;
        const R1 = off + nU - 2 - j;
        if (L1 === R1) idx.push(L0, R0, L1);
        else idx.push(L0, R0, L1, L1, R0, R1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function buildClosedRoofGeo(
    zStations: number[],
    halfWidthFn: (z: number) => number,
    yEdgeFn: (z: number) => number,
    domeFn: (z: number) => number,
    thickness = 0.048,
    topBrightness = 1.0,
    zCurveFn: ((z: number, v: number, i: number, nZ: number) => number) | null = null,
  ) {
    const nZ = zStations.length;
    const nSpan = 10;
    const ringN = (nSpan + 1) * 2;
    const pos: number[] = [];
    const uvs: number[] = [];
    const cols: number[] = [];
    const idx: number[] = [];

    for (let i = 0; i < nZ; i++) {
      const z = zStations[i];
      const rw = halfWidthFn(z);
      const yE = yEdgeFn(z);
      const dAmt = domeFn(z);
      for (let j = 0; j <= nSpan; j++) {
        const v = (j / nSpan) * 2 - 1;
        const drop = Math.abs(v) > 0.85 ? ((Math.abs(v) - 0.85) / 0.15) * 0.016 : 0;
        const yTop = yE + (1 - v * v) * dAmt - drop;
        const zCur = zCurveFn ? zCurveFn(z, v, i, nZ) : z;
        pos.push(v * rw, yTop, zCur);
        uvs.push(j / nSpan, (z + 2.5) * 0.4);
        cols.push(topBrightness, topBrightness, topBrightness);
      }
      for (let j = nSpan; j >= 0; j--) {
        const v = (j / nSpan) * 2 - 1;
        const drop = Math.abs(v) > 0.85 ? ((Math.abs(v) - 0.85) / 0.15) * 0.01 : 0;
        const yBot = yE - thickness + (1 - v * v) * (dAmt * 0.72) - drop;
        const zCur = zCurveFn ? zCurveFn(z, v, i, nZ) : z;
        pos.push(v * (rw - 0.016), yBot, zCur);
        uvs.push(j / nSpan, (z + 2.5) * 0.4);
        cols.push(0.22, 0.22, 0.24);
      }
    }

    for (let i = 0; i < nZ - 1; i++) {
      for (let j = 0; j < ringN; j++) {
        const jNext = (j + 1) % ringN;
        const p00 = i * ringN + j;
        const p10 = (i + 1) * ringN + j;
        const p01 = i * ringN + jNext;
        const p11 = (i + 1) * ringN + jNext;
        idx.push(p00, p10, p01, p10, p11, p01);
      }
    }

    for (let j = 0; j < nSpan; j++) {
      const T0 = j;
      const T1 = j + 1;
      const B0 = ringN - 1 - j;
      const B1 = ringN - 2 - j;
      idx.push(T0, T1, B0, T1, B1, B0);
    }
    const off = (nZ - 1) * ringN;
    for (let j = 0; j < nSpan; j++) {
      const T0 = off + j;
      const T1 = off + j + 1;
      const B0 = off + ringN - 1 - j;
      const B1 = off + ringN - 2 - j;
      idx.push(T0, B0, T1, T1, B0, B1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function createCurvedGlassPane(
    wBot: number,
    wTop: number,
    pBotL: THREE.Vector3,
    pTopL: THREE.Vector3,
    bowZ = 0.045,
  ) {
    const nx = 8;
    const ny = 4;
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    for (let iy = 0; iy <= ny; iy++) {
      const v = iy / ny;
      for (let ix = 0; ix <= nx; ix++) {
        const u = ix / nx;
        const xNorm = u * 2 - 1;
        const xBot = THREE.MathUtils.lerp(-wBot * 0.5, wBot * 0.5, u);
        const xTop = THREE.MathUtils.lerp(-wTop * 0.5, wTop * 0.5, u);
        const x = THREE.MathUtils.lerp(xBot, xTop, v);
        const y = THREE.MathUtils.lerp(pBotL.y, pTopL.y, v) + (1 - xNorm * xNorm) * 0.016;
        const z = THREE.MathUtils.lerp(pBotL.z, pTopL.z, v) - (1 - xNorm * xNorm) * bowZ;
        pos.push(x, y, z);
        uvs.push(u, v);
      }
    }
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = iy * (nx + 1) + ix;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo);
  }

  interface SedanOpts {
    age?: number;
    roofRack?: boolean;
    sunroof?: boolean;
    wheelStyle?: string;
    mudflaps?: boolean;
    plateIndex: number;
    isHatch?: boolean;
  }

  function addOldSedan(colorHex: string, side: number, zPos: number, opts: SedanOpts) {
    const {
      age = 0.45,
      roofRack = false,
      sunroof = false,
      wheelStyle = 'alloy5',
      mudflaps = false,
      plateIndex,
      isHatch = false,
    } = opts;

    const paintTint = new THREE.Color(colorHex);
    const slopeAnchor = new THREE.Group();
    const xPos = side * (ROAD_W * 0.5 - 1.12);
    slopeAnchor.position.set(xPos, roadY(zPos), zPos);
    slopeAnchor.rotation.x = -SLOPE_ANGLE;
    buildRoot.add(slopeAnchor);

    const car = new THREE.Group();
    if (side === -1) car.rotation.y = Math.PI;
    slopeAnchor.add(car);

    const archR = 0.375;
    const archCY = 0.305;
    const sedanHalfW = (z: number) => {
      let w = 0.848;
      if (z < -1.0) {
        const t = (-1.0 - z) / 1.08;
        w = 0.848 - t * t * 0.115;
      } else if (z > 1.0) {
        const t = (z - 1.0) / 1.02;
        w = 0.848 - t * t * 0.095;
      }
      for (const az of [-1.28, 1.28]) {
        const dz = Math.abs(z - az) / 0.46;
        if (dz < 1.0) w += Math.cos(dz * Math.PI * 0.5) * 0.024;
      }
      return w;
    };
    const sedanDeckY = (z: number) => {
      if (z < -1.88) {
        const t = (-1.88 - z) / 0.2;
        return 0.655 - t * t * 0.16;
      }
      if (z < -1.02) {
        const t = (z - -1.88) / 0.86;
        return 0.655 + t * 0.155;
      }
      if (z <= 1.22) return 0.81 + ((z + 1.02) / 2.24) * 0.03;
      if (z <= 1.94) {
        const t = (z - 1.22) / 0.72;
        return isHatch ? 0.84 - t * 0.08 : 0.84 - t * 0.045;
      }
      const t = (z - 1.94) / 0.08;
      return (isHatch ? 0.76 : 0.795) - t * t * 0.18;
    };
    const sedanSillY = (z: number) => {
      let y = 0.205;
      if (z < -1.72) y += ((-1.72 - z) / 0.36) * 0.085;
      if (z > 1.72) y += ((z - 1.72) / 0.3) * 0.095;
      for (const az of [-1.28, 1.28]) {
        const dz = Math.abs(z - az);
        if (dz < archR) {
          y = Math.max(y, archCY + Math.sqrt(Math.max(0, archR * archR - dz * dz)));
        }
      }
      return y;
    };

    const zSet = new Set([-2.08, -2.02, -1.94, -1.84, -1.74]);
    for (const az of [-1.28, 1.28]) {
      for (let k = 0; k <= 12; k++) {
        const a = Math.PI * (1 - k / 12);
        zSet.add(+(az - Math.cos(a) * archR).toFixed(4));
      }
    }
    for (const zExtra of [-0.82, -0.45, 0.0, 0.45, 0.82, 1.74, 1.88, 1.96, 2.02]) zSet.add(zExtra);
    const zStations = Array.from(zSet).sort((a, b) => a - b);

    const bodyGeo = buildLoftedSurface(
      zStations,
      (z) => {
        const hw = sedanHalfW(z);
        const yBot = sedanSillY(z);
        const yTop = sedanDeckY(z);
        const ySpan = Math.max(0.08, yTop - yBot);
        const yShoulder = yTop - Math.min(0.085, ySpan * 0.24);
        const yMid = yBot + ySpan * 0.44;
        const xSill = hw * 0.89;
        const xMid = hw * 1.015;
        const xSh = hw * 0.965;
        const xHoodEdge = hw * 0.83;
        const crown = z < -1.0 || z > 1.22 ? 0.036 : 0.012;
        const hoodRib = z < -1.02 && z > -1.96 ? 0.01 : 0.0;
        return [
          [-xSill, yBot],
          [-xMid, yMid],
          [-xSh, yShoulder],
          [-xHoodEdge, yTop - 0.012],
          [-hw * 0.5, yTop + crown * 0.65 + hoodRib],
          [0, yTop + crown],
          [hw * 0.5, yTop + crown * 0.65 + hoodRib],
          [xHoodEdge, yTop - 0.012],
          [xSh, yShoulder],
          [xMid, yMid],
          [xSill, yBot],
        ];
      },
      (_x, y, z) => {
        const dustT = Math.max(0, Math.min(1, (0.42 - y) / 0.22));
        const spray = z > 1.5 || (z > -0.92 && z < -0.62) ? 0.18 : 0.0;
        const grime = Math.min(1, dustT * (0.68 + age * 0.32) + dustT * spray);
        const topFade = y > 0.74 ? 0.06 * age : 0.0;
        return [
          1.0 - grime * 0.19 + topFade,
          1.0 - grime * 0.22 + topFade,
          1.0 - grime * 0.27 + topFade,
        ];
      },
      true,
    );
    const bodyMesh = new THREE.Mesh(bodyGeo);
    car.add(bodyMesh);
    push('paint', bodyMesh, paintTint, true);

    const chassisPan = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.28, 3.96));
    chassisPan.position.set(0, 0.3, -0.02);
    car.add(chassisPan);
    push('trim', chassisPan, C.well);

    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 10));
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(-0.46, 0.21, 1.98);
    car.add(exhaust);
    push('metal', exhaust, C.chrome);

    for (const wz of [-1.28, 1.28]) {
      for (const sx of [-1, 1]) {
        const wellDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.372, 0.372, 0.34, 16, 1, true, 0, Math.PI));
        wellDrum.rotation.z = Math.PI / 2;
        wellDrum.position.set(sx * 0.69, archCY, wz);
        car.add(wellDrum);
        push('trim', wellDrum, C.well);

        const wellBack = new THREE.Mesh(new THREE.CircleGeometry(0.37, 14, 0, Math.PI));
        wellBack.rotation.y = (sx * Math.PI) / 2;
        wellBack.position.set(sx * 0.52, archCY, wz);
        car.add(wellBack);
        push('trim', wellBack, C.well);

        const archLip = new THREE.Mesh(new THREE.TorusGeometry(0.382, 0.022, 7, 20, Math.PI));
        archLip.rotation.y = Math.PI / 2;
        archLip.position.set(sx * 0.855, archCY, wz);
        car.add(archLip);
        push('trim', archLip, C.trim);

        if (mudflaps) {
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.16, 0.024));
          flap.position.set(sx * 0.78, 0.16, wz + 0.35);
          flap.rotation.x = 0.12;
          car.add(flap);
          push('trim', flap, C.trim);
        }
      }
    }

    const fBump = createWrapBumper(1.56, 0.15, 0.4, -1);
    fBump.position.set(0, 0.35, -1.7);
    car.add(fBump);
    push('trim', fBump, C.trim);

    const frontApron = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.13, 0.12));
    frontApron.position.set(0, 0.22, -1.98);
    car.add(frontApron);
    push('trim', frontApron, C.trim);

    const rBump = createWrapBumper(1.58, 0.15, 0.4, 1);
    rBump.position.set(0, 0.36, 1.66);
    car.add(rBump);
    push('trim', rBump, C.trim);

    const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.145, 0.045));
    grilleFrame.position.set(0, 0.54, -2.06);
    car.add(grilleFrame);
    push('trim', grilleFrame, C.trim);
    for (const gy of [-0.036, 0.0, 0.036]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.012, 0.055));
      slat.position.set(0, 0.54 + gy, -2.066);
      car.add(slat);
      if (age < 0.5) push('metal', slat, C.chrome);
      else push('trim', slat, C.trim);
    }
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.015, 12));
    badge.rotation.x = Math.PI / 2;
    badge.scale.set(1.35, 1.0, 0.85);
    badge.position.set(0, 0.54, -2.088);
    car.add(badge);
    push('metal', badge, C.chrome);

    for (const sx of [-1, 1]) {
      const hlGrp = new THREE.Group();
      hlGrp.position.set(sx * 0.53, 0.545, -2.04);
      hlGrp.rotation.y = -sx * 0.12;
      car.add(hlGrp);

      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.13, 0.045));
      hlGrp.add(housing);
      push('trim', housing, C.trim);

      const refl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.105, 0.018));
      refl.position.set(-sx * 0.03, 0, -0.016);
      hlGrp.add(refl);
      push('metal', refl, C.chrome);

      const hGlow = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.072, 0.012));
      hGlow.position.set(-sx * 0.03, 0, -0.022);
      hlGrp.add(hGlow);
      push('lens', hGlow, C.headlight);

      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.012));
      cover.position.set(-sx * 0.03, 0, -0.028);
      hlGrp.add(cover);
      push('glass', cover, C.glassSedan);

      const turn = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.11, 0.048));
      turn.position.set(sx * 0.11, 0, 0.008);
      turn.rotation.y = -sx * 0.18;
      hlGrp.add(turn);
      push('lens', turn, C.amber);

      const fogRecess = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.03));
      fogRecess.position.set(sx * 0.48, 0.27, -2.045);
      car.add(fogRecess);
      push('trim', fogRecess, C.seam);

      const tlGrp = new THREE.Group();
      tlGrp.position.set(sx * 0.54, 0.59, 2.005);
      tlGrp.rotation.y = sx * 0.1;
      car.add(tlGrp);

      const tlBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.145, 0.05));
      tlGrp.add(tlBack);
      push('trim', tlBack, C.trim);
      const tlRed = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.115, 0.055));
      tlRed.position.x = sx * 0.05;
      tlGrp.add(tlRed);
      push('lens', tlRed, C.taillight);
      const tlAmber = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.058, 0.055));
      tlAmber.position.set(-sx * 0.095, 0.028, 0);
      tlGrp.add(tlAmber);
      push('lens', tlAmber, C.amber);
      const tlRev = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.048, 0.055));
      tlRev.position.set(-sx * 0.095, -0.03, 0);
      tlGrp.add(tlRev);
      push('lens', tlRev, C.reverse);
    }

    const plateGeoF = new THREE.BoxGeometry(0.46, 0.105, 0.02);
    remapPlateBoxUV(plateGeoF, plateIndex);
    const fPlate = new THREE.Mesh(plateGeoF);
    fPlate.position.set(0, 0.34, -2.138);
    car.add(fPlate);
    push('plate', fPlate);

    const plateGeoR = new THREE.BoxGeometry(0.46, 0.105, 0.02);
    remapPlateBoxUV(plateGeoR, plateIndex);
    const rPlate = new THREE.Mesh(plateGeoR);
    rPlate.position.set(0, 0.56, 2.035);
    car.add(rPlate);
    push('plate', rPlate);

    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 0.34));
    dash.position.set(0, 0.88, -0.58);
    car.add(dash);
    push('trim', dash, C.interior);

    const steer = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.016, 6, 12));
    steer.position.set(0.34, 0.97, -0.38);
    steer.rotation.x = 0.45;
    car.add(steer);
    push('trim', steer, C.interior);

    const rearViewMirror = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.042, 0.025));
    rearViewMirror.position.set(0, 1.24, -0.46);
    car.add(rearViewMirror);
    push('trim', rearViewMirror, C.trim);

    for (const sx of [-0.34, 0.34]) {
      const fSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.12));
      fSeat.position.set(sx, 0.96, 0.06);
      fSeat.rotation.x = -0.18;
      car.add(fSeat);
      push('trim', fSeat, C.interior);

      const fHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.09));
      fHeadrest.position.set(sx, 1.19, 0.1);
      car.add(fHeadrest);
      push('trim', fHeadrest, C.interior);

      const rHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.08));
      rHeadrest.position.set(sx, 1.13, 0.72);
      car.add(rHeadrest);
      push('trim', rHeadrest, C.interior);
    }

    const roofZ0 = -0.44;
    const roofZ1 = isHatch ? 1.14 : 0.74;
    const roofZStations: number[] = [];
    for (let i = 0; i <= 10; i++) roofZStations.push(THREE.MathUtils.lerp(roofZ0, roofZ1, i / 10));
    const roofGeo = buildClosedRoofGeo(
      roofZStations,
      (z) => {
        const u = (z - roofZ0) / (roofZ1 - roofZ0);
        return 0.655 - Math.pow((u - 0.5) * 2, 2) * 0.022;
      },
      (z) => {
        const u = (z - roofZ0) / (roofZ1 - roofZ0);
        return 1.305 + Math.sin(u * Math.PI) * 0.024;
      },
      () => 0.044,
      0.048,
      1.06 + 0.04 * age,
      (z, v, i, nZ) => {
        const domeZ = 1 - v * v;
        if (i === 0) return z - domeZ * 0.044;
        if (i === 1) return z - domeZ * 0.024;
        if (i === nZ - 1) return z + domeZ * 0.036;
        if (i === nZ - 2) return z + domeZ * 0.018;
        return z;
      },
    );
    const roofMesh = new THREE.Mesh(roofGeo);
    car.add(roofMesh);
    push('paint', roofMesh, paintTint, true);

    if (sunroof) {
      const srFrame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.018, 0.44));
      srFrame.position.set(0, 1.356, -0.02);
      car.add(srFrame);
      push('trim', srFrame, C.trim);
      const srGlass = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 0.38));
      srGlass.position.set(0, 1.358, -0.02);
      car.add(srGlass);
      push('glass', srGlass, C.glassPrivacy);
    }
    if (roofRack) {
      for (const rx of [-0.5, 0.5]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.032, (roofZ1 - roofZ0) * 0.8));
        rail.position.set(rx, 1.344, (roofZ0 + roofZ1) * 0.5);
        car.add(rail);
        push('trim', rail, C.trim);
        for (const fz of [roofZ0 + 0.16, (roofZ0 + roofZ1) * 0.5, roofZ1 - 0.16]) {
          const foot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.034, 0.08));
          foot.position.set(rx, 1.326, fz);
          car.add(foot);
          push('trim', foot, C.trim);
        }
      }
      for (const rz of [roofZ0 + 0.22, roofZ1 - 0.22]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.024, 0.042));
        bar.position.set(0, 1.364, rz);
        car.add(bar);
        push('metal', bar, C.alloy);
      }
    }

    const addCurvedPillar = (
      p0: THREE.Vector3,
      pMid: THREE.Vector3,
      p1: THREE.Vector3,
      radius: number,
      isPaint: boolean,
    ) => {
      const curve = new THREE.QuadraticBezierCurve3(p0, pMid, p1);
      const geo = new THREE.TubeGeometry(curve, 8, radius, 7, false);
      const mesh = new THREE.Mesh(geo);
      mesh.scale.set(0.85, 1.0, 1.15);
      car.add(mesh);
      if (isPaint) push('paint', mesh, paintTint, false);
      else push('trim', mesh, C.trim);
    };

    const rearBaseZ = isHatch ? 1.72 : 1.24;
    for (const sx of [-1, 1]) {
      addCurvedPillar(
        new THREE.Vector3(sx * 0.76, 0.8, -0.98),
        new THREE.Vector3(sx * 0.71, 1.08, -0.73),
        new THREE.Vector3(sx * 0.62, 1.3, roofZ0 + 0.02),
        0.034,
        true,
      );
      addCurvedPillar(
        new THREE.Vector3(sx * 0.78, 0.81, 0.12),
        new THREE.Vector3(sx * 0.73, 1.07, 0.12),
        new THREE.Vector3(sx * 0.64, 1.32, 0.12),
        0.032,
        false,
      );
      addCurvedPillar(
        new THREE.Vector3(sx * 0.76, 0.81, rearBaseZ),
        new THREE.Vector3(sx * 0.71, 1.08, (rearBaseZ + roofZ1) * 0.5),
        new THREE.Vector3(sx * 0.62, 1.3, roofZ1 - 0.02),
        0.042,
        true,
      );
      addCurvedPillar(
        new THREE.Vector3(sx * 0.62, 1.295, roofZ0 + 0.01),
        new THREE.Vector3(sx * 0.635, 1.325, (roofZ0 + roofZ1) * 0.5),
        new THREE.Vector3(sx * 0.62, 1.295, roofZ1 - 0.01),
        0.022,
        false,
      );
    }

    const wsFront = createCurvedGlassPane(
      1.42,
      1.2,
      new THREE.Vector3(0, 0.81, -0.97),
      new THREE.Vector3(0, 1.3, roofZ0 + 0.02),
      0.045,
    );
    car.add(wsFront);
    push('glass', wsFront, C.glassSedan);

    for (const wx of [-0.2, 0.22]) {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.011, 0.012));
      wiper.position.set(wx, 0.818, -0.985);
      wiper.rotation.z = -0.02;
      car.add(wiper);
      push('trim', wiper, C.trim);
    }
    const wsRear = createCurvedGlassPane(
      1.4,
      1.18,
      new THREE.Vector3(0, 0.82, rearBaseZ - 0.01),
      new THREE.Vector3(0, 1.3, roofZ1 - 0.02),
      -0.038,
    );
    car.add(wsRear);
    push('glass', wsRear, C.glassSedan);

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.92, 0);
    sideWinShape.lineTo(rearBaseZ - 0.06, 0);
    sideWinShape.lineTo(roofZ1 - 0.05, 0.49);
    sideWinShape.lineTo(roofZ0 + 0.05, 0.49);
    sideWinShape.closePath();
    const sideWinGeo = new THREE.ShapeGeometry(sideWinShape);
    sideWinGeo.rotateY(-Math.PI / 2);
    const tumbleAngle = Math.atan2(0.135, 0.49);
    for (const sx of [-1, 1]) {
      const swMesh = new THREE.Mesh(sideWinGeo);
      swMesh.position.set(sx * 0.76, 0.82, 0);
      swMesh.rotation.z = sx * tumbleAngle;
      car.add(swMesh);
      push('glass', swMesh, C.glassSedan);

      const beltStrip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, rearBaseZ + 0.9));
      beltStrip.position.set(sx * 0.77, 0.82, (rearBaseZ - 0.94) * 0.5);
      car.add(beltStrip);
      push('trim', beltStrip, C.trim);

      // Subtle chrome belt-line accent molding (0 extra draw calls!)
      const beltChrome = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.008, rearBaseZ + 0.88));
      beltChrome.position.set(sx * 0.782, 0.828, (rearBaseZ - 0.94) * 0.5);
      car.add(beltChrome);
      push('metal', beltChrome, C.chrome);
    }

    for (const sx of [-1, 1]) {
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.032, 0.04));
      stalk.position.set(sx * 0.82, 0.85, -0.66);
      stalk.rotation.z = sx * 0.18;
      car.add(stalk);
      push('trim', stalk, C.trim);

      const mirShell = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8));
      mirShell.scale.set(1.18, 0.72, 0.92);
      mirShell.position.set(sx * 0.9, 0.875, -0.64);
      car.add(mirShell);
      if (age > 0.5) push('trim', mirShell, C.trim);
      else push('paint', mirShell, paintTint, false);

      const mirGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.065));
      mirGlass.position.set(sx * 0.9, 0.875, -0.588);
      car.add(mirGlass);
      push('metal', mirGlass, C.chrome);

      const mirTurn = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.012, 0.018));
      mirTurn.position.set(sx * 0.94, 0.875, -0.67);
      car.add(mirTurn);
      push('lens', mirTurn, C.amber);

      for (const hz of [-0.02, 0.7]) {
        const hPocket = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.042, 0.13));
        hPocket.position.set(sx * 0.856, 0.72, hz);
        car.add(hPocket);
        push('trim', hPocket, C.seam);
        const hPull = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, 0.11));
        hPull.position.set(sx * 0.868, 0.72, hz);
        car.add(hPull);
        push('trim', hPull, C.trim);
        const hInlay = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.088));
        hInlay.position.set(sx * 0.88, 0.72, hz);
        car.add(hInlay);
        push('metal', hInlay, C.chrome);
      }

      for (const [sz, y0, y1] of [
        [-0.78, 0.34, 0.79],
        [0.12, 0.28, 0.79],
        [0.85, 0.42, 0.8],
      ]) {
        const vSeam = new THREE.Mesh(new THREE.BoxGeometry(0.014, y1 - y0, 0.008));
        vSeam.position.set(sx * (sedanHalfW(sz) + 0.003), (y0 + y1) * 0.5, sz);
        car.add(vSeam);
        push('trim', vSeam, C.seam);
      }
      const sillSeam = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 1.56));
      sillSeam.position.set(sx * 0.842, 0.28, 0.04);
      car.add(sillSeam);
      push('trim', sillSeam, C.seam);
    }

    for (const sx of [-0.62, 0.62]) {
      const hoodSeam = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.86));
      hoodSeam.position.set(sx, 0.735, -1.45);
      hoodSeam.rotation.x = -0.178;
      car.add(hoodSeam);
      push('trim', hoodSeam, C.seam);
    }
    const hoodFrontSeam = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.012, 0.01));
    hoodFrontSeam.position.set(0, 0.665, -1.89);
    car.add(hoodFrontSeam);
    push('trim', hoodFrontSeam, C.seam);
    if (!isHatch) {
      const trunkSeam = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.012, 0.01));
      trunkSeam.position.set(0, 0.8, 1.92);
      car.add(trunkSeam);
      push('trim', trunkSeam, C.seam);
    }

    for (const wx of [-0.79, 0.79]) {
      addCarWheel(car, wx, archCY, -1.28, 0.305, 0.205, wheelStyle);
      addCarWheel(car, wx, archCY, 1.28, 0.305, 0.205, wheelStyle);
    }

    const carShadowAnchor = new THREE.Object3D();
    carShadowAnchor.position.set(0, 0.012, -0.02);
    carShadowAnchor.scale.set(2.46, 1.0, 4.82);
    car.add(carShadowAnchor);
    carShadowAnchor.updateWorldMatrix(true, false);
    shadowMatrices.push(carShadowAnchor.matrixWorld.clone());
  }

  function addWhiteMinibus(side: number, zPos: number, plateIndex: number) {
    const paintTint = new THREE.Color('#ebe8de');
    const slopeAnchor = new THREE.Group();
    const xPos = side * (ROAD_W * 0.5 - 1.16);
    slopeAnchor.position.set(xPos, roadY(zPos), zPos);
    slopeAnchor.rotation.x = -SLOPE_ANGLE;
    buildRoot.add(slopeAnchor);

    const van = new THREE.Group();
    slopeAnchor.add(van);

    const vArchR = 0.415;
    const vArchCY = 0.34;
    const vanHalfW = (z: number) => {
      let w = 0.905;
      if (z < -1.96) {
        const t = (-1.96 - z) / 0.42;
        w = 0.905 - t * t * 0.095;
      } else if (z > 2.02) {
        const t = (z - 2.02) / 0.34;
        w = 0.905 - t * t * 0.075;
      }
      return w;
    };
    const vanBeltY = (z: number) => {
      if (z < -2.28) return 0.68 - ((-2.28 - z) / 0.1) * 0.18;
      if (z < -2.06) return 0.68 + ((z - -2.28) / 0.22) * 0.34;
      return 1.02;
    };
    const vanSillY = (z: number) => {
      let y = 0.25;
      if (z < -2.05) y += ((-2.05 - z) / 0.33) * 0.08;
      if (z > 2.05) y += ((z - 2.05) / 0.31) * 0.08;
      for (const az of [-1.48, 1.48]) {
        const dz = Math.abs(z - az);
        if (dz < vArchR) {
          y = Math.max(y, vArchCY + Math.sqrt(Math.max(0, vArchR * vArchR - dz * dz)));
        }
      }
      return y;
    };

    const vzSet = new Set([-2.38, -2.32, -2.24, -2.14, -2.04, -1.94]);
    for (const az of [-1.48, 1.48]) {
      for (let k = 0; k <= 12; k++) {
        const a = Math.PI * (1 - k / 12);
        vzSet.add(+(az - Math.cos(a) * vArchR).toFixed(4));
      }
    }
    for (const zExtra of [-0.95, -0.4, 0.2, 0.8, 1.96, 2.14, 2.26, 2.34]) vzSet.add(zExtra);
    const vzStations = Array.from(vzSet).sort((a, b) => a - b);

    const vanBodyGeo = buildLoftedSurface(
      vzStations,
      (z) => {
        const hw = vanHalfW(z);
        const yBot = vanSillY(z);
        const yTop = vanBeltY(z);
        const ySpan = Math.max(0.08, yTop - yBot);
        const yMid = yBot + ySpan * 0.45;
        const ySh = yTop - Math.min(0.09, ySpan * 0.22);
        return [
          [-hw * 0.9, yBot],
          [-hw * 1.01, yMid],
          [-hw * 0.985, ySh],
          [-hw * 0.945, yTop],
          [0, yTop + (z < -2.06 ? 0.024 : 0.008)],
          [hw * 0.945, yTop],
          [hw * 0.985, ySh],
          [hw * 1.01, yMid],
          [hw * 0.9, yBot],
        ];
      },
      (_x, y, z) => {
        const dust = Math.max(0, Math.min(1, (0.5 - y) / 0.24));
        const rearDust = z > 1.9 ? 0.14 : 0;
        const grime = Math.min(1, dust + rearDust * 0.35);
        return [1.0 - grime * 0.22, 1.0 - grime * 0.24, 1.0 - grime * 0.29];
      },
      true,
    );
    const vanBody = new THREE.Mesh(vanBodyGeo);
    van.add(vanBody);
    push('paint', vanBody, paintTint, true);

    const vChassis = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.32, 4.35));
    vChassis.position.set(0, 0.4, 0);
    van.add(vChassis);
    push('trim', vChassis, C.well);

    const vExhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 10));
    vExhaust.rotation.x = Math.PI / 2;
    vExhaust.position.set(-0.52, 0.26, 2.28);
    van.add(vExhaust);
    push('metal', vExhaust, C.steel);

    for (const wz of [-1.48, 1.48]) {
      for (const sx of [-1, 1]) {
        const wellDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.412, 0.412, 0.38, 16, 1, true, 0, Math.PI));
        wellDrum.rotation.z = Math.PI / 2;
        wellDrum.position.set(sx * 0.74, vArchCY, wz);
        van.add(wellDrum);
        push('trim', wellDrum, C.well);

        const wellBack = new THREE.Mesh(new THREE.CircleGeometry(0.41, 14, 0, Math.PI));
        wellBack.rotation.y = (sx * Math.PI) / 2;
        wellBack.position.set(sx * 0.56, vArchCY, wz);
        van.add(wellBack);
        push('trim', wellBack, C.well);

        const lip = new THREE.Mesh(new THREE.TorusGeometry(0.422, 0.022, 7, 20, Math.PI));
        lip.rotation.y = Math.PI / 2;
        lip.position.set(sx * 0.91, vArchCY, wz);
        van.add(lip);
        push('trim', lip, C.trim);

        const flap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.026));
        flap.position.set(sx * 0.84, 0.18, wz + 0.4);
        flap.rotation.x = 0.12;
        van.add(flap);
        push('trim', flap, C.trim);
      }
    }

    const bStripe = new THREE.Mesh(new THREE.BoxGeometry(1.835, 0.09, 4.42));
    bStripe.position.set(0, 0.83, -0.02);
    van.add(bStripe);
    push('trim', bStripe, C.vanBlue);

    const gStripe = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.028, 4.42));
    gStripe.position.set(0, 0.89, -0.02);
    van.add(gStripe);
    push('trim', gStripe, C.vanGold);

    const railChannel = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.034, 2.24));
    railChannel.position.set(-0.906, 0.965, 0.56);
    van.add(railChannel);
    push('trim', railChannel, C.seam);

    const railBar = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 2.2));
    railBar.position.set(-0.91, 0.965, 0.56);
    van.add(railBar);
    push('metal', railBar, C.alloy);

    for (const sx of [-1, 1]) {
      for (const sz of [-1.04, 0.14, 1.44]) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.68, 0.01));
        seam.position.set(sx * 0.912, 0.68, sz);
        van.add(seam);
        push('trim', seam, C.seam);
      }
      for (const hz of [-1.18, -0.02]) {
        const hnd = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.032, 0.13));
        hnd.position.set(sx * 0.922, 0.78, hz);
        van.add(hnd);
        push('trim', hnd, C.trim);
      }
    }

    const vanDash = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.28, 0.38));
    vanDash.position.set(0, 1.08, -1.85);
    van.add(vanDash);
    push('trim', vanDash, C.interior);

    const routeSign = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.13, 0.03));
    routeSign.position.set(0, 1.15, -2.06);
    routeSign.rotation.x = -0.35;
    van.add(routeSign);
    push('route', routeSign);

    for (const rowZ of [-1.2, -0.25, 0.68, 1.56]) {
      for (const sx of [-0.46, 0.02, 0.46]) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.12));
        seat.position.set(sx, 1.18, rowZ);
        van.add(seat);
        push('trim', seat, C.interior);
        const hr = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.09));
        hr.position.set(sx, 1.47, rowZ + 0.02);
        van.add(hr);
        push('trim', hr, C.interior);
      }
    }

    const vRoofStations = [-1.84, -1.78, -1.4, -0.7, 0.0, 0.7, 1.4, 2.05, 2.26, 2.33];
    const vRoofGeo = buildClosedRoofGeo(
      vRoofStations,
      (z) => {
        let w = 0.775;
        if (z < -1.75) w -= ((-1.75 - z) / 0.09) * 0.04;
        else if (z > 2.22) w -= ((z - 2.22) / 0.11) * 0.04;
        return w;
      },
      (z) => {
        let yDrop = 0;
        if (z < -1.75) yDrop = ((-1.75 - z) / 0.09) * 0.032;
        else if (z > 2.22) yDrop = ((z - 2.22) / 0.11) * 0.036;
        return 1.805 - yDrop;
      },
      () => 0.052,
      0.048,
      1.02,
    );
    const vRoof = new THREE.Mesh(vRoofGeo);
    van.add(vRoof);
    push('paint', vRoof, paintTint, true);

    const tailgateHeader = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 0.12));
    tailgateHeader.position.set(0, 1.74, 2.24);
    van.add(tailgateHeader);
    push('paint', tailgateHeader, paintTint, false);

    const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.032, 0.025));
    thirdBrake.position.set(0, 1.74, 2.305);
    van.add(thirdBrake);
    push('lens', thirdBrake, C.taillight);

    const vanTumble = Math.atan2(0.105, 0.76);
    const pillarZs = [-1.8, -1.04, 0.1, 1.24, 2.22];
    for (const sx of [-1, 1]) {
      const aPillar = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.QuadraticBezierCurve3(
            new THREE.Vector3(sx * 0.855, 1.02, -2.09),
            new THREE.Vector3(sx * 0.805, 1.41, -1.95),
            new THREE.Vector3(sx * 0.745, 1.77, -1.78),
          ),
          8,
          0.044,
          7,
          false,
        ),
      );
      aPillar.scale.set(0.82, 1.0, 1.05);
      van.add(aPillar);
      push('paint', aPillar, paintTint, false);

      const headerRail = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.072, 4.06));
      headerRail.position.set(sx * 0.752, 1.765, 0.23);
      van.add(headerRail);
      push('paint', headerRail, paintTint, false);

      const dPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.8, 0.22));
      dPillar.position.set(sx * 0.75, 1.4, 2.19);
      dPillar.rotation.z = sx * vanTumble;
      van.add(dPillar);
      push('paint', dPillar, paintTint, false);

      for (let pi = 1; pi < pillarZs.length - 1; pi++) {
        const mullion = new THREE.Mesh(
          new THREE.BoxGeometry(0.036, 0.76, pi === 1 ? 0.11 : 0.075),
        );
        mullion.position.set(sx * 0.802, 1.4, pillarZs[pi]);
        mullion.rotation.z = sx * vanTumble;
        van.add(mullion);
        if (pi === 1) push('paint', mullion, paintTint, false);
        else push('trim', mullion, C.trim);
      }

      const sideWShape = new THREE.Shape();
      sideWShape.moveTo(-2.06, 0);
      sideWShape.lineTo(2.14, 0);
      sideWShape.lineTo(2.14, 0.75);
      sideWShape.lineTo(-1.74, 0.75);
      sideWShape.closePath();
      const sideWGeo = new THREE.ShapeGeometry(sideWShape);
      sideWGeo.rotateY(-Math.PI / 2);
      const sWin = new THREE.Mesh(sideWGeo);
      sWin.position.set(sx * 0.848, 1.02, 0);
      sWin.rotation.z = sx * vanTumble;
      van.add(sWin);
      push('glass', sWin, C.glassPrivacy);

      const beltSeal = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 4.18));
      beltSeal.position.set(sx * 0.855, 1.025, 0.04);
      van.add(beltSeal);
      push('trim', beltSeal, C.trim);

      const ventRail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 3.16));
      ventRail.position.set(sx * 0.8, 1.44, 0.56);
      van.add(ventRail);
      push('trim', ventRail, C.trim);

      for (const my of [1.04, 1.26]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.022));
        arm.position.set(sx * 0.92, my, -1.86);
        van.add(arm);
        push('trim', arm, C.trim);
      }
      const mBody = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.24, 0.11));
      mBody.position.set(sx * 1.0, 1.15, -1.85);
      van.add(mBody);
      push('trim', mBody, C.trim);
    }

    const vFrontGlass = createCurvedGlassPane(
      1.64,
      1.44,
      new THREE.Vector3(0, 1.02, -2.08),
      new THREE.Vector3(0, 1.78, -1.78),
      0.045,
    );
    van.add(vFrontGlass);
    push('glass', vFrontGlass, C.glassSedan);

    const vrFrame = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.64, 0.03));
    vrFrame.position.set(0, 1.38, 2.26);
    van.add(vrFrame);
    push('trim', vrFrame, C.trim);

    const vrGlass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.57, 0.036));
    vrGlass.position.set(0, 1.38, 2.265);
    van.add(vrGlass);
    push('glass', vrGlass, C.glassPrivacy);

    const rWiper = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.016, 0.02));
    rWiper.position.set(0.12, 1.12, 2.29);
    rWiper.rotation.z = 0.08;
    van.add(rWiper);
    push('trim', rWiper, C.trim);

    const tgHandle = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.035));
    tgHandle.position.set(0, 0.87, 2.33);
    van.add(tgHandle);
    push('trim', tgHandle, C.trim);

    for (const rz of [-1.2, -0.2, 0.8, 1.8]) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.04, 0.055));
      rack.position.set(0, 1.86, rz);
      van.add(rack);
      push('trim', rack, C.iron);
    }

    const vfBump = createWrapBumper(1.74, 0.18, 0.4, -1);
    vfBump.position.set(0, 0.4, -1.98);
    van.add(vfBump);
    push('trim', vfBump, C.trim);

    const vrBump = createWrapBumper(1.74, 0.18, 0.4, 1);
    vrBump.position.set(0, 0.41, 1.96);
    van.add(vrBump);
    push('trim', vrBump, C.trim);

    // Checker step-plate highlight on rear van bumper (0 extra draw calls)
    const stepPlate = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.016, 0.14));
    stepPlate.position.set(0, 0.44, 2.34);
    van.add(stepPlate);
    push('metal', stepPlate, C.steel);

    const vGrille = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.17, 0.05));
    vGrille.position.set(0, 0.68, -2.36);
    van.add(vGrille);
    push('trim', vGrille, C.trim);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.05));
      hl.position.set(sx * 0.6, 0.7, -2.35);
      van.add(hl);
      push('lens', hl, C.headlight);

      const turn = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.15, 0.05));
      turn.position.set(sx * 0.78, 0.7, -2.32);
      van.add(turn);
      push('lens', turn, C.amber);

      const tlRed = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.055));
      tlRed.position.set(sx * 0.75, 0.7, 2.315);
      van.add(tlRed);
      push('lens', tlRed, C.taillight);

      const tlAmb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.055));
      tlAmb.position.set(sx * 0.75, 0.94, 2.315);
      van.add(tlAmb);
      push('lens', tlAmb, C.amber);

      const bRefl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.036, 0.02));
      bRefl.position.set(sx * 0.68, 0.36, 2.365);
      van.add(bRefl);
      push('lens', bRefl, C.taillight);
    }

    const vPlateGeoF = new THREE.BoxGeometry(0.48, 0.11, 0.02);
    remapPlateBoxUV(vPlateGeoF, plateIndex);
    const vfPlate = new THREE.Mesh(vPlateGeoF);
    vfPlate.position.set(0, 0.35, -2.418);
    van.add(vfPlate);
    push('plate', vfPlate);

    const vPlateGeoR = new THREE.BoxGeometry(0.48, 0.11, 0.02);
    remapPlateBoxUV(vPlateGeoR, plateIndex);
    const vrPlate = new THREE.Mesh(vPlateGeoR);
    vrPlate.position.set(0, 0.74, 2.34);
    van.add(vrPlate);
    push('plate', vrPlate);

    for (const wx of [-0.84, 0.84]) {
      addCarWheel(van, wx, vArchCY, -1.48, 0.34, 0.22, 'steel');
      addCarWheel(van, wx, vArchCY, 1.48, 0.34, 0.22, 'steel');
    }

    const vanShadowAnchor = new THREE.Object3D();
    vanShadowAnchor.position.set(0, 0.012, 0);
    vanShadowAnchor.scale.set(2.50, 1.0, 5.38);
    van.add(vanShadowAnchor);
    vanShadowAnchor.updateWorldMatrix(true, false);
    shadowMatrices.push(vanShadowAnchor.matrixWorld.clone());
  }

  addOldSedan('#6c7f67', -1, -18, { age: 0.55, wheelStyle: 'steel', isHatch: true, mudflaps: true, plateIndex: 0 });
  addOldSedan('#b5893e', -1, -56, { age: 0.65, roofRack: true, wheelStyle: 'alloy5', plateIndex: 1 });
  addWhiteMinibus(1, -64, 2);
  addOldSedan('#55758c', 1, -84, { age: 0.3, sunroof: true, wheelStyle: 'alloy6', plateIndex: 3 });
  addOldSedan('#98483c', -1, -108, { age: 0.82, wheelStyle: 'steel', mudflaps: true, plateIndex: 4 });
  addOldSedan('#c2b8a3', 1, -124, { age: 0.22, sunroof: true, wheelStyle: 'alloy5', plateIndex: 5 });

  // Merge all 6 parked vehicles into 8 single-draw-call meshes + 1 InstancedMesh contact-AO layer (same total draw calls!)
  collector.buildAndAttach(scene, 'paint', sharedPaintMat, true, true, 'vehiclesPaintMerged');
  collector.buildAndAttach(scene, 'tread', tireTreadMat, true, true, 'vehiclesTreadMerged');
  collector.buildAndAttach(scene, 'trim', vehicleTrimVC, true, true, 'vehiclesTrimMerged');
  collector.buildAndAttach(scene, 'metal', vehicleMetalVC, true, true, 'vehiclesMetalMerged');
  collector.buildAndAttach(scene, 'lens', vehicleLensVC, false, false, 'vehiclesLensMerged');
  collector.buildAndAttach(scene, 'plate', plateAtlasMat, false, false, 'vehiclesPlatesMerged');
  collector.buildAndAttach(scene, 'route', routeSignMat, false, false, 'vehiclesRouteMerged');
  collector.buildAndAttach(scene, 'glass', vehicleGlassMat, false, false, 'vehiclesGlassMerged', 2);

  if (shadowMatrices.length > 0) {
    const aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    aoPlaneGeo.rotateX(-Math.PI / 2);
    const vehicleContactAO = new THREE.InstancedMesh(aoPlaneGeo, carShadowMat, shadowMatrices.length);
    vehicleContactAO.name = 'vehiclesContactAOInstanced';
    vehicleContactAO.castShadow = false;
    vehicleContactAO.receiveShadow = false;
    vehicleContactAO.renderOrder = 1;
    vehicleContactAO.userData.noBatch = true;
    for (let i = 0; i < shadowMatrices.length; i++) {
      vehicleContactAO.setMatrixAt(i, shadowMatrices[i]);
    }
    vehicleContactAO.instanceMatrix.needsUpdate = true;
    vehicleContactAO.computeBoundingSphere();
    vehicleContactAO.matrixAutoUpdate = false;
    vehicleContactAO.updateMatrix();
    scene.add(vehicleContactAO);
  }

  return { carTrimDarkMat, ironMat };
}
