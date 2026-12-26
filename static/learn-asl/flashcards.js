// SignBridge Learn tab: ASL flash cards.
// Adapted from asl-flashcards by Eli Utley (MIT licence, see LICENSE.txt):
// https://github.com/eliutley1-hash/asl-flashcards
import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { AlphabetModel, LETTERS, strokeDistance } from "./model.js";

// The reader is the finger-frame ASL model, trained on Eli's scans
// (data.json). Card pictures: Gallaudet chart drawings, with photos for 1 to 5;
// 10 uses the A hand, shaking.
const TIPS = {
  A: "Make a fist. Your thumb rests straight up against the side of your pointer finger.",
  B: "Four fingers straight up and together. Fold your thumb across your palm.",
  C: "Curve your fingers and thumb into the shape of a C.",
  D: "Pointer finger straight up. The other fingertips touch your thumb in a circle.",
  E: "Bend your fingers down so the tips rest on your thumb, tucked across your palm.",
  F: "Touch your thumb and pointer finger in a circle. The other three fingers point up and spread.",
  G: "Hand sideways. Pointer finger and thumb point out, parallel to each other.",
  H: "Hand sideways. Pointer and middle finger point out together.",
  I: "Make a fist with your pinky straight up.",
  J: "Make an I, then draw a J in the air with your pinky: down, then curve.",
  K: "Pointer and middle finger up in a V. Your thumb touches the middle finger between them.",
  L: "Pointer finger up and thumb out, making an L.",
  M: "Tuck your thumb under your first three fingers.",
  N: "Tuck your thumb under your first two fingers.",
  O: "All your fingertips touch your thumb, making an O.",
  P: "Make a K, then tip your hand so it points down.",
  Q: "Make a G, then tip your hand so it points down.",
  R: "Cross your middle finger over your pointer finger.",
  S: "Make a fist with your thumb across the front of your fingers.",
  T: "Make a fist with your thumb tucked between your pointer and middle finger.",
  U: "Pointer and middle finger straight up and together.",
  V: "Pointer and middle finger straight up and spread apart.",
  W: "Pointer, middle and ring finger up and spread.",
  X: "Make a fist with your pointer finger raised and hooked.",
  Y: "Thumb and pinky out, the other fingers folded down.",
  Z: "Point your pointer finger out and draw a Z in the air.",
  1: "Pointer finger up, palm facing you.",
  2: "Pointer and middle finger up and spread, palm facing you.",
  3: "Thumb, pointer and middle finger up, palm facing you.",
  4: "Four fingers up and spread, thumb tucked in, palm facing you.",
  5: "All five fingers up and spread, palm facing you.",
  6: "Thumb touches your pinky. The other three fingers point up.",
  7: "Thumb touches your ring finger. The others point up.",
  8: "Thumb touches your middle finger. The others point up.",
  9: "Thumb touches your pointer finger. The others point up.",
  10: "Thumbs up, and shake it side to side a little.",
  ILY: "Thumb, pointer finger and pinky out. Middle and ring fingers folded down. Palm faces out.",
};
const LABELS = { ILY: "I Love You" };
const label = (s) => LABELS[s] || s;
// card pictures: Gallaudet chart drawings; I Love You is the chart L + Y
const PICTURES = { "1": "1.jpg", "2": "2.jpg", "3": "3.jpg", "4": "4.jpg", "5": "5.jpg", "10": "10b.svg", ILY: "ILY.svg" };
// 1 to 5 are signed with the palm facing you; a note says so under the photo
const PALM_IN = ["1", "2", "3", "4", "5"];
const NUMBERS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
const DECK = [...LETTERS, ...NUMBERS, "ILY"], LAST = DECK.length - 1;
const isNumber = (s) => NUMBERS.includes(s);
const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const $ = (id) => document.getElementById(id);
const HERE = new URL(".", import.meta.url).href;
const stage = $("stage"), card = $("card"), statusEl = $("status"), video = $("cam"), out = $("out"), camBox = $("camBox");
const ctx = out.getContext("2d"), pic = $("pic");

// ---------- data ----------
const alphabet = new AlphabetModel(), numbers = new AlphabetModel();
const hasData = (s) => s === "ILY" || (isNumber(s) ? numbers : alphabet).count(s) > 0;
// ---------- loading: start every download the moment the page opens, while people read the
// intro and set up their phone, and show how far along it is (Eli 2026-12-10: a minute on plane WiFi)
// Google's own copy of the model: free to serve, so a busy day costs nothing in bandwidth
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const loads = {};
function download(url, guess) {
  const item = loads[url] = { got: 0, total: guess };
  return fetch(url).then(async (r) => {
    if (!r.ok || !r.body) throw new Error("download failed: " + url);
    const total = Number(r.headers.get("content-length")) || 0;
    if (total && !r.headers.get("content-encoding")) item.total = total;
    const reader = r.body.getReader(), parts = [];
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); item.got += value.length; showProgress(); }
    item.got = item.total = Math.max(item.got, 1); showProgress();
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all;
  });
}
let loadText = "Loading hand tracking";
function showProgress() {
  const list = Object.values(loads), got = list.reduce((n, i) => n + Math.min(i.got, i.total), 0), total = list.reduce((n, i) => n + i.total, 0);
  const pct = total ? Math.min(99, Math.round((got / total) * 100)) : 0;
  $("loadBar").style.width = pct + "%";
  if (statusEl.dataset.loading === "1") $("statusText").textContent = `${loadText}... ${pct}%`;
}
// sizes as sent, so the bar moves smoothly before the real sizes arrive
const modelBytes = download(MODEL, 7.8e6);
const wasmWarm = download(WASM + "/vision_wasm_internal.wasm", 9.4e6).catch(() => null);
const dataReady = Promise.all([
  download(HERE + "data.json", 3e6).then((b) => JSON.parse(new TextDecoder().decode(b))).then((data) => {
    for (const [sign, frames] of Object.entries(data.samples || {})) (isNumber(sign) ? numbers : alphabet).samples[sign] = frames;
    alphabet.strokes = data.strokes || {}; alphabet.cache = numbers.cache = null;
  })
]);

// ---------- layout: the camera fills its box, mirrored like a selfie ----------
let W = 0, H = 0, dpr = 1, layout = { offX: 0, offY: 0, dispW: 0, dispH: 0 };
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.round(camBox.clientWidth * dpr); H = Math.round(camBox.clientHeight * dpr);
  out.width = W; out.height = H;
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
  const scale = Math.max(W / vw, H / vh);
  layout = { dispW: vw * scale, dispH: vh * scale, offX: (W - vw * scale) / 2, offY: (H - vh * scale) / 2 };
}
new ResizeObserver(resize).observe(camBox);
new ResizeObserver(resize).observe(pic);
const toScreen = (p) => [layout.offX + (1 - p.x) * layout.dispW, layout.offY + p.y * layout.dispH];
const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const len3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const straightness = (p, [m, pip, dip, tip]) => len3(p[m], p[tip]) / Math.max(len3(p[m], p[pip]) + len3(p[pip], p[dip]) + len3(p[dip], p[tip]), 1e-6);

// ---------- tracking ----------
let landmarker = null;
async function setupTracking() {
  await wasmWarm;
  const files = await FilesetResolver.forVisionTasks(WASM);
  const buffer = await modelBytes;
  const options = (delegate) => ({
    baseOptions: { modelAssetBuffer: buffer, delegate },
    runningMode: "VIDEO", numHands: 1, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6,
  });
  try { landmarker = await HandLandmarker.createFromOptions(files, options("GPU")); }
  catch { landmarker = await HandLandmarker.createFromOptions(files, options("CPU")); }
}

// ---------- the cards ----------
const SAVE_KEY = "asl-cards-v1-" + ($("stage").dataset.user || "");
const learned = new Set((() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "[]"); } catch { return []; } })());
const saveLearned = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify([...learned])); } catch {} };
const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// mode: "learn" (picture shown), "quizIntro", "quiz" (no picture until Hint), "done"
const SPELL_WORDS = ["FAMILY", "HELLO", "ZEBRA"];
const game = { spell: { word: "", at: 0 }, mode: "learn", index: 0, quiz: [], quizAt: 0, hinted: new Set(), skipped: new Set(), isHint: false, rightAt: 0 };
const target = () => game.mode === "quiz" ? game.quiz[game.quizAt] : game.mode === "spell" ? game.spell.word[game.spell.at] : DECK[game.index];

function button(label, onClick, isMain = false) {
  const b = document.createElement("button"); b.textContent = label; b.onclick = onClick; if (isMain) b.className = "main"; return b;
}
function render() {
  const buttons = $("buttons"); buttons.innerHTML = "";
  $("tip").style.display = "";
  card.classList.toggle("right", !!game.rightAt);
  $("picWrap").classList.toggle("hidden", (game.mode === "quiz" || game.mode === "spell") && !game.isHint);
  $("picWrap").style.display = game.mode === "quizIntro" || game.mode === "done" || game.mode === "spellPick" || (game.mode === "spell" && game.spell.at >= game.spell.word.length) ? "none" : "";
  $("letter").classList.toggle("word", game.mode === "spell");
  $("check").style.display = game.mode === "spell" || game.mode === "spellPick" ? "none" : "";
  const letter = target();
  if (game.mode === "spellPick") {
    $("where").textContent = "Spell a word";
    $("letterText").textContent = "Spell"; $("letter").classList.remove("long");
    $("tip").textContent = "Pick a word to try, or type your own. Sign it one letter at a time and each letter turns green.";
    $("state").textContent = "";
    for (const w of SPELL_WORDS) buttons.append(button(w, () => startSpell(w)));
    const own = document.createElement("form"); own.className = "spell-own";
    own.innerHTML = `<input id="ownWord" maxlength="12" placeholder="Your own word" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Your own word"><button class="main" type="submit">Spell it</button>`;
    own.onsubmit = (e) => { e.preventDefault(); const w = $("ownWord").value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 12); if (w) startSpell(w); else $("ownWord").focus(); };
    buttons.append(own);
    buttons.append(button("Back to the cards", () => go(0)));
  } else if (game.mode === "spell") {
    const { word, at } = game.spell, done = at >= word.length;
    $("where").textContent = done ? "Spell a word" : `Spell a word · letter ${at + 1} of ${word.length}`;
    $("letterText").innerHTML = [...word].map((l, i) => `<span class="sl ${i < at || (i === at && game.rightAt) ? "done" : i === at ? "now" : ""}">${l}</span>`).join("");
    $("letter").classList.remove("long");
    $("tip").textContent = done ? "" : TIPS[letter];
    $("tip").style.display = done || !game.isHint ? "none" : "";
    $("state").textContent = done ? `Congratulations! You spelled ${word}.` : game.rightAt ? "Got it." : `Sign ${letter}.`;
    if (done) buttons.append(button("Try another word", spellPick, true), button("Back to the cards", () => go(0)));
    else buttons.append(button(game.isHint ? "Hide hint" : "Hint", () => { game.isHint = !game.isHint; render(); }), button("Skip letter", () => nextSpell()), button("New word", spellPick));
  } else if (game.mode === "learn") {
    $("where").textContent = `Card ${game.index + 1} of ${DECK.length}`;
    $("letterText").textContent = label(letter); $("letter").classList.toggle("long", label(letter).length > 3);
    $("tip").textContent = TIPS[letter];
    $("state").textContent = game.rightAt ? "You got it." : hasData(letter) ? (letter === "10" ? "Make the shape, then shake it side to side." : AIR_LETTERS.some((a) => a.letter === letter) ? "Make the shape, then draw it in the air." : "Copy the picture and hold it still.") : "This one can't be read yet. Press Skip.";
    buttons.append(button("Back", () => go(game.index - 1)), button(game.index === LAST ? "Go to the quiz" : "Skip", () => (game.index === LAST ? quizIntro() : go(game.index + 1))));
  } else if (game.mode === "quizIntro") {
    $("where").textContent = `${learned.size} of ${DECK.length} checked off`;
    $("letterText").textContent = "Quiz";
    $("tip").textContent = "Now try them with no picture. They come in a random order. Press Hint if you get stuck.";
    $("state").textContent = "";
    buttons.append(button("Start the quiz", startQuiz, true), button("Back to the cards", () => go(0)));
  } else if (game.mode === "quiz") {
    $("where").textContent = `Quiz ${game.quizAt + 1} of ${game.quiz.length}`;
    $("letterText").textContent = label(letter); $("letter").classList.toggle("long", label(letter).length > 3);
    $("tip").textContent = TIPS[letter];
    $("state").textContent = game.rightAt ? "You got it." : "Sign it.";
    buttons.append(button(game.isHint ? "Hide hint" : "Hint", () => { game.isHint = !game.isHint; if (game.isHint) game.hinted.add(letter); render(); }), button("Skip", () => { game.skipped.add(letter); nextQuiz(); }));
  } else {
    const clean = game.quiz.length - game.hinted.size - game.skipped.size;
    $("where").textContent = "Quiz done";
    $("letterText").textContent = `${clean}/${game.quiz.length}`;
    $("tip").textContent = `${clean} without a hint${game.hinted.size ? `, ${game.hinted.size} with a hint` : ""}${game.skipped.size ? `, ${game.skipped.size} skipped` : ""}.${game.hinted.size + game.skipped.size ? ` Work on: ${[...new Set([...game.hinted, ...game.skipped])].sort().join(" ")}` : " Every letter, no help."}`;
    $("state").textContent = "";
    buttons.append(button("Spell FAMILY", () => startSpell("FAMILY"), true), button("Quiz again", startQuiz), button("Spell a word", spellPick));
  }
  const now = game.mode === "learn" ? game.index : -1;
  $("strip").innerHTML = DECK.map((l, i) => `<span data-i="${i}" class="${learned.has(l) ? "done" : ""} ${i === now ? "now" : ""}">${l}</span>`).join("");
}
$("strip").addEventListener("click", (e) => { const i = e.target.dataset?.i; if (i !== undefined) go(+i); });
function go(i) { game.mode = "learn"; game.index = Math.max(0, Math.min(LAST, i)); reset(); render(); }
function spellPick() { game.mode = "spellPick"; reset(); render(); }
function startSpell(word) { game.mode = "spell"; game.spell = { word, at: 0 }; reset(); render(); }
function nextSpell() {
  game.spell.at++; reset();
  if (game.spell.at >= game.spell.word.length) game.rightAt = performance.now();
  render();
}
function quizIntro() { game.mode = "quizIntro"; reset(); render(); }
function startQuiz() { game.mode = "quiz"; game.quiz = shuffle(DECK.filter(hasData)); game.quizAt = 0; game.hinted = new Set(); game.skipped = new Set(); reset(); render(); }
function nextQuiz() { game.quizAt++; reset(); if (game.quizAt >= game.quiz.length) { game.mode = "done"; } render(); }
// a side to side shake: the thumb tip changes direction at least twice in the
// last 1.6 s, each swing at least a sixth of a palm wide. The thumb, not the
// wrist: a 10 shake is a twist of the wrist, so the wrist itself barely moves
// and 10 almost never counted (Eli 2026-12-10: "10 also inst working very well").
function isShaking(now) {
  const run = read.trail.filter((q) => now - q.t < 1600);
  if (run.length < 8) return false;
  const palm = run.reduce((sum, q) => sum + q.size, 0) / run.length, need = palm * 0.16;
  let turns = 0, dir = 0, ext = run[0].tips[4][0];
  for (const q of run) {
    const x = q.tips[4][0];
    if (dir === 0) { if (Math.abs(x - ext) > need) { dir = Math.sign(x - ext); ext = x; } }
    else if ((x - ext) * dir > 0) ext = x;
    else if ((ext - x) * dir > need) { turns++; dir = -dir; ext = x; }
  }
  return turns >= 2;
}
function reset() { game.rightAt = 0; read.tenAt = 0; game.isHint = false; read.history = []; read.shown = null; read.hold = null; read.trail = []; read.airCooldown = performance.now() + 600; read.firstSeen = 0; }
function gotIt(now) {
  if (game.rightAt) return;
  if (game.mode === "spell") { game.rightAt = now; render(); setTimeout(() => { if (game.mode === "spell" && game.rightAt === now) nextSpell(); }, 450); return; }
  game.rightAt = now;
  if (game.mode === "learn") { learned.add(target()); saveLearned(); }
  render();
  const at = now;
  setTimeout(() => {
    if (game.rightAt !== at) return;
    if (game.mode === "learn") game.index === LAST ? quizIntro() : go(game.index + 1);
    else if (game.mode === "quiz") nextQuiz();
  }, game.mode === "spell" ? 0 : 1100);
}

// ---------- reading the hand ----------
const read = { hand: null, history: [], shown: null, hold: null, trail: [], air: null, airCooldown: 0, firstSeen: 0 };
const HOLD_MS = 500, SETTLE_MS = 500;
const AIR_LETTERS = [
  { letter: "Z", tip: 8, shape: "isPoint", limit: 0.17, ownLimit: 0.2 },
  { letter: "J", tip: 20, shape: "isPinky", limit: 0.13, ownLimit: 0.18 },
];
// I Love You: thumb, pointer and pinky out, middle and ring down. Checked
// against all 36 of Eli's scans: none of them (I, Y, L, D included) pass.
function isILY(world) {
  const f = (k) => straightness(world, [k, k + 1, k + 2, k + 3]);
  const thumbOut = len3(world[4], world[9]) / (len3(world[0], world[9]) || 1);
  return f(5) > 0.88 && f(17) > 0.92 && f(9) < 0.75 && f(13) < 0.85 && thumbOut > 0.7;
}
function handShapes(world) {
  const f = (k) => straightness(world, [k, k + 1, k + 2, k + 3]);
  const index = f(5), middle = f(9), ring = f(13), pinky = f(17);
  return { isPoint: index > 0.75 && middle < 0.8 && ring < 0.85 && pinky < 0.88, isPinky: pinky > 0.7 && index < 0.85 && middle < 0.85 };
}
function checkAir(now, air) {
  if (now < read.airCooldown) return null;
  const run = read.trail.filter((q) => now - q.t < 1600);
  if (run.length < 8) return null;
  const size = run.reduce((sum, q) => sum + q.size, 0) / run.length;
  let best = null;
  for (let i = 0; i <= run.length - 8; i += 2) {
    if (now - run[i].t < 350) break;
    const piece = run.slice(i);
    if (piece.filter((q) => q[air.shape]).length < piece.length * 0.75) continue;
    const path = piece.map((q) => q.tips[air.tip]);
    let length = 0;
    for (let k = 1; k < path.length; k++) length += distance(path[k], path[k - 1]);
    if (length < size) continue;
    const d = strokeDistance(path, air.letter, alphabet.strokes[air.letter] || []);
    const score = Math.min(d.own / air.ownLimit, d.built / air.limit);
    if (score < 1 && (!best || score < best.score)) best = { score, path };
  }
  return best && { letter: air.letter, path: best.path };
}
function pickHand(result) {
  const marks = result.landmarks || [], worlds = result.worldLandmarks || [];
  const sides = result.handednesses || result.handedness || [];
  if (!marks[0] || !worlds[0]) return null;
  return { screen: marks[0].map(toScreen), world: worlds[0].map((q) => [q.x, q.y, q.z]), isLeft: sides[0]?.[0]?.categoryName === "Left" };
}
function updateRead(result, now) {
  const hand = pickHand(result);
  if (!hand) { read.hand = null; read.trail = []; read.history = []; read.shown = null; read.hold = null; read.firstSeen = 0; return; }
  // smooth the drawn skeleton a little so it doesn't shake
  if (read.hand && now - read.hand.seen < 200) hand.drawn = hand.screen.map((p, k) => [read.hand.drawn[k][0] + (p[0] - read.hand.drawn[k][0]) * 0.6, read.hand.drawn[k][1] + (p[1] - read.hand.drawn[k][1]) * 0.6]);
  else hand.drawn = hand.screen;
  hand.seen = now; read.firstSeen ||= now;
  // steady the 3D hand a little before reading it (less flicker between signs)
  const prev = read.hand && now - read.hand.seen < 200 ? read.hand.smooth : null;
  hand.smooth = prev ? hand.world.map((q, k) => q.map((v, j) => prev[k][j] + (v - prev[k][j]) * 0.55)) : hand.world;
  read.hand = hand;
  // Hand size on screen. Wrist to middle knuckle alone collapses when the hand
  // points at the camera or down (Q, P, G), which made every tiny wobble look
  // like moving and Q never held still. Use the whole hand box too.
  const xs = hand.screen.map((p) => p[0]), ys = hand.screen.map((p) => p[1]);
  const size = Math.max(distance(hand.screen[0], hand.screen[9]), Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.6);
  // palm center: steadier than a fingertip for "is the hand still"
  const palm = [0, 5, 9, 13, 17].reduce((c, k) => [c[0] + hand.screen[k][0] / 5, c[1] + hand.screen[k][1] / 5], [0, 0]);
  read.trail.push({ t: now, tips: { 0: hand.screen[0], 4: hand.screen[4], 8: hand.screen[8], 20: hand.screen[20], c: palm }, size, ...handShapes(hand.world) });
  while (read.trail.length && now - read.trail[0].t > 1800) read.trail.shift();
  if (now - read.firstSeen < SETTLE_MS || game.rightAt || !(game.mode === "learn" || game.mode === "quiz" || (game.mode === "spell" && game.spell.at < game.spell.word.length))) return;
  const goal = target();
  // J and Z are drawn in the air
  const air = AIR_LETTERS.find((a) => a.letter === goal);
  if (air) {
    const found = checkAir(now, air);
    if (found) { read.air = { ...found, at: now }; read.shown = { letter: goal }; gotIt(now); }
  }
  // The tracker sometimes guesses the wrong hand (it did on most B scans), so
  // read it both ways and keep the closer match.
  const model = isNumber(goal) ? numbers : alphabet;
  let still;
  if (air) {
    const r1 = model.classify(hand.world, hand.isLeft), r2 = model.classify(hand.world, !hand.isLeft);
    const r = (r2?.nearest ?? Infinity) < (r1?.nearest ?? Infinity) ? r2 : r1;
    still = r && r.nearest < 1.8 ? ({ J: "I", Z: "?" }[r.letter] || r.letter) : "?";
  } else {
    // The card knows which sign you're going for. It counts when your hand is
    // close to your scans of that sign and no other sign is clearly closer,
    // so a sign that sits near another one (Q and G, P and K) still catches.
    if (goal === "ILY") still = isILY(hand.smooth) ? "ILY" : "?";
    else {
    const a = model.nearestBy(hand.smooth, hand.isLeft), b = model.nearestBy(hand.smooth, !hand.isLeft);
    let goalD = Infinity, best = "?", bestD = Infinity;
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = Math.min(a[k] ?? Infinity, b[k] ?? Infinity);
      if (k === goal) goalD = d; else if (d < bestD) { bestD = d; best = k; }
    }
    still = goalD < 2 && goalD <= bestD * 1.2 ? goal : bestD < 1.8 ? ({ J: "I", Z: "?" }[best] || best) : "?";
    }
  }
  read.history.push(still);
  if (read.history.length > 6) read.history.shift();
  const counts = {};
  for (const l of read.history) counts[l] = (counts[l] || 0) + 1;
  const [letter, votes] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (votes >= 4) read.shown = { letter };
  if (air) return;
  // 10 is the A shape plus a shake, so holding A still never counts as 10
  if (goal === "10") {
    if (read.shown?.letter === "10") read.tenAt = now;
    if (now - (read.tenAt || 0) < 2000 && isShaking(now)) gotIt(now);
    return;
  }
  // a static letter counts once it's held still for half a second
  const recent = read.trail.slice(-4);
  const isMoving = recent.length === 4 && distance(recent[0].tips.c, recent[3].tips.c) / ((recent[3].t - recent[0].t) / 1000 || 1) > size * 1.5;
  if (read.shown?.letter !== goal) { read.hold = null; return; }
  if (!read.hold || isMoving) read.hold = { since: now };
  else if (now - read.hold.since >= HOLD_MS) gotIt(now);
}

// ---------- drawing ----------
const HAND_LINKS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const GREEN = "#2fe05a";
function draw(now) {
  ctx.fillStyle = "#0b0b0b"; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1);
  ctx.drawImage(video, W - layout.offX - layout.dispW, layout.offY, layout.dispW, layout.dispH);
  ctx.restore();
  const hand = read.hand;
  if (hand && now - hand.seen < 250) {
    const points = hand.drawn, palm = distance(points[0], points[9]);
    const isRight = !!game.rightAt;
    ctx.save();
    ctx.strokeStyle = isRight ? GREEN : "rgba(255,255,255,0.9)"; ctx.lineWidth = Math.max(1.5 * dpr, palm * 0.02); ctx.lineCap = "round";
    ctx.beginPath(); for (const [a, b] of HAND_LINKS) { ctx.moveTo(...points[a]); ctx.lineTo(...points[b]); } ctx.stroke();
    ctx.fillStyle = isRight ? GREEN : "#fff";
    for (const [x, y] of points) { ctx.beginPath(); ctx.arc(x, y, Math.max(2 * dpr, palm * 0.03), 0, Math.PI * 2); ctx.fill(); }
    // faint trail while drawing J or Z
    const air = AIR_LETTERS.find((a) => a.letter === target());
    if (air && !isRight) {
      const run = read.trail.filter((q) => q[air.shape] && now - q.t < 900);
      for (let k = 1; k < run.length; k++) {
        ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - (now - run[k].t) / 900)})`; ctx.lineWidth = 4 * dpr;
        ctx.beginPath(); ctx.moveTo(...run[k - 1].tips[air.tip]); ctx.lineTo(...run[k].tips[air.tip]); ctx.stroke();
      }
    }
    // the letter it reads, over your hand, with a ring filling while you hold it
    const shown = read.shown?.letter;
    if (shown && (game.mode === "learn" || game.mode === "quiz" || game.mode === "spell")) {
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = Math.max(Math.min(...ys) - 18 * dpr, 70 * dpr);
      const size = Math.min(64 * dpr, H * 0.12);
      ctx.font = `700 ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 12 * dpr;
      ctx.fillStyle = isRight || shown === target() ? GREEN : shown === "?" ? "rgba(255,255,255,0.5)" : "#fff";
      ctx.fillText(isRight ? target() : shown, x, y);
      if (read.hold && !isRight) {
        const k = Math.min(1, (now - read.hold.since) / HOLD_MS);
        ctx.shadowBlur = 0; ctx.lineWidth = 3 * dpr; ctx.strokeStyle = GREEN;
        ctx.beginPath(); ctx.arc(x, y - size * 0.5, size * 0.75, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }
  if (read.air && now - read.air.at < 900) {
    ctx.save(); ctx.strokeStyle = GREEN; ctx.lineWidth = 6 * dpr; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.globalAlpha = 1 - (now - read.air.at) / 900;
    ctx.beginPath(); ctx.moveTo(...read.air.path[0]); for (const q of read.air.path.slice(1)) ctx.lineTo(...q); ctx.stroke(); ctx.restore();
  }
  if (!hand && (game.mode === "learn" || game.mode === "quiz" || game.mode === "spell")) {
    ctx.save(); ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.font = `500 ${15 * dpr}px "Helvetica Neue", Helvetica, Arial, sans-serif`; ctx.textAlign = "center";
    ctx.fillText("Hold your hand up where the camera can see it", W / 2, H - 24 * dpr); ctx.restore();
  }
}
function drawPicture() {
  const letter = target(), src = `${HERE}hands/${PICTURES[letter] || letter + ".svg"}`;
  if (!letter || pic.dataset.sign === letter) return;
  pic.dataset.sign = letter; pic.src = src;
  pic.alt = `Hand shape for ${label(letter)}`;
  pic.classList.toggle("shake", letter === "10");
  $("palmNote").hidden = !PALM_IN.includes(letter);
  $("photoCredit").hidden = !PALM_IN.includes(letter);
}

// ---------- loop ----------
let lastVideoTime = -1, running = false, stream = null;
function frame(now) {
  if (!running) return;
  if (landmarker && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    updateRead(landmarker.detectForVideo(video, now), now);
  }
  draw(now);
  drawPicture();
  requestAnimationFrame(frame);
}
// a quick setup step before the camera, once per visit
function open(mode) {
  if (sessionStorage.getItem("asl-setup")) return startCards(mode);
  $("setup").classList.add("on");
  $("setupGo").focus();
  $("setupGo").onclick = () => { sessionStorage.setItem("asl-setup", "1"); $("setup").classList.remove("on"); startCards(mode); };
}
async function startCards(mode) {
  stage.classList.add("on");
  document.body.style.overflow = "hidden";
  statusEl.style.display = ""; statusEl.dataset.loading = "1"; $("statusText").textContent = "Loading hand tracking..."; showProgress();
  if (mode === "quiz") startQuiz(); else if (mode === "spell") spellPick(); else { const first = DECK.findIndex((l) => !learned.has(l)); go(first < 0 ? 0 : first); }
  try {
    await dataReady;
    render(); resize();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    resize();
    if (!landmarker) await setupTracking();
  } catch (error) {
    statusEl.dataset.loading = "0"; $("statusText").textContent = error?.name === "NotAllowedError" ? "The camera is blocked. Allow it in your browser and try again." : "Couldn't start the camera on this device.";
    running = true; requestAnimationFrame(frame);
    return;
  }
  statusEl.style.display = "none";
  running = true;
  requestAnimationFrame(frame);
}
function close() {
  running = false;
  stream?.getTracks().forEach((t) => t.stop()); stream = null; landmarkerReset();
  stage.classList.remove("on");
  document.body.style.overflow = "";
}
function landmarkerReset() { lastVideoTime = -1; read.hand = null; }
$("start").onclick = () => open("learn");
$("startQuiz").onclick = () => open("quiz");
$("startSpell").onclick = () => open("spell");
$("close").onclick = close;
// Start over (Eli, 2026-12-10): clear the checkmarks and go back to A
$("restart").onclick = () => { learned.clear(); saveLearned(); game.quiz = []; game.quizAt = 0; game.hinted = new Set(); game.skipped = new Set(); go(0); };
addEventListener("keydown", (e) => { if (e.key === "Escape" && stage.classList.contains("on")) close(); });
