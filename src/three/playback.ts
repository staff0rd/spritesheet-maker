import { element } from "../crowd/controls";

/** Mounts the pause, reverse and speed controls. */
export function mountPlayback(): { advance: (seconds: number) => number; showTime: (seconds: number) => void } {
  const pause = element<HTMLButtonElement>("pause");
  const reverse = element<HTMLButtonElement>("reverse");
  const speed = element<HTMLSelectElement>("speed");
  const time = element<HTMLOutputElement>("time");
  let paused = false;
  let reversed = false;

  pause.addEventListener("click", () => {
    paused = !paused;
    pause.textContent = paused ? "▶ Play" : "⏸ Pause";
  });
  reverse.addEventListener("click", () => {
    reversed = !reversed;
    reverse.setAttribute("aria-pressed", String(reversed));
  });

  return {
    /** How far the scene's clock moves in this much real time. */
    advance: (seconds) => (paused ? 0 : seconds * Number(speed.value) * (reversed ? -1 : 1)),
    showTime: (seconds) => {
      const text = `${seconds.toFixed(1)} s`;
      if (time.value !== text) time.value = text;
    },
  };
}
