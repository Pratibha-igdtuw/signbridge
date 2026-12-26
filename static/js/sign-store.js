/* Signs you teach, kept in this browser (IndexedDB). Nothing is sent to the server.
   Signs listed in static/data/my-signs.json are shared with everyone who opens the site. */
(function(root){
  'use strict';

  const LANGUAGES = ['ASL', 'BSL', 'ASL-ABC'];   // ASL-ABC: your own letters and numbers
  const ROWS = 24, WIDTH = 86;                   // one recorded sign
  const MAX_PER_WORD = 10, MAX_TOTAL = 600;

  const clean = word => String(word || '').split(/\s+/).filter(Boolean).join(' ').toLowerCase();
  const validFrames = frames => Array.isArray(frames) && frames.length === ROWS && frames.every(row =>
    Array.isArray(row) && row.length === WIDTH && row.every(v => Number.isFinite(v) && Math.abs(v) < 100));
  const valid = s => !!s && LANGUAGES.includes(s.language) && clean(s.word).length > 0 && clean(s.word).length <= 60 && validFrames(s.frames);
  const keyOf = s => `${s.language}\n${clean(s.word)}\n${JSON.stringify(s.frames)}`;

  function createStore(backend, sharedSamples){
    let shared = Promise.resolve(sharedSamples || []).then(list => (Array.isArray(list) ? list : []).filter(valid));
    const sharedList = () => shared.then(list => list.map(s => ({ language: s.language, word: clean(s.word), frames: s.frames, shared: true })));
    const everything = async () => (await sharedList()).concat(await backend.all());

    async function add(language, word, frames){
      const sample = { language, word: clean(word), frames };
      if(!valid(sample)) throw new Error('A language, a word and one recorded sign are required');
      const mine = await backend.all();
      const same = mine.filter(s => s.language === language && s.word === sample.word).length;
      if(same >= MAX_PER_WORD) throw new Error(`"${sample.word}" already has ${MAX_PER_WORD} samples`);
      if(mine.length >= MAX_TOTAL) throw new Error('Sample limit reached');
      await backend.add(sample);
      return { word: sample.word, count: same + 1 };
    }

    return {
      add,
      list: async language => (await everything()).filter(s => s.language === language),
      remove: (language, word) => backend.removeWhere(s => s.language === language && s.word === clean(word)),

      async exportText(){
        const samples = (await everything()).map(({ language, word, frames }) => ({ language, word, frames }));
        return JSON.stringify({ app: 'signbridge-signs', version: 1, samples });
      },

      async importText(text){
        let file;
        try{ file = JSON.parse(text); }catch(e){ file = null; }
        if(!file || file.app !== 'signbridge-signs' || !Array.isArray(file.samples)) throw new Error('This is not a SignBridge signs file');
        const seen = new Set((await everything()).map(keyOf));
        let added = 0, skipped = 0;
        for(const s of file.samples){
          if(!valid(s) || seen.has(keyOf(s))){ skipped++; continue; }
          try{ await add(s.language, s.word, s.frames); added++; seen.add(keyOf(s)); }
          catch(e){ skipped++; }
        }
        return { added, skipped };
      },
    };
  }

  function memoryBackend(){
    let rows = [];
    return {
      all: async () => rows.slice(),
      add: async s => { rows.push(s); },
      removeWhere: async test => { rows = rows.filter(s => !test(s)); },
    };
  }

  function browserBackend(){
    let opening = null;
    const open = () => opening = opening || new Promise((resolve, reject) => {
      const request = indexedDB.open('signbridge-signs', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('samples', { autoIncrement: true });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { opening = null; reject(new Error('This browser would not let the site store your signs.')); };
    });
    async function run(mode, work){
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('samples', mode);
        const result = work(tx.objectStore('samples'));
        tx.oncomplete = () => resolve(result && result.result);
        tx.onerror = tx.onabort = () => reject(new Error('Your signs could not be read or saved in this browser.'));
      });
    }
    return {
      all: () => run('readonly', s => s.getAll()),
      add: sample => run('readwrite', s => s.add(sample)),
      removeWhere: test => run('readwrite', s => {
        s.openCursor().onsuccess = event => {
          const cursor = event.target.result;
          if(!cursor) return;
          if(test(cursor.value)) cursor.delete();
          cursor.continue();
        };
      }),
    };
  }

  /* The store the pages use. Signs recorded before this change were kept on the server;
     they are copied into the browser once. */
  async function open(){
    const getJson = url => fetch(url).then(r => r.ok ? r.json() : null).catch(() => null);
    const shared = await getJson('/static/data/my-signs.json');
    const store = createStore(browserBackend(), (shared && shared.samples) || []);
    if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    let copied = true;
    try{ copied = !!localStorage.getItem('sb_signs_copied'); }catch(e){}
    if(!copied){
      const samples = [];
      let complete = true;
      for(const language of LANGUAGES){
        const rows = await getJson(`/api/signs/samples?language=${language}`);
        if(rows) rows.forEach(r => samples.push({ language, word: r.word, frames: r.frames }));
        else complete = false;
      }
      if(samples.length) await store.importText(JSON.stringify({ app: 'signbridge-signs', samples }));
      if(complete){ try{ localStorage.setItem('sb_signs_copied', '1'); }catch(e){} }
    }
    return store;
  }

  const api = { createStore, memoryBackend, open, MAX_PER_WORD };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SignStore = api;
})(typeof window !== 'undefined' ? window : this);
