import { canvas, deck, follow, fresh, look, scene, seedOr, slide } from 'wag';

const t = fresh(seedOr('focus'), { mood: 'cool' });

export default deck({ ...look(t), transition: 'none', assets: '/focus', video: { tail: 0 } }, [
  slide({ title: 'Find the master', hold: 7 }, [
    scene(canvas('wide'), root => {
      function add(parent: HTMLElement, name: string, style: string, label = '') {
        const el = document.createElement('div');
        el.className = name;
        el.style.cssText = style;
        el.textContent = label;
        parent.append(el);
        return el;
      }
      const ui = add(root, 'ui', `width:100%;height:100%;display:grid;place-items:center;color:${t.ink};font:600 30px ${t.body}`);
      const studio = add(ui, 'studio', `width:78%;height:72%;background:${t.panel};border-radius:28px;box-shadow:${t.shadow};display:grid;grid-template-columns:34% 66%;align-items:center`);
      const nav = add(studio, 'nav', 'padding-left:16%;display:grid;gap:28px');
      add(nav, 'title', `font:700 48px ${t.display}`, 'Studio');
      for (const label of ['Sessions', 'Mixes', 'Exports']) {
        add(nav, 'link', `color:${label === 'Mixes' ? t.accent : t.dim}`, label);
      }
      const panel = add(studio, 'mixes', `width:90%;background:${t.bg};border-radius:18px;display:grid;gap:16px;padding:28px;box-sizing:border-box`);
      add(panel, 'title', `font:500 24px ${t.mono};color:${t.dim}`, 'RECENT MIXES');
      for (const [name, status] of [['Mix 09', 'Draft'], ['Mix 08', 'Review'], ['Mix 07', 'Master']]) {
        const row = add(panel, status, `display:flex;justify-content:space-between;padding:20px 24px;background:${t.panel};border-radius:12px`, name);
        add(row, 'status', `color:${status === 'Master' ? t.accent : t.dim}`, status);
      }
      const path = ['.studio', '.mixes'];
      follow(ui, [
        { target: { path: ['.studio'] }, zoom: 1.2, arriveAt: 1.1 },
        { target: { path }, zoom: 1.68, arriveAt: 2.25 },
        { target: { path: [...path, '.Master'] }, zoom: 2.1, arriveAt: 3.35, hold: 0.8 },
        { target: '.studio', zoom: 1, arriveAt: 4.95 },
      ]);
    }),
  ]),
]);
