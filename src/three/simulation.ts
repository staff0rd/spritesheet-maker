import { facingYaw } from "../core/directions";
import { createRandom, type Random } from "../core/random";
import type { CrowdMember } from "../crowd/plan";
import { facingFor, stepWander, toGrid, type Wanderer } from "../phaser/crowd";
import { findClip } from "../scene/animation";
import { ARRIVE_SECONDS, headingAt, routeToSeat, type Seat, SEATED_WANDER, seatPoint, stayFor, visitMoment } from "./seating";
import { groundHeight, headingYaw, turnToward } from "./walker";
import { screenToWorld, UNITS_PER_Z, type WorldPoint } from "./world";

const TURN_SPEED = 3 * Math.PI;
const { floor: FLOOR } = SEATED_WANDER;
const IDLE = findClip("idle");
const SIT_CHANCE = 0.35;
const STARTS_SEATED = 0.6;

export interface ShownPose {
  clip: string;
  cycle: number;
}

/** Everything that decides what a walker does next. Steps never change one, so any can be kept and resumed. */
export interface WalkerState {
  readonly wanderer: Wanderer;
  /** Where the walker's own random sequence has got to. */
  readonly random: number;
  readonly phase: number;
  readonly stride: number;
  readonly walking: boolean;
  readonly cycle: number;
  readonly position: WorldPoint;
  readonly yaw: number;
  readonly pose: ShownPose;
  readonly seat?: Seat;
  /** `chair` is the distance of the visited chair from its table's centre. */
  readonly visit?: { elapsed: number; stay: number; chair?: number };
}

type Placement = Pick<WalkerState, "position" | "yaw" | "pose">;

function standingAt(wanderer: Wanderer): WorldPoint {
  const { x, z } = screenToWorld(FLOOR, wanderer);
  return { x, y: groundHeight(toGrid(FLOOR, wanderer), wanderer.z) * UNITS_PER_Z, z };
}

function claimSeat(wanderer: Wanderer, seats: readonly Seat[], taken: Set<Seat>, random: Random): Pick<WalkerState, "wanderer" | "seat"> {
  const found = routeToSeat(FLOOR, wanderer, seats.filter((seat) => !taken.has(seat)), random);
  if (!found) return { wanderer };
  const [target, ...route] = found.route;
  const direction = facingFor(target.x - wanderer.x, target.y - wanderer.y) ?? wanderer.direction;
  taken.add(found.seat);
  return { wanderer: { ...wanderer, pause: 0, target, route, direction }, seat: found.seat };
}

function stepVisit(
  state: WalkerState,
  seat: Seat,
  visit: NonNullable<WalkerState["visit"]>,
  seconds: number,
  taken: Set<Seat>,
): WalkerState {
  const elapsed = visit.elapsed + seconds;
  const moment = visitMoment(elapsed, visit.stay);
  if (!moment) {
    taken.delete(seat);
    const wanderer = { ...state.wanderer, ...seat.approach, pause: SEATED_WANDER.minPause };
    return { ...state, wanderer, position: standingAt(wanderer), cycle: 0, seat: undefined, visit: undefined };
  }
  const { x, z } = seatPoint(seat, moment.feet);
  return {
    ...state,
    position: { x, y: 0, z },
    yaw: turnToward(state.yaw, headingAt(seat, moment.heading), TURN_SPEED * seconds),
    pose: { clip: moment.clip, cycle: moment.walked === undefined ? moment.cycle : moment.walked / state.stride },
    visit: { ...visit, elapsed, chair: moment.chair },
  };
}

function stepWalker(state: WalkerState, seconds: number, seats: readonly Seat[], taken: Set<Seat>): WalkerState {
  if (state.seat && state.visit) return stepVisit(state, state.seat, state.visit, seconds, taken);
  const random = createRandom(state.random);
  let { seat, wanderer: before } = state;
  if (before.pause > 0 && before.pause <= seconds && before.level === 0 && random() < SIT_CHANCE) {
    ({ seat, wanderer: before } = claimSeat(before, seats, taken, random));
  }
  const wanderer = stepWander(before, seconds, random, SEATED_WANDER);
  const position = standingAt(wanderer);
  if (seat && wanderer.pause > 0) {
    const visit = { elapsed: 0, stay: stayFor(random) };
    return { ...state, wanderer, position, seat, visit, cycle: 0, walking: false, random: random.state() };
  }

  const walking = wanderer.pause <= 0;
  let cycle = walking === state.walking ? state.cycle : 0;
  let { yaw } = state;
  if (walking) {
    const heading = headingYaw(FLOOR, wanderer, wanderer.target);
    if (heading !== undefined) yaw = turnToward(yaw, heading, TURN_SPEED * seconds);
    const from = screenToWorld(FLOOR, before);
    cycle += Math.hypot(position.x - from.x, position.z - from.z) / state.stride;
  } else {
    cycle += (seconds * IDLE.fps) / IDLE.poses.length;
  }
  const pose = { clip: walking ? "walk" : "idle", cycle: cycle + state.phase };
  return { ...state, wanderer, position, yaw, pose, seat, walking, cycle, random: random.state() };
}

export function stepCrowd(states: readonly WalkerState[], seconds: number, seats: readonly Seat[]): WalkerState[] {
  const taken = new Set(states.flatMap(({ seat }) => (seat ? [seat] : [])));
  return states.map((state) => stepWalker(state, seconds, seats, taken));
}

export function startCrowd(
  members: readonly (Pick<CrowdMember<unknown>, "wanderer" | "random" | "phase"> & { stride: number })[],
  seats: readonly Seat[],
): WalkerState[] {
  const states = members.map(
    ({ wanderer, random, phase, stride }): WalkerState => ({
      wanderer,
      random: random.state(),
      phase,
      stride,
      walking: false,
      cycle: 0,
      position: standingAt(wanderer),
      yaw: facingYaw(wanderer.direction),
      pose: { clip: "idle", cycle: phase },
    }),
  );
  const onGround = [...states.keys()].filter((index) => states[index].wanderer.level === 0);
  for (const seat of seats) {
    const index = onGround.pop();
    if (index === undefined) break;
    const random = createRandom(states[index].random);
    if (random() < STARTS_SEATED) {
      const stay = stayFor(random);
      const visit = { elapsed: ARRIVE_SECONDS + random() * stay, stay };
      states[index] = { ...states[index], seat, yaw: seat.yaw, visit };
    }
    states[index] = { ...states[index], random: random.state() };
  }
  return stepCrowd(states, 0, seats);
}

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/** How a walker looks part-way through a step. */
export function blendWalker(from: WalkerState, to: WalkerState, t: number): Placement {
  const nearest = t < 0.5 ? from : to;
  // A clip that starts again jumps to a new cycle, which must not be swept through.
  const continuous = from.pose.clip === to.pose.clip && Math.abs(to.pose.cycle - from.pose.cycle) < 0.5;
  const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  return {
    position: {
      x: lerp(from.position.x, to.position.x, t),
      y: lerp(from.position.y, to.position.y, t),
      z: lerp(from.position.z, to.position.z, t),
    },
    yaw: from.yaw + turn * t,
    pose: continuous ? { clip: from.pose.clip, cycle: lerp(from.pose.cycle, to.pose.cycle, t) } : nearest.pose,
  };
}

/** Where the chair a walker is using stands, if they have one. */
export function blendChair(from: WalkerState, to: WalkerState, t: number): { seat: Seat; out: number } | undefined {
  const [before, after] = [from.visit?.chair, to.visit?.chair];
  const seat = from.seat ?? to.seat;
  const out = before !== undefined && after !== undefined ? lerp(before, after, t) : (before ?? after);
  return seat && out !== undefined ? { seat, out } : undefined;
}
