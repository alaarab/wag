# Narrate a tutorial

![The same sample callout with original framing on the left and subtle motion on the right](img/tutorial.webp)

Run these commands from the repository after installing dependencies and [setting up a voice](../README.md#narration).

```sh
npx wag new lesson --kind tutorial
npx wag check lesson --strict
# Inspect wag-check/lesson/sheet.jpg.
npx wag produce lesson --out lesson.mp4
```

`tutorial` and `training` copy the same [starter](../starters/training.ts). Each callout starts with its narration step. The camera takes 2.4 seconds to settle and reserves another two seconds for reading. A longer line keeps the frame up until the next step. Use a 2× capture for sharp type. Measure rectangles in the image's own pixels, doubling CSS coordinates at 2×.

```ts
shot('/lesson/inbox.png', {
  title: 'Find the receipt', size: [2560, 1440], preset: 'subtle',
  sub: 'Open the inbox.',
  callouts: [
    { at: [180, 320, 480, 84], label: 'Choose Receipts.' },
    { at: [640, 620, 720, 96], label: 'Check the delivery time.', detail: true },
  ],
})
```

The original example (left) points to a toolbar. The revised lesson (right) shows who owns the two blocking items.

![Sample lesson before and after](img/lesson.webp)

The label doubles as narration unless you set `say`. Match visible names, values and instructions to the captions. Use SRT with the starter so burned captions do not cover the label.

| Helper | With `preset: 'subtle'` |
| --- | --- |
| `shot` | Up to 1.15× per callout or 1.18× for a detail. Wide regions zoom less to fit. |
| `follow(ui, [{ target: '.row', preset: 'subtle' }])` | 1.15× over 2.4 s. Choose per move. |
| `pushIn(target, options)` | 1.18× relative to the inset. Skip the inset for an absolute zoom. |
| `headlineChange(root, before, after, line, options)` | Crossfade with no rise, stagger or blur. Set `blur` and `wordBlur` separately to opt in. |
| `pointer(stops, options)` | Glide for 1.35 s, press lightly for 0.29 s, fade on release. |
| `outcome(target, options)` | 1.15× over 2.6 s, hold two seconds, return over 2.4 s. |

Put the preset in each helper's options. Explicit settings win. The default for these helpers is `ad`, as used by the [product demo](product-demo.md).

For an actual app use `--kind walkthrough`. The starter sets `filmPreset: 'subtle'` on the guide. Rebuild the walk after editing it. During filming the camera follows ringed controls at up to 1.12×. The caption bar stays fixed. Modal dialogs, transformed bodies and reduced motion keep their original framing. Set `filmPreset: 'off'` to disable the effect. Live sessions and rehearsals keep their original framing and click rules.
