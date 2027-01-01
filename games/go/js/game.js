const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;

const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const turnDot = document.querySelector("#turn-dot");
const turnText = document.querySelector("#turn-text");
const moveNo = document.querySelector("#move-no");
const movesEl = document.querySelector("#moves");
const capturedBlackEl = document.querySelector("#captured-black");
const capturedWhiteEl = document.querySelector("#captured-white");
const boardHint = document.querySelector("#board-hint");
const scoringPanel = document.querySelector("#scoring");
const scoreBlackEl = document.querySelector("#score-black");
const scoreWhiteEl = document.querySelector("#score-white");
const confirmScoreButton = document.querySelector("#confirm-score");
const resumeButton = document.querySelector("#resume");
const actionsEl = document.querySelector("#actions");
const undoButton = document.querySelector("#undo");
const passButton = document.querySelector("#pass");
const resignButton = document.querySelector("#resign");
const soundButton = document.querySelector("#sound");
const sizeButtons = document.querySelectorAll("#size-picker .difficulty-button");
const modeButtons = document.querySelectorAll("#mode-picker .difficulty-button");
const aiLevelRow = document.querySelector("#ai-level-row");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;
const KOMI = 7.5;
const LETTERS = "ABCDEFGHJKLMNOPQRST";

const HOSHI = {
  9: [[2, 2], [6, 2], [2, 6], [6, 6], [4, 4]],
  13: [[3, 3], [9, 3], [3, 9], [9, 9], [6, 6]],
};

let size = 19;
let pad = 46;
let spacing = 34;
let radius = 15;
let hoshi = [];
let adj = [];

let board = new Int8Array(19 * 19);
let dead = new Set();
let territory = new Int8Array(19 * 19);
let positions = new Set();
let history = [];
let turn = BLACK;
let capturedByBlack = 0;
let capturedByWhite = 0;
let lastMove = -1;
let passCount = 0;
let moveCount = 0;
let state = "ready"; // ready / playing / scoring / over
let mode = "pvp"; // pvp / ai
let aiLevel = "normal"; // easy / normal / hard
let hover = -1;
let currentScore = { black: 0, white: 0 };
let soundOn = true;

let hintText = "";
let hintWarn = false;
let hintTimer = null;

let aiToken = 0;
let aiTimer = null;

/* ---------- 棋盘几何 ---------- */
function buildGeometry() {
  pad = size === 19 ? 46 : size === 13 ? 52 : 62;
  spacing = (W - pad * 2) / (size - 1);
  radius = spacing * 0.46;

  const total = size * size;
  adj = Array.from({ length: total }, (_, index) => {
    const x = index % size;
    const y = Math.floor(index / size);
    const list = [];
    if (x > 0) list.push(index - 1);
    if (x < size - 1) list.push(index + 1);
    if (y > 0) list.push(index - size);
    if (y < size - 1) list.push(index + size);
    return list;
  });

  if (size === 19) {
    const lines = [3, 9, 15];
    hoshi = [];
    for (const y of lines) for (const x of lines) hoshi.push([x, y]);
  } else {
    hoshi = HOSHI[size];
  }
}

function pointName(index) {
  const x = index % size;
  const y = Math.floor(index / size);
  return `${LETTERS[x]}${size - y}`;
}

/* ---------- 规则引擎 ---------- */
function groupInfo(target, start) {
  const color = target[start];
  const stones = [];
  const liberties = new Set();
  const seen = new Set([start]);
  const stack = [start];

  while (stack.length) {
    const point = stack.pop();
    stones.push(point);
    for (const next of adj[point]) {
      if (target[next] === EMPTY) {
        liberties.add(next);
      } else if (target[next] === color && !seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }

  return { stones, liberties };
}

// 在棋盘副本上尝试落子：先提对方无气之子，再检查自己是否自杀
function computeMove(target, point, color) {
  if (point < 0 || point >= size * size) return { ok: false, reason: "超出棋盘" };
  if (target[point] !== EMPTY) return { ok: false, reason: "这里已经有棋子了" };

  const next = target.slice();
  next[point] = color;
  const opponent = 3 - color;
  let captured = 0;
  const processed = new Set();

  for (const neighbor of adj[point]) {
    if (next[neighbor] === opponent && !processed.has(neighbor)) {
      const group = groupInfo(next, neighbor);
      for (const stone of group.stones) processed.add(stone);
      if (group.liberties.size === 0) {
        for (const stone of group.stones) next[stone] = EMPTY;
        captured += group.stones.length;
      }
    }
  }

  const own = groupInfo(next, point);
  if (own.liberties.size === 0) {
    return { ok: false, reason: "禁入点：不能自杀（禁着点）" };
  }

  return { ok: true, board: next, captured };
}

function tryLegal(target, point, color, seenPositions) {
  const result = computeMove(target, point, color);
  if (!result.ok) return result;
  if (seenPositions.has(result.board.join(""))) {
    return { ok: false, reason: "打劫：禁止全局同形再现" };
  }
  return result;
}

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.06, type = "sine", volume = 0.04, slideTo = 0) {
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

/* ---------- 状态与 HUD ---------- */
function clearHint() {
  hintText = "";
  hintWarn = false;
  clearTimeout(hintTimer);
  hintTimer = null;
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

function updateHud() {
  movesEl.textContent = moveCount;
  capturedBlackEl.textContent = capturedByBlack;
  capturedWhiteEl.textContent = capturedByWhite;

  let label = "准备开始";
  let dotClass = "stone-dot black";
  if (state === "playing") {
    if (mode === "ai" && turn === WHITE) {
      label = "电脑思考中…";
      dotClass = "stone-dot white";
    } else {
      label = turn === BLACK ? "黑方落子" : "白方落子";
      dotClass = turn === BLACK ? "stone-dot black" : "stone-dot white";
    }
  } else if (state === "scoring") {
    label = "数子阶段";
    dotClass = turn === BLACK ? "stone-dot black" : "stone-dot white";
  } else if (state === "over") {
    label = "对局结束";
  }

  turnDot.className = dotClass;
  turnText.textContent = label;
  moveNo.textContent = state === "playing" ? `第 ${moveCount + 1} 手` : `共 ${moveCount} 手`;

  scoringPanel.hidden = state !== "scoring";
  actionsEl.hidden = state === "scoring";
  undoButton.disabled = state !== "playing" || !history.length;
  passButton.disabled = state !== "playing";
  resignButton.disabled = state !== "playing";

  if (state === "scoring") {
    scoreBlackEl.textContent = currentScore.black;
    scoreWhiteEl.textContent = currentScore.white;
  }

  if (hintText) {
    boardHint.textContent = hintText;
    boardHint.classList.toggle("warn", hintWarn);
    return;
  }

  if (state === "scoring") {
    boardHint.textContent = "数子阶段：点击棋子标记死子（再次点击恢复），然后确认数子。";
  } else if (state === "playing") {
    let text = mode === "ai" && turn === WHITE ? "电脑思考中…" : `${turn === BLACK ? "黑方" : "白方"}落子`;
    if (lastMove >= 0) {
      const lastColor = 3 - turn;
      text += ` · 上一手 ${pointName(lastMove)}（${lastColor === BLACK ? "黑" : "白"}）`;
    }
    text += passCount ? " · 对方刚刚停一手" : "";
    boardHint.textContent = text;
  } else if (state === "over") {
    boardHint.textContent = "对局结束。点击棋盘外的“再来一局”重新开始。";
  } else {
    boardHint.textContent = "黑先。点击交叉点落子。";
  }
  boardHint.classList.toggle("warn", false);
}

/* ---------- 渲染 ---------- */
function drawStone(x, y, color, alpha = 1, scale = 1) {
  const cx = pad + x * spacing;
  const cy = pad + y * spacing;
  const r = radius * scale;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = "rgba(0, 0, 0, 0.42)";
  ctx.shadowBlur = r * 0.4;
  ctx.shadowOffsetY = r * 0.2;

  const gradient = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.36, r * 0.1, cx, cy, r * 1.05);
  if (color === BLACK) {
    gradient.addColorStop(0, "#5d6e66");
    gradient.addColorStop(1, "#101916");
  } else {
    gradient.addColorStop(0, "#ffffff");
    gradient.addColorStop(1, "#c9d1ca");
  }
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 1;
  ctx.strokeStyle = color === BLACK ? "rgba(0, 0, 0, 0.5)" : "rgba(120, 132, 124, 0.8)";
  ctx.stroke();
  ctx.restore();
}

function draw() {
  // 木纹底色
  const wood = ctx.createLinearGradient(0, 0, W, H);
  wood.addColorStop(0, "#eecb91");
  wood.addColorStop(1, "#e2b466");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, W, H);

  const grain = ctx.createLinearGradient(0, 0, 0, H);
  grain.addColorStop(0, "rgba(255, 255, 255, 0.08)");
  grain.addColorStop(0.5, "rgba(255, 255, 255, 0)");
  grain.addColorStop(1, "rgba(120, 78, 28, 0.08)");
  ctx.fillStyle = grain;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(62, 45, 25, 0.28)";
  ctx.lineWidth = 2;
  ctx.strokeRect(9, 9, W - 18, H - 18);

  // 网格
  ctx.strokeStyle = "rgba(62, 45, 25, 0.78)";
  ctx.lineWidth = size === 19 ? 1.2 : 1.6;
  for (let i = 0; i < size; i += 1) {
    const p = pad + i * spacing;
    ctx.beginPath();
    ctx.moveTo(pad, p);
    ctx.lineTo(W - pad, p);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p, pad);
    ctx.lineTo(p, H - pad);
    ctx.stroke();
  }

  // 星位
  ctx.fillStyle = "rgba(62, 45, 25, 0.92)";
  for (const [x, y] of hoshi) {
    ctx.beginPath();
    ctx.arc(pad + x * spacing, pad + y * spacing, Math.max(2.6, spacing * 0.085), 0, Math.PI * 2);
    ctx.fill();
  }

  // 坐标
  ctx.fillStyle = "rgba(62, 45, 25, 0.72)";
  ctx.font = `${size === 19 ? 12 : 14}px Manrope, "Noto Sans SC", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < size; i += 1) {
    const p = pad + i * spacing;
    ctx.fillText(LETTERS[i], p, H - pad + (size === 19 ? 22 : 26));
    ctx.fillText(String(size - i), pad - (size === 19 ? 22 : 27), p);
  }

  // 数子阶段：标记领地归属
  if (state === "scoring") {
    const square = spacing * 0.26;
    for (let i = 0; i < size * size; i += 1) {
      const owner = territory[i];
      if (!owner) continue;
      const x = pad + (i % size) * spacing;
      const y = pad + Math.floor(i / size) * spacing;
      ctx.fillStyle = owner === BLACK ? "rgba(24, 35, 31, 0.58)" : "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.roundRect(x - square / 2, y - square / 2, square, square, square * 0.25);
      ctx.fill();
    }
  }

  // 棋子
  for (let i = 0; i < size * size; i += 1) {
    const color = board[i];
    if (!color) continue;
    const x = i % size;
    const y = Math.floor(i / size);
    const isDead = state === "scoring" && dead.has(i);
    drawStone(x, y, color, isDead ? 0.32 : 1);
    if (isDead) {
      const cx = pad + x * spacing;
      const cy = pad + y * spacing;
      const r = radius * 0.72;
      ctx.save();
      ctx.strokeStyle = "#f1745f";
      ctx.lineWidth = Math.max(2, spacing * 0.07);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 最后一手标记
  if (lastMove >= 0 && board[lastMove] !== EMPTY) {
    const x = lastMove % size;
    const y = Math.floor(lastMove / size);
    const cx = pad + x * spacing;
    const cy = pad + y * spacing;
    ctx.fillStyle = board[lastMove] === BLACK ? "#d8f45c" : "#0e6b62";
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2.5, spacing * 0.13), 0, Math.PI * 2);
    ctx.fill();
  }

  // 悬停预览
  if (state === "playing" && hover >= 0 && board[hover] === EMPTY && (mode === "pvp" || turn === BLACK)) {
    const legal = tryLegal(board, hover, turn, positions).ok;
    if (legal) {
      drawStone(hover % size, Math.floor(hover / size), turn, 0.38);
    }
  }
}

function updateAll() {
  updateHud();
  draw();
}

/* ---------- 对局流程 ---------- */
function pushHistory() {
  history.push({
    board: board.slice(),
    turn,
    capturedByBlack,
    capturedByWhite,
    lastMove,
    passCount,
    moveCount,
    addedKey: null,
  });
}

function restoreHistory(entry) {
  if (entry.addedKey) positions.delete(entry.addedKey);
  board = entry.board;
  turn = entry.turn;
  capturedByBlack = entry.capturedByBlack;
  capturedByWhite = entry.capturedByWhite;
  lastMove = entry.lastMove;
  passCount = entry.passCount;
  moveCount = entry.moveCount;
}

function readyOverlayCopy() {
  const base = "中国规则 · 数子法 · 黑贴 7.5 目。黑先白后，气尽提子，禁止自杀与全局同形再现。";
  if (mode !== "ai") return base;
  return `${base}\n人机模式：你执黑先行，电脑执白（强度：${AI_LEVELS[aiLevel].label}）。`;
}

function updateModeUI() {
  modeButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
  aiLevelRow.hidden = mode !== "ai";
  levelButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.level === aiLevel);
  });
}

function newGame(autoStart = true) {
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;

  const total = size * size;
  board = new Int8Array(total);
  dead = new Set();
  territory = new Int8Array(total);
  positions = new Set([board.join("")]);
  history = [];
  turn = BLACK;
  capturedByBlack = 0;
  capturedByWhite = 0;
  lastMove = -1;
  passCount = 0;
  moveCount = 0;
  hover = -1;
  currentScore = { black: 0, white: 0 };
  clearHint();

  state = autoStart ? "playing" : "ready";

  if (autoStart) {
    overlay.hidden = true;
  } else {
    overlayTitle.textContent = "围棋";
    overlayCopy.textContent = readyOverlayCopy();
    startButton.textContent = "开始对局";
    overlay.hidden = false;
  }

  updateModeUI();
  updateAll();
}

function playPoint(index, fromAI = false) {
  if (state !== "playing") return false;
  if (mode === "ai") {
    if (turn === WHITE && !fromAI) return false;
    if (turn === BLACK && fromAI) return false;
  }

  const color = turn;
  const result = tryLegal(board, index, color, positions);
  if (!result.ok) {
    setHint(result.reason, true, 1600);
    beep(140, 0.1, "sawtooth", 0.04, 90);
    return false;
  }

  pushHistory();
  const key = result.board.join("");
  history[history.length - 1].addedKey = key;
  board = result.board;
  positions.add(key);

  if (color === BLACK) capturedByBlack += result.captured;
  else capturedByWhite += result.captured;

  lastMove = index;
  passCount = 0;
  moveCount += 1;
  turn = 3 - turn;
  dead.clear();
  territory.fill(0);
  clearHint();

  if (result.captured > 0) {
    beep(300, 0.1, "triangle", 0.05, 170);
    setTimeout(() => beep(190, 0.16, "triangle", 0.05, 110), 60);
  } else {
    beep(480 + Math.random() * 60, 0.05, "sine", 0.04);
  }

  updateAll();
  maybeScheduleAI();
  return true;
}

function passTurn(fromAI = false) {
  if (state !== "playing") return false;
  if (mode === "ai" && !fromAI && turn === WHITE) return false;

  pushHistory();
  passCount += 1;
  turn = 3 - turn;
  lastMove = -1;
  clearHint();
  beep(260, 0.08, "sine", 0.035);
  updateAll();

  if (passCount >= 2) {
    enterScoring();
    return true;
  }

  maybeScheduleAI();
  return true;
}

function undo() {
  if (state !== "playing" || !history.length) return;

  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;

  restoreHistory(history.pop());
  // 人机模式下，撤销到自己的回合（把电脑的应手一起撤掉）
  if (mode === "ai" && turn === WHITE && history.length) {
    restoreHistory(history.pop());
  }
  dead.clear();
  territory.fill(0);
  clearHint();
  updateAll();
}

function resign() {
  if (state !== "playing") return;
  const loser = mode === "ai" ? BLACK : turn;
  const winner = 3 - loser;
  state = "over";
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  clearHint();
  showResult(
    `${winner === BLACK ? "黑方" : "白方"}中盘胜`,
    `${loser === BLACK ? "黑方" : "白方"}认输 · 共 ${moveCount} 手`,
  );
  updateAll();
}

/* ---------- 数子 ---------- */
function scanTerritory(target) {
  const total = size * size;
  const owner = new Int8Array(total);
  const visited = new Uint8Array(total);
  let blackTerritory = 0;
  let whiteTerritory = 0;

  for (let start = 0; start < total; start += 1) {
    if (target[start] !== EMPTY || visited[start]) continue;

    const region = [];
    const stack = [start];
    visited[start] = 1;
    let touchesBlack = false;
    let touchesWhite = false;

    while (stack.length) {
      const point = stack.pop();
      region.push(point);
      for (const next of adj[point]) {
        if (target[next] === EMPTY) {
          if (!visited[next]) {
            visited[next] = 1;
            stack.push(next);
          }
        } else if (target[next] === BLACK) {
          touchesBlack = true;
        } else {
          touchesWhite = true;
        }
      }
    }

    if (touchesBlack && !touchesWhite) {
      blackTerritory += region.length;
      for (const point of region) owner[point] = BLACK;
    } else if (touchesWhite && !touchesBlack) {
      whiteTerritory += region.length;
      for (const point of region) owner[point] = WHITE;
    }
  }

  return { owner, blackTerritory, whiteTerritory };
}

function computeScore() {
  const total = size * size;
  const scoring = board.slice();
  for (const point of dead) scoring[point] = EMPTY;

  let blackStones = 0;
  let whiteStones = 0;
  for (let i = 0; i < total; i += 1) {
    if (scoring[i] === BLACK) blackStones += 1;
    else if (scoring[i] === WHITE) whiteStones += 1;
  }

  const scan = scanTerritory(scoring);
  territory = scan.owner;

  currentScore = {
    black: blackStones + scan.blackTerritory,
    white: whiteStones + scan.whiteTerritory,
    blackStones,
    whiteStones,
    blackTerritory: scan.blackTerritory,
    whiteTerritory: scan.whiteTerritory,
    dead: dead.size,
  };
  return currentScore;
}

function enterScoring() {
  state = "scoring";
  passCount = 0;
  dead.clear();
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
  computeScore();
  beep(392, 0.12, "triangle", 0.04);
  updateAll();
}

function toggleDead(point) {
  if (state !== "scoring") return;
  if (board[point] === EMPTY) return;
  const group = groupInfo(board, point);
  const allDead = group.stones.every((stone) => dead.has(stone));
  if (allDead) {
    for (const stone of group.stones) dead.delete(stone);
  } else {
    for (const stone of group.stones) dead.add(stone);
  }
  computeScore();
  beep(allDead ? 420 : 300, 0.05, "sine", 0.03);
  updateAll();
}

function formatPoints(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function confirmScore() {
  if (state !== "scoring") return;
  const score = computeScore();
  const whiteTotal = score.white + KOMI;
  const blackWin = score.black > whiteTotal;
  const margin = Math.abs(score.black - whiteTotal);
  state = "over";

  const detail = `黑 ${score.black} 目（子 ${score.blackStones} + 空 ${score.blackTerritory}）\n白 ${score.white} 目 + 贴目 ${KOMI} 目 = ${formatPoints(whiteTotal)} 目\n共 ${moveCount} 手 · 标记死子 ${score.dead} 枚`;

  if (blackWin) {
    showResult(`黑方胜 ${formatPoints(margin)} 目`, detail);
  } else {
    showResult(`白方胜 ${formatPoints(margin)} 目`, detail);
  }

  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.16, "triangle", 0.04), index * 100);
  });
  updateAll();
}

function resumeFromScoring() {
  if (state !== "scoring") return;
  dead.clear();
  territory.fill(0);
  passCount = 0;
  state = "playing";
  updateAll();
  maybeScheduleAI();
}

function showResult(title, copy) {
  overlayTitle.textContent = title;
  overlayCopy.textContent = copy;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
}

/* ---------- 人机对战（电脑执白） ---------- */
const AI_LEVELS = {
  easy: { label: "入门", randomness: 18, dangerWeight: 0, capture: 110, save: 70, atari: 22, territory: 55, opening: 16, topK: 0 },
  normal: { label: "标准", randomness: 8, dangerWeight: 0, capture: 150, save: 100, atari: 28, territory: 70, opening: 30, topK: 0 },
  hard: { label: "进阶", randomness: 3, dangerWeight: 130, capture: 170, save: 115, atari: 32, territory: 75, opening: 34, topK: 14 },
};

const OPENING_POINTS = {
  9: [[2, 2], [6, 2], [2, 6], [6, 6]],
  13: [[3, 3], [9, 3], [3, 9], [9, 9]],
  19: [[3, 3], [15, 3], [3, 15], [15, 15]],
};

function isOwnEye(target, point, color) {
  for (const neighbor of adj[point]) {
    if (target[neighbor] !== color) return false;
  }
  const x = point % size;
  const y = Math.floor(point / size);
  for (const [dx, dy] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    if (target[ny * size + nx] === 3 - color) return false;
  }
  return true;
}

// 对手下一手最多能提掉多少子（用于进阶强度的安全检查）
function maxImmediateCapture(target, attackerColor) {
  const victim = 3 - attackerColor;
  const total = size * size;
  const seen = new Set();
  let maxCaptured = 0;

  for (let i = 0; i < total; i += 1) {
    if (target[i] !== victim || seen.has(i)) continue;
    const group = groupInfo(target, i);
    for (const stone of group.stones) seen.add(stone);
    if (group.liberties.size !== 1) continue;
    const liberty = group.liberties.values().next().value;
    const attempt = computeMove(target, liberty, attackerColor);
    if (attempt.ok) maxCaptured = Math.max(maxCaptured, attempt.captured);
  }
  return maxCaptured;
}

function chooseAIMove() {
  const config = AI_LEVELS[aiLevel] || AI_LEVELS.normal;
  const color = WHITE;
  const opponent = BLACK;
  const total = size * size;
  const { owner } = scanTerritory(board);
  const opening = new Set((OPENING_POINTS[size] || []).map(([x, y]) => y * size + x));
  const last = lastMove >= 0 ? lastMove : Math.floor(total / 2);
  const candidates = [];

  for (let point = 0; point < total; point += 1) {
    if (board[point] !== EMPTY) continue;
    if (isOwnEye(board, point, color)) continue;

    const result = tryLegal(board, point, color, positions);
    if (!result.ok) continue;

    const x = point % size;
    const y = Math.floor(point / size);
    const after = groupInfo(result.board, point);

    // 没有提子收益的纯自打吃直接放弃
    if (after.liberties.size === 1 && result.captured === 0) continue;

    let score = result.captured * config.capture;

    // 救自己处于打吃状态的棋块
    const seenOwn = new Set();
    let ownAtari = 0;
    for (const neighbor of adj[point]) {
      if (board[neighbor] === color && !seenOwn.has(neighbor)) {
        const group = groupInfo(board, neighbor);
        for (const stone of group.stones) seenOwn.add(stone);
        if (group.liberties.size === 1) ownAtari += group.stones.length;
      }
    }
    let saved = 0;
    if (ownAtari > 0 && (after.liberties.size >= 2 || result.captured > 0)) {
      saved = ownAtari;
      score += saved * config.save;
    }
    // 提子后自己只剩一气，可能被回提（倒扑/打劫）
    if (after.liberties.size === 1 && result.captured > 0) score -= 40;

    score += Math.min(after.liberties.size, 4) * 4;

    // 打吃 / 分断 / 连接
    const seenOpp = new Set();
    let oppAtari = 0;
    let adjacentOppGroups = 0;
    const ownNeighbors = new Set();
    for (const neighbor of adj[point]) {
      if (result.board[neighbor] === opponent && !seenOpp.has(neighbor)) {
        const group = groupInfo(result.board, neighbor);
        for (const stone of group.stones) seenOpp.add(stone);
        if (group.liberties.size === 1) oppAtari += 1;
        adjacentOppGroups += 1;
      } else if (result.board[neighbor] === color) {
        ownNeighbors.add(neighbor);
      }
    }
    score += oppAtari * config.atari;
    if (adjacentOppGroups >= 2) score += 14;
    if (ownNeighbors.size >= 2) score += 6;

    // 靠近上一手（布局阶段少扎堆，中盘更重视战斗）
    const distance = Math.abs(x - (last % size)) + Math.abs(y - Math.floor(last / size));
    const proximityWeight = moveCount < size * 2 ? 0.5 : 1.4;
    score += Math.max(0, 14 - distance) * proximityWeight;

    // 布局：星位与三、四线，避免过早下在一线
    const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
    if (moveCount < size * 2) {
      if (opening.has(point)) score += config.opening;
      if (edge === 0) score -= 25;
      if (edge === 1) score -= 6;
      if (edge === 2 || edge === 3) score += 8;
    }
    if (edge === 0 && result.captured === 0 && ownAtari === 0) score -= 18;

    // 领地意识：不要往自己的空里填子，也不要在残局往对方空里送
    const regionOwner = owner[point];
    const inOwnTerritory = regionOwner === color;
    const inOpponentTerritory = regionOwner === opponent;
    const tactical = result.captured > 0 || saved > 0;

    if (inOwnTerritory && !tactical) {
      score -= config.territory;
    } else if (inOpponentTerritory && !tactical) {
      if (moveCount > size * 2) score -= 25;
    }

    score += Math.random() * config.randomness;

    candidates.push({
      point,
      score,
      captured: result.captured,
      saved,
      tactical,
      selfAtari: after.liberties.size === 1,
      useful: tactical || (!inOwnTerritory && !(inOpponentTerritory && moveCount > size * 3)),
      board: result.board,
    });
  }

  if (!candidates.length) return null;

  // 进阶强度：检查对手下一手是否能立即提掉我们的棋，避免送吃与倒扑
  if (config.dangerWeight > 0 && candidates.length > 1) {
    candidates.sort((left, right) => right.score - left.score);
    const top = candidates.slice(0, config.topK || 12);
    for (const candidate of top) {
      const danger = maxImmediateCapture(candidate.board, opponent);
      if (danger > 0) candidate.score -= danger * config.dangerWeight;
    }
  }

  let best = null;
  for (const candidate of candidates) {
    if (!candidate.useful) continue;
    if (!best || candidate.score > best.score) best = candidate;
  }
  if (!best) return null;

  // 只有进入中后盘才跟随停一手/避免自填一气，避免开局草率进入数子
  const lateGame = moveCount > (size * size) * 0.55;
  if (passCount > 0 && lateGame && !best.tactical) return null;
  if (best.selfAtari && !best.tactical && moveCount > (size * size) * 0.75) return null;
  return best.point;
}

function aiMove() {
  if (state !== "playing" || mode !== "ai" || turn !== WHITE) return;
  const point = chooseAIMove();
  if (point == null) {
    passTurn(true);
    return;
  }
  playPoint(point, true);
}

function maybeScheduleAI() {
  if (mode !== "ai" || state !== "playing" || turn !== WHITE) return;
  aiToken += 1;
  const token = aiToken;
  clearTimeout(aiTimer);
  aiTimer = setTimeout(() => {
    if (token !== aiToken || state !== "playing" || turn !== WHITE) return;
    aiMove();
  }, 420);
}

/* ---------- 交互 ---------- */
function eventToPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scale = W / rect.width;
  const px = (event.clientX - rect.left) * scale;
  const py = (event.clientY - rect.top) * scale;
  const fx = (px - pad) / spacing;
  const fy = (py - pad) / spacing;
  const x = Math.round(fx);
  const y = Math.round(fy);
  if (x < 0 || y < 0 || x >= size || y >= size) return -1;

  const dx = (fx - x) * spacing;
  const dy = (fy - y) * spacing;
  const tolerance = spacing * 0.6;
  if (Math.hypot(dx, dy) > tolerance) return -1;
  return y * size + x;
}

canvas.addEventListener("pointerdown", (event) => {
  const point = eventToPoint(event);
  if (point < 0) return;
  event.preventDefault();

  if (state === "scoring") {
    toggleDead(point);
    return;
  }
  if (state !== "playing") return;

  if (mode === "ai" && turn === WHITE) {
    setHint("电脑思考中，请稍候…", false, 900);
    return;
  }
  playPoint(point);
});

canvas.addEventListener("pointermove", (event) => {
  if (state !== "playing") {
    if (hover !== -1) {
      hover = -1;
      draw();
    }
    return;
  }
  const point = eventToPoint(event);
  if (point !== hover) {
    hover = point;
    draw();
  }
});

canvas.addEventListener("pointerleave", () => {
  if (hover !== -1) {
    hover = -1;
    draw();
  }
});

canvas.addEventListener("pointerup", () => {
  if (state !== "playing" && hover !== -1) {
    hover = -1;
    draw();
  }
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
undoButton.addEventListener("click", undo);
passButton.addEventListener("click", () => passTurn());
resignButton.addEventListener("click", resign);
confirmScoreButton.addEventListener("click", confirmScore);
resumeButton.addEventListener("click", resumeFromScoring);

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
    buildGeometry();
    newGame(false);
  });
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
    if (state === "ready") {
      overlayCopy.textContent = readyOverlayCopy();
    }
    setHint(`电脑强度：${AI_LEVELS[aiLevel].label}`, false, 1200);
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === " ") {
    if (state === "ready" || state === "over") {
      event.preventDefault();
      newGame(true);
    }
    return;
  }
  if (key === "u") {
    event.preventDefault();
    undo();
    return;
  }
  if (key === "p") {
    event.preventDefault();
    passTurn();
  }
});

buildGeometry();
newGame(false);
