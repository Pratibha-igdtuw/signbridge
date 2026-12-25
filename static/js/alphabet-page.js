/* Alphabet page: fingerspell with the built-in examples; your own recordings are extra. */
(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const video = $('abVideo'), overlay = $('abOverlay'), ctx = overlay.getContext('2d');
  const stabilizer = SignShape.createStabilizer();
  let builtin = null, readers = null, mode = 'letters', taught = [], camera = null, hands = null, word = '', capture = null, speakOn = true, goneSince = 0;
  const WORD_END_MS = 800;   // hand out of view this long ends the word

  const status = text => { $('abStatus').textContent = text; };
  async function api(url, options){
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || `Server error ${res.status}`);
    return data;
  }
  const post = (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const say = text => { if(speakOn && window.speechSynthesis){ speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } };
  const known = () => new Set(taught.map(t => t.letter));
  const signs = () => mode === 'letters' ? Alphabet.LETTERS : Alphabet.NUMBERS;
  function buildReaders(){
    if(!builtin) return;
    readers = {};
    for(const [name, list] of [['letters', Alphabet.LETTERS], ['numbers', Alphabet.NUMBERS]]){
      readers[name] = Alphabet.createReader(AlphabetModel, builtin, list);
      taught.forEach(t => readers[name].add(t.letter, t.rows));
    }
  }
  const showWord = () => { $('abWord').textContent = word || '—'; };

  function showGrid(){
    const done = known(), grid = $('abGrid'); grid.textContent = '';
    signs().forEach(sign => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = sign;
      b.className = 'btn ' + (done.has(sign) ? 'btn-primary' : 'btn-outline');
      b.title = 'Add an example with your own hand';
      b.addEventListener('click', () => record(sign));
      grid.appendChild(b);
    });
    const n = signs().filter(s => done.has(s)).length;
    $('abCount').textContent = `${n} with your own example added`;
    $('abForget').hidden = !taught.length;
  }

  function record(letter){
    if(!camera) return status('Start the camera first.');
    const job = capture = { letter, rows: [], armed: false };
    let n = 3;
    (function tick(){
      if(capture !== job) return;
      if(n) { status(`Make the sign ${letter}. Recording in ${n--}…`); return setTimeout(tick, 1000); }
      job.armed = true; status(`Hold ${letter} still…`);
    })();
  }

  async function save(job){
    try{
      await post('/api/signs/samples', { language: 'ASL-ABC', word: job.letter, frames: job.rows });
      taught.push({ letter: job.letter, rows: job.rows });
      buildReaders(); showGrid(); stabilizer.reset();
      status(`Saved your example of ${job.letter}.`);
    }catch(e){ status(e.message); }
  }

  function onResults(results){
    overlay.width = video.videoWidth || 640; overlay.height = video.videoHeight || 480;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const image = results.multiHandLandmarks && results.multiHandLandmarks[0];
    const world = results.multiHandWorldLandmarks && results.multiHandWorldLandmarks[0];
    if(!image || !world){
      stabilizer.push(null); $('abLetter').textContent = '—';
      goneSince = goneSince || performance.now();
      if(!capture && word && !word.endsWith(' ') && performance.now() - goneSince >= WORD_END_MS) endWord();
      return;
    }
    goneSince = 0;
    if(window.drawConnectors && window.HAND_CONNECTIONS){
      drawConnectors(ctx, image, HAND_CONNECTIONS, { color: '#3FD9C7', lineWidth: 3 });
      drawLandmarks(ctx, image, { color: '#F2A33E', lineWidth: 1, radius: 3 });
    }
    const row = Alphabet.toRow(world, results.multiHandedness && results.multiHandedness[0].label);
    if(capture){
      if(!capture.armed) return;
      capture.rows.push(row);
      if(capture.rows.length === Alphabet.ROWS){ const job = capture; capture = null; save(job); }
      return;
    }
    if(!readers) return;
    const letter = readers[mode].read(world, results.multiHandedness && results.multiHandedness[0].label);
    $('abLetter').textContent = letter || '—';
    const held = stabilizer.push(letter);
    if(held.justLocked){ word += held.locked.toLowerCase(); showWord(); say(held.locked.toLowerCase()); }
  }

  function endWord(){
    const last = word.trim().split(' ').pop();
    word += ' '; showWord(); say(last);
    post('/api/translate', { source: 'sign', text: last, language: 'ASL' }).catch(() => status('Spoken, but it could not be saved to history.'));
  }

  function stop(){
    if(camera) camera.stop();
    camera = null; capture = null; stabilizer.reset();
    if(video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    $('abCamOff').style.display = 'flex';
    $('abStart').disabled = false; $('abStop').disabled = true;
  }

  $('abStart').addEventListener('click', async () => {
    if(!window.Hands || !window.Camera) return status('The tracking library did not load. Check your internet connection and reload.');
    $('abStart').disabled = true;
    try{
      if(!hands){
        hands = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}` });
        hands.setOptions({ maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 });
        hands.onResults(onResults);
      }
      $('abCamOff').style.display = 'none';
      camera = new Camera(video, { onFrame: async () => { await hands.send({ image: video }); }, width: 640, height: 480 });
      await camera.start();
      $('abStop').disabled = false;
      status('Ready. Hold a sign still for a moment.');
    }catch(e){ stop(); status('Camera access was blocked or is unavailable.'); }
  });
  $('abStop').addEventListener('click', stop);
  $('abMute').addEventListener('click', e => { speakOn = !speakOn; e.target.textContent = speakOn ? '🔊 Speak: On' : '🔈 Speak: Off'; });
  $('abSpace').addEventListener('click', () => { if(word && !word.endsWith(' ')){ word += ' '; showWord(); } });
  $('abBack').addEventListener('click', () => { word = word.slice(0, -1); showWord(); });
  $('abClear').addEventListener('click', () => { word = ''; showWord(); });
  $('abSay').addEventListener('click', () => {
    const text = word.trim();
    if(!text) return;
    say(text);
  });

  function choose(name){
    mode = name; capture = null; stabilizer.reset();
    $('abLetters').className = 'btn ' + (name === 'letters' ? 'btn-primary' : 'btn-outline');
    $('abNumbers').className = 'btn ' + (name === 'numbers' ? 'btn-primary' : 'btn-outline');
    $('abLetter').textContent = '—'; showGrid();
  }
  $('abLetters').addEventListener('click', () => choose('letters'));
  $('abNumbers').addEventListener('click', () => choose('numbers'));
  $('abForget').addEventListener('click', async () => {
    if(!confirm('Delete all your own letter and number recordings? The built-in examples stay.')) return;
    try{
      for(const sign of known()) await api(`/api/signs/samples?language=ASL-ABC&word=${encodeURIComponent(sign)}`, { method: 'DELETE' });
      taught = []; buildReaders(); showGrid(); status('Your recordings were deleted.');
    }catch(e){ status(e.message); }
  });

  showGrid();
  api('/static/data/asl-hands.json')
    .then(data => { builtin = data.samples; buildReaders(); })
    .catch(() => status('The built-in examples could not be loaded. Reload the page.'));
  api('/api/signs/samples?language=ASL-ABC')
    .then(list => { taught = list.map(s => ({ letter: s.word.toUpperCase(), rows: s.frames })); buildReaders(); showGrid(); })
    .catch(e => status(e.message));
})();
