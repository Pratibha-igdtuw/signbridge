/* Fingerspelling: a letter or number is a still hand shape, matched against recorded examples.
   Unlike the word logic, direction matters here (H and U differ only by direction). No DOM code. */
(function(root){
  'use strict';

  const LETTERS = 'ABCDEFGHIKLMNOPQRSTUVWXY'.split('');   // J and Z are movements
  const ROWS = 24, ROW_WIDTH = 86;          // same stored size as a word example
  const NUMBERS = '123456789'.split('');
  const MAX_NEAREST = 1.8;                  // closer than this to an example is accepted outright
  const LOOSE_NEAREST = 3.5, CLEAR_RATIO = 0.75;
  const round = v => Math.round(v * 1000) / 1000;

  /* 21 world landmarks -> shape relative to the wrist, in palm lengths. Left hands are mirrored. */
  function toRow(points, handedness){
    const o = points[0], flip = handedness === 'Left' ? -1 : 1;
    const palm = Math.hypot(points[9].x - o.x, points[9].y - o.y, points[9].z - o.z) || 1;
    const row = [];
    points.forEach(p => row.push(round(flip * (p.x - o.x) / palm), round((p.y - o.y) / palm), round((p.z - o.z) / palm)));
    while(row.length < ROW_WIDTH) row.push(0);
    return row;
  }

  /* builtin: {sign: [{w: 21 world points, l: 0|1}]} from asl-hands.json, for the given signs.
     Your own recordings are added to the same pool, so they count as extra examples. */
  function createReader(Model, builtin, signs){
    const model = new Model();
    signs.forEach(s => { model.samples[s] = (builtin[s] || []).slice(); });
    return {
      add(sign, rows){
        if(!signs.includes(sign)) return;
        rows.forEach(r => model.add(sign, Array.from({ length: 21 }, (_, i) => r.slice(i*3, i*3 + 3)), false));
      },
      /* The tracker sometimes names the wrong hand, so both are tried. */
      read(points, handedness){
        const world = points.map(p => [p.x, p.y, p.z]), isLeft = handedness === 'Left';
        const a = model.classify(world, isLeft), b = model.classify(world, !isLeft);
        const best = a && b ? (b.nearest < a.nearest ? b : a) : a;
        if(!best) return null;
        if(best.nearest < MAX_NEAREST) return best.letter;
        // Other people's hands sit further from the examples: accept only a clear winner.
        const near = {};
        for(const left of [isLeft, !isLeft]){
          for(const [sign, d] of Object.entries(model.nearestBy(world, left))) near[sign] = Math.min(near[sign] ?? Infinity, d);
        }
        const [first, second] = Object.entries(near).sort((x, y) => x[1] - y[1]);
        return second && first[1] < LOOSE_NEAREST && first[1] < CLEAR_RATIO * second[1] ? first[0] : null;
      },
    };
  }

  const api = { LETTERS, NUMBERS, ROWS, ROW_WIDTH, toRow, createReader };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Alphabet = api;
})(typeof window !== 'undefined' ? window : this);
