export type MotionPreset = 'subtle' | 'ad';
export type Region = [number, number, number, number];
export type Curve = [number, number, number, number];
export const settleCurve: Curve = [0.22, 0.8, 0.2, 1];

export const subtleCurve: Curve = [0.4, 0, 0.2, 1];

/** A path of descendant selectors. A box is local to the last node's border box. */
export interface CameraCrop {
  path: string[];
  box?: Region;
  /** Source dimensions for a scaled capture. Defaults to the node's CSS size. */
  size?: [number, number];
}

export interface CameraMove {
  preset?: MotionPreset;
  target: string | Region | CameraCrop;
  zoom?: number;
  duration?: number;
  /** Land at this second after the camera starts, instead of specifying duration. */
  arriveAt?: number;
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
    if (Array.isArray(target)) return target;
    const crop = typeof target === 'string' ? { path: [target] } : target;
    let node = layer;
    for (const selector of crop.path) {
      const child = node.querySelector<HTMLElement>(selector);
      if (!child) throw new Error(`Missing camera target: ${selector}`);
      node = child;
    }
    // Measure once in viewport space. DOM bounds already include ancestor
    // offsets, scroll and scale. Undo only the player's scale.
    const rect = node.getBoundingClientRect();
    const sx = w / bounds.width, sy = h / bounds.height;
    const left = (rect.left - bounds.left) * sx, top = (rect.top - bounds.top) * sy;
    const width = rect.width * sx, height = rect.height * sy;
    if (!crop.box) return [left, top, width, height];
    const [sw, sh] = crop.size ?? [node.offsetWidth, node.offsetHeight];
    const [x, y, cw, ch] = crop.box;
    if (![sw, sh, x, y, cw, ch].every(Number.isFinite) ||
        sw <= 0 || sh <= 0 || cw <= 0 || ch <= 0 || x < 0 || y < 0 || x + cw > sw || y + ch > sh)
      throw new Error('Camera crop must fit inside its source');
    return [left + x * width / sw, top + y * height / sh, cw * width / sw, ch * height / sh];
  };
  let seconds = 0;
  let transform = 'translate(0px, 0px) scale(1)';
  const frames: Keyframe[] = [];
  for (const move of moves) {
    const subtle = move.preset === 'subtle';
    const curve = move.easing ?? (subtle ? subtleCurve : settleCurve);
    frames.push({ transform, offset: seconds, easing: `cubic-bezier(${curve})` });
    const box = region(move.target);
    const crop = typeof move.target !== 'string' && !Array.isArray(move.target);
    if (crop && (!box[2] || !box[3])) throw new Error('Camera crop needs a visible target');
    const fit = crop ? Math.min(w / box[2], h / box[3]) : (subtle ? 1.15 : 1.42);
    const { x, y, k } = cameraFrame([w, h], [w, h], box, move.zoom ?? fit);
    transform = `translate(${x}px, ${y}px) scale(${k})`;
    if (move.arriveAt !== undefined) {
      if (move.duration !== undefined || !Number.isFinite(move.arriveAt) || move.arriveAt < seconds)
        throw new Error('Camera arriveAt must follow the previous hold and replaces duration');
      seconds = move.arriveAt;
    } else {
      seconds += move.duration ?? (subtle ? 2.4 : 1.84);
    }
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
  preset?: MotionPreset;
  easing?: Curve;
  zoom?: number;
  duration?: number;
  hold?: number;
  /** Zoom is relative to the original frame. The detail zoom multiplies it. */
  inset?: CameraMove & { zoom: number };
}

export function pushIn(target: CameraMove['target'], options: DetailOptions = {}): CameraMove[] {
  const { preset, inset, easing } = options;
  const subtle = preset === 'subtle';
  const { zoom = subtle ? 1.18 : 1.55, duration = subtle ? 2.4 : 1.61, hold = subtle ? 2 : 1.2 } = options;
  return [...(inset ? [{ preset, ...inset }] : []), {
    target, preset, easing, zoom: (inset?.zoom ?? 1) * zoom, duration, hold: Math.max(1.2, hold),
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
export function outcome(target: CameraMove['target'], options: Omit<CameraMove, 'target' | 'arriveAt'> & { back?: number } = {}): CameraMove[] {
  const subtle = options.preset === 'subtle';
  const { back = subtle ? 2.4 : 1.84, zoom = subtle ? 1.15 : 1.36,
    duration = subtle ? 2.6 : 2.19, hold = subtle ? 2 : 1.2, easing = subtle ? subtleCurve : undefined } = options;
  return [{ target, zoom, duration, hold, easing }, { target, zoom: 1, duration: back, easing }];
}
