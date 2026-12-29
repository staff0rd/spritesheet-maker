import { describe, expect, it } from "vitest";
import { createRandom } from "../core/random";
import { WANDER } from "../crowd/plan";
import { levelPoint, onLevel, pathClear, toScreen } from "../phaser/crowd";
import { ARRIVE_SECONDS, CHAIR, headingAt, TUCKED_CHAIR, routeToSeat, SEATED_WANDER, seatPoint, seats, TABLE_HALF, visitMoment } from "./seating";
import { screenToWorld } from "./world";

const { floor } = SEATED_WANDER;
const all = seats(floor);

describe("seats", () => {
  it("puts four around each table, facing its centre", () => {
    expect(all).toHaveLength(24);
    for (const seat of all) {
      const at = seatPoint(seat, { out: 1, across: 0 });
      expect(at.x + Math.sin(seat.yaw)).toBeCloseTo(seat.centre.x);
      expect(at.z + Math.cos(seat.yaw)).toBeCloseTo(seat.centre.z);
    }
  });

  it("is approached from clear floor, with a spot of its own for each seat", () => {
    for (const seat of all) expect(onLevel(floor, 0, seat.approach)).toBe(true);
    expect(new Set(all.map(({ approach: { x, y } }) => `${x.toFixed(3)},${y.toFixed(3)}`)).size).toBe(all.length);
  });

  it("can all be reached from somewhere on the floor", () => {
    const random = createRandom(4);
    for (const seat of all) {
      const reached = Array.from({ length: 60 }, () => routeToSeat(floor, levelPoint(random, floor, 0), [seat], random)).filter(Boolean);
      expect(reached.length).toBeGreaterThan(0);
    }
  });
});

describe("furniture", () => {
  it("keeps wanderers off the tables, on the ground of this scene only", () => {
    const table = toScreen(floor, { u: 0.64, v: 0.14 });
    const [before, after] = [toScreen(floor, { u: 0.52, v: 0.14 }), toScreen(floor, { u: 0.75, v: 0.14 })];
    expect(onLevel(floor, 0, table)).toBe(false);
    expect(pathClear(floor, 0, before, after)).toBe(false);
    expect(onLevel(WANDER.floor, 0, table)).toBe(true);
    expect(pathClear(WANDER.floor, 0, before, after)).toBe(true);
  });
});

describe("visitMoment", () => {
  const stay = 10;
  const total = 2 * ARRIVE_SECONDS + stay;
  const times = Array.from({ length: Math.floor(total / 0.01) }, (_, index) => index * 0.01);

  it("starts and ends behind a tucked-in chair, where walkers arrive", () => {
    const start = visitMoment(0, stay)!;
    expect(start.chair).toBe(TUCKED_CHAIR);
    const at = seatPoint(all[0], start.feet);
    const approach = screenToWorld(floor, all[0].approach);
    expect(at.x).toBeCloseTo(approach.x);
    expect(at.z).toBeCloseTo(approach.z);
    expect(visitMoment(total - 1e-6, stay)!.feet.out).toBeCloseTo(start.feet.out, 3);
    expect(visitMoment(total, stay)).toBeUndefined();
  });

  it("stays seated at the table for the whole stay", () => {
    for (let t = ARRIVE_SECONDS + 0.01; t < ARRIVE_SECONDS + stay; t += 0.5) {
      expect(visitMoment(t, stay)).toMatchObject({ clip: "seated", feet: { across: 0 }, heading: { out: -1, across: 0 } });
      expect(visitMoment(t, stay)!.chair).toBeGreaterThan(TUCKED_CHAIR + 0.2);
    }
  });

  it("tucks empty seats under the table, clear of the chairs either side", () => {
    const front = TUCKED_CHAIR - CHAIR.depth / 2;
    expect(front).toBeLessThan(TABLE_HALF - 0.2);
    expect(front).toBeGreaterThan(CHAIR.width / 2);
    expect(TUCKED_CHAIR + CHAIR.depth / 2).toBeGreaterThan(TABLE_HALF);
  });

  it("never jumps", () => {
    let previous = visitMoment(0, stay)!;
    for (const t of times) {
      const moment = visitMoment(t, stay)!;
      expect(Math.abs(moment.chair - previous.chair)).toBeLessThan(0.03);
      expect(Math.hypot(moment.feet.out - previous.feet.out, moment.feet.across - previous.feet.across)).toBeLessThan(0.03);
      previous = moment;
    }
  });

  it("only moves the chair with hands on it", () => {
    let previous = visitMoment(0, stay)!;
    const moved = new Set<string>();
    for (const t of times) {
      const moment = visitMoment(t, stay)!;
      if (Math.abs(moment.chair - previous.chair) > 1e-9 && moment.clip === previous.clip) moved.add(moment.clip);
      previous = moment;
    }
    expect([...moved].sort()).toEqual(["haul", "scoot"]);
  });

  it("walks forwards round the chair both ways, clear of it", () => {
    let previous = visitMoment(0, stay)!;
    for (const t of times) {
      const moment = visitMoment(t, stay)!;
      if (moment.clip === "walk" && previous.clip === "walk") {
        const step = { out: moment.feet.out - previous.feet.out, across: moment.feet.across - previous.feet.across };
        expect(step.out * moment.heading.out + step.across * moment.heading.across).toBeGreaterThanOrEqual(0);
        expect(moment.walked!).toBeGreaterThanOrEqual(previous.walked!);
        const besideChair = Math.abs(moment.feet.out - moment.chair) < CHAIR.depth / 2;
        if (besideChair) expect(moment.feet.across).toBeGreaterThan(CHAIR.width / 2 + 0.2);
      }
      previous = moment;
    }
  });
});

describe("headingAt", () => {
  it("faces the table from every side", () => {
    for (const seat of all) {
      const turn = headingAt(seat, { out: -1, across: 0 }) - seat.yaw;
      expect(Math.cos(turn)).toBeCloseTo(1);
    }
  });
});
