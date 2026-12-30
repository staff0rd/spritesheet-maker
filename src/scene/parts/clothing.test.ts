import { describe, expect, it } from "vitest";
import { PART_CATALOG } from "../../core/catalog";
import type { CategoryId, PartSpec } from "../../core/parts";
import { bodyShape, DEFAULT_BODY_PARAMS } from "../rig";
import { type Field, union } from "../sculpt/fields";
import { type Anatomy, createAnatomy } from "./anatomy";
import { sculptPart } from "./sculpt";
import { resolveParams } from "./types";

const categoryNamed = (id: CategoryId) => PART_CATALOG.categories.find((category) => category.id === id)!;
const bodies = categoryNamed("body").variants.map(
  ({ id, params }) => [id, createAnatomy(bodyShape(resolveParams(DEFAULT_BODY_PARAMS, params, id)))] as const,
);

function garment(category: CategoryId, id: string, anatomy: Anatomy): Field {
  const spec: PartSpec = { ...categoryNamed(category).variants.find((variant) => variant.id === id)!, category };
  return union(...sculptPart(spec, anatomy, 1).pieces.map(({ field }) => field));
}

/** How far a shape reaches from an upright axis, in a direction. */
function reach(field: Field, [x, y, z]: readonly [number, number, number], angle: number): number {
  let distance = 0.3;
  while (distance > 0 && field(x + distance * Math.cos(angle), y, z + distance * Math.sin(angle)) > 0) distance -= 0.0005;
  return distance;
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, index) => from + index * step);

describe.each(bodies)("clothes on the %s body", (_, anatomy) => {
  it("cover the sides of the torso with a tank top but leave the shoulders bare", () => {
    const tank = garment("top", "tank", anatomy);
    const side = (y: number) => reach(tank, [0, y, 0], 0) - reach(anatomy.torso, [0, y, 0], 0);
    for (const y of range(0.86, 1.06, 0.02)) expect(side(y)).toBeGreaterThan(0.01);
    for (const y of range(1.14, 1.24, 0.02)) expect(side(y)).toBeLessThan(-0.01);
  });

  it("keep boots inside trousers, and shins inside boots", () => {
    const trousers = garment("bottom", "trousers", anatomy);
    const boots = garment("shoes", "boots", anatomy);
    const [x] = anatomy.shape.ankle;
    for (const y of range(0.14, 0.26, 0.01)) {
      for (const angle of range(0, 2 * Math.PI, Math.PI / 8)) {
        // Between the legs the trousers stop at the gap that keeps them apart.
        if (Math.cos(angle) < -0.5) continue;
        const boot = reach(boots, [x, y, 0], angle);
        expect(reach(trousers, [x, y, 0], angle) - boot).toBeGreaterThan(0.002);
        expect(boot - reach(anatomy.leg, [x, y, 0], angle)).toBeGreaterThan(0.002);
      }
    }
  });
});
