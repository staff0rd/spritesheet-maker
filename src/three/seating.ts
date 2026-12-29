import { CatmullRomCurve3, Vector3 } from "three";
import type { Point } from "../core/layout";
import type { Random } from "../core/random";
import { WANDER } from "../crowd/plan";
import { type Floor, type GridBox, type GridPoint, routeTo, type Waypoint } from "../phaser/crowd";
import { clipSeconds, findClip, HAUL_DISTANCE, SCOOT_DISTANCE, scootTravel } from "../scene/animation";
import { bodyShape, DEFAULT_BODY_PARAMS } from "../scene/rig";
import { gridToWorld, unitsPerGrid, worldToScreen } from "./world";

const TABLES: readonly GridPoint[] = [
  { u: 0.64, v: 0.14 },
  { u: 0.87, v: 0.14 },
  { u: 0.64, v: 0.4 },
  { u: 0.87, v: 0.4 },
  { u: 0.37, v: 0.87 },
  { u: 0.64, v: 0.87 },
];

export const TABLE_HALF = 0.5;
export const CHAIR = { width: 0.42, depth: 0.42, back: 0.05 } as const;

const { hip, knee } = bodyShape(DEFAULT_BODY_PARAMS);
const HIPS_BEHIND_FEET = hip[1] - knee[1];
const HIPS_FROM_TABLE = 0.26;
const CHAIR_AT = TABLE_HALF + HIPS_FROM_TABLE;
const FEET_AT = CHAIR_AT - HIPS_BEHIND_FEET;
const PULL = SCOOT_DISTANCE;
/** Where an empty chair waits, its seat under the table, just clear of the chairs either side. */
export const TUCKED_CHAIR = CHAIR_AT + PULL - HAUL_DISTANCE;
/** From the chair's centre back to the feet of someone with their hands on its back. */
const BEHIND_CHAIR = CHAIR.depth / 2 + CHAIR.back / 2 + 0.31;
const GRIP_AT = TUCKED_CHAIR + BEHIND_CHAIR;
const APPROACH_AT = CHAIR_AT + PULL + BEHIND_CHAIR;
const CLEARANCE = 0.25;

/** Distances from the table's centre: out along the chair's side, and across it towards the side people walk round. */
interface Spot {
  out: number;
  across: number;
}

export interface Seat {
  centre: { x: number; z: number };
  side: { x: number; z: number };
  /** Yaw of someone sitting here, facing the table. */
  yaw: number;
  approach: Point;
}

const SIDES = [
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
  { x: 0, z: -1 },
];

export function seatPoint({ centre, side }: Pick<Seat, "centre" | "side">, { out, across }: Spot): { x: number; z: number } {
  return { x: centre.x + side.x * out + side.z * across, z: centre.z + side.z * out - side.x * across };
}

export function tableCentres(floor: Floor): { x: number; z: number }[] {
  return TABLES.map((table) => {
    const { x, z } = gridToWorld(floor, table);
    return { x, z };
  });
}

export function seats(floor: Floor): Seat[] {
  return tableCentres(floor).flatMap((centre) =>
    SIDES.map((side) => ({
      centre,
      side,
      yaw: Math.atan2(-side.x, -side.z),
      approach: worldToScreen(floor, seatPoint({ centre, side }, { out: APPROACH_AT, across: 0 })),
    })),
  );
}

function furniture(floor: Floor): GridBox[] {
  const scale = unitsPerGrid(floor);
  const table = (TABLE_HALF + CLEARANCE) / scale;
  const reach = (APPROACH_AT - 0.05) / scale;
  const width = (CHAIR.width / 2 + CLEARANCE) / scale;
  return TABLES.flatMap(({ u, v }) =>
    [
      [table, table],
      [reach, width],
      [width, reach],
    ].map(([du, dv]) => ({ u0: u - du, u1: u + du, v0: v - dv, v1: v + dv })),
  );
}

export const SEATED_WANDER = { ...WANDER, floor: { ...WANDER.floor, furniture: furniture(WANDER.floor) } };

/** From behind the pulled-out chair, round its side, to standing in front of it. */
const ROUND = new CatmullRomCurve3(
  [
    [APPROACH_AT, 0],
    [APPROACH_AT - 0.08, 0.4],
    [CHAIR_AT + PULL, 0.54],
    [FEET_AT + PULL + 0.06, 0.42],
    [FEET_AT + PULL, 0],
  ].map(([out, across]) => new Vector3(out, 0, across)),
  false,
  "centripetal",
);

const WALK_SPEED = 0.95;
const TURN_SECONDS = 0.18;
const seconds = (clip: string): number => clipSeconds(findClip(clip));

const STAGES = [
  { name: "approach", seconds: HAUL_DISTANCE / WALK_SPEED },
  { name: "reach", seconds: seconds("reach") },
  { name: "haul", seconds: seconds("haul") },
  { name: "release", seconds: seconds("reach") },
  { name: "turnAside", seconds: TURN_SECONDS },
  { name: "round", seconds: ROUND.getLength() / WALK_SPEED },
  { name: "turnBack", seconds: TURN_SECONDS },
  { name: "sit", seconds: seconds("sit") },
  { name: "scoot", seconds: seconds("scoot") },
  { name: "settle", seconds: seconds("settle") },
] as const;
type Stage = (typeof STAGES)[number]["name"];

export const ARRIVE_SECONDS = STAGES.reduce((total, stage) => total + stage.seconds, 0);

const SEATED_SECONDS = seconds("seated");
const MIN_STAY = 2;
const MAX_STAY = 6;

/** Whole breaths, so the sitter is back where the "seated" clip began when they start to leave. */
export function stayFor(random: Random): number {
  return SEATED_SECONDS * (MIN_STAY + Math.floor(random() * (MAX_STAY - MIN_STAY + 1)));
}

interface VisitMoment {
  feet: Spot;
  /** Distance of the chair from the table's centre. */
  chair: number;
  /** The way they face, as a direction between two spots. */
  heading: Spot;
  clip: string;
  cycle: number;
  /** Distance covered, when the clip is a walk paced by it. */
  walked?: number;
}

const TOWARDS_TABLE: Spot = { out: -1, across: 0 };
const AWAY: Spot = { out: 1, across: 0 };

function roundMoment(t: number, leaving: boolean): Pick<VisitMoment, "feet" | "heading"> {
  const at = ROUND.getPointAt(t);
  const along = ROUND.getTangentAt(t).multiplyScalar(leaving ? -1 : 1);
  return { feet: { out: at.x, across: at.z }, heading: { out: along.x, across: along.z } };
}

function stageMoment(stage: Stage, t: number, leaving: boolean): VisitMoment {
  const behind = (out: number) => ({ feet: { out, across: 0 }, heading: TOWARDS_TABLE });
  const seated = (pull: number) => ({ feet: { out: FEET_AT + pull, across: 0 }, heading: TOWARDS_TABLE, chair: CHAIR_AT + pull });
  const pulledOut = CHAIR_AT + PULL;
  const idle = { clip: "idle", cycle: 0 };
  switch (stage) {
    case "approach":
      return {
        ...behind(APPROACH_AT - HAUL_DISTANCE * t),
        ...(leaving && { heading: AWAY }),
        chair: TUCKED_CHAIR,
        clip: "walk",
        cycle: 0,
        walked: HAUL_DISTANCE * (leaving ? 1 - t : t),
      };
    case "reach":
      return { ...behind(GRIP_AT), chair: TUCKED_CHAIR, clip: "reach", cycle: t };
    case "haul":
      return { ...behind(GRIP_AT + HAUL_DISTANCE * t), chair: TUCKED_CHAIR + HAUL_DISTANCE * t, clip: "haul", cycle: t };
    case "release":
      return { ...behind(APPROACH_AT), chair: pulledOut, clip: "reach", cycle: 1 - t };
    case "turnAside":
      return { ...roundMoment(0, leaving), ...(leaving && { heading: TOWARDS_TABLE }), chair: pulledOut, ...idle };
    case "round":
      return { ...roundMoment(t, leaving), chair: pulledOut, clip: "walk", cycle: 0, walked: ROUND.getLength() * (leaving ? 1 - t : t) };
    case "turnBack":
      return { ...roundMoment(1, leaving), ...(!leaving && { heading: TOWARDS_TABLE }), chair: pulledOut, ...idle };
    case "sit":
      return { ...seated(PULL), clip: "sit", cycle: t };
    case "scoot":
      return { ...seated(PULL - scootTravel(t)), clip: "scoot", cycle: t };
    case "settle":
      return { ...seated(0), clip: "settle", cycle: t };
  }
}

/** Where a visitor is after some seconds: they arrive, stay, then leave the same way in reverse. */
export function visitMoment(elapsed: number, stay: number): VisitMoment | undefined {
  const total = 2 * ARRIVE_SECONDS + stay;
  if (elapsed >= total) return undefined;
  const leaving = elapsed > ARRIVE_SECONDS + stay;
  let left = leaving ? total - elapsed : elapsed;
  for (const stage of STAGES) {
    if (left < stage.seconds) return stageMoment(stage.name, left / stage.seconds, leaving);
    left -= stage.seconds;
  }
  return { ...stageMoment("settle", 1, leaving), clip: "seated", cycle: (elapsed - ARRIVE_SECONDS) / SEATED_SECONDS };
}

/** The yaw of someone at this seat facing along a heading. */
export function headingAt({ side }: Seat, { out, across }: Spot): number {
  return Math.atan2(side.x * out + side.z * across, side.z * out - side.x * across);
}

/** A way to the first of the seats, in random order, that can be walked to from here. */
export function routeToSeat(
  floor: Floor,
  from: Point,
  free: readonly Seat[],
  random: Random,
): { seat: Seat; route: Waypoint[] } | undefined {
  const options = [...free];
  while (options.length > 0) {
    const [seat] = options.splice(Math.floor(random() * options.length), 1);
    const route = routeTo(floor, from, 0, seat.approach, 0);
    if (route) return { seat, route };
  }
  return undefined;
}
