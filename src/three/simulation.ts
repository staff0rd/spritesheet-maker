import { facingYaw } from "../core/directions";
import { createRandom, type Random } from "../core/random";
import type { CrowdMember } from "../crowd/plan";
import { facingFor, levelHeight, levelPoint, onLevel, pathClear, routeTo, STAIRWELL, toGrid, wanderRoute, type Wanderer } from "../phaser/crowd";
import { findClip } from "../scene/animation";
import { BODY_WIDTH, type Body, bumps, COMFORT_WIDTH, type Flat, followLine, Neighbourhood, steer } from "./avoidance";
import { ARRIVE_SECONDS, headingAt, routeToSeat, type Seat, SEATED_WANDER, seatPoint, stayFor, visitMoment } from "./seating";
import { groundHeight, headingYaw, turnToward } from "./walker";
import { screenToWorld, UNITS_PER_Z, type WorldPoint, worldToScreen } from "./world";

const TURN_SPEED = 3 * Math.PI;
const { floor: FLOOR } = SEATED_WANDER;
const IDLE = findClip("idle");
const SIT_CHANCE = 0.35;
const STARTS_SEATED = 0.6;
/** How long someone stands still once they decide to wait, so they don't flicker between standing and walking. */
const WAIT_SECONDS = 0.4;
const IMPATIENT_AFTER_SECONDS = 1;
const ASK_AFTER_SECONDS = 0.8;
const GIVE_UP_AFTER_SECONDS = 2;
/** Someone who can't get closer than this to where they were going settles for stopping there. */
const NEAR_ENOUGH = 1.2;
/** Blocked this close to a turn in their route, someone cuts the corner. */
const CORNER_CUT = 0.45;
const CROWDING_DISTANCE = 1.8;
const ROUTE_CHOICES = 6;
const HEADWAY = 0.05;
const ASKING_DISTANCE = 1;
/** Where the smoothed ground meets the floor at the foot or head of a flight. */
const STAIR_FOOT = STAIRWELL.back - 0.0055;
const STANDING: Flat = { x: 0, z: 0 };

/** How someone is getting on with the current leg of their route. */
interface Progress {
  /** Seconds left standing still to let others by. */
  wait: number;
  /** Seconds since they last got closer to the end of the leg. */
  stuck: number;
  closest: number;
}

const FRESH: Progress = { wait: 0, stuck: 0, closest: Infinity };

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
  readonly velocity: Flat;
  readonly progress: Progress;
  readonly seat?: Seat;
  /** `chair` is the distance of the visited chair from its table's centre. */
  readonly visit?: { elapsed: number; stay: number; chair?: number };
}

type Placement = Pick<WalkerState, "position" | "yaw" | "pose">;

function standingAt(wanderer: Wanderer): WorldPoint {
  const { x, z } = screenToWorld(FLOOR, wanderer);
  return { x, y: groundHeight(toGrid(FLOOR, wanderer), wanderer.z) * UNITS_PER_Z, z };
}

/** Everyone and everything shared by the walkers during one step. */
interface Surroundings {
  seats: readonly Seat[];
  taken: Set<Seat>;
  people: Neighbourhood;
  /** Walkers someone needs to get past. */
  asked: Set<number>;
}

function walkingSpeed(direction: Flat): number {
  const from = worldToScreen(FLOOR, STANDING);
  const to = worldToScreen(FLOOR, direction);
  return SEATED_WANDER.speed / Math.hypot(to.x - from.x, to.y - from.y);
}

function onStairs({ z, level, target }: Wanderer): boolean {
  return z !== levelHeight(level) || target.z !== levelHeight(target.level);
}

function onSteps(point: Wanderer): boolean {
  return toGrid(FLOOR, point).v > STAIR_FOOT;
}

function leavesStairs({ z, level }: Wanderer["target"]): boolean {
  return z === levelHeight(level);
}

function pauseHere(wanderer: Wanderer, random: Random): Wanderer {
  const { x, y, z, level } = wanderer;
  const { minPause, maxPause } = SEATED_WANDER;
  return { ...wanderer, target: { x, y, z, level }, route: [], pause: minPause + random() * (maxPause - minPause) };
}

function nextLeg(wanderer: Wanderer): Wanderer {
  const [target, ...route] = wanderer.route;
  return { ...wanderer, level: wanderer.target.level, target, route };
}

function askToMove(index: number, { people, asked }: Surroundings): void {
  for (const other of people.near(index, ASKING_DISTANCE)) asked.add(other);
}

/** Somewhere new to wander, setting off towards whichever side has the fewest people in the way. */
function openRoute(wanderer: Wanderer, index: number, random: Random, { people }: Surroundings): Wanderer {
  const from = screenToWorld(FLOOR, wanderer);
  const nearby = people.near(index, CROWDING_DISTANCE).map((other) => people.bodies[other].position);
  let chosen: Wanderer = wanderer;
  let fewest = Infinity;
  for (let attempt = 0; attempt < ROUTE_CHOICES && fewest > 0; attempt++) {
    const [target, ...route] = wanderRoute(random, wanderer, wanderer.level, SEATED_WANDER);
    const to = screenToWorld(FLOOR, target);
    const [x, z] = [to.x - from.x, to.z - from.z];
    const length = Math.hypot(x, z);
    const inTheWay = nearby.filter((other) => {
      const [dx, dz] = [other.x - from.x, other.z - from.z];
      const apart = Math.hypot(dx, dz);
      return dx * x + dz * z > (apart < COMFORT_WIDTH ? 0 : 0.5) * length * apart;
    }).length;
    if (inTheWay >= fewest) continue;
    fewest = inTheWay;
    const direction = facingFor(target.x - wanderer.x, target.y - wanderer.y) ?? wanderer.direction;
    chosen = { ...wanderer, pause: 0, target, route, direction };
  }
  return chosen;
}

type Course = Pick<WalkerState, "wanderer" | "seat" | "progress">;

/** Finds another way for someone who has been stuck for too long, or somewhere else to go. */
function rethink({ wanderer, seat }: Course, index: number, random: Random, around: Surroundings): Course {
  const destination = wanderer.route[wanderer.route.length - 1] ?? wanderer.target;
  const detour =
    !pathClear(FLOOR, wanderer.level, wanderer, wanderer.target) &&
    routeTo(FLOOR, wanderer, wanderer.level, destination, destination.level);
  if (detour) {
    const [target, ...route] = detour;
    return { wanderer: { ...wanderer, target, route }, seat, progress: FRESH };
  }
  if (seat) around.taken.delete(seat);
  return { wanderer: openRoute(wanderer, index, random, around), seat: undefined, progress: FRESH };
}

function stepRoute(state: Course & Pick<WalkerState, "velocity">, index: number, seconds: number, random: Random, around: Surroundings): Course {
  const { wanderer, seat, progress, velocity } = state;
  const { target, level } = wanderer;
  const stairs = onStairs(wanderer);
  const from = screenToWorld(FLOOR, wanderer);
  const goal = screenToWorld(FLOOR, target);
  const distance = Math.hypot(goal.x - from.x, goal.z - from.z);
  const stuck = progress.stuck + seconds;
  if (stuck > ASK_AFTER_SECONDS) askToMove(index, around);
  if (!stairs && stuck > GIVE_UP_AFTER_SECONDS) return rethink(state, index, random, around);
  if (progress.wait > seconds) return { wanderer, seat, progress: { ...progress, stuck, wait: progress.wait - seconds } };

  const others = around.people.near(index).map((other) => around.people.bodies[other]);
  const walk = { from, goal, velocity, seconds, speed: walkingSpeed, others };
  const to = stairs
    ? followLine(walk)
    : steer({
        ...walk,
        allowed: (point) => onLevel(FLOOR, level, worldToScreen(FLOOR, point)),
        impatience: Math.min(1, progress.stuck / IMPATIENT_AFTER_SECONDS),
      });
  const arriving = to && to.x === goal.x && to.z === goal.z;
  if (arriving) {
    const arrived = { ...wanderer, x: target.x, y: target.y, z: target.z };
    if (wanderer.route.length > 0) return { wanderer: nextLeg(arrived), seat, progress: FRESH };
    return { wanderer: pauseHere({ ...arrived, level: target.level }, random), seat, progress: FRESH };
  }

  const left = to ? Math.hypot(goal.x - to.x, goal.z - to.z) : distance;
  const slowed = !to || distance - left < 0.5 * Math.hypot(to.x - from.x, to.z - from.z);
  if (slowed && !stairs) {
    const [after] = wanderer.route;
    if (after && !onStairs(nextLeg(wanderer)) && distance < CORNER_CUT && pathClear(FLOOR, level, wanderer, after)) {
      return { wanderer: nextLeg(wanderer), seat, progress: FRESH };
    }
    if (!after && !seat && distance < NEAR_ENOUGH) return { wanderer: pauseHere(wanderer, random), seat, progress: FRESH };
  }
  const headway = left < progress.closest - HEADWAY;
  const next: Progress = { wait: to ? 0 : WAIT_SECONDS, stuck: headway ? 0 : stuck, closest: headway ? left : progress.closest };
  if (!to) return { wanderer, seat, progress: next };
  const { x, y } = worldToScreen(FLOOR, to);
  const direction = facingFor(x - wanderer.x, y - wanderer.y) ?? wanderer.direction;
  const moved = { ...wanderer, x, y, direction };
  const climbed = wanderer.z + (target.z - wanderer.z) * Math.max(0, 1 - left / distance);
  const beside = leavesStairs(target) ? target.z : wanderer.z;
  return { wanderer: { ...moved, z: onSteps(moved) ? climbed : beside }, seat, progress: next };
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
  index: number,
  seconds: number,
  around: Surroundings,
): WalkerState {
  const elapsed = visit.elapsed + seconds;
  const moment = visitMoment(elapsed, visit.stay);
  const { x, z } = moment ? seatPoint(seat, moment.feet) : screenToWorld(FLOOR, seat.approach);
  const passersBy = around.people.near(index).map((other) => around.people.bodies[other]).filter(({ visiting }) => !visiting);
  if (bumps(state.position, { x, z }, passersBy)) {
    askToMove(index, around);
    return { ...state, pose: state.pose.clip === "walk" ? { clip: "idle", cycle: 0 } : state.pose };
  }
  if (!moment) {
    around.taken.delete(seat);
    const wanderer = { ...state.wanderer, ...seat.approach, pause: SEATED_WANDER.minPause };
    return { ...state, wanderer, position: standingAt(wanderer), cycle: 0, seat: undefined, visit: undefined };
  }
  return {
    ...state,
    position: { x, y: 0, z },
    yaw: turnToward(state.yaw, headingAt(seat, moment.heading), TURN_SPEED * seconds),
    pose: { clip: moment.clip, cycle: moment.walked === undefined ? moment.cycle : moment.walked / state.stride },
    visit: { ...visit, elapsed, chair: moment.chair },
  };
}

function stepWalker(state: WalkerState, index: number, seconds: number, around: Surroundings): WalkerState {
  if (state.seat && state.visit) return stepVisit(state, state.seat, state.visit, index, seconds, around);
  const random = createRandom(state.random);
  let { seat, wanderer: before } = state;
  if (before.pause > 0 && before.pause <= seconds && before.level === 0 && random() < SIT_CHANCE) {
    ({ seat, wanderer: before } = claimSeat(before, around.seats, around.taken, random));
  }
  const pause = before.pause - seconds;
  const course: Course =
    before.pause > 0
      ? { wanderer: pause > 0 ? { ...before, pause } : openRoute(before, index, random, around), seat, progress: FRESH }
      : stepRoute({ ...state, wanderer: before, seat }, index, seconds, random, around);
  const { wanderer } = course;
  const position = standingAt(wanderer);
  if (course.seat && wanderer.pause > 0) {
    const visit = { elapsed: 0, stay: stayFor(random) };
    return { ...state, ...course, position, visit, cycle: 0, walking: false, random: random.state() };
  }

  const walking = wanderer.x !== before.x || wanderer.y !== before.y;
  let cycle = walking === state.walking ? state.cycle : 0;
  let { yaw } = state;
  if (walking) {
    const heading = headingYaw(FLOOR, before, wanderer);
    if (heading !== undefined) yaw = easeToward(yaw, heading, seconds);
    const from = screenToWorld(FLOOR, before);
    cycle += Math.hypot(position.x - from.x, position.z - from.z) / state.stride;
  } else {
    cycle += (seconds * IDLE.fps) / IDLE.poses.length;
  }
  const pose = { clip: walking ? "walk" : "idle", cycle: cycle + state.phase };
  return { ...state, ...course, position, yaw, pose, walking, cycle, random: random.state() };
}

/** Turns more gently the smaller the turn, so weaving through a crowd doesn't make anyone twitch. */
function easeToward(yaw: number, heading: number, seconds: number): number {
  const turn = Math.abs(Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw)));
  return turnToward(yaw, heading, TURN_SPEED * seconds * Math.min(1, turn));
}

function bodyOf({ position, velocity, visit }: WalkerState): Body {
  return { position, velocity, visiting: visit !== undefined };
}

export function stepCrowd(states: readonly WalkerState[], seconds: number, seats: readonly Seat[]): WalkerState[] {
  const around: Surroundings = {
    seats,
    taken: new Set(states.flatMap(({ seat }) => (seat ? [seat] : []))),
    people: new Neighbourhood(states.map(bodyOf)),
    asked: new Set(),
  };
  const stepped = states.map((state, index) => {
    const next = stepWalker(state, index, seconds, around);
    const velocity =
      seconds > 0
        ? { x: (next.position.x - state.position.x) / seconds, z: (next.position.z - state.position.z) / seconds }
        : STANDING;
    const moved = { ...next, velocity };
    around.people.bodies[index] = bodyOf(moved);
    return moved;
  });
  for (const index of around.asked) {
    const { wanderer, visit } = stepped[index];
    if (visit || wanderer.pause <= seconds) continue;
    stepped[index] = { ...stepped[index], wanderer: { ...wanderer, pause: Math.max(seconds, Number.EPSILON) } };
  }
  return stepped;
}

const PLACING_ATTEMPTS = 200;

/** Moves anyone who starts inside someone else to a free spot on the same floor. */
function spreadOut(states: readonly WalkerState[]): WalkerState[] {
  const placed: WorldPoint[] = states.flatMap(({ visit, position }) => (visit ? [position] : []));
  const crowded = (point: WorldPoint, gap: number): boolean =>
    placed.some(({ x, y, z }) => y === point.y && Math.hypot(x - point.x, z - point.z) < gap);
  return states.map((state) => {
    if (state.visit) return state;
    const random = createRandom(state.random);
    let { wanderer, position } = state;
    for (let attempt = 0; crowded(position, attempt < PLACING_ATTEMPTS / 4 ? COMFORT_WIDTH : BODY_WIDTH); attempt++) {
      if (attempt === PLACING_ATTEMPTS) break;
      const { x, y } = levelPoint(random, FLOOR, wanderer.level);
      wanderer = { ...wanderer, x, y, target: { ...wanderer.target, x, y } };
      position = standingAt(wanderer);
    }
    placed.push(position);
    return { ...state, wanderer, position, random: random.state() };
  });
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
      velocity: STANDING,
      progress: FRESH,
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
      const { x, z } = seatPoint(seat, visitMoment(visit.elapsed, stay)!.feet);
      states[index] = { ...states[index], seat, yaw: seat.yaw, visit, position: { x, y: 0, z } };
    }
    states[index] = { ...states[index], random: random.state() };
  }
  return stepCrowd(spreadOut(states), 0, seats);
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
