const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = 420;
const H = 640;
const GROUND_H = 84;
const FLOOR = H - GROUND_H;
const BIRD_X = 108;
const BIRD_R = 13;
const PIPE_W = 64;

const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const MODES = {
  easy: { speed: 132, gap: 180, label: "简单" },
  normal: { speed: 152, gap: 156, label: "普通" },
  hard: { speed: 172, gap: 134, label: "困难" },
};
const GRAVITY = 1480;
const FLAP = -430;
const MAX_FALL = 640;
const SPACING = 218;
const MARGIN = 56;
const BEST_KEY = "playground-flappy-best";

let difficulty = "normal";
let state = "ready"; // ready / waiting / playing / over
let bird = { y: H * 0.42, vy: 0, rot: 0 };
let pipes = [];
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let soundOn = true;
let groundOffset = 0;
let elapsed = 0;
let lastTime = 0;
let accumulator = 0;
let flash = 0;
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

/* ---------- 画布适配 ---------- */
function setupCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ---------- 状态 ---------- */
function updateHud() {
  scoreEl.textContent = score;
  bestEl.textContent = best;
}

function newGame(autoStart = true) {
  runId += 1;
  bird = { y: H * 0.42, vy: 0, rot: 0 };
  pipes = [];
  score = 0;
  elapsed = 0;
  accumulator = 0;
  lastTime = 0;
  flash = 0;
  state = autoStart ? "waiting" : "ready";
  updateHud();

  if (autoStart) {
    overlay.hidden = true;
    beep(520, 0.06, "triangle", 0.03);
  } else {
    overlayTitle.textContent = "小鸟冲冲";
    overlayCopy.textContent = "点击画面或按空格拍翅，让小鸟穿过一根根管道。撞到管道或地面就结束了。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

function flap() {
  if (state === "waiting") {
    state = "playing";
    bird.vy = FLAP;
    beep(620, 0.04, "square", 0.03, 760);
    return;
  }
  if (state !== "playing") return;
  bird.vy = FLAP;
  beep(620, 0.04, "square", 0.03, 760);
}

function spawnPipe() {
  const config = MODES[difficulty];
  const top = MARGIN + Math.random() * (FLOOR - config.gap - MARGIN * 2);
  const last = pipes[pipes.length - 1];
  pipes.push({ x: last ? last.x + SPACING : W + 20, top, scored: false });
}

function currentSpeed() {
  return MODES[difficulty].speed + Math.min(52, score * 1.4);
}

function circleHitsRect(cx, cy, r, x, y, w, h) {
  const nx = Math.max(x, Math.min(cx, x + w));
  const ny = Math.max(y, Math.min(cy, y + h));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

function hitsPipe(pipe) {
  const config = MODES[difficulty];
  const bottomTop = pipe.top + config.gap;
  if (circleHitsRect(BIRD_X, bird.y, BIRD_R, pipe.x, 0, PIPE_W, pipe.top)) return true;
  if (circleHitsRect(BIRD_X, bird.y, BIRD_R, pipe.x, bottomTop, PIPE_W, FLOOR - bottomTop)) return true;
  return false;
}

function gameOver() {
  if (state !== "playing") return;
  state = "over";
  flash = 1;
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
    bestEl.textContent = best;
  }
  overlayTitle.textContent = "游戏结束";
  overlayCopy.textContent = `本次得分 ${score} · 最高分 ${best}\n点击“再来一局”继续挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(240, 0.16, "sawtooth", 0.05, 90);
  setTimeout(() => beep(160, 0.22, "sawtooth", 0.045, 70), 110);
}

function step(dt) {
  if (state !== "playing") return;
  elapsed += dt;
  const config = MODES[difficulty];

  bird.vy = Math.min(bird.vy + GRAVITY * dt, MAX_FALL);
  bird.y += bird.vy * dt;
  bird.rot = Math.max(-0.45, Math.min(1.25, bird.vy / 480));

  const speed = currentSpeed();
  pipes.forEach((pipe) => {
    pipe.x -= speed * dt;
  });
  if (!pipes.length || pipes[pipes.length - 1].x <= W - SPACING) spawnPipe();
  while (pipes.length && pipes[0].x + PIPE_W < -20) pipes.shift();

  for (const pipe of pipes) {
    if (!pipe.scored && pipe.x + PIPE_W < BIRD_X) {
      pipe.scored = true;
      score += 1;
      if (score > best) {
        best = score;
        localStorage.setItem(BEST_KEY, String(best));
      }
      updateHud();
      beep(880, 0.07, "triangle", 0.04);
    }
    if (hitsPipe(pipe)) {
      gameOver();
      return;
    }
  }

  if (bird.y + BIRD_R >= FLOOR) {
    bird.y = FLOOR - BIRD_R;
    gameOver();
    return;
  }
  if (bird.y - BIRD_R < 0) {
    bird.y = BIRD_R;
    bird.vy = Math.max(bird.vy, 0);
  }

  groundOffset = (groundOffset + speed * dt) % 28;
}

/* ---------- 渲染 ---------- */
function drawCloud(x, y, scale) {
  ctx.beginPath();
  ctx.arc(x, y, 24 * scale, 0, Math.PI * 2);
  ctx.arc(x + 26 * scale, y + 8 * scale, 19 * scale, 0, Math.PI * 2);
  ctx.arc(x - 26 * scale, y + 10 * scale, 17 * scale, 0, Math.PI * 2);
  ctx.fill();
}

function drawPipe(pipe) {
  const config = MODES[difficulty];
  const bottomTop = pipe.top + config.gap;
  const capH = 26;
  const capOver = 6;

  const gradient = ctx.createLinearGradient(pipe.x, 0, pipe.x + PIPE_W, 0);
  gradient.addColorStop(0, "#4c9027");
  gradient.addColorStop(0.35, "#8fd44a");
  gradient.addColorStop(0.7, "#69b832");
  gradient.addColorStop(1, "#3a701c");

  ctx.fillStyle = gradient;
  ctx.fillRect(pipe.x, 0, PIPE_W, pipe.top);
  ctx.fillRect(pipe.x, bottomTop, PIPE_W, FLOOR - bottomTop);
  ctx.fillRect(pipe.x - capOver, pipe.top - capH, PIPE_W + capOver * 2, capH);
  ctx.fillRect(pipe.x - capOver, bottomTop, PIPE_W + capOver * 2, capH);

  ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
  ctx.lineWidth = 2;
  ctx.strokeRect(pipe.x + 1, 1, PIPE_W - 2, pipe.top - 1);
  ctx.strokeRect(pipe.x + 1, bottomTop, PIPE_W - 2, FLOOR - bottomTop - 1);
  ctx.strokeRect(pipe.x - capOver + 1, pipe.top - capH + 1, PIPE_W + capOver * 2 - 2, capH - 2);
  ctx.strokeRect(pipe.x - capOver + 1, bottomTop + 1, PIPE_W + capOver * 2 - 2, capH - 2);
}

function drawBird() {
  const idle = state === "ready" || state === "waiting";
  const bob = idle ? Math.sin(performance.now() / 220) * 7 : 0;
  const y = bird.y + bob;
  const rot = idle ? Math.sin(performance.now() / 260) * 0.08 : bird.rot;

  ctx.save();
  ctx.translate(BIRD_X, y);
  ctx.rotate(rot);

  const bodyGradient = ctx.createLinearGradient(-16, -14, 16, 16);
  bodyGradient.addColorStop(0, "#ffe066");
  bodyGradient.addColorStop(1, "#f2c014");
  ctx.fillStyle = bodyGradient;
  ctx.beginPath();
  ctx.ellipse(0, 0, BIRD_R + 4, BIRD_R, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(90, 60, 0, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 翅膀
  const wing = state === "playing" ? Math.sin(elapsed * 24) * 4 : Math.sin(performance.now() / 160) * 2;
  ctx.fillStyle = "#fff4c2";
  ctx.beginPath();
  ctx.ellipse(-4, 3 + wing * 0.4, 8, 5, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(120, 80, 0, 0.35)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 眼睛
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(7, -5, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1c1c1c";
  ctx.beginPath();
  ctx.arc(8.4, -5, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // 喙
  ctx.fillStyle = "#f07818";
  ctx.beginPath();
  ctx.moveTo(13, -1);
  ctx.lineTo(24, 3);
  ctx.lineTo(13, 7);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(120, 60, 0, 0.45)";
  ctx.stroke();

  ctx.restore();
}

function draw() {
  // 天空
  const sky = ctx.createLinearGradient(0, 0, 0, FLOOR);
  sky.addColorStop(0, "#4fb9c4");
  sky.addColorStop(1, "#d6f2e5");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, FLOOR);

  // 云
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  for (let i = 0; i < 4; i += 1) {
    const cx = ((i * 141 + elapsed * 16) % (W + 140)) - 70;
    const cy = 70 + i * 58;
    drawCloud(cx, cy, 0.9 + (i % 2) * 0.25);
  }

  // 远山
  ctx.fillStyle = "rgba(110, 190, 150, 0.45)";
  ctx.beginPath();
  ctx.moveTo(0, FLOOR);
  for (let x = 0; x <= W; x += 20) {
    ctx.lineTo(x, FLOOR - 50 - Math.sin((x + elapsed * 8) / 70) * 24);
  }
  ctx.lineTo(W, FLOOR);
  ctx.closePath();
  ctx.fill();

  // 管道
  pipes.forEach(drawPipe);

  // 地面
  ctx.fillStyle = "#ded895";
  ctx.fillRect(0, FLOOR, W, GROUND_H);
  ctx.fillStyle = "#c9c06a";
  ctx.fillRect(0, FLOOR, W, 10);
  ctx.fillStyle = "#b0a955";
  for (let x = -groundOffset; x < W; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, FLOOR + 14);
    ctx.lineTo(x + 14, FLOOR + 14);
    ctx.lineTo(x + 7, FLOOR + 24);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
  ctx.fillRect(0, H - 18, W, 18);

  drawBird();

  // 等待起飞提示
  if (state === "waiting") {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '700 21px Manrope, "Noto Sans SC", sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(24, 35, 31, 0.45)";
    ctx.fillStyle = "#fff";
    ctx.strokeText("点击 / 空格 拍翅开始", W / 2, 388);
    ctx.fillText("点击 / 空格 拍翅开始", W / 2, 388);
    ctx.font = '600 14px Manrope, "Noto Sans SC", sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeText("让小鸟穿过管道间隙", W / 2, 416);
    ctx.fillText("让小鸟穿过管道间隙", W / 2, 416);
  }

  // 分数
  if (state !== "ready" && state !== "waiting") {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "800 46px Manrope, sans-serif";
    ctx.lineWidth = 7;
    ctx.strokeStyle = "rgba(24, 35, 31, 0.4)";
    ctx.fillStyle = "#fff";
    ctx.strokeText(String(score), W / 2, 74);
    ctx.fillText(String(score), W / 2, 74);
  }

  if (flash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${flash * 0.6})`;
    ctx.fillRect(0, 0, W, H);
    flash = Math.max(0, flash - 0.08);
  }
}

/* ---------- 主循环 ---------- */
const STEP = 1 / 120;

function loop(now) {
  if (!lastTime) lastTime = now;
  let delta = (now - lastTime) / 1000;
  lastTime = now;
  if (delta > 0.06) delta = 0.06;

  if (state === "playing") {
    accumulator += delta;
    while (accumulator >= STEP && state === "playing") {
      step(STEP);
      accumulator -= STEP;
    }
  } else if (state === "ready" || state === "waiting") {
    elapsed += delta;
  }

  draw();
  requestAnimationFrame(loop);
}

/* ---------- 事件 ---------- */
canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  flap();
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
    if (state === "playing" || state === "waiting") flap();
    else newGame(true);
  }
});

setupCanvas();
newGame(false);
requestAnimationFrame(loop);
