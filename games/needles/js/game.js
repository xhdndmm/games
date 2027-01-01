const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = 400;
const H = 600;

const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const speedEl = document.querySelector("#speed");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const CX = W / 2;
const CY = 230;
const R = 64;
const NEEDLE_LEN = 58;
const BOTTOM_ANGLE = Math.PI / 2;
const THRESHOLD = 0.13;
const FLIGHT_SPEED = 1000;
const SHOOTER_BASE = H - 64;
const SHOOTER_TIP = SHOOTER_BASE - NEEDLE_LEN;

const DIFFICULTIES = {
  easy: { baseSpeed: 0.9, label: "慢速" },
  normal: { baseSpeed: 1.15, label: "标准" },
  hard: { baseSpeed: 1.45, label: "极速" },
};

let difficulty = "normal";
let speed = DIFFICULTIES.normal.baseSpeed;
let direction = 1;
let rotation = 0;
let needles = [];
let flying = null;
let score = 0;
let sticksSinceChange = 0;
let state = "ready"; // ready / playing / over
let best = 0;
let soundOn = true;
let flash = 0;
let lastTime = 0;
let frameTime = 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "triangle", volume = 0.035, slideTo = 0) {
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

/* ---------- 画布适配 ---------- */
function setupCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ---------- 状态 ---------- */
function bestKey() {
  return `playground-needles-best-${difficulty}`;
}

function showBest() {
  best = Number(localStorage.getItem(bestKey())) || 0;
  bestEl.textContent = best;
}

function updateHud() {
  scoreEl.textContent = score;
  speedEl.textContent = `${(speed / DIFFICULTIES[difficulty].baseSpeed).toFixed(1)}×`;
  bestEl.textContent = best;
}

function newGame(autoStart = true) {
  needles = [];
  flying = null;
  score = 0;
  sticksSinceChange = 0;
  rotation = 0;
  direction = 1;
  speed = DIFFICULTIES[difficulty].baseSpeed;
  flash = 0;
  lastTime = 0;
  state = autoStart ? "playing" : "ready";
  showBest();
  updateHud();

  if (autoStart) {
    overlay.hidden = true;
    beep(520, 0.05, "triangle", 0.03);
  } else {
    overlayTitle.textContent = "见缝插针";
    overlayCopy.textContent =
      "点击画面或按空格发射针，针会插在圆盘下方。等圆盘的空隙转到下方时再发射，撞到已有的针就结束了。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

function shoot() {
  if (state !== "playing" || flying) return;
  flying = { tipY: SHOOTER_TIP };
  beep(680, 0.04, "square", 0.03, 980);
}

function angleDiff(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function resolveStick(atRotation = rotation) {
  const insertAngle = BOTTOM_ANGLE;
  let clash = false;
  for (const needle of needles) {
    const absolute = atRotation + needle.offset;
    if (Math.abs(angleDiff(insertAngle, absolute)) < THRESHOLD) {
      clash = true;
      break;
    }
  }
  flying = null;

  if (clash) {
    gameOver();
    return;
  }

  needles.push({ offset: insertAngle - atRotation, pop: 1 });
  score += 1;
  sticksSinceChange += 1;

  if (score > best) {
    best = score;
    localStorage.setItem(bestKey(), String(best));
  }

  if (sticksSinceChange >= 6) {
    sticksSinceChange = 0;
    direction *= -1;
    speed = Math.min(2.8, speed + 0.2);
    beep(520, 0.08, "triangle", 0.035, 420);
  } else {
    beep(760, 0.05, "triangle", 0.03);
  }

  updateHud();
}

function gameOver() {
  if (state !== "playing") return;
  state = "over";
  flash = 1;
  if (score > best) {
    best = score;
    localStorage.setItem(bestKey(), String(best));
  }
  updateHud();
  overlayTitle.textContent = "撞针了！";
  overlayCopy.textContent = `成功插入 ${score} 根针 · 最高纪录 ${best}\n点击“再来一局”重新挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(180, 0.16, "sawtooth", 0.05, 90);
  setTimeout(() => beep(120, 0.24, "sawtooth", 0.045, 70), 110);
}

/* ---------- 主循环 ---------- */
function step(dt) {
  if (state !== "playing") return;

  rotation += direction * speed * dt;
  for (const needle of needles) {
    needle.pop = Math.max(0, needle.pop - dt * 7);
  }

  if (flying) {
    const previousTip = flying.tipY;
    const nextTip = previousTip - FLIGHT_SPEED * dt;
    if (nextTip <= CY + R) {
      // 按针尖越过圆盘边缘的时间比例插值出落点时刻的圆盘角度，避免低帧率下角度误差
      const travel = previousTip - nextTip;
      const fraction = travel > 0 ? Math.max(0, Math.min(1, (previousTip - (CY + R)) / travel)) : 1;
      const hitRotation = rotation - direction * speed * dt * (1 - fraction);
      flying.tipY = CY + R;
      resolveStick(hitRotation);
    } else {
      flying.tipY = nextTip;
    }
  }
}

function loop(now) {
  if (!lastTime) lastTime = now;
  let delta = (now - lastTime) / 1000;
  lastTime = now;
  if (delta > 0.05) delta = 0.05;
  frameTime += delta * 1000;

  step(delta);
  draw();
  requestAnimationFrame(loop);
}

/* ---------- 渲染 ---------- */
function drawNeedle(angle, lengthExtra = 0, alpha = 1) {
  const innerX = CX + Math.cos(angle) * R;
  const innerY = CY + Math.sin(angle) * R;
  const outerRadius = R + NEEDLE_LEN + lengthExtra;
  const outerX = CX + Math.cos(angle) * outerRadius;
  const outerY = CY + Math.sin(angle) * outerRadius;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#d8f45c";
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(216, 244, 92, 0.45)";
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(innerX, innerY);
  ctx.lineTo(outerX, outerY);
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#d8f45c";
  ctx.beginPath();
  ctx.arc(outerX, outerY, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(24, 35, 31, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function draw() {
  // 背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0d1b17");
  bg.addColorStop(1, "#152a24");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 装饰圆环
  ctx.save();
  ctx.strokeStyle = "rgba(216, 244, 92, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(CX, CY, R + NEEDLE_LEN + 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([4, 10]);
  ctx.strokeStyle = "rgba(247, 248, 243, 0.1)";
  ctx.beginPath();
  ctx.arc(CX, CY, R + NEEDLE_LEN + 44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 发射线提示
  if (state === "playing") {
    ctx.save();
    ctx.strokeStyle = "rgba(247, 248, 243, 0.1)";
    ctx.setLineDash([5, 9]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(CX, SHOOTER_TIP);
    ctx.lineTo(CX, CY + R);
    ctx.stroke();
    ctx.restore();
  }

  // 已插入的针
  for (const needle of needles) {
    drawNeedle(rotation + needle.offset, needle.pop * 6);
  }

  // 飞行中的针
  if (flying) {
    ctx.save();
    ctx.strokeStyle = "#d8f45c";
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(216, 244, 92, 0.6)";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(CX, flying.tipY);
    ctx.lineTo(CX, flying.tipY + NEEDLE_LEN);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#d8f45c";
    ctx.beginPath();
    ctx.arc(CX, flying.tipY + NEEDLE_LEN, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(24, 35, 31, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // 待发射的针
  if (state === "playing" && !flying) {
    ctx.save();
    ctx.strokeStyle = "#f7f8f3";
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(CX, SHOOTER_TIP);
    ctx.lineTo(CX, SHOOTER_BASE);
    ctx.stroke();
    ctx.fillStyle = "#f7f8f3";
    ctx.beginPath();
    ctx.arc(CX, SHOOTER_BASE, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(24, 35, 31, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // 圆盘
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  const disc = ctx.createRadialGradient(CX - 22, CY - 26, 8, CX, CY, R);
  disc.addColorStop(0, "#ffb39f");
  disc.addColorStop(0.45, "#f1745f");
  disc.addColorStop(1, "#c8452f");
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(CX, CY, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(CX, CY, R - 7, 0, Math.PI * 2);
  ctx.stroke();

  // 圆盘上的分数
  ctx.fillStyle = "#12201b";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 44px Manrope, sans-serif";
  ctx.fillText(String(score), CX, CY + 2);
  ctx.fillStyle = "rgba(24, 35, 31, 0.6)";
  ctx.font = '700 11px Manrope, "Noto Sans SC", sans-serif';
  ctx.fillText("根", CX, CY + 38);

  // 难度提示
  ctx.fillStyle = "rgba(247, 248, 243, 0.4)";
  ctx.font = '600 12px Manrope, "Noto Sans SC", sans-serif';
  ctx.textAlign = "left";
  ctx.fillText(`${DIFFICULTIES[difficulty].label} · 每 6 根反向加速`, 20, H - 22);

  // 撞击闪光
  if (flash > 0) {
    ctx.fillStyle = `rgba(241, 116, 95, ${flash * 0.5})`;
    ctx.fillRect(0, 0, W, H);
    flash = Math.max(0, flash - 0.06);
  }
}

/* ---------- 事件 ---------- */
canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  shoot();
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

levelButtons.forEach((button) => {
  button.addEventListener("click", () => {
    difficulty = button.dataset.level;
    levelButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(false);
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (event.key === " " || event.key === "ArrowUp" || key === "w") {
    event.preventDefault();
    if (state === "playing") shoot();
    else newGame(true);
  }
});

setupCanvas();
newGame(false);
requestAnimationFrame(loop);
