const boardEl = document.querySelector("#board");
const movesEl = document.querySelector("#moves");
const timeEl = document.querySelector("#time");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const nextButton = document.querySelector("#next");
const restartButton = document.querySelector("#restart");
const shuffleButton = document.querySelector("#shuffle");
const soundButton = document.querySelector("#sound");
const sizeButtons = document.querySelectorAll(".difficulty-button");

const BEST_KEY = "playground-slide-best";

let size = 4;
let board = [];
let blank = 0;
let tiles = [];
let moves = 0;
let started = false;
let startTime = 0;
let timer = null;
let solved = false;
let soundOn = true;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "sine", volume = 0.035) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch (error) {
    soundOn = false;
  }
}

function winSound() {
  [523, 659, 784, 1046].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.16, "triangle", 0.05), index * 110);
  });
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
  const best = Number(readBests()[size]);
  bestEl.textContent = best ? `${best} 步` : "--";
}

function saveBest() {
  try {
    const all = readBests();
    if (!all[size] || moves < all[size]) all[size] = moves;
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch (error) {
    /* 隐私模式下忽略 */
  }
}

/* ---------- 棋盘 ---------- */
function buildBoard() {
  boardEl.innerHTML = "";
  boardEl.style.setProperty("--n", size);
  tiles = [];
  board = [];
  for (let i = 0; i < size * size; i += 1) board.push(i + 1);
  board[size * size - 1] = 0;
  blank = size * size - 1;

  for (let value = 1; value < size * size; value += 1) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile";
    tile.textContent = String(value);
    tile.setAttribute("aria-label", `数字 ${value}`);
    tile.addEventListener("click", () => slideValue(value));
    boardEl.appendChild(tile);
    tiles[value] = tile;
  }
}

function positionTiles(animate = true) {
  if (!animate) boardEl.classList.add("no-anim");
  for (let index = 0; index < board.length; index += 1) {
    const value = board[index];
    if (!value) continue;
    const col = index % size;
    const row = Math.floor(index / size);
    const tile = tiles[value];
    tile.style.left = `${(col * 100) / size}%`;
    tile.style.top = `${(row * 100) / size}%`;
    tile.classList.toggle("correct", value === index + 1);
  }
  if (!animate) {
    requestAnimationFrame(() => boardEl.classList.remove("no-anim"));
  }
}

function isAdjacent(a, b) {
  const ax = a % size;
  const ay = Math.floor(a / size);
  const bx = b % size;
  const by = Math.floor(b / size);
  return Math.abs(ax - bx) + Math.abs(ay - by) === 1;
}

function slideValue(value) {
  const index = board.indexOf(value);
  if (index < 0 || solved) return;
  if (!isAdjacent(index, blank)) {
    beep(150, 0.04, "sine", 0.02);
    return;
  }
  moveTile(index);
}

function moveTile(index) {
  const value = board[index];
  if (!value) return;
  board[blank] = value;
  board[index] = 0;
  blank = index;
  moves += 1;
  movesEl.textContent = moves;

  if (!started) {
    started = true;
    startTime = Date.now();
    timer = setInterval(updateTimer, 250);
  }

  positionTiles();
  beep(480 + (value % 5) * 40, 0.04, "square", 0.025);
  checkWin();
}

function updateTimer() {
  const seconds = Math.floor((Date.now() - startTime) / 1000);
  timeEl.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function isSolved() {
  for (let i = 0; i < board.length - 1; i += 1) {
    if (board[i] !== i + 1) return false;
  }
  return board[board.length - 1] === 0;
}

function checkWin() {
  if (!isSolved()) return;
  solved = true;
  clearInterval(timer);
  timer = null;
  const seconds = started ? Math.floor((Date.now() - startTime) / 1000) : 0;
  const best = Number(readBests()[size]);
  const isNewBest = !best || moves < best;
  saveBest();
  showBest();
  overlayTitle.textContent = "拼好了！";
  overlayCopy.textContent = `${size}×${size} · ${moves} 步 · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}\n${
    isNewBest ? "刷新了这项尺寸的最佳步数。" : `本尺寸最佳：${readBests()[size]} 步。`
  }`;
  overlay.hidden = false;
  winSound();
}

/* ---------- 打乱 ---------- */
function shuffleBoard() {
  do {
    board = [];
    for (let i = 0; i < size * size; i += 1) board.push(i + 1);
    board[size * size - 1] = 0;
    blank = size * size - 1;

    let previous = -1;
    for (let step = 0; step < 260; step += 1) {
      const neighbors = [];
      const col = blank % size;
      const row = Math.floor(blank / size);
      if (col > 0) neighbors.push(blank - 1);
      if (col < size - 1) neighbors.push(blank + 1);
      if (row > 0) neighbors.push(blank - size);
      if (row < size - 1) neighbors.push(blank + size);
      const options = neighbors.filter((index) => index !== previous);
      const pick = options[Math.floor(Math.random() * options.length)];
      previous = blank;
      board[blank] = board[pick];
      board[pick] = 0;
      blank = pick;
    }
  } while (isSolved());

  solved = false;
  moves = 0;
  started = false;
  clearInterval(timer);
  timer = null;
  movesEl.textContent = "0";
  timeEl.textContent = "0:00";
  overlay.hidden = true;
  positionTiles(false);
  showBest();
}

function newGame() {
  buildBoard();
  shuffleBoard();
}

/* ---------- 键盘 ---------- */
document.addEventListener("keydown", (event) => {
  if (solved) return;
  const col = blank % size;
  const row = Math.floor(blank / size);
  let index = -1;

  if (event.key === "ArrowLeft") index = col < size - 1 ? blank + 1 : -1;
  if (event.key === "ArrowRight") index = col > 0 ? blank - 1 : -1;
  if (event.key === "ArrowUp") index = row < size - 1 ? blank + size : -1;
  if (event.key === "ArrowDown") index = row > 0 ? blank - size : -1;

  if (index < 0) return;
  event.preventDefault();
  moveTile(index);
});

/* ---------- 事件 ---------- */
restartButton.addEventListener("click", shuffleBoard);
shuffleButton.addEventListener("click", shuffleBoard);
nextButton.addEventListener("click", shuffleBoard);

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

sizeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    size = Number(button.dataset.size);
    sizeButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame();
  });
});

newGame();
