/* Logic for word-level signs: cutting the camera stream into single signs, preparing
   landmarks, and matching a sign against recorded examples. No DOM code here. */
(function(root){
  'use strict';

  const FRAMES = 24;          // length of a stored example
  const FRAME_WIDTH = 86;     // per hand: present, position (2), shape (20 points x 2)
  const HAND_WIDTH = FRAME_WIDTH / 2;

  // Matching limits. Not yet tuned on real signers: adjust after testing.
  const MIN_SAMPLES = 3;      // a word is used only once it has this many examples
  const MAX_DISTANCE = 0.8;   // further than this is "not sure"
  const MAX_RATIO = 0.85;     // the best word must be clearly closer than the next one
  const MISSING_HAND = 2.0;   // cost when one sign uses a hand and the other does not

  const round = v => Math.round(v * 1000) / 1000;

  /* A hand counts as signing if it is visible and not resting far below the shoulders. */
  function handsUp(results, size){
    const w = size.width || 1, h = size.height || 1;
    const pose = results.poseLandmarks;
    let restLine = Infinity;
    if(pose && pose[11] && pose[12]){
      const width = Math.hypot((pose[11].x - pose[12].x) * w, (pose[11].y - pose[12].y) * h);
      restLine = (pose[11].y + pose[12].y) / 2 * h + 1.5 * width;
    }
    return [results.leftHandLandmarks, results.rightHandLandmarks]
      .some(hand => hand && hand[0].y * h < restLine);
  }

  /* Collects frames from the moment a hand comes up until the hands go down again. */
  function createSegmenter(options){
    const o = Object.assign({ endGapMs: 250, minMs: 300, maxMs: 4000 }, options);
    let frames = [], startedAt = 0, lastUpAt = 0, upCount = 0, waitForRest = false;
    function finish(){
      const sign = frames.slice(0, upCount);   // drop the frames after the hands went down
      const long = lastUpAt - startedAt >= o.minMs;
      frames = []; upCount = 0;
      return long ? sign : null;
    }
    return {
      push(frame, up, now){
        if(waitForRest){ if(!up) waitForRest = false; return null; }
        if(!frames.length && !up) return null;
        if(!frames.length) startedAt = now;
        frames.push(frame);
        if(up){ lastUpAt = now; upCount = frames.length; }
        if(!up && now - lastUpAt >= o.endGapMs) return finish();
        if(now - startedAt >= o.maxMs || frames.length >= 150){ waitForRest = true; return finish(); }
        return null;
      },
      get active(){ return frames.length > 0; },
      reset(){ frames = []; upCount = 0; waitForRest = false; },
    };
  }

  /* MediaPipe result -> the compact form kept while a sign is in progress. */
  function toFrame(results){
    const pack = (list, n) => list ? list.slice(0, n).map(p => [round(p.x), round(p.y), round(p.z || 0)]) : null;
    return {
      f: pack(results.faceLandmarks, 468), l: pack(results.leftHandLandmarks, 21),
      p: pack(results.poseLandmarks, 33),  r: pack(results.rightHandLandmarks, 21),
    };
  }

  /* Features for one frame, independent of where the signer sits and how far away. */
  function frameFeatures(frame, size){
    const w = size.width || 1, h = size.height || 1;
    const at = q => [q[0] * w, q[1] * h];
    const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let origin = [w / 2, h / 2], unit = w / 4;
    if(frame.p){
      const a = at(frame.p[11]), b = at(frame.p[12]);
      origin = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      unit = gap(a, b) || unit;
    }
    const out = [];
    for(const hand of [frame.l, frame.r]){
      if(!hand){ for(let i = 0; i < HAND_WIDTH; i++) out.push(0); continue; }
      const pts = hand.map(at), wrist = pts[0];
      const palm = gap(wrist, pts[9]) || 1;
      out.push(1, round((wrist[0] - origin[0]) / unit), round((wrist[1] - origin[1]) / unit));
      for(let i = 1; i < 21; i++) out.push(round((pts[i][0] - wrist[0]) / palm), round((pts[i][1] - wrist[1]) / palm));
    }
    return out;
  }

  function toExample(frames, size){
    const rows = frames.map(f => frameFeatures(f, size));
    return Array.from({ length: FRAMES }, (_, i) => rows[Math.round(i * (rows.length - 1) / (FRAMES - 1))]);
  }

  function frameDistance(a, b){
    let total = 0, hands = 0;
    for(const base of [0, HAND_WIDTH]){
      const inA = a[base], inB = b[base];
      if(!inA && !inB) continue;
      hands++;
      if(!inA || !inB){ total += MISSING_HAND; continue; }
      let shape = 0;
      for(let i = base + 3; i < base + HAND_WIDTH; i += 2) shape += Math.hypot(a[i] - b[i], a[i+1] - b[i+1]);
      total += Math.hypot(a[base+1] - b[base+1], a[base+2] - b[base+2]) + shape / 20;
    }
    return hands ? total / hands : 0;
  }

  /* Dynamic time warping, so the same sign made faster or slower still matches. */
  function distance(a, b){
    const n = a.length, m = b.length;
    let prev = new Array(m + 1).fill(null).map(() => [Infinity, 0]);
    prev[0] = [0, 0];
    for(let i = 1; i <= n; i++){
      const row = [[Infinity, 0]];
      for(let j = 1; j <= m; j++){
        let best = prev[j-1];
        if(prev[j][0] < best[0]) best = prev[j];
        if(row[j-1][0] < best[0]) best = row[j-1];
        row.push([best[0] + frameDistance(a[i-1], b[j-1]), best[1] + 1]);
      }
      prev = row;
    }
    return prev[m][0] / prev[m][1];
  }

  /* examples: [{word, frames}]. Returns {word, sure, choices, ready}. */
  function match(query, examples){
    const byWord = {};
    examples.forEach(e => (byWord[e.word] = byWord[e.word] || []).push(e.frames));
    const ready = Object.keys(byWord).filter(word => byWord[word].length >= MIN_SAMPLES);
    const ranked = ready.map(word => {
      const d = byWord[word].map(frames => distance(query, frames)).sort((x, y) => x - y);
      return { word, distance: (d[0] + d[1]) / 2 };
    }).sort((x, y) => x.distance - y.distance);
    const [best, next] = ranked;
    const sure = !!best && best.distance <= MAX_DISTANCE && (!next || best.distance <= MAX_RATIO * next.distance);
    return { word: sure ? best.word : null, sure, ready: ready.length,
             choices: ranked.filter(r => r.distance <= MAX_DISTANCE * 1.5).slice(0, 3).map(r => r.word) };
  }

  const api = { FRAMES, FRAME_WIDTH, MIN_SAMPLES, handsUp, createSegmenter, toFrame, toExample, distance, match };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SignWords = api;
})(typeof window !== 'undefined' ? window : this);
