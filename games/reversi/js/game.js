const boardEl = document.querySelector("#board");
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
const blackCountEl = document.querySelector("#black-count");
const whiteCountEl = document.querySelector("#white-count");
const movesEl = document.querySelector("#moves");
const modeButtons = document.querySelectorAll("#mode-picker .difficulty-button");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");
const aiLevelRow = document.querySelector("#ai-level-row");

const BLACK = 1;
const WHITE = 2;
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const WEIGHTS = [
  120, -20, 20, 5, 5, 20, -20, 120,
  -20, -40, -5, -5, -5, -5, -40, -20,
  20, -5, 15, 3, 3, 15, -5, 20,
  5, -5, 3, 3, 3, 3, -5, 5,
  5, -5, 3, 3, 3, 3, -5, 5,
  20, -5, 15, 3, 3, 15, -5, 20,
  -20, -40, -5, -5, -5, -5, -40, -20,
  120, -20, 20, 5, 5, 20, -20, 120,
];
const AI_LEVELS = {
  easy: { label: "入门", depth: 1 },
  normal: { label: "标准", depth: 3 },
  hard: { label: "进阶", depth: 4 },
};
const DEFAULT_HINT = "黑先。点击小圆点落子，夹住并翻转对方棋子。";

let board = new Int8Array(64);
let turn = BLACK;
let moveCount = 0;
let state = "ready"; // ready / playing / over
let mode = "pvp"; // pvp / ai
let aiLevel = "normal";
let history = [];
let lastMove = -1;
let soundOn = true;
let hintText = "";
let hintWarn = false;
let hintTimer = null;
let aiTimer = null;
let aiToken = 0;
let cells = [];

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

/* ---------- 规则 ---------- */
function pointName(index) {
  return `${"ABCDEFGH"[index % 8]}${8 - Math.floor(index / 8)}`;
}

function stoneName(player) {
  return player === BLACK ? "黑方" : "白方";
}

function findFlips(target, index, player) {
  if (target[index] !== 0) return null;
  const x = index % 8;
  const y = Math.floor(index / 8);
  const opponent = 3 - player;
  const flips = [];

  for (const [dx, dy] of DIRS) {
    const line = [];
    let cx = x + dx;
    let cy = y + dy;
    while (cx >= 0 && cx < 8 && cy >= 0 && cy < 8 && target[cy * 8 + cx] === opponent) {
      line.push(cy * 8 + cx);
      cx += dx;
      cy += dy;
    }
    if (line.length && cx >= 0 && cx < 8 && cy >= 0 && cy < 8 && target[cy * 8 + cx] === player) {
      flips.push(...line);
    }
  }

  return flips.length ? flips : null;
}

function legalMoves(target, player) {
  const list = [];
  for (let i = 0; i < 64; i += 1) {
    if (target[i] === 0 && findFlips(target, i, player)) list.push(i);
  }
  return list;
}

function countMoves(target, player) {
  let count = 0;
  for (let i = 0; i < 64; i += 1) {
    if (target[i] === 0 && findFlips(target, i, player)) count += 1;
  }
  return count;
}

function applyToBoard(target, index, player) {
  const flips = findFlips(target, index, player);
  if (!flips) return null;
  const next = target.slice();
  next[index] = player;
  for (const stone of flips) next[stone] = player;
  return { board: next, flips };
}

function countStones(target) {
  let black = 0;
  let white = 0;
  for (let i = 0; i < 64; i += 1) {
    if (target[i] === BLACK) black += 1;
    else if (target[i] === WHITE) white += 1;
  }
  return { black, white };
}

/* ---------- 电脑（minimax + alpha-beta） ---------- */
function evaluate(target, aiColor) {
  const opponent = 3 - aiColor;
  let aiPos = 0;
  let oppPos = 0;
  let aiCount = 0;
  let oppCount = 0;
  for (let i = 0; i < 64; i += 1) {
    if (target[i] === aiColor) {
      aiPos += WEIGHTS[i];
      aiCount += 1;
    } else if (target[i] === opponent) {
      oppPos += WEIGHTS[i];
      oppCount += 1;
    }
  }
  const aiMob = countMoves(target, aiColor);
  const oppMob = countMoves(target, opponent);
  if (aiMob === 0 && oppMob === 0) return (aiCount - oppCount) * 1000;

  const filled = aiCount + oppCount;
  const discWeight = filled > 52 ? 25 : 2;
  return (aiPos - oppPos) + (aiMob - oppMob) * 9 + (aiCount - oppCount) * discWeight;
}

function finalScore(target, aiColor) {
  const opponent = 3 - aiColor;
  let aiCount = 0;
  let oppCount = 0;
  for (let i = 0; i < 64; i += 1) {
    if (target[i] === aiColor) aiCount += 1;
    else if (target[i] === opponent) oppCount += 1;
  }
  return (aiCount - oppCount) * 1000;
}

function search(target, player, depth, alpha, beta, aiColor) {
  if (depth <= 0) return evaluate(target, aiColor);

  const moves = legalMoves(target, player);
  if (!moves.length) {
    if (!legalMoves(target, 3 - player).length) return finalScore(target, aiColor);
    return search(target, 3 - player, depth, alpha, beta, aiColor);
  }

  moves.sort((a, b) => WEIGHTS[b] - WEIGHTS[a]);

  if (player === aiColor) {
    let best = -Infinity;
    for (const move of moves) {
      const next = applyToBoard(target, move, player).board;
      const value = search(next, 3 - player, depth - 1, alpha, beta, aiColor);
      if (value > best) best = value;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of moves) {
    const next = applyToBoard(target, move, player).board;
    const value = search(next, 3 - player, depth - 1, alpha, beta, aiColor);
    if (value < best) best = value;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

function chooseAIMove() {
  const moves = legalMoves(board, WHITE);
  if (!moves.length) return null;
  const depth = (AI_LEVELS[aiLevel] || AI_LEVELS.normal).depth;
  moves.sort((a, b) => WEIGHTS[b] - WEIGHTS[a]);

  let bestMove = moves[0];
  let bestValue = -Infinity;
  for (const move of moves) {
    const next = applyToBoard(board, move, WHITE).board;
    const value = search(next, BLACK, depth - 1, -Infinity, Infinity, WHITE);
    if (value > bestValue) {
      bestValue = value;
      bestMove = move;
    }
  }
  return bestMove;
}

/* ---------- 界面 ---------- */
function buildBoard() {
  boardEl.innerHTML = "";
  cells = [];
  for (let index = 0; index < 64; index += 1) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "rcell";
    cell.setAttribute("aria-label", pointName(index));
    cell.innerHTML = '<span class="disc"></span>';
    cell.addEventListener("click", () => onCellClick(index));
    boardEl.appendChild(cell);
    cells.push(cell);
  }
}

function clearHint() {
  clearTimeout(hintTimer);
  hintTimer = null;
  hintText = "";
  hintWarn = false;
}

function setHint(text, warn = false, duration = 1500) {
  hintText = text;
  hintWarn = warn;
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hintText = "";
    hintWarn = false;
    updateHud();
  }, duration);
}

function readyOverlayCopy() {
  const base =
    "黑先白后。落子后横、竖、斜方向夹住的对方棋子都会翻转成己方颜色；无处可下时自动停一手，棋盘下满或无棋可下时棋子多者获胜。";
  if (mode !== "ai") return base;
  return `${base}\n人机模式：你执黑先行，电脑执白（强度：${AI_LEVELS[aiLevel].label}）。`;
}

function updateModeUI() {
  modeButtons.forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  aiLevelRow.hidden = mode !== "ai";
  levelButtons.forEach((button) => button.classList.toggle("active", button.dataset.level === aiLevel));
}

function updateHud() {
  const counts = countStones(board);
  blackCountEl.textContent = counts.black;
  whiteCountEl.textContent = counts.white;
  movesEl.textContent = moveCount;

  let label = "准备开始";
  let dot = "stone-dot black";
  if (state === "playing") {
    if (mode === "ai" && turn === WHITE) {
      label = "电脑思考中…";
      dot = "stone-dot white";
    } else {
      label = turn === BLACK ? "黑方落子" : "白方落子";
      dot = turn === BLACK ? "stone-dot black" : "stone-dot white";
    }
  } else if (state === "over") {
    label = "对局结束";
  }

  turnDot.className = dot;
  turnText.textContent = label;
  moveNo.textContent = state === "playing" ? `第 ${moveCount + 1} 手` : `共 ${moveCount} 手`;
  undoButton.disabled = state !== "playing" || !history.length;

  if (hintText) {
    boardHint.textContent = hintText;
    boardHint.classList.toggle("warn", hintWarn);
    return;
  }

  boardHint.classList.remove("warn");
  if (state === "playing") {
    let text =
      mode === "ai" && turn === WHITE
        ? "电脑思考中…"
        : `${turn === BLACK ? "黑方" : "白方"}落子`;
    if (lastMove >= 0) text += ` · 上一手 ${pointName(lastMove)}`;
    boardHint.textContent = text;
  } else if (state === "over") {
    boardHint.textContent = "对局结束。点击“再来一局”重新开始。";
  } else {
    boardHint.textContent = DEFAULT_HINT;
  }
}

function render() {
  const showHints =
    state === "playing" && mode === "pvp" || (state === "playing" && mode === "ai" && turn === BLACK);
  const hints = showHints ? new Set(legalMoves(board, turn)) : new Set();

  for (let index = 0; index < 64; index += 1) {
    const cell = cells[index];
    const disc = cell.querySelector(".disc");
    const value = board[index];
    disc.className = `disc${value === BLACK ? " black" : value === WHITE ? " white" : ""}`;
    cell.classList.toggle("hint", hints.has(index));
    cell.classList.toggle("last", index === lastMove && value !== 0);
  }
  updateHud();
}

function updateAll() {
  render();
}

function animateFlips(flips) {
  flips.forEach((index, order) => {
    setTimeout(() => {
      const disc = cells[index].querySelector(".disc");
      if (!disc || !disc.classList.contains("black") && !disc.classList.contains("white")) return;
      disc.classList.remove("flip");
      void disc.offsetWidth;
      disc.classList.add("flip");
      setTimeout(() => disc.classList.remove("flip"), 380);
    }, order * 25);
  });
}

/* ---------- 对局流程 ---------- */
function snapshot() {
  history.push({
    board: board.slice(),
    turn,
    moveCount,
    lastMove,
  });
  if (history.length > 300) history.shift();
}

function restore(entry) {
  board = entry.board;
  turn = entry.turn;
  moveCount = entry.moveCount;
  lastMove = entry.lastMove;
}

function newGame(autoStart = true) {
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();

  board = new Int8Array(64);
  // 官方 Othello 开局：d4/e5 白子，e4/d5 黑子，黑先
  board[27] = WHITE;
  board[36] = WHITE;
  board[28] = BLACK;
  board[35] = BLACK;
  turn = BLACK;
  moveCount = 0;
  history = [];
  lastMove = -1;
  state = autoStart ? "playing" : "ready";

  if (autoStart) {
    overlay.hidden = true;
  } else {
    overlayTitle.textContent = "黑白棋";
    overlayCopy.textContent = readyOverlayCopy();
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }

  updateModeUI();
  updateAll();
}

function endGame() {
  state = "over";
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();

  const counts = countStones(board);
  const diff = counts.black - counts.white;
  const empty = 64 - counts.black - counts.white;
  if (diff > 0) {
    overlayTitle.textContent = `黑方胜 ${diff + empty} 子`;
  } else if (diff < 0) {
    overlayTitle.textContent = `白方胜 ${-diff + empty} 子`;
  } else {
    overlayTitle.textContent = empty ? "平局（空格不计）" : "平局";
  }
  overlayCopy.textContent = `黑 ${counts.black} 子 · 白 ${counts.white} 子 · 共 ${moveCount} 手`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(660, 0.12, "triangle", 0.04);
  setTimeout(() => beep(880, 0.16, "triangle", 0.04), 110);
}

function maybeScheduleAI() {
  if (mode !== "ai" || state !== "playing" || turn !== WHITE) return;
  aiToken += 1;
  const token = aiToken;
  clearTimeout(aiTimer);
  aiTimer = setTimeout(() => {
    if (token !== aiToken || state !== "playing" || turn !== WHITE) return;
    aiMove();
  }, 340);
}

function aiMove() {
  if (state !== "playing" || mode !== "ai" || turn !== WHITE) return;
  const move = chooseAIMove();
  if (move == null) return;
  doMove(move, true);
}

function doMove(index, fromAI = false) {
  if (state !== "playing") return false;
  if (mode === "ai") {
    if (turn === WHITE && !fromAI) return false;
    if (turn === BLACK && fromAI) return false;
  }

  const result = applyToBoard(board, index, turn);
  if (!result) {
    if (!fromAI) {
      setHint("这里不能落子：必须夹住至少一颗对方棋子。", true, 1500);
      beep(150, 0.08, "sawtooth", 0.035, 100);
    }
    return false;
  }

  snapshot();
  const player = turn;
  board = result.board;
  lastMove = index;
  moveCount += 1;
  clearHint();

  if (result.flips.length) {
    beep(520, 0.05, "triangle", 0.035);
    setTimeout(() => beep(640, 0.05, "triangle", 0.03), 55);
  } else {
    beep(520, 0.05, "triangle", 0.035);
  }

  const next = 3 - player;
  let passNote = "";

  if (legalMoves(board, next).length) {
    turn = next;
  } else if (legalMoves(board, player).length) {
    turn = player;
    passNote = `${stoneName(next)}无处可下，自动停一手`;
  } else {
    turn = next;
    endGame();
    updateAll();
    animateFlips(result.flips);
    return true;
  }

  updateAll();
  if (passNote) setHint(passNote, false, 1700);
  animateFlips(result.flips);
  maybeScheduleAI();
  return true;
}

function onCellClick(index) {
  if (state !== "playing") return;
  if (mode === "ai" && turn === WHITE) {
    setHint("电脑思考中，请稍候…", false, 900);
    return;
  }
  doMove(index);
}

function undo() {
  if (state !== "playing" || !history.length) return;
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  restore(history.pop());
  while (mode === "ai" && turn === WHITE && history.length) {
    restore(history.pop());
  }
  clearHint();
  updateAll();
  beep(300, 0.06, "triangle", 0.03);
}

/* ---------- 事件 ---------- */
startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
undoButton.addEventListener("click", undo);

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
    updateModeUI();
    if (state === "ready") overlayCopy.textContent = readyOverlayCopy();
    setHint(`电脑强度：${AI_LEVELS[aiLevel].label}`, false, 1200);
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "u") {
    event.preventDefault();
    undo();
    return;
  }
  if (event.key === " ") {
    if (state === "ready" || state === "over") {
      event.preventDefault();
      newGame(true);
    }
  }
});

buildBoard();
newGame(false);
