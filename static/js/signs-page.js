/* Sign Words page: camera, teaching (ASL and BSL) and matching. */
(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const video = $('swVideo'), overlay = $('swOverlay'), ctx = overlay.getContext('2d');

  const segmenter = SignWords.createSegmenter();
  let language = 'ASL', speakOn = true, camera = null, holistic = null;
  let sentence = [];
  const store = SignStore.open();   // signs live in this browser
  const examples = { ASL: [], BSL: [] };   // taught signs, never mixed between languages
  let recording = null;            // {word} while waiting for a teaching example
  let queue = Promise.resolve();   // keeps words in the order they were signed

  const status = text => { $('swStatus').textContent = text; };
  const size = () => ({ width: video.videoWidth, height: video.videoHeight });
  const say = text => { if(speakOn && window.speechSynthesis){ speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } };

  async function api(url, options){
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || `Server error ${res.status}`);
    return data;
  }
  const post = (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  function showSentence(){ $('swSentence').textContent = sentence.join(' ') || '—'; }

  function accept(word){
    $('swWord').textContent = word;
    $('swChoices').textContent = '';
    sentence.push(word); showSentence(); say(word);
    status('Ready for the next sign.');
    post('/api/translate', { source: 'sign', text: word, language }).catch(() => status('Word shown, but it could not be saved to history.'));
  }

  function unsure(choices){
    $('swWord').textContent = '?';
    status(choices.length ? 'Not sure. Sign again, or tap the word you meant.' : 'Not recognised. Please sign again.');
    const box = $('swChoices'); box.textContent = '';
    choices.forEach(word => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'suggestion-chip'; b.textContent = word;
      b.addEventListener('click', () => accept(word));
      box.appendChild(b);
    });
  }

  const matchTaught = (lang, frames) => SignWords.match(SignWords.toExample(frames, size()), examples[lang]);

  // Matching uses only the signs taught for the chosen language.
  function recognise(lang, frames){
    const result = matchTaught(lang, frames);
    if(!result.ready) status(`Teach at least one word first (${SignWords.MIN_SAMPLES} examples).`);
    else if(result.sure) accept(result.word);
    else unsure(result.choices);
  }

  async function saveExample(lang, word, frames){
    const example = SignWords.toExample(frames, size());
    const saved = await (await store).add(lang, word, example);
    examples[lang].push({ word: saved.word, frames: example });
    showWords();
    status(`Saved example ${saved.count} of "${saved.word}".`);
  }

  function onSign(frames){
    const job = recording;
    recording = null; $('swRecord').disabled = false;
    const lang = language;
    queue = queue
      .then(() => job ? saveExample(job.lang, job.word, frames) : recognise(lang, frames))
      .catch(e => status(e.message));
  }

  function onResults(results){
    overlay.width = video.videoWidth || 640; overlay.height = video.videoHeight || 480;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if(window.drawConnectors && window.HAND_CONNECTIONS){
      [results.leftHandLandmarks, results.rightHandLandmarks].filter(Boolean).forEach(hand => {
        drawConnectors(ctx, hand, HAND_CONNECTIONS, { color: '#3FD9C7', lineWidth: 3 });
        drawLandmarks(ctx, hand, { color: '#F2A33E', lineWidth: 1, radius: 3 });
      });
    }
    if(recording && !recording.armed) return;   // countdown running
    const wasActive = segmenter.active;
    const sign = segmenter.push(SignWords.toFrame(results), SignWords.handsUp(results, size()), performance.now());
    if(!wasActive && segmenter.active) status('Signing… lower your hands when done.');
    if(sign) onSign(sign);
    else if(wasActive && !segmenter.active) status('That was too short. Please sign again.');
  }

  function showWords(){
    const counts = {}, own = new Set();
    const lang = language;
    examples[lang].forEach(e => { counts[e.word] = (counts[e.word] || 0) + 1; if(!e.shared) own.add(e.word); });
    const list = $('swWords'); list.textContent = '';
    Object.keys(counts).sort().forEach(word => {
      const li = document.createElement('li');
      const note = counts[word] < SignWords.MIN_SAMPLES ? ` (record ${SignWords.MIN_SAMPLES - counts[word]} more)` : '';
      li.textContent = `${word}: ${counts[word]} example(s)${note} `;
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'btn btn-outline'; del.textContent = 'Delete';
      del.addEventListener('click', async () => {
        if(!confirm(`Delete your examples of "${word}"?`)) return;
        try{
          await (await store).remove(lang, word);
          await loadExamples();
        }catch(e){ status(e.message); }
      });
      if(own.has(word)) li.appendChild(del);
      list.appendChild(li);
    });
  }

  function choose(lang){
    language = lang;
    segmenter.reset(); recording = null; $('swRecord').disabled = false;
    $('swLangLabel').textContent = `· ${lang}`;
    $('swASL').className = 'btn ' + (lang === 'ASL' ? 'btn-primary' : 'btn-outline');
    $('swBSL').className = 'btn ' + (lang === 'BSL' ? 'btn-primary' : 'btn-outline');
    $('swTeachTitle').textContent = `Teach ${lang === 'ASL' ? 'an ASL' : 'a BSL'} sign`;
    showWords();
    $('swWord').textContent = '—'; $('swChoices').textContent = '';
    status('');
  }

  $('swASL').addEventListener('click', () => choose('ASL'));
  $('swBSL').addEventListener('click', () => choose('BSL'));
  $('swMute').addEventListener('click', e => { speakOn = !speakOn; e.target.textContent = speakOn ? '🔊 Speak: On' : '🔈 Speak: Off'; });
  $('swSay').addEventListener('click', () => { if(sentence.length && window.speechSynthesis){ speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(sentence.join(' '))); } });
  $('swUndo').addEventListener('click', () => { sentence.pop(); showSentence(); });
  $('swClear').addEventListener('click', () => { sentence = []; showSentence(); $('swWord').textContent = '—'; });

  $('swRecord').addEventListener('click', () => {
    const word = $('swTeachWord').value.trim();
    if(!word) return status('Type the word first.');
    if(!camera) return status('Start the camera first.');
    const job = recording = { word, lang: language, armed: false };
    $('swRecord').disabled = true; segmenter.reset();
    let n = 3;
    (function tick(){
      if(recording !== job) return;
      if(n){ status(`Put your hands down. Recording "${word}" in ${n--}…`); return setTimeout(tick, 1000); }
      job.armed = true; status(`Sign "${word}" now, then lower your hands.`);
    })();
  });

  function stop(){
    if(camera) camera.stop();
    camera = null;
    if(video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
    segmenter.reset(); recording = null; $('swRecord').disabled = false;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    $('swCamOff').style.display = 'flex'; $('swCamOff').textContent = 'Camera stopped.';
    $('swStart').disabled = false; $('swStop').disabled = true;
  }
  $('swStop').addEventListener('click', stop);

  $('swStart').addEventListener('click', async () => {
    if(!window.Holistic || !window.Camera){ return status('The tracking library did not load. Check your internet connection and reload.'); }
    $('swStart').disabled = true;
    try{
      if(!holistic){
        holistic = new Holistic({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/${f}` });
        holistic.setOptions({ modelComplexity: 0, smoothLandmarks: true, refineFaceLandmarks: false,
                              minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
        holistic.onResults(onResults);
      }
      status('Loading the tracker. The first time can take a while…');
      $('swCamOff').style.display = 'none';
      camera = new Camera(video, { onFrame: async () => { await holistic.send({ image: video }); }, width: 640, height: 480 });
      await camera.start();
      $('swStop').disabled = false;
      status('Ready. Raise your hands and sign one word.');
    }catch(e){
      stop(); status('Camera access was blocked or is unavailable.');
    }
  });

  async function loadExamples(){
    for(const lang of ['ASL', 'BSL']) examples[lang] = await (await store).list(lang);
    showWords();
  }

  $('swExport').addEventListener('click', async () => {
    try{
      const url = URL.createObjectURL(new Blob([await (await store).exportText()], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = 'my-signs.json';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }catch(e){ status(e.message); }
  });
  $('swImport').addEventListener('change', async event => {
    const file = event.target.files[0];
    if(!file) return;
    try{
      const { added, skipped } = await (await store).importText(await file.text());
      await loadExamples();
      status(`Imported ${added} example(s); skipped ${skipped} already present or unreadable.`);
    }catch(e){ status(e.message); }
    event.target.value = '';
  });

  loadExamples().catch(e => status(e.message));
})();
