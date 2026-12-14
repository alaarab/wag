import { canvas, deck, follow, fresh, look, revealRows, scene, seedOr, slide, soundtrack } from 'wag';
import hits from './pulse.json';

const t = fresh(seedOr('pulse'), { mood: 'cool' });
const score = soundtrack({ intro: 0, lift: { onset: 1 }, drop: { onset: 2 }, reveal: { onset: 3 }, zoom: { onset: 4 }, end: 6 }, hits);

function card(title: string, answer: string, reveal: number, zoom: number) {
  return slide({ title }, [
    scene(canvas('wide'), root => {
      const ui = document.createElement('div');
      ui.style.cssText = `width:100%;height:100%;display:grid;place-content:center;gap:28px;text-align:center;color:${t.ink};font:600 52px ${t.body}`;
      const label = document.createElement('div');
      label.textContent = title;
      const result = document.createElement('strong');
      result.style.cssText = `color:${t.accent};font:700 94px ${t.display}`;
      result.textContent = answer;
      ui.append(label, result);
      root.append(ui);
      follow(ui, [{ target: 'strong', zoom: 1.26, duration: 0.72 }], zoom);
      revealRows([result], reveal);
    }),
  ]);
}

export default deck({ ...look(t), transition: 'none', assets: '/pulse',
  video: { music: '/pulse/chime.wav', tail: 0 } }, score([
  { until: 'drop', build: at => card('Mix 07', 'Ready to play?', at('intro'), at('lift')) },
  { until: 'end', build: at => card('Mix 07', 'On air', at('reveal'), at('zoom')) },
]));
