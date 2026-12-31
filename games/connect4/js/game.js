const boardEl = document.querySelector("#board");
const colButtonsEl = document.querySelector("#col-buttons");
const boardHint = document.querySelector("#board-hint");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const undoButton = document.querySelector("#undo");
const soundButton = document.querySelector("#sound");
const turnDot = document.querySelector("#turn-dot");
const turnText = document.querySelector("#turn-text");
const moveNo = document.querySelector("#move-no");
const redCountEl = document.querySelector("#red-count");
const yellowCountEl = document.querySelector("#yellow-count");
const movesEl = document.querySelector("#moves");
const modeButtons = document.querySelectorAll("#mode-picker .difficulty-button");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");
const aiLevelRow = document.querySelector("#ai-level-row");
const colButtons = [...document.querySelectorAll("#col-buttons button")];

const ROWS = 6;
const COLS = 7;
const EMPTY = 0;
const RED = 1;
const YELLOW = 2;
const ORDER = [3, 2, 4, 1, 5, 0, 6]; // 中间列优先，提高 alpha-beta 剪枝效率
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const AI_LEVELS = {
  easy: { label: "入门", depth: 2 },
  normal: { label: "标准", depth: 4 },
  hard: { label: "进阶", depth: 6 },
};
const DEFAULT_HINT = "红方先行。点击列上方数字或任意格子落子。";

let board = new Int8Array(ROWS * COLS);
let turn = RED;
let moveCount = 0;
let state = "ready"; // ready / playing / over
let mode = "pvp"; // pvp / ai
let aiLevel = "normal";
let history = [];
let lastCell = -1;
let winCells = [];
let soundOn = true;
let hoverCol = -1;
let hintText = "";
let hintWarn = false;
let hintTimer = null;
let aiTimer = null;
let aiToken = 0;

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

/* ---------- 规则引擎 ---------- */
function lowestEmpty(target, col) {
  for (let r = ROWS - 1; r >= 0; r -= 1) {
    const index = r * COLS + col;
    if (target[index] === EMPTY) return r;
  }
  return -1;
}

function dropOn(target, col, player) {
  const row = lowestEmpty(target, col);
  if (row < 0) return -1;
  target[row * COLS + col] = player;
  return row;
}

function countLine(target, row, col, dr, dc, player) {
  let count = 1;
  for (const sign of [1, -1]) {
    let r = row + dr * sign;
    let c = col + dc * sign;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && target[r * COLS + c] === player) {
      count += 1;
      r += dr * sign;
      c += dc * sign;
    }
  }
  return count;
}

function winningCells(target, row, col, player) {
  for (const [dr, dc] of DIRS) {
    if (countLine(target, row, col, dr, dc, player) < 4) continue;
    const cells = [];
    for (let k = -3; k <= 3; k += 1) {
      const r = row + dr * k;
      const c = col + dc * k;
      if (r >= 0 && r < ROWS && c >= 0 && c < COLS && target[r * COLS + c] === player) {
        cells.push(r * COLS + c);
      }
    }
    if (cells.length >= 4) return cells;
  }
  return [];
}

function checkWinAt(target, row, col, player) {
  if (row < 0) return false;
  return DIRS.some(([dr, dc]) => countLine(target, row, col, dr, dc, player) >= 4);
}

function countDiscs(target) {
  let red = 0;
  let yellow = 0;
  for (let i = 0; i < target.length; i += 1) {
    if (target[i] === RED) red += 1;
    else if (target[i] === YELLOW) yellow += 1;
  }
  return { red, yellow };
}

function legalColumns(target) {
  const cols = [];
  for (let c = 0; c < COLS; c += 1) {
    if (target[c] === EMPTY) cols.push(c);
  }
  return cols;
}

// 所有可能连成四子的四格窗口
const WINDOWS = [];
for (let r = 0; r < ROWS; r += 1) {
  for (let c = 0; c < COLS; c += 1) {
    for (const [dr, dc] of DIRS) {
      const er = r + dr * 3;
      const ec = c + dc * 3;
      if (er < 0 || er >= ROWS || ec < 0 || ec >= COLS) continue;
      const window = [];
      for (let k = 0; k < 4; k += 1) window.push((r + dr * k) * COLS + (c + dc * k));
      WINDOWS.push(window);
    }
  }
}

/* ---------- 电脑（minimax + alpha-beta） ---------- */
function evaluate(target) {
  let score = 0;
  for (const window of WINDOWS) {
    let red = 0;
    let yellow = 0;
    for (const index of window) {
      if (target[index] === RED) red += 1;
      else if (target[index] === YELLOW) yellow += 1;
    }
    if (red && yellow) continue;
    if (yellow) score += yellow === 1 ? 1 : yellow === 2 ? 12 : 80;
    else if (red) score -= red === 1 ? 1 : red === 2 ? 12 : 80;
  }
  for (let r = 0; r < ROWS; r += 1) {
    const v = target[r * COLS + 3];
    if (v === YELLOW) score += 4;
    else if (v === RED) score -= 4;
  }
  return score;
}

function search(target, player, depth, alpha, beta) {
  const cols = legalColumns(target);
  if (!cols.length) return 0;
  if (depth <= 0) return evaluate(target);
  const ordered = ORDER.filter((col) => cols.includes(col));

  if (player === YELLOW) {
    let best = -Infinity;
    for (const col of ordered) {
      const next = target.slice();
      const row = dropOn(next, col, YELLOW);
      if (checkWinAt(next, row, col, YELLOW)) return 1000000 + depth;
      const value = search(next, RED, depth - 1, alpha, beta);
      if (value > best) best = value;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  let best = Infinity;
  for (const col of ordered) {
    const next = target.slice();
    const row = dropOn(next, col, RED);
    if (checkWinAt(next, row, col, RED)) return -1000000 - depth;
    const value = search(next, YELLOW, depth - 1, alpha, beta);
    if (value < best) best = value;
    if (best < beta) beta = best;
    if (alpha >= beta) break;
  }
  return best;
}

function chooseAIMove() {
  const cols = legalColumns(board);
  if (!cols.length) return null;
  const ordered = ORDER.filter((col) => cols.includes(col));

  // 能直接获胜先获胜
  for (const col of ordered) {
    const next = board.slice();
    const row = dropOn(next, col, YELLOW);
    if (checkWinAt(next, row, col, YELLOW)) return col;
  }
  // 对手下一步能赢则必须堵住
  for (const col of ordered) {
    const next = board.slice();
    const row = dropOn(next, col, RED);
    if (row >= 0 && checkWinAt(next, row, col, RED)) return col;
  }

  const depth = (AI_LEVELS[aiLevel] || AI_LEVELS.normal).depth;
  let bestCol = ordered[0];
  let bestValue = -Infinity;
  for (const col of ordered) {
    const next = board.slice();
    dropOn(next, col, YELLOW);
    const value = search(next, RED, depth - 1, -Infinity, Infinity);
    if (value > bestValue) {
      bestValue = value;
      bestCol = col;
    }
  }
  return bestCol;
}

/* ---------- 界面 ---------- */
function clearHint() {
  clearTimeout(hintTimer);
  hintTimer = null;
  hintText = "";
  hintWarn = false;
}

function setHint(text, warn = false, duration = 1500) {
  hintText = text;
  hintWarn = warn;
  clearTimeout(hintTimer);
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
  hintTimer = setTimeout(() => {
    hintText = "";
    hintWarn = false;
    updateHud();
  }, duration);
}

function updateModeUI() {
  modeButtons.forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  aiLevelRow.hidden = mode !== "ai";
  levelButtons.forEach((button) => button.classList.toggle("active", button.dataset.level === aiLevel));
}

function updateHud() {
  const counts = countDiscs(board);
  redCountEl.textContent = counts.red;
  yellowCountEl.textContent = counts.yellow;
  movesEl.textContent = moveCount;
  moveNo.textContent = state === "playing" ? `第 ${moveCount + 1} 步` : `共 ${moveCount} 步`;
  undoButton.disabled = state !== "playing" || !history.length;

  let label = "准备开始";
  let dot = "disc-dot red";
  if (state === "playing") {
    if (mode === "ai" && turn === YELLOW) {
      label = "电脑思考中…";
      dot = "disc-dot yellow";
    } else {
      label = turn === RED ? "红方落子" : "黄方落子";
      dot = turn === RED ? "disc-dot red" : "disc-dot yellow";
    }
  } else if (state === "over") {
    label = "对局结束";
  }
  turnDot.className = dot;
  turnText.textContent = label;

  if (hintText) {
    boardHint.textContent = hintText;
    boardHint.classList.toggle("warn", hintWarn);
    return;
  }
  boardHint.classList.remove("warn");
  if (state === "playing") {
    boardHint.textContent = mode === "ai" && turn === YELLOW
      ? "电脑思考中…"
      : `${turn === RED ? "红方" : "黄方"}落子 · 点击列上方数字或任意格子落子`;
  } else if (state === "over") {
    boardHint.textContent = "对局结束。点击“再来一局”重新开始。";
  } else {
    boardHint.textContent = DEFAULT_HINT;
  }
}

function render() {
  const wins = new Set(winCells);
  const cells = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const index = r * COLS + c;
      const value = board[index];
      const classes = ["c4cell"];
      if (c === hoverCol && state === "playing") classes.push("hover");
      if (wins.has(index)) classes.push("won");
      const discClass = value === RED ? "red" : value === YELLOW ? "yellow" : "";
      const drop = index === lastCell && value !== EMPTY ? " drop" : "";
      cells.push(
        `<button type="button" class="${classes.join(" ")}" data-col="${c}" data-row="${r}" data-index="${index}" aria-label="第 ${r + 1} 行第 ${c + 1} 列${value === RED ? "，红子" : value === YELLOW ? "，黄子" : "，空"}">${value ? `<span class="disc ${discClass}${drop}"></span>` : ""}</button>`,
      );
    }
  }
  boardEl.innerHTML = cells.join("");
  colButtons.forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.col) === hoverCol);
  });
}

function setHoverCol(col) {
  if (hoverCol === col) return;
  hoverCol = col;
  for (const cell of boardEl.children) {
    cell.classList.toggle("hover", Number(cell.dataset.col) === col && state === "playing");
  }
  colButtons.forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.col) === col);
  });
}

/* ---------- 对局流程 ---------- */
function snapshot() {
  history.push({
    board: board.slice(),
    turn,
    moveCount,
    lastCell,
    winCells: winCells.slice(),
  });
  if (history.length > 300) history.shift();
}

function restore(entry) {
  board = entry.board;
  turn = entry.turn;
  moveCount = entry.moveCount;
  lastCell = entry.lastCell;
  winCells = entry.winCells;
}

function newGame(autoStart = true) {
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();
  board = new Int8Array(ROWS * COLS);
  turn = RED;
  moveCount = 0;
  history = [];
  lastCell = -1;
  winCells = [];
  hoverCol = -1;
  state = autoStart ? "playing" : "ready";

  if (autoStart) {
    overlay.hidden = true;
  } else {
    overlayTitle.textContent = "四子棋";
    overlayCopy.textContent =
      "红方先行，双方轮流选择一列把棋子投入，棋子会落到该列最底部。横、竖、斜任意方向先连成四子者获胜；棋盘下满仍无人连成四子则为平局。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }

  updateModeUI();
  render();
  updateHud();
}

function endGame(winner) {
  state = "over";
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();
  updateHud();

  if (winner === 0) {
    overlayTitle.textContent = "平局！";
    overlayCopy.textContent = `棋盘已下满，双方各 ${countDiscs(board).red} 子。`;
  } else if (mode === "ai") {
    overlayTitle.textContent = winner === RED ? "你赢了！" : "电脑获胜";
    overlayCopy.textContent = `${winner === RED ? "红方" : "黄方"}连成四子 · 共 ${moveCount} 步`;
  } else {
    overlayTitle.textContent = `${winner === RED ? "红方" : "黄方"}获胜！`;
    overlayCopy.textContent = `连成四子 · 共 ${moveCount} 步`;
  }
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  if (winner === RED || winner === 0) beep(660, 0.12, "triangle", 0.04);
  else beep(360, 0.14, "triangle", 0.04);
  setTimeout(() => beep(winner === YELLOW ? 300 : 880, 0.16, "triangle", 0.04), 110);
}

function maybeScheduleAI() {
  if (mode !== "ai" || state !== "playing" || turn !== YELLOW) return;
  aiToken += 1;
  const token = aiToken;
  clearTimeout(aiTimer);
  aiTimer = setTimeout(() => {
    if (token !== aiToken || state !== "playing" || turn !== YELLOW) return;
    const col = chooseAIMove();
    if (col != null) doMove(col, true);
  }, 280);
}

function doMove(col, fromAI = false) {
  if (state !== "playing" || col < 0 || col >= COLS) return false;
  if (mode === "ai") {
    if (turn === YELLOW && !fromAI) return false;
    if (turn === RED && fromAI) return false;
  }

  const row = lowestEmpty(board, col);
  if (row < 0) {
    if (!fromAI) {
      setHint("这一列已经满了，换一列吧。", true, 1400);
      beep(150, 0.07, "sawtooth", 0.035, 100);
    }
    return false;
  }

  snapshot();
  const player = turn;
  const index = row * COLS + col;
  board[index] = player;
  moveCount += 1;
  lastCell = index;
  hoverCol = -1;
  clearHint();
  beep(player === RED ? 520 : 420, 0.05, "triangle", 0.035, player === RED ? 640 : 520);

  const cells = winningCells(board, row, col, player);
  if (cells.length >= 4) {
    winCells = cells;
    render();
    updateHud();
    animateWin(cells);
    endGame(player);
    return true;
  }
  if (moveCount === ROWS * COLS) {
    render();
    updateHud();
    endGame(0);
    return true;
  }

  turn = player === RED ? YELLOW : RED;
  render();
  updateHud();
  maybeScheduleAI();
  return true;
}

function animateWin(cells) {
  cells.forEach((index, order) => {
    const el = boardEl.children[index];
    if (el) el.style.animationDelay = "0s";
    setTimeout(() => {
      if (state === "over") return;
    }, order * 20);
  });
}

function undo() {
  if (state !== "playing" || !history.length) return;
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  restore(history.pop());
  while (mode === "ai" && turn === YELLOW && history.length) {
    restore(history.pop());
  }
  clearHint();
  render();
  updateHud();
  beep(300, 0.06, "triangle", 0.03);
  maybeScheduleAI();
}

/* ---------- 事件 ---------- */
colButtonsEl.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-col]");
  if (!button) return;
  doMove(Number(button.dataset.col));
});

boardEl.addEventListener("click", (event) => {
  const cell = event.target.closest(".c4cell");
  if (!cell) return;
  doMove(Number(cell.dataset.col));
});

boardEl.addEventListener("pointerover", (event) => {
  if (event.pointerType === "touch") return;
  const cell = event.target.closest(".c4cell");
  if (cell) setHoverCol(Number(cell.dataset.col));
});

boardEl.addEventListener("pointerleave", () => setHoverCol(-1));

colButtonsEl.addEventListener("pointerover", (event) => {
  if (event.pointerType === "touch") return;
  const button = event.target.closest("button[data-col]");
  if (button) setHoverCol(Number(button.dataset.col));
});

colButtonsEl.addEventListener("pointerleave", () => setHoverCol(-1));

undoButton.addEventListener("click", undo);

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    newGame(false);
  });
});

levelButtons.forEach((button) => {
  button.addEventListener("click", () => {
    aiLevel = button.dataset.level;
    levelButtons.forEach((item) => item.classList.toggle("active", item === button));
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "u") {
    event.preventDefault();
    undo();
    return;
  }
  if (/^[1-7]$/.test(key)) {
    event.preventDefault();
    doMove(Number(key) - 1);
    return;
  }
  if ((event.key === " " || event.key === "Enter") && state !== "playing") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
