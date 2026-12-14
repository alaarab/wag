# Make a product demo ad

Use the default `ad` motion for a silent product story. For a narrated lesson, start with the [subtle tutorial preset](tutorial.md).

Pick a question the product can answer visibly. Use one record throughout. Someone watching on mute should be able to say what changed and how they know.

## Start with two sizes

Run these from wag. Use separate deck names so the checks, sheets and assets stay distinct.

```sh
export WAG_DECKS="$HOME/Videos/parcel"
node bin/wag.mjs new parcel-wide --kind product-demo --format wide
node bin/wag.mjs new parcel-tall --kind product-demo --format tall
```

The [starter](../starters/product-demo.ts) runs without media. Its fictional delivery takes 21 seconds at 30 fps. The last half second of padding is disabled with `video.tail: 0`. Each silent slide sets its own `hold` in seconds.

## Plan the shots

| Seconds | Viewer question | What to show |
| --- | --- | --- |
| 0–3 | What happened to parcel 24? | Establish the record and its surroundings. |
| 3–6 | Where can I check? | Follow the control, pause, press once. |
| 6–8 | What opened? | Cover the screen change with three or four words. |
| 8–12 | Did it arrive? | Enlarge the source row and hold on the exact answer. |
| 12–18.5 | Can I verify it? | Reveal the status and time, pan to the receipt, return. |
| 18.5–21 | What should I do? | One legible next step, fully visible for at least two seconds. |

Use [device staging](device.md) to tilt a screenshot or recording on a phone, tablet or laptop.

## Replace the sample with real screens

Use an isolated seed or a demo tenant. Capture the list, filtered row, control and resulting record in the same browser at the same scale. Keep screenshots under `$WAG_DECKS/public/parcel/`. Inspect each for personal information, addresses and unrelated tabs. Never commit these assets to an example.

Capture at 2× for sharp zooms. Match visible labels, IDs and values exactly in any captions. Measure in CSS pixels with the camera at 1×. For a 1280 by 720 viewport at device scale 2, the PNG is 2560 by 1440. A scene sized 1280 by 720 uses the CSS box below. A [shot callout](follow.md) uses twice each coordinate and twice the source type height.

```ts
// In the proof slide, replace the sample card and its camera call.
const ui = layer(root);
const image = document.createElement('img');
image.src = '/parcel/delivery.png';
image.style.cssText = 'width:100%;height:100%';
ui.append(image);
follow(ui, pushIn([310, 356, 320, 56], {
  inset: { target: [260, 90, 445, 540], zoom: 1.6, duration: 0.9 },
}), 0.2);
```

Match the capture aspect ratio to the layer. For tall, recapture at 720 by 1280 or crop a specific panel into a smaller viewport with the same aspect ratio as the crop. Subtract the crop origin and multiply by the display scale before targeting it. Keep one neighboring label for context. Recheck pointer coordinates after each change.

## Timing presets

- [Follow](follow.md) starts at 1×. Begin about 0.2 s before the output. Ease to 1.42× over 1.84 s, then aim at the next row at 1.30×. For a DOM selector, mount the layer and let layout settle before measuring.
- [Headline](headline.md) dims to 42% with 9 px blur. The UI swaps in 0.58 s underneath. Words rise 6 px, staggered by 0.127 s. Keep the headline outside the camera.
- [Detail](follow.md#push-in-on-a-detail) multiplies the inset zoom by 1.55 over 1.61 s. Allow 1.2 s of settled reading time. On tall try 1.15×. Set `textPx` on screenshot callouts so the checker can project type size.
- [Press](press.md) starts at the first stop. Allow its wait plus 1.04 s for travel and 0.29 s to press and release. Use `again: false`, `fadeOnRelease: true` and a visible arrow. For a screenshot, align a translucent highlight with the button and target the highlight.
- [Outcome](follow.md#stay-for-the-result) spaces confirmations by 0.58 s. Pan to 1.36× over 2.19 s, hold 1.2 s, return in 1.84 s. Add all delays and moves to the slide budget. Use `...ctaHold(0.4)` if the final command takes 0.4 s to appear.

## Check the edit

```sh
for name in parcel-wide parcel-tall; do
  node bin/wag.mjs check "$name" --strict || exit 1
  # Inspect wag-check/$name/sheet.jpg before production.
  node bin/wag.mjs produce "$name" --out "$WAG_DECKS/$name.mp4" || exit 1
  ffmpeg -y -i "$WAG_DECKS/$name.mp4" -an -vf scale=390:-2 "$WAG_DECKS/$name-phone.mp4"
done
```

- [ ] Inspect the sheet and watch both phone copies muted. The sheet samples settled states and can miss the press or headline.
- [ ] Is the same reference number visible before and after? Can someone read the deciding detail at 390 px? Check the rendered pixels when using images.
- [ ] Does the camera lead the change, with one unambiguous press and no clipped answer?
- [ ] Is the result larger than the button? Can someone copy the final action without pausing?
- [ ] Give a fresh reviewer the reference, both clips and frame sheets. Ask what changed before revealing the script. Save notes by round, fix the biggest misses, render again and verify duration and dimensions with ffprobe.
