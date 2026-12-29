import type { Random } from "../../core/random";
import { blend, carve, disc, ellipsoid, type Field, mirrored, pitched, taper, union, type Vec3 } from "../sculpt/fields";
import { followHead, HEAD_CENTRE } from "./anatomy";
import { type BuildContext, definePart, type Piece, type Sculpt } from "./types";

type Lock = readonly [start: Vec3, end: Vec3, startRadius: number, endRadius: number];

const SWEPT_FRINGE: readonly Lock[] = [
  [[0.07, 1.765, 0.1], [-0.075, 1.69, 0.19], 0.052, 0.03],
  [[0.06, 1.78, 0.08], [-0.165, 1.66, 0.115], 0.055, 0.026],
  [[0.08, 1.76, 0.1], [0.155, 1.665, 0.135], 0.046, 0.024],
  [[0.02, 1.79, -0.02], [-0.03, 1.815, -0.09], 0.045, 0.02],
];

const STRAIGHT_FRINGE: readonly Lock[] = [-0.12, -0.06, 0, 0.06, 0.12].map((x): Lock => {
  const forward = Math.sqrt(0.222 ** 2 - x ** 2);
  return [[x * 0.8, 1.75, forward * 0.6], [x * 1.05, 1.655, forward * 0.93], 0.04, 0.03];
});

interface CapOptions {
  radii: Vec3;
  nape: number;
  ears: boolean;
  locks: readonly Lock[];
}

const FACE = ellipsoid([0, 1.47, 0.25], [0.185, 0.185, 0.225]);
const EARS = mirrored(ellipsoid([0.215, 1.5, 0.005], [0.075, 0.095, 0.07]));

function hairCap({ radii, nape, ears, locks }: CapOptions): Field {
  const cap = ellipsoid([0, 1.58, -0.012], radii);
  const strands = locks.map(([start, end, r0, r1]) => taper(start, end, r0, r1));
  return (x, y, z) => {
    let d = carve(cap(x, y, z), -FACE(x, y, z), 0.03);
    d = carve(d, nape + 0.25 * Math.max(z, 0) - y, 0.03);
    if (ears) d = carve(d, -EARS(x, y, z), 0.02);
    for (const strand of strands) d = blend(d, strand(x, y, z), 0.022);
    return d;
  };
}

const CROP: CapOptions = { radii: [0.222, 0.226, 0.218], nape: 1.425, ears: true, locks: SWEPT_FRINGE };

function hair(field: Field): Sculpt {
  return { pieces: [{ shade: "base", field, weigh: followHead }] };
}

type CropParams = { buzzed: boolean };

function buildCrop(_: BuildContext, { buzzed }: CropParams): Sculpt {
  return hair(hairCap(buzzed ? { ...CROP, radii: [0.203, 0.216, 0.206], nape: 1.455, locks: [] } : CROP));
}

const BOB_SIDE = mirrored(taper([0.185, 1.6, -0.01], [0.192, 1.42, 0.025], 0.052, 0.046));

function bobField(): Field {
  const cap = hairCap({ ...CROP, nape: 1.39, ears: false, locks: STRAIGHT_FRINGE });
  const back = ellipsoid([0, 1.47, -0.09], [0.2, 0.13, 0.13]);
  return (x, y, z) => carve(blend(blend(cap(x, y, z), BOB_SIDE(x, y, z), 0.04), back(x, y, z), 0.05), 1.375 - y, 0.025);
}

function buildBob(): Sculpt {
  return hair(bobField());
}

type LongParams = { length: number };

function buildLong(_: BuildContext, { length }: LongParams): Sculpt {
  const cap = hairCap({ ...CROP, nape: 1.39, ears: false, locks: SWEPT_FRINGE });
  const end = 1.45 - length;
  const fall = ellipsoid([0, 1.42, -0.16], [0.18, 1.42 - end, 0.075]);
  return hair((x, y, z) => blend(blend(cap(x, y, z), BOB_SIDE(x, y, z), 0.04), fall(x, y, z), 0.06));
}

type SpikyParams = { spikes: number; spikeLength: number };

function spikes(random: Random, { spikes: count, spikeLength }: SpikyParams): Lock[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, index): Lock => {
    const theta = Math.acos(1 - (0.62 * (index + 0.5)) / count);
    const phi = index * golden + random() * 0.6;
    const out: Vec3 = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
    const reach = 0.2 + spikeLength * (0.75 + random() * 0.5);
    return [
      [out[0] * 0.15, 1.6 + out[1] * 0.15, out[2] * 0.15],
      [out[0] * reach * 0.9, 1.63 + out[1] * reach, out[2] * reach * 0.9 - 0.03],
      0.08,
      0.014,
    ];
  });
}

function buildSpiky({ random }: BuildContext, params: SpikyParams): Sculpt {
  return hair(hairCap({ ...CROP, locks: spikes(random, params) }));
}

type BunParams = { size: number };

function buildBun(_: BuildContext, { size }: BunParams): Sculpt {
  const cap = hairCap({ ...CROP, radii: [0.211, 0.218, 0.211], locks: [] });
  const bun = ellipsoid([0, 1.8, -0.13], [size, size * 0.92, size]);
  return {
    pieces: [
      { shade: "base", field: (x, y, z) => blend(cap(x, y, z), bun(x, y, z), 0.02), weigh: followHead },
      { shade: "detail", field: taper([-0.035, 1.752, -0.1], [0.035, 1.752, -0.1], 0.042, 0.042), weigh: followHead, grain: 0.75 },
    ],
  };
}

type AfroParams = { size: number };

function buildAfro(_: BuildContext, { size }: AfroParams): Sculpt {
  const puff = ellipsoid([0, 1.625, -0.035], [size, size * 0.94, size * 0.95]);
  return hair((x, y, z) => {
    const curls = 0.008 * Math.sin(38 * x) * Math.sin(38 * y) * Math.sin(38 * z);
    return carve(carve(puff(x, y, z) + curls, -FACE(x, y, z), 0.04), 1.42 - y, 0.05);
  });
}

function hat(...pieces: readonly Omit<Piece, "weigh">[]): Sculpt {
  return { pieces: pieces.map((piece) => ({ ...piece, weigh: followHead })) };
}

function buildBaseballCap(): Sculpt {
  const dome = ellipsoid([0, 1.62, -0.012], [0.24, 0.215, 0.24]);
  const crown = pitched((x, y, z) => carve(dome(x, y, z), 1.655 - y, 0.012), HEAD_CENTRE, -0.12);
  const peak = ellipsoid([0, 1.665, 0.27], [0.165, 0.02, 0.135]);
  const button = ellipsoid([0, 1.835, -0.035], [0.025, 0.016, 0.025]);
  return hat({ shade: "base", field: crown }, { shade: "detail", field: union(pitched(peak, [0, 1.665, 0.2], 0.1), button), grain: 0.75 });
}

function buildBeanie(): Sculpt {
  const dome = ellipsoid([0, 1.625, -0.012], [0.238, 0.245, 0.236]);
  const shell = (offset: number, from: number, to: number): Field =>
    pitched((x, y, z) => carve(carve(dome(x, y, z) - offset, from - y, 0.012), y - to, 0.012), HEAD_CENTRE, -0.16);
  return hat(
    { shade: "base", field: shell(0, 1.66, 3) },
    { shade: "detail", field: shell(0.014, 1.64, 1.7), grain: 0.75 },
    { shade: "detail", field: ellipsoid([0, 1.895, -0.055], [0.052, 0.05, 0.052]) },
  );
}

type BrimmedParams = { crownHeight: number; crownRadius: number; brimRadius: number; droop: number };

function buildBrimmed(_: BuildContext, { crownHeight, crownRadius, brimRadius, droop }: BrimmedParams): Sculpt {
  const base = 1.7;
  const tilt = (field: Field): Field => pitched(field, HEAD_CENTRE, -0.16);
  const rounding = droop > 0 ? 0.09 : 0.025;
  const crownAt = (extra: number): Field => (x, y, z) => {
    const side = Math.hypot(x, z + 0.01) - (crownRadius + extra);
    const cap = Math.abs(y - base - crownHeight / 2 + 0.02) - crownHeight / 2 - 0.02;
    return carve(side, cap, rounding);
  };
  const flat = disc([0, base, -0.01], brimRadius, 0.014);
  const brim: Field = (x, y, z) => flat(x, y + droop * Math.max(0, Math.hypot(x, z) - crownRadius) ** 2, z);
  const ribbon = crownAt(0.008);
  return hat(
    { shade: "base", field: tilt(crownAt(0)) },
    { shade: "base", field: tilt(brim), grain: 0.75 },
    { shade: "detail", field: tilt((x, y, z) => Math.max(ribbon(x, y, z), Math.abs(y - base - 0.035) - 0.024)), grain: 0.75 },
  );
}

export const HEADWEAR_PARTS = [
  definePart({ category: "hair", kind: "crop", defaults: { buzzed: false }, build: buildCrop }),
  definePart({ category: "hair", kind: "bob", defaults: {}, build: buildBob }),
  definePart({ category: "hair", kind: "long", defaults: { length: 0.42 }, build: buildLong }),
  definePart({ category: "hair", kind: "spiky", defaults: { spikes: 10, spikeLength: 0.12 }, build: buildSpiky }),
  definePart({ category: "hair", kind: "bun", defaults: { size: 0.085 }, build: buildBun }),
  definePart({ category: "hair", kind: "afro", defaults: { size: 0.29 }, build: buildAfro }),
  definePart({ category: "hat", kind: "baseball-cap", defaults: {}, build: buildBaseballCap }),
  definePart({ category: "hat", kind: "beanie", defaults: {}, build: buildBeanie }),
  definePart({
    category: "hat",
    kind: "brimmed",
    defaults: { crownHeight: 0.15, crownRadius: 0.225, brimRadius: 0.37, droop: 1.2 },
    build: buildBrimmed,
  }),
];
