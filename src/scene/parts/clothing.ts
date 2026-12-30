import { blend, carve, ellipsoid, type Field, mirrored, smoothstep, taper } from "../sculpt/fields";
import type { Anatomy, Weigh } from "./anatomy";
import { type BuildContext, definePart, type Piece, type Sculpt } from "./types";

const TRIM = 0.007;
const LEG_TOP = 0.78;
const WAIST = 0.92;

type ShirtParams = {
  sleeve: string;
  hem: number;
  thickness: number;
  collar: boolean;
  cuffs: boolean;
  hood: boolean;
};

const SLEEVE_END: Record<string, number> = { short: -0.09, long: 0.205 };

function shirtField(anatomy: Anatomy, { sleeve, hem, thickness }: ShirtParams, puff: number): Field {
  const { shape, torso, downForearm } = anatomy;
  const { build: b, chestWidth, shoulder, elbow, wrist } = shape;
  const offset = thickness + puff;
  const belly = ellipsoid([0, 0.93, 0], [0.142 * b, 0.16, 0.112 * b]);
  const upper = mirrored(taper(shoulder, elbow, 0.062 * b, 0.054 * b));
  const lower = mirrored(taper(elbow, wrist, 0.054 * b, 0.048 * b));
  const end = SLEEVE_END[sleeve];

  return (x, y, z) => {
    let d = blend(torso(x, y, z), belly(x, y, z), 0.05) - offset;
    if (end === undefined) d = carve(d, Math.min(Math.abs(x) - 0.128 * chestWidth, y - 1.09), 0.015);
    else d = blend(d, carve(blend(upper(x, y, z), lower(x, y, z), 0.03) - offset, downForearm(x, y, z) - end, 0.012), 0.045);
    d = carve(d, hem - y, 0.014);
    return carve(d, y - (sleeve === "none" ? 1.285 : 1.315), 0.014);
  };
}

function buildShirt({ anatomy }: BuildContext, params: ShirtParams): Sculpt {
  const { shape, downForearm, followBody } = anatomy;
  const shirt = shirtField(anatomy, params, 0);
  const raised = shirtField(anatomy, params, TRIM);
  const pieces: Piece[] = [{ shade: "base", field: shirt, weigh: followBody }];
  const trim = (field: Field): void => void pieces.push({ shade: "detail", field, weigh: followBody, grain: 0.75 });

  trim((x, y, z) => Math.max(raised(x, y, z), y - params.hem - 0.035));
  if (params.sleeve !== "none") {
    const end = SLEEVE_END[params.sleeve];
    const width = params.cuffs ? 0.05 : 0.025;
    trim((x, y, z) => Math.max(raised(x, y, z), end - width - downForearm(x, y, z), 0.12 - Math.abs(x)));
  }
  const collarY = params.sleeve === "none" ? 1.272 : 1.292;
  const collarRadius = params.sleeve === "none" ? 0.086 : 0.074;
  const rise = params.collar ? 0.05 : 0;
  trim((x, y, z) => {
    const away = y - collarY + 0.1 * z;
    const along = away - Math.min(rise, Math.max(0, away));
    return Math.hypot(Math.hypot(x, z + 0.006) - collarRadius, along) - 0.019;
  });
  if (params.collar) {
    trim((x, y, z) => Math.max(raised(x, y, z), Math.abs(x) - 0.014, -z));
  }

  if (params.hood) {
    const back = -0.112 * shape.build - params.thickness;
    const bag = ellipsoid([0, 1.275, back + 0.01], [0.135, 0.095, 0.07]);
    const rim = ellipsoid([0, 1.33, back + 0.03], [0.115, 0.04, 0.06]);
    pieces.push({ shade: "base", field: (x, y, z) => blend(bag(x, y, z), rim(x, y, z), 0.04), weigh: () => ({ chest: 1 }) });
    const pocket = shirtField(anatomy, params, 0.012);
    trim((x, y, z) => Math.max(pocket(x, y, z), Math.abs(x) + 0.35 * (y - 0.9) - 0.1, Math.abs(y - 0.93) - 0.045, -z));
  }
  return { pieces };
}

type TrouserParams = {
  legLength: number;
  turnUps: boolean;
};

function buildTrousers({ anatomy }: BuildContext, { legLength, turnUps }: TrouserParams): Sculpt {
  const { shape, torso, followBody } = anatomy;
  const { build: b, hip, knee, ankle } = shape;
  const thigh = mirrored(taper(hip, knee, 0.092 * b, 0.072 * b));
  const shin = mirrored(taper(knee, [ankle[0], 0.06, -0.012], 0.072 * b, 0.064 * b));
  const end = LEG_TOP * (1 - legLength);
  const legs = (offset: number): Field => (x, y, z) => {
    let d = blend(torso(x, y, z), blend(thigh(x, y, z), shin(x, y, z), 0.03), 0.03) - offset;
    d = carve(d, Math.min(0.009 - Math.abs(x), 0.7 - y), 0.012);
    d = carve(d, y - WAIST, 0.01);
    return carve(d, end - y, 0.012);
  };
  const pieces: Piece[] = [{ shade: "base", field: legs(0.014), weigh: followBody }];
  if (turnUps) {
    const raised = legs(0.014 + TRIM);
    pieces.push({ shade: "detail", field: (x, y, z) => Math.max(raised(x, y, z), y - end - 0.035), weigh: followBody, grain: 0.75 });
  }
  return { pieces };
}

type SkirtParams = {
  length: number;
  flare: number;
};

const PLEATS = 9;

function buildSkirt({ anatomy }: BuildContext, { length, flare }: SkirtParams): Sculpt {
  const { build: b, hipWidth } = anatomy.shape;
  const hem = LEG_TOP * (1 - length);
  const drop = WAIST - hem;
  const waistWidth = 0.145 * b;
  const hipHalf = Math.max(0.19 * hipWidth, 0.17 * b);
  const cloth: Field = (x, y, z) => {
    const fall = Math.min(1, Math.max(0, (WAIST - y) / drop));
    const overHips = smoothstep(WAIST, LEG_TOP, y);
    const pleat = 1 + 0.045 * fall * Math.cos(PLEATS * Math.atan2(z, x));
    const width = (waistWidth + (hipHalf - waistWidth) * overHips + flare * fall) * pleat;
    const depth = width * 0.86;
    const d = (Math.hypot(x / width, z / depth) - 1) * depth;
    return carve(carve(d, y - WAIST, 0.012), hem - y, 0.014);
  };
  const weigh: Weigh = (x, y) => {
    const free = 0.85 * smoothstep(0.88, 0.6, y);
    const left = smoothstep(-0.16, 0.16, x);
    const trailing = 0.3 * smoothstep(0.45, 0.15, y);
    return {
      hips: 1 - free,
      thighLeft: free * left * (1 - trailing),
      shinLeft: free * left * trailing,
      thighRight: free * (1 - left) * (1 - trailing),
      shinRight: free * (1 - left) * trailing,
    };
  };
  return {
    pieces: [
      { shade: "base", field: cloth, weigh },
      { shade: "detail", field: (x, y, z) => Math.max(cloth(x, y, z) - TRIM, y - hem - 0.03), weigh, grain: 0.75 },
    ],
    covers: (x, y, z) => Math.max(cloth(x, y, z), hem + 0.12 - y),
  };
}

type ShoeParams = {
  shaft: number;
};

function buildShoes({ anatomy }: BuildContext, { shaft }: ShoeParams): Sculpt {
  const { ankle, knee, build: b } = anatomy.shape;
  const x0 = ankle[0];
  const top = 0.125 + shaft * (knee[1] - 0.125);
  const vamp = mirrored(taper([x0, 0.062, -0.03], [x0 + 0.012, 0.05, 0.125], 0.06, 0.055));
  const collar = mirrored(taper([x0, 0.07, -0.018], [x0, top, shaft > 0 ? -0.007 : -0.016], 0.054, shaft > 0 ? 0.064 * b : 0.052));
  const sole = mirrored(taper([x0, 0.03, -0.03], [x0 + 0.012, 0.03, 0.128], 0.067, 0.063));
  const weigh: Weigh = (x, y) => {
    const shin = shaft > 0 ? smoothstep(0.1, 0.19, y) : 0;
    return x > 0 ? { footLeft: 1 - shin, shinLeft: shin } : { footRight: 1 - shin, shinRight: shin };
  };
  const upper: Field = (x, y, z) =>
    carve(carve(blend(vamp(x, y, z), collar(x, y, z), 0.03), 0.022 - y, 0.01), y - top - 0.02, 0.012);
  const pieces: Piece[] = [
    { shade: "upper", field: upper, weigh },
    { shade: "light", field: (x, y, z) => carve(carve(sole(x, y, z), -y, 0.008), y - 0.034, 0.008), weigh, grain: 0.75 },
  ];
  if (shaft > 0) {
    pieces.push({ shade: "detail", field: (x, y, z) => Math.max(upper(x, y, z) - TRIM, top - 0.015 - y), weigh, grain: 0.75 });
  }
  return { pieces };
}

export const CLOTHING_PARTS = [
  definePart({
    category: "top",
    kind: "shirt",
    defaults: { sleeve: "short", hem: 0.835, thickness: 0.022, collar: false, cuffs: false, hood: false },
    build: buildShirt,
  }),
  definePart({ category: "bottom", kind: "trousers", defaults: { legLength: 0.89, turnUps: false }, build: buildTrousers }),
  definePart({ category: "bottom", kind: "skirt", defaults: { length: 0.42, flare: 0.075 }, build: buildSkirt }),
  definePart({ category: "shoes", kind: "shoes", defaults: { shaft: 0 }, build: buildShoes }),
];
