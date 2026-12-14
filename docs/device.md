# Stage a screen on a device

The same fictional player appears on a phone, tablet and laptop. Each frame is drawn in CSS.

| Flat image | Staged image |
| --- | --- |
| ![Three flat player screens](img/devices-before.webp) | ![The screens tilt into place on three devices](img/devices-after.webp) |

Run `npx wag check devices --strict` and inspect `wag-check/devices/sheet.jpg`. Run `npx wag produce devices --out devices.mp4` for the nine-second silent [example](../decks/devices.ts).

## Use your own capture

Keep media in `$WAG_DECKS/public/sample/`. Import `device` from `wag` and use it wherever you would place an image. Here a 480 × 1016 screenshot fills a 240 × 508 screen.

```ts
device('/sample/player.png', {
  id: 'player', preset: 'phone', x: 520, y: 106, w: 240, h: 508,
  rotate: 4, tiltX: -5, tiltY: -10, perspective: 1300,
  enter: { tiltY: -28, dy: 20 },
  motion: { type: 'tween', duration: 1.6, ease: 'easeOut' },
})
```

For a recording, set `media: 'video'`. The clip starts with the slide, muted by default. Use the usual video options such as `repeat` and set the slide hold long enough for the action.

```ts
device('/sample/search.mp4', {
  preset: 'laptop', media: 'video', repeat: true,
  x: 256, y: 144, w: 768, h: 432, reflection: 0.08, depth: 0.8,
  loop: { tiltY: [-3, 3], duration: 3 },
})
```

- Choose `phone`, `tablet` or `laptop`. The box sets the screen size. Match the capture aspect ratio or use `fit: 'contain'` to avoid cropping. Rounded corners clip the edges. Leave room for the bezel, shadow and tilt. The laptop base extends 10% past each side.
- `tiltX` and `tiltY` turn the screen in degrees (defaults −5 and −14). Both work in entrances, states and loops. Loop angles add to the resting pose. Use `rotate` for rotation in the slide plane. The perspective distance defaults to 2.5 times the longer screen edge in deck pixels. Smaller values exaggerate depth.
- `reflection` sets the opacity of the moving highlight (default 0.13). `depth` scales the cast shadow (default 1). Set either to zero to switch it off.
- The browser and rendered video show the staging. PowerPoint uses the existing flat image or video fallback.
