# Change screens under a headline

Inside a scene, pass two full-size screen containers and a short line. The helper mounts both and returns the end time in seconds including delay. Apply a follow camera to a child of either container after mounting. The title stays in viewport space.

```ts
scene(canvas('wide'), root => {
  const first = document.createElement('div');
  const next = document.createElement('div');
  first.textContent = 'Draft';
  next.textContent = 'Published';
  headlineChange(root, first, next, 'Ready to read', {
    font: t.body, color: t.ink, size: 56, delay: 1,
    dim: 0.42, blur: 9, soften: 0.81,
    rise: 6, wordBlur: 6, stagger: 0.127, reveal: 0.71,
    swapAt: 0.58, swap: 0.58, hold: 0.3, fade: 0.41,
  });
})
```

Blur and rise use pixels. The hold starts once the swap, softening and last word finish. Give the slide enough time for the complete transition.
