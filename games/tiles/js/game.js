const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;
const LANES = 4;
const LANE_W = W / LANES;
const TILE_H = 128;

const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const speedEl = document.querySelector("#speed");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const modeButtons = document.querySelectorAll(".difficulty-button");

const MODES = {
  slow: { base: 135, max: 430 },
  normal: { base: 172, max: 550 },
  fast: { base: 215, max: 670 },
};

const BEST_KEY = "playground-tiles-best";

let mode = "normal";
let state = "ready"; // ready / playing / over
let rows = [];
let particles = [];
let score = 0;
let speed = MODES.normal.base;
let soundOn = true;
let lastFrame = 0;
let runId = 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "square", volume = 0.035, slideTo = 0) {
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

/* ---------- 记录 ---------- */
function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function showBest() {
  bestEl.textContent = Number(readBests()[mode]) || 0;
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

/* ---------- 游戏 ---------- */
function makeRow(y) {
  return { y, lane: Math.floor(Math.random() * LANES), hit: false, fade: 0 };
}

function start() {
  rows = [];
  particles = [];
  score = 0;
  speed = MODES[mode].base;
  state = "playing";
  overlay.hidden = true;

  const count = 9;
  const startY = H - TILE_H * 2.6;
  for (let i = 0; i < count; i += 1) {
    rows.push(makeRow(startY - (count - 1 - i) * TILE_H));
  }

  updateHud();
  showBest();
  lastFrame = 0;
  runId += 1;
  requestAnimationFrame((timestamp) => loop(timestamp, runId));
}

function updateHud() {
  scoreEl.textContent = score;
  speedEl.textContent = `${(speed / MODES[mode].base).toFixed(1)}×`;
}

function loop(timestamp, id) {
  if (id !== runId || state !== "playing") return;
  if (!lastFrame) lastFrame = timestamp;
  const dt = Math.min(50, timestamp - lastFrame) / 1000;
  lastFrame = timestamp;

  speed = Math.min(MODES[mode].max, speed + 9 * dt);
  update(dt);
  render();
  updateHud();

  if (state === "playing") requestAnimationFrame((next) => loop(next, id));
}

function update(dt) {
  for (const row of rows) {
    row.y += speed * dt;
    if (row.hit) row.fade -= dt;
  }

  for (const row of rows) {
    if (!row.hit && row.y + TILE_H > H) {
      gameOver("有一个方块溜走了");
      return;
    }
  }

  rows = rows.filter((row) => !(row.hit && row.fade <= 0) && row.y < H + TILE_H);

  let topY = rows.length ? Math.min(...rows.map((row) => row.y)) : 0;
  while (topY > -TILE_H * 2) {
    topY -= TILE_H;
    rows.push(makeRow(topY));
  }

  particles.forEach((particle) => {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 520 * dt;
    particle.life -= dt;
  });
  particles = particles.filter((particle) => particle.life > 0);
}

function lowestRow() {
  let lowest = null;
  for (const row of rows) {
    if (row.hit) continue;
    if (!lowest || row.y > lowest.y) lowest = row;
  }
  return lowest;
}

function tap(x, y) {
  if (state !== "playing") return;
  if (x < 0 || x > W) return;
  const lane = Math.min(LANES - 1, Math.floor(x / LANE_W));

  // 命中后的残影不再响应，避免连点误判
  const fading = rows.some((item) => item.hit && y >= item.y && y < item.y + TILE_H);
  if (fading) return;

  const row = rows.find((item) => !item.hit && y >= item.y && y < item.y + TILE_H);
  const current = lowestRow();
  // 只能按顺序点当前最低的那一列方块，点错位置或点到空白都算失败
  if (!row || !current || row !== current || row.lane !== lane) {
    gameOver("踩到白块了");
    return;
  }
  hitRow(row);
}

function tapLane(lane) {
  if (state !== "playing") return;
  const current = lowestRow();
  if (!current || current.lane !== lane) {
    gameOver("按错列了");
    return;
  }
  hitRow(current);
}

function hitRow(row) {
  row.hit = true;
  row.fade = 0.2;
  score += 1;
  speed = Math.min(MODES[mode].max, speed + 7);

  const cx = row.lane * LANE_W + LANE_W / 2;
  const cy = row.y + TILE_H / 2;
  for (let i = 0; i < 9; i += 1) {
    particles.push({
      x: cx,
      y: cy,
      vx: (Math.random() - 0.5) * 340,
      vy: (Math.random() - 0.7) * 340,
      life: 0.4 + Math.random() * 0.25,
      max: 0.65,
      size: 3 + Math.random() * 4,
      color: "#0e6b62",
    });
  }

  beep(420 + (score % 12) * 35, 0.045, "square", 0.035);
  updateHud();
}

function gameOver(reason) {
  state = "over";
  const best = Number(readBests()[mode]) || 0;
  const isNewBest = score > best;
  saveBest(score);
  showBest();
  overlayTitle.textContent = `${reason}`;
  overlayCopy.textContent = `坚持了 ${score} 块${isNewBest ? "，刷新了最佳成绩！" : `，最佳成绩 ${Number(readBests()[mode]) || 0} 块。`}`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(150, 0.3, "sawtooth", 0.06, 60);
  render();
}

/* ---------- 渲染 ---------- */
function render() {
  const dark = document.documentElement.dataset.theme === "dark";
  const bg = dark ? "#0f1714" : "#f7f8f3";
  const laneColor = dark ? "#22302a" : "#e4e9dd";
  const tileColor = dark ? "#e7eee8" : "#18231f";
  const tileHighlight = dark ? "rgba(0, 0, 0, 0.12)" : "rgba(255, 255, 255, 0.06)";
  const watermark = dark ? "rgba(231, 238, 232, 0.06)" : "rgba(24, 35, 31, 0.06)";
  const hintColor = dark ? "rgba(231, 238, 232, 0.45)" : "rgba(24, 35, 31, 0.45)";

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 车道线
  ctx.strokeStyle = laneColor;
  ctx.lineWidth = 1;
  for (let i = 1; i < LANES; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * LANE_W, 0);
    ctx.lineTo(i * LANE_W, H);
    ctx.stroke();
  }

  // 背景分数
  ctx.save();
  ctx.fillStyle = watermark;
  ctx.font = '800 150px Manrope, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(score), W / 2, H / 2);
  ctx.restore();

  for (const row of rows) {
    const x = row.lane * LANE_W + 5;
    const y = row.y + 5;
    const w = LANE_W - 10;
    const h = TILE_H - 10;

    if (row.hit) {
      ctx.globalAlpha = Math.max(0, Math.min(1, row.fade / 0.2));
      ctx.fillStyle = "#d8f45c";
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 12);
      ctx.fill();
      ctx.globalAlpha = 1;
      continue;
    }

    ctx.fillStyle = tileColor;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();

    ctx.fillStyle = tileHighlight;
    ctx.beginPath();
    ctx.roundRect(x + 7, y + 7, w - 14, 10, 5);
    ctx.fill();
  }

  particles.forEach((particle) => {
    ctx.globalAlpha = Math.max(0, particle.life / particle.max);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
  });
  ctx.globalAlpha = 1;

  // 底部危险区
  const danger = ctx.createLinearGradient(0, H - 60, 0, H);
  danger.addColorStop(0, "rgba(241, 116, 95, 0)");
  danger.addColorStop(1, "rgba(241, 116, 95, 0.35)");
  ctx.fillStyle = danger;
  ctx.fillRect(0, H - 60, W, 60);
  ctx.fillStyle = "#f1745f";
  ctx.fillRect(0, H - 4, W, 4);

  if (state === "playing" && score === 0) {
    ctx.fillStyle = hintColor;
    ctx.font = '700 15px Manrope, "Noto Sans SC", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("点击最下方黑块", W / 2, H - 90);
  }
}

/* ---------- 输入 ---------- */
canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * W;
  const y = ((event.clientY - rect.top) / rect.height) * H;
  tap(x, y);
});

document.addEventListener("keydown", (event) => {
  if (event.key === " " && state !== "playing") {
    event.preventDefault();
    start();
    return;
  }
  if (!/^[1-4]$/.test(event.key)) return;
  event.preventDefault();
  tapLane(Number(event.key) - 1);
});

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
    rows = [];
    score = 0;
    speed = MODES[mode].base;
    updateHud();
    showBest();
    overlayTitle.textContent = "别踩白块";
    overlayCopy.textContent = "按顺序点最低的方块。点到空白、点错列或者漏掉方块，游戏就结束。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
    render();
  });
});

document.addEventListener("themechange", () => {
  if (state !== "playing") render();
});

showBest();
updateHud();
render();
