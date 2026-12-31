const boardEl = document.querySelector("#board");
const boardHint = document.querySelector("#board-hint");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const scoreEl = document.querySelector("#score");
const movesEl = document.querySelector("#moves");
const bestEl = document.querySelector("#best");
const hintButton = document.querySelector("#hint");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const SIZE = 8;
const COLORS = 6;
const SYMBOLS = ["◆", "●", "▲", "■", "★", "✦"];
const BEST_KEY = "playground-match-best";
const LEVELS = {
  easy: { moves: 25, label: "轻松" },
  normal: { moves: 20, label: "标准" },
  hard: { moves: 15, label: "挑战" },
};

let level = "easy";
let board = new Int8Array(SIZE * SIZE);
let selected = -1;
let score = 0;
let movesLeft = LEVELS.easy.moves;
let state = "ready"; // ready / playing / over
let busy = false;
let runId = 0;
let soundOn = true;
let hintTimer = null;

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

/* ---------- 记录 ---------- */
function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function showBest() {
  bestEl.textContent = Number(readBests()[level]) || 0;
}

function updateBest() {
  const bests = readBests();
  if (score > (Number(bests[level]) || 0)) {
    bests[level] = score;
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(bests));
    } catch (error) {
      /* 隐私模式下忽略 */
    }
    showBest();
  }
}

function updateHud() {
  scoreEl.textContent = score;
  movesEl.textContent = state === "ready" ? LEVELS[level].moves : movesLeft;
  showBest();
}

function setHint(text, warn = false) {
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
}

function restoreHint() {
  setHint("交换相邻宝石，让三个及以上同色宝石连成一线。");
}

/* ---------- 规则引擎 ---------- */
function cellIndex(row, col) {
  return row * SIZE + col;
}

function isAdjacent(a, b) {
  const ar = Math.floor(a / SIZE);
  const ac = a % SIZE;
  const br = Math.floor(b / SIZE);
  const bc = b % SIZE;
  return Math.abs(ar - br) + Math.abs(ac - bc) === 1;
}

function findMatches(target = board) {
  const matched = new Set();

  for (let r = 0; r < SIZE; r += 1) {
    let start = 0;
    for (let c = 1; c <= SIZE; c += 1) {
      const same = c < SIZE && target[cellIndex(r, c)] === target[cellIndex(r, start)];
      if (same) continue;
      if (c - start >= 3) {
        for (let k = start; k < c; k += 1) matched.add(cellIndex(r, k));
      }
      start = c;
    }
  }

  for (let c = 0; c < SIZE; c += 1) {
    let start = 0;
    for (let r = 1; r <= SIZE; r += 1) {
      const same = r < SIZE && target[cellIndex(r, c)] === target[cellIndex(start, c)];
      if (same) continue;
      if (r - start >= 3) {
        for (let k = start; k < r; k += 1) matched.add(cellIndex(k, c));
      }
      start = r;
    }
  }

  return matched;
}

function swapCells(target, a, b) {
  const tmp = target[a];
  target[a] = target[b];
  target[b] = tmp;
}

function findValidSwap(target = board) {
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const i = cellIndex(r, c);
      if (c + 1 < SIZE) {
        const j = cellIndex(r, c + 1);
        swapCells(target, i, j);
        const ok = findMatches(target).size > 0;
        swapCells(target, i, j);
        if (ok) return [i, j];
      }
      if (r + 1 < SIZE) {
        const j = cellIndex(r + 1, c);
        swapCells(target, i, j);
        const ok = findMatches(target).size > 0;
        swapCells(target, i, j);
        if (ok) return [i, j];
      }
    }
  }
  return null;
}

function randomDifferent(exclude = []) {
  let value = Math.floor(Math.random() * COLORS);
  let guard = 0;
  while (exclude.includes(value) && guard < 20) {
    value = Math.floor(Math.random() * COLORS);
    guard += 1;
  }
  return value;
}

function generateBoard() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const next = new Int8Array(SIZE * SIZE);
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const exclude = [];
        if (c >= 2 && next[cellIndex(r, c - 1)] === next[cellIndex(r, c - 2)]) {
          exclude.push(next[cellIndex(r, c - 1)]);
        }
        if (r >= 2 && next[cellIndex(r - 1, c)] === next[cellIndex(r - 2, c)]) {
          exclude.push(next[cellIndex(r - 1, c)]);
        }
        next[cellIndex(r, c)] = randomDifferent(exclude);
      }
    }
    if (findMatches(next).size === 0 && findValidSwap(next)) return next;
  }
  // 兜底：随机填充后做一次重排
  const fallback = new Int8Array(SIZE * SIZE);
  for (let i = 0; i < fallback.length; i += 1) fallback[i] = Math.floor(Math.random() * COLORS);
  return fallback;
}

function shuffleBoard() {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const values = Array.from(board);
    for (let i = values.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    const next = Int8Array.from(values);
    if (findMatches(next).size === 0 && findValidSwap(next)) {
      board = next;
      return true;
    }
  }
  board = generateBoard();
  return false;
}

/* ---------- 渲染 ---------- */
function render(shakePair = null, hintPair = null) {
  const cells = [];
  for (let i = 0; i < board.length; i += 1) {
    const value = board[i];
    const classes = ["mtile", `gem-${value}`];
    if (i === selected) classes.push("selected");
    if (shakePair && shakePair.includes(i)) classes.push("shake");
    if (hintPair && hintPair.includes(i)) classes.push("hint");
    cells.push(`<button type="button" class="${classes.join(" ")}" data-index="${i}" aria-label="第 ${Math.floor(i / SIZE) + 1} 行第 ${(i % SIZE) + 1} 列，${SYMBOLS[value]}">${SYMBOLS[value]}</button>`);
  }
  boardEl.innerHTML = cells.join("");
}

function clearHintTimer() {
  clearTimeout(hintTimer);
  hintTimer = null;
}

/* ---------- 游戏流程 ---------- */
function newGame(autoStart = true) {
  runId += 1;
  clearHintTimer();
  board = generateBoard();
  selected = -1;
  score = 0;
  movesLeft = LEVELS[level].moves;
  busy = false;
  state = autoStart ? "playing" : "ready";
  restoreHint();
  render();
  updateHud();

  if (autoStart) {
    overlay.hidden = true;
    beep(520, 0.05, "triangle", 0.03);
  } else {
    overlayTitle.textContent = "消消乐";
    overlayCopy.textContent =
      "交换相邻的两颗宝石，横或竖连成 3 个及以上同色即可消除。消除后宝石下落并补充新宝石，连锁反应会获得更高倍率。无效交换会弹回且不消耗步数；步数用尽时结算得分。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function markPopping(matched) {
  for (const index of matched) {
    const el = boardEl.children[index];
    if (el) el.classList.add("pop");
  }
}

function clearAndCollapse(matched) {
  for (let c = 0; c < SIZE; c += 1) {
    const survivors = [];
    for (let r = SIZE - 1; r >= 0; r -= 1) {
      const index = cellIndex(r, c);
      if (!matched.has(index)) survivors.push(board[index]);
    }
    for (let r = SIZE - 1, k = 0; r >= 0; r -= 1, k += 1) {
      const index = cellIndex(r, c);
      board[index] = k < survivors.length ? survivors[k] : Math.floor(Math.random() * COLORS);
    }
  }
}

async function attemptSwap(a, b) {
  if (state !== "playing" || busy || !isAdjacent(a, b)) return;
  if (board[a] === board[b]) {
    selected = -1;
    render();
    return;
  }

  const id = runId;
  busy = true;
  selected = -1;
  swapCells(board, a, b);

  if (findMatches().size === 0) {
    swapCells(board, a, b);
    render([a, b]);
    setHint("这次交换没有形成三连，宝石弹回了原位（不消耗步数）。", true);
    beep(160, 0.08, "sawtooth", 0.035, 100);
    busy = false;
    return;
  }

  movesLeft -= 1;
  updateHud();
  render();
  beep(480, 0.04, "triangle", 0.03, 620);

  let cascade = 0;
  while (id === runId) {
    const matched = findMatches();
    if (matched.size === 0) break;
    cascade += 1;
    const gained = matched.size * 10 * cascade;
    score += gained;
    updateBest();
    updateHud();
    setHint(`消除 ${matched.size} 颗宝石 · 连锁 ×${cascade} · +${gained} 分`);
    markPopping(matched);
    beep(420 + cascade * 90, 0.07, "triangle", 0.035, 760 + cascade * 80);
    await wait(200);
    if (id !== runId) return;
    clearAndCollapse(matched);
    render();
    await wait(120);
    if (id !== runId) return;
  }

  if (id !== runId || state !== "playing") return;

  if (!findValidSwap()) {
    const ok = shuffleBoard();
    selected = -1;
    render();
    setHint(ok ? "没有可以消除的交换，棋盘已自动重排。" : "没有可以消除的交换，棋盘已重新生成。", false);
    beep(340, 0.09, "triangle", 0.035, 520);
    await wait(180);
    if (id !== runId) return;
  } else {
    restoreHint();
  }

  if (movesLeft <= 0) {
    endGame();
    busy = false;
    return;
  }
  busy = false;
}

function clickTile(index) {
  if (state !== "playing" || busy) return;
  if (selected === -1) {
    selected = index;
    render();
    beep(520, 0.03, "sine", 0.025);
    return;
  }
  if (selected === index) {
    selected = -1;
    render();
    return;
  }
  if (!isAdjacent(selected, index)) {
    selected = index;
    render();
    beep(520, 0.03, "sine", 0.025);
    return;
  }
  const a = selected;
  attemptSwap(a, index);
}

function showHint() {
  if (state !== "playing" || busy) return;
  const pair = findValidSwap();
  if (!pair) return;
  clearHintTimer();
  render(null, pair);
  beep(680, 0.05, "triangle", 0.03);
  hintTimer = setTimeout(() => {
    if (state === "playing") render();
  }, 1100);
}

function endGame() {
  state = "over";
  const best = Number(readBests()[level]) || 0;
  const isNewBest = score >= best && score > 0;
  overlayTitle.textContent = isNewBest ? `新纪录 ${score} 分` : `${score} 分`;
  overlayCopy.textContent = `难度：${LEVELS[level].label} · 步数用尽\n本难度最高分 ${best} 分，点击“再来一局”重新挑战。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  updateHud();
  if (isNewBest) {
    [523, 659, 784].forEach((freq, index) => {
      setTimeout(() => beep(freq, 0.14, "triangle", 0.04), index * 90);
    });
  }
}

/* ---------- 事件 ---------- */
let pointerStart = null;
let suppressClick = false;

boardEl.addEventListener("pointerdown", (event) => {
  const el = event.target.closest(".mtile");
  if (!el) return;
  pointerStart = { index: Number(el.dataset.index), x: event.clientX, y: event.clientY };
});

boardEl.addEventListener("pointerup", (event) => {
  if (!pointerStart) return;
  const start = pointerStart;
  pointerStart = null;
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  if (state !== "playing" || busy) return;
  const r = Math.floor(start.index / SIZE);
  const c = start.index % SIZE;
  let nr = r;
  let nc = c;
  if (Math.abs(dx) > Math.abs(dy)) nc += dx > 0 ? 1 : -1;
  else nr += dy > 0 ? 1 : -1;
  if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) return;
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 80);
  attemptSwap(start.index, cellIndex(nr, nc));
});

boardEl.addEventListener("click", (event) => {
  if (suppressClick) return;
  const el = event.target.closest(".mtile");
  if (!el) return;
  clickTile(Number(el.dataset.index));
});

hintButton.addEventListener("click", showHint);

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

newGame(false);
