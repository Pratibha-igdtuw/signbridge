/* Shared hand-shape recognition for the translator, Live, Emergency and Practice pages.
   Finger state is read from joint angles in 3D, so it does not change when the hand is
   tilted or turned, or when the video is not square. */
(function(root){
  'use strict';

  // thumb, index, middle, ring, pinky (1 = extended)
  const SHAPE_TABLE = {
    '00000': 'FIST',  '11111': 'OPEN_HAND', '01000': 'ONE',   '01100': 'TWO',
    '11100': 'THREE', '01111': 'FOUR',      '01110': 'SIX',   '01101': 'SEVEN',
    '01011': 'EIGHT', '00111': 'NINE',      '10000': 'THUMB', '00001': 'PINKY',
    '11001': 'ILY',   '01001': 'ROCK',
  };

  const FINGERS = { index: [5,6,7,8], middle: [9,10,11,12], ring: [13,14,15,16], pinky: [17,18,19,20] };
  const MAX_FINGER_BEND = 80;   // degrees, summed over the two upper joints
  const UNSURE_BEND = 15;       // a finger this close to the limit is half bent: no word
  const MAX_THUMB_BEND = 60;
  const MIN_THUMB_SPREAD = 0.6; // thumb tip to index knuckle, in palm lengths
  const MAX_PINCH = 0.3;        // thumb tip to index tip, in palm lengths

  const sub = (a,b) => ({ x: a.x-b.x, y: a.y-b.y, z: (a.z||0)-(b.z||0) });
  const len = v => Math.hypot(v.x, v.y, v.z);
  const dist = (a,b) => len(sub(a,b));
  function angle(u,v){
    const c = (u.x*v.x + u.y*v.y + u.z*v.z) / ((len(u)*len(v)) || 1e-9);
    return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
  }
  const bend = (p,a,b,c,d) => angle(sub(p[b],p[a]), sub(p[c],p[b])) + angle(sub(p[c],p[b]), sub(p[d],p[c]));
  const margin = (value, limit, scale) => Math.min(Math.abs(value - limit) / scale, 1);

  /* image: 21 normalised landmarks. world: MediaPipe's metric 3D landmarks, preferred
     when present. size: {width, height} of the frame, used to undo the aspect ratio. */
  function classify(image, world, size){
    const w = (size && size.width) || 1, h = (size && size.height) || 1;
    const p = world || image.map(q => ({ x: q.x*w, y: q.y*h, z: (q.z||0)*w }));
    const palm = dist(p[0], p[9]) || 1e-9;

    const extended = {}, margins = [];
    let unsure = false;
    for(const name in FINGERS){
      const b = bend(p, ...FINGERS[name]);
      extended[name] = b < MAX_FINGER_BEND;
      margins.push(margin(b, MAX_FINGER_BEND, 60));
      if(Math.abs(b - MAX_FINGER_BEND) < UNSURE_BEND) unsure = true;
    }
    const thumbBend = bend(p, 1, 2, 3, 4);
    const spread = dist(p[4], p[5]) / palm;
    extended.thumb = thumbBend < MAX_THUMB_BEND && spread > MIN_THUMB_SPREAD;
    margins.push(margin(spread, MIN_THUMB_SPREAD, 0.3));

    let shapeKey = null;
    if(dist(p[4], p[8]) / palm < MAX_PINCH && extended.middle && extended.ring && extended.pinky){
      shapeKey = 'OK';
    } else if(!unsure){
      const code = ['thumb','index','middle','ring','pinky'].map(n => extended[n] ? '1' : '0').join('');
      shapeKey = SHAPE_TABLE[code] || null;
    }
    const confidence = margins.reduce((a,b) => a+b, 0) / margins.length;
    return { shapeKey, confidence, extended, unsure };
  }

  /* Majority vote over recent frames, so one misread frame does not restart the hold. */
  function createStabilizer(windowSize = 10, needed = 7){
    let frames = [], locked = null;
    return {
      push(shapeKey){
        frames.push(shapeKey || null);
        if(frames.length > windowSize) frames.shift();
        const count = k => frames.filter(f => f === k).length;
        let justLocked = false;
        if(locked && count(locked) < windowSize - needed + 1) locked = null;
        if(shapeKey && shapeKey !== locked && count(shapeKey) >= needed){ locked = shapeKey; justLocked = true; }
        return { locked, justLocked, count: shapeKey ? count(shapeKey) : 0, needed };
      },
      reset(){ frames = []; locked = null; },
    };
  }

  /* shape key -> {gesture_key, word, emoji}. A user's custom sign named after a shape wins. */
  function buildShapeMap(list){
    const map = {};
    const entry = g => ({ gesture_key: g.gesture_key, word: g.word, emoji: g.emoji });
    list.forEach(g => { if(g.detectable && g.shape_key) map[g.shape_key] = entry(g); });
    const shapes = Object.values(SHAPE_TABLE).concat('OK');
    list.forEach(g => { if(g.is_custom && shapes.includes(g.gesture_key)) map[g.gesture_key] = entry(g); });
    return map;
  }

  const api = { classify, createStabilizer, buildShapeMap, SHAPE_TABLE };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SignShape = api;
})(typeof window !== 'undefined' ? window : this);
