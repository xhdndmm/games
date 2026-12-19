const boardEl = document.querySelector("#board");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const movesEl = document.querySelector("#moves");
const timerEl = document.querySelector("#timer");
const bestEl = document.querySelector("#best");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const LEVELS = {
  easy: { n: 5, label: "5×5" },
  normal: { n: 6, label: "6×6" },
  hard: { n: 7, label: "7×7" },
};
const DIRECTIONS = [
  { dx: 0, dy: -1, bit: 1, opposite: 4 },
  { dx: 1, dy: 0, bit: 2, opposite: 8 },
  { dx: 0, dy: 1, bit: 4, opposite: 1 },
  { dx: -1, dy: 0, bit: 8, opposite: 2 },
];
const END_POINTS = {
  1: [50, 0],
  2: [100, 50],
  4: [50, 100],
  8: [0, 50],
};

let level = "normal";
let n = 6;
let tiles = [];
let moves = 0;
let state = "ready"; // ready / playing / over
let soundOn = true;
let elapsed = 0;
let startTime = 0;
let timerId = null;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "square", volume = 0.03, slideTo = 0) {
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

/* ---------- 工具 ---------- */
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function bestKey() {
  return `playground-pipes-best-${level}`;
}

function showBest() {
  const best = Number(localStorage.getItem(bestKey()));
  bestEl.textContent = best > 0 ? formatTime(best) : "--";
}

function startTimer() {
  clearInterval(timerId);
  startTime = Date.now();
  elapsed = 0;
  timerEl.textContent = "0:00";
  timerId = setInterval(() => {
    elapsed = Math.floor((Date.now() - startTime) / 1000);
    timerEl.textContent = formatTime(elapsed);
  }, 500);
}

function stopTimer() {
  clearInterval(timerId);
  timerId = null;
}

/* ---------- 规则与生成 ---------- */
function rotateMask(mask, rotation) {
  let result = mask;
  for (let i = 0; i < ((rotation % 4) + 4) % 4; i += 1) {
    result = ((result << 1) | (result >> 3)) & 15;
  }
  return result;
}

function generateMasks() {
  const total = n * n;
  const masks = new Array(total).fill(0);
  const visited = new Array(total).fill(false);
  const start = Math.floor(Math.random() * total);
  visited[start] = true;
  const stack = [start];

  while (stack.length) {
    const current = stack[stack.length - 1];
    const x = current % n;
    const y = Math.floor(current / n);
    const options = [];

    for (const dir of DIRECTIONS) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const next = ny * n + nx;
      if (!visited[next]) options.push({ next, dir });
    }

    if (!options.length) {
      stack.pop();
      continue;
    }

    const pick = options[Math.floor(Math.random() * options.length)];
    masks[current] |= pick.dir.bit;
    masks[pick.next] |= pick.dir.opposite;
    visited[pick.next] = true;
    stack.push(pick.next);
  }

  return masks;
}

function openings(index) {
  const tile = tiles[index];
  return rotateMask(tile.mask, tile.rot);
}

function isSolved() {
  const total = n * n;

  for (let i = 0; i < total; i += 1) {
    const x = i % n;
    const y = Math.floor(i / n);
    const mask = openings(i);
    if ((y === 0 && mask & 1) || (x === n - 1 && mask & 2) || (y === n - 1 && mask & 4) || (x === 0 && mask & 8)) {
      return false;
    }
    if (mask & 1 && !(openings(i - n) & 4)) return false;
    if (mask & 2 && !(openings(i + 1) & 8)) return false;
    if (mask & 4 && !(openings(i + n) & 1)) return false;
    if (mask & 8 && !(openings(i - 1) & 2)) return false;
  }

  const seen = new Uint8Array(total);
  const stack = [0];
  seen[0] = 1;
  let reached = 0;
  while (stack.length) {
    const current = stack.pop();
    reached += 1;
    const x = current % n;
    const y = Math.floor(current / n);
    const mask = openings(current);
    const neighbors = [];
    if (mask & 1 && y > 0) neighbors.push(current - n);
    if (mask & 2 && x < n - 1) neighbors.push(current + 1);
    if (mask & 4 && y < n - 1) neighbors.push(current + n);
    if (mask & 8 && x > 0) neighbors.push(current - 1);
    for (const next of neighbors) {
      if (seen[next]) continue;
      seen[next] = 1;
      stack.push(next);
    }
  }
  return reached === total;
}

function pathForMask(mask) {
  const segments = [];
  for (const bit of [1, 2, 4, 8]) {
    if (!(mask & bit)) continue;
    const [x, y] = END_POINTS[bit];
    segments.push(`M50 50 L${x} ${y}`);
  }
  return segments.join(" ");
}

/* ---------- 界面 ---------- */
function buildBoard() {
  boardEl.innerHTML = "";
  boardEl.classList.remove("solved");
  boardEl.style.setProperty("--cols", n);
  boardEl.style.gridTemplateColumns = `repeat(${n}, 1fr)`;

  tiles.forEach((tile, index) => {
    const d = pathForMask(tile.mask);
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "pcell";
    cell.setAttribute("aria-label", `第 ${Math.floor(index / n) + 1} 行第 ${(index % n) + 1} 列水管`);
    cell.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="pipe-casing" d="${d}"/><path class="pipe-body" d="${d}"/><path class="pipe-shine" d="${d}"/></svg>`;

    const svg = cell.querySelector("svg");
    svg.style.transform = `rotate(${tile.angle}deg)`;
    tile.el = cell;
    tile.svg = svg;

    cell.addEventListener("click", () => rotateTile(index, 1));
    cell.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      rotateTile(index, -1);
    });
    boardEl.appendChild(cell);
  });
}

function updateHud() {
  movesEl.textContent = moves;
  showBest();
}

function rotateTile(index, direction) {
  if (state !== "playing") return;
  const tile = tiles[index];
  tile.rot = (tile.rot + direction + 4) % 4;
  tile.angle += 90 * direction;
  tile.svg.style.transform = `rotate(${tile.angle}deg)`;
  moves += 1;
  beep(direction > 0 ? 480 : 420, 0.035, "square", 0.025);
  updateHud();

  if (isSolved()) win();
}

function win() {
  state = "over";
  stopTimer();
  elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  timerEl.textContent = formatTime(elapsed);
  boardEl.classList.add("solved");

  const best = Number(localStorage.getItem(bestKey())) || 0;
  const isNewBest = !best || elapsed < best;
  if (isNewBest) localStorage.setItem(bestKey(), String(elapsed));
  showBest();

  overlayTitle.textContent = isNewBest ? "新纪录，全部接通！" : "全部接通！";
  overlayCopy.textContent = `${LEVELS[level].label} · ${moves} 步 · 用时 ${formatTime(elapsed)}\n${
    isNewBest ? "刷新了这项棋盘的最佳用时。" : `本棋盘最佳用时 ${formatTime(Number(localStorage.getItem(bestKey())) || elapsed)}。`
  }`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.045), index * 95);
  });
}

function newGame(autoStart = true) {
  stopTimer();
  n = LEVELS[level].n;
  const masks = generateMasks();
  tiles = masks.map((mask) => {
    const rot = Math.floor(Math.random() * 4);
    return { mask, rot, angle: rot * 90, el: null, svg: null };
  });

  // 保证开局不是已经解好的状态
  let guard = 0;
  while (isSolved() && guard < 60) {
    const candidates = tiles.filter((tile) => tile.mask !== 15);
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    pick.rot = (pick.rot + 1) % 4;
    pick.angle += 90;
    guard += 1;
  }

  moves = 0;
  elapsed = 0;
  timerEl.textContent = "0:00";
  buildBoard();
  showBest();
  movesEl.textContent = "0";

  if (autoStart) {
    state = "playing";
    overlay.hidden = true;
    startTimer();
  } else {
    state = "ready";
    overlayTitle.textContent = "接水管";
    overlayCopy.textContent =
      "每个格子都有一截水管，点击可以顺时针旋转 90°。把所有格子连成一整棵互相连通的管道树，不能有悬空缺口，也不能有管道指向棋盘外。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

/* ---------- 事件 ---------- */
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
    level = button.dataset.level;
    levelButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === " " && state !== "playing") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
