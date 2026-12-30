import type { Character } from "./compose";
import type { PartCatalog } from "./parts";

const ABSENT = "none";

/**
 * Spells out a character's whole makeup: `variant.tint` for each catalog category in order, or `none`,
 * e.g. `slim.f7d9c4_long.2a2220_tshirt.c8553d_trousers.3a4a66_boots.5b3d2b_none`.
 */
export function characterId(catalog: PartCatalog, { parts }: Character): string {
  return catalog.categories
    .map(({ id }) => {
      const part = parts[id];
      return part ? `${part.variant}.${part.tint.slice(1).toLowerCase()}` : ABSENT;
    })
    .join("_");
}

export function parseCharacterId(catalog: PartCatalog, id: string): Character {
  const fields = id.trim().split("_");
  const { categories } = catalog;
  if (fields.length !== categories.length) {
    throw new Error(`Character id "${id}" must have ${categories.length} parts: ${categories.map((category) => category.id).join(", ")}`);
  }
  const parts: Character["parts"] = {};
  for (const [index, category] of categories.entries()) {
    const field = fields[index];
    if (field === ABSENT) {
      if (!category.optional) throw new Error(`Character id "${id}" has no ${category.id}`);
      continue;
    }
    const match = /^([a-z0-9-]+)\.([0-9a-f]{6})$/.exec(field);
    if (!match || !category.variants.some((variant) => variant.id === match[1])) {
      throw new Error(`Character id "${id}" has an unknown ${category.id} "${field}"`);
    }
    parts[category.id] = { variant: match[1], tint: `#${match[2]}` };
  }
  return { parts };
}
