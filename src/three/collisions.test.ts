import { describe, expect, it } from "vitest";
import { planCrowd } from "../crowd/plan";
import { toScreen } from "../phaser/crowd";
import { BODY_HEIGHT, BODY_WIDTH } from "./avoidance";
import { SEATED_WANDER, seats } from "./seating";
import { startCrowd, stepCrowd, type WalkerState } from "./simulation";
import { screenToWorld } from "./world";

const all = seats(SEATED_WANDER.floor);
const TICK = 1 / 60;
const crowd = (seed: number, size = 60) =>
  startCrowd(planCrowd(seed, size, () => undefined, SEATED_WANDER).map((member) => ({ ...member, stride: 1.2 })), all);
const step = (states: WalkerState[]) => stepCrowd(states, TICK, all);

describe("collisions", () => {
  const { minPause } = SEATED_WANDER;
  const closestPair = (states: WalkerState[]): number => {
    let closest = Infinity;
    states.forEach(({ position: a }, index) => {
      for (const { position: b } of states.slice(index + 1)) {
        if (Math.abs(a.y - b.y) < BODY_HEIGHT) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
      }
    });
    return closest;
  };

  it.each([
    [60, 1, 3600],
    [200, 2, 3600],
    [500, 3, 1200],
  ])("never lets %i people overlap, wherever they walk or sit", { timeout: 30_000 }, (size, seed, ticks) => {
    let states = crowd(seed, size);
    for (let tick = 0; tick < ticks; tick++) {
      if (tick % 3 === 0) expect(closestPair(states)).toBeGreaterThan(BODY_WIDTH - 1e-6);
      states = step(states);
    }
  });

  it("keeps a busy crowd moving, on the floors and the stairs", { timeout: 30_000 }, () => {
    let states = crowd(5, 200);
    const waits = states.map(() => 0);
    const levels = states.map(({ wanderer }) => new Set([wanderer.level]));
    let longest = 0;
    for (let tick = 0; tick < 7200; tick++) {
      const next = step(states);
      next.forEach((state, index) => {
        const { x, z } = states[index].position;
        const still = state.position.x === x && state.position.z === z && !state.visit && state.wanderer.pause <= 0;
        waits[index] = still ? waits[index] + TICK : 0;
        longest = Math.max(longest, waits[index]);
        levels[index].add(state.wanderer.level);
      });
      states = next;
    }
    expect(longest).toBeLessThan(10);
    expect(levels.filter(({ size }) => size > 1).length).toBeGreaterThan(20);
  });

  it("has two people walking at each other pass, and both arrive", () => {
    const [a, b] = crowd(2);
    const at = (state: WalkerState, u: number, towards: number): WalkerState => {
      const here = toScreen(SEATED_WANDER.floor, { u, v: 0.62 });
      const target = { ...toScreen(SEATED_WANDER.floor, { u: towards, v: 0.62 }), z: 0, level: 0 };
      const { x, z } = screenToWorld(SEATED_WANDER.floor, here);
      const wanderer = { ...state.wanderer, ...here, z: 0, level: 0, pause: 0, target, route: [] };
      return { ...state, wanderer, position: { x, y: 0, z }, seat: undefined, visit: undefined };
    };
    let states = [at(a, 0.4, 0.8), at(b, 0.8, 0.4)];
    const goals = states.map(({ wanderer }) => wanderer.target);
    for (let tick = 0; tick < 1200 && states.some(({ wanderer }) => wanderer.pause <= 0); tick++) {
      states = step(states);
      expect(closestPair(states)).toBeGreaterThan(BODY_WIDTH);
      states = states.map((state) => (state.wanderer.pause > 0 ? { ...state, wanderer: { ...state.wanderer, pause: minPause } } : state));
    }
    states.forEach(({ wanderer }, index) => {
      expect(wanderer.x).toBeCloseTo(goals[index].x);
      expect(wanderer.y).toBeCloseTo(goals[index].y);
    });
  });
});
