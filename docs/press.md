# One deliberate press

Put the pointer after the control. The first stop is the starting point. After its wait, the cursor glides for 1.04 s, compresses to 88% and releases over 0.29 s. A target is an optional CSS selector within this slide. The button darkens in sync. This never dispatches a real click.

```ts
slide({ title: 'Read the proof' }, [
  box({ id: 'proof', x: 300, y: 300, w: 240, h: 70, text: 'Read proof', fill: t.accent }),
  pointer([
    { x: 740, y: 500, wait: 0.15 },
    { x: 420, y: 335, click: true, target: '[data-wag="proof"]' },
  ], { ...canvas('wide'), delay: 0.3, again: false, theme: t }),
])
```

Press is the default. Set `style: 'ripple'` for the original looping ripple animation with its 0.85 s travel at every stop, including the first.

For a one-shot press use `arrowSize: 52, again: false, fadeOnRelease: true` to make the cursor visible on a wide demo and fade it over 0.18 s on release. The default size is 30 deck pixels.
