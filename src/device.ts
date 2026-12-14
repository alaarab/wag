export interface DeviceFrame {
  preset: 'phone' | 'tablet' | 'laptop';
  /** Opacity of the glass highlight, from 0 to 1. */
  reflection?: number;
  /** Depth of the cast shadow. */
  depth?: number;
}

// Measurements in hundredths of the screen's short side.
const frames = {
  phone: { bezel: 4, radius: 11, edge: 1.4 },
  tablet: { bezel: 5, radius: 3, edge: 1 },
  laptop: { bezel: 3, radius: 1, edge: 0.7 },
};

/** Wrap the player's own media so video playback and recording keep the same clock. */
export function frameDevice(root: HTMLElement, media: HTMLElement, frame: DeviceFrame) {
  const { preset, reflection = 0.13, depth = 1 } = frame;
  const { bezel, radius, edge } = frames[preset];
  const part = (css: string) => {
    const node = document.createElement('div');
    node.style.cssText = 'position:absolute;pointer-events:none;' + css;
    root.append(node);
    return node;
  };
  const metal = 'linear-gradient(125deg,#fbfdff,#535963 23%,#ccd2dc 52%,#383d48 78%,#bdc3cd)';
  const shell = part(`inset:-${bezel}em;border-radius:${radius + bezel}em;background:${metal}`);
  const d = Math.max(0, depth);
  shell.style.boxShadow = `0 1em 0 #353942,0 ${4 * d}em ${6 * d}em #0004,0 ${10 * d}em ${16 * d}em #0003`;
  part(`inset:-${bezel - edge}em;border-radius:${radius + bezel - edge}em;background:#101115`);
  if (preset === 'laptop') {
    part(`top:calc(100% + 2em);left:-10%;width:120%;height:4em;border-radius:0 0 5em 5em;
      background:linear-gradient(#f6f8fa,#9ca3ac 34%,#494f58 90%)`);
    part('top:calc(100% + 2em);left:42%;width:16%;height:1.4em;border-radius:0 0 2em 2em;background:#646973');
  } else if (preset === 'phone') {
    part('top:-2.8em;left:40%;width:20%;height:1.1em;border-radius:1em;background:#373b41');
    part('right:-4.8em;top:28%;height:14%;width:1em;border-radius:1em;background:' + metal);
  }
  const glass = part(`inset:0;overflow:hidden;border-radius:${radius}em;background:#101115;pointer-events:inherit`);
  glass.append(media);
  const shine = part(`inset:0;border-radius:${radius}em;opacity:${reflection};
    background:linear-gradient(120deg,white,transparent 34%,#fff7 45%,transparent 45.2%)`);
  shine.style.backgroundSize = '150% 100%';
  return (width: number, height: number, yaw: number) => {
    root.style.fontSize = Math.min(width, height) / 100 + 'px';
    shine.style.backgroundPosition = 50 + yaw + '% 0';
  };
}
