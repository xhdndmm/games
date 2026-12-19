const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = 420;
const H = 620;

const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const nextEl = document.querySelector("#next");
const soundButton = document.querySelector("#sound");

const LEFT = 36;
const RIGHT = 384;
const BOTTOM = 602;
const WALL_TOP = 64;
const DANGER_Y = 150;
const DROP_Y = 46;
const GRAVITY = 1700;
const BEST_KEY = "playground-fruit-best";

// 完整 11 级水果链（樱桃 → 草莓 → 葡萄 → 柑橘 → 柿子 → 苹果 → 梨 → 桃 → 菠萝 → 哈密瓜 → 西瓜）
// 合成得分采用官方三角形的序列：1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66
const FRUITS = [
  { r: 14, emoji: "🍒", color: "#e2574c", light: "#f6a49d", dark: "#b5382f", score: 1 },
  { r: 19, emoji: "🍓", color: "#e8556d", light: "#f7a7b3", dark: "#c03550", score: 3 },
  { r: 25, emoji: "🍇", color: "#8c5ad6", light: "#c3a5ee", dark: "#6239a8", score: 6 },
  { r: 32, emoji: "🍊", color: "#f39c2b", light: "#fbd28c", dark: "#c87410", score: 10 },
  { r: 40, emoji: "🍅", color: "#ef6c3a", light: "#f9b08c", dark: "#b9441d", score: 15 },
  { r: 49, emoji: "🍎", color: "#e0453d", light: "#f49a94", dark: "#a82a24", score: 21 },
  { r: 58, emoji: "🍐", color: "#b9d34a", light: "#dcec9a", dark: "#84a124", score: 28 },
  { r: 68, emoji: "🍑", color: "#f28b6b", light: "#fac4b3", dark: "#c65a3a", score: 36 },
  { r: 79, emoji: "🍍", color: "#e8c33a", light: "#f6e29a", dark: "#b58f1b", score: 45 },
  { r: 91, emoji: "🍈", color: "#9ed36a", light: "#d2ecb0", dark: "#6a9d3c", score: 55 },
  { r: 104, emoji: "🍉", color: "#3fa65a", light: "#95dba8", dark: "#267f3c", score: 66 },
];

let fruits = [];
let sparks = [];
let currentFruit = 0;
let nextFruit = 0;
let aimX = W / 2;
let aiming = false;
let cooldown = 0;
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let state = "ready"; // ready / playing / over
let soundOn = true;
let accumulator = 0;
let lastTime = 0;
let frameTime = 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "sine", volume = 0.035, slideTo = 0) {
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
  nextEl.textContent = FRUITS[nextFruit].emoji;
}

function randomDropLevel() {
  // 官方规则：只会投放最小的五种水果（樱桃到柿子）
  const pool = [0, 0, 0, 1, 1, 1, 2, 2, 3, 4];
  return pool[Math.floor(Math.random() * pool.length)];
}

function clampDropX(x, r) {
  return Math.max(LEFT + r + 2, Math.min(RIGHT - r - 2, x));
}

function makeFruit(level, x, y, vx = 0, vy = 0, age = 0) {
  const info = FRUITS[level];
  return {
    level,
    x,
    y,
    vx,
    vy,
    r: info.r,
    emoji: info.emoji,
    color: info.color,
    light: info.light,
    dark: info.dark,
    age,
    over: 0,
    pop: 0,
  };
}

function newGame(autoStart = true) {
  fruits = [];
  sparks = [];
  score = 0;
  cooldown = 0;
  aimX = W / 2;
  aiming = false;
  accumulator = 0;
  lastTime = 0;
  currentFruit = randomDropLevel();
  nextFruit = randomDropLevel();
  state = autoStart ? "playing" : "ready";
  updateHud();

  if (autoStart) {
    overlay.hidden = true;
    beep(520, 0.05, "triangle", 0.03);
  } else {
    overlayTitle.textContent = "水果合成";
    overlayCopy.textContent =
      "投放水果，两个相同的水果碰到一起会合成更大的水果。水果堆过顶部警戒线超过一小会儿就结束了。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

function spawnSparks(x, y, color, count) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = 40 + Math.random() * 150;
    sparks.push({
      x,
      y,
      vx: Math.cos(angle) * power,
      vy: Math.sin(angle) * power - 40,
      life: 0.4 + Math.random() * 0.25,
      max: 0.65,
      size: 2 + Math.random() * 3,
      color,
    });
  }
}

function mergeFruits(i, j) {
  const a = fruits[i];
  const b = fruits[j];
  const maxLevel = FRUITS.length - 1;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const vx = (a.vx + b.vx) / 2;
  const vy = (a.vy + b.vy) / 2;

  fruits.splice(Math.max(i, j), 1);
  fruits.splice(Math.min(i, j), 1);

  let gained;
  if (a.level >= maxLevel) {
    // 两个大西瓜一起消失（双西瓜），得 66 分
    gained = FRUITS[maxLevel].score;
    spawnSparks(mx, my, FRUITS[maxLevel].color, 22);
  } else {
    const nextLevel = a.level + 1;
    const merged = makeFruit(nextLevel, mx, my, vx, vy * 0.4, 0.05);
    merged.pop = 1;
    fruits.push(merged);
    gained = FRUITS[nextLevel].score;
    spawnSparks(mx, my, merged.color, 10);
  }

  score += gained;
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
  updateHud();
  beep(300 + Math.min(a.level, 8) * 55, 0.07, "triangle", 0.04, 460 + a.level * 40);
}

function dropFruit() {
  if (state !== "playing" || cooldown > 0) return;
  const level = currentFruit;
  const r = FRUITS[level].r;
  const x = clampDropX(aimX, r);
  const fruit = makeFruit(level, x, DROP_Y, 0, 30, 0);
  fruits.push(fruit);
  currentFruit = nextFruit;
  nextFruit = randomDropLevel();
  cooldown = 0.4;
  updateHud();
  beep(420, 0.04, "sine", 0.03, 330);
}

/* ---------- 物理 ---------- */
function resolveWalls() {
  for (const fruit of fruits) {
    if (fruit.x - fruit.r < LEFT) {
      fruit.x = LEFT + fruit.r;
      if (fruit.vx < 0) fruit.vx *= -0.15;
    }
    if (fruit.x + fruit.r > RIGHT) {
      fruit.x = RIGHT - fruit.r;
      if (fruit.vx > 0) fruit.vx *= -0.15;
    }
    if (fruit.y + fruit.r > BOTTOM) {
      fruit.y = BOTTOM - fruit.r;
      if (fruit.vy > 0) {
        fruit.vy *= -0.1;
        if (Math.abs(fruit.vy) < 18) fruit.vy = 0;
      }
      fruit.vx *= 0.9;
    }
    if (fruit.y - fruit.r < 4 && fruit.vy < 0) {
      fruit.y = 4 + fruit.r;
      fruit.vy = 0;
    }
  }
}

function collidePass() {
  for (let i = 0; i < fruits.length; i += 1) {
    const a = fruits[i];
    for (let j = i + 1; j < fruits.length; j += 1) {
      const b = fruits[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDistance = a.r + b.r;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= minDistance * minDistance) continue;

      if (a.level === b.level && a.age > 0.045 && b.age > 0.045) {
        mergeFruits(i, j);
        return true;
      }

      const distance = Math.sqrt(distanceSq) || 0.01;
      const nx = dx / distance;
      const ny = dy / distance;
      const overlap = minDistance - distance;
      const massA = a.r * a.r;
      const massB = b.r * b.r;
      const total = massA + massB;
      const correction = overlap * 0.8;

      a.x -= nx * correction * (massB / total);
      a.y -= ny * correction * (massB / total);
      b.x += nx * correction * (massA / total);
      b.y += ny * correction * (massA / total);

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const impulse = -(1 + 0.05) * vn / (1 / massA + 1 / massB);
        a.vx -= (impulse * nx) / massA;
        a.vy -= (impulse * ny) / massA;
        b.vx += (impulse * nx) / massB;
        b.vy += (impulse * ny) / massB;
      }
    }
  }
  return false;
}

function physicsStep(dt) {
  cooldown = Math.max(0, cooldown - dt);

  for (const fruit of fruits) {
    fruit.age += dt;
    fruit.pop = Math.max(0, fruit.pop - dt * 6);
    fruit.vy += GRAVITY * dt;
    fruit.x += fruit.vx * dt;
    fruit.y += fruit.vy * dt;
    fruit.vx *= 0.9985;
  }

  resolveWalls();

  let mergeGuard = 0;
  let separationPasses = 0;
  while (separationPasses < 3) {
    const merged = collidePass();
    if (merged) {
      mergeGuard += 1;
      separationPasses = 0;
      resolveWalls();
      if (mergeGuard > 20) break;
    } else {
      resolveWalls();
      separationPasses += 1;
    }
  }

  for (let i = sparks.length - 1; i >= 0; i -= 1) {
    const spark = sparks[i];
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.vy += 300 * dt;
    spark.life -= dt;
    if (spark.life <= 0) sparks.splice(i, 1);
  }

  for (const fruit of fruits) {
    if (fruit.age > 1.0 && fruit.y - fruit.r < DANGER_Y) {
      fruit.over += dt;
      if (fruit.over > 1.5) {
        gameOver();
        return;
      }
    } else {
      fruit.over = Math.max(0, fruit.over - dt * 3);
    }
  }
}

function gameOver() {
  if (state !== "playing") return;
  state = "over";
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
  updateHud();
  overlayTitle.textContent = "游戏结束";
  overlayCopy.textContent = `本局得分 ${score} · 最高分 ${best}\n点击“再来一局”重新挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(260, 0.16, "sawtooth", 0.05, 100);
  setTimeout(() => beep(180, 0.24, "sawtooth", 0.045, 80), 120);
}

/* ---------- 渲染 ---------- */
function drawFruit(fruit, alpha = 1, radiusScale = 1) {
  const r = fruit.r * radiusScale;
  const cx = fruit.x;
  const cy = fruit.y;

  ctx.save();
  ctx.globalAlpha = alpha;

  const gradient = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.12, cx, cy, r);
  gradient.addColorStop(0, fruit.light);
  gradient.addColorStop(0.55, fruit.color);
  gradient.addColorStop(1, fruit.dark);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.lineWidth = Math.max(1, r * 0.05);
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.32, cy - r * 0.42, r * 0.24, r * 0.14, -0.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `${Math.round(r * 1.45)}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(fruit.emoji, cx, cy + r * 0.04);

  if (fruit.over > 0.1) {
    ctx.strokeStyle = `rgba(241, 116, 95, ${0.45 + 0.4 * Math.sin(frameTime / 90)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function draw() {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#fdf7ea");
  bg.addColorStop(1, "#f3e9d2");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 容器内部
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(LEFT, WALL_TOP, RIGHT - LEFT, BOTTOM - WALL_TOP);

  // 警戒线
  ctx.save();
  ctx.strokeStyle = "rgba(241, 116, 95, 0.85)";
  ctx.lineWidth = 2;
  ctx.setLineDash([9, 8]);
  ctx.beginPath();
  ctx.moveTo(LEFT, DANGER_Y);
  ctx.lineTo(RIGHT, DANGER_Y);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "rgba(241, 116, 95, 0.9)";
  ctx.font = '700 11px Manrope, "Noto Sans SC", sans-serif';
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText("警戒线", RIGHT - 6, DANGER_Y - 4);

  // 容器边框
  ctx.strokeStyle = "#0e6b62";
  ctx.lineWidth = 8;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(LEFT, WALL_TOP - 4);
  ctx.lineTo(LEFT, BOTTOM);
  ctx.lineTo(RIGHT, BOTTOM);
  ctx.lineTo(RIGHT, WALL_TOP - 4);
  ctx.stroke();

  // 瞄准中的水果
  if (state === "playing" && cooldown <= 0) {
    const info = FRUITS[currentFruit];
    const ax = clampDropX(aimX, info.r);
    ctx.save();
    ctx.strokeStyle = "rgba(14, 107, 98, 0.35)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(ax, DROP_Y + info.r + 4);
    ctx.lineTo(ax, BOTTOM - 4);
    ctx.stroke();
    ctx.restore();
    drawFruit(makeFruit(currentFruit, ax, DROP_Y), 0.92);
  }

  // 已投放的水果
  for (const fruit of fruits) {
    drawFruit(fruit, 1, 1 + fruit.pop * 0.08);
  }

  // 粒子
  for (const spark of sparks) {
    ctx.globalAlpha = Math.max(0, spark.life / spark.max);
    ctx.fillStyle = spark.color;
    ctx.fillRect(spark.x, spark.y, spark.size, spark.size);
  }
  ctx.globalAlpha = 1;
}

/* ---------- 主循环 ---------- */
const STEP = 1 / 120;

function loop(now) {
  if (!lastTime) lastTime = now;
  let delta = (now - lastTime) / 1000;
  lastTime = now;
  if (delta > 0.05) delta = 0.05;
  frameTime += delta * 1000;

  if (state === "playing") {
    accumulator += delta;
    let guard = 0;
    while (accumulator >= STEP && state === "playing" && guard < 16) {
      physicsStep(STEP);
      accumulator -= STEP;
      guard += 1;
    }
  }

  draw();
  requestAnimationFrame(loop);
}

/* ---------- 输入 ---------- */
function pointerToLogicalX(event) {
  const rect = canvas.getBoundingClientRect();
  return ((event.clientX - rect.left) / rect.width) * W;
}

function updateAim(event) {
  const x = pointerToLogicalX(event);
  const r = FRUITS[currentFruit].r;
  aimX = clampDropX(x, r);
}

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (state !== "playing") return;
  aiming = true;
  updateAim(event);
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch (error) {
    /* 忽略 */
  }
});

canvas.addEventListener("pointermove", (event) => {
  if (state !== "playing") return;
  updateAim(event);
});

canvas.addEventListener("pointerup", (event) => {
  if (state !== "playing") return;
  updateAim(event);
  if (aiming) {
    aiming = false;
    dropFruit();
  }
});

canvas.addEventListener("pointercancel", () => {
  aiming = false;
});

document.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    if (state !== "playing") return;
    event.preventDefault();
    const r = FRUITS[currentFruit].r;
    aimX = clampDropX(aimX + (event.key === "ArrowLeft" ? -16 : 16), r);
    return;
  }
  if (event.key === " " || event.key === "ArrowDown") {
    event.preventDefault();
    if (state === "playing") dropFruit();
    else newGame(true);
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

setupCanvas();
newGame(false);
requestAnimationFrame(loop);
