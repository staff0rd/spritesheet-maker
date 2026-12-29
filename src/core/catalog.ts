import type { CategoryId, PartCatalog } from "./parts";

const FACING_CAMERA: readonly CategoryId[] = ["body", "shoes", "bottom", "hair", "top", "hat"];
const FACING_AWAY: readonly CategoryId[] = ["body", "shoes", "bottom", "top", "hair", "hat"];

export const PART_CATALOG: PartCatalog = {
  baseCategory: "body",
  categories: [
    {
      id: "body",
      tintGroup: "skin",
      optional: false,
      variants: [
        { id: "slim", kind: "humanoid", params: { height: 1.03, build: 0.88, shoulders: 0.94, hips: 1.1 } },
        { id: "average", kind: "humanoid", params: {} },
        { id: "broad", kind: "humanoid", params: { height: 0.97, build: 1.16, shoulders: 1.08, hips: 0.98 } },
      ],
    },
    {
      id: "hair",
      tintGroup: "hair",
      optional: true,
      variants: [
        { id: "buzz", kind: "crop", params: { buzzed: true } },
        { id: "short", kind: "crop", params: {} },
        { id: "bob", kind: "bob", params: {} },
        { id: "long", kind: "long", params: {} },
        { id: "spiky", kind: "spiky", params: {} },
        { id: "bun", kind: "bun", params: {} },
        { id: "afro", kind: "afro", params: {} },
      ],
    },
    {
      id: "top",
      tintGroup: "cloth",
      optional: false,
      variants: [
        { id: "tank", kind: "shirt", params: { sleeve: "none" } },
        { id: "tshirt", kind: "shirt", params: { sleeve: "short" } },
        { id: "longsleeve", kind: "shirt", params: { sleeve: "long" } },
        { id: "jacket", kind: "shirt", params: { sleeve: "long", hem: 0.8, thickness: 0.032, collar: true, cuffs: true } },
        { id: "hoodie", kind: "shirt", params: { sleeve: "long", hem: 0.81, thickness: 0.03, hood: true, cuffs: true } },
      ],
    },
    {
      id: "bottom",
      tintGroup: "cloth",
      optional: false,
      variants: [
        { id: "trousers", kind: "trousers", params: {} },
        { id: "shorts", kind: "trousers", params: { legLength: 0.36, turnUps: true } },
        { id: "capris", kind: "trousers", params: { legLength: 0.68, turnUps: true } },
        { id: "skirt", kind: "skirt", params: {} },
        { id: "longskirt", kind: "skirt", params: { length: 0.8, flare: 0.13 } },
      ],
    },
    {
      id: "shoes",
      tintGroup: "cloth",
      optional: false,
      variants: [
        { id: "sneakers", kind: "shoes", params: {} },
        { id: "boots", kind: "shoes", params: { shaft: 0.4 } },
      ],
    },
    {
      id: "hat",
      tintGroup: "cloth",
      optional: true,
      variants: [
        { id: "cap", kind: "baseball-cap", params: {} },
        { id: "beanie", kind: "beanie", params: {} },
        { id: "sunhat", kind: "brimmed", params: {} },
        { id: "tophat", kind: "brimmed", params: { crownHeight: 0.26, crownRadius: 0.205, brimRadius: 0.3, droop: 0 } },
      ],
    },
  ],
  drawOrder: {
    N: FACING_AWAY,
    NE: FACING_AWAY,
    E: FACING_AWAY,
    SE: FACING_CAMERA,
    S: FACING_CAMERA,
    SW: FACING_CAMERA,
    W: FACING_AWAY,
    NW: FACING_AWAY,
  },
};
