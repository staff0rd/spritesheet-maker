import type { BodyShape, BoneName } from "../rig";
import { along, blend, ellipsoid, type Field, mirrored, smoothstep, taper, union } from "../sculpt/fields";

type Weights = Partial<Record<BoneName, number>>;
export type Weigh = (x: number, y: number, z: number) => Weights;

export const HEAD_CENTRE = [0, 1.565, 0.005] as const;

export interface Anatomy {
  shape: BodyShape;
  torso: Field;
  arm: Field;
  hand: Field;
  leg: Field;
  foot: Field;
  skull: Field;
  /** Distance past the elbow towards the wrist, on either arm. */
  downForearm: Field;
  /** Weights for anything that follows the body underneath it. */
  followBody: Weigh;
}

export const followHead: Weigh = () => ({ head: 1 });

function combine(k: number, ...fields: readonly Field[]): Field {
  return (x, y, z) => {
    let distance = fields[0](x, y, z);
    for (let index = 1; index < fields.length; index++) distance = blend(distance, fields[index](x, y, z), k);
    return distance;
  };
}

export function createAnatomy(shape: BodyShape): Anatomy {
  const { build: b, chestWidth: chest, hipWidth: hips, shoulder, elbow, wrist, hip, knee, ankle } = shape;

  const trunk = combine(
    0.08,
    ellipsoid([0, 0.815, -0.012], [0.152 * hips, 0.115, 0.118 * b]),
    ellipsoid([0, 0.95, 0], [0.125 * b, 0.13, 0.098 * b]),
    ellipsoid([0, 1.11, 0], [0.155 * chest, 0.155, 0.112 * b]),
  );
  const yoke = mirrored(taper([0, 1.225, -0.005], [0.13 * chest, 1.205, -0.005], 0.062, 0.058));
  const torso: Field = (x, y, z) => blend(trunk(x, y, z), yoke(x, y, z), 0.07);

  const arm = mirrored(combine(0.02, taper(shoulder, elbow, 0.06 * b, 0.046 * b), taper(elbow, wrist, 0.048 * b, 0.036 * b)));
  const [wx, wy, wz] = wrist;
  const hand = mirrored(
    combine(
      0.02,
      taper([wx + 0.012, wy - 0.025, wz + 0.004], [wx + 0.035, wy - 0.085, wz + 0.015], 0.04, 0.036),
      taper([wx, wy - 0.035, wz + 0.03], [wx - 0.002, wy - 0.07, wz + 0.058], 0.018, 0.016),
    ),
  );
  const leg = mirrored(
    combine(
      0.03,
      taper(hip, knee, 0.088 * b, 0.06 * b),
      taper(knee, ankle, 0.056 * b, 0.042 * b),
      ellipsoid([ankle[0], 0.33, -0.022], [0.054 * b, 0.11, 0.056 * b]),
    ),
  );
  const foot = mirrored(taper([ankle[0], 0.048, -0.028], [ankle[0] + 0.01, 0.04, 0.115], 0.045, 0.043));
  const skull = combine(0.09, ellipsoid(HEAD_CENTRE, [0.19, 0.205, 0.192]), ellipsoid([0, 1.465, 0.045], [0.135, 0.105, 0.13]));

  const legs = union(leg, foot);
  const arms = union(arm, hand);
  const downForearm = mirrored(along(elbow, wrist));

  const followBody: Weigh = (x, y, z) => {
    const toTorso = torso(x, y, z);
    const toLegs = legs(x, y, z);
    const armShare = smoothstep(-0.035, 0.035, Math.min(toTorso, toLegs) - arms(x, y, z)) * smoothstep(1.34, 1.28, y);
    const hipShare = smoothstep(-0.045, 0.045, toTorso - toLegs) * smoothstep(0.9, 0.78, y);
    const legShare = Math.max(hipShare, smoothstep(0.7, 0.64, y)) * (1 - armShare);
    const trunkShare = Math.max(0, 1 - armShare - legShare);
    const left = smoothstep(-0.015, 0.015, x);
    const lowerArm = smoothstep(-0.045, 0.045, downForearm(x, y, z));
    const lowerLeg = smoothstep(knee[1] + 0.045, knee[1] - 0.045, y);
    const inFoot = smoothstep(0.125, 0.075, y);
    const aboveSpine = smoothstep(0.86, 0.98, y);
    const aboveChest = smoothstep(0.99, 1.11, y);
    const inHead = smoothstep(1.3, 1.38, y);
    return {
      hips: trunkShare * (1 - aboveSpine),
      spine: trunkShare * aboveSpine * (1 - aboveChest),
      chest: trunkShare * aboveChest * (1 - inHead),
      head: trunkShare * inHead,
      upperArmLeft: armShare * left * (1 - lowerArm),
      forearmLeft: armShare * left * lowerArm,
      upperArmRight: armShare * (1 - left) * (1 - lowerArm),
      forearmRight: armShare * (1 - left) * lowerArm,
      thighLeft: legShare * left * (1 - lowerLeg),
      shinLeft: legShare * left * lowerLeg * (1 - inFoot),
      footLeft: legShare * left * lowerLeg * inFoot,
      thighRight: legShare * (1 - left) * (1 - lowerLeg),
      shinRight: legShare * (1 - left) * lowerLeg * (1 - inFoot),
      footRight: legShare * (1 - left) * lowerLeg * inFoot,
    };
  };

  return {
    shape,
    torso,
    arm,
    hand,
    leg,
    foot,
    skull,
    downForearm,
    followBody,
  };
}
