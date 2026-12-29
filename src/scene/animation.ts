import { MathUtils, Vector3 } from "three";
import { type BodyShape, BONES, type BoneName, type Rig, SIDES } from "./rig";

/** Degrees: swing forward/back, lean to the character's right, turn to its left. */
type Turn = readonly [swing: number, lean: number, turn: number];

export type Pose = Partial<Record<BoneName, Turn>> & { lift?: number };

interface Clip {
  name: string;
  fps: number;
  poses: Pose[];
}

const REST: Turn = [0, 0, 0];
const ARM_HANG = 20;

const WALK_THIGH = [26, 20, 5, -10, -22, -8, 24, 33];
const WALK_KNEE = [4, 14, 5, 3, 14, 50, 64, 28];
const WALK_FOOT = [18, 0, 0, -10, -34, -48, -16, 8];
const WALK_ARM = [-26, -21, -7, 9, 22, 19, 7, -10];
const WALK_FRAMES = WALK_THIGH.length;
const IDLE_FRAMES = 6;
const IDLE_LIFT = 0.022;

function walkPose(frame: number): Pose {
  const phase = (2 * Math.PI * frame) / WALK_FRAMES;
  const cos = Math.cos(phase);
  const sin = Math.sin(phase);
  const pose: Pose = {
    hips: [0, -3 * sin, -7 * cos],
    spine: [-3, 2 * sin, 6 * cos],
    chest: [-2, 0, 8 * cos],
    head: [3, 1.5 * sin, -6 * cos],
  };
  for (const [index, side] of SIDES.entries()) {
    const step = (frame + (index * WALK_FRAMES) / 2) % WALK_FRAMES;
    const swing = WALK_ARM[step];
    pose[side.thigh] = [WALK_THIGH[step], 0, 0];
    pose[side.shin] = [-WALK_KNEE[step], 0, 0];
    pose[side.foot] = [WALK_FOOT[step] - WALK_THIGH[step] + WALK_KNEE[step], 0, 0];
    pose[side.upperArm] = [swing, ARM_HANG * side.sign, 0];
    pose[side.forearm] = [16 + Math.max(0, swing) * 0.5, 6 * side.sign, 0];
  }
  return pose;
}

function idlePose(phase: number): Pose {
  const breath = (1 - Math.cos(phase)) / 2;
  const pose: Pose = {
    lift: IDLE_LIFT * breath,
    chest: [2 * breath, 0, 0],
    head: [-2 * breath, 0, 3 * Math.sin(phase)],
  };
  for (const side of SIDES) {
    pose[side.upperArm] = [2 + 3 * breath, (ARM_HANG - 3 * breath) * side.sign, 0];
    pose[side.forearm] = [12 + 3 * breath, 6 * side.sign, 0];
  }
  return pose;
}

export const CLIPS: readonly Clip[] = [
  {
    name: "idle",
    fps: 3,
    poses: Array.from({ length: IDLE_FRAMES }, (_, frame) => idlePose((frame / IDLE_FRAMES) * 2 * Math.PI)),
  },
  { name: "walk", fps: 8, poses: Array.from({ length: WALK_FRAMES }, (_, frame) => walkPose(frame)) },
];

export function sheetFrames(clips: readonly Clip[]): {
  poses: Pose[];
  animations: Record<string, { frames: number[]; fps: number }>;
} {
  const poses: Pose[] = [];
  const animations: Record<string, { frames: number[]; fps: number }> = {};
  for (const clip of clips) {
    if (clip.poses.length === 0) throw new Error(`Clip "${clip.name}" has no poses`);
    if (clip.name in animations) throw new Error(`Duplicate clip "${clip.name}"`);
    animations[clip.name] = { frames: clip.poses.map((_, index) => poses.length + index), fps: clip.fps };
    poses.push(...clip.poses);
  }
  return { poses, animations };
}

export function blendPose(poses: readonly Pose[], cycle: number): Pose {
  const at = (((cycle % 1) + 1) % 1) * poses.length;
  const index = Math.floor(at);
  const t = at - index;
  const from = poses[index % poses.length];
  const to = poses[(index + 1) % poses.length];
  const pose: Pose = { lift: MathUtils.lerp(from.lift ?? 0, to.lift ?? 0, t) };
  for (const name of BONES) {
    const a = from[name];
    const b = to[name];
    if (!a && !b) continue;
    const [start, end] = [a ?? REST, b ?? REST];
    pose[name] = [MathUtils.lerp(start[0], end[0], t), MathUtils.lerp(start[1], end[1], t), MathUtils.lerp(start[2], end[2], t)];
  }
  return pose;
}

const contact = new Vector3();

function lowestFootContact({ bones, shape }: Rig): number {
  let lowest = Infinity;
  for (const { sign, foot, shin, thigh } of SIDES) {
    for (const point of [shape.heel, shape.toe]) {
      contact.set((point[0] - shape.ankle[0]) * sign, point[1] - shape.ankle[1], point[2] - shape.ankle[2]);
      for (const name of [foot, shin, thigh, "hips"] as const) contact.applyEuler(bones[name].rotation).add(bones[name].position);
      lowest = Math.min(lowest, contact.y);
    }
  }
  return lowest;
}

export function applyPose(rig: Rig, pose: Pose): void {
  for (const name of BONES) {
    const [swing, lean, turn] = pose[name] ?? REST;
    const bone = rig.bones[name];
    bone.rotation.set(MathUtils.degToRad(-swing), MathUtils.degToRad(turn), MathUtils.degToRad(-lean));
    bone.position.set(...rig.rest[name]);
  }
  rig.bones.spine.position.y += pose.lift ?? 0;
  rig.bones.hips.position.y -= lowestFootContact(rig);
}

export function strideLength(shape: BodyShape): number {
  const leg = shape.hip[1] - shape.heel[1];
  const reach = Math.sin(MathUtils.degToRad(WALK_THIGH[0])) - Math.sin(MathUtils.degToRad(WALK_THIGH[WALK_FRAMES / 2]));
  return 2 * leg * reach * shape.height;
}
