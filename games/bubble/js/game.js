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
const remainingEl = document.querySelector("#remaining");
const soundButton = document.querySelector("#sound");

const R = 15;
const D = 30;
const COLS = 11;
const ROW_H = Math.sqrt(3) * R;
const TOP = 64;
const LEFT = (W - (2 * R * COLS + R)) / 2;
const WALL_L = 16;
const WALL_R = W - 16;
const DANGER_Y = 466;
const SNAP_ROWS = 18;
const SHOOTER_X = W / 2;
const SHOOTER_Y = 552;
const AIM_MAX = 1.35;
const FLIGHT_SPEED = 780;
const INITIAL_ROWS = 5;
const BEST_KEY = "playground-bubble-best";

const COLORS = [
  { base: "#f1745f", light: "#ffb6a6", dark: "#b63e2c" },
  { base: "#f7c84b", light: "#ffe7a1", dark: "#b88b16" },
  { base: "#49b5a5", light: "#9be6da", dark: "#1e7a6d" },
  { base: "#7b8ff2", light: "#bcc7ff", dark: "#4a5cc0" },
  { base: "#e988c0", light: "#f9c4e4", dark: "#b2548d" },
];

let grid = [];
let flying = null;
let currentColor = 0;
let nextColor = 1;
let aimAngle = 0;
let aiming = false;
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let remaining = 0;
let particles = [];
let state = "ready"; // ready / playing / over
let soundOn = true;
let flash = 0;
let lastTime = 0;
let accumulator = 0;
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

/* ---------- 网格 ---------- */
function cellCenter(row, col) {
  const offset = row % 2 === 1 ? R : 0;
  return {
    x: LEFT + R + offset + col * 2 * R,
    y: TOP + row * ROW_H,
  };
}

function neighbors(row, col) {
  const result = [];
  const deltas = row % 2 === 0
    ? [[-1, -1], [-1, 0], [1, -1], [1, 0]]
    : [[-1, 0], [-1, 1], [1, 0], [1, 1]];
  for (const [dr, dc] of deltas) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < SNAP_ROWS && nc >= 0 && nc < COLS) result.push([nr, nc]);
  }
  if (col > 0) result.push([row, col - 1]);
  if (col < COLS - 1) result.push([row, col + 1]);
  return result;
}

function presentColors() {
  const set = new Set();
  for (let r = 0; r < SNAP_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (grid[r][c] != null) set.add(grid[r][c]);
    }
  }
  return [...set];
}

function pickColor() {
  const colors = presentColors();
  if (!colors.length) return Math.floor(Math.random() * COLORS.length);
  return colors[Math.floor(Math.random() * colors.length)];
}

function countRemaining() {
  let count = 0;
  for (let r = 0; r < SNAP_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (grid[r][c] != null) count += 1;
    }
  }
  return count;
}

function anyTooLow() {
  for (let r = 0; r < SNAP_ROWS; r += 1) {
    const y = TOP + r * ROW_H;
    if (y + R <= DANGER_Y) continue;
    for (let c = 0; c < COLS; c += 1) {
      if (grid[r][c] != null) return true;
    }
  }
  return false;
}

function updateHud() {
  scoreEl.textContent = score;
  bestEl.textContent = best;
  remainingEl.textContent = remaining;
}

function updateBest() {
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
}

function newGame(autoStart = true) {
  grid = Array.from({ length: SNAP_ROWS }, () => new Array(COLS).fill(null));
  for (let r = 0; r < INITIAL_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      grid[r][c] = Math.floor(Math.random() * COLORS.length);
    }
  }
  flying = null;
  particles = [];
  score = 0;
  aimAngle = 0;
  aiming = false;
  flash = 0;
  accumulator = 0;
  lastTime = 0;
  currentColor = pickColor();
  nextColor = pickColor();
  remaining = countRemaining();
  updateHud();

  if (autoStart) {
    state = "playing";
    overlay.hidden = true;
    beep(520, 0.05, "triangle", 0.03);
  } else {
    state = "ready";
    overlayTitle.textContent = "泡泡龙";
    overlayCopy.textContent =
      "瞄准并发射彩色泡泡，三个及以上同色泡泡连在一起就会消除；消除后悬空的泡泡会掉落。别让泡泡越过下方警戒线。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

/* ---------- 发射与碰撞 ---------- */
function shoot() {
  if (state !== "playing" || flying) return;
  flying = {
    x: SHOOTER_X,
    y: SHOOTER_Y,
    vx: Math.sin(aimAngle) * FLIGHT_SPEED,
    vy: -Math.cos(aimAngle) * FLIGHT_SPEED,
    color: currentColor,
  };
  currentColor = nextColor;
  nextColor = pickColor();
  beep(500, 0.05, "square", 0.03, 760);
}

function spawnParticles(x, y, colorIndex, count) {
  const info = COLORS[colorIndex] || COLORS[0];
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = 40 + Math.random() * 170;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * power,
      vy: Math.sin(angle) * power - 30,
      life: 0.4 + Math.random() * 0.3,
      max: 0.7,
      size: 2 + Math.random() * 3,
      color: info.light,
    });
  }
}

function findCluster(row, col, color) {
  const cluster = [];
  const seen = new Set([`${row},${col}`]);
  const stack = [[row, col]];
  while (stack.length) {
    const [r, c] = stack.pop();
    cluster.push([r, c]);
    for (const [nr, nc] of neighbors(r, c)) {
      if (grid[nr][nc] !== color) continue;
      const key = `${nr},${nc}`;
      if (seen.has(key)) continue;
      seen.add(key);
      stack.push([nr, nc]);
    }
  }
  return cluster;
}

function popCells(cells) {
  for (const [r, c] of cells) {
    const color = grid[r][c];
    const { x, y } = cellCenter(r, c);
    grid[r][c] = null;
    if (color != null) spawnParticles(x, y, color, 8);
  }
  score += cells.length * 10 + (cells.length >= 5 ? 20 : 0);
  updateBest();
  beep(560 + Math.min(cells.length, 8) * 45, 0.08, "triangle", 0.045, 880);
}

function removeFloating() {
  const reachable = new Set();
  const stack = [];
  for (let c = 0; c < COLS; c += 1) {
    if (grid[0][c] != null) {
      reachable.add(`0,${c}`);
      stack.push([0, c]);
    }
  }
  while (stack.length) {
    const [r, c] = stack.pop();
    for (const [nr, nc] of neighbors(r, c)) {
      if (grid[nr][nc] == null) continue;
      const key = `${nr},${nc}`;
      if (reachable.has(key)) continue;
      reachable.add(key);
      stack.push([nr, nc]);
    }
  }

  let dropped = 0;
  for (let r = 0; r < SNAP_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (grid[r][c] == null) continue;
      if (reachable.has(`${r},${c}`)) continue;
      const color = grid[r][c];
      const { x, y } = cellCenter(r, c);
      grid[r][c] = null;
      dropped += 1;
      spawnParticles(x, y, color, 6);
    }
  }
  if (dropped > 0) {
    score += dropped * 20;
    updateBest();
    beep(740, 0.09, "triangle", 0.04, 520);
  }
  return dropped;
}

function snapFlying() {
  const color = flying.color;
  let bestCell = null;
  let bestDistance = Infinity;

  for (let r = 0; r < SNAP_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (grid[r][c] != null) continue;
      const attached = r === 0 || neighbors(r, c).some(([nr, nc]) => grid[nr][nc] != null);
      if (!attached) continue;
      const { x, y } = cellCenter(r, c);
      const distance = (x - flying.x) ** 2 + (y - flying.y) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestCell = { r, c };
      }
    }
  }

  flying = null;
  if (!bestCell) {
    gameOver("泡泡堆满了");
    return;
  }

  grid[bestCell.r][bestCell.c] = color;
  beep(360, 0.04, "sine", 0.03);

  const cluster = findCluster(bestCell.r, bestCell.c, color);
  if (cluster.length >= 3) {
    popCells(cluster);
    removeFloating();
  }

  // 棋盘上已不存在的颜色不再出现在待发射队列里，避免出现永远无法配对的颜色
  const colorsOnBoard = presentColors();
  if (colorsOnBoard.length) {
    if (!colorsOnBoard.includes(currentColor)) {
      currentColor = colorsOnBoard[Math.floor(Math.random() * colorsOnBoard.length)];
    }
    if (!colorsOnBoard.includes(nextColor)) {
      nextColor = colorsOnBoard[Math.floor(Math.random() * colorsOnBoard.length)];
    }
  }

  remaining = countRemaining();
  updateHud();

  if (remaining === 0) {
    win();
    return;
  }
  if (anyTooLow()) {
    gameOver("泡泡越过警戒线了");
  }
}

function win() {
  state = "over";
  updateBest();
  updateHud();
  overlayTitle.textContent = "全部消除！";
  overlayCopy.textContent = `太厉害了，清空了整个棋盘！\n最终得分 ${score} · 最高分 ${best}`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  [523, 659, 784, 1046].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.04), index * 90);
  });
}

function gameOver(reason) {
  state = "over";
  flash = 1;
  updateBest();
  updateHud();
  overlayTitle.textContent = reason;
  overlayCopy.textContent = `最终得分 ${score} · 最高分 ${best}\n点击“再来一局”重新挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(240, 0.16, "sawtooth", 0.05, 90);
  setTimeout(() => beep(160, 0.22, "sawtooth", 0.045, 70), 110);
}

/* ---------- 主循环 ---------- */
function step(dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const particle = particles[i];
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 480 * dt;
    particle.life -= dt;
    if (particle.life <= 0) particles.splice(i, 1);
  }

  if (state !== "playing" || !flying) return;

  flying.x += flying.vx * dt;
  flying.y += flying.vy * dt;

  if (flying.x - R < WALL_L) {
    flying.x = WALL_L + R;
    flying.vx = Math.abs(flying.vx);
  } else if (flying.x + R > WALL_R) {
    flying.x = WALL_R - R;
    flying.vx = -Math.abs(flying.vx);
  }

  if (flying.y - R <= TOP) {
    snapFlying();
    return;
  }

  const hitDistance = 2 * R - 2;
  const hitDistanceSq = hitDistance * hitDistance;
  for (let r = 0; r < SNAP_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (grid[r][c] == null) continue;
      const { x, y } = cellCenter(r, c);
      const dx = x - flying.x;
      const dy = y - flying.y;
      if (dx * dx + dy * dy < hitDistanceSq) {
        snapFlying();
        return;
      }
    }
  }
}

function loop(now) {
  if (!lastTime) lastTime = now;
  let delta = (now - lastTime) / 1000;
  lastTime = now;
  if (delta > 0.05) delta = 0.05;
  frameTime += delta * 1000;

  if (state === "playing") {
    accumulator += delta;
    let guard = 0;
    while (accumulator >= 1 / 120 && guard < 14) {
      step(1 / 120);
      accumulator -= 1 / 120;
      guard += 1;
    }
  } else {
    step(delta);
  }

  draw();
  requestAnimationFrame(loop);
}

/* ---------- 渲染 ---------- */
function drawBubble(x, y, colorIndex, radius = R, alpha = 1) {
  const info = COLORS[colorIndex] || COLORS[0];
  ctx.save();
  ctx.globalAlpha = alpha;

  const gradient = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.4, radius * 0.1, x, y, radius);
  gradient.addColorStop(0, info.light);
  gradient.addColorStop(0.55, info.base);
  gradient.addColorStop(1, info.dark);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.beginPath();
  ctx.ellipse(x - radius * 0.34, y - radius * 0.4, radius * 0.24, radius * 0.14, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function computeAimDots() {
  const dots = [];
  let x = SHOOTER_X;
  let y = SHOOTER_Y;
  let vx = Math.sin(aimAngle);
  let vy = -Math.cos(aimAngle);
  const stepLength = 6;
  let travelled = 0;
  let guard = 0;

  while (travelled < 620 && guard < 130) {
    guard += 1;
    x += vx * stepLength;
    y += vy * stepLength;
    travelled += stepLength;

    if (x - R < WALL_L) {
      x = WALL_L + R;
      vx = Math.abs(vx);
    } else if (x + R > WALL_R) {
      x = WALL_R - R;
      vx = -Math.abs(vx);
    }
    if (y - R <= TOP) break;

    let hit = false;
    for (let r = 0; r < SNAP_ROWS && !hit; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        if (grid[r][c] == null) continue;
        const center = cellCenter(r, c);
        const dx = center.x - x;
        const dy = center.y - y;
        if (dx * dx + dy * dy < (2 * R - 3) ** 2) {
          hit = true;
          break;
        }
      }
    }
    if (hit) break;
    if (Math.floor(travelled / stepLength) % 3 === 0) dots.push([x, y]);
  }
  return dots;
}

function draw() {
  // 背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0c1d19");
  bg.addColorStop(1, "#17352d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 顶部装饰条
  ctx.fillStyle = "rgba(247, 248, 243, 0.05)";
  ctx.fillRect(0, 0, W, TOP - 12);

  // 左右墙
  ctx.fillStyle = "rgba(247, 248, 243, 0.08)";
  ctx.fillRect(WALL_L - 4, TOP - 12, 4, H - TOP);
  ctx.fillRect(WALL_R, TOP - 12, 4, H - TOP);

  // 警戒线
  ctx.save();
  ctx.strokeStyle = "rgba(241, 116, 95, 0.8)";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(WALL_L, DANGER_Y);
  ctx.lineTo(WALL_R, DANGER_Y);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "rgba(241, 116, 95, 0.85)";
  ctx.font = '700 11px Manrope, "Noto Sans SC", sans-serif';
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText("警戒线", WALL_R - 4, DANGER_Y - 4);

  // 瞄准虚点
  if (state === "playing" && !flying) {
    const dots = computeAimDots();
    ctx.fillStyle = "rgba(216, 244, 92, 0.5)";
    for (const [dx, dy] of dots) {
      ctx.beginPath();
      ctx.arc(dx, dy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 网格泡泡
  for (let r = 0; r < SNAP_ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const color = grid[r][c];
      if (color == null) continue;
      const { x, y } = cellCenter(r, c);
      drawBubble(x, y, color);
    }
  }

  // 飞行中的泡泡
  if (flying) drawBubble(flying.x, flying.y, flying.color);

  // 发射器底座
  ctx.save();
  ctx.fillStyle = "#12261f";
  ctx.strokeStyle = "rgba(216, 244, 92, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(SHOOTER_X, SHOOTER_Y, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 当前泡泡
  drawBubble(SHOOTER_X, SHOOTER_Y, currentColor);

  // 指向箭头
  const ax = SHOOTER_X + Math.sin(aimAngle) * 34;
  const ay = SHOOTER_Y - Math.cos(aimAngle) * 34;
  ctx.strokeStyle = "rgba(216, 244, 92, 0.75)";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(SHOOTER_X + Math.sin(aimAngle) * 25, SHOOTER_Y - Math.cos(aimAngle) * 25);
  ctx.lineTo(ax, ay);
  ctx.stroke();

  // 下一个预览
  drawBubble(52, SHOOTER_Y, nextColor, 11);
  ctx.fillStyle = "rgba(247, 248, 243, 0.55)";
  ctx.font = '600 10px Manrope, "Noto Sans SC", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("下一个", 52, SHOOTER_Y - 24);

  // 粒子
  for (const particle of particles) {
    ctx.globalAlpha = Math.max(0, particle.life / particle.max);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
  }
  ctx.globalAlpha = 1;

  // 爆炸闪光
  if (flash > 0) {
    ctx.fillStyle = `rgba(241, 116, 95, ${flash * 0.45})`;
    ctx.fillRect(0, 0, W, H);
    flash = Math.max(0, flash - 0.06);
  }
}

/* ---------- 输入 ---------- */
function updateAimFromEvent(event) {
  const rect = canvas.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / rect.width) * W;
  const py = ((event.clientY - rect.top) / rect.height) * H;
  const dx = px - SHOOTER_X;
  const dy = py - SHOOTER_Y;
  const angle = Math.atan2(dx, -dy);
  aimAngle = Math.max(-AIM_MAX, Math.min(AIM_MAX, angle));
}

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (state !== "playing") return;
  aiming = true;
  updateAimFromEvent(event);
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch (error) {
    /* 忽略 */
  }
});

canvas.addEventListener("pointermove", (event) => {
  if (state !== "playing") return;
  updateAimFromEvent(event);
});

canvas.addEventListener("pointerup", (event) => {
  if (state !== "playing") return;
  updateAimFromEvent(event);
  if (aiming) {
    aiming = false;
    shoot();
  }
});

canvas.addEventListener("pointercancel", () => {
  aiming = false;
});

document.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    if (state !== "playing") return;
    event.preventDefault();
    aimAngle = Math.max(-AIM_MAX, Math.min(AIM_MAX, aimAngle + (event.key === "ArrowLeft" ? -0.07 : 0.07)));
    return;
  }
  if (event.key === " " || event.key === "ArrowUp") {
    event.preventDefault();
    if (state === "playing") shoot();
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
