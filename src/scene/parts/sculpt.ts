import { partRandom, type PartParams, type PartSpec } from "../../core/parts";
import type { Anatomy } from "./anatomy";
import { BODY_PARTS } from "./body";
import { CLOTHING_PARTS } from "./clothing";
import { HEADWEAR_PARTS } from "./headwear";
import { type ProceduralPart, resolveParams, type Sculpt } from "./types";

const DEFINITIONS: readonly ProceduralPart<PartParams>[] = [...BODY_PARTS, ...CLOTHING_PARTS, ...HEADWEAR_PARTS];

const BY_KIND = new Map(DEFINITIONS.map((definition) => [`${definition.category}/${definition.kind}`, definition]));

export function sculptPart(spec: PartSpec, anatomy: Anatomy, seed: number): Sculpt {
  const definition = BY_KIND.get(`${spec.category}/${spec.kind}`);
  if (!definition) throw new Error(`No procedural part "${spec.kind}" for category "${spec.category}"`);
  const params = resolveParams(definition.defaults, spec.params, `${spec.category}/${spec.id}`);
  return definition.build({ anatomy, random: partRandom(seed, spec) }, params);
}
