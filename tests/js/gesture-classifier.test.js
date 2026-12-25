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
