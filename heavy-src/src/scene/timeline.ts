import * as THREE from 'three';

// -----------------------------------------------------------------------------
// Scene & Hill Constants (exact parity with original index.html)
// -----------------------------------------------------------------------------
export const LOOP_DURATION = 16.0;
export const DEFAULT_TIME = 6.0;

export const SLOPE = 0.165;
export const SLOPE_ANGLE = Math.atan(SLOPE);
export const ROAD_W = 10.4;
export const SIDEWALK_W = 2.6;
export const HILL_Z_START = 35;
export const HILL_Z_END = -185;
export const HILL_LEN = HILL_Z_START - HILL_Z_END; // 220m
export const HILL_SURFACE_LEN = Math.hypot(HILL_LEN, HILL_LEN * SLOPE);
export const HILL_MID_Z = (HILL_Z_START + HILL_Z_END) * 0.5; // -75

// Late-afternoon sun low on the right, casting long warm golden shadows across the hill
export const SUN_DIR = new THREE.Vector3(0.79, 0.22, -0.37).normalize();

export const CLOTH_DT = 1 / 60;

export function clampTime(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(LOOP_DURATION, t));
}

export function roadY(z: number): number {
  if (z >= HILL_Z_END) return z * SLOPE;
  return HILL_Z_END * SLOPE;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// -----------------------------------------------------------------------------
// Deterministic Seeded PRNG & Tileable 2D Value / FBM Noise
// -----------------------------------------------------------------------------
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(ix: number, iy: number, seed = 1337): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function tileableNoise2D(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed = 1337,
): number {
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const ix0 = ((Math.floor(x) % periodX) + periodX) % periodX;
  const iy0 = ((Math.floor(y) % periodY) + periodY) % periodY;
  const ix1 = (ix0 + 1) % periodX;
  const iy1 = (iy0 + 1) % periodY;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export function tileableFBM(
  u: number,
  v: number,
  baseFreq: number,
  octaves = 4,
  seed = 1337,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileableNoise2D(u * freq, v * freq, freq, freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// -----------------------------------------------------------------------------
// Analytical Skater Trajectory along Steep Bo-Kaap Hill
// -----------------------------------------------------------------------------
export interface SkaterState {
  z: number;
  x: number;
  y: number;
  speed: number;
  yaw: number;
  roll: number;
  carveRamp: number;
  dxDt: number;
}

export function getSkaterState(t: number): SkaterState {
  const pushAccel = smoothstep(0, 2.2, t);
  const baseSpeed = 4.2 + 5.6 * pushAccel + 1.8 * smoothstep(3.0, 12.0, t);
  const z =
    8.0 -
    (4.2 * t +
      5.6 * Math.max(0, t - 0.8) +
      1.2 * Math.max(0, t - 4.0) * smoothstep(4.0, 14.0, t));

  const carveRamp = smoothstep(1.8, 3.2, t);
  const carvePhase = (t - 2.0) * 1.32;
  const x = carveRamp * (Math.sin(carvePhase) * 1.75 + Math.sin(carvePhase * 0.52) * 0.45);
  const dxDt =
    carveRamp *
    (Math.cos(carvePhase) * 1.75 * 1.32 + Math.cos(carvePhase * 0.52) * 0.45 * 0.52 * 1.32);

  const yaw = -Math.atan2(dxDt, baseSpeed) * 0.85;
  const roll = -dxDt * 0.11;

  return { z, x, y: roadY(z), speed: baseSpeed, yaw, roll, carveRamp, dxDt };
}

// -----------------------------------------------------------------------------
// Deterministic Fixed-Timestep Verlet Cloth Solver (Zero External Physics)
// -----------------------------------------------------------------------------
export type ClothConstraint = [number, number, number, number]; // [i, j, restLen, stiffness]
export type ClothAccelFn = (i: number, x: number, y: number, z: number) => [number, number, number];
export type ClothColliderFn = (pos: Float32Array, p3: number, i: number) => void;

export class VerletCloth {
  count: number;
  rest: Float32Array;
  pos: Float32Array;
  prev: Float32Array;
  pinned: Uint8Array;
  constraints: ClothConstraint[];
  damping: number;
  lastSimTime: number | null;

  constructor(
    restFlat: Float32Array,
    pinnedMask: Uint8Array,
    constraints: ClothConstraint[],
    damping = 0.968,
  ) {
    this.count = restFlat.length / 3;
    this.rest = new Float32Array(restFlat);
    this.pos = new Float32Array(restFlat);
    this.prev = new Float32Array(restFlat);
    this.pinned = new Uint8Array(pinnedMask);
    this.constraints = constraints;
    this.damping = damping;
    this.lastSimTime = null;
  }

  reset(): void {
    this.pos.set(this.rest);
    this.prev.set(this.rest);
    this.lastSimTime = null;
  }

  step(accelFn: ClothAccelFn, colliderFn: ClothColliderFn | null = null, iters = 4): void {
    const dt2 = CLOTH_DT * CLOTH_DT;
    const damp = this.damping;
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      if (this.pinned[i]) {
        this.pos[i3] = this.rest[i3];
        this.pos[i3 + 1] = this.rest[i3 + 1];
        this.pos[i3 + 2] = this.rest[i3 + 2];
        this.prev[i3] = this.rest[i3];
        this.prev[i3 + 1] = this.rest[i3 + 1];
        this.prev[i3 + 2] = this.rest[i3 + 2];
        continue;
      }
      const x = this.pos[i3];
      const y = this.pos[i3 + 1];
      const z = this.pos[i3 + 2];
      const vx = (x - this.prev[i3]) * damp;
      const vy = (y - this.prev[i3 + 1]) * damp;
      const vz = (z - this.prev[i3 + 2]) * damp;
      this.prev[i3] = x;
      this.prev[i3 + 1] = y;
      this.prev[i3 + 2] = z;
      const [ax, ay, az] = accelFn(i, x, y, z);
      this.pos[i3] = x + vx + ax * dt2;
      this.pos[i3 + 1] = y + vy + ay * dt2;
      this.pos[i3 + 2] = z + vz + az * dt2;
    }

    for (let it = 0; it < iters; it++) {
      for (let c = 0; c < this.constraints.length; c++) {
        const [ia, ib, restLen, stiff] = this.constraints[c];
        const pa = this.pinned[ia];
        const pb = this.pinned[ib];
        if (pa && pb) continue;
        const a3 = ia * 3;
        const b3 = ib * 3;
        const dx = this.pos[b3] - this.pos[a3];
        const dy = this.pos[b3 + 1] - this.pos[a3 + 1];
        const dz = this.pos[b3 + 2] - this.pos[a3 + 2];
        const dist = Math.hypot(dx, dy, dz) || 1e-6;
        const diff = ((dist - restLen) / dist) * stiff;
        if (pa) {
          this.pos[b3] -= dx * diff;
          this.pos[b3 + 1] -= dy * diff;
          this.pos[b3 + 2] -= dz * diff;
        } else if (pb) {
          this.pos[a3] += dx * diff;
          this.pos[a3 + 1] += dy * diff;
          this.pos[a3 + 2] += dz * diff;
        } else {
          const h = diff * 0.5;
          this.pos[a3] += dx * h;
          this.pos[a3 + 1] += dy * h;
          this.pos[a3 + 2] += dz * h;
          this.pos[b3] -= dx * h;
          this.pos[b3 + 1] -= dy * h;
          this.pos[b3 + 2] -= dz * h;
        }
      }
      if (colliderFn) {
        for (let i = 0; i < this.count; i++) {
          if (!this.pinned[i]) colliderFn(this.pos, i * 3, i);
        }
      }
    }
  }

  // Deterministic sync: advances smoothly during playback or resets & pre-rolls on jump / __setTime
  syncToTime(t: number, preRollSec: number, stepAtTimeFn: (cloth: VerletCloth, simT: number) => void): void {
    if (this.lastSimTime !== null && t >= this.lastSimTime && t - this.lastSimTime <= 0.1) {
      let simT = this.lastSimTime;
      while (simT + CLOTH_DT <= t + 1e-6) {
        simT += CLOTH_DT;
        stepAtTimeFn(this, simT);
      }
      this.lastSimTime = simT;
      return;
    }
    this.reset();
    const nSteps = Math.max(1, Math.round(preRollSec / CLOTH_DT));
    const tStart = t - nSteps * CLOTH_DT;
    for (let s = 1; s <= nSteps; s++) {
      const simT = tStart + s * CLOTH_DT;
      stepAtTimeFn(this, simT);
    }
    this.lastSimTime = t;
  }
}

export function buildClothConstraints(
  cols: number,
  rows: number,
  restFlat: Float32Array,
  wrapCols = false,
): ClothConstraint[] {
  const constraints: ClothConstraint[] = [];
  const dist = (a: number, b: number) => {
    const a3 = a * 3;
    const b3 = b * 3;
    return Math.hypot(
      restFlat[b3] - restFlat[a3],
      restFlat[b3 + 1] - restFlat[a3 + 1],
      restFlat[b3 + 2] - restFlat[a3 + 2],
    );
  };
  const idx = (c: number, r: number) => r * cols + ((c + cols) % cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = idx(c, r);
      if (wrapCols || c + 1 < cols) {
        const j = idx(c + 1, r);
        constraints.push([i, j, dist(i, j), 0.92]);
      }
      if (r + 1 < rows) {
        const j = idx(c, r + 1);
        constraints.push([i, j, dist(i, j), 0.95]);
      }
      if ((wrapCols || c + 1 < cols) && r + 1 < rows) {
        const j1 = idx(c + 1, r + 1);
        constraints.push([i, j1, dist(i, j1), 0.65]);
        if (wrapCols || c - 1 >= 0) {
          const j2 = idx(c - 1, r + 1);
          constraints.push([i, j2, dist(i, j2), 0.65]);
        }
      }
      if (r + 2 < rows) {
        const jb = idx(c, r + 2);
        constraints.push([i, jb, dist(i, jb), 0.42]);
      }
    }
  }
  return constraints;
}
