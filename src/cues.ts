import type { Slide } from './scene';

type Mark = number | { onset: number };
type Cut<Name extends string> = {
  until: Name;
  build: (at: (name: Name, offset?: number) => number) => Slide;
};

/** Score a sequence from zero. Marks are absolute seconds or zero-based onset indices. */
export function soundtrack<Name extends string>(marks: Record<Name, Mark>, onsets: readonly number[] = []) {
  const times = new Map<string, number>();
  for (const [name, mark] of Object.entries<Mark>(marks)) {
    const time = typeof mark === 'number' ? mark : onsets[mark.onset];
    if (!Number.isFinite(time) || time < 0) throw new Error(`Invalid or missing time for cue "${name}"`);
    times.set(name, time);
  }
  function time(name: Name) {
    if (!times.has(name)) throw new Error(`Unknown cue "${name}"`);
    return times.get(name)!;
  }
  return (cuts: Cut<Name>[]) => cuts.map(({ until, build }, i) => {
    const start = i ? time(cuts[i - 1].until) : 0;
    const end = time(until);
    if (end <= start) throw new Error(`Cut "${until}" must follow ${start}s`);
    const slide = build((name, offset = 0) => {
      const t = time(name) + offset;
      if (!(t >= start && t < end)) throw new Error(`Cue "${name}" outside cut [${start}, ${end})`);
      return t - start;
    });
    if (slide.hidden || slide.steps.length || slide.narration.some(Boolean) || (slide.minimum ?? 0) > end - start)
      throw new Error(`Cut "${until}" needs a visible, unvoiced slide with no steps and a minimum that fits`);
    return { ...slide, hold: end - start };
  });
}
