/* Run with: node tests/js/gesture-classifier.test.js
   Uses simulated 3D hands (not camera data), turned and tilted at random. */
const assert = require('assert');
const S = require('../../static/js/gesture-classifier.js');

let seed = 7;
const rnd = (a, b) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);
const P = (x, y, z = 0) => ({ x, y, z });

// Right hand, wrist at origin, fingers towards -y, palm facing -z. Palm length 1.
function hand(code){
  const p = [P(0, 0)];
  const up = code[0] === '1';
  if(up) p.push(P(-.3,-.25), P(-.6,-.5), P(-.85,-.7), P(-1.05,-.9));
  else   p.push(P(-.3,-.25), P(-.5,-.55,-.1), P(-.4,-.8,-.25), P(-.18,-.9,-.3));
  [[-.3,-.95], [0,-1], [.27,-.93], [.5,-.82]].forEach(([x,y], f) => {
    let cur = P(x, y), a = 0;
    p.push(cur);
    [.42, .28, .22].forEach((l, j) => {
      a += code[f+1] === '1' ? rnd(0, .15) : [rnd(0,.3), rnd(1.4,1.8), rnd(1,1.4)][j];
      cur = P(cur.x, cur.y - l*Math.cos(a), cur.z - l*Math.sin(a));
      p.push(cur);
    });
  });
  return p;
}
function turn(p){
  const [rx, ry, rz] = [rnd(-.7,.7), rnd(-.8,.8), rnd(-1.2,1.2)];
  const rot = (u, v, t) => [u*Math.cos(t) - v*Math.sin(t), u*Math.sin(t) + v*Math.cos(t)];
  return p.map(q => {
    let { x, y, z } = q;
    [y, z] = rot(y, z, rx); [z, x] = rot(z, x, ry); [x, y] = rot(x, y, rz);
    return P(x + rnd(-.02,.02), y + rnd(-.02,.02), z + rnd(-.02,.02));
  });
}
const toImage = p => p.map(q => P(.5 + q.x*120/640, .6 + q.y*120/480, q.z*120/640));

let total = 0, ok = 0;
for(const [code, name] of Object.entries(S.SHAPE_TABLE)){
  if(['00111'].includes(code)) continue; // NINE has no word
  for(let i = 0; i < 200; i++){
    const p = turn(hand(code));
    const got = S.classify(toImage(p), i % 2 ? p : null, { width: 640, height: 480 }).shapeKey;
    total++; if(got === name) ok++;
  }
}
console.log(`classifier: ${ok}/${total} simulated hands read correctly`);
assert(ok / total > 0.95);

const s = S.createStabilizer();
let locks = 0;
['ONE','ONE','ONE',null,'ONE','ONE','TWO','ONE','ONE','ONE','ONE','ONE']
  .forEach(k => { if(s.push(k).justLocked) locks++; });
assert.strictEqual(locks, 1, 'one flickering hold must lock exactly once');
console.log('stabilizer: ok');
module.exports = { hand, turn, toImage, rnd };

// A finger that is only half bent is neither up nor down: no word should come out.
function halfBent(code, finger){
  const p = hand(code);
  const base = 5 + finger * 4;
  let cur = p[base], a = 0;
  [.42, .28, .22].forEach((l, j) => {
    a += [0.1, 0.8, 0.6][j];
    cur = P(cur.x, cur.y - l*Math.cos(a), cur.z - l*Math.sin(a));
    p[base + j + 1] = cur;
  });
  return p;
}
let guessed = 0, tries = 0;
for(const code of ['11111', '01000', '01100', '00000']){
  for(let f = 0; f < 4; f++) for(let i = 0; i < 25; i++){
    const p = turn(halfBent(code, f));
    tries++; if(S.classify(toImage(p), p, { width: 640, height: 480 }).shapeKey) guessed++;
  }
}
console.log(`half-formed hands turned into a word: ${guessed}/${tries}`);
assert(guessed / tries < 0.1);

// Number lessons follow ASL: 3 is thumb, index and middle.
const src = require('fs').readFileSync(__dirname + '/../../static/js/practice.js', 'utf8');
const classifyNumber = new Function(src.slice(src.indexOf('function classifyNumber'), src.indexOf('function bboxFraction')) + 'return classifyNumber;')();
const fingers = code => Object.fromEntries(['thumb','index','middle','ring','pinky'].map((n, i) => [n, code[i] === '1']));
for(const [code, want] of [['01000','NUM_1'], ['01100','NUM_2'], ['11100','NUM_3'], ['01111','NUM_4'], ['11111','NUM_5'], ['01110',null], ['00000',null]]){
  assert.strictEqual(classifyNumber(fingers(code)), want, `fingers ${code}`);
}
console.log('numbers: ok');
