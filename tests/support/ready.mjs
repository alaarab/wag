// A bridge for walks that only need the bar.
import { createInterface } from 'node:readline';

console.log(JSON.stringify({ ready: true }));
createInterface({ input: process.stdin }).on('line', line => {
  const { id } = JSON.parse(line);
  console.log(JSON.stringify({ id, answer: { ok: true, shown: true } }));
});
