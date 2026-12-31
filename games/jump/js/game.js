const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const boardHint = document.querySelector("#board-hint");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const streakEl = document.querySelector("#streak");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const W = 420;
const H = 600;
const GROUND_Y = 380;
const MIN_JUMP = 36;
const MAX_JUMP = 340;
const MAX_CHARGE_MS = 1450;
const BEST_KEY = "playground-jump-best";
const DEFAULT_HINT = "按住画面蓄力，松开起跳；落在方块中心附近得分更高。";
const MODES = {
  easy: { label: "轻松", width: 94, gapMin: 32, gapMax: 120 },
  normal: { label: "标准", width: 80, gapMin: 40, gapMax: 150 },
  hard: { label: "挑战", width: 66, gapMin: 46, gapMax: 175 },
};
const PLATFORM_COLORS = [
  { top: "#f1745f", side: "#b93f2c" },
  { top: "#2aa79a", side: "#0c655c" },
  { top: "#f7c84b", side: "#b78919" },
  { top: "#d8f45c", side: "#92ab36" },
  { top: "#7b8ff2", side: "#4e60bf" },
];

let difficulty = "easy";
let platforms = [];
let player = { x: 0, y: GROUND_Y };
let cameraX = 0;
let score = 0;
let perfectStreak = 0;
let state = "ready"; // ready / playing / jumping / falling / over
let charging = false;
let holdElapsed = 0;
let charge = 0;
let jump = null;
let fall = null;
let particles = [];
let lastTime = 0;
let frameTime = 0;
let soundOn = true;
let fallToken = 0;
let hintText = "";
let hintWarn = false;
let hintTimer = null;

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

/* ---------- 记录 ---------- */
function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function showBest() {
  const value = Number(readBests()[difficulty]) || 0;
  bestEl.textContent = value;
}

function saveBest() {
  try {
    const bests = readBests();
    if (score > (Number(bests[difficulty]) || 0)) {
      bests[difficulty] = score;
      localStorage.setItem(BEST_KEY, JSON.stringify(bests));
    }
  } catch (error) {
    /* 隐私模式下忽略 */
  }
  showBest();
}

/* ---------- 提示 ---------- */
function clearHint() {
  clearTimeout(hintTimer);
  hintTimer = null;
  hintText = "";
  hintWarn = false;
}

function setHint(text, warn = false, duration = 1300) {
  hintText = text;
  hintWarn = warn;
  clearTimeout(hintTimer);
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
  hintTimer = setTimeout(() => {
    hintText = "";
    hintWarn = false;
    restoreHint();
  }, duration);
}

function restoreHint() {
  boardHint.classList.remove("warn");
  boardHint.textContent = state === "over"
    ? "没踩到方块上。点击“再来一局”重新开始。"
    : DEFAULT_HINT;
}

/* ---------- 规则与状态 ---------- */
function computeJumpDistance(chargeValue) {
  const clamped = Math.max(0, Math.min(1, chargeValue));
  return MIN_JUMP + clamped * (MAX_JUMP - MIN_JUMP);
}

function platformWidthFor(nextScore) {
  const config = MODES[difficulty];
  return Math.max(52, config.width - Math.floor(nextScore * 0.28));
}

function addPlatform() {
  const config = MODES[difficulty];
  const prev = platforms[platforms.length - 1];
  const width = platformWidthFor(score);
  const gap = config.gapMin + Math.random() * (config.gapMax - config.gapMin);
  platforms.push({
    x: prev ? prev.x + prev.w + gap : 72,
    w: width,
    color: ((prev ? prev.color : -1) + 1) % PLATFORM_COLORS.length,
  });
}

function updateHud() {
  scoreEl.textContent = score;
  streakEl.textContent = perfectStreak;
  showBest();
}

function newGame(autoStart = true) {
  clearHint();
  fallToken += 1;
  const config = MODES[difficulty];
  platforms = [{ x: 72, w: config.width, color: 0 }];
  addPlatform();
  player = { x: platforms[0].x + platforms[0].w / 2, y: GROUND_Y };
  cameraX = platforms[0].x - 56;
  score = 0;
  perfectStreak = 0;
  charging = false;
  holdElapsed = 0;
  charge = 0;
  jump = null;
  fall = null;
  particles = [];
  lastTime = 0;
  state = autoStart ? "playing" : "ready";
  updateHud();
  restoreHint();

  if (autoStart) {
    overlay.hidden = true;
    beep(520, 0.05, "triangle", 0.03);
  } else {
    overlayTitle.textContent = "跳一跳";
    overlayCopy.textContent =
      "按住画面或空格键蓄力，按得越久跳得越远，松开后起跳。落到下一块方块上得 1 分；落在方块中心附近会开始累计精准连击，连续命中中心依次得 2、4、6、8……分（最高 32 分），中断则回到 1 分。没落到方块上就结束。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

function startCharge() {
  if (state !== "playing" || charging) return;
  charging = true;
  holdElapsed = 0;
  charge = 0;
  beep(300, 0.03, "sine", 0.02);
}

function beginJump(chargeValue) {
  if (state !== "playing" && state !== "jumping") return null;
  const c = Math.max(0, Math.min(1, chargeValue));
  const dist = computeJumpDistance(c);
  jump = {
    startX: player.x,
    targetX: player.x + dist,
    distance: dist,
    chargeValue: c,
    elapsed: 0,
    duration: 0.48,
  };
  charging = false;
  holdElapsed = 0;
  charge = 0;
  state = "jumping";
  beep(520, 0.05, "triangle", 0.03, 760);
  return jump;
}

function releaseJump() {
  if (!charging) return;
  beginJump(charge);
}

function spawnParticles(x, y, color, count) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = 40 + Math.random() * 150;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * power,
      vy: Math.sin(angle) * power - 60,
      life: 0.45 + Math.random() * 0.25,
      max: 0.7,
      size: 2 + Math.random() * 3,
      color,
    });
  }
}

function resolveLanding(landingX) {
  if (state !== "jumping") return null;
  const next = platforms[1];
  jump = null;

  if (!next || landingX < next.x || landingX > next.x + next.w) {
    state = "falling";
    fall = { vy: -70, timer: 0 };
    player.x = landingX;
    player.y = GROUND_Y;
    beep(180, 0.16, "sawtooth", 0.05, 90);
    setHint("没踩到方块，掉下去了！", true, 1500);
    return { missed: true, landingX };
  }

  const center = next.x + next.w / 2;
  const perfectZone = Math.max(5, next.w * 0.17);
  const offset = Math.abs(landingX - center);
  let gained;
  let perfect = false;

  if (offset <= perfectZone) {
    perfectStreak += 1;
    gained = Math.min(32, perfectStreak * 2);
    perfect = true;
  } else {
    perfectStreak = 0;
    gained = 1;
  }

  score += gained;
  player.x = landingX;
  player.y = GROUND_Y;
  platforms.shift();
  addPlatform();
  state = "playing";
  saveBest();
  updateHud();
  spawnParticles(landingX, GROUND_Y, perfect ? "#d8f45c" : "#ffffff", perfect ? 18 : 8);
  beep(perfect ? 880 : 520, 0.07, "triangle", 0.04, perfect ? 1200 : 660);
  setHint(perfect ? `完美居中 +${gained} 分 · 连击 ${perfectStreak}` : "成功落地 +1 分", false, 1200);
  return { missed: false, perfect, gained, perfectStreak, score, landingX };
}

function gameOver() {
  if (state === "over") return;
  state = "over";
  charging = false;
  saveBest();
  updateHud();
  overlayTitle.textContent = "游戏结束";
  overlayCopy.textContent = `本局得分 ${score} · 最高分 ${Number(readBests()[difficulty]) || 0}\n点击“再来一局”重新挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  restoreHint();
  setTimeout(() => beep(160, 0.22, "sawtooth", 0.045, 70), 110);
}

/* ---------- 渲染 ---------- */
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

function drawPawn(px, py, squash, tilt, dark) {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(tilt);
  ctx.scale(1 + squash * 0.24, 1 - squash * 0.28);

  const color = dark ? "#d8f45c" : "#18231f";
  ctx.fillStyle = color;

  // 身体（上窄下宽的棋子）
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.quadraticCurveTo(-11, -6, -7, -12);
  ctx.lineTo(-5, -24);
  ctx.lineTo(5, -24);
  ctx.lineTo(7, -12);
  ctx.quadraticCurveTo(11, -6, 10, 0);
  ctx.closePath();
  ctx.fill();

  // 头
  ctx.beginPath();
  ctx.arc(0, -34, 10, 0, Math.PI * 2);
  ctx.fill();

  // 高光
  ctx.fillStyle = dark ? "rgba(12,18,16,0.25)" : "rgba(255,255,255,0.22)";
  ctx.beginPath();
  ctx.arc(-3.5, -37, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function draw() {
  const dark = document.documentElement.dataset.theme === "dark";
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  if (dark) {
    bg.addColorStop(0, "#131f1a");
    bg.addColorStop(1, "#0b1310");
  } else {
    bg.addColorStop(0, "#f7f8f3");
    bg.addColorStop(1, "#e6eee1");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 背景装饰圆
  ctx.save();
  ctx.globalAlpha = dark ? 0.08 : 0.35;
  ctx.fillStyle = dark ? "#d8f45c" : "#ffffff";
  ctx.beginPath();
  ctx.arc(W - 70, 110, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(60, 70, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 底部蓄力区底色
  ctx.fillStyle = dark ? "rgba(0,0,0,0.25)" : "rgba(24,35,31,0.05)";
  ctx.fillRect(0, 506, W, H - 506);

  // 平台
  platforms.forEach((platform, index) => {
    const sx = platform.x - cameraX;
    if (sx > W + 60 || sx + platform.w < -60) return;
    const palette = PLATFORM_COLORS[platform.color % PLATFORM_COLORS.length];
    // 阴影
    ctx.fillStyle = dark ? "rgba(0,0,0,0.35)" : "rgba(24,35,31,0.12)";
    roundRect(sx + 6, GROUND_Y + 22, platform.w, 112, 12);
    ctx.fill();
    // 侧面
    ctx.fillStyle = palette.side;
    roundRect(sx, GROUND_Y + 12, platform.w, 112, 10);
    ctx.fill();
    // 顶面
    ctx.fillStyle = palette.top;
    roundRect(sx, GROUND_Y, platform.w, 28, 8);
    ctx.fill();
    // 中心点
    ctx.fillStyle = dark ? "rgba(12,18,16,0.5)" : "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(sx + platform.w / 2, GROUND_Y + 14, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // 粒子
  particles.forEach((p) => {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - cameraX - p.size / 2, p.y - p.size / 2, p.size, p.size);
  });
  ctx.globalAlpha = 1;

  // 玩家阴影
  if (state !== "falling" && state !== "over") {
    ctx.fillStyle = dark ? "rgba(0,0,0,0.3)" : "rgba(24,35,31,0.16)";
    ctx.beginPath();
    ctx.ellipse(player.x - cameraX, GROUND_Y + 8, 15, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 玩家
  let squash = 0;
  let tilt = 0;
  if (state === "playing" && charging) squash = charge;
  if (state === "jumping" && jump) {
    const t = Math.min(1, jump.elapsed / jump.duration);
    tilt = Math.sin(t * Math.PI) * 0.28;
  }
  drawPawn(player.x - cameraX, player.y, squash, tilt, dark);

  // 顶部得分
  ctx.fillStyle = dark ? "#e7f0e8" : "#18231f";
  ctx.font = '800 40px Manrope, "Noto Sans SC", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(String(score), W / 2, 72);
  if (perfectStreak > 0) {
    ctx.fillStyle = dark ? "#d8f45c" : "#0e6b62";
    ctx.font = '700 13px Manrope, "Noto Sans SC", sans-serif';
    ctx.fillText(`连续居中 ×${perfectStreak}`, W / 2, 96);
  }

  // 蓄力条
  if (state === "playing" || charging) {
    const barW = W - 130;
    const barX = 65;
    const barY = H - 48;
    ctx.fillStyle = dark ? "rgba(255,255,255,0.14)" : "rgba(24,35,31,0.12)";
    roundRect(barX, barY, barW, 13, 7);
    ctx.fill();
    if (charge > 0) {
      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, "#2aa79a");
      grad.addColorStop(0.55, "#d8f45c");
      grad.addColorStop(1, "#f1745f");
      ctx.fillStyle = grad;
      roundRect(barX, barY, Math.max(13, barW * charge), 13, 7);
      ctx.fill();
    }
    ctx.fillStyle = dark ? "rgba(231,240,232,0.65)" : "rgba(24,35,31,0.55)";
    ctx.font = '600 11px Manrope, "Noto Sans SC", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(charging ? `蓄力 ${Math.round(charge * 100)}%` : "按住画面 / 空格蓄力", W / 2, barY - 8);
  }
}

/* ---------- 主循环 ---------- */
function loop(now) {
  requestAnimationFrame(loop);
  if (!lastTime) lastTime = now;
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (dt > 0.05) dt = 0.05;
  frameTime += dt * 1000;

  if (state === "playing") {
    player.y = GROUND_Y;
    if (charging) {
      holdElapsed += dt * 1000;
      charge = Math.min(1, holdElapsed / MAX_CHARGE_MS);
    }
  } else if (state === "jumping" && jump) {
    jump.elapsed += dt;
    const t = Math.min(1, jump.elapsed / jump.duration);
    const dist = jump.targetX - jump.startX;
    player.x = jump.startX + dist * t;
    const arc = Math.min(150, 60 + Math.abs(dist) * 0.25);
    player.y = GROUND_Y - arc * 4 * t * (1 - t);
    if (t >= 1) {
      player.x = jump.targetX;
      player.y = GROUND_Y;
      resolveLanding(jump.targetX);
    }
  } else if (state === "falling" && fall) {
    fall.timer += dt;
    fall.vy += 1700 * dt;
    player.y += fall.vy * dt;
    if (fall.timer > 0.7) gameOver();
  }

  if (platforms.length) {
    const target = platforms[0].x - 56;
    cameraX += (target - cameraX) * Math.min(1, dt * 7);
  }

  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 520 * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  draw();
}

/* ---------- 事件 ---------- */
canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (state === "playing") startCharge();
});

window.addEventListener("pointerup", () => {
  if (charging) releaseJump();
});

window.addEventListener("pointercancel", () => {
  if (charging) releaseJump();
});

canvas.addEventListener("contextmenu", (event) => event.preventDefault());

document.addEventListener("keydown", (event) => {
  if (event.key === " " || event.key === "ArrowUp") {
    event.preventDefault();
    if (event.repeat) return;
    if (state === "playing") startCharge();
    else if (state === "ready" || state === "over") newGame(true);
  }
});

document.addEventListener("keyup", (event) => {
  if (event.key === " " || event.key === "ArrowUp") {
    event.preventDefault();
    if (charging) releaseJump();
  }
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
    newGame(true);
  });
});

document.addEventListener("themechange", () => {
  if (state !== "playing" || !charging) draw();
});

newGame(false);
requestAnimationFrame(loop);
