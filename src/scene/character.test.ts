import { type BufferGeometry, type Material, type MeshLambertMaterial, SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import { PART_CATALOG } from "../core/catalog";
import { planSheets, type PartSpec } from "../core/parts";
import { CharacterFactory } from "./character";
import type { Rig } from "./rig";

const VOXEL = 0.04;
const jobs = planSheets(PART_CATALOG);
const body = jobs.find((job) => job.file === "body/average.png")!.body;
const spiky = jobs.find((job) => job.file === "hair/spiky.average.png")!.part!;
const partNamed = (file: string): PartSpec => jobs.find((job) => job.file === file)!.part!;

function layer(rig: Rig, name: string): SkinnedMesh<BufferGeometry, Material> {
  return rig.root.children.find((child) => child instanceof SkinnedMesh && child.name === name) as SkinnedMesh<BufferGeometry, Material>;
}

function positions(seed: number, part: PartSpec): number[] {
  const mesh = layer(new CharacterFactory(seed, VOXEL).buildLayer(body, part), part.category);
  return Array.from(mesh.geometry.getAttribute("position").array);
}

describe("CharacterFactory.buildLayer", () => {
  const factory = new CharacterFactory(1, VOXEL);

  it.each(jobs.map((job) => [job.file, job] as const))("sculpts %s with fully weighted vertices", (_, job) => {
    const { geometry } = layer(factory.buildLayer(job.body, job.part), job.category);
    expect(geometry.getIndex()!.count).toBeGreaterThan(0);
    const weights = geometry.getAttribute("skinWeight");
    for (let vertex = 0; vertex < weights.count; vertex++) {
      const total = weights.getX(vertex) + weights.getY(vertex) + weights.getZ(vertex) + weights.getW(vertex);
      expect(Math.abs(total - 1)).toBeLessThan(1e-5);
    }
  });

  it("draws the body in colour on its own and depth-only, first, beneath a part", () => {
    expect(layer(factory.buildLayer(body), "body").material.colorWrite).toBe(true);
    const masked = factory.buildLayer(body, spiky);
    const mask = layer(masked, "body");
    expect(mask.material.colorWrite).toBe(false);
    expect(mask.material.depthWrite).toBe(true);
    expect(mask.renderOrder).toBeLessThan(layer(masked, "hair").renderOrder);
  });

  it("leaves skin under a garment out of its mask so it cannot punch holes", () => {
    const triangles = (part?: PartSpec) => layer(factory.buildLayer(body, part), "body").geometry.getIndex()!.count;
    const bare = triangles();
    const tank = triangles(partNamed("top/tank.average.png"));
    const long = triangles(partNamed("top/longsleeve.average.png"));
    expect(tank).toBeLessThan(bare);
    expect(long).toBeLessThan(tank);
  });

  it("is deterministic for a seed and varies seeded parts between seeds", () => {
    expect(positions(1, spiky)).toEqual(positions(1, spiky));
    expect(positions(1, spiky)).not.toEqual(positions(2, spiky));
  });

  it("rejects unknown kinds and params", () => {
    expect(() => factory.buildLayer(body, { ...spiky, kind: "mullet" })).toThrow(/mullet/);
    expect(() => factory.buildLayer(body, { ...spiky, params: { colour: 3 } })).toThrow(/colour/);
  });
});

describe("CharacterFactory.dress", () => {
  const top = partNamed("top/hoodie.average.png");

  it("shares geometry between characters and tints", () => {
    const factory = new CharacterFactory(1, VOXEL);
    const red = factory.dress({ spec: body, tint: 0xe0ac69 }, [{ spec: top, tint: 0xff0000 }]);
    const blue = factory.dress({ spec: body, tint: 0xe0ac69 }, [{ spec: top, tint: 0x0000ff }]);
    expect(layer(red, "top").geometry).toBe(layer(blue, "top").geometry);
    expect(layer(red, "body").geometry).toBe(layer(blue, "body").geometry);
    expect(layer(red, "body").material).toBe(layer(blue, "body").material);
    expect((layer(red, "top").material as MeshLambertMaterial).color.getHex()).toBe(0xff0000);
    expect((layer(blue, "top").material as MeshLambertMaterial).color.getHex()).toBe(0x0000ff);
  });

  it("disposes the geometry it shares", () => {
    const factory = new CharacterFactory(1, VOXEL);
    const rig = factory.dress({ spec: body, tint: 0xffffff }, [{ spec: top, tint: 0xffffff }]);
    const disposed: string[] = [];
    for (const name of ["body", "top"]) layer(rig, name).geometry.addEventListener("dispose", () => disposed.push(name));
    factory.dispose();
    expect(disposed.sort()).toEqual(["body", "top"]);
  });
});
