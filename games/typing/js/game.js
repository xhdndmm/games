const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;
const GROUND = H - 56;
const FONT_SIZE = 27;
const FONT = `800 ${FONT_SIZE}px Manrope, "Noto Sans SC", sans-serif`;

const scoreEl = document.querySelector("#score");
const comboEl = document.querySelector("#combo");
const livesEl = document.querySelector("#lives");
const wpmEl = document.querySelector("#wpm");
const accuracyEl = document.querySelector("#accuracy");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const modeButtons = document.querySelectorAll(".difficulty-button");
const inputEl = document.querySelector("#typing-input");

const MODES = {
  easy: { speed: 17, speedMax: 40, spawn: 1500, spawnMin: 850 },
  normal: { speed: 25, speedMax: 58, spawn: 1200, spawnMin: 560 },
  fast: { speed: 35, speedMax: 78, spawn: 980, spawnMin: 420 },
};

const WORDS = (
  "time year people way day man woman child world life hand part eye place work week case point " +
  "number group problem fact water music night light word book story friend house river green happy " +
  "smile heart dream cloud stone ocean planet rocket garden winter summer orange purple yellow silver " +
  "strong bright quiet brave magic pixel robot laser turbo cyber data code game play jump run fly star " +
  "moon sun fire rain snow wind blue red gold fast slow high low open close start stop left right " +
  "hello apple cherry dragon castle forest island camera engine button window screen shadow spirit " +
  "thunder crystal journey monster puzzle runner silent temple wizard zombie coffee cookie dinner " +
  "flower guitar hammer jungle kitten ladder market needle office pencil rabbit soccer ticket violet " +
  "wallet yogurt zebra"
).split(" ");

const BEST_KEY = "playground-typing-best";
const COLORS = {
  ink: "#101815",
  text: "#f7f8f3",
  muted: "#8fa39b",
  lime: "#d8f45c",
  coral: "#f1745f",
  yellow: "#f7c84b",
  teal: "#2aa79a",
};

let mode = "normal";
let state = "ready"; // ready / playing / over
let words = [];
let particles = [];
let floaters = [];
let target = null;
let score = 0;
let combo = 0;
let lives = 3;
let elapsed = 0;
let spawnTimer = 0;
let correctKeys = 0;
let totalKeys = 0;
let shake = 0;
let lastFrame = 0;
let runId = 0;
let soundOn = true;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "square", volume = 0.03, slideTo = 0) {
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

/* ---------- 成绩 ---------- */
function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function saveBest(value) {
  try {
    const all = readBests();
    all[mode] = Math.max(Number(all[mode]) || 0, value);
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch (error) {
    /* 隐私模式下忽略 */
  }
}

function showBest() {
  bestEl.textContent = Number(readBests()[mode]) || 0;
}

function multiplier() {
  return 1 + Math.min(3, Math.floor(combo / 6));
}

function updateHud() {
  scoreEl.textContent = score;
  comboEl.textContent = `×${multiplier()}`;
  comboEl.classList.toggle("hot", multiplier() > 1);
  livesEl.textContent = "♥".repeat(Math.max(lives, 0)) + "♡".repeat(Math.max(3 - lives, 0));
  const minutes = Math.max(elapsed, 1) / 60;
  wpmEl.textContent = Math.round(correctKeys / 5 / minutes) || 0;
  accuracyEl.textContent = `${totalKeys ? Math.round((correctKeys / totalKeys) * 100) : 100}%`;
}

/* ---------- 游戏流程 ---------- */
function start() {
  state = "playing";
  words = [];
  particles = [];
  floaters = [];
  target = null;
  score = 0;
  combo = 0;
  lives = 3;
  elapsed = 0;
  spawnTimer = 900;
  correctKeys = 0;
  totalKeys = 0;
  shake = 0;
  lastFrame = 0;
  overlay.hidden = true;
  updateHud();
  showBest();
  if (window.matchMedia("(pointer: coarse)").matches) {
    inputEl.value = "";
    inputEl.focus({ preventScroll: true });
  }
  // 开场先放两个单词，避免前两秒空屏
  spawnWord(70);
  spawnWord(180);
  runId += 1;
  requestAnimationFrame((timestamp) => loop(timestamp, runId));
}

function loop(timestamp, id) {
  if (state !== "playing" || id !== runId) return;
  if (!lastFrame) lastFrame = timestamp;
  const dt = Math.min(60, timestamp - lastFrame);
  lastFrame = timestamp;
  elapsed += dt / 1000;

  spawnTimer -= dt;
  if (spawnTimer <= 0 && words.length < 9) {
    spawnWord();
    const config = MODES[mode];
    const interval = config.spawn + (config.spawnMin - config.spawn) * progress();
    spawnTimer = interval * (0.8 + Math.random() * 0.5);
  }

  const config = MODES[mode];
  const fall = config.speed + (config.speedMax - config.speed) * progress();

  for (let i = words.length - 1; i >= 0; i -= 1) {
    const word = words[i];
    word.y += fall * word.factor * (dt / 1000);
    if (word.y + FONT_SIZE / 2 >= GROUND) {
      loseWord(word);
    }
  }

  updateEffects(dt);
  if (shake > 0) shake = Math.max(0, shake - dt / 220);

  render();
  updateHud();

  if (state === "playing") requestAnimationFrame((next) => loop(next, id));
}

function progress() {
  return Math.min(1, elapsed / 90);
}

function spawnWord(startY = -FONT_SIZE) {
  const used = new Set(words.map((word) => word.text));
  const pool = WORDS.filter((word) => word.length >= 3 && word.length <= 8 && !used.has(word));
  if (!pool.length) return;

  const text = pool[Math.floor(Math.random() * pool.length)];
  ctx.font = FONT;
  const width = ctx.measureText(text).width;

  // 尽量避开顶部已有的单词，减少文字重叠
  let x = 26;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    x = 26 + Math.random() * Math.max(1, W - width - 52);
    const clash = words.some(
      (word) => word.y < 130 && x < word.x + word.w + 24 && x + width + 24 > word.x,
    );
    if (!clash) break;
  }

  words.push({
    text,
    x,
    y: startY,
    w: width,
    typed: 0,
    factor: 0.85 + Math.random() * 0.3,
    hue: Math.random() < 0.14 ? COLORS.yellow : COLORS.text,
  });
}

function destroyWord(word) {
  const index = words.indexOf(word);
  if (index >= 0) words.splice(index, 1);
  if (target === word) target = null;

  const points = word.text.length * 10 * multiplier();
  score += points;
  combo += 1;
  burst(word.x + word.w / 2, word.y, COLORS.lime);
  floaters.push({ x: word.x + word.w / 2, y: word.y, text: `+${points}`, life: 1, color: COLORS.lime });
  beep(680, 0.07, "triangle", 0.045, 980);
}

function loseWord(word) {
  const index = words.indexOf(word);
  if (index >= 0) words.splice(index, 1);
  if (target === word) target = null;
  combo = 0;
  lives -= 1;
  shake = 1;
  burst(word.x + word.w / 2, GROUND, COLORS.coral);
  beep(180, 0.22, "sawtooth", 0.06, 70);
  if (lives <= 0) end();
}

function end() {
  state = "over";
  const best = Number(readBests()[mode]) || 0;
  const isNewBest = score > best;
  if (isNewBest) saveBest(score);
  showBest();
  const accuracy = totalKeys ? Math.round((correctKeys / totalKeys) * 100) : 100;
  overlayTitle.textContent = isNewBest ? `新纪录 ${score} 分` : `${score} 分`;
  overlayCopy.textContent = `速度 ${Math.round(correctKeys / 5 / Math.max(elapsed, 1) * 60)} WPM · 准确率 ${accuracy}%\n最长连击 ${combo} 个单词，最佳成绩 ${Number(readBests()[mode]) || 0} 分。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(392, 0.18, "triangle", 0.05);
  setTimeout(() => beep(294, 0.28, "triangle", 0.05), 160);
}

/* ---------- 输入 ---------- */
function handleChar(raw) {
  if (state !== "playing") return;
  const ch = raw.toLowerCase();
  if (!/^[a-z]$/.test(ch)) return;

  totalKeys += 1;

  if (target && target.typed > 0 && words.includes(target)) {
    if (target.text[target.typed] === ch) {
      target.typed += 1;
      correctKeys += 1;
      beep(460 + target.typed * 28, 0.035, "square", 0.025);
      if (target.typed >= target.text.length) destroyWord(target);
    } else {
      combo = 0;
      shake = Math.max(shake, 0.5);
      beep(160, 0.08, "square", 0.04);
    }
    updateHud();
    return;
  }

  target = null;
  const candidates = words.filter((word) => word.text[0] === ch);
  if (!candidates.length) {
    combo = 0;
    beep(140, 0.06, "square", 0.035);
    updateHud();
    return;
  }

  const word = candidates.sort((a, b) => b.y - a.y)[0];
  word.typed = 1;
  target = word;
  correctKeys += 1;
  beep(430, 0.035, "square", 0.025);
  if (word.text.length === 1) destroyWord(word);
  updateHud();
}

function releaseTarget() {
  if (target) {
    target.typed = 0;
    target = null;
  }
}

canvas.addEventListener("pointerdown", () => {
  if (state === "playing" && window.matchMedia("(pointer: coarse)").matches) {
    inputEl.focus({ preventScroll: true });
  }
});

inputEl.addEventListener("input", () => {
  const value = inputEl.value;
  inputEl.value = "";
  if (!value) return;
  [...value].forEach(handleChar);
  if (target && target.typed > target.text.length) target.typed = target.text.length;
});

document.addEventListener("keydown", (event) => {
  if (document.activeElement === inputEl) return;

  if (event.key === "Escape") {
    event.preventDefault();
    releaseTarget();
    return;
  }

  if (event.key === " ") {
    event.preventDefault();
    if (state !== "playing") start();
    return;
  }

  if (event.key.length === 1) {
    handleChar(event.key);
  }
});

/* ---------- 特效 ---------- */
function burst(x, y, color) {
  for (let i = 0; i < 12; i += 1) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 260,
      vy: (Math.random() - 0.9) * 220,
      life: 0.6 + Math.random() * 0.3,
      max: 0.9,
      size: 2 + Math.random() * 4,
      color,
    });
  }
}

function updateEffects(dt) {
  const seconds = dt / 1000;
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const particle = particles[i];
    particle.x += particle.vx * seconds;
    particle.y += particle.vy * seconds;
    particle.vy += 460 * seconds;
    particle.life -= seconds;
    if (particle.life <= 0) particles.splice(i, 1);
  }
  for (let i = floaters.length - 1; i >= 0; i -= 1) {
    const floater = floaters[i];
    floater.y -= 52 * seconds;
    floater.life -= seconds;
    if (floater.life <= 0) floaters.splice(i, 1);
  }
}

/* ---------- 渲染 ---------- */
function roundRect(x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function render() {
  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 10 * shake);
  }

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0b1210");
  sky.addColorStop(1, "#16211d");
  ctx.fillStyle = sky;
  ctx.fillRect(-20, -20, W + 40, H + 40);

  // 背景网格
  ctx.strokeStyle = "rgba(216, 244, 92, 0.05)";
  ctx.lineWidth = 1;
  for (let x = 40; x < W; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 40; y < H; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 地面警戒线
  const glow = ctx.createLinearGradient(0, GROUND - 30, 0, GROUND + 6);
  glow.addColorStop(0, "rgba(241, 116, 95, 0)");
  glow.addColorStop(1, "rgba(241, 116, 95, 0.22)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, GROUND - 30, W, 36);
  ctx.fillStyle = COLORS.coral;
  ctx.fillRect(0, GROUND, W, 3);

  ctx.font = FONT;
  ctx.textBaseline = "middle";

  for (const word of words) {
    const padX = 13;
    const height = FONT_SIZE + 18;
    const left = word.x - padX;
    const top = word.y - height / 2;
    const isTarget = word === target;
    const danger = word.y + FONT_SIZE / 2 > GROUND - 90;

    roundRect(left, top, word.w + padX * 2, height, 11);
    ctx.fillStyle = isTarget ? "rgba(216, 244, 92, 0.16)" : "rgba(255, 255, 255, 0.055)";
    ctx.fill();
    ctx.lineWidth = isTarget ? 2 : 1;
    ctx.strokeStyle = isTarget ? COLORS.lime : danger ? "rgba(241, 116, 95, 0.65)" : "rgba(247, 248, 243, 0.12)";
    ctx.stroke();

    const prefix = word.text.slice(0, word.typed);
    const rest = word.text.slice(word.typed);
    const prefixWidth = ctx.measureText(prefix).width;

    ctx.textAlign = "left";
    if (prefix) {
      ctx.fillStyle = COLORS.lime;
      ctx.fillText(prefix, word.x, word.y + 1);
    }
    ctx.fillStyle = word.hue === COLORS.yellow && !isTarget ? COLORS.yellow : COLORS.text;
    ctx.fillText(rest, word.x + prefixWidth, word.y + 1);

    if (isTarget) {
      ctx.fillStyle = COLORS.lime;
      const barWidth = (word.w + padX * 2) * (word.typed / word.text.length);
      ctx.fillRect(left, top + height + 4, barWidth, 3);
    }
  }

  for (const particle of particles) {
    ctx.globalAlpha = Math.max(0, particle.life / particle.max);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
  }
  ctx.globalAlpha = 1;

  ctx.textAlign = "center";
  ctx.font = '800 22px Manrope, "Noto Sans SC", sans-serif';
  for (const floater of floaters) {
    ctx.globalAlpha = Math.max(0, Math.min(1, floater.life));
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, floater.x, floater.y);
  }
  ctx.globalAlpha = 1;

  // 左下角提示
  ctx.textAlign = "left";
  ctx.font = '700 13px Manrope, "Noto Sans SC", sans-serif';
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(state === "playing" ? "TYPE THE WORDS · 敲出完整的单词" : "READY · PLAYGROUND / 12", 22, H - 22);

  ctx.restore();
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
    state = "ready";
    overlay.hidden = false;
    overlayTitle.textContent = "打字雨";
    overlayCopy.textContent = "单词会从天上落下。照着敲出整个单词，别让它们掉到地面。";
    startButton.textContent = "开始游戏";
    score = 0;
    combo = 0;
    lives = 3;
    elapsed = 0;
    correctKeys = 0;
    totalKeys = 0;
    words = [];
    target = null;
    updateHud();
    showBest();
    render();
  });
});

showBest();
updateHud();
render();
