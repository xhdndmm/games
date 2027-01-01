const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = 480;
const H = 620;

const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const waveEl = document.querySelector("#wave");
const livesEl = document.querySelector("#lives");
const padLeft = document.querySelector("#pad-left");
const padRight = document.querySelector("#pad-right");
const padFire = document.querySelector("#pad-fire");

const COLS = 8;
const ROWS = 5;
const CELL_W = 42;
const CELL_H = 32;
const INV_W = 28;
const INV_H = 20;
const BASE_X = (W - COLS * CELL_W) / 2;
const START_Y = 74;
const STEP_X = 10;
const DROP_Y = 16;
const PLAYER_Y = H - 58;
const PLAYER_W = 44;
const PLAYER_H = 18;
const PLAYER_SPEED = 270;
const BUNKER_Y = H - 148;
const BUNKER_COLS = 6;
const BUNKER_ROWS = 4;
const BLOCK = 8;
const BEST_KEY = "playground-invaders-best";

const SPRITES = [
  [
    "00011111000",
    "00111111100",
    "01111111110",
    "11011111011",
    "11111111111",
    "00110001100",
    "01000000010",
    "10000000001",
  ],
  [
    "00100000100",
    "00010001000",
    "00111111100",
    "01101110110",
    "11111111111",
    "10111111101",
    "10100000101",
    "00011011000",
  ],
  [
    "00111111100",
    "01111111110",
    "11011111011",
    "11111111111",
    "01111111110",
    "00110001100",
    "01100000110",
    "11000000011",
  ],
];
const ROW_COLORS = ["#ff8a74", "#ffd35c", "#8ef0c8"];

let invaders = [];
let formationX = BASE_X;
let formationY = START_Y;
let dirX = 1;
let formationTimer = 0.55;
let enemyTimer = 1.0;
let bullets = [];
let enemyBullets = [];
let particles = [];
let bunkers = [];
let player = { x: W / 2 };
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let wave = 1;
let lives = 3;
let invulnerable = 0;
let fireCooldown = 0;
let flash = 0;
let state = "ready";
let moveLeft = false;
let moveRight = false;
let fireHeld = false;
let soundOn = true;
let elapsed = 0;
let waveStart = 0;
let lastTime = 0;
let accumulator = 0;
let runId = 0;

const stars = Array.from({ length: 64 }, (_, index) => ({
  x: (index * 97.13 + 23) % W,
  y: (index * 51.77 + 11) % H,
  size: index % 5 === 0 ? 2 : 1,
  speed: 5 + (index % 7) * 2.2,
  phase: index * 0.7,
}));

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

/* ---------- 状态与规则 ---------- */
function updateHud() {
  scoreEl.textContent = score;
  bestEl.textContent = best;
  waveEl.textContent = wave;
  livesEl.textContent = lives;
}

function invaderType(row) {
  if (row === 0) return 0;
  return row <= 2 ? 1 : 2;
}

function invaderScore(row) {
  if (row === 0) return 30;
  return row <= 2 ? 20 : 10;
}

function invaderRect(inv) {
  return {
    x: formationX + inv.col * CELL_W + (CELL_W - INV_W) / 2,
    y: formationY + inv.row * CELL_H + (CELL_H - INV_H) / 2,
    w: INV_W,
    h: INV_H,
  };
}

function playerRect() {
  return { x: player.x - PLAYER_W / 2, y: PLAYER_Y - PLAYER_H, w: PLAYER_W, h: PLAYER_H };
}

function aliveInvaders() {
  return invaders.filter((inv) => inv.alive);
}

function createBunkers() {
  bunkers = [];
  const positions = [40, 160, 280, 400];
  positions.forEach((bx) => {
    const blocks = [];
    for (let r = 0; r < BUNKER_ROWS; r += 1) {
      for (let c = 0; c < BUNKER_COLS; c += 1) {
        if (r === BUNKER_ROWS - 1 && (c === 2 || c === 3)) continue;
        blocks.push({ x: bx + c * BLOCK, y: BUNKER_Y + r * BLOCK, alive: true });
      }
    }
    bunkers.push({ x: bx, y: BUNKER_Y, blocks });
  });
}

function spawnWave() {
  invaders = [];
  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      invaders.push({
        col,
        row,
        alive: true,
        type: invaderType(row),
        score: invaderScore(row),
      });
    }
  }
  formationX = BASE_X;
  formationY = START_Y + Math.min(68, (wave - 1) * 17);
  dirX = 1;
  formationTimer = 0.55;
  enemyTimer = 0.95;
  bullets = [];
  enemyBullets = [];
}

function nextWave() {
  wave += 1;
  waveStart = elapsed;
  flash = 0.45;
  spawnWave();
  formationTimer = 0.5;
  enemyTimer = 1.0;
  updateHud();
  beep(700, 0.1, "triangle", 0.045, 980);
  setTimeout(() => beep(980, 0.12, "triangle", 0.045, 1320), 90);
}

function moveInterval() {
  const alive = aliveInvaders().length;
  const ratio = alive / (COLS * ROWS);
  const speedUp = Math.pow(0.9, wave - 1);
  return Math.max(0.055, (0.07 + 0.48 * ratio) * speedUp);
}

function moveFormation() {
  const alive = aliveInvaders();
  if (!alive.length) return;
  let minX = Infinity;
  let maxX = -Infinity;
  alive.forEach((inv) => {
    const rect = invaderRect(inv);
    minX = Math.min(minX, rect.x);
    maxX = Math.max(maxX, rect.x + rect.w);
  });
  const nextMin = minX + dirX * STEP_X;
  const nextMax = maxX + dirX * STEP_X;
  if (nextMin < 12 || nextMax > W - 12) {
    dirX *= -1;
    formationY += DROP_Y;
    beep(120, 0.05, "square", 0.025);
    const bottom = Math.max(
      ...alive.map((inv) => formationY + inv.row * CELL_H + (CELL_H + INV_H) / 2),
    );
    if (bottom >= playerRect().y) gameOver();
  } else {
    formationX += dirX * STEP_X;
  }
  formationTimer += moveInterval();
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function spawnParticles(x, y, color, count = 10) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 130;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.45 + Math.random() * 0.25,
      maxLife: 0.7,
      color,
      size: 2 + Math.random() * 3,
    });
  }
}

function hitBunker(rect) {
  for (const bunker of bunkers) {
    for (const block of bunker.blocks) {
      if (!block.alive) continue;
      if (rectsOverlap(rect, { x: block.x, y: block.y, w: BLOCK, h: BLOCK })) {
        block.alive = false;
        spawnParticles(block.x + BLOCK / 2, block.y + BLOCK / 2, "#6fe08b", 4);
        return true;
      }
    }
  }
  return false;
}

function killInvader(inv) {
  inv.alive = false;
  score += inv.score;
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
  const rect = invaderRect(inv);
  spawnParticles(rect.x + rect.w / 2, rect.y + rect.h / 2, ROW_COLORS[inv.type], 12);
  beep(420 + inv.score * 8, 0.07, "square", 0.035, 180);
  updateHud();
}

function shoot() {
  if (state !== "playing") return false;
  if (bullets.length > 0) return false;
  bullets.push({ x: player.x, y: PLAYER_Y - PLAYER_H - 6, w: 4, h: 14, vy: -470 });
  beep(760, 0.04, "square", 0.025, 1040);
  return true;
}

function enemyShoot() {
  const byColumn = new Map();
  aliveInvaders().forEach((inv) => {
    const current = byColumn.get(inv.col);
    if (!current || inv.row > current.row) byColumn.set(inv.col, inv);
  });
  if (!byColumn.size) return;
  const shooters = [...byColumn.values()];
  const shooter = shooters[Math.floor(Math.random() * shooters.length)];
  const rect = invaderRect(shooter);
  enemyBullets.push({ x: rect.x + rect.w / 2, y: rect.y + rect.h, w: 4, h: 12, vy: 185 });
  beep(210, 0.05, "sawtooth", 0.02);
}

function loseLife() {
  if (invulnerable > 0 || state !== "playing") return;
  lives -= 1;
  invulnerable = 1.6;
  enemyBullets = [];
  spawnParticles(player.x, PLAYER_Y - 8, "#d8f45c", 18);
  beep(240, 0.16, "sawtooth", 0.05, 80);
  updateHud();
  if (lives <= 0) {
    gameOver();
    return;
  }
  player.x = W / 2;
}

function gameOver() {
  if (state !== "playing") return;
  state = "over";
  runId += 1;
  moveLeft = false;
  moveRight = false;
  fireHeld = false;
  if (score > best) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
  updateHud();
  overlayTitle.textContent = "防线失守";
  overlayCopy.textContent = `本次得分 ${score} · 最高分 ${best}\n抵达第 ${wave} 波。点击“再来一局”继续守卫地球。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(220, 0.18, "sawtooth", 0.05, 80);
  setTimeout(() => beep(150, 0.24, "sawtooth", 0.045, 60), 120);
}

function newGame(autoStart = true) {
  runId += 1;
  score = 0;
  wave = 1;
  lives = 3;
  invulnerable = 0;
  fireCooldown = 0;
  flash = 0;
  particles = [];
  player = { x: W / 2 };
  moveLeft = false;
  moveRight = false;
  fireHeld = false;
  elapsed = 0;
  waveStart = 0;
  accumulator = 0;
  lastTime = 0;
  createBunkers();
  spawnWave();
  state = autoStart ? "playing" : "ready";
  overlayTitle.textContent = "太空侵略者";
  overlayCopy.textContent =
    "外星舰队正在逼近！左右移动炮台，发射激光击落所有侵略者。利用下方掩体躲避敌人子弹，别让它们靠近底线；你共有 3 条生命。";
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  updateHud();
  if (autoStart) beep(520, 0.06, "triangle", 0.03);
}

function step(dt) {
  if (state !== "playing") return;
  elapsed += dt;
  fireCooldown = Math.max(0, fireCooldown - dt);
  invulnerable = Math.max(0, invulnerable - dt);
  flash = Math.max(0, flash - dt);

  const moveDir = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
  if (moveDir !== 0) {
    player.x = Math.max(PLAYER_W / 2 + 6, Math.min(W - PLAYER_W / 2 - 6, player.x + moveDir * PLAYER_SPEED * dt));
  }

  if (fireHeld && fireCooldown <= 0) {
    if (shoot()) fireCooldown = 0.23;
  }

  formationTimer -= dt;
  if (formationTimer <= 0) moveFormation();
  if (state !== "playing") return;

  enemyTimer -= dt;
  if (enemyTimer <= 0) {
    enemyShoot();
    enemyTimer = Math.max(0.3, 1.35 - Math.min(0.3, wave * 0.06) - Math.random() * 0.55);
  }

  // 玩家子弹
  for (let i = bullets.length - 1; i >= 0; i -= 1) {
    const bullet = bullets[i];
    bullet.y += bullet.vy * dt;
    let removed = false;
    const rect = { x: bullet.x - bullet.w / 2, y: bullet.y - bullet.h, w: bullet.w, h: bullet.h };

    for (const inv of invaders) {
      if (!inv.alive) continue;
      if (rectsOverlap(rect, invaderRect(inv))) {
        killInvader(inv);
        bullets.splice(i, 1);
        removed = true;
        break;
      }
    }
    if (removed) continue;

    if (hitBunker(rect)) {
      bullets.splice(i, 1);
      continue;
    }

    if (bullet.y < -16) {
      bullets.splice(i, 1);
      continue;
    }
  }

  if (state === "playing" && aliveInvaders().length === 0) {
    nextWave();
    return;
  }

  // 敌人子弹
  const pRect = playerRect();
  for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
    const bullet = enemyBullets[i];
    bullet.y += bullet.vy * dt;
    const rect = { x: bullet.x - bullet.w / 2, y: bullet.y, w: bullet.w, h: bullet.h };

    if (hitBunker(rect)) {
      enemyBullets.splice(i, 1);
      continue;
    }

    if (invulnerable <= 0 && rectsOverlap(rect, pRect)) {
      enemyBullets.splice(i, 1);
      loseLife();
      if (state !== "playing") return;
      // loseLife 已将场上敌弹清空，必须立刻退出遍历，避免访问已清空的数组
      break;
    }

    if (bullet.y > H + 16) {
      enemyBullets.splice(i, 1);
    }
  }

  // 粒子
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 90 * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

/* ---------- 绘制 ---------- */
function drawSprite(type, x, y, w, h) {
  const sprite = SPRITES[type];
  const px = w / 11;
  const py = h / 8;
  ctx.fillStyle = ROW_COLORS[type];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 11; c += 1) {
      if (sprite[r][c] === "1") ctx.fillRect(x + c * px, y + r * py, px + 0.4, py + 0.4);
    }
  }
}

function drawBunkers() {
  bunkers.forEach((bunker) => {
    bunker.blocks.forEach((block) => {
      if (!block.alive) return;
      ctx.fillStyle = "#63cf80";
      ctx.fillRect(block.x, block.y, BLOCK - 0.6, BLOCK - 0.6);
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.fillRect(block.x, block.y, BLOCK - 0.6, 1.5);
    });
  });
}

function drawPlayer() {
  if (invulnerable > 0 && Math.floor(elapsed * 14) % 2 === 0) return;
  const x = player.x;
  const y = PLAYER_Y;
  ctx.fillStyle = "#d8f45c";
  ctx.fillRect(x - PLAYER_W / 2, y - 8, PLAYER_W, 8);
  ctx.fillRect(x - 8, y - PLAYER_H, 16, 10);
  ctx.fillRect(x - 17, y - 4, 12, 4);
  ctx.fillRect(x + 5, y - 4, 12, 4);
  ctx.fillStyle = "#fbffb0";
  ctx.fillRect(x - 2, y - PLAYER_H - 4, 4, 4);
  ctx.fillStyle = "rgba(216, 244, 92, 0.35)";
  ctx.beginPath();
  ctx.arc(x, y - 10, 24, 0, Math.PI * 2);
  ctx.fill();
}

function draw() {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#08101f");
  bg.addColorStop(0.65, "#0b1426");
  bg.addColorStop(1, "#111b2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 星空
  const now = performance.now() / 1000;
  stars.forEach((star) => {
    const y = (star.y + elapsed * star.speed) % H;
    const alpha = 0.35 + 0.45 * Math.abs(Math.sin(now * 0.9 + star.phase));
    ctx.fillStyle = `rgba(200, 220, 255, ${alpha})`;
    ctx.fillRect(star.x, y, star.size, star.size);
  });

  // 地平线
  ctx.fillStyle = "#1f6a5f";
  ctx.fillRect(0, H - 8, W, 8);

  drawBunkers();

  // 侵略者
  invaders.forEach((inv) => {
    if (!inv.alive) return;
    const rect = invaderRect(inv);
    drawSprite(inv.type, rect.x, rect.y, rect.w, rect.h);
  });

  // 粒子
  particles.forEach((p) => {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  });
  ctx.globalAlpha = 1;

  drawPlayer();

  // 玩家子弹
  bullets.forEach((bullet) => {
    ctx.fillStyle = "#efffb0";
    ctx.fillRect(bullet.x - bullet.w / 2, bullet.y - bullet.h, bullet.w, bullet.h);
    ctx.fillStyle = "rgba(216, 244, 92, 0.3)";
    ctx.fillRect(bullet.x - 4, bullet.y - bullet.h - 4, 8, bullet.h + 6);
  });

  // 敌人子弹
  enemyBullets.forEach((bullet) => {
    ctx.fillStyle = "#ff9d8a";
    ctx.fillRect(bullet.x - bullet.w / 2, bullet.y, bullet.w, bullet.h);
    ctx.fillStyle = "rgba(255, 138, 116, 0.3)";
    ctx.fillRect(bullet.x - 4, bullet.y - 2, 8, bullet.h + 5);
  });

  // 生命图标
  ctx.fillStyle = "#d8f45c";
  for (let i = 0; i < lives; i += 1) {
    const lx = 16 + i * 20;
    ctx.fillRect(lx, 14, 12, 5);
    ctx.fillRect(lx + 4, 9, 4, 6);
  }

  // 波次提示
  if (state === "playing" && wave > 1 && elapsed - waveStart < 1.8) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '800 26px Manrope, "Noto Sans SC", sans-serif';
    ctx.fillStyle = "rgba(216, 244, 92, 0.94)";
    ctx.fillText(`第 ${wave} 波`, W / 2, H * 0.44);
  }

  if (flash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${(flash / 0.45) * 0.35})`;
    ctx.fillRect(0, 0, W, H);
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
  } else {
    elapsed += delta;
  }

  draw();
  requestAnimationFrame(loop);
}

/* ---------- 事件 ---------- */
function bindHold(button, onDown, onUp) {
  const down = (event) => {
    event.preventDefault();
    onDown();
    if (button.setPointerCapture && event.pointerId !== undefined) {
      try {
        button.setPointerCapture(event.pointerId);
      } catch (error) {
        /* 忽略不支持的指针捕获 */
      }
    }
  };
  const up = (event) => {
    event.preventDefault();
    onUp();
  };
  button.addEventListener("pointerdown", down);
  button.addEventListener("pointerup", up);
  button.addEventListener("pointercancel", up);
  button.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse" && event.buttons === 0) onUp();
  });
}

bindHold(padLeft, () => { moveLeft = true; }, () => { moveLeft = false; });
bindHold(padRight, () => { moveRight = true; }, () => { moveRight = false; });
bindHold(
  padFire,
  () => {
    fireHeld = true;
    if (state === "playing" && fireCooldown <= 0 && shoot()) fireCooldown = 0.23;
  },
  () => { fireHeld = false; },
);

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (state === "playing") {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    if (x < W / 2) {
      moveLeft = true;
      moveRight = false;
      setTimeout(() => { moveLeft = false; }, 180);
    } else {
      moveRight = true;
      moveLeft = false;
      setTimeout(() => { moveRight = false; }, 180);
    }
    if (!shoot()) {
      /* 已有子弹在飞行中 */
    }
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

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (state === "ready" && event.key === "Enter") {
    event.preventDefault();
    newGame(true);
    return;
  }
  if (event.key === "ArrowLeft" || key === "a") {
    event.preventDefault();
    moveLeft = true;
  } else if (event.key === "ArrowRight" || key === "d") {
    event.preventDefault();
    moveRight = true;
  } else if (event.key === " " || key === "x") {
    event.preventDefault();
    if (state === "playing") {
      fireHeld = true;
      if (fireCooldown <= 0 && shoot()) fireCooldown = 0.23;
    } else if (state === "ready") {
      newGame(true);
    }
  }
});

document.addEventListener("keyup", (event) => {
  const key = event.key.toLowerCase();
  if (event.key === "ArrowLeft" || key === "a") moveLeft = false;
  else if (event.key === "ArrowRight" || key === "d") moveRight = false;
  else if (event.key === " " || key === "x") fireHeld = false;
});

window.addEventListener("blur", () => {
  moveLeft = false;
  moveRight = false;
  fireHeld = false;
});

setupCanvas();
newGame(false);
requestAnimationFrame(loop);
