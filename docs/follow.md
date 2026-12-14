# Follow an active row

Save as `decks/review.ts` and run `npx wag check review`. Give the moving layer the full viewport size. The camera clips its parent and measures selectors once, before motion, accounting for player scaling. Keep fixed titles outside that layer. A box is [left, top, width, height] in layer pixels. Times are seconds. Allow room in the video for the delay, moves and holds.

```ts
import { deck, slide, scene, follow, fresh, look, canvas } from 'wag';
const t = fresh('orchard', { mood: 'cool' });
export default deck({ ...look(t), video: { hold: 5 } }, [
  slide({ title: 'Review' }, [
    scene(canvas('wide'), root => {
      const ui = document.createElement('div');
      ui.style.cssText = `display:flex;align-items:center;justify-content:center;gap:40px;width:100%;height:100%;background:${t.bg};font:36px ${t.body};color:${t.ink}`;
      for (const [id, label, value] of [['draft','Draft','Spring issue'],['result','Published','12 pages']]) {
        const card = document.createElement('section');
        card.id = id;
        card.style.cssText = `width:420px;padding:40px;border-radius:24px;background:${t.panel};box-shadow:${t.shadow}`;
        card.innerHTML = `${label}<h2 style="color:${t.accent}">${value}</h2>`;
        ui.append(card);
      }
      root.append(ui);
      follow(ui, [{ target: '#draft', hold: 0.4 }, { target: '#result', zoom: 1.3 }], 0.2);
    }),
  ]),
]);
```

For screenshots use source pixels. Each step uses the same clamping and the same 1.84 s curve [0.22, 0.8, 0.2, 1]. Set `easing` to override the curve. Without a zoom, screenshots fit the region and custom scenes use 1.42×. The video planner reserves the move plus hold even for a short line.

```ts
shot('/sample.png', { title: 'Review', size: [1920, 1080], callouts: [
  { at: [120, 310, 640, 74], label: 'Draft', zoom: 1.42, hold: 0.4 },
  { at: [1140, 310, 640, 74], label: 'Published', zoom: 1.3, duration: 2.76 },
] })
```

## Push in on a detail

Inside a scene, give the inset an absolute zoom. The second move multiplies that zoom by 1.55 over 1.61 s. Allow 1.2 s for reading after it settles. The returned moves reserve that time before the next move.

```ts
follow(ui, [
  ...pushIn('.change', { inset: { target: '.phone', zoom: 2.4, duration: 1 } }),
  { target: '.phone', zoom: 1 },
])
```

In a screenshot give each stage its own step in source coordinates. Use absolute zoom values here. The planner guarantees the detail hold even if narration ends early.

```ts
shot('/review.png', { title: 'Review', size: [1920, 1080], callouts: [
  { at: [200, 160, 360, 680], label: 'Proposed patch', zoom: 2.4 },
  { at: [224, 480, 302, 46], label: 'Changed line', detail: true, zoom: 2.4 * 1.55, textPx: 22 },
] })
```

Set `textPx` to the original type height in screenshot pixels. Check warns below 12 CSS px on a 390 px wide screen after fitting and zooming. It cannot infer glyph size from pixels when the measurement is omitted.

## Stay for the result

Reveal two status rows 0.58 s apart. Start a 2.19 s pan to 1.36× when both are visible, hold 1.2 s and ease home over 1.84 s. In a scene with a full-size `ui` layer use

```ts
const start = revealRows(ui.querySelectorAll('.status'), 0.2)
follow(ui, outcome('.receipt'), start)
```

Give that silent slide `hold: 7`. On the last slide, reserve two full seconds once the command settles, even when a voice line is short.

```ts
slide({ title: 'Install', ...ctaHold(0.8) }, [
  text('Install the sample', { ...page('wide'), enter: arrive(t), fontSize: 72 }),
])
```

For a manual schedule use `ctaAfter: 0.8` alone. Check warns when the last step has less than two seconds left at that point. Measure the entrance including any transition. Set `video.tail: 0` for an exact edit without the usual extra half second.

For a single camera moving through nested panels, see [nested crops and keyframes](nested-camera.md).
