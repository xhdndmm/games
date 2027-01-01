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
const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const AI_LEVELS = {
  easy: { label: "入门", depth: 2 },
  normal: { label: "标准", depth: 4 },
  hard: { label: "进阶", depth: 6 },
};
const DEFAULT_HINT = "黑方先行。点击棋子，再点目标格；有吃子时必须吃，连跳要继续。";

let board = new Int8Array(64);
let turn = BLACK;
let chain = null;
let selected = -1;
let movesCount = 0;
let lastMove = -1;
let state = "ready"; // ready / playing / over
let mode = "pvp"; // pvp / ai
let aiLevel = "normal";
let history = [];
let soundOn = true;
let cells = [];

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
function colorOf(piece) {
  return piece > 2 ? piece - 2 : piece;
}

function isKing(piece) {
  return piece > 2;
}

function pieceOf(color, king) {
  return king ? color + 2 : color;
}

function dirsFor(piece) {
  if (isKing(piece)) return DIAGONALS;
  return colorOf(piece) === BLACK ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
}

function getPieceMoves(target, from, includeSimple) {
  const piece = target[from];
  const captures = [];
  const simple = [];
  if (!piece) return { captures, simple };
  const row = Math.floor(from / 8);
  const col = from % 8;
  const color = colorOf(piece);

  for (const [dr, dc] of dirsFor(piece)) {
    const midRow = row + dr;
    const midCol = col + dc;
    if (midRow >= 0 && midRow < 8 && midCol >= 0 && midCol < 8) {
      const midIndex = midRow * 8 + midCol;
      const midPiece = target[midIndex];
      const toRow = row + 2 * dr;
      const toCol = col + 2 * dc;
      if (
        midPiece &&
        colorOf(midPiece) !== color &&
        toRow >= 0 &&
        toRow < 8 &&
        toCol >= 0 &&
        toCol < 8 &&
        !target[toRow * 8 + toCol]
      ) {
        captures.push({ from, to: toRow * 8 + toCol, mid: midIndex });
      }
    }
    if (includeSimple) {
      const toRow = row + dr;
      const toCol = col + dc;
      if (toRow >= 0 && toRow < 8 && toCol >= 0 && toCol < 8 && !target[toRow * 8 + toCol]) {
        simple.push({ from, to: toRow * 8 + toCol, mid: null });
      }
    }
  }
  return { captures, simple };
}

function getStepMoves(target, player, chainPiece) {
  if (chainPiece != null) {
    return getPieceMoves(target, chainPiece, false).captures;
  }
  const captures = [];
  const simple = [];
  for (let i = 0; i < 64; i += 1) {
    const piece = target[i];
    if (!piece || colorOf(piece) !== player) continue;
    const result = getPieceMoves(target, i, true);
    captures.push(...result.captures);
    simple.push(...result.simple);
  }
  return captures.length ? captures : simple;
}

function applyStep(target, move, player) {
  const next = target.slice();
  const piece = target[move.from];
  const color = colorOf(piece);
  const destRow = Math.floor(move.to / 8);
  const wasKing = isKing(piece);
  let promoted = false;
  if (!wasKing) {
    if (color === BLACK && destRow === 0) promoted = true;
    if (color === WHITE && destRow === 7) promoted = true;
  }

  next[move.from] = 0;
  if (move.mid != null) next[move.mid] = 0;
  next[move.to] = pieceOf(color, wasKing || promoted);

  let nextChain = null;
  if (move.mid != null && !promoted) {
    const more = getPieceMoves(next, move.to, false).captures;
    if (more.length) nextChain = move.to;
  }

  return {
    board: next,
    chain: nextChain,
    nextPlayer: nextChain != null ? player : 3 - player,
    promoted,
  };
}

function countPieces(target) {
  let black = 0;
  let white = 0;
  for (let i = 0; i < 64; i += 1) {
    const piece = target[i];
    if (!piece) continue;
    if (colorOf(piece) === BLACK) black += 1;
    else white += 1;
  }
  return { black, white };
}

/* ---------- 电脑（minimax + alpha-beta） ---------- */
function evaluate(target) {
  let score = 0; // 正数对白方（电脑）有利
  for (let i = 0; i < 64; i += 1) {
    const piece = target[i];
    if (!piece) continue;
    const color = colorOf(piece);
    const row = Math.floor(i / 8);
    const col = i % 8;
    let value = isKing(piece) ? 180 : 100;
    if (!isKing(piece)) {
      value += color === WHITE ? row * 5 : (7 - row) * 5;
    }
    if (col >= 2 && col <= 5) value += 4;
    if (color === WHITE) score += value;
    else score -= value;
  }
  return score;
}

function search(target, player, chainPiece, depth, alpha, beta) {
  const moves = getStepMoves(target, player, chainPiece);
  if (!moves.length) {
    return player === WHITE ? -100000 - depth : 100000 + depth;
  }
  if (depth <= 0) return evaluate(target);

  if (player === WHITE) {
    let best = -Infinity;
    for (const move of moves) {
      const next = applyStep(target, move, player);
      const value = search(next.board, next.nextPlayer, next.chain, depth - 1, alpha, beta);
      if (value > best) best = value;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of moves) {
    const next = applyStep(target, move, player);
    const value = search(next.board, next.nextPlayer, next.chain, depth - 1, alpha, beta);
    if (value < best) best = value;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

function chooseAIMove() {
  const moves = getStepMoves(board, turn, chain);
  if (!moves.length) return null;
  const depth = (AI_LEVELS[aiLevel] || AI_LEVELS.normal).depth;

  let bestMove = moves[0];
  let bestValue = -Infinity;
  for (const move of moves) {
    const next = applyStep(board, move, turn);
    const value = search(next.board, next.nextPlayer, next.chain, depth - 1, -Infinity, Infinity);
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
    const row = Math.floor(index / 8);
    const col = index % 8;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = `ccell ${(row + col) % 2 === 1 ? "dark" : "light"}`;
    cell.innerHTML = '<span class="piece"></span>';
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
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hintText = "";
    hintWarn = false;
    updateHud();
  }, duration);
  updateHud();
}

function readyOverlayCopy() {
  const base =
    "黑先白后，只走深色格。普通棋子向前斜走一格；跳过相邻敌子落到空格即可吃掉它。有吃子机会时必须吃，连跳要一直跳到不能再跳。到达对方底线升为王，王可以前后移动。";
  if (mode !== "ai") return base;
  return `${base}\n人机模式：你执黑先行，电脑执白（强度：${AI_LEVELS[aiLevel].label}）。`;
}

function updateModeUI() {
  modeButtons.forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  aiLevelRow.hidden = mode !== "ai";
  levelButtons.forEach((button) => button.classList.toggle("active", button.dataset.level === aiLevel));
}

function updateHud() {
  const counts = countPieces(board);
  blackCountEl.textContent = counts.black;
  whiteCountEl.textContent = counts.white;
  movesEl.textContent = movesCount;

  let label = "准备开始";
  let dot = "stone-dot black";
  if (state === "playing") {
    if (mode === "ai" && turn === WHITE) {
      label = "电脑思考中…";
      dot = "stone-dot white";
    } else if (chain != null) {
      label = "继续连跳";
      dot = turn === BLACK ? "stone-dot black" : "stone-dot white";
    } else {
      label = turn === BLACK ? "黑方落子" : "白方落子";
      dot = turn === BLACK ? "stone-dot black" : "stone-dot white";
    }
  } else if (state === "over") {
    label = "对局结束";
  }

  turnDot.className = dot;
  turnText.textContent = label;
  moveNo.textContent = state === "playing" ? `第 ${movesCount + 1} 步` : `共 ${movesCount} 步`;
  undoButton.disabled = state !== "playing" || !history.length;

  if (hintText) {
    boardHint.textContent = hintText;
    boardHint.classList.toggle("warn", hintWarn);
    return;
  }

  boardHint.classList.remove("warn");
  if (state === "playing") {
    if (mode === "ai" && turn === WHITE) boardHint.textContent = "电脑思考中…";
    else if (chain != null) boardHint.textContent = "必须继续连跳：点击高亮落点。";
    else if (turn === BLACK) boardHint.textContent = "黑方落子：点击棋子，再点目标格。";
    else boardHint.textContent = "白方落子：点击棋子，再点目标格。";
  } else if (state === "over") {
    boardHint.textContent = "对局结束。点击“再来一局”重新开始。";
  } else {
    boardHint.textContent = DEFAULT_HINT;
  }
}

function render() {
  if (chain != null) selected = chain;
  const moves = state === "playing" ? getStepMoves(board, turn, chain) : [];
  if (selected >= 0) {
    const piece = board[selected];
    if (!piece || colorOf(piece) !== turn || !moves.some((move) => move.from === selected)) {
      if (chain == null) selected = -1;
    }
  }
  const targets = new Map();
  if (selected >= 0) {
    for (const move of moves) {
      if (move.from === selected) targets.set(move.to, move.mid != null);
    }
  }

  for (let index = 0; index < 64; index += 1) {
    const cell = cells[index];
    const piece = board[index];
    const pieceEl = cell.querySelector(".piece");
    const isDark = (Math.floor(index / 8) + (index % 8)) % 2 === 1;

    if (!isDark) {
      cell.className = "ccell light";
      pieceEl.className = "piece";
      continue;
    }

    const classes = ["ccell", "dark"];
    if (index === selected) classes.push("selected");
    if (targets.has(index)) {
      classes.push("target");
      if (targets.get(index)) classes.push("capture");
    }
    if (index === lastMove && piece) classes.push("last");
    cell.className = classes.filter(Boolean).join(" ");

    if (!piece) {
      pieceEl.className = "piece";
    } else {
      const color = colorOf(piece) === BLACK ? "black" : "white";
      pieceEl.className = `piece ${color}${isKing(piece) ? " king" : ""}`;
    }
  }

  updateHud();
}

function updateAll() {
  render();
}

/* ---------- 对局流程 ---------- */
function snapshot() {
  history.push({
    board: board.slice(),
    turn,
    chain,
    moves: movesCount,
    lastMove,
  });
  if (history.length > 400) history.shift();
}

function restore(entry) {
  board = entry.board;
  turn = entry.turn;
  chain = entry.chain;
  movesCount = entry.moves;
  lastMove = entry.lastMove;
  selected = chain != null ? chain : -1;
}

function newGame(autoStart = true) {
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();

  board = new Int8Array(64);
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if ((row + col) % 2 !== 1) continue;
      if (row < 3) board[row * 8 + col] = WHITE;
      else if (row > 4) board[row * 8 + col] = BLACK;
    }
  }
  turn = BLACK;
  chain = null;
  selected = -1;
  movesCount = 0;
  lastMove = -1;
  history = [];

  state = autoStart ? "playing" : "ready";

  if (autoStart) {
    overlay.hidden = true;
  } else {
    overlayTitle.textContent = "西洋跳棋";
    overlayCopy.textContent = readyOverlayCopy();
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }

  updateModeUI();
  updateAll();
}

function endGame(winner) {
  state = "over";
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();
  const counts = countPieces(board);
  overlayTitle.textContent = `${winner === BLACK ? "黑方" : "白方"}获胜`;
  overlayCopy.textContent = `黑 ${counts.black} 子 · 白 ${counts.white} 子 · 共 ${movesCount} 步`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  updateAll();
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
  }, 360);
}

function aiMove() {
  if (state !== "playing" || mode !== "ai" || turn !== WHITE) return;
  const move = chooseAIMove();
  if (!move) return;
  doStep(move, true);
}

function doStep(move, fromAI = false) {
  if (state !== "playing") return false;
  if (mode === "ai") {
    if (turn === WHITE && !fromAI) return false;
    if (turn === BLACK && fromAI) return false;
  }

  const legalMoves = getStepMoves(board, turn, chain);
  const legal = legalMoves.find(
    (item) => item.from === move.from && item.to === move.to && item.mid === move.mid,
  );
  if (!legal) {
    if (!fromAI) setHint("这一步不合法。", true, 1300);
    return false;
  }

  snapshot();
  const player = turn;
  const result = applyStep(board, legal, player);
  board = result.board;
  chain = result.chain;
  turn = result.nextPlayer;
  movesCount += 1;
  lastMove = legal.to;
  selected = chain != null ? chain : -1;

  if (legal.mid != null) {
    beep(520, 0.05, "triangle", 0.04, 760);
  } else {
    beep(440, 0.04, "triangle", 0.03);
  }

  if (result.promoted) {
    setHint("升王！", false, 1000);
    beep(700, 0.08, "triangle", 0.04, 940);
  } else {
    clearHint();
  }

  if (chain != null) {
    updateAll();
    maybeScheduleAI();
    return true;
  }

  const nextMoves = getStepMoves(board, turn, null);
  if (!nextMoves.length) {
    endGame(player);
    return true;
  }

  updateAll();
  maybeScheduleAI();
  return true;
}

function onCellClick(index) {
  if (state !== "playing") return;
  if (mode === "ai" && turn === WHITE) {
    setHint("电脑思考中，请稍候…", false, 900);
    return;
  }

  const moves = getStepMoves(board, turn, chain);
  const piece = board[index];

  if (chain != null) {
    const move = moves.find((item) => item.to === index);
    if (move) doStep(move);
    else if (piece && colorOf(piece) === turn) setHint("必须继续连跳，请点击高亮落点。", true, 1300);
    else setHint("必须继续连跳。", true, 1200);
    return;
  }

  if (piece && colorOf(piece) === turn) {
    if (!moves.some((item) => item.from === index)) {
      setHint("这个棋子现在不能移动。", true, 1200);
      beep(150, 0.06, "sawtooth", 0.03, 100);
      return;
    }
    selected = selected === index ? -1 : index;
    beep(520, 0.035, "sine", 0.025);
    updateAll();
    return;
  }

  if (selected >= 0) {
    const move = moves.find((item) => item.from === selected && item.to === index);
    if (move) {
      doStep(move);
      return;
    }
    setHint("不能这样走：斜走一格，或跳过相邻敌子落到空格。", true, 1500);
    beep(150, 0.06, "sawtooth", 0.03, 100);
  }
}

function undo() {
  if (state !== "playing" || !history.length) return;
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;

  restore(history.pop());
  while (mode === "ai" && (turn !== BLACK || chain !== null) && history.length) {
    restore(history.pop());
  }
  if (chain != null) selected = chain;
  else selected = -1;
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
