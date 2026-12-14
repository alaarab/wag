# Move through a nested interface

[Focus](../decks/focus.ts) follows one mix through a studio window, its list and the master row. Run `npx wag check focus --strict` and `npx wag produce focus --out focus.mp4`.

Mount the whole interface under one full-size, untransformed child of the viewport. Call [follow](follow.md) once after layout. Each path starts at that child. The next selector searches inside the previous match.

```ts
const panel = ['.studio', '.mixes'];
follow(ui, [
  { target: { path: ['.studio'] }, arriveAt: 1 },
  { target: { path: panel }, arriveAt: 2.4 },
  { target: { path: [...panel, '.Master'] }, arriveAt: 3.6, hold: 1 },
  { target: '.studio', zoom: 1, duration: 1.2 },
], 0.2);
```

The first landing is 1.2 seconds into the slide, including the 0.2 second delay. Each `arriveAt` is measured from the start of camera motion. Choose either a landing time or a duration per move. Holds count toward the next landing. Leave time for travel, since equal times give a hard cut. The final move here finishes at 6 seconds.

A path frames the whole target at the largest zoom that fits. Override `zoom` for context. The frame clamps at the outer layer edges. Plain selectors and coordinate arrays keep their usual follow zoom. Keep fixed captions outside the moving child.

## Crop inside a screenshot

```ts
follow(ui, [
  { target: { path: ['.studio', 'img'] }, arriveAt: 1 },
  { target: { path: ['.studio', 'img'], size: [1600, 900], box: [240, 320, 840, 144] },
    arriveAt: 2.5, hold: 1.5 },
]);
```

The box gives left, top, width and height inside the final node. Use source pixels with `size`, or CSS pixels from its border box without it. An empty path selects the full layer. Match the capture to the displayed box without letterboxing. Bounds include the current scroll position and positive axis-aligned scaling. Finish loading images and fonts first. Geometry is measured once, so avoid rotation, skew, scrolling during motion or targeting content hidden by an inner clip.
