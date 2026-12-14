---
name: wag
description: "Make a slide deck, an ad or promo video, a narrated training video, or a video walkthrough of a real app with wag (decks written in code). Use when asked for slides, a pitch, an ad, a promo, a training or how-to video, an explainer, or an app demo or walkthrough."
---

# Making decks and videos with wag

wag turns one TypeScript file into a deck that plays in the browser, a PowerPoint file, and an
mp4 with a voice, music and captions. It also films a real web app being walked through.

## Find it

wag lives at `$WAG_HOME`, or `~/Projects/wag`. If it is not there, ask before cloning it. Run
`npm install` in it once. Every command is `node <wag>/bin/wag.mjs <command>` (or `npx wag` inside it).

**Read `<wag>/AGENTS.md` before writing a deck.** It is the guide: the loop, how to write the words,
how to make it look good, and the rules. Read the starter of the kind you are making in `<wag>/starters/`.

## Work from another project

Keep the deck with the project it is about, not in the wag repo:

```sh
export WAG_DECKS=<project>/decks-wag        # decks are <name>.ts here; their files go in public/<name>/
node <wag>/bin/wag.mjs new <name> --kind slides|tutorial|walkthrough|ad|product-demo    # both ad kinds take --format wide|square|tall
# edit $WAG_DECKS/<name>.ts
node <wag>/bin/wag.mjs check <name>         # then Read wag-check/<name>/sheet.jpg and mend what you see
node <wag>/bin/wag.mjs produce <name> --out <name>.mp4
```

Anything with real names, customers or figures must stay in a `WAG_DECKS` folder: never in wag's own `decks/`.

## What good looks like

- The narration is written first: one idea a slide, one short sentence a line.
- The look comes from `fresh(seedOr('<name>'))` (add `{ brand: '#hex' }` or `{ mood }`), never from
  hard-coded colours or fonts. Positions come from `page`, `cols`, `rows` and `grid`, not counted pixels.
- `wag check` reports no problems, and you have looked at `sheet.jpg` yourself.
- The report says what was made: the file, its length, whether it has a voice, and what the check said.

## Voices

`piper` is the default and `kokoro` is the better free one (`npm i --no-save kokoro-js` once); both run
on this machine. `elevenlabs` is paid and sends the lines away: use it only when asked. With no voice
set up the video is silent; say so.

## Choose motion by purpose

- For a narrated lesson use `--kind tutorial` (alias `training`). Read `docs/tutorial.md` and `starters/training.ts`. Give `shot` the option `preset: 'subtle'`. Each callout follows its narration line at up to 1.15× (detail 1.18×) over 2.4 seconds with two seconds to read. Use SRT to keep labels clear.
- For a filmed app use `--kind walkthrough` with `filmPreset: 'subtle'`. Make and build the walk, rehearse against the pack, then film. Leave writes, approvals and downloads to the viewer.
- In custom scenes put `preset: 'subtle'` on each follow move and in the options for pushIn, outcome, pointer and headlineChange. Press once, hold the result, keep blur off unless requested.
- For a silent product story use `--kind product-demo` with the default `ad` motion. Use `--kind ad` for a voiced promo with burned captions.

Capture at **2× device scale** for sharp zooms. Measure layer targets in untransformed CSS pixels and shot callouts in source pixels, including text height. On-screen text must match captions. Recheck spelling, commands, IDs and values against the final render.

## Product demo ads from app screens

Read `<wag>/docs/product-demo.md` and `<wag>/starters/product-demo.ts`. Use the silent product-demo starter for a 20–30 second app story. Keep both decks, captures, renders and critiques in the project's external WAG_DECKS folder.

```sh
export WAG_DECKS="$HOME/Videos/my-product"
wag_home="${WAG_HOME:-$HOME/Projects/wag}"
for shape in wide tall; do
  node "$wag_home/bin/wag.mjs" new "demo-$shape" --kind product-demo --format "$shape"
done
```

1. Write the question and the exact fact that answers it. Follow one ID or phrase across screens. Capture the real app from local seed or demo data. Keep production tenants and personal data out. Save list, input, matching row and result under `$WAG_DECKS/public/`. Measure untransformed boxes, source size, device scale and text height. Verify the real output.
2. Budget 0–3 s for the question, 3–6 for the action, 6–8 for a headline over a session or screen swap, 8–12 for the answer, 12–18 for confirmation and result, then at least two seconds for one next action. Set silent slide holds and `video.tail: 0` for exact duration.
3. Use `follow` on a full-size UI layer, starting 0.2 s early. Keep headlines outside using `headlineChange`. Use `pushIn` with an inset for nested screens. Give the settled answer at least 1.2 s. Use `textPx` on shot callouts. Reframe for tall, keeping enough context to identify the row.
4. Put a single `pointer` over the target with `again: false, fadeOnRelease: true`. Give the button a selector. Budget the initial wait, 1.04 s glide and 0.29 s press. Let `revealRows` stage confirmations and `outcome` pan to the evidence. Make the result larger than the control. Use `...ctaHold(entranceSeconds)`.
## Critic loop

Apply this to tutorials and ads. For a tutorial, review the delivered aspect ratio, listen for the timing of each step, and check that someone could repeat it.

1. Run `wag check <name> --strict` and inspect each sheet. Produce each MP4. Verify dimensions and duration with ffprobe. Watch each muted at 390 px using `ffmpeg -i input.mp4 -an -vf scale=390:-2 phone.mp4`. Sample the press and change at quarter seconds. Check for clipped edges, weak type, timing and pointer drift.
2. Get an independent review of the clips and sheets against the brief or reference when available. Ask what was remembered, what changed and what action to take. Save the ranked problems and verdict in round-N/critique.md with the corresponding renders. Fix, render and repeat until pass or the requested round limit. Report remaining issues, silent or voiced status, checks, durations and final paths.
