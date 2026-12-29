import { describe, expect, it } from "vitest";
import { ellipsoid, taper, union } from "./fields";
import { meshField, type Surface } from "./mesher";

const ball = ellipsoid([0, 1, 0], [0.2, 0.2, 0.2]);

function edges({ indices }: Surface): Map<string, number> {
  const uses = new Map<string, number>();
  for (let at = 0; at < indices.length; at += 3) {
    for (let side = 0; side < 3; side++) {
      const key = `${indices[at + side]}>${indices[at + ((side + 1) % 3)]}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  return uses;
}

function volume({ positions, indices }: Surface): number {
  let total = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => positions.subarray(indices[at + corner] * 3, indices[at + corner] * 3 + 3));
    total += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return total / 6;
}

describe("meshField", () => {
  it("puts every vertex on the surface with an outward normal", () => {
    const { positions, normals } = meshField(ball, 0.02);
    expect(positions.length).toBeGreaterThan(300);
    for (let at = 0; at < positions.length; at += 3) {
      const out = [positions[at], positions[at + 1] - 1, positions[at + 2]];
      const radius = Math.hypot(...out);
      expect(Math.abs(radius - 0.2)).toBeLessThan(0.002);
      expect((out[0] * normals[at] + out[1] * normals[at + 1] + out[2] * normals[at + 2]) / radius).toBeGreaterThan(0.98);
    }
  });

  it("closes the surface with triangles facing outwards", () => {
    const surface = meshField(ball, 0.02);
    const uses = edges(surface);
    for (const [edge, count] of uses) {
      expect(count).toBe(1);
      expect(uses.has(edge.split(">").reverse().join(">"))).toBe(true);
    }
    expect(volume(surface)).toBeCloseTo((4 / 3) * Math.PI * 0.2 ** 3, 3);
  });

  it("finds separate small shapes while skipping empty space", () => {
    const beads = union(ball, taper([0.5, 0.3, 0], [0.5, 0.34, 0], 0.012, 0.012));
    const { positions } = meshField(beads, 0.01);
    expect(positions.some((value, at) => at % 3 === 0 && value > 0.48)).toBe(true);
  });
});
