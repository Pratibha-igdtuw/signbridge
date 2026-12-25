/* Run with: node tests/js/sign-words.test.js   (simulated movements, not real signers) */
const assert = require('assert');
const W = require('../../static/js/sign-words.js');
const size = { width: 640, height: 480 };

let seed = 11;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.008;
const pose = () => { const p = Array.from({ length: 33 }, () => [0.5, 0.5, 0]); p[11] = [0.65, 0.55, 0]; p[12] = [0.35, 0.55, 0]; return p; };
const hand = (x, y, spread) => Array.from({ length: 21 }, (_, i) =>
  [x + (i % 4) * spread + noise(), y - Math.ceil(i / 4) * spread + noise(), 0]);

// Three made-up signs: a rising hand, a sideways wave, and two hands coming together.
const moves = {
  up:    t => ({ r: hand(0.35, 0.7 - 0.35 * t, 0.02), l: null }),
  wave:  t => ({ r: hand(0.3 + 0.1 * Math.sin(t * 9), 0.4, 0.02), l: null }),
  both:  t => ({ r: hand(0.25 + 0.2 * t, 0.55, 0.008), l: hand(0.75 - 0.2 * t, 0.55, 0.008) }),
};
const record = (move, n) => Array.from({ length: n }, (_, i) => Object.assign({ f: null, p: pose() }, move(i / (n - 1))));

const examples = [];
for(const word of Object.keys(moves)) for(const n of [20, 26, 32]) examples.push({ word, frames: W.toExample(record(moves[word], n), size) });

for(const word of Object.keys(moves)){
  const got = W.match(W.toExample(record(moves[word], 40), size), examples);   // slower than any example
  assert.strictEqual(got.word, word, `${word} was read as ${got.word}`);
}
const stranger = t => ({ r: null, l: hand(0.8, 0.2 + 0.1 * t, 0.04) });
assert.strictEqual(W.match(W.toExample(record(stranger, 25), size), examples).sure, false, 'unknown sign must not be guessed');
assert.strictEqual(W.match(examples[0].frames, examples.slice(0, 2)).ready, 0, 'two examples are not enough');
assert.strictEqual(examples[0].frames[0].length, W.FRAME_WIDTH);
console.log('matching: ok');

// Segmenter: up for 1 s, then down -> exactly one sign, without the trailing frames.
const seg = W.createSegmenter();
let signs = [], t = 0;
const feed = (up, ms) => { for(const end = t + ms; t < end; t += 50){ const s = seg.push({}, up, t); if(s) signs.push(s); } };
feed(false, 500); feed(true, 1000); feed(false, 1000);
assert.strictEqual(signs.length, 1); assert.strictEqual(signs[0].length, 20);
feed(true, 100); feed(false, 1000);
assert.strictEqual(signs.length, 1, 'a flicker is ignored');
feed(true, 12000); feed(false, 1000);
assert.strictEqual(signs.length, 2, 'hands held up give one sign, not a stream');
console.log('segmenter: ok');

const at = y => [{ x: 0.5, y }];
const body = []; body[11] = { x: 0.65, y: 0.4 }; body[12] = { x: 0.35, y: 0.4 };
assert.strictEqual(W.handsUp({ rightHandLandmarks: at(0.5), poseLandmarks: body }, size), true);
assert.strictEqual(W.handsUp({ rightHandLandmarks: at(1.02), poseLandmarks: body }, size), false);
assert.strictEqual(W.handsUp({ poseLandmarks: body }, size), false);
console.log('hands up/down: ok');
