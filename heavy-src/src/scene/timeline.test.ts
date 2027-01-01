import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VerletCloth,
  buildClothConstraints,
  clampTime,
  getSkaterState,
  mulberry32,
  roadY,
  smoothstep,
  HILL_Z_END,
  SLOPE,
} from './timeline';

test('clampTime clamps strictly to [0, 16] and guards NaN', () => {
  assert.equal(clampTime(-3), 0);
  assert.equal(clampTime(0), 0);
  assert.equal(clampTime(6), 6);
  assert.equal(clampTime(25), 16);
  assert.equal(clampTime(Number.NaN), 0);
});

test('roadY follows exact Bo-Kaap slope down to HILL_Z_END then flattens', () => {
  assert.equal(roadY(0), 0);
  assert.equal(roadY(-100), -100 * SLOPE);
  assert.equal(roadY(HILL_Z_END), HILL_Z_END * SLOPE);
  assert.equal(roadY(HILL_Z_END - 50), HILL_Z_END * SLOPE);
});

test('smoothstep produces expected boundary and midpoint values', () => {
  assert.equal(smoothstep(0, 1, -1), 0);
  assert.equal(smoothstep(0, 1, 0), 0);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.equal(smoothstep(0, 1, 1), 1);
  assert.equal(smoothstep(0, 1, 2), 1);
});

test('mulberry32 produces identical sequence for the same seed', () => {
  const a = mulberry32(2026);
  const b = mulberry32(2026);
  for (let i = 0; i < 10; i++) {
    assert.equal(a(), b());
  }
});

test('getSkaterState is strictly deterministic and progresses downhill', () => {
  const s0 = getSkaterState(0);
  const s6a = getSkaterState(6);
  const s6b = getSkaterState(6);
  const s15 = getSkaterState(15);

  assert.equal(s0.z, 8.0);
  assert.deepEqual(s6a, s6b);
  assert.ok(s6a.z < s0.z);
  assert.ok(s15.z < s6a.z);
  assert.equal(s6a.y, roadY(s6a.z));
});

test('VerletCloth pre-roll jump yields bit-identical state for same t', () => {
  const cols = 4;
  const rows = 4;
  const rest = new Float32Array(cols * rows * 3);
  const pinned = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      rest[idx * 3] = c * 0.1;
      rest[idx * 3 + 1] = -r * 0.1;
      rest[idx * 3 + 2] = 0;
      if (r === 0) pinned[idx] = 1;
    }
  }
  const constraints = buildClothConstraints(cols, rows, rest, false);
  const cloth = new VerletCloth(rest, pinned, constraints, 0.96);

  const stepFn = (c: VerletCloth, simT: number) => {
    c.step(() => [Math.sin(simT * 5.0) * 3.0, -9.8, Math.cos(simT * 3.0) * 2.0], null, 4);
  };

  cloth.syncToTime(6.0, 1.4, stepFn);
  const firstPass = new Float32Array(cloth.pos);

  // Jump elsewhere then back to t=6.0
  cloth.syncToTime(12.0, 1.4, stepFn);
  cloth.syncToTime(6.0, 1.4, stepFn);
  const secondPass = new Float32Array(cloth.pos);

  assert.deepEqual(secondPass, firstPass);
});
