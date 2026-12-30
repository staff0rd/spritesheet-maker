import { describe, expect, it } from "vitest";
import { planCrowd } from "../crowd/plan";
import { SEATED_WANDER, seats } from "./seating";
import { blendChair, blendWalker, startCrowd, stepCrowd, type WalkerState } from "./simulation";
import { Timeline } from "./timeline";

const all = seats(SEATED_WANDER.floor);
const TICK = 1 / 60;
const crowd = (seed: number) =>
  startCrowd(planCrowd(seed, 60, () => undefined, SEATED_WANDER).map((member) => ({ ...member, stride: 1.2 })), all);
const step = (states: WalkerState[]) => stepCrowd(states, TICK, all);

function run(ticks: number): WalkerState[][] {
  const history = [crowd(2)];
  while (history.length <= ticks) history.push(step(history[history.length - 1]));
  return history;
}

describe("stepCrowd", () => {
  it("does the same thing every time from the same seed", () => {
    expect(run(600)).toEqual(run(600));
  });

  it("replays exactly in reverse", () => {
    const history = run(1500);
    const timeline = new Timeline(crowd(2), step, { interval: 50, limit: 8 });
    timeline.at(1499);
    for (let tick = 1499; tick >= 0; tick -= 7) expect(timeline.at(tick).from).toEqual(history[tick]);
  });

  it("never seats two walkers in one chair, while walkers come and go", () => {
    const visits = new Set<string>();
    for (const states of run(3600)) {
      const taken = states.flatMap(({ seat }) => (seat ? [seat] : []));
      expect(new Set(taken).size).toBe(taken.length);
      states.forEach(({ seat }, index) => seat && visits.add(`${index}:${all.indexOf(seat)}`));
    }
    expect(visits.size).toBeGreaterThan(all.length);
  });

  it("moves walkers and chairs smoothly between ticks", () => {
    const history = run(1800);
    for (let tick = 1; tick < history.length; tick++) {
      history[tick].forEach((to, index) => {
        const from = history[tick - 1][index];
        const { position } = blendWalker(from, to, 0.5);
        expect(Math.hypot(position.x - from.position.x, position.z - from.position.z)).toBeLessThan(0.05);
        const [before, after] = [blendChair(from, to, 0), blendChair(from, to, 1)];
        if (before && after) expect(Math.abs(before.out - after.out)).toBeLessThan(0.05);
      });
    }
  });
});

describe("blendWalker", () => {
  const [state] = crowd(2);
  const posed = (clip: string, cycle: number, yaw = 0): WalkerState => ({ ...state, yaw, pose: { clip, cycle } });

  it("blends within a clip but not across a restart", () => {
    expect(blendWalker(posed("walk", 1), posed("walk", 1.02), 0.5).pose.cycle).toBeCloseTo(1.01);
    expect(blendWalker(posed("walk", 7.3), posed("walk", 0.01), 0.4).pose.cycle).toBe(7.3);
    expect(blendWalker(posed("walk", 7.3), posed("idle", 0), 0.6).pose).toEqual({ clip: "idle", cycle: 0 });
  });

  it("turns the short way round", () => {
    expect(blendWalker(posed("walk", 0, 3), posed("walk", 0, -3), 0.5).yaw).toBeCloseTo(Math.PI);
  });
});
