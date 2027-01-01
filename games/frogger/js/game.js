const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = 440;
const H = 560;
const CELL = 40;
const COLS = 11;
const ROWS = 14;
const FROG_R = 13;
const HOMES = [1, 3, 5, 7, 9];
const START_ROW = 12;
const START_COL = 5;
const RIVER_ROWS = [1, 2, 3, 4, 5];
const ROAD_ROWS = [7, 8, 9, 10, 11];
const TIME_LIMIT = 30;
const BEST_KEY = "playground-frogger-best";
const STEP = 1 / 120;

const RIVER_CONFIG = [
  { row: 1, speed: -52, widths: [3, 4], count: 3, offset: 20 },
  { row: 2, speed: 66, widths: [2, 3], count: 3, offset: 90 },
  { row: 3, speed: -78, widths: [3, 4], count: 2, offset: 45 },
  { row: 4, speed: 88, widths: [2, 3], count: 3, offset: 150 },
  { row: 5, speed: -62, widths: [3, 4], count: 3, offset: 75 },
];
const ROAD_CONFIG = [
  { row: 7, speed: 68, widths: [2], count: 3, offset: 10 },
  { row: 8, speed: -92, widths: [2, 3], count: 2, offset: 140 },
  { row: 9, speed: 112, widths: [2], count: 3, offset: 60 },
  { row: 10, speed: -80, widths: [3], count: 2, offset: 180 },
  { row: 11, speed: 132, widths: [2], count: 3, offset: 100 },
];

const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const livesEl = document.querySelector("#lives");
const levelEl = document.querySelector("#level");
const timerEl = document.querySelector("#timer");
const padButtons = document.querySelectorAll("#pad button");

let frog = { x: START_COL * CELL + CELL / 2, row: START_ROW };
let logs = [];
let cars = [];
let homes = [false, false, false, false, false];
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let lives = 3;
let level = 1;
let timeLeft = TIME_LIMIT;
let state = "ready";
let soundOn = true;
let elapsed = 0;
let lastTime = 0;
let accumulator = 0;
let flash = 0;
let banner = "";
let bannerTimer = 0;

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

function chime() {
  [523, 659, 784, 1047].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.14, "triangle", 0.045), index * 85);
  });
}

/* ---------- 赛道与状态 ---------- */
function speedFactor() {
  return 1 + (level - 1) * 0.14;
}

function resetLanes() {
  const factor = speedFactor();
  logs = [];
  RIVER_CONFIG.forEach((config) => {
    let x = config.offset;
    for (let i = 0; i < config.count; i += 1) {
      const width = config.widths[i % config.widths.length] * CELL;
      logs.push({ row: config.row, x, w: width, speed: config.speed * factor });
      x += width + 70 + Math.random() * 40;
    }
  });
  cars = [];
  ROAD_CONFIG.forEach((config) => {
    let x = config.offset;
    for (let i = 0; i < config.count; i += 1) {
      const width = config.widths[i % config.widths.length] * CELL;
      cars.push({ row: config.row, x, w: width, speed: config.speed * factor });
      x += width + 110 + Math.random() * 70;
    }
  });
}

function resetFrog() {
  frog = { x: START_COL * CELL + CELL / 2, row: START_ROW };
  timeLeft = TIME_LIMIT;
}

function updateHud() {
  scoreEl.textContent = score;
  bestEl.textContent = best;
  livesEl.textContent = lives;
  levelEl.textContent = level;
  timerEl.textContent = Math.max(0, timeLeft).toFixed(1);
}

function newGame(autoStart = true) {
  score = 0;
  lives = 3;
  level = 1;
  homes = [false, false, false, false, false];
  resetFrog();
  resetLanes();
  elapsed = 0;
  lastTime = 0;
  accumulator = 0;
  flash = 0;
  banner = "";
  bannerTimer = 0;
  state = autoStart ? "playing" : "ready";
  overlayTitle.textContent = "青蛙过河";
  overlayCopy.textContent =
    "用方向键或屏幕按钮移动青蛙。穿过下方车流，踩在浮木上渡过河流，最后跳进上方五个家门之一。每只青蛙限时 30 秒，共有 3 条命；把五只青蛙都送回家就能进入下一关。";
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  updateHud();
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
}

function saveBest() {
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
}

function gameOver() {
  if (state === "over") return;
  state = "over";
  saveBest();
  updateHud();
  overlayTitle.textContent = "游戏结束";
  overlayCopy.textContent = `本局得分 ${score} · 最高分 ${best}\n抵达第 ${level} 关，点击“再来一局”重新挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(220, 0.18, "sawtooth", 0.05, 80);
  setTimeout(() => beep(150, 0.24, "sawtooth", 0.045, 60), 120);
}

function loseLife(reason) {
  if (state !== "playing" || lives <= 0 && state === "over") return;
  lives -= 1;
  flash = 1;
  banner = reason;
  bannerTimer = 1.1;
  saveBest();
  updateHud();
  beep(220, 0.16, "sawtooth", 0.05, 90);
  if (lives <= 0) {
    gameOver();
    return;
  }
  resetFrog();
  updateHud();
}

/* ---------- 碰撞与移动 ---------- */
function logUnderFrog() {
  return logs.find((log) => log.row === frog.row && frog.x >= log.x && frog.x <= log.x + log.w) || null;
}

function carHitsFrog() {
  return cars.some(
    (car) =>
      car.row === frog.row &&
      frog.x + FROG_R * 0.85 > car.x &&
      frog.x - FROG_R * 0.85 < car.x + car.w,
  );
}

function onHomeRow() {
  const col = Math.floor(frog.x / CELL);
  const index = HOMES.indexOf(col);
  if (index < 0 || homes[index]) return -1;
  return index;
}

function moveFrog(direction) {
  if (state !== "playing") return false;
  const deltas = {
    up: [0, -1],
    down: [0, 1],
    left: [-CELL, 0],
    right: [CELL, 0],
  };
  const delta = deltas[direction];
  if (!delta) return false;
  const nextRow = frog.row + delta[1];
  const nextX = frog.x + delta[0];
  if (nextRow < 0 || nextRow >= ROWS) return false;
  if (nextX < CELL / 2 || nextX > W - CELL / 2) return false;
  const previousRow = frog.row;
  frog.row = nextRow;
  frog.x = nextX;
  if (nextRow < previousRow) score += 10;

  if (nextRow === 0) {
    const homeIndex = onHomeRow();
    if (homeIndex < 0) {
      loseLife("撞进灌木丛，没找到家门");
      return true;
    }
    homes[homeIndex] = true;
    score += 50;
    saveBest();
    beep(700, 0.08, "triangle", 0.04, 980);
    if (homes.every(Boolean)) {
      level += 1;
      score += 200;
      homes = [false, false, false, false, false];
      banner = `全部回家！进入第 ${level} 关`;
      bannerTimer = 1.6;
      resetLanes();
      chime();
    } else {
      banner = "安全到家 +50";
      bannerTimer = 0.9;
    }
    resetFrog();
    updateHud();
    return true;
  }

  if (RIVER_ROWS.includes(nextRow) && !logUnderFrog()) {
    loseLife("掉进河里了");
    return true;
  }
  if (ROAD_ROWS.includes(nextRow) && carHitsFrog()) {
    loseLife("被车撞到了");
    return true;
  }

  beep(nextRow < previousRow ? 560 : 420, 0.035, "square", 0.025);
  updateHud();
  return true;
}

function step(dt) {
  if (state !== "playing") return;
  elapsed += dt;
  flash = Math.max(0, flash - dt * 2.2);
  bannerTimer = Math.max(0, bannerTimer - dt);
  timeLeft -= dt;
  if (timeLeft <= 0) {
    loseLife("时间到了");
    return;
  }
  if (state !== "playing") return;

  // 先记录青蛙所在的浮木，再移动物体并带着青蛙一起漂
  const support = RIVER_ROWS.includes(frog.row) ? logUnderFrog() : null;
  if (RIVER_ROWS.includes(frog.row) && !support) {
    loseLife("掉进河里了");
    return;
  }

  logs.forEach((log) => {
    log.x += log.speed * dt;
    if (log.speed > 0 && log.x > W + 20) log.x = -log.w - Math.random() * 40;
    if (log.speed < 0 && log.x + log.w < -20) log.x = W + Math.random() * 40;
  });

  if (support) {
    frog.x += support.speed * dt;
    if (frog.x < CELL / 2 || frog.x > W - CELL / 2) {
      loseLife("被水流冲走了");
      return;
    }
  }

  cars.forEach((car) => {
    car.x += car.speed * dt;
    if (car.speed > 0 && car.x > W + 30) car.x = -car.w - Math.random() * 60;
    if (car.speed < 0 && car.x + car.w < -30) car.x = W + Math.random() * 60;
  });

  if (ROAD_ROWS.includes(frog.row) && carHitsFrog()) {
    loseLife("被车撞到了");
    return;
  }
  updateHud();
}

/* ---------- 绘制 ---------- */
function roundRect(x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawLog(log) {
  const y = log.row * CELL + 6;
  ctx.save();
  ctx.fillStyle = "#8a5a34";
  roundRect(log.x, y, log.w, CELL - 12, 10);
  ctx.fill();
  ctx.fillStyle = "#b07a49";
  roundRect(log.x + 4, y + 4, log.w - 8, CELL - 22, 7);
  ctx.fill();
  ctx.strokeStyle = "rgba(72, 42, 20, 0.45)";
  ctx.lineWidth = 2;
  for (let x = log.x + 18; x < log.x + log.w - 10; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, y + 5);
    ctx.lineTo(x, y + CELL - 17);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCar(car) {
  const y = car.row * CELL + 7;
  const isTruck = car.w > 90;
  const color = car.speed > 0 ? "#f1745f" : "#f7c84b";
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  roundRect(car.x + 3, y + 5, car.w, CELL - 18, 8);
  ctx.fill();
  ctx.fillStyle = color;
  roundRect(car.x, y, car.w, CELL - 16, 8);
  ctx.fill();
  ctx.fillStyle = "#1a2722";
  if (isTruck) {
    roundRect(car.x + 10, y + 5, car.w * 0.28, CELL - 26, 4);
    ctx.fill();
    roundRect(car.x + car.w * 0.58, y + 5, car.w * 0.26, CELL - 26, 4);
    ctx.fill();
  } else {
    roundRect(car.x + 10, y + 4, car.w - 20, CELL - 24, 5);
    ctx.fill();
  }
  ctx.fillStyle = "#fff7d0";
  ctx.beginPath();
  ctx.arc(car.x + car.w - 7, y + 11, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFrog() {
  const cx = frog.x;
  const cy = frog.row * CELL + CELL / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  ctx.beginPath();
  ctx.ellipse(2, FROG_R, FROG_R, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#d8f45c";
  ctx.beginPath();
  ctx.arc(0, 0, FROG_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#18231f";
  ctx.beginPath();
  ctx.arc(-6, -5, 4, 0, Math.PI * 2);
  ctx.arc(6, -5, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(-5, -6, 1.4, 0, Math.PI * 2);
  ctx.arc(7, -6, 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2c6b35";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 2, 6, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

function draw() {
  // 草地底色
  ctx.fillStyle = "#6aa85b";
  ctx.fillRect(0, 0, W, H);

  // 河道
  const water = ctx.createLinearGradient(0, CELL, 0, 6 * CELL);
  water.addColorStop(0, "#1c7ea0");
  water.addColorStop(1, "#155f7c");
  ctx.fillStyle = water;
  ctx.fillRect(0, CELL, W, 5 * CELL);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 2;
  for (let r = 1; r <= 5; r += 1) {
    const y = r * CELL + 20;
    for (let x = ((elapsed * 18 + r * 17) % 44) - 44; x < W; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 10, y - 4, x + 20, y);
      ctx.stroke();
    }
  }

  // 对岸（home 行）
  ctx.fillStyle = "#4f8b48";
  ctx.fillRect(0, 0, W, CELL);
  HOMES.forEach((col, index) => {
    const cx = col * CELL + CELL / 2;
    const cy = CELL / 2;
    ctx.fillStyle = homes[index] ? "#2aa79a" : "#183f3a";
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(216, 244, 92, 0.75)";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (homes[index]) {
      ctx.fillStyle = "#d8f45c";
      ctx.font = "18px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("★", cx, cy + 1);
    }
  });
  // 灌木
  for (let c = 0; c <= 10; c += 2) {
    ctx.fillStyle = "#2d5d32";
    ctx.beginPath();
    ctx.arc(c * CELL + CELL / 2, CELL / 2, 15, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中间安全草坪
  ctx.fillStyle = "#6aa85b";
  ctx.fillRect(0, 6 * CELL, W, CELL);
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fillRect(0, 6 * CELL, W, 4);

  // 马路
  ctx.fillStyle = "#2b3531";
  ctx.fillRect(0, 7 * CELL, W, 5 * CELL);
  ctx.strokeStyle = "rgba(247, 248, 243, 0.25)";
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 14]);
  for (let r = 8; r <= 11; r += 1) {
    ctx.beginPath();
    ctx.moveTo(0, r * CELL);
    ctx.lineTo(W, r * CELL);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 起点草地
  ctx.fillStyle = "#5c9c53";
  ctx.fillRect(0, 12 * CELL, W, 2 * CELL);
  ctx.fillStyle = "rgba(24, 35, 31, 0.22)";
  roundRect(START_COL * CELL + 5, START_ROW * CELL + 5, CELL - 10, CELL - 10, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(216, 244, 92, 0.65)";
  ctx.lineWidth = 2;
  roundRect(START_COL * CELL + 5, START_ROW * CELL + 5, CELL - 10, CELL - 10, 8);
  ctx.stroke();

  logs.forEach(drawLog);
  cars.forEach(drawCar);

  if (state !== "over") drawFrog();

  // 顶部时间条
  const ratio = Math.max(0, Math.min(1, timeLeft / TIME_LIMIT));
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(12, H - 18, W - 24, 8);
  ctx.fillStyle = ratio < 0.25 ? "#f1745f" : "#d8f45c";
  ctx.fillRect(12, H - 18, (W - 24) * ratio, 8);

  // 提示横幅
  if (bannerTimer > 0 && banner) {
    ctx.fillStyle = "rgba(18, 30, 24, 0.82)";
    roundRect(W / 2 - 130, H / 2 - 24, 260, 48, 10);
    ctx.fill();
    ctx.fillStyle = "#f7f8f3";
    ctx.font = '700 17px Manrope, "Noto Sans SC", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(banner, W / 2, H / 2);
  }

  if (flash > 0) {
    ctx.fillStyle = `rgba(241, 116, 95, ${flash * 0.35})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ---------- 输入 ---------- */
function handleKey(direction) {
  if (state === "ready") {
    newGame(true);
    return;
  }
  if (state === "playing") moveFrog(direction);
}

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  const map = {
    arrowup: "up",
    w: "up",
    arrowdown: "down",
    s: "down",
    arrowleft: "left",
    a: "left",
    arrowright: "right",
    d: "right",
  };
  if (map[key]) {
    event.preventDefault();
    if (state === "over") {
      if (event.key === " ") newGame(true);
      return;
    }
    handleKey(map[key]);
  } else if (event.key === " " && (state === "ready" || state === "over")) {
    event.preventDefault();
    newGame(true);
  }
});

padButtons.forEach((button) => {
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    handleKey(button.dataset.dir);
  });
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

let swipeStart = null;

canvas.addEventListener("pointerdown", (event) => {
  swipeStart = { x: event.clientX, y: event.clientY };
});

canvas.addEventListener("pointerup", (event) => {
  if (!swipeStart) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  if (Math.abs(dx) > Math.abs(dy)) handleKey(dx > 0 ? "right" : "left");
  else handleKey(dy > 0 ? "down" : "up");
});

/* ---------- 主循环 ---------- */
function loop(now) {
  if (!lastTime) lastTime = now;
  let delta = (now - lastTime) / 1000;
  lastTime = now;
  if (delta > 0.08) delta = 0.08;
  if (state === "playing") {
    accumulator += delta;
    let guard = 0;
    while (accumulator >= STEP && guard < 12 && state === "playing") {
      step(STEP);
      accumulator -= STEP;
      guard += 1;
    }
  } else {
    accumulator = 0;
    elapsed += delta;
    flash = Math.max(0, flash - delta * 2.2);
    bannerTimer = Math.max(0, bannerTimer - delta);
  }
  draw();
  requestAnimationFrame(loop);
}

newGame(false);
requestAnimationFrame(loop);
