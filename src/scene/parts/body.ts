import { DEFAULT_BODY_PARAMS } from "../rig";
import { blend, ellipsoid, type Field, mirrored, taper } from "../sculpt/fields";
import { followHead } from "./anatomy";
import { type BuildContext, definePart, type Sculpt } from "./types";

const eyes = mirrored(ellipsoid([0.076, 1.55, 0.182], [0.024, 0.04, 0.018]));
const brows = mirrored(taper([0.05, 1.63, 0.192], [0.104, 1.622, 0.172], 0.01, 0.008));

function buildHumanoid({ anatomy }: BuildContext): Sculpt {
  const { torso, arm, leg, hand, foot, skull, followBody } = anatomy;
  const neck = taper([0, 1.22, -0.012], [0, 1.42, 0], 0.066, 0.058);
  const ears = mirrored(ellipsoid([0.2, 1.52, -0.005], [0.03, 0.052, 0.038]));
  const nose = ellipsoid([0, 1.515, 0.196], [0.022, 0.024, 0.028]);
  const skin: Field = (x, y, z) => {
    let d = blend(torso(x, y, z), arm(x, y, z), 0.05);
    d = blend(d, leg(x, y, z), 0.035);
    d = blend(d, neck(x, y, z), 0.05);
    d = blend(d, hand(x, y, z), 0.02);
    d = blend(d, foot(x, y, z), 0.03);
    d = blend(d, skull(x, y, z), 0.03);
    d = blend(d, ears(x, y, z), 0.012);
    return blend(d, nose(x, y, z), 0.02);
  };
  return {
    pieces: [
      { shade: "base", field: skin, weigh: followBody },
      { shade: "dark", field: eyes, weigh: followHead, grain: 0.5 },
      { shade: "detail", field: brows, weigh: followHead, grain: 0.4 },
    ],
  };
}

export const BODY_PARTS = [
  definePart({ category: "body", kind: "humanoid", defaults: DEFAULT_BODY_PARAMS, build: buildHumanoid }),
];
