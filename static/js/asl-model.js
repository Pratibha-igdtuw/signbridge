/* Letter and number matcher from https://github.com/eliutley1-hash/asl-flashcards
   (MIT, (c) 2026 Eli Utley; see static/data/asl-hands-LICENSE.txt). J/Z strokes left out. */
(function(root){
'use strict';
// ASL alphabet: learn letters from scans of Eli's own hand, then read them live.
// Each scan frame is MediaPipe's 21 world landmarks (meters). A frame becomes a
// feature list (hand shape in palm lengths, joint bends, thumb-to-finger gaps)
// and a live hand is matched to its nearest scanned frames.

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const STORE_KEY = "finger-frame-asl-v1";

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const dist = (a, b) => len(sub(a, b));
function angleAt(a, b, c) {
  const u = sub(a, b), v = sub(c, b), n = len(u) * len(v);
  if (n < 1e-10) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / n))) / Math.PI;
}
const JOINTS = [[0, 1, 2], [1, 2, 3], [2, 3, 4], [0, 5, 6], [5, 6, 7], [6, 7, 8], [0, 9, 10], [9, 10, 11], [10, 11, 12], [0, 13, 14], [13, 14, 15], [14, 15, 16], [0, 17, 18], [17, 18, 19], [18, 19, 20]];
const GAPS = [[4, 8], [4, 12], [4, 16], [4, 20], [4, 5], [4, 6], [4, 9], [4, 10], [4, 13], [4, 14], [8, 12], [12, 16], [16, 20], [8, 6]];

// left hands get flipped so either hand matches the same letter
function features(world, isLeft = false) {
  const p = world.map((q) => [isLeft ? -q[0] : q[0], q[1], q[2]]);
  const scale = dist(p[0], p[9]) || 1;
  const shape = [];
  for (let k = 1; k < 21; k++) { const d = sub(p[k], p[0]); shape.push(d[0] / scale, d[1] / scale, d[2] / scale); }
  const bends = JOINTS.map(([a, b, c]) => angleAt(p[a], p[b], p[c]) * 2.2);
  const gaps = GAPS.map(([a, b]) => (dist(p[a], p[b]) / scale) * 1.6);
  return Float32Array.from([...shape, ...bends, ...gaps, ...twoFingers(p, scale)]);
}

// U, V and R are all two fingers up: together (U), spread (V), crossed (R).
// Measured on Eli's scans: U tips 0.19 palms apart, V 0.43; the pointer tip sits
// 0.13 palms to the pointer side in U, 0.36 in V, and crosses over (-0.05) in R.
// These get extra weight so that small difference beats the rest of the hand.
const unit = (a) => { const n = len(a) || 1; return a.map((v) => v / n); };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function twoFingers(p, scale) {
  const up = unit(sub(p[9], p[0]));
  const side = unit(sub(p[5], p[17]));
  const across = unit(sub(side, up.map((v) => v * dot3(side, up))));
  const indexDir = unit(sub(p[8], p[5])), middleDir = unit(sub(p[12], p[9]));
  const spread = Math.acos(Math.max(-1, Math.min(1, dot3(indexDir, middleDir)))) / Math.PI;
  return [
    (dist(p[8], p[12]) / scale) * 4,
    (dot3(sub(p[8], p[12]), across) / scale) * 5,
    (dot3(sub(p[7], p[11]), across) / scale) * 3,
    spread * 2.7,
  ];
}

class AlphabetModel {
  constructor() { this.samples = {}; this.strokes = {}; this.cache = null; }
  load() {
    try { this.samples = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch { this.samples = {}; }
    try { this.strokes = JSON.parse(localStorage.getItem(STORE_KEY + "-strokes") || "{}"); } catch { this.strokes = {}; }
    this.cache = null;
  }
  merge(saved) {
    for (const [letter, frames] of Object.entries(saved || {})) if (!this.samples[letter]?.length) this.samples[letter] = frames;
    this.cache = null;
  }
  save() {
    try { localStorage.setItem(STORE_KEY + "-strokes", JSON.stringify(this.strokes)); } catch {}
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.samples)); return true; } catch { return false; }
  }
  add(letter, world, isLeft) {
    (this.samples[letter] ||= []).push({ w: world.map((q) => q.map((v) => Math.round(v * 10000) / 10000)), l: isLeft ? 1 : 0 });
    this.cache = null;
  }
  clear(letter) { delete this.samples[letter]; this.cache = null; }
  count(letter) { return this.samples[letter]?.length || 0; }
  taught() { return LETTERS.filter((letter) => this.count(letter) > 0); }
  build() {
    if (this.cache) return this.cache;
    this.cache = [];
    for (const [letter, frames] of Object.entries(this.samples)) for (const f of frames) this.cache.push({ letter, v: features(f.w, f.l === 1) });
    return this.cache;
  }
  // closest scanned frame of each letter (for the cards, which know the goal)
  nearestBy(world, isLeft) {
    const bank = this.build(), v = features(world, isLeft), out = {};
    for (const s of bank) {
      let d = 0;
      for (let i = 0; i < v.length; i++) { const e = v[i] - s.v[i]; d += e * e; }
      if (!(s.letter in out) || d < out[s.letter]) out[s.letter] = d;
    }
    for (const k in out) out[k] = Math.sqrt(out[k]);
    return out;
  }
  // k nearest scanned frames vote; far from everything = not a letter yet
  classify(world, isLeft, k = 7) {
    const bank = this.build();
    if (!bank.length) return null;
    const v = features(world, isLeft);
    const best = [];
    for (const s of bank) {
      let d = 0;
      for (let i = 0; i < v.length; i++) { const e = v[i] - s.v[i]; d += e * e; }
      if (best.length < k || d < best[best.length - 1].d) {
        best.push({ d, letter: s.letter });
        best.sort((a, b) => a.d - b.d);
        if (best.length > k) best.pop();
      }
    }
    const votes = {};
    for (const b of best) votes[b.letter] = (votes[b.letter] || 0) + 1 / (Math.sqrt(b.d) + 0.05);
    const total = Object.values(votes).reduce((a, b) => a + b, 0);
    const [letter, score] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    return { letter, confidence: score / total, nearest: Math.sqrt(best[0].d) };
  }
}

if(typeof module !== 'undefined' && module.exports) module.exports = AlphabetModel;
else root.AlphabetModel = AlphabetModel;
})(typeof window !== 'undefined' ? window : this);
