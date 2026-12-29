import type { PartParams, PartSpec } from "../../core/parts";
import type { Random } from "../../core/random";
import type { Anatomy, Weigh } from "./anatomy";
import type { Field } from "../sculpt/fields";

/** How bright a piece is before its layer's tint: detail is trim, dark is eyes, light is soles. */
export type Shade = "base" | "detail" | "dark" | "light" | "upper";

export interface Piece {
  shade: Shade;
  field: Field;
  weigh: Weigh;
  /** Relative voxel size; below 1 for features too small for the default grid. */
  grain?: number;
}

export interface Sculpt {
  pieces: Piece[];
  /** Where this part hides the body; defaults to the pieces themselves. */
  covers?: Field;
}

export interface BuildContext {
  anatomy: Anatomy;
  random: Random;
}

export interface ProceduralPart<P extends PartParams> {
  category: PartSpec["category"];
  kind: string;
  defaults: P;
  build(context: BuildContext, params: P): Sculpt;
}

export function definePart<P extends PartParams>(definition: ProceduralPart<P>): ProceduralPart<P> {
  return definition;
}

export function resolveParams<P extends PartParams>(defaults: P, params: PartParams, label: string): P {
  for (const [key, value] of Object.entries(params)) {
    if (!(key in defaults)) throw new Error(`${label}: unknown param "${key}"`);
    if (typeof value !== typeof defaults[key]) throw new Error(`${label}: param "${key}" must be a ${typeof defaults[key]}`);
  }
  return { ...defaults, ...params };
}
