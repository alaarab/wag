# Cut to a soundtrack

Try [Pulse](../decks/pulse.ts), a six-second product bumper with an original synthesized chime. Each note starts one second after the previous one.

```sh
npx wag onsets public/pulse/chime.wav > decks/pulse.json
npx wag check pulse --strict
npx wag produce pulse --out pulse.mp4
```

Use the same local file that you set as `video.music`. The command decodes it with FFmpeg. It looks for sudden increases in loudness every 10 ms and skips repeat hits within 120 ms. The JSON contains seconds from the start, including any leading silence. Onsets are candidate attacks. Soft notes can disappear in a dense mix and a loud syllable can count as a hit. Listen and replace any index with a manual time as needed.

```ts
import { soundtrack } from 'wag';
import hits from './pulse.json';

const score = soundtrack({ hook: 2, proof: { onset: 3 }, end: 6 }, hits);
const slides = score([
  { until: 'hook', build: () => intro },
  { until: 'end', build: at => result(at('proof'), at('proof', -0.2)) },
]);
```

Pass the two delays in `result` to `revealRows(rows, delay)` and `follow(ui, moves, delay)`. For the sample track, the fourth onset is at 3 s. The second slide begins at 2 s, so the reveal starts 1 s into the slide and the pan starts 0.2 s earlier. Any helper with a delay in seconds works.

Pass the complete sequence to `deck` with `transition: 'none'` and `video.tail: 0`. Each cut runs from the preceding mark (initially zero) up to its own mark. Use visible slides without narration or steps. The score sets their holds. Keep each effect inside its cut, allowing time for the motion to finish. Video rounds changes to the next available frame.

After editing the music, regenerate the JSON and review the hit indices. For manual marks alone, omit the hits argument. Changing the music at export leaves the existing marks in place.
