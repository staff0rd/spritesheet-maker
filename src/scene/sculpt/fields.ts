export type Field = (x: number, y: number, z: number) => number;
export type Vec3 = readonly [x: number, y: number, z: number];

export function smoothstep(low: number, high: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

export function blend(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

export function carve(a: number, b: number, k = 0.01): number {
  return -blend(-a, -b, k);
}

export function ellipsoid([cx, cy, cz]: Vec3, [rx, ry, rz]: Vec3): Field {
  return (x, y, z) => {
    const px = (x - cx) / rx;
    const py = (y - cy) / ry;
    const pz = (z - cz) / rz;
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const gx = px / rx;
    const gy = py / ry;
    const gz = pz / rz;
    const k1 = Math.sqrt(gx * gx + gy * gy + gz * gz);
    return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
}

export function taper([ax, ay, az]: Vec3, [bx, by, bz]: Vec3, startRadius: number, endRadius: number): Field {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const px = x - ax;
    const py = y - ay;
    const pz = z - az;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / lengthSquared));
    const qx = px - t * dx;
    const qy = py - t * dy;
    const qz = pz - t * dz;
    return Math.sqrt(qx * qx + qy * qy + qz * qz) - (startRadius + (endRadius - startRadius) * t);
  };
}

export function along([ax, ay, az]: Vec3, [bx, by, bz]: Vec3): Field {
  const length = Math.hypot(bx - ax, by - ay, bz - az);
  const dx = (bx - ax) / length;
  const dy = (by - ay) / length;
  const dz = (bz - az) / length;
  return (x, y, z) => (x - ax) * dx + (y - ay) * dy + (z - az) * dz;
}

export function disc([cx, cy, cz]: Vec3, radius: number, halfThickness: number): Field {
  return (x, y, z) => {
    const outside = Math.max(0, Math.hypot(x - cx, z - cz) - radius + halfThickness);
    return Math.hypot(outside, y - cy) - halfThickness;
  };
}

export function mirrored(field: Field): Field {
  return (x, y, z) => field(Math.abs(x), y, z);
}

export function pitched(field: Field, [, cy, cz]: Vec3, angle: number): Field {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (x, y, z) => field(x, cy + (y - cy) * cos - (z - cz) * sin, cz + (y - cy) * sin + (z - cz) * cos);
}

export function union(...fields: readonly Field[]): Field {
  return (x, y, z) => {
    let nearest = Infinity;
    for (const field of fields) nearest = Math.min(nearest, field(x, y, z));
    return nearest;
  };
}
