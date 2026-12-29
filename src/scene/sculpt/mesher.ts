import type { Field } from "./fields";

export interface Surface {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

const LOW = [-0.72, -0.06, -0.5] as const;
const HIGH = [0.72, 2.2, 0.5] as const;
const BLOCK = 8;
// Field values only approximate distance, so blocks further than their half-diagonal still get some slack.
const BLOCK_REACH = BLOCK * Math.sqrt(3) * 0.5 * 1.4;

let samples = new Float32Array(0);
let cellVertices = new Int32Array(0);

/** Naive surface nets, sampling only the blocks that can contain the surface. */
export function meshField(field: Field, voxel: number): Surface {
  const blocks = LOW.map((low, axis) => Math.ceil((HIGH[axis] - low) / voxel / BLOCK));
  const [nx, ny, nz] = blocks.map((count) => count * BLOCK + 1);
  const strides = [1, nx, nx * ny];
  const total = nx * ny * nz;
  if (samples.length < total) {
    samples = new Float32Array(total);
    cellVertices = new Int32Array(total);
  }
  samples.fill(Number.NaN, 0, total);
  cellVertices.fill(-1, 0, total);

  const active: [number, number, number][] = [];
  const middle = (BLOCK / 2) * voxel;
  for (let bz = 0; bz < blocks[2]; bz++) {
    for (let by = 0; by < blocks[1]; by++) {
      for (let bx = 0; bx < blocks[0]; bx++) {
        const x = LOW[0] + bx * BLOCK * voxel + middle;
        const y = LOW[1] + by * BLOCK * voxel + middle;
        const z = LOW[2] + bz * BLOCK * voxel + middle;
        if (Math.abs(field(x, y, z)) < BLOCK_REACH * voxel) active.push([bx * BLOCK, by * BLOCK, bz * BLOCK]);
      }
    }
  }

  for (const [x0, y0, z0] of active) {
    for (let k = z0; k <= z0 + BLOCK; k++) {
      for (let j = y0; j <= y0 + BLOCK; j++) {
        for (let i = x0; i <= x0 + BLOCK; i++) {
          const at = i + j * strides[1] + k * strides[2];
          if (Number.isNaN(samples[at])) samples[at] = field(LOW[0] + i * voxel, LOW[1] + j * voxel, LOW[2] + k * voxel);
        }
      }
    }
  }

  const positions: number[] = [];
  const cells: number[] = [];
  for (const [x0, y0, z0] of active) {
    for (let k = z0; k < z0 + BLOCK; k++) {
      for (let j = y0; j < y0 + BLOCK; j++) {
        for (let i = x0; i < x0 + BLOCK; i++) {
          const cell = i + j * strides[1] + k * strides[2];
          const crossing = cellCrossing(cell, strides);
          if (!crossing) continue;
          cellVertices[cell] = positions.length / 3;
          cells.push(cell);
          positions.push(
            LOW[0] + (i + crossing[0]) * voxel,
            LOW[1] + (j + crossing[1]) * voxel,
            LOW[2] + (k + crossing[2]) * voxel,
          );
        }
      }
    }
  }

  const indices: number[] = [];
  for (const cell of cells) {
    for (let axis = 0; axis < 3; axis++) {
      const inside = samples[cell] < 0;
      if (inside === samples[cell + strides[axis]] < 0) continue;
      const u = strides[(axis + 1) % 3];
      const v = strides[(axis + 2) % 3];
      const quad = [cell, cell - u, cell - u - v, cell - v].map((index) => cellVertices[index] ?? -1);
      if (quad.some((vertex) => vertex < 0)) continue;
      const [a, b, c, d] = inside ? quad : quad.reverse();
      indices.push(a, b, c, a, c, d);
    }
  }

  return { ...settle(field, positions, voxel), indices: Uint32Array.from(indices) };
}

function cellCrossing(cell: number, strides: readonly number[]): [number, number, number] | undefined {
  const corners: number[] = [];
  for (let corner = 0; corner < 8; corner++) {
    corners.push(samples[cell + (corner & 1) * strides[0] + ((corner >> 1) & 1) * strides[1] + (corner >> 2) * strides[2]]);
  }
  if (corners.every((value) => value < 0) || corners.every((value) => value >= 0)) return undefined;
  const sum: [number, number, number] = [0, 0, 0];
  let count = 0;
  for (let from = 0; from < 8; from++) {
    for (let axis = 0; axis < 3; axis++) {
      const to = from | (1 << axis);
      if (to === from || corners[from] < 0 === corners[to] < 0) continue;
      const t = corners[from] / (corners[from] - corners[to]);
      for (let other = 0; other < 3; other++) sum[other] += (from >> other) & 1;
      sum[axis] += t;
      count++;
    }
  }
  return [sum[0] / count, sum[1] / count, sum[2] / count];
}

function settle(field: Field, points: readonly number[], voxel: number): Pick<Surface, "positions" | "normals"> {
  const positions = Float32Array.from(points);
  const normals = new Float32Array(points.length);
  const step = voxel * 0.5;
  for (let index = 0; index < points.length; index += 3) {
    const x = points[index];
    const y = points[index + 1];
    const z = points[index + 2];
    const gx = field(x + step, y, z) - field(x - step, y, z);
    const gy = field(x, y + step, z) - field(x, y - step, z);
    const gz = field(x, y, z + step) - field(x, y, z - step);
    const length = Math.hypot(gx, gy, gz) || 1;
    const push = Math.max(-step, Math.min(step, field(x, y, z)));
    normals.set([gx / length, gy / length, gz / length], index);
    positions.set([x - (push * gx) / length, y - (push * gy) / length, z - (push * gz) / length], index);
  }
  return { positions, normals };
}
