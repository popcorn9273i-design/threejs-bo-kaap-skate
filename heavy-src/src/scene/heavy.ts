import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ROAD_W, SLOPE_ANGLE, roadY, type SkaterState } from './timeline';

// Heavy branch: real CC0 models, no preview draw-call/triangle budget.
// Assets live in public/heavy/ (see ASSETS.md). Loaded relative to BASE_URL
// so the same build works locally and on Colab.
export interface HeavyAssets {
  skater: THREE.Group;
  sedan: THREE.Group;
  minibus: THREE.Group;
}

function prep(root: THREE.Object3D, envIntensity = 0.85): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        if ('envMapIntensity' in std) std.envMapIntensity = envIntensity;
      }
    }
  });
}

export async function loadHeavyAssets(): Promise<HeavyAssets> {
  const loader = new GLTFLoader();
  const base = `${import.meta.env.BASE_URL}heavy/`;
  const [skater, sedan, minibus] = await Promise.all([
    loader.loadAsync(`${base}skater.glb`),
    loader.loadAsync(`${base}burgundy-sedan-car.glb`),
    loader.loadAsync(`${base}passenger-minibus.glb`),
  ]);
  prep(skater.scene, 0.55);
  prep(sedan.scene, 1.15);
  prep(minibus.scene, 1.15);
  return { skater: skater.scene, sedan: sedan.scene, minibus: minibus.scene };
}

// Same parking spots as the procedural vehicles in vehicles.ts.
const SEDAN_SPOTS: Array<[number, number]> = [
  [-1, -18],
  [-1, -56],
  [1, -84],
  [-1, -108],
  [1, -124],
];
const MINIBUS_SPOT: [number, number] = [1, -64];

function placeVehicle(
  scene: THREE.Scene,
  model: THREE.Group,
  side: number,
  zPos: number,
  targetLength: number,
  xInset: number,
): void {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const scale = targetLength / size.z;
  const anchor = new THREE.Group();
  anchor.position.set(side * (ROAD_W * 0.5 - xInset), roadY(zPos), zPos);
  anchor.rotation.x = -SLOPE_ANGLE;
  const holder = new THREE.Group();
  holder.scale.setScalar(scale);
  // GLB origin is at bbox center; lift so wheels sit on the road plane.
  holder.position.y = -box.min.y * scale;
  if (side === -1) holder.rotation.y = Math.PI;
  holder.add(model);
  anchor.add(holder);
  scene.add(anchor);
}

export function installHeavyVehicles(scene: THREE.Scene, heavy: HeavyAssets): void {
  // Hide the merged procedural vehicles + their contact-AO layer.
  scene.traverse((o) => {
    if (o.name.startsWith('vehicles') && o.name.endsWith('Merged')) o.visible = false;
    if (o.name === 'vehiclesContactAOInstanced') o.visible = false;
  });
  for (const [side, z] of SEDAN_SPOTS) {
    placeVehicle(scene, heavy.sedan.clone(true), side, z, 4.5, 1.12);
  }
  placeVehicle(scene, heavy.minibus.clone(true), MINIBUS_SPOT[0], MINIBUS_SPOT[1], 6.2, 1.16);
}

export interface HeavySkaterHandle {
  update: (t: number, state: SkaterState) => void;
}

export function installHeavySkater(
  skaterRoot: THREE.Group,
  heavy: HeavyAssets,
): HeavySkaterHandle {
  // Hide the procedural rider (board, wheels, contact shadows stay).
  const rider = skaterRoot.getObjectByName('skaterRiderRig');
  if (rider) rider.visible = false;

  const holder = new THREE.Group();
  holder.name = 'heavySkater';
  // Deck top is ~0.12 above skaterRoot origin; the posed GLB feet sit at y~0.
  holder.position.set(0, 0.115, 0.0);
  holder.rotation.y = Math.PI;
  holder.add(heavy.skater);
  skaterRoot.add(holder);

  // Procedural life on the real rig: arm sway + spine/head micro-motion,
  // deterministic in t. Base pose quaternions are captured once.
  const bones = new Map<string, { bone: THREE.Bone; base: THREE.Quaternion }>();
  heavy.skater.traverse((o) => {
    const b = o as THREE.Bone;
    if (b.isBone && ['upperarm_l', 'upperarm_r', 'spine_02', 'head', 'pelvis'].includes(b.name)) {
      bones.set(b.name, { bone: b, base: b.quaternion.clone() });
    }
  });
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sway = (name: string, rx: number, ry: number, rz: number) => {
    const rec = bones.get(name);
    if (!rec) return;
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    rec.bone.quaternion.copy(rec.base).multiply(q);
  };

  return {
    update(t: number, state: SkaterState) {
      const balance = Math.sin(t * 1.32) * 0.10 * state.carveRamp;
      const push = t < 1.75 ? Math.sin((t / 1.75) * Math.PI) : 0;
      sway('upperarm_l', balance - push * 0.18, 0, Math.sin(t * 2.1) * 0.03);
      sway('upperarm_r', -balance + push * 0.22, 0, -Math.sin(t * 2.1) * 0.03);
      sway('spine_02', Math.sin(t * 3.4) * 0.012, state.roll * 0.18, state.roll * 0.12);
      sway('head', Math.sin(t * 2.6) * 0.015, -state.roll * 0.10, 0);
      holder.position.y = 0.115 + Math.sin(t * 7.5) * 0.006 * state.carveRamp;
      holder.rotation.z = state.roll * 0.22;
    },
  };
}
