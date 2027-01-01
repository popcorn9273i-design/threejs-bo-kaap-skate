import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

export const ASSET_BASE =
  'https://raw.githubusercontent.com/popcorn9273i-design/threejs-bo-kaap-skate/main/';

export interface PBRSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
  aoMap: THREE.Texture;
}

export interface AssetLoadStatus {
  loaded: number;
  total: number;
  errors: number;
  failedPaths: string[];
  done: boolean;
}

export interface LoadedAssets {
  scannedAsphalt: PBRSet;
  scannedStucco: PBRSet;
  scannedConcrete: PBRSet;
  scannedCliff: PBRSet;
  scannedWood: PBRSet;
  scannedFleece: PBRSet;
  scannedDenim: PBRSet;
  scannedCorrugated: PBRSet;
  hdrEnvTex: THREE.DataTexture;
  gltfTrashCan: GLTF;
  gltfTrashbag: GLTF;
  gltfPlasticCrate: GLTF;
  gltfWoodenCrate: GLTF;
  gltfPottedPlant04: GLTF;
  gltfCalathea: GLTF;
  gltfPlanterPot: GLTF;
  gltfUtilityBox: GLTF;
  gltfPowerBox: GLTF;
  gltfManholeCover: GLTF;
  maxAniso: number;
}

export function configureTex(
  tex: THREE.Texture,
  isColor: boolean,
  rx = 1,
  ry = 1,
  maxAniso = 8,
): THREE.Texture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function clonePBRSet(base: PBRSet, rx: number, ry: number, maxAniso: number): PBRSet {
  const cloneTex = (t: THREE.Texture, isColor: boolean) => {
    const c = t.clone();
    c.needsUpdate = true;
    configureTex(c, isColor, rx, ry, maxAniso);
    c.channel = t.channel;
    return c;
  };
  return {
    map: cloneTex(base.map, true),
    roughnessMap: cloneTex(base.roughnessMap, false),
    normalMap: cloneTex(base.normalMap, false),
    aoMap: cloneTex(base.aoMap, false),
  };
}

export function prepLoadedProp(root: THREE.Object3D, envIntensity = 0.55, maxAniso = 8): THREE.Object3D {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if ('envMapIntensity' in m) {
            (m as THREE.MeshStandardMaterial).envMapIntensity = envIntensity;
          }
          const std = m as THREE.MeshStandardMaterial;
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
            if (std[k]) {
              std[k]!.anisotropy = Math.min(8, maxAniso);
            }
          }
        }
      }
    }
  });
  return root;
}

export function normalizePropToGround(
  src: THREE.Object3D,
  scale = 1.0,
  centerXZ = true,
  sinkY = 0,
  maxAniso = 8,
): THREE.Group {
  const wrap = new THREE.Group();
  const inner = src.clone(true);
  prepLoadedProp(inner, 0.55, maxAniso);
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const cx = centerXZ ? (box.min.x + box.max.x) * 0.5 : 0;
  const cz = centerXZ ? (box.min.z + box.max.z) * 0.5 : 0;
  inner.position.set(-cx, -box.min.y - sinkY, -cz);
  wrap.add(inner);
  wrap.scale.setScalar(scale);
  return wrap;
}

export function buildTrashCanProp(
  gltfTrashCan: GLTF,
  isRust = false,
  lidAjar = false,
  scale = 0.8,
  maxAniso = 8,
): THREE.Group {
  const grp = new THREE.Group();
  const prefix = isRust ? 'metal_trash_can_rust' : 'metal_trash_can';
  const bodyGrp = new THREE.Group();
  let lidNode: THREE.Object3D | null = null;
  for (const child of gltfTrashCan.scene.children) {
    if (child.name === `${prefix}_lid`) {
      lidNode = child.clone(true);
    } else if (child.name === prefix || child.name.startsWith(`${prefix}_handle`)) {
      bodyGrp.add(child.clone(true));
    }
  }
  prepLoadedProp(bodyGrp, 0.58, maxAniso);
  bodyGrp.updateMatrixWorld(true);
  const canBox = new THREE.Box3().setFromObject(bodyGrp);
  const cX = (canBox.min.x + canBox.max.x) * 0.5;
  const cZ = (canBox.min.z + canBox.max.z) * 0.5;
  bodyGrp.position.set(-cX, -canBox.min.y, -cZ);
  grp.add(bodyGrp);

  if (lidNode) {
    prepLoadedProp(lidNode, 0.58, maxAniso);
    lidNode.updateMatrixWorld(true);
    const lBox = new THREE.Box3().setFromObject(lidNode);
    const lHolder = new THREE.Group();
    lidNode.position.set(
      -(lBox.min.x + lBox.max.x) * 0.5,
      -lBox.min.y,
      -(lBox.min.z + lBox.max.z) * 0.5,
    );
    lHolder.add(lidNode);
    const canH = canBox.max.y - canBox.min.y;
    lHolder.position.set(lidAjar ? 0.035 : 0, canH - 0.038, lidAjar ? 0.02 : 0);
    if (lidAjar) lHolder.rotation.set(0.08, 0.25, -0.14);
    grp.add(lHolder);
  }
  grp.scale.setScalar(scale);
  return grp;
}

export function buildCalatheaPlanterProp(
  gltfPlanterPot: GLTF,
  gltfCalathea: GLTF,
  scale = 1.0,
  maxAniso = 8,
): THREE.Group {
  const grp = new THREE.Group();
  const pot = normalizePropToGround(gltfPlanterPot.scene, 1.45 * scale, true, 0, maxAniso);
  grp.add(pot);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145 * scale, 0.132 * scale, 0.04 * scale, 12),
    new THREE.MeshStandardMaterial({ color: '#2b2018', roughness: 0.96 }),
  );
  soil.position.y = 0.24 * scale;
  soil.receiveShadow = true;
  grp.add(soil);

  const plantSrc =
    gltfCalathea.scene.getObjectByName('calathea_orbifolia_01_b') ||
    gltfCalathea.scene.children[1] ||
    gltfCalathea.scene;
  const plant = normalizePropToGround(plantSrc, 0.88 * scale, true, 0, maxAniso);
  plant.position.y = 0.22 * scale;
  grp.add(plant);
  return grp;
}

function toRelativeDisplayPath(url: string): string {
  return url.startsWith(ASSET_BASE) ? url.slice(ASSET_BASE.length) : url;
}

export async function loadBoKaapAssets(
  renderer: THREE.WebGLRenderer,
  onStatus: (status: AssetLoadStatus) => void,
): Promise<LoadedAssets> {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  let itemsLoaded = 0;
  let itemsTotal = 0;
  const failedSet = new Set<string>();
  let isDone = false;

  const emitStatus = () => {
    onStatus({
      loaded: itemsLoaded,
      total: itemsTotal,
      errors: failedSet.size,
      failedPaths: Array.from(failedSet),
      done: isDone,
    });
  };

  const recordError = (url: string) => {
    const rel = toRelativeDisplayPath(url);
    failedSet.add(rel);
    emitStatus();
  };

  // One shared THREE.LoadingManager across all Texture, RGBE, and glTF loaders
  const manager = new THREE.LoadingManager();
  manager.onStart = (_url, loaded, total) => {
    itemsLoaded = loaded;
    itemsTotal = total;
    emitStatus();
  };
  manager.onProgress = (_url, loaded, total) => {
    itemsLoaded = loaded;
    itemsTotal = total;
    emitStatus();
  };
  manager.onError = (url) => {
    recordError(url);
  };
  manager.onLoad = () => {
    emitStatus();
  };

  const texLoader = new THREE.TextureLoader(manager);
  texLoader.setCrossOrigin('anonymous');

  const rgbeLoader = new RGBELoader(manager);
  rgbeLoader.setCrossOrigin('anonymous');

  const gltfLoader = new GLTFLoader(manager);
  gltfLoader.setCrossOrigin('anonymous');

  const loadTexSafe = async (relPath: string): Promise<THREE.Texture | null> => {
    const fullUrl = ASSET_BASE + relPath;
    try {
      return await texLoader.loadAsync(fullUrl);
    } catch {
      recordError(fullUrl);
      return null;
    }
  };

  const loadRGBESafe = async (relPath: string): Promise<THREE.DataTexture | null> => {
    const fullUrl = ASSET_BASE + relPath;
    try {
      return await rgbeLoader.loadAsync(fullUrl);
    } catch {
      recordError(fullUrl);
      return null;
    }
  };

  const loadGLTFSafe = async (relPath: string): Promise<GLTF | null> => {
    const fullUrl = ASSET_BASE + relPath;
    try {
      return await gltfLoader.loadAsync(fullUrl);
    } catch {
      recordError(fullUrl);
      return null;
    }
  };

  const loadScannedPBR = async (
    dir: string,
    prefix: string,
    res: string,
    rx = 1,
    ry = 1,
    aoRes: string | null = null,
  ): Promise<PBRSet | null> => {
    const aoR = aoRes || res;
    const [map, roughnessMap, normalMap, aoMap] = await Promise.all([
      loadTexSafe(`assets/${dir}/${prefix}_Diffuse_${res}.jpg`),
      loadTexSafe(`assets/${dir}/${prefix}_Rough_${res}.jpg`),
      loadTexSafe(`assets/${dir}/${prefix}_nor_gl_${res}.jpg`),
      loadTexSafe(`assets/${dir}/${prefix}_AO_${aoR}.jpg`),
    ]);
    if (!map || !roughnessMap || !normalMap || !aoMap) return null;
    configureTex(map, true, rx, ry, maxAniso);
    configureTex(roughnessMap, false, rx, ry, maxAniso);
    configureTex(normalMap, false, rx, ry, maxAniso);
    configureTex(aoMap, false, rx, ry, maxAniso);
    aoMap.channel = 0;
    return { map, roughnessMap, normalMap, aoMap };
  };

  const loadCorrugated = async (): Promise<PBRSet | null> => {
    const [map, roughnessMap, normalMap, aoMap] = await Promise.all([
      loadTexSafe('assets/box_profile_metal_sheet/box_profile_metal_sheet_diff_1k.jpg'),
      loadTexSafe('assets/box_profile_metal_sheet/box_profile_metal_sheet_rough_1k.jpg'),
      loadTexSafe('assets/box_profile_metal_sheet/box_profile_metal_sheet_nor_gl_1k.jpg'),
      loadTexSafe('assets/box_profile_metal_sheet/box_profile_metal_sheet_ao_1k.jpg'),
    ]);
    if (!map || !roughnessMap || !normalMap || !aoMap) return null;
    configureTex(map, true, 1, 1, maxAniso);
    configureTex(roughnessMap, false, 1, 1, maxAniso);
    configureTex(normalMap, false, 1, 1, maxAniso);
    configureTex(aoMap, false, 1, 1, maxAniso);
    aoMap.channel = 0;
    return { map, roughnessMap, normalMap, aoMap };
  };

  const [
    scannedAsphalt,
    scannedStucco,
    scannedConcrete,
    scannedCliff,
    scannedWood,
    scannedFleece,
    scannedDenim,
    scannedCorrugated,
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
  ] = await Promise.all([
    loadScannedPBR('asphalt_04', 'asphalt_04', '2k', 2.5, 55, '1k'),
    loadScannedPBR('white_stucco_02', 'white_stucco_02', '2k', 2, 2, '1k'),
    loadScannedPBR('concrete_floor_worn_001', 'concrete_floor_worn_001', '2k', 1, 74),
    loadScannedPBR('cliff_side', 'cliff_side', '2k', 14, 11),
    loadScannedPBR('rough_wood', 'rough_wood', '2k', 1, 1.5),
    loadScannedPBR('polar_fleece', 'polar_fleece', '1k', 2.5, 2.5),
    loadScannedPBR('denim_fabric_04', 'denim_fabric_04', '1k', 2.5, 2.5),
    loadCorrugated(),
    loadRGBESafe('assets/victoria_sunset_2k.hdr'),
    loadGLTFSafe('assets/models/metal_trash_can/metal_trash_can_1k.gltf'),
    loadGLTFSafe('assets/models/trashbag/trashbag_1k.gltf'),
    loadGLTFSafe('assets/models/plastic_crate_02/plastic_crate_02_1k.gltf'),
    loadGLTFSafe('assets/models/wooden_crate_02/wooden_crate_02_1k.gltf'),
    loadGLTFSafe('assets/models/potted_plant_04/potted_plant_04_1k.gltf'),
    loadGLTFSafe('assets/models/calathea_orbifolia_01/calathea_orbifolia_01_1k.gltf'),
    loadGLTFSafe('assets/models/planter_pot_clay/planter_pot_clay_1k.gltf'),
    loadGLTFSafe('assets/models/utility_box_01/utility_box_01_1k.gltf'),
    loadGLTFSafe('assets/models/power_box_01/power_box_01_1k.gltf'),
    loadGLTFSafe('assets/models/water_manhole_cover/water_manhole_cover_1k.gltf'),
  ]);

  isDone = true;
  emitStatus();

  if (
    failedSet.size > 0 ||
    !scannedAsphalt ||
    !scannedStucco ||
    !scannedConcrete ||
    !scannedCliff ||
    !scannedWood ||
    !scannedFleece ||
    !scannedDenim ||
    !scannedCorrugated ||
    !hdrEnvTex ||
    !gltfTrashCan ||
    !gltfTrashbag ||
    !gltfPlasticCrate ||
    !gltfWoodenCrate ||
    !gltfPottedPlant04 ||
    !gltfCalathea ||
    !gltfPlanterPot ||
    !gltfUtilityBox ||
    !gltfPowerBox ||
    !gltfManholeCover
  ) {
    throw new Error(
      `Failed to load ${failedSet.size} asset(s): ${Array.from(failedSet).join(', ')}`,
    );
  }

  return {
    scannedAsphalt,
    scannedStucco,
    scannedConcrete,
    scannedCliff,
    scannedWood,
    scannedFleece,
    scannedDenim,
    scannedCorrugated,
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
    maxAniso,
  };
}
