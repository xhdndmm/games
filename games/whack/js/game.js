const boardEl = document.querySelector("#board");
const scoreEl = document.querySelector("#score");
const comboEl = document.querySelector("#combo");
const timeEl = document.querySelector("#time");
const bestEl = document.querySelector("#best");
const timerFill = document.querySelector("#timer-fill");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const modeButtons = document.querySelectorAll(".difficulty-button");
const boardWrap = document.querySelector(".board-wrap");

const MODES = {
  easy: { time: 60, spawnFrom: 980, spawnTo: 620, lifeFrom: 1650, lifeTo: 1050, maxUp: 2, bomb: 0.07 },
  normal: { time: 45, spawnFrom: 820, spawnTo: 360, lifeFrom: 1400, lifeTo: 720, maxUp: 3, bomb: 0.12 },
  hard: { time: 30, spawnFrom: 640, spawnTo: 240, lifeFrom: 1050, lifeTo: 520, maxUp: 3, bomb: 0.17 },
};

const KEY_SCORE = "playground-whack-scores";

let mode = "normal";
let moles = [];
let score = 0;
let combo = 0;
let hits = 0;
let clicks = 0;
let elapsed = 0;
let spawnTimer = 0;
let lastFrame = 0;
let runId = 0;
let state = "ready"; // ready / playing / over
let soundOn = true;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.07, type = "square", volume = 0.04, slideTo = 0) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch (error) {
    soundOn = false;
  }
}

function hitSound(type) {
  if (type === "gold") {
    beep(880, 0.08, "triangle", 0.05);
    setTimeout(() => beep(1320, 0.1, "triangle", 0.05), 70);
  } else if (type === "bomb") {
    beep(150, 0.24, "sawtooth", 0.07, 50);
  } else {
    beep(520 + Math.random() * 120, 0.06, "square", 0.045);
  }
}

function clickSound() {
  beep(240, 0.05, "sine", 0.03);
}

/* ---------- 分数 ---------- */
function readBest() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY_SCORE) || "{}");
    return Number(all[mode]) || 0;
  } catch (error) {
    return 0;
  }
}

function saveBest(value) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY_SCORE) || "{}");
    all[mode] = value;
    localStorage.setItem(KEY_SCORE, JSON.stringify(all));
  } catch (error) {
    /* 隐私模式下忽略 */
  }
}

function showBest() {
  bestEl.textContent = readBest();
}

function multiplier() {
  return 1 + Math.min(3, Math.floor(combo / 5));
}

function updateCombo() {
  const times = multiplier();
  comboEl.textContent = `×${times}`;
  comboEl.classList.toggle("hot", times > 1);
}

/* ---------- 建立九个洞口 ---------- */
function buildBoard() {
  boardEl.innerHTML = "";
  moles = [];
  for (let i = 0; i < 9; i += 1) {
    const hole = document.createElement("div");
    hole.className = "hole";
    hole.dataset.index = String(i);

    const mole = document.createElement("div");
    mole.className = "mole";
    mole.innerHTML = '<span class="nose"></span><span class="fuse"></span>';

    hole.appendChild(mole);
    hole.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      whack(i);
    });
    boardEl.appendChild(hole);
    moles.push({ hole, el: mole, state: "down", type: "normal", downAt: 0, timer: null });
  }
}

/* ---------- 一局游戏 ---------- */
function resetMole(mole) {
  clearTimeout(mole.timer);
  mole.timer = null;
  mole.state = "down";
  mole.type = "normal";
  mole.downAt = 0;
  mole.el.className = "mole";
}

function start() {
  state = "playing";
  score = 0;
  combo = 0;
  hits = 0;
  clicks = 0;
  elapsed = 0;
  spawnTimer = 320;
  lastFrame = 0;
  scoreEl.textContent = "0";
  timeEl.textContent = MODES[mode].time.toFixed(1);
  timerFill.style.width = "100%";
  timerFill.classList.remove("low");
  moles.forEach(resetMole);
  updateCombo();
  showBest();
  overlay.hidden = true;
  runId += 1;
  requestAnimationFrame((timestamp) => loop(timestamp, runId));
}

function loop(timestamp, id) {
  if (state !== "playing" || id !== runId) return;
  if (!lastFrame) lastFrame = timestamp;
  const dt = Math.min(80, timestamp - lastFrame);
  lastFrame = timestamp;
  elapsed += dt;

  const remaining = Math.max(0, MODES[mode].time * 1000 - elapsed);
  timeEl.textContent = (remaining / 1000).toFixed(1);
  timerFill.style.width = `${(remaining / (MODES[mode].time * 1000)) * 100}%`;
  timerFill.classList.toggle("low", remaining < 10000);

  if (remaining <= 0) {
    end();
    return;
  }

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawn();
    const config = MODES[mode];
    const interval = config.spawnFrom + (config.spawnTo - config.spawnFrom) * progress();
    spawnTimer = interval * (0.82 + Math.random() * 0.36);
  }

  for (const mole of moles) {
    if (mole.state === "up" && elapsed >= mole.downAt) {
      resetMole(mole);
      combo = 0;
      updateCombo();
    }
  }

  requestAnimationFrame((next) => loop(next, id));
}

function progress() {
  return Math.min(1, elapsed / (MODES[mode].time * 1000));
}

function spawn() {
  const config = MODES[mode];
  const active = moles.filter((mole) => mole.state === "up").length;
  if (active >= config.maxUp) return;

  const free = moles.filter((mole) => mole.state === "down");
  if (!free.length) return;

  const mole = free[Math.floor(Math.random() * free.length)];
  const roll = Math.random();
  const bombChance = config.bomb * (0.7 + progress() * 0.9);
  const type = roll < bombChance ? "bomb" : roll < bombChance + 0.13 ? "gold" : "normal";

  mole.state = "up";
  mole.type = type;
  mole.downAt = elapsed + (config.lifeFrom + (config.lifeTo - config.lifeFrom) * progress()) * (0.9 + Math.random() * 0.25);
  mole.el.className = `mole up${type === "normal" ? "" : ` ${type}`}`;
}

function whack(index) {
  const mole = moles[index];
  if (!mole) return;

  if (state !== "playing") {
    clickSound();
    return;
  }

  // 刚被敲中的地鼠有收洞动画，期间再点不算空击，也不打断连击
  if (mole.state === "hit") return;

  clicks += 1;

  if (mole.state !== "up") {
    beep(180, 0.04, "sine", 0.02);
    combo = 0;
    updateCombo();
    return;
  }

  const type = mole.type;
  mole.state = "hit";
  mole.el.classList.add("hit");
  mole.el.classList.remove("up");
  mole.downAt = elapsed + 240;

  if (type === "bomb") {
    score = Math.max(0, score - 3);
    combo = 0;
    pop(index, "-3", true);
    boardWrap.classList.add("shake");
    setTimeout(() => boardWrap.classList.remove("shake"), 300);
    hitSound("bomb");
  } else {
    hits += 1;
    const times = multiplier();
    const base = type === "gold" ? 5 : 1;
    const points = base * times;
    score += points;
    combo += 1;
    pop(index, `+${points}`, false);
    hitSound(type);
  }

  scoreEl.textContent = score;
  updateCombo();

  clearTimeout(mole.timer);
  mole.timer = setTimeout(() => {
    if (mole.state === "hit") resetMole(mole);
  }, 240);
}

function pop(index, text, bad) {
  const span = document.createElement("span");
  span.className = `pop${bad ? " bad" : ""}`;
  span.textContent = text;
  moles[index].hole.appendChild(span);
  setTimeout(() => span.remove(), 700);
}

function end() {
  state = "over";
  moles.forEach(resetMole);
  const best = readBest();
  const isNewBest = score > best;
  if (isNewBest) saveBest(score);
  showBest();
  const accuracy = clicks ? Math.round((hits / clicks) * 100) : 0;
  overlayTitle.textContent = `${score} 分`;
  overlayCopy.textContent = isNewBest
    ? `新纪录！\n命中 ${hits} 只地鼠，点击准确率 ${accuracy}%。`
    : `命中 ${hits} 只地鼠，点击准确率 ${accuracy}%。\n最佳纪录 ${readBest()} 分。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(392, 0.16, "triangle", 0.05);
  setTimeout(() => beep(523, 0.22, "triangle", 0.05), 150);
}

/* ---------- 事件 ---------- */
startButton.addEventListener("click", start);
restartButton.addEventListener("click", start);

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    modeButtons.forEach((item) => item.classList.toggle("active", item === button));
    runId += 1;
    state = "ready";
    overlay.hidden = false;
    overlayTitle.textContent = "打地鼠";
    overlayCopy.textContent = `${MODES[mode].time} 秒 · 地鼠会越来越快。\n连击可以提升得分倍率，敲到炸弹会扣分。`;
    startButton.textContent = "开始游戏";
    showBest();
    timeEl.textContent = MODES[mode].time.toFixed(1);
    timerFill.style.width = "100%";
    moles.forEach(resetMole);
    score = 0;
    combo = 0;
    scoreEl.textContent = "0";
    updateCombo();
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === " " || event.key === "Enter") {
    if (state !== "playing") {
      const tag = (event.target && event.target.tagName) || "";
      if (!["BUTTON", "INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
        event.preventDefault();
        start();
      }
    }
    return;
  }
  if (!/^[1-9]$/.test(event.key)) return;
  event.preventDefault();
  const index = Number(event.key) - 1;
  whack(index);
  moles[index].hole.classList.add("pressed");
  setTimeout(() => moles[index].hole.classList.remove("pressed"), 120);
});

buildBoard();
showBest();
updateCombo();
