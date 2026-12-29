import { SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import { PART_CATALOG } from "../core/catalog";
import { planSheets } from "../core/parts";
import { CharacterFactory } from "../scene/character";
import { FRAMES_PER_CYCLE, PoseLibrary } from "./poses";

const [slim, average] = planSheets(PART_CATALOG).map((job) => job.body);
const factory = new CharacterFactory(1, 0.06);

function walker(library: PoseLibrary, body = slim) {
  const rig = factory.dress({ spec: body, tint: 0xffffff }, []);
  const show = library.adopt(rig);
  return { show, mesh: rig.root.children.find((child) => child instanceof SkinnedMesh)! };
}

describe("PoseLibrary", () => {
  it("shares one skeleton between walkers at the same point of a cycle", () => {
    const library = new PoseLibrary();
    const [a, b] = [walker(library), walker(library)];
    a.show("walk", 0.25);
    b.show("walk", 3.25);
    expect(a.mesh.skeleton).toBe(b.mesh.skeleton);
    b.show("walk", 0.25 + 1.5 / FRAMES_PER_CYCLE);
    expect(a.mesh.skeleton).not.toBe(b.mesh.skeleton);
  });

  it("keeps bodies and clips apart", () => {
    const library = new PoseLibrary();
    const [a, b] = [walker(library), walker(library, average)];
    a.show("walk", 0);
    b.show("walk", 0);
    expect(a.mesh.skeleton).not.toBe(b.mesh.skeleton);
    const walking = a.mesh.skeleton;
    a.show("idle", 0);
    expect(a.mesh.skeleton).not.toBe(walking);
  });

  it("holds the last frame of a clip that plays once", () => {
    const { show, mesh } = walker(new PoseLibrary());
    show("sit", 1);
    const last = mesh.skeleton;
    show("sit", 1.4);
    expect(mesh.skeleton).toBe(last);
    show("sit", 0);
    expect(mesh.skeleton).not.toBe(last);
  });

  it("does not recompute a pose when the renderer updates it", () => {
    const { show, mesh } = walker(new PoseLibrary());
    show("walk", 0.1);
    const before = Array.from(mesh.skeleton.boneMatrices!);
    mesh.skeleton.bones[0].matrixWorld.makeScale(9, 9, 9);
    mesh.skeleton.update();
    expect(Array.from(mesh.skeleton.boneMatrices!)).toEqual(before);
  });
});
