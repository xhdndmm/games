const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;

const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const livesEl = document.querySelector("#lives");
const levelEl = document.querySelector("#level");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");

const BEST_KEY = "playground-breakout-best";
const BRICK_COLORS = ["#f1745f", "#f7c84b", "#d8f45c", "#5fc4b4", "#8fd0ff", "#d8a0f0"];
const KEY_LEFT = ["ArrowLeft", "a", "A"];
const KEY_RIGHT = ["ArrowRight", "d", "D"];

let best = Number(localStorage.getItem(BEST_KEY)) || 0;
bestEl.textContent = best;

const paddle = { w: 96, h: 12, x: W / 2 - 48, y: H - 32, speed: 470 };
const ball = { x: W / 2, y: 0, r: 7, vx: 0, vy: 0, speed: 340 };

let bricks = [];
let particles = [];
let score = 0;
let lives = 3;
let level = 1;
let state = "ready"; // ready / playing / over
let pressed = new Set();
let overlayAction = () => {};

function setScore(next) {
  score = next;
  scoreEl.textContent = score;
  if (score > best) {
    best = score;
    bestEl.textContent = best;
    localStorage.setItem(BEST_KEY, String(best));
  }
}

function updateHud() {
  livesEl.textContent = "♥".repeat(Math.max(lives, 0)) + "♡".repeat(Math.max(3 - lives, 0));
  levelEl.textContent = level;
}

function buildBricks() {
  bricks = [];
  const cols = 9;
  const rows = Math.min(4 + level, 8);
  const gap = 6;
  const offsetLeft = 14;
  const offsetTop = 52;
  const brickW = (W - offsetLeft * 2 - gap * (cols - 1)) / cols;
  const brickH = 19;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      bricks.push({
        x: offsetLeft + c * (brickW + gap),
        y: offsetTop + r * (brickH + gap),
        w: brickW,
        h: brickH,
        color: BRICK_COLORS[r % BRICK_COLORS.length],
      });
    }
  }
}

function resetBall() {
  paddle.x = W / 2 - paddle.w / 2;
  ball.x = W / 2;
  ball.y = paddle.y - ball.r - 2;
  ball.vx = 0;
  ball.vy = 0;
  state = "ready";
}

function launchBall() {
  if (state !== "ready") return;
  ball.speed = 330 + (level - 1) * 26;
  const angle = (Math.random() * 0.5 - 0.25) - Math.PI / 2;
  ball.vx = Math.cos(angle) * ball.speed;
  ball.vy = Math.sin(angle) * ball.speed;
  state = "playing";
}

function newGame() {
  setScore(0);
  lives = 3;
  level = 1;
  particles = [];
  buildBricks();
  updateHud();
  resetBall();
  overlay.hidden = true;
  launchBall();
}

function showOverlay(title, copy, buttonText, action) {
  overlayTitle.textContent = title;
  overlayCopy.textContent = copy;
  startButton.textContent = buttonText;
  overlayAction = action;
  overlay.hidden = false;
}

function nextLevel() {
  level += 1;
  updateHud();
  buildBricks();
  resetBall();
  showOverlay(`第 ${level} 关`, "砖块变多了，球速也更快了一点。", "继续", () => {
    overlay.hidden = true;
    launchBall();
  });
}

function gameOver() {
  state = "over";
  showOverlay("球掉了", `本局得分 ${score}，最高分 ${best}。`, "再来一局", newGame);
}

function spawnParticles(brick) {
  const colors = [brick.color, "#ffffff", "#d8f45c"];
  for (let i = 0; i < 10; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = 40 + Math.random() * 170;
    particles.push({
      x: brick.x + brick.w / 2,
      y: brick.y + brick.h / 2,
      vx: Math.cos(angle) * power,
      vy: Math.sin(angle) * power,
      life: 1,
      size: 2 + Math.random() * 3,
      color: colors[Math.floor(Math.random() * colors.length)],
    });
  }
}

function circleHitsRect(cx, cy, r, rect) {
  const nearestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const nearestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= r * r;
}

function bounceOffRect(rect) {
  const centerX = rect.x + rect.w / 2;
  const centerY = rect.y + rect.h / 2;
  const overlapX = rect.w / 2 + ball.r - Math.abs(ball.x - centerX);
  const overlapY = rect.h / 2 + ball.r - Math.abs(ball.y - centerY);

  if (overlapX < overlapY) {
    ball.vx *= -1;
    ball.x += ball.x < centerX ? -overlapX : overlapX;
  } else {
    ball.vy *= -1;
    ball.y += ball.y < centerY ? -overlapY : overlapY;
  }
}

function stepPhysics(dt) {
  // 挡板键盘移动
  if (pressed.has("left")) paddle.x -= paddle.speed * dt;
  if (pressed.has("right")) paddle.x += paddle.speed * dt;
  paddle.x = Math.max(8, Math.min(W - paddle.w - 8, paddle.x));

  if (state === "ready") {
    ball.x = paddle.x + paddle.w / 2;
    ball.y = paddle.y - ball.r - 2;
    return;
  }

  if (state !== "playing") return;

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // 墙壁
  if (ball.x - ball.r < 6) {
    ball.x = 6 + ball.r;
    ball.vx = Math.abs(ball.vx);
  } else if (ball.x + ball.r > W - 6) {
    ball.x = W - 6 - ball.r;
    ball.vx = -Math.abs(ball.vx);
  }
  if (ball.y - ball.r < 6) {
    ball.y = 6 + ball.r;
    ball.vy = Math.abs(ball.vy);
  }

  // 挡板
  if (ball.vy > 0 && circleHitsRect(ball.x, ball.y, ball.r, paddle)) {
    ball.y = paddle.y - ball.r;
    const hit = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
    const clamped = Math.max(-1, Math.min(1, hit));
    const angle = clamped * 1.05; // 最大约 60 度
    const speed = Math.min(Math.hypot(ball.vx, ball.vy) * 1.01, 720);
    ball.vx = Math.sin(angle) * speed;
    ball.vy = -Math.cos(angle) * speed;
  }

  // 砖块
  for (let i = bricks.length - 1; i >= 0; i -= 1) {
    const brick = bricks[i];
    if (!circleHitsRect(ball.x, ball.y, ball.r, brick)) continue;
    bricks.splice(i, 1);
    bounceOffRect(brick);
    spawnParticles(brick);
    setScore(score + 10 * level);
    break;
  }

  // 掉落
  if (ball.y - ball.r > H) {
    lives -= 1;
    updateHud();
    if (lives <= 0) {
      gameOver();
    } else {
      resetBall();
    }
    return;
  }

  // 过关
  if (!bricks.length && state === "playing") {
    setScore(score + 50 * level);
    nextLevel();
  }
}

function updateParticles(dt) {
  particles.forEach((p) => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
    p.life -= dt * 1.5;
  });
  particles = particles.filter((p) => p.life > 0);
}

function roundRect(x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw() {
  ctx.clearRect(0, 0, W, H);

  // 背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1c2a25");
  bg.addColorStop(1, "#121b17");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(255, 255, 255, 0.035)";
  for (let y = 20; y < H; y += 36) {
    for (let x = 20; x < W; x += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 砖块
  bricks.forEach((brick) => {
    ctx.fillStyle = brick.color;
    roundRect(brick.x, brick.y, brick.w, brick.h, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
    roundRect(brick.x + 3, brick.y + 3, brick.w - 6, 4, 2);
    ctx.fill();
  });

  // 挡板
  const paddleGradient = ctx.createLinearGradient(paddle.x, 0, paddle.x + paddle.w, 0);
  paddleGradient.addColorStop(0, "#d8f45c");
  paddleGradient.addColorStop(1, "#a8da35");
  ctx.fillStyle = paddleGradient;
  roundRect(paddle.x, paddle.y, paddle.w, paddle.h, 6);
  ctx.fill();

  // 小球
  ctx.save();
  ctx.shadowColor = "rgba(241, 116, 95, 0.9)";
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 粒子
  particles.forEach((p) => {
    ctx.globalAlpha = Math.max(p.life, 0);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  });
  ctx.globalAlpha = 1;

  if (state === "ready") {
    ctx.fillStyle = "#d8f45c";
    ctx.font = "700 22px Manrope, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("点击画面或按空格发射", W / 2, paddle.y - 46);
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.font = "500 14px Manrope, sans-serif";
    ctx.fillText("移动鼠标或使用 ← → 控制挡板", W / 2, paddle.y - 24);
  }
}

let lastTime = 0;
let accumulator = 0;
const STEP = 1 / 120;

function frame(now) {
  requestAnimationFrame(frame);
  if (!lastTime) lastTime = now;
  let delta = (now - lastTime) / 1000;
  lastTime = now;
  if (delta > 0.1) delta = 0.1;

  if (state === "playing" || state === "ready") {
    accumulator += delta;
    while (accumulator >= STEP) {
      stepPhysics(STEP);
      accumulator -= STEP;
      if (state === "over") break;
    }
  } else {
    accumulator = 0;
  }

  updateParticles(delta);
  draw();
}

// 输入
document.addEventListener("keydown", (event) => {
  if (KEY_LEFT.includes(event.key)) {
    pressed.add("left");
    event.preventDefault();
  }
  if (KEY_RIGHT.includes(event.key)) {
    pressed.add("right");
    event.preventDefault();
  }
  if (event.key === " " || event.key === "Enter") {
    if (state === "ready" && overlay.hidden) {
      event.preventDefault();
      launchBall();
    }
  }
});

document.addEventListener("keyup", (event) => {
  if (KEY_LEFT.includes(event.key)) pressed.delete("left");
  if (KEY_RIGHT.includes(event.key)) pressed.delete("right");
});

function pointerToPaddle(clientX) {
  const rect = canvas.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * W;
  paddle.x = Math.max(8, Math.min(W - paddle.w - 8, x - paddle.w / 2));
}

canvas.addEventListener("mousemove", (event) => {
  if (event.pointerType === "touch") return;
  pointerToPaddle(event.clientX);
});

canvas.addEventListener("touchmove", (event) => {
  pointerToPaddle(event.touches[0].clientX);
  event.preventDefault();
}, { passive: false });

canvas.addEventListener("touchstart", (event) => {
  pointerToPaddle(event.touches[0].clientX);
}, { passive: true });

canvas.addEventListener("click", () => {
  if (state === "ready" && overlay.hidden) launchBall();
});

startButton.addEventListener("click", () => overlayAction());
restartButton.addEventListener("click", newGame);

// 初始化
buildBricks();
updateHud();
resetBall();
showOverlay("准备好了吗？", "移动挡板接住小球，击碎全部砖块即可过关。", "开始游戏", newGame);
requestAnimationFrame(frame);
