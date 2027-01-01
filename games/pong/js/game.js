const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;

const playerScoreEl = document.querySelector("#player-score");
const aiScoreEl = document.querySelector("#ai-score");
const streakEl = document.querySelector("#streak");
const winsEl = document.querySelector("#wins");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const modeButtons = document.querySelectorAll(".difficulty-button");

const MODES = {
  easy: { aiSpeed: 235, ball: 300, max: 600, error: 46 },
  normal: { aiSpeed: 320, ball: 330, max: 720, error: 26 },
  hard: { aiSpeed: 410, ball: 360, max: 840, error: 10 },
};

const STATS_KEY = "playground-pong-stats";
const WIN_SCORE = 11; // 标准乒乓：先到 11 分且领先 2 分获胜
const PADDLE = { w: 14, h: 86, margin: 30 };
const BALL_R = 8;

let mode = "normal";
let state = "ready"; // ready / serving / playing / over
let playerY = H / 2;
let aiY = H / 2;
let aiError = 0;
let playerScore = 0;
let aiScore = 0;
let ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, speed: 0 };
let serveTimer = 0;
let trail = [];
let particles = [];
let keys = new Set();
let streak = 0;
let totalWins = 0;
let soundOn = true;
let lastFrame = 0;
let runId = 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.07, type = "square", volume = 0.04, slideTo = 0) {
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

/* ---------- 统计 ---------- */
function readStats() {
  try {
    const stats = JSON.parse(localStorage.getItem(STATS_KEY) || "{}");
    return { wins: Number(stats.wins) || 0, streak: Number(stats.streak) || 0 };
  } catch (error) {
    return { wins: 0, streak: 0 };
  }
}

function saveStats() {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify({ wins: totalWins, streak }));
  } catch (error) {
    /* 隐私模式下忽略 */
  }
}

function showStats() {
  streakEl.textContent = streak;
  winsEl.textContent = totalWins;
}

/* ---------- 比赛 ---------- */
function start() {
  playerScore = 0;
  aiScore = 0;
  playerY = H / 2;
  aiY = H / 2;
  aiError = 0;
  trail = [];
  particles = [];
  state = "serving";
  serveTimer = 700;
  ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, speed: MODES[mode].ball };
  overlay.hidden = true;
  updateScoreboard();
  runId += 1;
  lastFrame = 0;
  requestAnimationFrame((timestamp) => loop(timestamp, runId));
}

function serve() {
  const angle = (Math.random() * 2 - 1) * (Math.PI / 5);
  const direction = Math.random() < 0.5 ? -1 : 1;
  const speed = MODES[mode].ball;
  ball.x = W / 2;
  ball.y = H / 2;
  ball.speed = speed;
  ball.vx = Math.cos(angle) * speed * direction;
  ball.vy = Math.sin(angle) * speed;
  aiError = (Math.random() * 2 - 1) * MODES[mode].error;
  state = "playing";
}

function updateScoreboard() {
  playerScoreEl.textContent = playerScore;
  aiScoreEl.textContent = aiScore;
}

function loop(timestamp, id) {
  if (id !== runId || state === "over" || state === "ready") return;
  if (!lastFrame) lastFrame = timestamp;
  const dt = Math.min(50, timestamp - lastFrame) / 1000;
  lastFrame = timestamp;

  // 固定小步长推进物理，避免高速球穿过挡板
  if (state === "serving") {
    update(dt);
  } else if (state === "playing") {
    let remaining = dt;
    while (remaining > 0 && state === "playing") {
      const step = Math.min(remaining, 1 / 120);
      update(step);
      remaining -= step;
    }
  }
  render();
  requestAnimationFrame((next) => loop(next, id));
}

function update(dt) {
  if (state === "serving") {
    serveTimer -= dt * 1000;
    if (serveTimer <= 0) serve();
    updatePlayer(dt);
    updateAi(dt);
    return;
  }

  updatePlayer(dt);
  updateAi(dt);

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  trail.push({ x: ball.x, y: ball.y, life: 0.22 });
  trail.forEach((point) => {
    point.life -= dt;
  });
  trail = trail.filter((point) => point.life > 0);

  // 上下边界
  if (ball.y - BALL_R < 0 && ball.vy < 0) {
    ball.y = BALL_R;
    ball.vy *= -1;
    bounceSound(220);
  } else if (ball.y + BALL_R > H && ball.vy > 0) {
    ball.y = H - BALL_R;
    ball.vy *= -1;
    bounceSound(220);
  }

  const playerPaddle = { x: PADDLE.margin, y: playerY - PADDLE.h / 2, w: PADDLE.w, h: PADDLE.h };
  const aiPaddle = { x: W - PADDLE.margin - PADDLE.w, y: aiY - PADDLE.h / 2, w: PADDLE.w, h: PADDLE.h };

  if (ball.vx < 0 && hitPaddle(ball, playerPaddle)) {
    ball.x = playerPaddle.x + playerPaddle.w + BALL_R;
    deflect(playerPaddle, 1);
  } else if (ball.vx > 0 && hitPaddle(ball, aiPaddle)) {
    ball.x = aiPaddle.x - BALL_R;
    deflect(aiPaddle, -1);
  }

  if (ball.x < -BALL_R) {
    point("ai");
    return;
  }
  if (ball.x > W + BALL_R) {
    point("player");
    return;
  }

  updateParticles(dt);
}

function hitPaddle(ball, paddle) {
  return (
    ball.x + BALL_R >= paddle.x &&
    ball.x - BALL_R <= paddle.x + paddle.w &&
    ball.y + BALL_R >= paddle.y &&
    ball.y - BALL_R <= paddle.y + paddle.h
  );
}

function deflect(paddle, direction) {
  const offset = Math.max(-1, Math.min(1, (ball.y - (paddle.y + paddle.h / 2)) / (paddle.h / 2)));
  const angle = offset * (Math.PI / 3);
  ball.speed = Math.min(MODES[mode].max, ball.speed * 1.055);
  ball.vx = Math.cos(angle) * ball.speed * direction;
  ball.vy = Math.sin(angle) * ball.speed;
  aiError = (Math.random() * 2 - 1) * MODES[mode].error;
  burst(ball.x, ball.y, direction > 0 ? "#d8f45c" : "#f1745f");
  beep(300 + Math.abs(offset) * 220, 0.06, "square", 0.045);
}

function bounceSound(freq) {
  beep(freq, 0.05, "triangle", 0.03);
}

function point(who) {
  if (who === "player") {
    playerScore += 1;
    beep(660, 0.12, "triangle", 0.05);
    setTimeout(() => beep(880, 0.14, "triangle", 0.05), 100);
  } else {
    aiScore += 1;
    beep(180, 0.22, "sawtooth", 0.05, 90);
  }
  updateScoreboard();
  const lead = Math.abs(playerScore - aiScore);
  if (Math.max(playerScore, aiScore) >= WIN_SCORE && lead >= 2) {
    end();
    return;
  }
  state = "serving";
  serveTimer = 800;
  ball.x = W / 2;
  ball.y = H / 2;
  ball.vx = 0;
  ball.vy = 0;
  trail = [];
}

function end() {
  const playerWon = playerScore > aiScore;
  state = "over";
  if (playerWon) {
    totalWins += 1;
    streak += 1;
  } else {
    streak = 0;
  }
  saveStats();
  showStats();
  overlayTitle.textContent = playerWon ? "你赢了！" : "电脑获胜";
  overlayCopy.textContent = `${playerScore} : ${aiScore}\n${
    playerWon ? `当前连胜 ${streak} 场，总胜场 ${totalWins}。` : "调整挡板位置，再来一局试试。"
  }`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  if (playerWon) {
    [523, 659, 784, 1046].forEach((freq, index) => {
      setTimeout(() => beep(freq, 0.16, "triangle", 0.05), index * 110);
    });
  }
}

function updatePlayer(dt) {
  const speed = 560;
  if (keys.has("up")) playerY -= speed * dt;
  if (keys.has("down")) playerY += speed * dt;
  playerY = Math.max(PADDLE.h / 2, Math.min(H - PADDLE.h / 2, playerY));
}

function updateAi(dt) {
  const config = MODES[mode];
  let target = H / 2;

  if (state === "playing" && ball.vx > 0) {
    target = ball.y + aiError;
  }

  const diff = target - aiY;
  const step = config.aiSpeed * dt;
  if (Math.abs(diff) > 3) aiY += Math.sign(diff) * Math.min(Math.abs(diff), step);
  aiY = Math.max(PADDLE.h / 2, Math.min(H - PADDLE.h / 2, aiY));
}

/* ---------- 特效 ---------- */
function burst(x, y, color) {
  for (let i = 0; i < 10; i += 1) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 320,
      vy: (Math.random() - 0.5) * 320,
      life: 0.4 + Math.random() * 0.25,
      max: 0.65,
      size: 2 + Math.random() * 3,
      color,
    });
  }
}

function updateParticles(dt) {
  particles.forEach((particle) => {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= 0.96;
    particle.vy *= 0.96;
    particle.life -= dt;
  });
  particles = particles.filter((particle) => particle.life > 0);
}

/* ---------- 渲染 ---------- */
function render() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0d1512");
  sky.addColorStop(1, "#18241f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // 中线与背景分数
  ctx.setLineDash([12, 14]);
  ctx.strokeStyle = "rgba(247, 248, 243, 0.12)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = '800 130px Manrope, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(247, 248, 243, 0.05)";
  ctx.fillText(String(playerScore), W / 2 - 150, H / 2);
  ctx.fillText(String(aiScore), W / 2 + 150, H / 2);

  // 拖尾
  trail.forEach((point) => {
    ctx.globalAlpha = Math.max(0, point.life / 0.22) * 0.4;
    ctx.fillStyle = "#d8f45c";
    ctx.beginPath();
    ctx.arc(point.x, point.y, BALL_R * 0.75, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // 挡板
  drawPaddle(PADDLE.margin, playerY, "#d8f45c");
  drawPaddle(W - PADDLE.margin - PADDLE.w, aiY, "#f1745f");

  // 小球
  if (state !== "serving") {
    ctx.fillStyle = "#f7f8f3";
    ctx.shadowColor = "#d8f45c";
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  } else {
    ctx.strokeStyle = "rgba(216, 244, 92, 0.7)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, BALL_R + 6 + Math.sin(performance.now() / 160) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  particles.forEach((particle) => {
    ctx.globalAlpha = Math.max(0, particle.life / particle.max);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
  });
  ctx.globalAlpha = 1;
}

function drawPaddle(x, centerY, color) {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.roundRect(x, centerY - PADDLE.h / 2, PADDLE.w, PADDLE.h, 7);
  ctx.fill();
  ctx.shadowBlur = 0;
}

/* ---------- 输入 ---------- */
canvas.addEventListener("pointermove", (event) => {
  if (state === "ready" || state === "over") return;
  const rect = canvas.getBoundingClientRect();
  const y = ((event.clientY - rect.top) / rect.height) * H;
  playerY = Math.max(PADDLE.h / 2, Math.min(H - PADDLE.h / 2, y));
});

canvas.addEventListener("pointerdown", (event) => {
  if (state === "ready" || state === "over") return;
  const rect = canvas.getBoundingClientRect();
  const y = ((event.clientY - rect.top) / rect.height) * H;
  playerY = Math.max(PADDLE.h / 2, Math.min(H - PADDLE.h / 2, y));
});

const KEY_MAP = {
  arrowup: "up",
  w: "up",
  arrowdown: "down",
  s: "down",
};

document.addEventListener("keydown", (event) => {
  const key = KEY_MAP[event.key.toLowerCase()];
  if (key) {
    event.preventDefault();
    keys.add(key);
    return;
  }
  if (event.key === " " && (state === "ready" || state === "over")) {
    event.preventDefault();
    start();
  }
});

document.addEventListener("keyup", (event) => {
  const key = KEY_MAP[event.key.toLowerCase()];
  if (key) keys.delete(key);
});

window.addEventListener("blur", () => keys.clear());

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
    playerScore = 0;
    aiScore = 0;
    updateScoreboard();
    overlayTitle.textContent = "弹球对战";
    overlayCopy.textContent = `${WIN_SCORE} 分制（需领先 2 分）· ${button.textContent}难度。\n上下移动挡板接住小球，先拿 ${WIN_SCORE} 分且领先 2 分获胜。`;
    startButton.textContent = "开始比赛";
    overlay.hidden = false;
    render();
  });
});

const stats = readStats();
totalWins = stats.wins;
streak = stats.streak;
showStats();
updateScoreboard();
render();
