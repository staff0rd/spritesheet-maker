interface Moment<State> {
  from: State;
  to: State;
  /** How far between the two states, from 0 to 1. */
  blend: number;
}

/**
 * Plays a pure step function forwards or backwards. Earlier states are replayed from checkpoints, which are
 * spaced further apart as they pile up, so any moment since the start stays reachable in bounded memory.
 */
export class Timeline<State> {
  private readonly step: (state: State) => State;
  private readonly limit: number;
  private interval: number;
  private checkpoints: State[];
  private segment: { start: number; states: State[] };

  constructor(initial: State, step: (state: State) => State, { interval = 60, limit = 600 } = {}) {
    this.step = step;
    this.interval = interval;
    this.limit = limit;
    this.checkpoints = [initial];
    this.segment = { start: 0, states: [initial] };
  }

  at(ticks: number): Moment<State> {
    const tick = Math.floor(ticks);
    for (;;) {
      const index = Math.min(Math.floor(tick / this.interval), this.checkpoints.length - 1);
      const start = index * this.interval;
      if (this.segment.start !== start) this.segment = { start, states: [this.checkpoints[index]] };
      const { states } = this.segment;
      const offset = tick - start;
      while (states.length <= Math.min(offset + 1, this.interval)) states.push(this.step(states[states.length - 1]));
      if (states.length > this.interval && index === this.checkpoints.length - 1) this.remember(states[this.interval]);
      if (offset + 1 < states.length) return { from: states[offset], to: states[offset + 1], blend: ticks - tick };
    }
  }

  private remember(state: State): void {
    this.checkpoints.push(state);
    if (this.checkpoints.length <= this.limit) return;
    this.checkpoints = this.checkpoints.filter((_, index) => index % 2 === 0);
    this.interval *= 2;
  }
}
