import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  HILL_Z_END,
  SUN_DIR,
  mulberry32,
  roadY,
  smoothstep,
  tileableFBM,
} from './timeline';
import {
  type LoadedAssets,
  clonePBRSet,
  normalizePropToGround,
} from './assetLoader';
import {
  type CityTowerArchetype,
  createCityTowerArchetype,
  createContainerCanvasSet,
  createShipHullTexture,
} from './textures';

export interface HarborDeps {
  scene: THREE.Scene;
  assets: LoadedAssets;
  curbMat: THREE.MeshStandardMaterial;
  copingStoneMat: THREE.MeshStandardMaterial;
  ironMat: THREE.MeshStandardMaterial;
  poleMat: THREE.MeshStandardMaterial;
  galvSteelMat: THREE.MeshStandardMaterial;
  carTrimDarkMat: THREE.MeshStandardMaterial;
}

class HarborMergeCollector {
  private geos: THREE.BufferGeometry[] = [];
  private withColor: boolean;

  constructor(withColor: boolean) {
    this.withColor = withColor;
  }

  add(
    geo: THREE.BufferGeometry,
    matrix?: THREE.Matrix4,
    color?: THREE.Color | string | number,
  ): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip unexpected extra attributes (e.g. tangent, uv2) so mergeGeometries never fails
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        g.deleteAttribute(key);
      }
    }
    if (this.withColor) {
      const c = color instanceof THREE.Color ? color : new THREE.Color(color ?? 0xffffff);
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = c.r;
        arr[i * 3 + 1] = c.g;
        arr[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    } else if (g.attributes.color) {
      g.deleteAttribute('color');
    }
    this.geos.push(g);
  }

  addBox(
    w: number,
    h: number,
    d: number,
    pos: THREE.Vector3,
    rot?: THREE.Euler | THREE.Quaternion,
    color?: THREE.Color | string | number,
    parentMatrix?: THREE.Matrix4,
  ): void {
    const g = new THREE.BoxGeometry(w, h, d);
    const q =
      rot instanceof THREE.Quaternion
        ? rot
        : rot instanceof THREE.Euler
          ? new THREE.Quaternion().setFromEuler(rot)
          : new THREE.Quaternion();
    const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1));
    if (parentMatrix) m.premultiply(parentMatrix);
    this.add(g, m, color);
    g.dispose();
  }

  addStrut(
    pA: THREE.Vector3,
    pB: THREE.Vector3,
    w: number,
    d: number,
    color: THREE.Color | string | number,
    parentMatrix?: THREE.Matrix4,
  ): void {
    const dv = new THREE.Vector3().subVectors(pB, pA);
    const len = dv.length();
    if (len < 1e-4) return;
    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dv.divideScalar(len),
    );
    this.addBox(w, len, d, mid, q, color, parentMatrix);
  }

  addCylStrut(
    pA: THREE.Vector3,
    pB: THREE.Vector3,
    rTop: number,
    rBot: number,
    segs: number,
    color: THREE.Color | string | number,
    parentMatrix?: THREE.Matrix4,
  ): void {
    const dv = new THREE.Vector3().subVectors(pB, pA);
    const len = dv.length();
    if (len < 1e-4) return;
    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dv.divideScalar(len),
    );
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
    if (parentMatrix) m.premultiply(parentMatrix);
    const g = new THREE.CylinderGeometry(rTop, rBot, len, segs);
    this.add(g, m, color);
    g.dispose();
  }

  build(name: string, material: THREE.Material, receiveShadow = true): THREE.Mesh | null {
    if (this.geos.length === 0) return null;
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    if (!merged) return null;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = receiveShadow;
    mesh.userData.noBatch = true;
    return mesh;
  }
}

/** Appends a single quad (2 triangles) with explicit outward normal & UV rect into collector. */
function pushAtlasQuad(
  col: HarborMergeCollector,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  normal: THREE.Vector3,
  matrix?: THREE.Matrix4,
  color?: THREE.Color | string | number,
): void {
  const g = new THREE.BufferGeometry();
  const positions = new Float32Array([
    p0.x, p0.y, p0.z,
    p1.x, p1.y, p1.z,
    p2.x, p2.y, p2.z,
    p0.x, p0.y, p0.z,
    p2.x, p2.y, p2.z,
    p3.x, p3.y, p3.z,
  ]);
  const normals = new Float32Array([
    normal.x, normal.y, normal.z,
    normal.x, normal.y, normal.z,
    normal.x, normal.y, normal.z,
    normal.x, normal.y, normal.z,
    normal.x, normal.y, normal.z,
    normal.x, normal.y, normal.z,
  ]);
  const uvs = new Float32Array([
    u0, v0,
    u1, v0,
    u1, v1,
    u0, v0,
    u1, v1,
    u0, v1,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  col.add(g, matrix, color);
  g.dispose();
}

/** Builds a tiled face inside a specific atlas cell [cu0,cu1]x[cv0,cv1] so UVs never bleed. */
function pushTiledAtlasFace(
  col: HarborMergeCollector,
  origin: THREE.Vector3,
  uAxis: THREE.Vector3,
  vAxis: THREE.Vector3,
  normal: THREE.Vector3,
  tilesU: number,
  tilesV: number,
  cu0: number,
  cv0: number,
  cu1: number,
  cv1: number,
  color: THREE.Color,
): void {
  const nu = Math.max(1, Math.min(3, tilesU));
  const nv = Math.max(1, Math.min(4, tilesV));
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const p3 = new THREE.Vector3();
  for (let iu = 0; iu < nu; iu++) {
    const a0 = iu / nu;
    const a1 = (iu + 1) / nu;
    for (let iv = 0; iv < nv; iv++) {
      const b0 = iv / nv;
      const b1 = (iv + 1) / nv;
      p0.copy(origin).addScaledVector(uAxis, a0).addScaledVector(vAxis, b0);
      p1.copy(origin).addScaledVector(uAxis, a1).addScaledVector(vAxis, b0);
      p2.copy(origin).addScaledVector(uAxis, a1).addScaledVector(vAxis, b1);
      p3.copy(origin).addScaledVector(uAxis, a0).addScaledVector(vAxis, b1);
      pushAtlasQuad(col, p0, p1, p2, p3, cu0, cv0, cu1, cv1, normal, undefined, color);
    }
  }
}

function buildContainerAtlas(
  specs: { hex: string; code: string; seed: number }[],
  maxAniso: number,
): THREE.MeshStandardMaterial {
  // 3 cols x 2 rows = 6 cells inside 1024x1024 (each cell ~341x512)
  const W = 1024;
  const H = 1024;
  const cols = 3;
  const rows = 2;
  const cellW = Math.floor(W / cols);
  const cellH = Math.floor(H / rows);

  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const nCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = nCanvas.width = W;
  cCanvas.height = rCanvas.height = nCanvas.height = H;
  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const nCtx = nCanvas.getContext('2d')!;

  cCtx.fillStyle = '#2a2e33';
  cCtx.fillRect(0, 0, W, H);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, W, H);
  nCtx.fillStyle = '#8080ff';
  nCtx.fillRect(0, 0, W, H);

  for (let idx = 0; idx < specs.length; idx++) {
    const sp = specs[idx];
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = col * cellW;
    const y0 = row * cellH;
    const { sideMap, doorMap } = createContainerCanvasSet(sp.hex, sp.code, sp.seed);

    // Top half of cell: corrugated side wall
    const sideH = Math.floor(cellH * 0.5);
    cCtx.drawImage(sideMap.image as HTMLCanvasElement, x0, y0, cellW, sideH);
    // Subtle corner-casting dark steel squares on side corners
    cCtx.fillStyle = 'rgba(22, 24, 28, 0.72)';
    cCtx.fillRect(x0, y0, 12, 12);
    cCtx.fillRect(x0 + cellW - 12, y0, 12, 12);
    cCtx.fillRect(x0, y0 + sideH - 12, 12, 12);
    cCtx.fillRect(x0 + cellW - 12, y0 + sideH - 12, 12, 12);

    // Vertical corrugation shading & normal relief for side wall
    const numRibs = 26;
    const ribW = cellW / numRibs;
    for (let rb = 0; rb < numRibs; rb++) {
      const rx = x0 + rb * ribW;
      cCtx.fillStyle = 'rgba(0,0,0,0.14)';
      cCtx.fillRect(rx, y0 + 12, ribW * 0.28, sideH - 24);
      cCtx.fillStyle = 'rgba(255,250,242,0.09)';
      cCtx.fillRect(rx + ribW * 0.52, y0 + 12, ribW * 0.24, sideH - 24);

      nCtx.fillStyle = '#4080f0';
      nCtx.fillRect(rx, y0 + 12, ribW * 0.35, sideH - 24);
      nCtx.fillStyle = '#c080f0';
      nCtx.fillRect(rx + ribW * 0.5, y0 + 12, ribW * 0.35, sideH - 24);

      rCtx.fillStyle = rb % 3 === 0 ? '#b6b6b6' : '#cecece';
      rCtx.fillRect(rx, y0 + 12, ribW * 0.85, sideH - 24);
    }

    // Bottom-left half of cell: cargo doors
    const halfW = Math.floor(cellW * 0.5);
    const botY = y0 + sideH;
    const botH = cellH - sideH;
    cCtx.drawImage(doorMap.image as HTMLCanvasElement, x0, botY, halfW, botH);
    // Locking bar normal relief
    for (const frac of [52 / 256, 92 / 256, 162 / 256, 202 / 256]) {
      const lx = x0 + frac * halfW;
      nCtx.fillStyle = '#3880f0';
      nCtx.fillRect(lx - 4, botY + 8, 4, botH - 16);
      nCtx.fillStyle = '#c880f0';
      nCtx.fillRect(lx, botY + 8, 4, botH - 16);
      rCtx.fillStyle = '#7c7c7c';
      rCtx.fillRect(lx - 3, botY + 8, 6, botH - 16);
    }

    // Bottom-right half of cell: corrugated roof
    const roofX = x0 + halfW;
    const roofW = cellW - halfW;
    cCtx.fillStyle = sp.hex;
    cCtx.fillRect(roofX, botY, roofW, botH);
    cCtx.fillStyle = 'rgba(20, 22, 26, 0.25)';
    cCtx.fillRect(roofX, botY, roofW, 10);
    cCtx.fillRect(roofX, botY + botH - 10, roofW, 10);
    cCtx.fillRect(roofX, botY, 10, botH);
    cCtx.fillRect(roofX + roofW - 10, botY, 10, botH);
    const rRibs = 14;
    const rStep = botH / rRibs;
    for (let rr = 0; rr < rRibs; rr++) {
      const ry = botY + rr * rStep;
      cCtx.fillStyle = 'rgba(0,0,0,0.12)';
      cCtx.fillRect(roofX + 8, ry, roofW - 16, rStep * 0.3);
      cCtx.fillStyle = 'rgba(255,250,242,0.06)';
      cCtx.fillRect(roofX + 8, ry + rStep * 0.5, roofW - 16, rStep * 0.25);

      nCtx.fillStyle = '#8040f0';
      nCtx.fillRect(roofX + 8, ry, roofW - 16, rStep * 0.35);
      nCtx.fillStyle = '#80c0f0';
      nCtx.fillRect(roofX + 8, ry + rStep * 0.5, roofW - 16, rStep * 0.35);
    }

    sideMap.dispose();
    doorMap.dispose();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso);
  map.generateMipmaps = true;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.anisotropy = Math.min(4, maxAniso);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.anisotropy = Math.min(4, maxAniso);

  return new THREE.MeshStandardMaterial({
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 0.78,
    metalness: 0.24,
    envMapIntensity: 0.55,
    vertexColors: true,
  });
}

function getContainerCellUVs(idx: number) {
  const cols = 3;
  const rows = 2;
  const cellW = Math.floor(1024 / cols);
  const cellH = Math.floor(1024 / rows);
  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const x0 = col * cellW;
  const y0 = row * cellH;
  const pad = 3;
  const sideH = Math.floor(cellH * 0.5);
  const halfW = Math.floor(cellW * 0.5);

  // Canvas Y=0 is top; Three.js UV V=1 is top
  const toV = (cy: number) => 1.0 - cy / 1024;
  return {
    side: {
      u0: (x0 + pad) / 1024,
      u1: (x0 + cellW - pad) / 1024,
      v0: toV(y0 + sideH - pad),
      v1: toV(y0 + pad),
    },
    door: {
      u0: (x0 + pad) / 1024,
      u1: (x0 + halfW - pad) / 1024,
      v0: toV(y0 + cellH - pad),
      v1: toV(y0 + sideH + pad),
    },
    roof: {
      u0: (x0 + halfW + pad) / 1024,
      u1: (x0 + cellW - pad) / 1024,
      v0: toV(y0 + cellH - pad),
      v1: toV(y0 + sideH + pad),
    },
  };
}

function appendAtlasContainer(
  col: HarborMergeCollector,
  w: number,
  h: number,
  d: number,
  specIdx: number,
  pos: THREE.Vector3,
  rotY: number,
  tintHex = 0xffffff,
): void {
  const uv = getContainerCellUVs(specIdx);
  const m = new THREE.Matrix4().compose(
    pos,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const c = new THREE.Color(tintHex);

  // +X side
  pushAtlasQuad(
    col,
    new THREE.Vector3(hw, -hh, hd),
    new THREE.Vector3(hw, -hh, -hd),
    new THREE.Vector3(hw, hh, -hd),
    new THREE.Vector3(hw, hh, hd),
    uv.side.u0, uv.side.v0, uv.side.u1, uv.side.v1,
    new THREE.Vector3(1, 0, 0), m, c,
  );
  // -X side
  pushAtlasQuad(
    col,
    new THREE.Vector3(-hw, -hh, -hd),
    new THREE.Vector3(-hw, -hh, hd),
    new THREE.Vector3(-hw, hh, hd),
    new THREE.Vector3(-hw, hh, -hd),
    uv.side.u0, uv.side.v0, uv.side.u1, uv.side.v1,
    new THREE.Vector3(-1, 0, 0), m, c,
  );
  // +Z door
  pushAtlasQuad(
    col,
    new THREE.Vector3(-hw, -hh, hd),
    new THREE.Vector3(hw, -hh, hd),
    new THREE.Vector3(hw, hh, hd),
    new THREE.Vector3(-hw, hh, hd),
    uv.door.u0, uv.door.v0, uv.door.u1, uv.door.v1,
    new THREE.Vector3(0, 0, 1), m, c,
  );
  // -Z door
  pushAtlasQuad(
    col,
    new THREE.Vector3(hw, -hh, -hd),
    new THREE.Vector3(-hw, -hh, -hd),
    new THREE.Vector3(-hw, hh, -hd),
    new THREE.Vector3(hw, hh, -hd),
    uv.door.u0, uv.door.v0, uv.door.u1, uv.door.v1,
    new THREE.Vector3(0, 0, -1), m, c,
  );
  // +Y roof
  pushAtlasQuad(
    col,
    new THREE.Vector3(-hw, hh, hd),
    new THREE.Vector3(hw, hh, hd),
    new THREE.Vector3(hw, hh, -hd),
    new THREE.Vector3(-hw, hh, -hd),
    uv.roof.u0, uv.roof.v0, uv.roof.u1, uv.roof.v1,
    new THREE.Vector3(0, 1, 0), m, c,
  );
}

function cbdTileRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Deterministic de-checkered CBD facade tile painter (512x512).
 * Uses muted slate-blue / coastal grey / warm sandstone palettes with tight
 * ~1.32:1–1.40:1 glass/spandrel contrast, organic per-floor blind clusters,
 * and subtle vertical solar sheen so distant towers never strobe at 720p.
 */
function paintDeCheckeredCBDTile(
  cCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  nCtx: CanvasRenderingContext2D,
  eCtx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  tile: number,
  idx: number,
) {
  const rng = cbdTileRng(9201 + idx * 317);
  const palettes: Array<{
    spandrel: [number, number, number];
    mullion: [number, number, number];
    glass: [number, number, number];
    blind: [number, number, number];
    floors: number;
    bays: number;
    glassFrac: number;
    curtainWall: boolean;
  }> = [
    { spandrel: [122, 130, 140], mullion: [108, 116, 126], glass: [96, 114, 132], blind: [132, 136, 140], floors: 16, bays: 8, glassFrac: 0.56, curtainWall: true },
    { spandrel: [148, 142, 134], mullion: [136, 130, 122], glass: [112, 124, 134], blind: [152, 146, 138], floors: 14, bays: 7, glassFrac: 0.48, curtainWall: false },
    { spandrel: [114, 124, 136], mullion: [102, 112, 124], glass: [92, 110, 128], blind: [124, 130, 136], floors: 18, bays: 9, glassFrac: 0.62, curtainWall: true },
    { spandrel: [138, 134, 128], mullion: [126, 122, 116], glass: [106, 118, 126], blind: [144, 138, 130], floors: 12, bays: 6, glassFrac: 0.44, curtainWall: false },
    { spandrel: [126, 132, 136], mullion: [112, 118, 122], glass: [98, 114, 126], blind: [134, 136, 136], floors: 16, bays: 10, glassFrac: 0.54, curtainWall: true },
    { spandrel: [152, 145, 135], mullion: [140, 133, 124], glass: [118, 126, 132], blind: [158, 150, 140], floors: 15, bays: 6, glassFrac: 0.46, curtainWall: false },
    { spandrel: [118, 124, 132], mullion: [106, 112, 120], glass: [94, 108, 122], blind: [128, 132, 138], floors: 20, bays: 8, glassFrac: 0.58, curtainWall: true },
    { spandrel: [136, 132, 126], mullion: [124, 120, 114], glass: [104, 114, 122], blind: [142, 136, 128], floors: 13, bays: 8, glassFrac: 0.50, curtainWall: false },
  ];
  const p = palettes[idx % palettes.length];

  // Fill spandrel base & neutral normal
  cCtx.fillStyle = `rgb(${p.spandrel[0]},${p.spandrel[1]},${p.spandrel[2]})`;
  cCtx.fillRect(x0, y0, tile, tile);

  const spRough = p.curtainWall ? 132 : 188;
  rCtx.fillStyle = `rgb(${spRough},${spRough},${spRough})`;
  rCtx.fillRect(x0, y0, tile, tile);

  const spMetal = p.curtainWall ? 78 : 22;
  mCtx.fillStyle = `rgb(${spMetal},${spMetal},${spMetal})`;
  mCtx.fillRect(x0, y0, tile, tile);

  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(x0, y0, tile, tile);

  eCtx.fillStyle = 'rgb(0,0,0)';
  eCtx.fillRect(x0, y0, tile, tile);

  const floorH = tile / p.floors;
  const bayW = tile / p.bays;
  const winH = floorH * p.glassFrac;
  const winPadY = (floorH - winH) * 0.55;
  const mulW = p.curtainWall ? Math.max(2, bayW * 0.08) : Math.max(3, bayW * 0.16);

  for (let f = 0; f < p.floors; f++) {
    const fy = y0 + f * floorH;
    // Gentle sky/ground gradient across facade height (brighter near top)
    const vNorm = 1.0 - f / Math.max(1, p.floors - 1);
    const heightLift = (vNorm - 0.5) * 14;
    // Cohesive organic floor luminance & blind clustering (prevents alternating checkerboard!)
    const isMechFloor = f === 0 || (p.floors >= 15 && f === Math.floor(p.floors * 0.52));
    const floorBias = (rng() - 0.5) * 10;
    const floorClusterProb = 0.25 + rng() * 0.45;
    let clusterState = rng() < floorClusterProb ? 1 : 0;

    // Subtle horizontal slab shadow line at floor top
    cCtx.fillStyle = `rgba(42,46,54,${p.curtainWall ? 0.12 : 0.16})`;
    cCtx.fillRect(x0, fy, tile, Math.max(1.5, floorH * 0.08));
    nCtx.fillStyle = 'rgb(128,142,252)';
    nCtx.fillRect(x0, fy + winPadY - 1.5, tile, 2);
    nCtx.fillStyle = 'rgb(128,114,252)';
    nCtx.fillRect(x0, fy + winPadY + winH, tile, 2);

    if (isMechFloor) {
      // Louvered mechanical band: muted horizontal slats, zero harsh contrast
      const mr = clampByte(p.spandrel[0] - 10 + heightLift * 0.6);
      const mg = clampByte(p.spandrel[1] - 10 + heightLift * 0.6);
      const mb = clampByte(p.spandrel[2] - 8 + heightLift * 0.6);
      cCtx.fillStyle = `rgb(${mr},${mg},${mb})`;
      cCtx.fillRect(x0, fy + floorH * 0.2, tile, floorH * 0.6);
      rCtx.fillStyle = 'rgb(198,198,198)';
      rCtx.fillRect(x0, fy + floorH * 0.2, tile, floorH * 0.6);
      continue;
    }

    // Continuous subtle architectural glass ribbon behind mullions
    const bandR = clampByte(p.glass[0] + heightLift * 0.8 + floorBias * 0.5);
    const bandG = clampByte(p.glass[1] + heightLift * 0.9 + floorBias * 0.5);
    const bandB = clampByte(p.glass[2] + heightLift * 1.1 + floorBias * 0.5);
    cCtx.fillStyle = `rgb(${bandR},${bandG},${bandB})`;
    cCtx.fillRect(x0, fy + winPadY, tile, winH);
    rCtx.fillStyle = 'rgb(74,74,74)';
    rCtx.fillRect(x0, fy + winPadY, tile, winH);
    mCtx.fillStyle = 'rgb(142,142,142)';
    mCtx.fillRect(x0, fy + winPadY, tile, winH);

    for (let b = 0; b < p.bays; b++) {
      const bx = x0 + b * bayW;
      // Persist cluster across adjacent bays for organic office suites (anti-checkerboard)
      if (rng() < 0.28) clusterState = rng() < floorClusterProb ? 1 : 0;

      const jitter = (rng() - 0.5) * 9;
      const wx = bx + mulW * 0.5;
      const ww = Math.max(2, bayW - mulW);

      const paneMix = clusterState ? 0.22 + rng() * 0.16 : 0.0;
      const pr = clampByte(bandR * (1 - paneMix) + (p.blind[0] + heightLift * 0.5) * paneMix + jitter * 0.55);
      const pg = clampByte(bandG * (1 - paneMix) + (p.blind[1] + heightLift * 0.5) * paneMix + jitter * 0.55);
      const pb = clampByte(bandB * (1 - paneMix) + (p.blind[2] + heightLift * 0.5) * paneMix + jitter * 0.55);
      cCtx.fillStyle = `rgb(${pr},${pg},${pb})`;
      cCtx.fillRect(wx, fy + winPadY, ww, winH);

      // Gentle upper sky reflection band inside each pane
      cCtx.fillStyle = `rgba(182,196,214,${p.curtainWall ? 0.14 : 0.10})`;
      cCtx.fillRect(wx, fy + winPadY, ww, winH * 0.42);

      // Subtle vertical blind / roller shade coverage
      if (clusterState) {
        const shadeH = winH * (0.28 + rng() * 0.28);
        cCtx.fillStyle = 'rgba(218,214,206,0.16)';
        cCtx.fillRect(wx, fy + winPadY, ww, shadeH);
        const br = clampByte(98 + rng() * 18);
        rCtx.fillStyle = `rgb(${br},${br},${br})`;
        rCtx.fillRect(wx, fy + winPadY, ww, shadeH);
      }

      // Very restrained warm dusk office hint on a few clustered panes
      if (rng() < 0.075) {
        const el = clampByte(95 + rng() * 75);
        eCtx.fillStyle = `rgb(${el},${clampByte(el * 0.84)},${clampByte(el * 0.58)})`;
        eCtx.fillRect(wx + 1, fy + winPadY + 1, Math.max(1, ww - 2), Math.max(1, winH - 2));
      }

      // Mullion post
      cCtx.fillStyle = `rgb(${clampByte(p.mullion[0] + heightLift * 0.4)},${clampByte(p.mullion[1] + heightLift * 0.4)},${clampByte(p.mullion[2] + heightLift * 0.4)})`;
      cCtx.fillRect(bx - mulW * 0.5, fy + winPadY, mulW, winH);
      rCtx.fillStyle = `rgb(${spRough},${spRough},${spRough})`;
      rCtx.fillRect(bx - mulW * 0.5, fy + winPadY, mulW, winH);
      mCtx.fillStyle = `rgb(${spMetal},${spMetal},${spMetal})`;
      mCtx.fillRect(bx - mulW * 0.5, fy + winPadY, mulW, winH);
    }
  }

  // Subtle vertical weathering streak across entire facade tile
  const vGrad = cCtx.createLinearGradient(0, y0, 0, y0 + tile);
  vGrad.addColorStop(0.0, 'rgba(210,218,228,0.06)');
  vGrad.addColorStop(0.55, 'rgba(0,0,0,0.0)');
  vGrad.addColorStop(1.0, 'rgba(38,42,48,0.10)');
  cCtx.fillStyle = vGrad;
  cCtx.fillRect(x0, y0, tile, tile);
}

function buildCBDAtlas(
  archetypes: CityTowerArchetype[],
  maxAniso: number,
): THREE.MeshStandardMaterial {
  // 4 cols x 2 rows = 8 archetypes at native 512x512 each -> 2048x1024
  const W = 2048;
  const H = 1024;
  const tile = 512;

  const mkCanvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };
  const cCan = mkCanvas();
  const rCan = mkCanvas();
  const mCan = mkCanvas();
  const nCan = mkCanvas();
  const eCan = mkCanvas();

  const cCtx = cCan.getContext('2d')!;
  const rCtx = rCan.getContext('2d')!;
  const mCtx = mCan.getContext('2d')!;
  const nCtx = nCan.getContext('2d')!;
  const eCtx = eCan.getContext('2d')!;

  archetypes.forEach((arch, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x0 = col * tile;
    const y0 = row * tile;
    paintDeCheckeredCBDTile(cCtx, rCtx, mCtx, nCtx, eCtx, x0, y0, tile, idx);

    // Free unused archetype textures so GPU memory stays clean
    arch.map.dispose();
    arch.roughnessMap.dispose();
    arch.metalnessMap.dispose();
    arch.normalMap.dispose();
    arch.emissiveMap.dispose();
  });

  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso);

  const roughnessMap = new THREE.CanvasTexture(rCan);
  roughnessMap.anisotropy = Math.min(4, maxAniso);

  const metalnessMap = new THREE.CanvasTexture(mCan);
  metalnessMap.anisotropy = Math.min(4, maxAniso);

  const normalMap = new THREE.CanvasTexture(nCan);
  normalMap.anisotropy = Math.min(4, maxAniso);

  const emissiveMap = new THREE.CanvasTexture(eCan);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.58, 0.58),
    emissiveMap,
    emissive: new THREE.Color('#ffd498'),
    emissiveIntensity: 0.09,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 0.78,
    vertexColors: true,
  });
}

function appendCBDTowerBlock(
  col: HarborMergeCollector,
  cx: number,
  cy: number,
  cz: number,
  bw: number,
  bh: number,
  bd: number,
  archIdx: number,
  tileW: number,
  tileH: number,
  tint: THREE.Color,
): void {
  const cIdx = archIdx % 4;
  const rIdx = Math.floor(archIdx / 4);
  const padU = 3 / 2048;
  const padV = 3 / 1024;
  const cu0 = cIdx * 0.25 + padU;
  const cu1 = (cIdx + 1) * 0.25 - padU;
  const cv1 = 1.0 - rIdx * 0.5 - padV;
  const cv0 = 1.0 - (rIdx + 1) * 0.5 + padV;

  const rxW = Math.max(1, Math.round(bw / tileW));
  const rxD = Math.max(1, Math.round(bd / tileW));
  const ry = Math.max(1, Math.round(bh / tileH));

  const x0 = cx - bw * 0.5;
  const x1 = cx + bw * 0.5;
  const y0 = cy - bh * 0.5;
  const z0 = cz - bd * 0.5;
  const z1 = cz + bd * 0.5;

  // +Z (street-facing facade)
  pushTiledAtlasFace(
    col,
    new THREE.Vector3(x0, y0, z1),
    new THREE.Vector3(bw, 0, 0),
    new THREE.Vector3(0, bh, 0),
    new THREE.Vector3(0, 0, 1),
    rxW, ry, cu0, cv0, cu1, cv1, tint,
  );
  // -Z
  pushTiledAtlasFace(
    col,
    new THREE.Vector3(x1, y0, z0),
    new THREE.Vector3(-bw, 0, 0),
    new THREE.Vector3(0, bh, 0),
    new THREE.Vector3(0, 0, -1),
    rxW, ry, cu0, cv0, cu1, cv1, tint,
  );
  // +X
  pushTiledAtlasFace(
    col,
    new THREE.Vector3(x1, y0, z1),
    new THREE.Vector3(0, 0, -bd),
    new THREE.Vector3(0, bh, 0),
    new THREE.Vector3(1, 0, 0),
    rxD, ry, cu0, cv0, cu1, cv1, tint,
  );
  // -X
  pushTiledAtlasFace(
    col,
    new THREE.Vector3(x0, y0, z0),
    new THREE.Vector3(0, 0, bd),
    new THREE.Vector3(0, bh, 0),
    new THREE.Vector3(-1, 0, 0),
    rxD, ry, cu0, cv0, cu1, cv1, tint,
  );
}

export function buildHarborAndMountain(deps: HarborDeps): { oceanMat: THREE.ShaderMaterial } {
  const {
    scene,
    assets,
    curbMat,
    copingStoneMat,
    ironMat,
    poleMat,
    galvSteelMat,
    carTrimDarkMat,
  } = deps;
  // Keep HarborDeps signature intact while unused refs are merged for draw-call budget
  void copingStoneMat;
  void ironMat;
  void poleMat;
  void galvSteelMat;
  void carTrimDarkMat;

  const {
    scannedAsphalt,
    scannedConcrete,
    scannedCliff,
    gltfWoodenCrate,
    gltfPlasticCrate,
    maxAniso,
  } = assets;

  // ── Table Mountain, Lion's Head & Cloud Layer (UNTOUCHED from Phase 11) ────────
  const mountainPBR = clonePBRSet(scannedCliff, 1, 1, maxAniso);
  const mountainMat = new THREE.MeshStandardMaterial({
    map: mountainPBR.map,
    roughnessMap: mountainPBR.roughnessMap,
    normalMap: mountainPBR.normalMap,
    aoMap: mountainPBR.aoMap,
    aoMapIntensity: 0.62,
    color: new THREE.Color(1.06, 1.05, 1.02),
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughness: 0.96,
    metalness: 0.01,
    envMapIntensity: 0.24,
    vertexColors: true,
  });
  mountainMat.customProgramCacheKey = () => 'bokaap-table-mountain-fynbos-v3';
  mountainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vMtnWorldPos;\nvarying vec3 vMtnWorldNormal;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvMtnWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvMtnWorldNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vMtnWorldPos;
varying vec3 vMtnWorldNormal;
float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float mFbm(vec2 p) {
  return 0.52 * mNoise(p) + 0.30 * mNoise(p * 2.17) + 0.18 * mNoise(p * 4.53);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float slopeUp = clamp(vMtnWorldNormal.y, 0.0, 1.0);
float scrubPatch = mFbm(vMtnWorldPos.xz * 0.07 + vec2(2.3, -1.7));
float scrubDot = mNoise(vMtnWorldPos.xz * 0.85 + vMtnWorldPos.y * 0.28);
float scrubFine = mNoise(vMtnWorldPos.xz * 2.40 + vMtnWorldPos.y * 0.70);
float strataWave = sin(vMtnWorldPos.y * 0.95 + mFbm(vMtnWorldPos.xz * 0.05) * 4.0);
float strataBand = smoothstep(0.06, 0.92, strataWave * 0.5 + 0.5);
float gully = mFbm(vec2(vMtnWorldPos.x * 0.09 + vMtnWorldPos.z * 0.05, vMtnWorldPos.y * 0.015));
float seepage = smoothstep(0.40, 0.78, gully);
float bushBreak = smoothstep(0.32, 0.72, scrubDot * 0.65 + scrubFine * 0.35);
float ledgeFynbos = smoothstep(0.42, 0.80, strataWave * 0.5 + 0.5) * smoothstep(0.24, 0.56, slopeUp) * bushBreak;
float gullyFynbos = smoothstep(0.46, 0.74, gully) * bushBreak;
float talusFynbos = smoothstep(0.52, 0.82, slopeUp) * smoothstep(0.26, 0.62, scrubPatch) * (0.45 + 0.55 * bushBreak);
float lowerBlanket = (1.0 - smoothstep(6.0, 32.0, vMtnWorldPos.y)) * smoothstep(0.28, 0.64, scrubPatch * 0.6 + bushBreak * 0.4);
float fynbosMask = clamp(max(max(talusFynbos, lowerBlanket), max(ledgeFynbos, gullyFynbos * 0.85)), 0.0, 0.88);

vec3 shrubDark = vec3(0.038, 0.058, 0.020);
vec3 shrubOlive = vec3(0.105, 0.132, 0.042);
vec3 shrubHeather = vec3(0.155, 0.122, 0.062);
vec3 fynbosCol = mix(shrubDark, shrubOlive, smoothstep(0.24, 0.76, scrubDot));
fynbosCol = mix(fynbosCol, shrubHeather, smoothstep(0.58, 0.88, scrubFine) * 0.44);
fynbosCol *= (0.58 + 0.84 * scrubFine);

diffuseColor.rgb *= mix(0.62, 1.20, strataBand);
diffuseColor.rgb *= (1.0 - seepage * (1.0 - smoothstep(0.50, 0.86, slopeUp)) * 0.42);
diffuseColor.rgb = mix(diffuseColor.rgb, fynbosCol, fynbosMask);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.98, fynbosMask * 0.78);`,
      );
  };

  function buildTableMountain() {
    const mGeo = new THREE.PlaneGeometry(560, 440, 180, 150);
    mGeo.rotateX(-Math.PI / 2);
    const pos = mGeo.attributes.position;
    const mOffsetX = 156;
    const mOffsetY = -34;
    const mOffsetZ = -395;
    const mRotY = -0.34;
    const cosR = Math.cos(mRotY);
    const sinR = Math.sin(mRotY);

    const couloirVals = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const ridgeNoise = tileableFBM((x + 280) / 560, (z + 220) / 440, 7, 4, 333);
      const fineRock = tileableFBM((x + 280) / 560, (z + 220) / 440, 28, 3, 441);
      const buttress = Math.sin(x * 0.21 + ridgeNoise * 4.8) * 0.5 + 0.5;
      const ravine = 1.0 - Math.abs(Math.sin(x * 0.12 + ridgeNoise * 3.2));
      couloirVals[i] = ravine;

      const flankWave = (ridgeNoise - 0.5) * 32 + (buttress - 0.5) * 16;
      const dx = Math.abs(x - 14 + flankWave * 0.35) / 138;
      const dz = Math.abs(z) / 104;
      const boxDist = Math.max(dx, dz * 0.92);
      let h = Math.max(0, 1.0 - Math.pow(boxDist, 2.95)) * 136;
      h = Math.min(h, 87 + (ridgeNoise - 0.5) * 4.5);
      if (h > 8 && h < 83) {
        const shelf = Math.sin(h * 0.58 + ridgeNoise * 3.4) * 3.5;
        h +=
          (ridgeNoise - 0.5) * 24 +
          (buttress - 0.5) * 18 +
          (fineRock - 0.5) * 10 +
          shelf -
          ravine * 11.0;
      }
      h += Math.max(0, 1.0 - Math.hypot((x - 18) / 220, z / 185)) * 14 * ridgeNoise;
      const wx = x * cosR + z * sinR + mOffsetX;
      const bayMask = smoothstep(40, 74, wx);
      pos.setY(i, Math.max(0, h) * bayMask);
    }
    mGeo.computeVertexNormals();
    const mUv = mGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      mUv.setXY(i, (x + z * 0.45 + 280) / 36, y / 18 + (x - z) / 140);
    }
    const norm = mGeo.attributes.normal;
    const mCols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const n = tileableFBM((x + 280) / 560, (z + 220) / 440, 16, 3, 551);
      const strataTint = Math.sin(y * 1.05 + n * 3.5) * 0.5 + 0.5;
      const sunDot = Math.max(0.18, nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z);
      const ao = 1.0 - couloirVals[i] * 0.44;
      const lightShade = (0.5 + 0.62 * sunDot) * ao;

      const cliffMask =
        Math.max(0, Math.min(1, (0.85 - ny) * 3.8)) * Math.max(0, Math.min(1, (y - 18) / 22));
      mCols[i * 3] = (0.44 + n * 0.22) * lightShade * (1 - cliffMask) + (0.84 + strataTint * 0.28) * lightShade * cliffMask;
      mCols[i * 3 + 1] = (0.64 + n * 0.24) * lightShade * (1 - cliffMask) + (0.82 + strataTint * 0.26) * lightShade * cliffMask;
      mCols[i * 3 + 2] = (0.4 + n * 0.14) * lightShade * (1 - cliffMask) + (0.78 + strataTint * 0.22) * lightShade * cliffMask;
    }
    mGeo.setAttribute('color', new THREE.BufferAttribute(mCols, 3));

    const mountain = new THREE.Mesh(mGeo, mountainMat);
    mountain.position.set(mOffsetX, mOffsetY, mOffsetZ);
    mountain.rotation.y = mRotY;
    mountain.receiveShadow = true;
    mountain.castShadow = false;
    mountain.userData.noBatch = true;
    scene.add(mountain);

    const lhGeo = new THREE.SphereGeometry(105, 44, 24);
    lhGeo.scale(1.1, 0.4, 0.92);
    const lhPos = lhGeo.attributes.position;
    const lhUv = lhGeo.attributes.uv;
    for (let i = 0; i < lhPos.count; i++) {
      const vx = lhPos.getX(i);
      const vy = lhPos.getY(i);
      const vz = lhPos.getZ(i);
      const n = tileableFBM((vx + 116) / 232, (vz + 100) / 200, 7, 3, 612);
      const ridge = Math.exp(-Math.pow((vx + 10) / 34, 2.0)) * 9.0;
      const wx = vx - 178;
      const lhBayMask = smoothstep(-64, -108, wx);
      const rawY = Math.max(-36, vy + (n - 0.5) * 12 + ridge);
      lhPos.setX(i, vx + (n - 0.5) * 16);
      lhPos.setZ(i, vz + (n - 0.5) * 16);
      lhPos.setY(i, -36 + (rawY + 36) * lhBayMask);
      lhUv.setXY(i, (vx + vz * 0.5 + 116) / 34, (vy + 42) / 18);
    }
    lhGeo.computeVertexNormals();
    const lhCols = new Float32Array(lhPos.count * 3);
    const lhNorm = lhGeo.attributes.normal;
    for (let i = 0; i < lhPos.count; i++) {
      const ny = lhNorm.getY(i);
      const vy = lhPos.getY(i);
      const nx = lhNorm.getX(i);
      const nz = lhNorm.getZ(i);
      const sunDot = Math.max(0.22, nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z);
      const shade = 0.54 + 0.55 * sunDot;
      const cliff =
        Math.max(0, Math.min(1, (0.76 - ny) * 2.5)) * Math.max(0, Math.min(1, (vy + 10) / 40));
      lhCols[i * 3] = (0.5 * (1 - cliff) + 0.84 * cliff) * shade;
      lhCols[i * 3 + 1] = (0.62 * (1 - cliff) + 0.78 * cliff) * shade;
      lhCols[i * 3 + 2] = (0.42 * (1 - cliff) + 0.68 * cliff) * shade;
    }
    lhGeo.setAttribute('color', new THREE.BufferAttribute(lhCols, 3));
    const lionsHead = new THREE.Mesh(lhGeo, mountainMat);
    lionsHead.position.set(-178, -14, -395);
    lionsHead.castShadow = false;
    lionsHead.userData.noBatch = true;
    scene.add(lionsHead);

    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#f8eee6',
      transparent: true,
      opacity: 0.3,
      roughness: 1.0,
      depthWrite: false,
    });
    const cloudCol = new HarborMergeCollector(false);
    for (let c = 0; c < 6; c++) {
      const clGeo = new THREE.SphereGeometry(24 + c * 3.5, 12, 8);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(78 + c * 22, 56 + (c % 2) * 3, -385 + c * 14),
        new THREE.Quaternion(),
        new THREE.Vector3(2.3, 0.24, 1.3),
      );
      cloudCol.add(clGeo, m);
      clGeo.dispose();
    }
    const cloudsMesh = cloudCol.build('tableMountainClouds', cloudMat, false);
    if (cloudsMesh) scene.add(cloudsMesh);
  }
  buildTableMountain();

  // ── Harbor Road & Apron Shader (UNTOUCHED from Phase 11) ──────────────────────
  const bottomY = roadY(HILL_Z_END); // -30.525
  const quayZ = HILL_Z_END - 48; // -233m

  const harborRoadPBR = clonePBRSet(scannedAsphalt, 28, 1.2, maxAniso);
  const harborRoadMat = new THREE.MeshStandardMaterial({
    map: harborRoadPBR.map,
    roughnessMap: harborRoadPBR.roughnessMap,
    normalMap: harborRoadPBR.normalMap,
    aoMap: harborRoadPBR.aoMap,
    aoMapIntensity: 0.65,
    color: new THREE.Color('#4a4e54'),
    roughness: 0.72,
    envMapIntensity: 0.36,
  });
  const harborRoad = new THREE.Mesh(new THREE.PlaneGeometry(360, 11), harborRoadMat);
  harborRoad.rotation.x = -Math.PI / 2;
  harborRoad.position.set(0, bottomY - 0.03, HILL_Z_END - 5.5);
  harborRoad.receiveShadow = true;
  harborRoad.castShadow = false;
  harborRoad.userData.noBatch = true;
  scene.add(harborRoad);

  const harborEdgeCurb = new THREE.Mesh(new THREE.BoxGeometry(340, 0.18, 0.36), curbMat);
  harborEdgeCurb.position.set(0, bottomY + 0.02, HILL_Z_END - 11.1);
  harborEdgeCurb.receiveShadow = true;
  harborEdgeCurb.castShadow = false;
  harborEdgeCurb.userData.noBatch = true;
  scene.add(harborEdgeCurb);

  const harborApronPBR = clonePBRSet(scannedConcrete, 56, 5, maxAniso);
  const harborGroundMat = new THREE.MeshStandardMaterial({
    map: harborApronPBR.map,
    roughnessMap: harborApronPBR.roughnessMap,
    normalMap: harborApronPBR.normalMap,
    aoMap: harborApronPBR.aoMap,
    aoMapIntensity: 0.68,
    color: new THREE.Color('#5a5752'),
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.22,
  });
  harborGroundMat.customProgramCacheKey = () => 'bokaap-harbor-apron-v2';
  harborGroundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uQuayZ = { value: quayZ };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vApronWorldPos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvApronWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uQuayZ;
varying vec3 vApronWorldPos;
float hHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hHash(i), hHash(i + vec2(1.0, 0.0)), u.x), mix(hHash(i + vec2(0.0, 1.0)), hHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float hFbm(vec2 p) {
  return 0.55 * hNoise(p) + 0.30 * hNoise(p * 2.13) + 0.15 * hNoise(p * 4.41);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
vec2 wp = vApronWorldPos.xz;
vec2 slabId = floor(wp / 5.5);
float slabTone = 0.84 + hHash(slabId + vec2(11.0, 7.0)) * 0.28;
vec2 jGrid = abs(fract(wp / 5.5) - 0.5);
float jointMask = 1.0 - smoothstep(0.468, 0.492, max(jGrid.x, jGrid.y));

float dampMacro = hFbm(wp * 0.07 + vec2(3.1, -5.4));
float oilPatch = smoothstep(0.58, 0.80, hFbm(wp * 0.19 + vec2(-9.2, 4.7)));
float tireLane1 = smoothstep(0.68, 0.0, abs(fract((wp.y + sin(wp.x * 0.09) * 1.4) * 0.18) - 0.5));
float tireSwirl = smoothstep(0.50, 0.86, hFbm(vec2(wp.x * 0.09, wp.y * 0.36)));
float tireMark = clamp(tireLane1 * tireSwirl * 0.82, 0.0, 0.72);

float distFromQuay = wp.y - uQuayZ;
float quayStripe = smoothstep(0.24, 0.05, abs(distFromQuay - 1.8)) * (0.45 + 0.55 * hNoise(wp * 1.2));
float yardDash = smoothstep(0.18, 0.04, abs(abs(wp.x) - 7.8)) * step(0.42, fract(wp.y * 0.22)) * step(3.5, distFromQuay) * step(distFromQuay, 40.0);
float railWear = smoothstep(0.65, 0.14, min(abs(distFromQuay - 2.8), abs(distFromQuay - 10.6)));

diffuseColor.rgb *= slabTone * (0.58 + 0.42 * jointMask);
diffuseColor.rgb *= (1.0 - oilPatch * 0.38 - tireMark * 0.32 - railWear * 0.28);
diffuseColor.rgb *= mix(1.0, 0.76, smoothstep(0.54, 0.78, dampMacro));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.54, 0.40, 0.10), quayStripe * 0.80);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.48, 0.46, 0.42), yardDash * 0.72);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float wetApron = smoothstep(0.58, 0.82, dampMacro);
roughnessFactor = clamp(mix(roughnessFactor, 0.50, wetApron * 0.65) - oilPatch * 0.18, 0.44, 0.96);`,
      );
  };

  const apronLen = HILL_Z_END - 11.0 - quayZ;
  const harborApron = new THREE.Mesh(new THREE.PlaneGeometry(700, apronLen), harborGroundMat);
  harborApron.rotation.x = -Math.PI / 2;
  harborApron.position.set(0, bottomY - 0.04, quayZ + apronLen * 0.5);
  harborApron.receiveShadow = true;
  harborApron.castShadow = false;
  harborApron.userData.noBatch = true;
  scene.add(harborApron);

  // ── Phase 12 Shared Merged Collectors (7 total draw calls for CBD + Containers + Cranes + Ship + Quay!) ──
  const matteTrimCol = new HarborMergeCollector(true);
  const steelCol = new HarborMergeCollector(true);
  const glassCol = new HarborMergeCollector(false);
  const emissiveCol = new HarborMergeCollector(true);
  const containerCol = new HarborMergeCollector(true);
  const cbdCol = new HarborMergeCollector(true);

  const COL_DASH = '#c8c3b8';
  const COL_YELLOW = '#d29e2a';
  const COL_QUAY = '#4c4b48';
  const COL_COPING = '#88837b';
  const COL_RAIL = '#3c4048';
  const COL_RUBBER = '#23262a';
  const COL_ROPE = '#a58c64';
  const COL_ROOF = '#615f5b';
  const COL_TANK = '#949087';
  const COL_CRANE_RED = '#ab3a26';
  const COL_CRANE_WHITE = '#dbd5ca';
  const COL_CRANE_DARK = '#2c3036';
  const COL_BARRIER = '#aba498';
  const COL_POLE = '#6d5e4e';
  const COL_GALV = '#889098';
  const COL_HULL_DARK = '#222a33';
  const COL_HULL_RED = '#782822';
  const COL_DECK_GREY = '#3b434b';
  const COL_DECK_WHITE = '#e3ddd2';
  const COL_BEACON = '#ff5238';
  const COL_FLOOD = '#ffe5b8';

  // Road dashes
  const dashGeo = new THREE.PlaneGeometry(2.6, 0.16);
  dashGeo.rotateX(-Math.PI / 2);
  for (let dx = -60; dx <= 60; dx += 6.0) {
    matteTrimCol.add(
      dashGeo,
      new THREE.Matrix4().makeTranslation(dx, bottomY - 0.015, HILL_Z_END - 5.5),
      COL_DASH,
    );
  }
  dashGeo.dispose();

  // Quay wall, coping stone, crane rail beds & steel rails
  matteTrimCol.addBox(360, 2.4, 2.2, new THREE.Vector3(0, bottomY - 1.15, quayZ + 0.8), undefined, COL_QUAY);
  matteTrimCol.addBox(360, 0.36, 1.15, new THREE.Vector3(0, bottomY + 0.07, quayZ + 0.42), undefined, COL_COPING);
  for (const rz of [quayZ + 2.8, quayZ + 10.6]) {
    matteTrimCol.addBox(220, 0.06, 0.48, new THREE.Vector3(0, bottomY - 0.01, rz), undefined, COL_QUAY);
    steelCol.addBox(220, 0.14, 0.18, new THREE.Vector3(0, bottomY + 0.05, rz), undefined, COL_RAIL);
  }

  // Quay bollards & rubber fenders
  const bollardGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.28, 0.08),
      new THREE.Vector2(0.18, 0.14),
      new THREE.Vector2(0.16, 0.42),
      new THREE.Vector2(0.25, 0.5),
      new THREE.Vector2(0.24, 0.58),
      new THREE.Vector2(0.0, 0.6),
    ],
    10,
  );
  const bollardPositions: THREE.Vector3[] = [];
  for (let bx = -46; bx <= 46; bx += 9.5) {
    steelCol.add(
      bollardGeo,
      new THREE.Matrix4().makeTranslation(bx, bottomY + 0.24, quayZ + 0.52),
      '#282b30',
    );
    bollardPositions.push(new THREE.Vector3(bx, bottomY + 0.64, quayZ + 0.52));
    matteTrimCol.addBox(1.6, 0.95, 0.48, new THREE.Vector3(bx + 4.75, bottomY - 0.42, quayZ - 0.25), undefined, COL_RUBBER);
  }
  bollardGeo.dispose();

  // ── 42 CBD Towers (1 shared 2048x1024 4x2 PBR Atlas draw call + merged trims/beacons) ──
  const cbdArchetypes: CityTowerArchetype[] = [
    createCityTowerArchetype({ frameHex: '#505860', glassHex: '#304958', frameRough: 0.58, frameMetal: 0.45, glassMetal: 0.72, cols: 16, rows: 22, mullionRatioX: 0.24, spandrelRatioY: 0.36, litRatio: 0.014, spandrelAccent: true, tileW: 16, tileH: 26, seed: 6201 }),
    createCityTowerArchetype({ frameHex: '#8d857a', glassHex: '#2e3e4a', frameRough: 0.88, frameMetal: 0.06, glassMetal: 0.55, cols: 11, rows: 18, mullionRatioX: 0.36, spandrelRatioY: 0.44, litRatio: 0.01, spandrelAccent: true, tileW: 15, tileH: 24, seed: 6202 }),
    createCityTowerArchetype({ frameHex: '#343b42', glassHex: '#4b5c6b', frameRough: 0.44, frameMetal: 0.62, glassMetal: 0.76, cols: 18, rows: 24, mullionRatioX: 0.18, spandrelRatioY: 0.28, litRatio: 0.016, spandrelAccent: false, tileW: 16, tileH: 26, seed: 6203 }),
    createCityTowerArchetype({ frameHex: '#736c65', glassHex: '#28323c', frameRough: 0.9, frameMetal: 0.05, glassMetal: 0.45, cols: 10, rows: 16, mullionRatioX: 0.42, spandrelRatioY: 0.38, litRatio: 0.008, spandrelAccent: false, tileW: 14, tileH: 24, seed: 6204 }),
    createCityTowerArchetype({ frameHex: '#9a8976', glassHex: '#34414a', frameRough: 0.86, frameMetal: 0.04, glassMetal: 0.42, cols: 9, rows: 14, mullionRatioX: 0.38, spandrelRatioY: 0.44, litRatio: 0.01, spandrelAccent: true, tileW: 13, tileH: 22, seed: 6205 }),
    createCityTowerArchetype({ frameHex: '#5c6a74', glassHex: '#3d5868', frameRough: 0.52, frameMetal: 0.48, glassMetal: 0.75, cols: 14, rows: 22, mullionRatioX: 0.22, spandrelRatioY: 0.34, litRatio: 0.015, spandrelAccent: true, tileW: 15, tileH: 26, seed: 6206 }),
    createCityTowerArchetype({ frameHex: '#7d7873', glassHex: '#3c4b53', frameRough: 0.82, frameMetal: 0.12, glassMetal: 0.52, cols: 12, rows: 18, mullionRatioX: 0.32, spandrelRatioY: 0.46, litRatio: 0.012, spandrelAccent: false, tileW: 15, tileH: 25, seed: 6207 }),
    createCityTowerArchetype({ frameHex: '#464d54', glassHex: '#53626d', frameRough: 0.46, frameMetal: 0.58, glassMetal: 0.74, cols: 14, rows: 20, mullionRatioX: 0.26, spandrelRatioY: 0.32, litRatio: 0.014, spandrelAccent: true, tileW: 15, tileH: 26, seed: 6208 }),
  ];
  const archMeta = cbdArchetypes.map((a) => ({
    frameHex: a.frameHex,
    tileW: a.tileW,
    tileH: a.tileH,
  }));
  const cbdAtlasMat = buildCBDAtlas(cbdArchetypes, maxAniso);

  const cityRng = mulberry32(8881);
  function addTowerRooftopUnits(
    bx: number,
    topY: number,
    bz: number,
    rw: number,
    rd: number,
    rng: () => number,
    hasMast: boolean,
  ) {
    matteTrimCol.addBox(rw + 0.36, 0.55, rd + 0.36, new THREE.Vector3(bx, topY + 0.27, bz), undefined, COL_ROOF);
    const nUnits = 1 + Math.floor(rng() * 3);
    for (let u = 0; u < nUnits; u++) {
      const uw = Math.min(rw * 0.42, 2.2 + rng() * 2.8);
      const ud = Math.min(rd * 0.42, 2.0 + rng() * 2.6);
      const uh = 1.3 + rng() * 1.6;
      const ux = bx + (rng() - 0.5) * (rw * 0.44);
      const uz = bz + (rng() - 0.5) * (rd * 0.44);
      matteTrimCol.addBox(uw, uh, ud, new THREE.Vector3(ux, topY + uh * 0.5 + 0.1, uz), undefined, COL_ROOF);
      if (u === 0) {
        const fanGeo = new THREE.CylinderGeometry(0.45, 0.5, 0.35, 8);
        steelCol.add(
          fanGeo,
          new THREE.Matrix4().makeTranslation(ux, topY + uh + 0.25, uz),
          COL_CRANE_DARK,
        );
        fanGeo.dispose();
      }
    }

    if (rng() > 0.48) {
      const tx = bx - rw * 0.24;
      const tz = bz + rd * 0.2;
      steelCol.addBox(1.6, 1.1, 1.6, new THREE.Vector3(tx, topY + 0.55, tz), undefined, COL_CRANE_DARK);
      const tankGeo = new THREE.CylinderGeometry(0.95, 0.95, 1.9, 10);
      steelCol.add(
        tankGeo,
        new THREE.Matrix4().makeTranslation(tx, topY + 2.05, tz),
        COL_TANK,
      );
      tankGeo.dispose();
    }

    if (hasMast) {
      const mastH = 5.5 + rng() * 5.0;
      const mastGeo = new THREE.CylinderGeometry(0.08, 0.18, mastH, 6);
      steelCol.add(
        mastGeo,
        new THREE.Matrix4().makeTranslation(bx + rw * 0.15, topY + mastH * 0.5, bz - rd * 0.12),
        COL_ROOF,
      );
      mastGeo.dispose();
      const dishGeo = new THREE.CylinderGeometry(0.42, 0.28, 0.35, 8);
      dishGeo.rotateX(Math.PI / 2);
      steelCol.add(
        dishGeo,
        new THREE.Matrix4().makeTranslation(bx + rw * 0.15 + 0.22, topY + mastH * 0.55, bz - rd * 0.12),
        COL_TANK,
      );
      dishGeo.dispose();
      const bGeo = new THREE.SphereGeometry(0.24, 6, 6);
      emissiveCol.add(
        bGeo,
        new THREE.Matrix4().makeTranslation(bx + rw * 0.15, topY + mastH + 0.2, bz - rd * 0.12),
        COL_BEACON,
      );
      bGeo.dispose();
    }
  }

  for (let i = 0; i < 42; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const bz = HILL_Z_END - 16 - cityRng() * 44;
    const minGapX = side > 0 ? 25.0 : 21.5;
    const bx = side * (minGapX + cityRng() * 125);
    const bw = 9.5 + cityRng() * 13.5;
    const bd = 9.5 + cityRng() * 13.5;
    const maxH = side > 0 ? 18 : 42;
    const bh = 11 + cityRng() * maxH;

    const archIdx = (i * 3 + Math.floor(cityRng() * 3)) % archMeta.length;
    const meta = archMeta[archIdx];
    const tintShift = 0.94 + (i % 5) * 0.03;
    const tint = new THREE.Color(
      tintShift * (i % 2 === 0 ? 1.02 : 0.98),
      tintShift,
      tintShift * (i % 3 === 0 ? 1.03 : 0.97),
    );
    const style = i % 5;

    if (style === 1 && bh > 20) {
      const podH = bh * 0.34;
      appendCBDTowerBlock(cbdCol, bx, bottomY + podH * 0.5, bz, bw * 1.15, podH, bd * 1.12, archIdx, meta.tileW, meta.tileH, tint);
      const shaftW = bw * 0.72;
      const shaftD = bd * 0.76;
      const shaftH = bh - podH;
      appendCBDTowerBlock(cbdCol, bx + side * bw * 0.12, bottomY + podH + shaftH * 0.5, bz, shaftW, shaftH, shaftD, archIdx, meta.tileW, meta.tileH, tint);
      // Setback terrace cornice
      matteTrimCol.addBox(bw * 1.17, 0.35, bd * 1.14, new THREE.Vector3(bx, bottomY + podH, bz), undefined, meta.frameHex);
      addTowerRooftopUnits(bx + side * bw * 0.12, bottomY + bh, bz, shaftW, shaftD, cityRng, bh > 28);
    } else if (style === 2 && bh > 24) {
      const h1 = bh * 0.52;
      const h2 = bh * 0.3;
      const h3 = bh * 0.18;
      appendCBDTowerBlock(cbdCol, bx, bottomY + h1 * 0.5, bz, bw, h1, bd, archIdx, meta.tileW, meta.tileH, tint);
      appendCBDTowerBlock(cbdCol, bx, bottomY + h1 + h2 * 0.5, bz, bw * 0.78, h2, bd * 0.78, archIdx, meta.tileW, meta.tileH, tint);
      appendCBDTowerBlock(cbdCol, bx, bottomY + h1 + h2 + h3 * 0.5, bz, bw * 0.54, h3, bd * 0.54, archIdx, meta.tileW, meta.tileH, tint);
      matteTrimCol.addBox(bw * 1.02, 0.32, bd * 1.02, new THREE.Vector3(bx, bottomY + h1, bz), undefined, meta.frameHex);
      matteTrimCol.addBox(bw * 0.80, 0.32, bd * 0.80, new THREE.Vector3(bx, bottomY + h1 + h2, bz), undefined, meta.frameHex);
      addTowerRooftopUnits(bx, bottomY + bh, bz, bw * 0.54, bd * 0.54, cityRng, true);
    } else if (style === 3) {
      const mainH = bh;
      const wingH = bh * (0.58 + cityRng() * 0.22);
      appendCBDTowerBlock(cbdCol, bx, bottomY + mainH * 0.5, bz, bw * 0.68, mainH, bd, archIdx, meta.tileW, meta.tileH, tint);
      appendCBDTowerBlock(cbdCol, bx - side * bw * 0.34, bottomY + wingH * 0.5, bz + bd * 0.18, bw * 0.62, wingH, bd * 0.65, archIdx, meta.tileW, meta.tileH, tint);
      matteTrimCol.addBox(bw * 0.64, 0.35, bd * 0.67, new THREE.Vector3(bx - side * bw * 0.34, bottomY + wingH, bz + bd * 0.18), undefined, meta.frameHex);
      addTowerRooftopUnits(bx, bottomY + mainH, bz, bw * 0.68, bd, cityRng, bh > 26);
    } else {
      appendCBDTowerBlock(cbdCol, bx, bottomY + bh * 0.5, bz, bw, bh, bd, archIdx, meta.tileW, meta.tileH, tint);
      const nFins = 3 + (i % 3);
      for (let fi = 0; fi <= nFins; fi++) {
        const fx = bx - bw * 0.48 + (fi / nFins) * (bw * 0.96);
        matteTrimCol.addBox(0.42, bh + 0.2, bd + 0.46, new THREE.Vector3(fx, bottomY + bh * 0.5, bz), undefined, meta.frameHex);
      }
      if (bh > 18) {
        matteTrimCol.addBox(bw + 0.55, 0.75, bd + 0.55, new THREE.Vector3(bx, bottomY + bh * 0.52, bz), undefined, meta.frameHex);
      }
      addTowerRooftopUnits(bx, bottomY + bh, bz, bw, bd, cityRng, bh > 27 && i % 2 === 0);
    }
  }

  // ── Shipping Containers (1 single draw call via 3x2 corrugated atlas) ──────────
  const containerSpecs = [
    { hex: '#943c2e', code: 'SAFR 408219', seed: 7101 },
    { hex: '#2e5773', code: 'MAEU 772914', seed: 7102 },
    { hex: '#3d5f49', code: 'EVER 319044', seed: 7103 },
    { hex: '#b38232', code: 'HLCU 550281', seed: 7104 },
    { hex: '#545b63', code: 'MSCU 841206', seed: 7105 },
    { hex: '#b4afa4', code: 'CAPE 190452', seed: 7106 },
  ];
  const containerAtlasMat = buildContainerAtlas(containerSpecs, maxAniso);

  for (const [cx0, countX, cz0, maxStacks, yaw] of [
    [-23.5, 4, quayZ + 12, 3, 0],
    [-14.2, 2, quayZ + 18, 2, 0.08],
    [-11.2, 1, quayZ + 27, 1, -0.14],
    [11.4, 2, quayZ + 17, 2, -0.1],
    [16.0, 3, quayZ + 12, 3, 0.04],
    [10.8, 1, quayZ + 26, 1, 0.16],
  ]) {
    for (let ix = 0; ix < countX; ix++) {
      for (let iz = 0; iz < 2; iz++) {
        const stacks = 1 + Math.floor(cityRng() * maxStacks);
        for (let s = 0; s < stacks; s++) {
          const specIdx =
            (ix * 2 + iz + s + Math.floor(Math.abs(cx0))) % containerSpecs.length;
          const tintV = 0.94 + s * 0.04;
          appendAtlasContainer(
            containerCol,
            2.44,
            2.59,
            6.06,
            specIdx,
            new THREE.Vector3(cx0 + ix * 2.75, bottomY + 1.3 + s * 2.61, cz0 + iz * 6.8),
            yaw,
            new THREE.Color(tintV, tintV, tintV).getHex(),
          );
        }
      }
    }
  }

  // ── Harbor apron GLTF crates (kept for 96/96 asset fidelity, castShadow=false) ──
  const harborCrateSpots: [number, number, number, 'wood' | 'plastic'][] = [
    [-6.8, quayZ + 30, 0.35, 'wood'],
    [-5.9, quayZ + 29.3, 0.9, 'plastic'],
    [-6.4, quayZ + 30.8, -0.2, 'wood'],
    [6.8, quayZ + 28, -0.4, 'wood'],
    [7.7, quayZ + 29.1, 0.25, 'plastic'],
    [-7.8, quayZ + 18, 0.15, 'wood'],
    [8.0, quayZ + 17, -0.3, 'wood'],
    [-4.8, quayZ + 12, 0.6, 'plastic'],
    [5.4, quayZ + 12.5, -0.5, 'wood'],
  ];
  for (const [kx, kz, kyaw, ktype] of harborCrateSpots) {
    const crate = normalizePropToGround(
      ktype === 'wood' ? gltfWoodenCrate.scene : gltfPlasticCrate.scene,
      ktype === 'wood' ? 1.25 : 1.42,
      false,
      0,
      maxAniso,
    );
    crate.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = false;
      }
    });
    crate.position.set(kx, bottomY - 0.04, kz);
    crate.rotation.y = kyaw;
    scene.add(crate);
  }

  // Cable reels
  const reelGeo = new THREE.CylinderGeometry(0.65, 0.65, 0.85, 12);
  reelGeo.rotateZ(Math.PI / 2);
  for (const [rx, rz] of [
    [-5.6, quayZ + 22],
    [6.2, quayZ + 22.5],
    [-8.5, quayZ + 13.5],
  ]) {
    matteTrimCol.add(reelGeo, new THREE.Matrix4().makeTranslation(rx, bottomY + 0.61, rz), COL_POLE);
  }
  reelGeo.dispose();

  // Concrete barriers with safety-yellow stripes
  for (const bx of [-16, -12, -8, 8, 12, 16]) {
    matteTrimCol.addBox(2.8, 0.72, 0.52, new THREE.Vector3(bx, bottomY + 0.32, HILL_Z_END - 11.4), undefined, COL_BARRIER);
    matteTrimCol.addBox(2.82, 0.16, 0.54, new THREE.Vector3(bx, bottomY + 0.58, HILL_Z_END - 11.4), undefined, COL_YELLOW);
  }

  // Harbor floodlight masts & luminaires
  const mastCyl = new THREE.CylinderGeometry(0.14, 0.26, 15.5, 8);
  for (const lx of [-10.5, 10.5]) {
    steelCol.add(mastCyl, new THREE.Matrix4().makeTranslation(lx, bottomY + 7.7, quayZ + 26), COL_GALV);
    steelCol.addBox(2.2, 0.55, 0.45, new THREE.Vector3(lx, bottomY + 15.4, quayZ + 26), undefined, COL_CRANE_DARK);
    emissiveCol.addBox(
      1.9,
      0.32,
      0.12,
      new THREE.Vector3(lx, bottomY + 15.25, quayZ + 25.75),
      new THREE.Euler(0.35, 0, 0),
      COL_FLOOD,
    );
  }
  mastCyl.dispose();

  // Weathered maritime crane steel color ramp (deeper rust-orange low/joints, sun-faded terracotta-orange high)
  const _craneRust = new THREE.Color('#7f2a1d');
  const _craneBase = new THREE.Color(COL_CRANE_RED);
  const _craneSunFade = new THREE.Color('#c85c3a');
  const _craneJoint = new THREE.Color('#5a261e');
  const _craneTmp = new THREE.Color();
  const craneTint = (yLocal: number, maxH: number, isJoint = false, fadeBoost = 0): string => {
    const hT = Math.max(0, Math.min(1, yLocal / Math.max(1, maxH)));
    if (hT < 0.45) {
      _craneTmp.copy(_craneRust).lerp(_craneBase, hT / 0.45);
    } else {
      _craneTmp.copy(_craneBase).lerp(_craneSunFade, Math.min(1, (hT - 0.45) / 0.55 + fadeBoost));
    }
    if (isJoint) _craneTmp.lerp(_craneJoint, 0.48);
    return `#${_craneTmp.getHexString()}`;
  };

  // ── 3 STS Open-Lattice Gantry Cranes (merged, zero extra draw calls!) ──────────
  function buildLatticeCrane(cx: number, cz: number, hasContainer: boolean, specIdx: number) {
    const pm = new THREE.Matrix4().makeTranslation(cx, bottomY, cz);
    const legSpreadX = 4.6;
    const legSpreadZ = 7.8;
    const portalH = 19.8;
    const apexH = 31.8;
    const craneFade = (specIdx % 3) * 0.08;

    // Rail sills, bogie wheel clusters & safety-yellow bumpers
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bx = sx * legSpreadX * 0.5;
        const bz = sz * legSpreadZ * 0.5;
        steelCol.addBox(1.1, 0.75, 2.2, new THREE.Vector3(bx, 0.42, bz), undefined, COL_CRANE_DARK, pm);
        matteTrimCol.addBox(1.14, 0.25, 0.32, new THREE.Vector3(bx, 0.55, sz * (legSpreadZ * 0.5 + 1.05)), undefined, COL_YELLOW, pm);
      }
    }

    // Main sloped portal legs (split lower weathered rust & upper faded orange for height shading)
    const legCoords: [number, number][] = [
      [-legSpreadX * 0.5, -legSpreadZ * 0.5],
      [legSpreadX * 0.5, -legSpreadZ * 0.5],
      [-legSpreadX * 0.5, legSpreadZ * 0.5],
      [legSpreadX * 0.5, legSpreadZ * 0.5],
    ];
    for (const [lx, lz] of legCoords) {
      const pBot = new THREE.Vector3(lx, 0.6, lz);
      const pMid = new THREE.Vector3(lx * 0.85, portalH * 0.5, lz * 0.83);
      const pTop = new THREE.Vector3(lx * 0.7, portalH, lz * 0.66);
      matteTrimCol.addStrut(pBot, pMid, 0.58, 0.58, craneTint(4.5, apexH, false, craneFade), pm);
      matteTrimCol.addStrut(pMid, pTop, 0.56, 0.56, craneTint(15.0, apexH, false, craneFade), pm);
      // Dark weathered gusset collar at knee joint
      steelCol.addBox(0.76, 0.42, 0.76, pMid, undefined, '#3b2c2a', pm);
    }

    // Horizontal portal tie beams (slightly darker weathered joint bands)
    for (const ty of [7.2, 13.6, portalH]) {
      const tFrac = ty / portalH;
      const sxLen = legSpreadX * (1.0 - tFrac * 0.3);
      const szLen = legSpreadZ * (1.0 - tFrac * 0.34);
      const tieCol = craneTint(ty, apexH, ty < portalH, craneFade);
      matteTrimCol.addBox(sxLen, 0.48, 0.48, new THREE.Vector3(0, ty, -szLen * 0.5), undefined, tieCol, pm);
      matteTrimCol.addBox(sxLen, 0.48, 0.48, new THREE.Vector3(0, ty, szLen * 0.5), undefined, tieCol, pm);
      for (const sx of [-1, 1]) {
        matteTrimCol.addBox(0.48, 0.48, szLen, new THREE.Vector3(sx * sxLen * 0.5, ty, 0), undefined, tieCol, pm);
      }
    }

    // Portal leg X-bracing (side & front/back — darker oil/salt weathered shade)
    for (const sx of [-1, 1]) {
      matteTrimCol.addStrut(
        new THREE.Vector3(sx * legSpreadX * 0.46, 1.0, -legSpreadZ * 0.45),
        new THREE.Vector3(sx * legSpreadX * 0.37, 13.6, legSpreadZ * 0.35),
        0.22, 0.22, craneTint(7.0, apexH, true, craneFade), pm,
      );
      matteTrimCol.addStrut(
        new THREE.Vector3(sx * legSpreadX * 0.46, 1.0, legSpreadZ * 0.45),
        new THREE.Vector3(sx * legSpreadX * 0.37, 13.6, -legSpreadZ * 0.35),
        0.22, 0.22, craneTint(7.0, apexH, true, craneFade), pm,
      );
    }
    for (const sz of [-1, 1]) {
      matteTrimCol.addStrut(
        new THREE.Vector3(-legSpreadX * 0.4, 7.2, sz * legSpreadZ * 0.4),
        new THREE.Vector3(legSpreadX * 0.35, portalH, sz * legSpreadZ * 0.33),
        0.22, 0.22, craneTint(13.5, apexH, true, craneFade), pm,
      );
      matteTrimCol.addStrut(
        new THREE.Vector3(legSpreadX * 0.4, 7.2, sz * legSpreadZ * 0.4),
        new THREE.Vector3(-legSpreadX * 0.35, portalH, sz * legSpreadZ * 0.33),
        0.22, 0.22, craneTint(13.5, apexH, true, craneFade), pm,
      );
    }

    // Upper A-frame pylon + crosshead (sun-bleached faded industrial orange)
    for (const sx of [-1, 1]) {
      matteTrimCol.addStrut(
        new THREE.Vector3(sx * 1.5, portalH, 0.5),
        new THREE.Vector3(sx * 0.55, apexH, -0.4),
        0.46, 0.46, craneTint(27.0, apexH, false, craneFade), pm,
      );
      matteTrimCol.addStrut(
        new THREE.Vector3(sx * 1.55, portalH, 3.6),
        new THREE.Vector3(sx * 0.55, apexH, -0.4),
        0.26, 0.26, craneTint(24.0, apexH, true, craneFade), pm,
      );
    }
    matteTrimCol.addBox(1.5, 0.52, 0.52, new THREE.Vector3(0, apexH, -0.4), undefined, craneTint(apexH, apexH, false, craneFade + 0.1), pm);
    matteTrimCol.addBox(2.2, 0.36, 0.36, new THREE.Vector3(0, portalH + 6.0, 0.05), undefined, craneTint(portalH + 6.0, apexH, true, craneFade), pm);

    // OPEN-LATTICE TRUSS BOOM
    const boomZStart = 10.2;
    const boomZEnd = -19.8;
    const boomSegs = 10;
    const boomYAt = (z: number) => portalH + 0.9 + (z + 4.8) * -0.06;
    const boomH = 1.42;
    const boomChordCol = craneTint(portalH + 1.5, apexH, false, craneFade + 0.06);
    const boomBraceCol = craneTint(portalH + 0.8, apexH, true, craneFade);
    for (const bx of [-0.92, 0.92]) {
      matteTrimCol.addStrut(
        new THREE.Vector3(bx, boomYAt(boomZStart) - boomH * 0.5, boomZStart),
        new THREE.Vector3(bx, boomYAt(boomZEnd) - boomH * 0.5, boomZEnd),
        0.26, 0.26, craneTint(portalH - 1.0, apexH, false, craneFade), pm,
      );
      matteTrimCol.addStrut(
        new THREE.Vector3(bx, boomYAt(boomZStart) + boomH * 0.5, boomZStart),
        new THREE.Vector3(bx, boomYAt(boomZEnd) + boomH * 0.5, boomZEnd),
        0.24, 0.24, boomChordCol, pm,
      );
      for (let bi = 0; bi <= boomSegs; bi++) {
        const zA = boomZStart + (bi / boomSegs) * (boomZEnd - boomZStart);
        const yA = boomYAt(zA);
        matteTrimCol.addStrut(
          new THREE.Vector3(bx, yA - boomH * 0.5, zA),
          new THREE.Vector3(bx, yA + boomH * 0.5, zA),
          0.14, 0.14, bi % 2 === 0 ? boomBraceCol : boomChordCol, pm,
        );
        if (bi < boomSegs) {
          const zB = boomZStart + ((bi + 1) / boomSegs) * (boomZEnd - boomZStart);
          const yB = boomYAt(zB);
          const flip = bi % 2 === 0;
          matteTrimCol.addStrut(
            new THREE.Vector3(bx, yA + (flip ? -1 : 1) * boomH * 0.5, zA),
            new THREE.Vector3(bx, yB + (flip ? 1 : -1) * boomH * 0.5, zB),
            0.14, 0.14, boomBraceCol, pm,
          );
        }
      }
    }
    // Cross-ties between left/right truss planes
    for (let bi = 0; bi <= boomSegs; bi += 2) {
      const z = boomZStart + (bi / boomSegs) * (boomZEnd - boomZStart);
      const y = boomYAt(z);
      matteTrimCol.addBox(1.86, 0.18, 0.18, new THREE.Vector3(0, y + boomH * 0.5, z), undefined, boomBraceCol, pm);
      if (bi % 4 === 0) {
        steelCol.addBox(1.92, 0.2, 0.24, new THREE.Vector3(0, y - boomH * 0.5, z), undefined, '#382a28', pm);
      }
    }
    // Boom-tip safety bumper & aviation beacon
    matteTrimCol.addBox(2.2, 0.34, 0.45, new THREE.Vector3(0, boomYAt(boomZEnd) + 0.1, boomZEnd), undefined, COL_YELLOW, pm);
    const tipBeaconGeo = new THREE.SphereGeometry(0.18, 6, 6);
    const tipBeaconM = new THREE.Matrix4().makeTranslation(0, apexH + 0.55, -0.4);
    tipBeaconM.premultiply(pm);
    emissiveCol.add(tipBeaconGeo, tipBeaconM, COL_BEACON);
    tipBeaconGeo.dispose();

    // Machinery house + weathered red accent stripe + roof unit
    matteTrimCol.addBox(3.4, 2.7, 6.0, new THREE.Vector3(0, portalH + 1.85, 3.4), undefined, COL_CRANE_WHITE, pm);
    matteTrimCol.addBox(3.46, 0.45, 6.05, new THREE.Vector3(0, portalH + 1.15, 3.4), undefined, craneTint(portalH + 1.0, apexH, false, craneFade), pm);
    steelCol.addBox(1.2, 0.42, 1.5, new THREE.Vector3(-0.7, portalH + 3.4, 4.4), undefined, COL_CRANE_DARK, pm);

    // Tension forestay & backstay cables
    for (const [tz, ty] of [
      [-19.0, boomYAt(-19.0) + 0.65],
      [9.4, boomYAt(9.4) + 0.65],
    ]) {
      for (const sx of [-0.65, 0.65]) {
        steelCol.addCylStrut(
          new THREE.Vector3(sx, apexH, -0.4),
          new THREE.Vector3(sx, ty, tz),
          0.085, 0.085, 5, '#20242a', pm,
        );
      }
    }

    // Trolley & Operator cab with reflective harbor glass (transmission: 0)
    const trolleyZ = -10.8;
    steelCol.addBox(2.2, 0.65, 2.6, new THREE.Vector3(0, portalH + 0.25, trolleyZ), undefined, COL_CRANE_DARK, pm);
    matteTrimCol.addBox(1.45, 1.55, 1.65, new THREE.Vector3(1.25, portalH - 0.85, trolleyZ + 0.4), undefined, COL_CRANE_WHITE, pm);
    glassCol.addBox(1.5, 0.85, 1.25, new THREE.Vector3(1.25, portalH - 0.9, trolleyZ + 0.15), undefined, undefined, pm);

    // 4 Hoist wires & Yellow spreader bar
    const cableLen = hasContainer ? 7.6 : 9.4;
    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-1.2, 1.2]) {
        steelCol.addCylStrut(
          new THREE.Vector3(sx, portalH, trolleyZ + sz),
          new THREE.Vector3(sx, portalH - cableLen, trolleyZ + sz),
          0.05, 0.05, 4, '#1f2329', pm,
        );
      }
    }
    const spreaderY = portalH - cableLen - 0.25;
    matteTrimCol.addBox(2.48, 0.48, 5.95, new THREE.Vector3(0, spreaderY, trolleyZ), undefined, COL_YELLOW, pm);
    steelCol.addBox(2.6, 0.24, 0.36, new THREE.Vector3(0, spreaderY - 0.14, trolleyZ - 2.9), undefined, COL_CRANE_DARK, pm);
    steelCol.addBox(2.6, 0.24, 0.36, new THREE.Vector3(0, spreaderY - 0.14, trolleyZ + 2.9), undefined, COL_CRANE_DARK, pm);

    if (hasContainer) {
      appendAtlasContainer(
        containerCol,
        2.44,
        2.59,
        6.06,
        specIdx,
        new THREE.Vector3(cx, bottomY + spreaderY - 1.54, cz + trolleyZ),
        0,
        0xffffff,
      );
    }
  }
  buildLatticeCrane(-5.5, quayZ + 6.7, true, 1);
  buildLatticeCrane(14.8, quayZ + 6.7, false, 0);
  buildLatticeCrane(31.0, quayZ + 6.7, true, 0);

  // ── Slewing Open-Lattice Jib Crane (4-chord truss jib!) ───────────────────────
  {
    const jm = new THREE.Matrix4().compose(
      new THREE.Vector3(-21.5, bottomY, quayZ + 5.8),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.58, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    const pedGeo = new THREE.CylinderGeometry(1.5, 2.2, 11.5, 10);
    matteTrimCol.add(pedGeo, new THREE.Matrix4().makeTranslation(0, 5.75, 0).premultiply(jm), craneTint(5.75, 27.5, false));
    pedGeo.dispose();
    // Dark weathered pedestal base ring
    const pedRing = new THREE.CylinderGeometry(2.35, 2.45, 1.0, 10);
    steelCol.add(pedRing, new THREE.Matrix4().makeTranslation(0, 0.5, 0).premultiply(jm), '#392b28');
    pedRing.dispose();

    // Machinery house + rear counterweight + operator glass
    matteTrimCol.addBox(3.2, 2.8, 4.4, new THREE.Vector3(0, 12.6, 0.4), undefined, COL_CRANE_WHITE, jm);
    steelCol.addBox(2.9, 1.8, 1.3, new THREE.Vector3(0, 12.1, 2.8), undefined, COL_CRANE_DARK, jm);
    matteTrimCol.addBox(2.96, 0.32, 1.34, new THREE.Vector3(0, 11.35, 2.8), undefined, COL_YELLOW, jm);
    glassCol.addBox(1.9, 1.0, 1.0, new THREE.Vector3(0.95, 12.9, -1.55), undefined, undefined, jm);

    // 4-chord open-lattice jib truss from j0 to j1 (weathered vertical gradient)
    const j0 = new THREE.Vector3(0, 13.0, -0.8);
    const j1 = new THREE.Vector3(0, 27.5, -16.5);
    const jDir = new THREE.Vector3().subVectors(j1, j0).normalize();
    const jRight = new THREE.Vector3(1, 0, 0);
    const jUp = new THREE.Vector3().crossVectors(jDir, jRight).normalize();
    const hw = 0.56;
    const hh = 0.56;
    const corners: [number, number][] = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ];
    for (const [ox, oy] of corners) {
      const a = j0.clone().addScaledVector(jRight, ox).addScaledVector(jUp, oy);
      const m = j0.clone().lerp(j1, 0.5).addScaledVector(jRight, ox * 0.82).addScaledVector(jUp, oy * 0.82);
      const b = j1.clone().addScaledVector(jRight, ox * 0.65).addScaledVector(jUp, oy * 0.65);
      matteTrimCol.addStrut(a, m, 0.16, 0.16, craneTint(16.0, 27.5, false), jm);
      matteTrimCol.addStrut(m, b, 0.15, 0.15, craneTint(24.5, 27.5, false, 0.1), jm);
    }
    const jibSegs = 8;
    const ptOnChord = (t: number, ci: number) => {
      const [ox, oy] = corners[ci];
      const sc = 1.0 - t * 0.35;
      return j0
        .clone()
        .lerp(j1, t)
        .addScaledVector(jRight, ox * sc)
        .addScaledVector(jUp, oy * sc);
    };
    for (let s = 0; s < jibSegs; s++) {
      const tA = s / jibSegs;
      const tB = (s + 1) / jibSegs;
      const yS = 13.0 + tA * 14.5;
      const braceCol = craneTint(yS, 27.5, true);
      for (let f = 0; f < 4; f++) {
        const fn = (f + 1) % 4;
        matteTrimCol.addStrut(ptOnChord(tA, f), ptOnChord(tA, fn), 0.1, 0.1, braceCol, jm);
        matteTrimCol.addStrut(
          ptOnChord(s % 2 === 0 ? tA : tB, f),
          ptOnChord(s % 2 === 0 ? tB : tA, fn),
          0.1, 0.1, braceCol, jm,
        );
      }
    }
    // Tip sheave block + twin stay cables + hook wire + hook block
    steelCol.addBox(1.1, 0.9, 1.0, j1, undefined, COL_CRANE_DARK, jm);
    for (const sx of [-0.55, 0.55]) {
      steelCol.addCylStrut(
        new THREE.Vector3(sx, 14.2, 2.2),
        new THREE.Vector3(sx * 0.6, 27.6, -16.3),
        0.065, 0.065, 5, '#20242a', jm,
      );
    }
    steelCol.addCylStrut(
      new THREE.Vector3(0, 27.2, -16.5),
      new THREE.Vector3(0, 16.5, -16.5),
      0.055, 0.055, 4, '#1f2329', jm,
    );
    matteTrimCol.addBox(0.55, 0.68, 0.45, new THREE.Vector3(0, 16.3, -16.5), undefined, COL_YELLOW, jm);
  }

  // ── Moored Container Ship (textured hull + merged superstructure + shared container atlas) ──
  {
    const shipPos = new THREE.Vector3(-13.0, bottomY - 0.85, quayZ - 11.2);
    const shipRotY = 0.2;
    const shipMat = new THREE.Matrix4().compose(
      shipPos,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, shipRotY, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    const hullTex = createShipHullTexture();
    const hullTexturedMat = new THREE.MeshStandardMaterial({
      map: hullTex,
      roughness: 0.7,
      metalness: 0.24,
      envMapIntensity: 0.55,
    });
    const hullMesh = new THREE.Mesh(new THREE.BoxGeometry(30, 4.1, 8.2), hullTexturedMat);
    hullMesh.name = 'containerShipHull';
    hullMesh.position.set(0, 1.95, 0);
    hullMesh.applyMatrix4(shipMat);
    hullMesh.castShadow = false;
    hullMesh.receiveShadow = true;
    hullMesh.userData.noBatch = true;
    scene.add(hullMesh);

    // Main deck, flared bow/stern & waterline red boot-top
    steelCol.addBox(29.4, 0.3, 7.8, new THREE.Vector3(0, 4.05, 0), undefined, COL_DECK_GREY, shipMat);
    const bowGeo = new THREE.ConeGeometry(4.3, 8.4, 4);
    const bowM = new THREE.Matrix4().compose(
      new THREE.Vector3(17.8, 2.05, 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 4, 0, -Math.PI / 2)),
      new THREE.Vector3(0.92, 1.0, 1.02),
    ).premultiply(shipMat);
    steelCol.add(bowGeo, bowM, COL_HULL_DARK);
    bowGeo.dispose();

    const bowBootGeo = new THREE.ConeGeometry(4.35, 8.5, 4);
    const bowBootM = new THREE.Matrix4().compose(
      new THREE.Vector3(17.8, 0.48, 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 4, 0, -Math.PI / 2)),
      new THREE.Vector3(0.36, 1.0, 1.03),
    ).premultiply(shipMat);
    matteTrimCol.add(bowBootGeo, bowBootM, COL_HULL_RED);
    bowBootGeo.dispose();

    // Stern waterline red band & transom rim
    matteTrimCol.addBox(0.8, 1.15, 8.24, new THREE.Vector3(-15.05, 0.58, 0), undefined, COL_HULL_RED, shipMat);
    steelCol.addBox(1.6, 0.42, 8.32, new THREE.Vector3(15.2, 4.2, 0), undefined, COL_HULL_DARK, shipMat);
    // Anchor
    steelCol.addBox(0.8, 1.0, 0.3, new THREE.Vector3(14.5, 2.8, 4.15), undefined, COL_CRANE_DARK, shipMat);

    // Hatch coamings & container bays (merged into shared 1-draw-call containerAtlasMat!)
    for (let bi = 0; bi < 2; bi++) {
      steelCol.addBox(6.4, 0.52, 7.0, new THREE.Vector3(0.5 + bi * 7.2, 4.4, 0), undefined, COL_HULL_DARK, shipMat);
      for (let row = -1; row <= 1; row++) {
        const stackH = bi === 0 && row <= 0 ? 2 : 1;
        for (let sh = 0; sh < stackH; sh++) {
          const localP = new THREE.Vector3(0.5 + bi * 7.2, 5.95 + sh * 2.58, row * 2.52);
          localP.applyMatrix4(shipMat);
          const specIdx = (bi * 3 + row + sh + 4) % containerSpecs.length;
          appendAtlasContainer(
            containerCol,
            2.44,
            2.59,
            6.06,
            specIdx,
            localP,
            shipRotY + Math.PI / 2,
            0xffffff,
          );
        }
      }
    }

    // Accommodation block, bridge wings, recessed glass window band
    matteTrimCol.addBox(6.4, 5.6, 7.2, new THREE.Vector3(-9.5, 6.8, 0), undefined, COL_DECK_WHITE, shipMat);
    matteTrimCol.addBox(5.0, 2.5, 9.2, new THREE.Vector3(-9.1, 10.7, 0), undefined, COL_DECK_WHITE, shipMat);
    // Bridge wing strut braces
    matteTrimCol.addStrut(new THREE.Vector3(-9.1, 8.2, 3.5), new THREE.Vector3(-9.1, 9.5, 4.4), 0.25, 0.25, COL_DECK_WHITE, shipMat);
    matteTrimCol.addStrut(new THREE.Vector3(-9.1, 8.2, -3.5), new THREE.Vector3(-9.1, 9.5, -4.4), 0.25, 0.25, COL_DECK_WHITE, shipMat);
    glassCol.addBox(5.2, 1.0, 8.6, new THREE.Vector3(-9.0, 10.9, 0), undefined, undefined, shipMat);

    // Lifeboats on port & starboard davits
    const lifeGeo = new THREE.CapsuleGeometry(0.55, 1.8, 4, 8);
    lifeGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      matteTrimCol.add(
        lifeGeo,
        new THREE.Matrix4().makeTranslation(-9.8, 6.6, side * 3.9).premultiply(shipMat),
        COL_CRANE_RED,
      );
    }
    lifeGeo.dispose();

    // Funnel & exhaust crown + radar mast with crossbars
    const funGeo = new THREE.CylinderGeometry(1.05, 1.25, 4.2, 10);
    matteTrimCol.add(funGeo, new THREE.Matrix4().makeTranslation(-12.0, 11.4, 0).premultiply(shipMat), COL_CRANE_RED);
    funGeo.dispose();
    const funTopGeo = new THREE.CylinderGeometry(1.07, 1.07, 0.8, 10);
    steelCol.add(funTopGeo, new THREE.Matrix4().makeTranslation(-12.0, 13.2, 0).premultiply(shipMat), COL_CRANE_DARK);
    funTopGeo.dispose();

    const mastGeo = new THREE.CylinderGeometry(0.14, 0.24, 5.6, 6);
    steelCol.add(mastGeo, new THREE.Matrix4().makeTranslation(-9.2, 14.5, 0).premultiply(shipMat), COL_CRANE_DARK);
    mastGeo.dispose();
    steelCol.addBox(0.22, 0.16, 3.6, new THREE.Vector3(-9.2, 15.8, 0), undefined, COL_CRANE_WHITE, shipMat);
    steelCol.addBox(0.16, 0.14, 2.2, new THREE.Vector3(-9.2, 16.9, 0), undefined, COL_CRANE_WHITE, shipMat);
    const navBGeo = new THREE.SphereGeometry(0.18, 6, 6);
    emissiveCol.add(
      navBGeo,
      new THREE.Matrix4().makeTranslation(-9.2, 17.5, 0).premultiply(shipMat),
      COL_FLOOD,
    );
    navBGeo.dispose();

    // Catenary mooring ropes from ship chocks to quay bollards
    const shipChocks = [
      new THREE.Vector3(15.2, 3.8, 3.7).applyMatrix4(shipMat),
      new THREE.Vector3(9.5, 3.8, 4.0).applyMatrix4(shipMat),
      new THREE.Vector3(-4.5, 3.8, 4.0).applyMatrix4(shipMat),
      new THREE.Vector3(-12.5, 3.8, 3.8).applyMatrix4(shipMat),
    ];
    for (const chock of shipChocks) {
      let bestB = bollardPositions[0];
      let bestD = Infinity;
      for (const bp of bollardPositions) {
        const d = bp.distanceTo(chock);
        if (d < bestD) {
          bestD = d;
          bestB = bp;
        }
      }
      const mid = new THREE.Vector3().addVectors(bestB, chock).multiplyScalar(0.5);
      mid.y -= 0.6;
      const ropeCurve = new THREE.QuadraticBezierCurve3(bestB, mid, chock);
      const ropeGeo = new THREE.TubeGeometry(ropeCurve, 10, 0.065, 5, false);
      matteTrimCol.add(ropeGeo, undefined, COL_ROPE);
      ropeGeo.dispose();
    }
  }

  // ── Finalize the 6 merged harbor/CBD draw calls (all castShadow=false, noBatch=true) ──
  const harborMatteMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.74,
    metalness: 0.16,
    envMapIntensity: 0.44,
  });
  const harborSteelMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.46,
    metalness: 0.56,
    envMapIntensity: 0.72,
  });
  const harborGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#1b2c3b',
    roughness: 0.12,
    metalness: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.9,
    transmission: 0,
  });
  const harborEmissiveMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
  });

  const mMatte = matteTrimCol.build('harborMatteTrimMerged', harborMatteMat, true);
  const mSteel = steelCol.build('harborSteelMerged', harborSteelMat, true);
  const mGlass = glassCol.build('harborGlassMerged', harborGlassMat, false);
  const mEmissive = emissiveCol.build('harborEmissiveMerged', harborEmissiveMat, false);
  const mContainers = containerCol.build('harborContainersMerged', containerAtlasMat, true);
  const mCBD = cbdCol.build('cbdTowersMerged', cbdAtlasMat, true);

  for (const m of [mMatte, mSteel, mGlass, mEmissive, mContainers, mCBD]) {
    if (m) scene.add(m);
  }

  // ── Table Bay Ocean Water Shader (UNTOUCHED from Phase 11) ──────────────────────
  const fog = scene.fog as THREE.FogExp2;
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uQuayZ: { value: quayZ },
      uFogColor: { value: fog.color.clone() },
      uFogDensity: { value: fog.density },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uQuayZ;
      varying vec3 vWorldPos;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float shoreFade = smoothstep(2.0, 22.0, uQuayZ - wp.z);
        float w1 = sin(wp.x * 0.065 + wp.z * 0.045 + uTime * 1.1781) * 0.095;
        float w2 = cos(wp.x * 0.040 - wp.z * 0.085 + uTime * 0.7854) * 0.070;
        wp.y += (w1 + w2) * shoreFade;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uQuayZ;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      float oHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float oNoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(oHash(i), oHash(i + vec2(1.0, 0.0)), u.x), mix(oHash(i + vec2(0.0, 1.0)), oHash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float oFbm(vec2 p) {
        return 0.52 * oNoise(p) + 0.30 * oNoise(p * 2.17) + 0.18 * oNoise(p * 4.43);
      }

      float waveHeight(vec2 p, float t, float detailFade) {
        float h = 0.0;
        h += sin(dot(p, vec2(0.11, 0.22)) + t * 1.5708) * 0.22;
        h += sin(dot(p, vec2(-0.18, 0.16)) + t * 1.1781) * 0.16;
        h += sin(dot(p, vec2(0.36, -0.52)) + t * 2.3562) * 0.095 * detailFade;
        h += sin(dot(p, vec2(-0.62, 0.72)) + t * 3.1416) * 0.055 * detailFade;
        h += (oNoise(p * 0.45 + vec2(t * 0.25, -t * 0.18)) - 0.5) * 0.12 * detailFade;
        h += (oNoise(p * 1.75 + vec2(-t * 0.42, t * 0.32)) - 0.5) * 0.06 * detailFade;
        return h;
      }

      vec3 evalSkyReflection(vec3 dir, vec3 sunD) {
        float h = clamp(dir.y, 0.0, 1.0);
        float sd = max(dot(dir, sunD), 0.0);
        vec3 zenithCol = vec3(0.11, 0.27, 0.54);
        vec3 midCol = vec3(0.24, 0.44, 0.66);
        vec3 horizonCol = vec3(0.56, 0.47, 0.40);
        vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.10, h));
        col = mix(col, zenithCol, smoothstep(0.10, 0.55, h));
        col += vec3(0.22, 0.11, 0.03) * pow(sd, 4.0) * 0.9;
        col += vec3(1.0, 0.86, 0.64) * pow(sd, 36.0) * 0.50;
        return col;
      }

      void main() {
        vec3 ray = vWorldPos - cameraPosition;
        float camDist = length(ray);
        vec3 V = -ray / max(camDist, 0.0001);
        vec3 L = normalize(uSunDir);
        float detailFade = 1.0 - smoothstep(160.0, 920.0, camDist);

        float eps = mix(0.22, 0.88, smoothstep(80.0, 520.0, camDist));
        float hc = waveHeight(vWorldPos.xz, uTime, detailFade);
        float hx = waveHeight(vWorldPos.xz + vec2(eps, 0.0), uTime, detailFade);
        float hz = waveHeight(vWorldPos.xz + vec2(0.0, eps), uTime, detailFade);
        vec3 N = normalize(vec3((hc - hx) / eps, 1.0, (hc - hz) / eps));

        float distFromQuay = max(0.0, uQuayZ - vWorldPos.z);
        vec3 inshoreCol = vec3(0.015, 0.105, 0.135);
        vec3 deepCol = vec3(0.006, 0.038, 0.095);
        vec3 waterBody = mix(inshoreCol, deepCol, smoothstep(0.0, 110.0, distFromQuay));

        float sss = pow(max(dot(V, -L + N * 0.55), 0.0), 2.5) * max(0.0, hc + 0.22);
        waterBody += vec3(0.035, 0.145, 0.145) * sss * 1.8;

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.02 + 0.48 * pow(1.0 - ndotv, 4.0);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y) * 0.90 + 0.06;
        vec3 skyRefl = evalSkyReflection(normalize(R), L);
        vec3 waterCol = mix(waterBody, skyRefl, fresnel);

        vec3 sunGlintDir = normalize(mix(L, vec3(0.24, 0.22, -0.94), 0.46));
        vec3 H = normalize(sunGlintDir + V);
        float ndoth = max(dot(N, H), 0.0);
        float glintBand = smoothstep(-6.0, 22.0, vWorldPos.x + (uQuayZ - vWorldPos.z) * 0.07);
        float sparkleNoise = smoothstep(0.32, 0.78, oNoise(vWorldPos.xz * 0.95 + vec2(uTime * 0.6, -uTime * 0.4)));
        float glitterCore = pow(ndoth, 95.0) * (2.6 + 3.8 * sparkleNoise) * glintBand;
        float glitterHalo = pow(ndoth, 16.0) * 0.36 * glintBand;
        waterCol += vec3(1.0, 0.82, 0.50) * (glitterCore + glitterHalo);

        float surfPhase = sin(vWorldPos.x * 0.16 + uTime * 1.1781) * 1.5;
        float shoreNoise = oFbm(vWorldPos.xz * 0.28 + vec2(uTime * 0.12, uTime * 0.08));
        float quayFoam = smoothstep(7.2 + surfPhase + shoreNoise * 3.4, 0.0, distFromQuay) * smoothstep(0.20, 0.68, shoreNoise + (1.0 - clamp(distFromQuay / 5.0, 0.0, 1.0)) * 0.54);
        vec2 sp = vWorldPos.xz - vec2(-13.0, uQuayZ - 11.2);
        float cs = cos(0.20), sn = sin(0.20);
        vec2 spLoc = vec2(sp.x * cs - sp.y * sn, sp.x * sn + sp.y * cs);
        vec2 shipD = abs(spLoc) - vec2(17.2, 4.4);
        float shipDist = length(max(shipD, 0.0)) + min(max(shipD.x, shipD.y), 0.0);
        float hullFoam = smoothstep(2.9 + shoreNoise * 1.5, 0.0, shipDist) * smoothstep(0.24, 0.68, shoreNoise + 0.30);
        float foamMask = clamp(max(quayFoam, hullFoam), 0.0, 0.94);
        waterCol = mix(waterCol, vec3(0.88, 0.86, 0.83), foamMask * 0.88);

        float effDist = max(0.0, camDist - 12.0) * mix(0.56, 1.0, smoothstep(140.0, 680.0, camDist));
        float hCam = clamp(cameraPosition.y + 31.4, -8.0, 140.0);
        float ky = 0.028 * ray.y;
        float hInt = abs(ky) > 0.002 ? (1.0 - exp(-ky)) / ky : (1.0 - 0.5 * ky + ky * ky * 0.166667);
        float layerW = clamp(exp(-0.028 * hCam) * hInt, 0.14, 1.35);
        float fogFactor = 1.0 - exp(-effDist * uFogDensity * layerW);
        vec3 fogDir = ray / max(camDist, 0.0001);
        float fogSun = max(dot(fogDir, L), 0.0);
        vec3 coastalFogCol = uFogColor
          + vec3(0.24, 0.12, 0.03) * pow(fogSun, 4.0)
          + vec3(0.18, 0.11, 0.04) * pow(fogSun, 20.0);
        waterCol = mix(waterCol, coastalFogCol, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(waterCol, 1.0);
      }
    `,
  });
  const oceanDepth = 1350;
  const oceanMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2600, oceanDepth, 140, 90),
    oceanMat,
  );
  oceanMesh.rotation.x = -Math.PI / 2;
  oceanMesh.position.set(0, bottomY - 0.85, quayZ - oceanDepth * 0.5 + 0.5);
  oceanMesh.castShadow = false;
  oceanMesh.userData.noBatch = true;
  scene.add(oceanMesh);

  return { oceanMat };
}
