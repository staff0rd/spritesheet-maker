import { Bone, Group, Skeleton } from "three";
import type { Vec3 } from "./sculpt/fields";

export type BodyParams = {
  height: number;
  build: number;
  shoulders: number;
  hips: number;
};

export const DEFAULT_BODY_PARAMS: BodyParams = { height: 1, build: 1, shoulders: 1, hips: 1 };

export interface BodyShape {
  height: number;
  build: number;
  chestWidth: number;
  hipWidth: number;
  shoulder: Vec3;
  elbow: Vec3;
  wrist: Vec3;
  hip: Vec3;
  knee: Vec3;
  ankle: Vec3;
  heel: Vec3;
  toe: Vec3;
}

export function bodyShape({ height, build, shoulders, hips }: BodyParams): BodyShape {
  const chestWidth = build * shoulders;
  const hipWidth = build * hips;
  const shoulderX = 0.175 * chestWidth;
  const legX = 0.1 * hipWidth;
  return {
    height,
    build,
    chestWidth,
    hipWidth,
    shoulder: [shoulderX, 1.205, 0],
    elbow: [shoulderX + 0.14, 1.0, -0.005],
    wrist: [shoulderX + 0.245, 0.8, 0.02],
    hip: [0.088 * hipWidth, 0.78, 0],
    knee: [legX, 0.43, 0.008],
    ankle: [legX, 0.1, -0.015],
    heel: [legX, 0, -0.09],
    toe: [legX + 0.01, 0, 0.18],
  };
}

export const BONES = [
  "hips",
  "spine",
  "chest",
  "head",
  "upperArmLeft",
  "forearmLeft",
  "upperArmRight",
  "forearmRight",
  "thighLeft",
  "shinLeft",
  "footLeft",
  "thighRight",
  "shinRight",
  "footRight",
] as const;

export type BoneName = (typeof BONES)[number];

export const SIDES = [
  { sign: 1, upperArm: "upperArmLeft", forearm: "forearmLeft", thigh: "thighLeft", shin: "shinLeft", foot: "footLeft" },
  { sign: -1, upperArm: "upperArmRight", forearm: "forearmRight", thigh: "thighRight", shin: "shinRight", foot: "footRight" },
] as const;

export interface Rig {
  root: Group;
  bones: Record<BoneName, Bone>;
  rest: Record<BoneName, Vec3>;
  skeleton: Skeleton;
  shape: BodyShape;
}

const HIPS: Vec3 = [0, 0.8, 0];
const SPINE: Vec3 = [0, 0.92, 0];
const CHEST: Vec3 = [0, 1.05, 0];
const HEAD: Vec3 = [0, 1.32, 0];

export function createRig(shape: BodyShape): Rig {
  const root = new Group();
  root.name = "character";
  const bones = {} as Record<BoneName, Bone>;
  const rest = {} as Record<BoneName, Vec3>;

  const attach = (name: BoneName, at: Vec3, parent?: BoneName, parentAt: Vec3 = [0, 0, 0]): void => {
    const bone = new Bone();
    bone.name = name;
    // Up, then depth, then swing, so a pose reads as degrees about the character's own axes.
    bone.rotation.order = "YZX";
    rest[name] = [at[0] - parentAt[0], at[1] - parentAt[1], at[2] - parentAt[2]];
    bone.position.set(...rest[name]);
    bones[name] = bone;
    (parent ? bones[parent] : root).add(bone);
  };

  attach("hips", HIPS);
  attach("spine", SPINE, "hips", HIPS);
  attach("chest", CHEST, "spine", SPINE);
  attach("head", HEAD, "chest", CHEST);
  for (const side of SIDES) {
    const at = ([x, y, z]: Vec3): Vec3 => [x * side.sign, y, z];
    attach(side.upperArm, at(shape.shoulder), "chest", CHEST);
    attach(side.forearm, at(shape.elbow), side.upperArm, at(shape.shoulder));
    attach(side.thigh, at(shape.hip), "hips", HIPS);
    attach(side.shin, at(shape.knee), side.thigh, at(shape.hip));
    attach(side.foot, at(shape.ankle), side.shin, at(shape.knee));
  }

  root.updateMatrixWorld(true);
  const skeleton = new Skeleton(BONES.map((name) => bones[name]));
  root.scale.setScalar(shape.height);
  return { root, bones, rest, skeleton, shape };
}
