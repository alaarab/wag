export type Region = [number, number, number, number];
export type Curve = [number, number, number, number];
export const settleCurve: Curve = [0.22, 0.8, 0.2, 1];

export interface CameraMove {
  target: string | Region;
  zoom?: number;
  duration?: number;
  easing?: Curve;
  hold?: number;
}

/** Center a source region, preserving letterboxing on any axis that still fits. */
export function cameraFrame([width, height]: number[], [w, h]: number[], [x, y, rw, rh]: Region, zoom: number) {
  const k = Math.min(width / w, height / h) * Math.max(1, zoom);
  const offset = (room: number, size: number, center: number) =>
    size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, room / 2 - center * k));
  return { x: offset(width, w * k, x + rw / 2), y: offset(height, h * k, y + rh / 2), w: w * k, h: h * k, k };
}

/** Pass a full-size, untransformed child of the viewport. Measure all targets before moving it. */
export function follow(layer: HTMLElement, moves: CameraMove[], delay = 0) {
  const { clientWidth: w, clientHeight: h } = layer;
  const bounds = layer.getBoundingClientRect();
  if (!w || !h || !bounds.width || !bounds.height) throw new Error('follow needs a visible layer with a size');
  const region = (target: CameraMove['target']): Region => {
    if (typeof target !== 'string') return target;
    const rect = layer.querySelector(target)?.getBoundingClientRect();
    if (!rect) throw new Error(`Missing camera target: ${target}`);
    const sx = w / bounds.width, sy = h / bounds.height;
    return [(rect.left - bounds.left) * sx, (rect.top - bounds.top) * sy, rect.width * sx, rect.height * sy];
  };
  let seconds = 0;
  let transform = 'translate(0px, 0px) scale(1)';
  const frames: Keyframe[] = [];
  for (const move of moves) {
    frames.push({ transform, offset: seconds, easing: `cubic-bezier(${move.easing ?? settleCurve})` });
    const { x, y, k } = cameraFrame([w, h], [w, h], region(move.target), move.zoom ?? 1.42);
    transform = `translate(${x}px, ${y}px) scale(${k})`;
    seconds += move.duration ?? 1.84;
    frames.push({ transform, offset: seconds });
    seconds += move.hold ?? 0;
  }
  if (!frames.length) return;
  frames.push({ transform, offset: seconds });
  for (const frame of frames) frame.offset = seconds ? frame.offset! / seconds : 1;
  layer.parentElement!.style.overflow = 'hidden';
  layer.style.transformOrigin = '0 0';
  return layer.animate(frames, { duration: seconds * 1000, delay: delay * 1000, fill: 'both' });
}

export interface DetailOptions {
  zoom?: number;
  duration?: number;
  hold?: number;
  /** Zoom is relative to the original frame. The detail zoom multiplies it. */
  inset?: CameraMove & { zoom: number };
}

export function pushIn(target: CameraMove['target'], options: DetailOptions = {}): CameraMove[] {
  const { inset, zoom = 1.55, duration = 1.61, hold = 1.2 } = options;
  return [...(inset ? [inset] : []), {
    target, zoom: (inset?.zoom ?? 1) * zoom, duration, hold: Math.max(1.2, hold),
  }];
}

/** Reveal status rows in order. Return the time when the last one has settled. */
export function revealRows(rows: Iterable<Element>, delay = 0, gap = 0.58, duration = 0.32) {
  let end = delay;
  for (const [i, row] of Array.from(rows).entries()) {
    const start = delay + i * gap;
    row.animate([{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }],
      { delay: start * 1000, duration: duration * 1000, fill: 'both', easing: 'ease-out' });
    end = start + duration;
  }
  return end;
}

/** Follow the outcome and then return to the starting frame. */
export function outcome(target: CameraMove['target'], options: Omit<CameraMove, 'target'> & { back?: number } = {}): CameraMove[] {
  const { back = 1.84, zoom = 1.36, duration = 2.19, hold = 1.2, easing } = options;
  return [{ target, zoom, duration, hold, easing }, { target, zoom: 1, duration: back, easing }];
}
