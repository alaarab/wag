// Starter title • a silent 21-second product demo. See docs/product-demo.md.
// Keep a single reference number through the question, lookup, proof and result.
import { canvas, ctaHold, deck, follow, fresh, headlineChange, look, outcome, pointer, pushIn, revealRows, scene, seedOr, slide, type Format } from 'wag';

const FORMAT = 'wide' as Format;
const t = fresh(seedOr('starter-name'), { mood: 'calm' });
const area = canvas(FORMAT);
const { w, h } = area;
const tall = FORMAT === 'tall';
const size = tall ? 40 : 52;
const center = 'display:flex;align-items:center;justify-content:center;flex-direction:column;';

function layer(parent: HTMLElement) {
  const ui = document.createElement('div');
  ui.style.cssText = `position:absolute;inset:0;${center}color:${t.ink};font:600 ${size}px ${t.body};text-align:center`;
  parent.append(ui);
  return ui;
}

// Replace this sample card with an image of a demo account. Keep the camera
// layer full size. Switch selectors to measured [left, top, width, height] boxes.
function card(ui: HTMLElement, heading: string, detail: string) {
  const panel = document.createElement('section');
  panel.style.cssText = `${center}gap:28px;width:72%;padding:42px 0;border-radius:24px;background:${t.panel};box-shadow:${t.shadow};border:2px solid ${t.line}`;
  const label = document.createElement('div');
  label.style.cssText = `font:500 ${size * 0.68}px ${t.mono};color:${t.dim}`;
  label.textContent = heading;
  const value = document.createElement('div');
  value.className = 'detail';
  value.textContent = detail;
  panel.append(label, value);
  ui.append(panel);
  return value;
}

const question = slide({ title: 'Question', hold: 3 }, [
  scene(area, root => {
    const ui = layer(root);
    card(ui, 'Parcel 24', 'Did it arrive?');
    follow(ui, [{ target: '.detail', zoom: 1.2 }], 0.25);
  }),
]);

function lookup(parent: HTMLElement) {
  const button = card(layer(parent), 'Parcel 24', 'Track parcel');
  button.id = 'track';
  button.style.cssText = `background:${t.accent};color:${t.bg};border-radius:16px;padding:18px 28px`;
}
const search = slide({ title: 'Lookup', hold: 3 }, [
  scene(area, lookup),
  pointer([
    { x: w * 0.8, y: h / 2 + 144, wait: 0.16 },
    { x: w / 2 + 112, y: h / 2 + 46, click: true, target: '#track' },
  ], { ...area, theme: t, delay: 0.74, again: false, arrowSize: tall ? 38 : 52, fadeOnRelease: true }),
]);

const change = slide({ title: 'Change screens', hold: 2 }, [
  scene(area, root => {
    const before = document.createElement('div');
    const after = document.createElement('div');
    lookup(before);
    card(layer(after), 'Parcel 24', 'Delivered');
    headlineChange(root, before, after, 'At the doorstep', { font: t.body, color: t.ink, size: size * 1.4 });
  }),
]);

const proof = slide({ title: 'Proof', hold: 4 }, [
  scene(area, root => {
    const ui = layer(root);
    card(ui, 'Parcel 24', 'Delivered');
    follow(ui, pushIn('.detail', { zoom: tall ? 1.18 : 1.36 }), 0.2);
  }),
]);

const result = slide({ title: 'Receipt', hold: 6.5 }, [
  scene(area, root => {
    const ui = layer(root);
    ui.style.gap = '24px';
    const rows = [card(ui, 'Parcel 24', 'Delivered'), card(ui, 'Front door', '10:32 am')];
    rows[1].classList.add('receipt');
    const start = revealRows(rows, 0.1);
    follow(ui, outcome('.receipt', { zoom: tall ? 1.14 : 1.22 }), start);
  }),
]);

const action = slide({ title: 'Next step', hold: 2.5, ...ctaHold() }, [
  scene(area, root => { card(layer(root), 'Parcel desk', 'Track a delivery'); }),
]);

export default deck({ ...look(t), format: FORMAT, assets: '/starter-name', transition: 'none', video: { fps: 30, tail: 0 } },
  [question, search, change, proof, result, action]);
