import { describe, expect, it, vi } from "vitest";
import { Timeline } from "./timeline";

const next = (value: number): number => (value * 31 + 7) % 1009;

function expected(tick: number): number {
  let value = 5;
  for (let index = 0; index < tick; index++) value = next(value);
  return value;
}

describe("Timeline", () => {
  it("gives the states either side of a moment", () => {
    expect(new Timeline(5, next).at(2.25)).toEqual({ from: expected(2), to: expected(3), blend: 0.25 });
  });

  it("plays back exactly what it played forwards, past thinned checkpoints", () => {
    const timeline = new Timeline(5, next, { interval: 4, limit: 6 });
    const ticks = Array.from({ length: 300 }, (_, tick) => tick);
    for (const tick of [...ticks, ...ticks.reverse()]) {
      expect(timeline.at(tick)).toEqual({ from: expected(tick), to: expected(tick + 1), blend: 0 });
    }
  });

  it("can skip over whole segments", () => {
    const timeline = new Timeline(5, next, { interval: 4, limit: 6 });
    for (const tick of [3, 90, 7, 91, 0]) expect(timeline.at(tick).from).toBe(expected(tick));
  });

  it("does not step again while paused, even at a checkpoint", () => {
    const step = vi.fn(next);
    const timeline = new Timeline(5, step, { interval: 4 });
    for (const tick of [3, 4]) {
      timeline.at(tick);
      step.mockClear();
      timeline.at(tick);
      expect(step).not.toHaveBeenCalled();
    }
  });
});
