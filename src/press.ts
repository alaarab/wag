import type { MotionPreset } from './camera';

export interface PressStop {
  x: number;
  y: number;
  click?: boolean;
  /** Selector inside the slide. Only a visual effect, never an actual click. */
  target?: string;
  wait?: number;
}

/** Animate the cursor and the pressed controls on the same clock. */
export function pressPath(scope: HTMLElement, arrow: Element, stops: PressStop[], delay: number, again: boolean, fade = false, preset: MotionPreset = 'ad') {
  const subtle = preset === 'subtle';
  const scaleDown = subtle ? 0.96 : 0.88;
  const dim = subtle ? 0.93 : 0.78;
  if (!stops.length) return;
  const frames: Keyframe[] = [];
  const controls = new Map<Element, Keyframe[]>();
  let time = 0;
  let released = 0;
  for (const [i, stop] of stops.entries()) {
    const transform = `translate(${stop.x}px, ${stop.y}px)`;
    if (i) time += subtle ? 1.35 : 1.04;
    frames.push({ transform, offset: time });
    if (stop.click) {
      const button = stop.target ? scope.querySelector(stop.target) : null;
      if (stop.target && !button) throw new Error(`Missing press target: ${stop.target}`);
      const keys = button ? controls.get(button) ?? [] : [];
      if (button) controls.set(button, keys);
      for (const [at, scale, brightness] of [[0, 1, 1], [0.09, scaleDown, dim], [0.22, scaleDown, dim], [0.29, 1, 1]]) {
        frames.push({ transform: `${transform} scale(${scale})`, offset: time + at });
        keys.push({ filter: `brightness(${brightness})`, offset: time + at });
      }
      time += 0.29;
      released = time;
    }
    time += stop.wait ?? 0.5;
    frames.push({ transform, offset: time, easing: 'cubic-bezier(.5,0,.2,1)' });
  }
  const animations: Animation[] = [];
  const play = (node: Element, path: Keyframe[]) => {
    const normalized = path.map(frame => ({ ...frame, offset: time ? frame.offset! / time : 0 }));
    animations.push(node.animate(normalized, {
      delay: delay * 1000, duration: time * 1000, iterations: again ? Infinity : 1, fill: 'both',
    }));
  };
  play(arrow, frames);
  for (const [button, path] of controls) play(button, path);
  animations.push(arrow.animate({ opacity: [0, 1] }, { duration: 180, delay: delay * 1000, fill: 'both' }));
  if (fade && !again) {
    const end = stops.at(-1)?.click ? released : time;
    animations.push(arrow.animate({ opacity: [1, 0] }, { duration: 180, delay: (delay + end) * 1000, fill: 'forwards' }));
  }
  return () => animations.forEach(a => a.cancel());
}
