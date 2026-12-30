import type { WorldPoint } from "./world";

/** The closest two people's centres may come: as near as neighbours sit at a table. */
export const BODY_WIDTH = 0.575;
/** The gap people try to leave when they have the room. */
export const COMFORT_WIDTH = 0.75;
/** Just under the height of a landing, so people beside the stairs don't block those on them. */
export const BODY_HEIGHT = 1.7;
const SIGHT = 2.4;
const HORIZON_SECONDS = 1.6;
// Everyone tries their right first, so people meeting head-on pass instead of mirroring each other.
const TURNS = [0, -0.25, 0.25, -0.5, 0.5, -0.85, 0.85, -1.2, 1.2, -1.5, 1.5, -1.9, 1.9, -2.5, 2.5, Math.PI];
const COLLISION_COST = 3;
const WAIT_COST = 1.2;
/** How much worse things must look to stop someone walking than to keep someone waiting. */
const MOMENTUM = 3.5;
const SWERVE_COST = 0.8;
/** Room someone standing still needs before setting off, so nobody shuffles forward a frame at a time. */
const SETTING_OFF = 0.3;

export interface Flat {
  x: number;
  z: number;
}

export interface Body {
  position: WorldPoint;
  velocity: Flat;
  /** Using a chair, on a path that neighbouring chairs' paths are already clear of. */
  visiting: boolean;
}

/** Whether moving there would bring someone into another person, or further into one they already touch. */
export function bumps(from: Flat, to: Flat, others: readonly Body[]): boolean {
  return others.some(({ position }) => {
    const after = Math.hypot(to.x - position.x, to.z - position.z);
    return after < BODY_WIDTH && after < Math.hypot(from.x - position.x, from.z - position.z);
  });
}

/** Finds who is near whom. Bodies can be updated in place while everyone takes one small step. */
export class Neighbourhood {
  private readonly cells = new Map<number, number[]>();

  constructor(readonly bodies: Body[]) {
    bodies.forEach(({ position }, index) => {
      const key = this.key(Math.floor(position.x / SIGHT), Math.floor(position.z / SIGHT));
      const cell = this.cells.get(key);
      if (cell) cell.push(index);
      else this.cells.set(key, [index]);
    });
  }

  private key(column: number, row: number): number {
    return column * 4096 + row;
  }

  near(index: number, reach = SIGHT): number[] {
    const { x, y, z } = this.bodies[index].position;
    const column = Math.floor(x / SIGHT);
    const row = Math.floor(z / SIGHT);
    const found: number[] = [];
    for (let c = column - 1; c <= column + 1; c++) {
      for (let r = row - 1; r <= row + 1; r++) {
        for (const other of this.cells.get(this.key(c, r)) ?? []) {
          const { position } = this.bodies[other];
          if (other === index || Math.abs(position.y - y) >= BODY_HEIGHT) continue;
          if (Math.hypot(position.x - x, position.z - z) < reach) found.push(other);
        }
      }
    }
    return found;
  }
}

/** Seconds until two people moving steadily come uncomfortably close. */
function secondsToMeet(from: Flat, velocity: Flat, other: Body, comfort: number): number {
  const x = other.position.x - from.x;
  const z = other.position.z - from.z;
  const vx = velocity.x - other.velocity.x;
  const vz = velocity.z - other.velocity.z;
  const closing = x * vx + z * vz;
  if (closing <= 0) return Infinity;
  const gap = x * x + z * z - comfort * comfort;
  if (gap <= 0) return 0;
  const speed = vx * vx + vz * vz;
  const root = closing * closing - speed * gap;
  return root < 0 ? Infinity : (closing - Math.sqrt(root)) / speed;
}

interface Steering {
  from: Flat;
  goal: Flat;
  velocity: Flat;
  seconds: number;
  /** Walking speed along a direction. */
  speed: (direction: Flat) => number;
  allowed: (point: Flat) => boolean;
  others: readonly Body[];
  /** From 0 to 1: how far to give up on leaving a comfortable gap, or on waiting for one. */
  impatience: number;
}

/** The next small step towards a goal around everyone else, or undefined to wait. */
export function steer({ from, goal, velocity, seconds, speed, allowed, others, impatience }: Steering): Flat | undefined {
  const away = { x: goal.x - from.x, z: goal.z - from.z };
  const distance = Math.hypot(away.x, away.z);
  const heading = Math.atan2(away.x, away.z);
  const moving = velocity.x !== 0 || velocity.z !== 0;
  const previous = Math.atan2(velocity.x, velocity.z);

  const comfort = COMFORT_WIDTH + (BODY_WIDTH - COMFORT_WIDTH) * impatience;

  const risk = (going: Flat, until: number): number => {
    let soonest = Infinity;
    for (const other of others) soonest = Math.min(soonest, secondsToMeet(from, going, other, comfort));
    return soonest < Math.min(HORIZON_SECONDS, until) ? COLLISION_COST * (1 - soonest / HORIZON_SECONDS) : 0;
  };

  let best: Flat | undefined;
  let least = WAIT_COST + (moving ? MOMENTUM : 0) + COLLISION_COST * impatience;
  for (const turn of TURNS) {
    if (Math.abs(turn) >= least) continue;
    const direction = { x: Math.sin(heading + turn), z: Math.cos(heading + turn) };
    const pace = speed(direction);
    const length = Math.min(pace * seconds, distance);
    const to =
      turn === 0 && length === distance ? { ...goal } : { x: from.x + direction.x * length, z: from.z + direction.z * length };
    if (!allowed(to) || bumps(from, to, others)) continue;
    if (!moving) {
      const stride = Math.min(SETTING_OFF * (1 - 0.7 * impatience), distance);
      const ahead = { x: from.x + direction.x * stride, z: from.z + direction.z * stride };
      if (!allowed(ahead) || bumps(from, ahead, others)) continue;
    }
    const danger = risk({ x: direction.x * pace, z: direction.z * pace }, distance / pace);
    const change = heading + turn - previous;
    const swerve = moving ? SWERVE_COST * Math.abs(Math.atan2(Math.sin(change), Math.cos(change))) : 0;
    const cost = Math.abs(turn) + danger + swerve;
    if (cost < least) {
      least = cost;
      best = to;
    }
  }
  return best;
}

/** The next small step along a line that must not be left, or undefined to queue. */
export function followLine({ from, goal, velocity, seconds, speed, others }: Omit<Steering, "allowed" | "impatience">): Flat | undefined {
  const distance = Math.hypot(goal.x - from.x, goal.z - from.z);
  if (distance === 0) return goal;
  const direction = { x: (goal.x - from.x) / distance, z: (goal.z - from.z) / distance };
  const ahead = (length: number): Flat =>
    length >= distance ? { ...goal } : { x: from.x + direction.x * length, z: from.z + direction.z * length };
  const to = ahead(speed(direction) * seconds);
  const moving = velocity.x !== 0 || velocity.z !== 0;
  return bumps(from, to, others) || (!moving && bumps(from, ahead(SETTING_OFF), others)) ? undefined : to;
}
