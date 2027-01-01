const boardEl = document.querySelector("#board");
const linesEl = document.querySelector("#lines");
const boardHint = document.querySelector("#board-hint");
const remainingEl = document.querySelector("#remaining");
const timerEl = document.querySelector("#timer");
const bestEl = document.querySelector("#best");
const shufflesEl = document.querySelector("#shuffles");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const hintButton = document.querySelector("#hint");
const shuffleButton = document.querySelector("#shuffle");
const soundButton = document.querySelector("#sound");
const sizeButtons = document.querySelectorAll("#size-picker .difficulty-button");

const SIZES = {
  easy: { rows: 6, cols: 8, label: "6×8" },
  normal: { rows: 8, cols: 10, label: "8×10" },
};

const SYMBOLS = ["🍎", "🍊", "🍋", "🍇", "🍉", "🍓", "🍒", "🥝", "🍑", "🍍", "🥥", "🍌", "🥕", "🌽", "🍄", "🌸", "⭐", "💎", "🔔", "🎈"];

let sizeKey = "easy";
let rows = 6;
let cols = 8;
let board = [];
let cells = [];
let selected = -1;
let remaining = 0;
let state = "ready"; // ready / playing / over
let startTime = 0;
let elapsed = 0;
let timerId = null;
let reshuffles = 0;
let soundOn = true;
let hintTimer = null;
let busy = false;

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
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function bestKey() {
  return `playground-link-best-${sizeKey}`;
}

function showBest() {
  const best = Number(localStorage.getItem(bestKey()));
  bestEl.textContent = best > 0 ? formatTime(best) : "--";
}

function setHint(text, warn = false, duration = 1600) {
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
  clearTimeout(hintTimer);
  if (duration) {
    hintTimer = setTimeout(() => {
      boardHint.textContent = "点击两个相同图案，连线拐弯不超过 2 次即可消除。";
      boardHint.classList.remove("warn");
    }, duration);
  }
}

/* ---------- 路径搜索（最多两个拐角，可绕棋盘外侧一格） ---------- */
function compressPath(path) {
  if (path.length <= 2) return path;
  const result = [path[0]];
  for (let i = 1; i < path.length - 1; i += 1) {
    const prev = result[result.length - 1];
    const current = path[i];
    const next = path[i + 1];
    const collinear =
      (prev[0] === current[0] && current[0] === next[0]) ||
      (prev[1] === current[1] && current[1] === next[1]);
    if (!collinear) result.push(current);
  }
  result.push(path[path.length - 1]);
  return result;
}

function findPath(aIndex, bIndex) {
  const ax = aIndex % cols;
  const ay = Math.floor(aIndex / cols);
  const bx = bIndex % cols;
  const by = Math.floor(bIndex / cols);
  if (ax === bx && ay === by) return null;

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const inBounds = (x, y) => x >= -1 && x <= cols && y >= -1 && y <= rows;
  const passable = (x, y) => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return true;
    if (x === bx && y === by) return true;
    return board[y * cols + x] === 0;
  };

  // 0-1 BFS：直行不加拐角，转向加 1
  const deque = [{ x: ax, y: ay, dir: -1, turns: 0, path: [[ax, ay]] }];
  const seen = new Map();

  while (deque.length) {
    const current = deque.shift();
    for (let d = 0; d < 4; d += 1) {
      const nx = current.x + dirs[d][0];
      const ny = current.y + dirs[d][1];
      if (!inBounds(nx, ny) || !passable(nx, ny)) continue;
      const turns = current.turns + (current.dir !== -1 && current.dir !== d ? 1 : 0);
      if (turns > 2) continue;
      const key = `${nx},${ny},${d}`;
      if (seen.has(key) && seen.get(key) <= turns) continue;
      seen.set(key, turns);

      const path = current.path.concat([[nx, ny]]);
      if (nx === bx && ny === by) return compressPath(path);

      const node = { x: nx, y: ny, dir: d, turns, path };
      if (turns === 0) deque.unshift(node);
      else deque.push(node);
    }
  }
  return null;
}

function findAvailablePair() {
  const groups = new Map();
  for (let i = 0; i < board.length; i += 1) {
    const symbol = board[i];
    if (!symbol) continue;
    if (!groups.has(symbol)) groups.set(symbol, []);
    groups.get(symbol).push(i);
  }
  for (const positions of groups.values()) {
    for (let i = 0; i < positions.length; i += 1) {
      for (let j = i + 1; j < positions.length; j += 1) {
        const path = findPath(positions[i], positions[j]);
        if (path) return { a: positions[i], b: positions[j], path };
      }
    }
  }
  return null;
}

/* ---------- 棋盘 ---------- */
function buildBoardValues() {
  const config = SIZES[sizeKey];
  rows = config.rows;
  cols = config.cols;
  const total = rows * cols;
  const pairs = total / 2;
  const kinds = Math.min(SYMBOLS.length, pairs);
  const values = [];

  for (let i = 0; i < pairs; i += 1) {
    const symbol = (i % kinds) + 1;
    values.push(symbol, symbol);
  }
  shuffle(values);
  board = values;
  remaining = total;
}

function buildCells() {
  boardEl.innerHTML = "";
  cells = [];
  boardEl.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  boardEl.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  boardEl.style.aspectRatio = `${cols} / ${rows}`;
  linesEl.setAttribute("viewBox", `0 0 ${cols} ${rows}`);
  linesEl.setAttribute("preserveAspectRatio", "none");

  for (let index = 0; index < rows * cols; index += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ltile";
    button.innerHTML = '<span class="chip"></span>';
    button.addEventListener("click", () => clickTile(index));
    boardEl.appendChild(button);
    cells.push(button);
  }
}

function render() {
  for (let index = 0; index < board.length; index += 1) {
    const cell = cells[index];
    const symbol = board[index];
    cell.classList.toggle("removed", symbol === 0);
    cell.classList.toggle("selected", index === selected);
    cell.querySelector(".chip").textContent = symbol ? SYMBOLS[symbol - 1] : "";
  }
}

/* ---------- 连线动画 ---------- */
function svgCoord(point) {
  const [x, y] = point;
  // 虚拟外圈格子中心分别在 -0.5 与 cols/rows + 0.5，保证绕边路线画在外圈
  const px = x < 0 ? -0.5 : x >= cols ? cols + 0.5 : x + 0.5;
  const py = y < 0 ? -0.5 : y >= rows ? rows + 0.5 : y + 0.5;
  return `${px},${py}`;
}

function drawPath(path) {
  const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  polyline.setAttribute("points", path.map(svgCoord).join(" "));
  linesEl.appendChild(polyline);
  setTimeout(() => polyline.remove(), 420);
}

/* ---------- 游戏流程 ---------- */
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

function updateHud() {
  remainingEl.textContent = remaining;
  shufflesEl.textContent = reshuffles;
  showBest();
}

function ensureMoves() {
  if (remaining <= 0) return;
  if (!findAvailablePair()) {
    shuffleRemaining(true);
  }
}

function shuffleRemaining(auto = false) {
  if (state !== "playing" || remaining <= 0) return;

  const indices = [];
  const values = [];
  for (let i = 0; i < board.length; i += 1) {
    if (board[i]) {
      indices.push(i);
      values.push(board[i]);
    }
  }

  let found = false;
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const shuffled = shuffle(values.slice());
    indices.forEach((index, order) => {
      board[index] = shuffled[order];
    });
    if (findAvailablePair()) {
      found = true;
      break;
    }
  }

  selected = -1;
  reshuffles += 1;
  render();
  updateHud();
  setHint(auto ? "没有可以连接的牌了，已自动重排。" : "已重新排列剩余图案。", false, 1700);
  beep(360, 0.08, "triangle", 0.03, 480);
  if (!found) {
    setHint("暂时没有可连的组合，再试一次重排。", true, 1700);
  }
}

function newGame(autoStart = true) {
  stopTimer();
  clearTimeout(hintTimer);
  boardHint.classList.remove("warn");
  linesEl.innerHTML = "";
  buildBoardValues();
  buildCells();
  selected = -1;
  reshuffles = 0;
  elapsed = 0;
  timerEl.textContent = "0:00";
  busy = false;

  // 开局保证至少有一对可连
  let guard = 0;
  while (!findAvailablePair() && guard < 60) {
    shuffle(board);
    guard += 1;
  }

  boardHint.textContent = "点击两个相同图案，连线拐弯不超过 2 次即可消除。";
  if (autoStart) {
    state = "playing";
    overlay.hidden = true;
    startTimer();
  } else {
    state = "ready";
    overlayTitle.textContent = "连连看";
    overlayCopy.textContent = "找出两个相同图案，用不超过两个拐角的线连起来，就可以把它们消除。全部消完即过关。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
    boardHint.textContent = "点击两个相同图案，连线拐弯不超过 2 次即可消除。";
  }

  updateHud();
  render();
}

function clickTile(index) {
  if (state !== "playing" || busy) return;
  if (!board[index]) return;
  if (selected === -1) {
    selected = index;
    render();
    beep(520, 0.035, "sine", 0.025);
    return;
  }
  if (selected === index) {
    selected = -1;
    render();
    return;
  }
  if (board[selected] !== board[index]) {
    selected = index;
    render();
    beep(520, 0.035, "sine", 0.025);
    return;
  }

  const path = findPath(selected, index);
  if (!path) {
    const [a, b] = [selected, index];
    selected = -1;
    render();
    cells[a].classList.add("wrong");
    cells[b].classList.add("wrong");
    setTimeout(() => {
      cells[a].classList.remove("wrong");
      cells[b].classList.remove("wrong");
    }, 320);
    setHint("这两个图案连不上（最多两个拐角）。", true, 1400);
    beep(150, 0.08, "sawtooth", 0.04, 100);
    return;
  }

  const [a, b] = [selected, index];
  selected = -1;
  board[a] = 0;
  board[b] = 0;
  remaining -= 2;
  drawPath(path);
  render();
  updateHud();
  beep(660, 0.06, "triangle", 0.04, 880);

  if (remaining <= 0) {
    win();
    return;
  }
  ensureMoves();
}

function win() {
  state = "over";
  stopTimer();
  elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  timerEl.textContent = formatTime(elapsed);

  const best = Number(localStorage.getItem(bestKey())) || 0;
  const isNewBest = !best || elapsed < best;
  if (isNewBest) localStorage.setItem(bestKey(), String(elapsed));
  showBest();

  overlayTitle.textContent = isNewBest ? "新纪录！" : "全部消除！";
  overlayCopy.textContent = `${SIZES[sizeKey].label} 棋盘 · 用时 ${formatTime(elapsed)} · 重排 ${reshuffles} 次\n${
    isNewBest ? "刷新了这个棋盘的最佳用时。" : `最佳用时 ${formatTime(Number(localStorage.getItem(bestKey())) || elapsed)}。`
  }`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  [523, 659, 784, 1046].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.04), index * 90);
  });
}

function hint() {
  if (state !== "playing") return;
  const pair = findAvailablePair();
  if (!pair) {
    setHint("没有可以连接的组合，试试重排。", true, 1500);
    return;
  }
  cells.forEach((cell) => cell.classList.remove("hint"));
  cells[pair.a].classList.add("hint");
  cells[pair.b].classList.add("hint");
  setTimeout(() => {
    cells[pair.a]?.classList.remove("hint");
    cells[pair.b]?.classList.remove("hint");
  }, 1400);
  beep(600, 0.05, "sine", 0.03);
}

/* ---------- 事件 ---------- */
startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
hintButton.addEventListener("click", hint);
shuffleButton.addEventListener("click", () => shuffleRemaining(false));
soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

sizeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    sizeKey = button.dataset.size;
    sizeButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "h") {
    event.preventDefault();
    hint();
    return;
  }
  if (key === "r") {
    event.preventDefault();
    shuffleRemaining(false);
    return;
  }
  if (key === " " && state !== "playing") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
