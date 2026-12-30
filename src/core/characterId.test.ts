import { describe, expect, it } from "vitest";
import { PART_CATALOG } from "./catalog";
import { characterId, parseCharacterId } from "./characterId";
import { pickCatalogCharacter } from "./compose";
import { createRandom } from "./random";

const ID = "slim.f7d9c4_long.2a2220_tshirt.c8553d_trousers.3a4a66_boots.5b3d2b_none";

describe("characterId", () => {
  it("spells out every category in catalog order", () => {
    const character = {
      parts: {
        body: { variant: "slim", tint: "#f7d9c4" },
        hair: { variant: "long", tint: "#2a2220" },
        top: { variant: "tshirt", tint: "#c8553d" },
        bottom: { variant: "trousers", tint: "#3a4a66" },
        shoes: { variant: "boots", tint: "#5b3d2b" },
      },
    };
    expect(characterId(PART_CATALOG, character)).toBe(ID);
    expect(parseCharacterId(PART_CATALOG, ID)).toEqual(character);
  });

  it("gives back the exact makeup of any picked character", () => {
    const random = createRandom(3);
    for (let index = 0; index < 500; index++) {
      const character = pickCatalogCharacter(PART_CATALOG, random);
      expect(parseCharacterId(PART_CATALOG, characterId(PART_CATALOG, character))).toEqual(character);
    }
  });

  it.each([
    ["too few parts", "slim.f7d9c4_long.2a2220", /must have 6 parts/],
    ["an unknown variant", ID.replace("long.", "mullet."), /unknown hair "mullet/],
    ["a bad tint", ID.replace("c8553d", "red"), /unknown top/],
    ["a missing required part", ID.replace("boots.5b3d2b", "none"), /has no shoes/],
  ])("rejects %s", (_, id, message) => {
    expect(() => parseCharacterId(PART_CATALOG, id)).toThrow(message);
  });
});
