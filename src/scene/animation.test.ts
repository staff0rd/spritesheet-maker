import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { applyPose, blendPose, CLIPS, sheetFrames, strideLength } from "./animation";
import { bodyShape, BONES, createRig, DEFAULT_BODY_PARAMS, type Rig, SIDES } from "./rig";

const walk = CLIPS.find((clip) => clip.name === "walk")!;
const idle = CLIPS.find((clip) => clip.name === "idle")!;
const shape = bodyShape(DEFAULT_BODY_PARAMS);

function soles(rig: Rig): number[] {
  rig.root.updateMatrixWorld(true);
  return SIDES.flatMap(({ foot, sign }) =>
    [shape.heel, shape.toe].map(
      ([x, y, z]) =>
        rig.bones[foot].localToWorld(new Vector3((x - shape.ankle[0]) * sign, y - shape.ankle[1], z - shape.ankle[2])).y,
    ),
  );
}

describe("sheetFrames", () => {
  it("lays clips out consecutively and records their frame indices", () => {
    const { poses, animations } = sheetFrames(CLIPS);
    expect(animations.idle.frames).toEqual([0, 1, 2, 3, 4, 5]);
    expect(animations.walk.frames).toEqual([6, 7, 8, 9, 10, 11, 12, 13]);
    expect(poses).toHaveLength(14);
  });

  it("rejects duplicate and empty clips", () => {
    expect(() => sheetFrames([...CLIPS, CLIPS[0]])).toThrow(/Duplicate/);
    expect(() => sheetFrames([{ name: "empty", fps: 1, poses: [] }])).toThrow(/no poses/);
  });
});

describe("applyPose", () => {
  it("keeps the lowest foot exactly on the ground in every frame", () => {
    const rig = createRig(shape);
    for (const pose of sheetFrames(CLIPS).poses) {
      applyPose(rig, pose);
      expect(Math.min(...soles(rig))).toBeCloseTo(0);
    }
  });

  it("swings opposite legs in the walk and lifts the passing foot", () => {
    const rig = createRig(shape);
    applyPose(rig, walk.poses[0]);
    expect(rig.bones.thighLeft.rotation.x).toBeLessThan(0);
    expect(rig.bones.thighRight.rotation.x).toBeGreaterThan(0);
    applyPose(rig, walk.poses[2]);
    expect(Math.min(...soles(rig).slice(2))).toBeGreaterThan(0.03);
  });

  it("breathes while idle with both feet planted", () => {
    const rig = createRig(shape);
    const heights = idle.poses.map((pose) => {
      applyPose(rig, pose);
      for (const height of soles(rig)) expect(height).toBeCloseTo(0);
      return rig.bones.head.getWorldPosition(new Vector3()).y;
    });
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.01);
  });

  it("resets bones the pose leaves unset", () => {
    const rig = createRig(shape);
    applyPose(rig, walk.poses[1]);
    applyPose(rig, {});
    for (const name of BONES) {
      expect(rig.bones[name].rotation.x).toBeCloseTo(0);
      expect(rig.bones[name].position.y).toBeCloseTo(rig.rest[name][1]);
    }
  });
});

describe("blendPose", () => {
  it("hits each clip pose on its frame and blends between them", () => {
    expect(blendPose(walk.poses, 1)).toEqual({ ...walk.poses[0], lift: 0 });
    const half = blendPose(walk.poses, 0.5 / walk.poses.length);
    expect(half.thighLeft![0]).toBeCloseTo((walk.poses[0].thighLeft![0] + walk.poses[1].thighLeft![0]) / 2);
  });

  it("wraps cycles past one", () => {
    expect(blendPose(walk.poses, 2.25)).toEqual(blendPose(walk.poses, 0.25));
  });
});

describe("strideLength", () => {
  it("scales with body height", () => {
    const stride = strideLength(shape);
    expect(stride).toBeGreaterThan(1);
    expect(strideLength(bodyShape({ ...DEFAULT_BODY_PARAMS, height: 1.2 }))).toBeCloseTo(stride * 1.2);
  });
});
