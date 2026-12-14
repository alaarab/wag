// Three sizes of the same fictional sound player. Swap the SVG for a 2× capture.
import { aurora, cols, deck, device, fresh, headline, look, page, seedOr, slide, text, type DeviceFrame } from 'wag';

const t = fresh(seedOr('dawn radio'), { mood: 'warm', dark: true });
const [copy, stage] = cols(page('wide'), [2, 3], 40);

function player(w: number, h: number) {
  const bars = Array.from({ length: 53 }, (_, i) => {
    const height = 4 + 30 * Math.abs(Math.sin(i * 0.41) * Math.cos(i * 0.73));
    return `<rect x="${i * 5}" y="${-height / 2}" width="3" height="${height}" rx="1.5" fill="${i < 32 ? t.accent : t.faint}"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${2*w}" height="${2*h}">
    <rect width="100%" height="100%" fill="${t.bg}"/>
    <svg width="100%" height="65%" viewBox="0 0 600 400" preserveAspectRatio="none">
      <rect width="600" height="400" fill="${t.accent}"/>
      <path fill="${t.bg}" opacity=".35" d="M0 120L180 210L310 130L430 180L600 80V400H0Z"/>
      <path fill="${t.bg}" opacity=".55" d="M0 180L300 300L600 140V400H0Z"/>
      <path fill="${t.bg}" d="M0 260Q290 420 600 215V400H0Z"/>
    </svg>
    <circle cx="50%" cy="23%" r="${h*.105}" fill="${t.ink}"/>
    <g transform="translate(${w/2} ${h*.67}) scale(${Math.min(w/320,h/360)})">
      <g transform="translate(-131 0)">${bars.join('')}</g>
      <circle cy="64" r="28" fill="${t.accent}"/>
      <path fill="${t.bg}" d="M-6 52L12 64L-6 76Z"/>
      <path fill="${t.ink}" d="M-74 54V74L-90 64Z M74 54V74L90 64Z"/>
    </g></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

function shot(preset: DeviceFrame['preset'], title: string, w: number, h: number) {
  const x = stage.x + (stage.w - w) / 2;
  const y = stage.y + (stage.h - h) / 2;
  return slide({ title: preset, hold: 3 }, [
    aurora({ theme: t, strength: 0.7 }),
    text(title, { ...headline(t), ...copy, fontSize: 76, valign: 'middle', align: 'left' }),
    device(player(w, h), {
      id: preset, preset, x, y, w, h, rotate: preset === 'phone' ? 5 : -2,
      tiltY: -10, enter: { tiltY: -32, dy: 26, scale: 0.92 },
      motion: { type: 'tween', duration: 1.7, ease: 'easeOut' },
    }),
  ]);
}

export default deck({ ...look(t), assets: '/devices', transition: 'none', video: { tail: 0 } }, [
  shot('phone', 'On the\ntrain.', 240, 508),
  shot('tablet', 'On the\nsofa.', 504, 378),
  shot('laptop', 'Same\nsong.', 544, 306),
]);
