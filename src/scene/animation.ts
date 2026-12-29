import { MathUtils, Vector3 } from "three";
import { type BodyShape, bodyShape, BONES, type BoneName, DEFAULT_BODY_PARAMS, type Rig, SIDES } from "./rig";

/** Degrees: swing forward/back, lean to the character's right, turn to its left. */
type Turn = readonly [swing: number, lean: number, turn: number];

export type Pose = Partial<Record<BoneName, Turn>> & {
  lift?: number;
  /** Keeps the feet where they stand and moves the hips instead. */
  planted?: boolean;
  /** Keeps the hips where they are on a chair, whatever the feet do. */
  onChair?: boolean;
};

export interface Clip {
  name: string;
  fps: number;
  poses: Pose[];
  /** Plays from the first pose to the last and holds, instead of looping. */
  once?: boolean;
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

/** Degrees: upper arm swing and lean, then forearm swing and turn inwards. */
type Arms = readonly [upperSwing: number, upperLean: number, foreSwing: number, foreTurn: number];

const HANGING: Arms = [2, ARM_HANG, 12, 0];
/** Hands on top of a chair back a short reach in front. */
const ON_CHAIR_BACK: Arms = [13, 33, 69, -35];
/** Hands holding the sides of the seat underneath. */
const ON_CHAIR_SEAT: Arms = [-6, ARM_HANG, 9, -6];
const ON_TABLE: Arms = [34, ARM_HANG, 62, -38];

const { hip: HIP, knee: KNEE, ankle: ANKLE } = bodyShape(DEFAULT_BODY_PARAMS);
const LEG_LENGTH = HIP[1] - ANKLE[1];

const HAUL_LEAN = -9;
const SEATED_THIGH = 88;
const SEATED_LEAN = 2;
const SEATED_FRAMES = 8;

const ease = (t: number): number => t * t * (3 - 2 * t);
const steps = (count: number): number[] => Array.from({ length: count + 1 }, (_, index) => index / count);

function upperBody(lean: number, from: Arms, to: Arms = from, t = 0): Pose {
  const pose: Pose = { spine: [lean, 0, 0], chest: [lean * 0.6, 0, 0], head: [-lean, 0, 0] };
  const [upperSwing, upperLean, foreSwing, foreTurn] = from.map((angle, index) => MathUtils.lerp(angle, to[index], t));
  for (const side of SIDES) {
    pose[side.upperArm] = [upperSwing, upperLean * side.sign, 0];
    pose[side.forearm] = [foreSwing, 6 * side.sign, foreTurn * side.sign];
  }
  return pose;
}

function flatFootedLeg(pose: Pose, side: (typeof SIDES)[number], thigh: number, shin: number): void {
  pose[side.thigh] = [thigh, 0, 0];
  pose[side.shin] = [shin, 0, 0];
  pose[side.foot] = [-thigh - shin, 0, 0];
}

/** How far the two backward steps of the "haul" clip go. */
export const HAUL_DISTANCE = 0.66;
/** Where each foot is ahead of the hips, in eighths of that distance, and whether it is off the ground. */
const HAUL_STEPS: readonly (readonly [ahead: number, raised: boolean])[][] = [
  [[0, false], [-1.25, true], [-2, false], [-1, false], [0, false], [1, false], [2, false], [1.25, true], [0, false]],
  [[0, false], [1, false], [2, false], [1.25, true], [0, true], [-1.25, true], [-2, false], [-1, false], [0, false]],
];

function haulPose(frame: number): Pose {
  const pose = upperBody(HAUL_LEAN, ON_CHAIR_BACK);
  for (const [index, side] of SIDES.entries()) {
    const [ahead, raised] = HAUL_STEPS[index][frame];
    const swing = MathUtils.radToDeg(Math.asin((ahead * HAUL_DISTANCE) / 8 / LEG_LENGTH));
    flatFootedLeg(pose, side, swing + (raised ? 14 : 0), raised ? -28 : 0);
  }
  return pose;
}

const SIT_KEYS: readonly (readonly [thigh: number, shin: number, lean: number, arms: number])[] = [
  [0, 0, 0, 0],
  [22, -34, -9, 0.1],
  [48, -66, -16, 0.5],
  [72, -84, -13, 1],
  [SEATED_THIGH, -SEATED_THIGH, SEATED_LEAN, 1],
];

function sitPose([thigh, shin, lean, arms]: (typeof SIT_KEYS)[number]): Pose {
  const pose: Pose = { ...upperBody(lean, HANGING, ON_CHAIR_SEAT, arms), planted: true };
  for (const side of SIDES) flatFootedLeg(pose, side, thigh, shin);
  return pose;
}

const THIGH: Bend = { length: Math.hypot(HIP[1] - KNEE[1], KNEE[2] - HIP[2]), rest: Math.atan2(KNEE[2] - HIP[2], HIP[1] - KNEE[1]) };
const SHIN: Bend = { length: Math.hypot(KNEE[1] - ANKLE[1], ANKLE[2] - KNEE[2]), rest: Math.atan2(ANKLE[2] - KNEE[2], KNEE[1] - ANKLE[1]) };

/** A leg bone's length and the angle it leans forward at rest. */
interface Bend {
  length: number;
  rest: number;
}

/** Bends both legs to put the feet this far in front of, and above, where they rest when seated. */
function onChair(upper: Pose, reach = 0, height = 0): Pose {
  const resting = THIGH.rest + MathUtils.degToRad(SEATED_THIGH);
  const forward = THIGH.length * Math.sin(resting) + SHIN.length * Math.sin(SHIN.rest) + reach;
  const down = THIGH.length * Math.cos(resting) + SHIN.length * Math.cos(SHIN.rest) - height;
  const distance = Math.hypot(forward, down);
  const towards = Math.atan2(forward, down);
  const corner = (near: number, far: number): number => Math.acos((near ** 2 + distance ** 2 - far ** 2) / (2 * near * distance));
  const thigh = MathUtils.radToDeg(towards + corner(THIGH.length, SHIN.length) - THIGH.rest);
  const shin = MathUtils.radToDeg(towards - corner(SHIN.length, THIGH.length) - SHIN.rest) - thigh;
  const pose: Pose = { ...upper, onChair: true };
  for (const side of SIDES) flatFootedLeg(pose, side, thigh, shin);
  return pose;
}

interface ScootKey {
  /** How far the feet are in front of where they rest. */
  reach: number;
  height: number;
  lean: number;
  travelled: number;
}

export const SCOOT_DISTANCE = 0.34;
const FOOT_REACH = SCOOT_DISTANCE / 2;
const FOOT_LIFT = 0.03;

/** Put the feet forward, then draw the chair up over them in one slide. */
const SCOOT_KEYS: readonly ScootKey[] = [
  { reach: 0, height: 0, lean: SEATED_LEAN, travelled: 0 },
  { reach: FOOT_REACH / 2, height: FOOT_LIFT, lean: SEATED_LEAN, travelled: 0 },
  ...steps(6).map((t) => ({
    reach: FOOT_REACH - SCOOT_DISTANCE * ease(t),
    height: 0,
    lean: SEATED_LEAN - 8 * Math.sin(Math.PI * t),
    travelled: SCOOT_DISTANCE * ease(t),
  })),
];

/** How far the chair has moved when the "scoot" clip is at this point. */
export function scootTravel(cycle: number): number {
  const at = Math.min(1, Math.max(0, cycle)) * (SCOOT_KEYS.length - 1);
  const index = Math.min(SCOOT_KEYS.length - 2, Math.floor(at));
  return MathUtils.lerp(SCOOT_KEYS[index].travelled, SCOOT_KEYS[index + 1].travelled, at - index);
}

function seatedPose(phase: number): Pose {
  const breath = (1 - Math.cos(phase)) / 2;
  return {
    ...onChair(upperBody(SEATED_LEAN, ON_TABLE)),
    chest: [SEATED_LEAN * 0.6 + 2 * breath, 0, 0],
    head: [-SEATED_LEAN - 3 * breath, 0, 16 * Math.sin(phase)],
  };
}

/** The clips captured in the sprite sheets: every pose added here widens every sheet. */
export const CLIPS: readonly Clip[] = [
  {
    name: "idle",
    fps: 3,
    poses: Array.from({ length: IDLE_FRAMES }, (_, frame) => idlePose((frame / IDLE_FRAMES) * 2 * Math.PI)),
  },
  { name: "walk", fps: 8, poses: Array.from({ length: WALK_FRAMES }, (_, frame) => walkPose(frame)) },
];

const LIVE_CLIPS: readonly Clip[] = [
  ...CLIPS,
  { name: "reach", fps: 12, once: true, poses: steps(4).map((t) => upperBody(HAUL_LEAN * ease(t), HANGING, ON_CHAIR_BACK, ease(t))) },
  { name: "haul", fps: 9, once: true, poses: HAUL_STEPS[0].map((_, frame) => haulPose(frame)) },
  { name: "sit", fps: 5, once: true, poses: SIT_KEYS.map(sitPose) },
  {
    name: "scoot",
    fps: 12,
    once: true,
    poses: SCOOT_KEYS.map(({ reach, height, lean }) => onChair(upperBody(lean, ON_CHAIR_SEAT), reach, height)),
  },
  {
    name: "settle",
    fps: 8,
    once: true,
    poses: steps(4).map((t) =>
      onChair(upperBody(SEATED_LEAN, ON_CHAIR_SEAT, ON_TABLE, ease(t)), -FOOT_REACH * (1 - ease(t)), FOOT_LIFT * Math.sin(Math.PI * t)),
    ),
  },
  {
    name: "seated",
    fps: 1.5,
    poses: Array.from({ length: SEATED_FRAMES }, (_, frame) => seatedPose((frame / SEATED_FRAMES) * 2 * Math.PI)),
  },
];

export function findClip(name: string): Clip {
  const found = LIVE_CLIPS.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No ${name} clip`);
  return found;
}

export function clipSeconds({ poses, fps, once }: Clip): number {
  return (once ? poses.length - 1 : poses.length) / fps;
}

export function clipPose({ poses, once }: Clip, cycle: number): Pose {
  if (!once) return blendPose(poses, cycle);
  const last = poses.length - 1;
  return blendPose(poses, (Math.min(1, Math.max(0, cycle)) * last) / poses.length);
}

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
  if (from.planted) pose.planted = true;
  if (from.onChair) pose.onChair = true;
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

function toRoot({ bones }: Rig, { foot, shin, thigh }: (typeof SIDES)[number], point: Vector3): Vector3 {
  for (const name of [foot, shin, thigh, "hips"] as const) point.applyEuler(bones[name].rotation).add(bones[name].position);
  return point;
}

function lowestFootContact(rig: Rig): number {
  const { shape } = rig;
  let lowest = Infinity;
  for (const side of SIDES) {
    for (const point of [shape.heel, shape.toe]) {
      contact.set((point[0] - shape.ankle[0]) * side.sign, point[1] - shape.ankle[1], point[2] - shape.ankle[2]);
      lowest = Math.min(lowest, toRoot(rig, side, contact).y);
    }
  }
  return lowest;
}

function footDrift(rig: Rig): number {
  const ankles = SIDES.map((side) => toRoot(rig, side, contact.set(0, 0, 0)).z);
  return (ankles[0] + ankles[1]) / 2 - rig.shape.ankle[2];
}

const SEATED_LEGS = onChair({});

function turnBones(rig: Rig, pose: Pose): void {
  for (const name of BONES) {
    const [swing, lean, turn] = pose[name] ?? REST;
    rig.bones[name].rotation.set(MathUtils.degToRad(-swing), MathUtils.degToRad(turn), MathUtils.degToRad(-lean));
  }
}

export function applyPose(rig: Rig, pose: Pose): void {
  for (const name of BONES) rig.bones[name].position.set(...rig.rest[name]);
  turnBones(rig, pose.onChair ? { ...pose, ...SEATED_LEGS } : pose);
  rig.bones.spine.position.y += pose.lift ?? 0;
  rig.bones.hips.position.y -= lowestFootContact(rig);
  if (pose.planted || pose.onChair) rig.bones.hips.position.z -= footDrift(rig);
  if (pose.onChair) turnBones(rig, pose);
}

export function strideLength(shape: BodyShape): number {
  const leg = shape.hip[1] - shape.heel[1];
  const reach = Math.sin(MathUtils.degToRad(WALK_THIGH[0])) - Math.sin(MathUtils.degToRad(WALK_THIGH[WALK_FRAMES / 2]));
  return 2 * leg * reach * shape.height;
}
