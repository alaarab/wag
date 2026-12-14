import type { MotionPreset } from './camera';

export interface HeadlineOptions {
  preset?: MotionPreset;
  delay?: number;
  dim?: number;
  blur?: number;
  soften?: number;
  rise?: number;
  wordBlur?: number;
  stagger?: number;
  reveal?: number;
  swapAt?: number;
  swap?: number;
  hold?: number;
  fade?: number;
  font?: string;
  size?: number;
  color?: string;
}

/** Two full-size screen layers inside a stationary viewport. Animate cameras on their children. */
export function headlineChange(root: HTMLElement, before: HTMLElement, after: HTMLElement, line: string, options: HeadlineOptions = {}) {
  const { delay = 0, dim = 0.42, blur = 9, soften = 0.81, rise = 6, wordBlur = 6,
    stagger = 0.127, reveal = 0.71, swapAt = 0.58, swap = 0.58, hold = 0.3, fade = 0.41 } =
    options.preset === 'subtle'
      ? { blur: 0, wordBlur: 0, rise: 0, stagger: 0, soften: 1, reveal: 0.9, swap: 0.85, fade: 0.6, ...options }
      : options;
  const words = line.trim().split(/\s+/);
  const out = Math.max(soften, swapAt + swap, (words.length - 1) * stagger + reveal) + hold;
  const duration = out + fade;
  const timing = (start: number, length: number): KeyframeAnimationOptions =>
    ({ delay: (delay + start) * 1000, duration: length * 1000, fill: 'both', easing: 'ease-out' });
  const ui = document.createElement('div');
  const title = document.createElement('div');
  ui.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  title.style.cssText = 'position:absolute;inset:6%;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;column-gap:.25em;pointer-events:none';
  title.style.fontFamily = options.font ?? 'inherit';
  title.style.fontSize = (options.size ?? root.clientWidth * 0.044) + 'px';
  title.style.color = options.color ?? 'inherit';
  for (const screen of [before, after]) {
    screen.style.position = 'absolute';
    screen.style.inset = '0';
    ui.append(screen);
  }
  root.append(ui, title);
  const clear = { opacity: 1, filter: 'blur(0px)' };
  const soft = { opacity: dim, filter: `blur(${blur}px)` };
  ui.animate([clear, { ...soft, offset: soften / duration }, { ...soft, offset: out / duration }, clear],
    { ...timing(0, duration), easing: 'linear' });
  before.animate({ opacity: [1, 0] }, timing(swapAt, swap));
  after.animate({ opacity: [0, 1] }, timing(swapAt, swap));
  words.forEach((word, i) => {
    const span = document.createElement('span');
    span.textContent = word;
    title.append(span);
    span.animate([{ opacity: 0, transform: `translateY(${rise}px)`, filter: `blur(${wordBlur}px)` },
      { ...clear, transform: 'translateY(0px)' }], timing(i * stagger, reveal));
  });
  title.animate({ opacity: [1, 0] }, timing(out, fade));
  return delay + duration;
}
