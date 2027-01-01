const boardEl = document.querySelector("#board");
const messageEl = document.querySelector("#message");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const statusEl = document.querySelector("#status");
const turnDot = document.querySelector("#turn-dot");
const scoreXEl = document.querySelector("#score-x");
const scoreOEl = document.querySelector("#score-o");
const scoreDrawEl = document.querySelector("#score-draw");
const modePicker = document.querySelector("#mode-picker");

const HUMAN = "X";
const AI = "O";
const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
const INSTRUCTIONS =
  "双方轮流在 3×3 棋盘的空格中落子，X 先手。率先把三个己方棋子连成一条横线、竖线或斜线者获胜；如果九格填满仍无人连成三子，则为平局。人机模式中电脑使用 Minimax 算法，不会犯错。";

let board = Array(9).fill("");
let current = HUMAN;
let state = "ready";
let mode = "ai";
let winningLine = [];
let lastMove = -1;
let scores = { X: 0, O: 0, draw: 0 };
let soundOn = true;
let aiTimer = null;
let aiToken = 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "sine", volume = 0.035, slideTo = 0) {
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

function chime() {
  [523, 659, 784, 1047].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.05), index * 90);
  });
}

/* ---------- 规则与 AI ---------- */
function winnerOf(cells) {
  for (const line of LINES) {
    const [a, b, c] = line;
    if (cells[a] && cells[a] === cells[b] && cells[a] === cells[c]) {
      return { winner: cells[a], line: line.slice() };
    }
  }
  return null;
}

function minimax(cells, player, depth) {
  const result = winnerOf(cells);
  if (result) return result.winner === AI ? 10 - depth : depth - 10;
  if (cells.every(Boolean)) return 0;
  if (player === AI) {
    let best = -Infinity;
    for (let i = 0; i < 9; i += 1) {
      if (cells[i]) continue;
      cells[i] = AI;
      best = Math.max(best, minimax(cells, HUMAN, depth + 1));
      cells[i] = "";
    }
    return best;
  }
  let best = Infinity;
  for (let i = 0; i < 9; i += 1) {
    if (cells[i]) continue;
    cells[i] = HUMAN;
    best = Math.min(best, minimax(cells, AI, depth + 1));
    cells[i] = "";
  }
  return best;
}

function chooseMove(cells) {
  if (!cells.some((cell) => !cell)) return null;
  let bestIndex = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 9; i += 1) {
    if (cells[i]) continue;
    cells[i] = AI;
    const score = minimax(cells, HUMAN, 1);
    cells[i] = "";
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  return bestIndex;
}

function clearAI() {
  aiToken += 1;
  if (aiTimer !== null) {
    clearTimeout(aiTimer);
    aiTimer = null;
  }
}

function scheduleAI() {
  clearAI();
  const token = aiToken;
  aiTimer = setTimeout(() => {
    aiTimer = null;
    if (token !== aiToken) return;
    aiTurn();
  }, 320);
}

function aiTurn() {
  clearAI();
  if (state !== "playing" || mode !== "ai" || current !== AI) return false;
  const index = chooseMove(board);
  if (index === null) return false;
  placeMark(index);
  beep(420, 0.05, "triangle", 0.03);
  render();
  return true;
}

/* ---------- 流程 ---------- */
function updateModeButtons() {
  modePicker.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
}

function finish(winner, line) {
  clearAI();
  state = "over";
  winningLine = line || [];
  if (winner === HUMAN) scores.X += 1;
  else if (winner === AI) scores.O += 1;
  else scores.draw += 1;

  if (!winner) {
    overlayTitle.textContent = "平局";
    overlayCopy.textContent = "九格已经填满，谁也没有连成三子。\n再来一局试试看吧。";
    beep(260, 0.14, "sine", 0.04);
  } else if (mode === "ai") {
    const humanWon = winner === HUMAN;
    overlayTitle.textContent = humanWon ? "你赢了！" : "电脑获胜";
    overlayCopy.textContent = humanWon
      ? "你成功连成三子，击败了 Minimax 电脑！\n这需要一点运气和非常精准的落子。"
      : "电脑连成三子。\n再试一次，注意堵住它的两连。";
    if (humanWon) chime();
    else beep(200, 0.18, "sawtooth", 0.04, 90);
  } else {
    overlayTitle.textContent = `${winner} 获胜！`;
    overlayCopy.textContent = `${winner} 连成三子，赢得本局。\n点击下方按钮开始下一局。`;
    chime();
  }
  startButton.textContent = "再来一局";
  overlay.hidden = false;
}

function placeMark(index) {
  board[index] = current;
  lastMove = index;
  const result = winnerOf(board);
  if (result) {
    finish(result.winner, result.line);
  } else if (board.every(Boolean)) {
    finish(null, []);
  } else {
    current = current === HUMAN ? AI : HUMAN;
  }
}

function playCell(index) {
  if (state !== "playing" || board[index] || index < 0 || index > 8) return false;
  if (mode === "ai" && current !== HUMAN) return false;
  placeMark(index);
  beep(board[index] === HUMAN ? 520 : 400, 0.04, "triangle", 0.03);
  render();
  if (state === "playing" && mode === "ai" && current === AI) scheduleAI();
  return true;
}

function newGame(autoStart = true) {
  clearAI();
  board = Array(9).fill("");
  current = HUMAN;
  state = autoStart ? "playing" : "ready";
  winningLine = [];
  lastMove = -1;
  overlayTitle.textContent = "井字棋";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

/* ---------- 渲染 ---------- */
function render() {
  let html = "";
  for (let i = 0; i < 9; i += 1) {
    const mark = board[i];
    const classes = ["cell"];
    if (mark) classes.push(mark.toLowerCase());
    if (winningLine.includes(i)) classes.push("win");
    if (i === lastMove) classes.push("last");
    const locked = state !== "playing" || Boolean(mark) || (mode === "ai" && current === AI);
    html += `<button class="${classes.join(" ")}" type="button" data-index="${i}" aria-label="${mark || `第 ${i + 1} 格`}"${locked ? " disabled" : ""}>${mark}</button>`;
  }
  boardEl.innerHTML = html;

  scoreXEl.textContent = scores.X;
  scoreOEl.textContent = scores.O;
  scoreDrawEl.textContent = scores.draw;

  turnDot.classList.remove("o", "idle");
  if (state === "playing") {
    turnDot.classList.toggle("o", current === AI);
  } else {
    turnDot.classList.add("idle");
  }

  if (state === "ready") {
    statusEl.textContent = "准备开始";
    messageEl.textContent = "点击开始按钮，X 先手落子。";
  } else if (state === "over") {
    statusEl.textContent = "本局结束";
    if (winnerOf(board)) {
      const winner = winnerOf(board).winner;
      messageEl.textContent = `${winner} 连成三子！`;
    } else {
      messageEl.textContent = "九格已满，本局平局。";
    }
  } else if (mode === "ai") {
    if (current === HUMAN) {
      statusEl.textContent = "轮到你（X）";
      messageEl.textContent = "点击任意空格落下 X。";
    } else {
      statusEl.textContent = "电脑思考中…";
      messageEl.textContent = "电脑正在计算最优落点。";
    }
  } else {
    statusEl.textContent = `轮到 ${current}`;
    messageEl.textContent = `点击空格落下 ${current}。`;
  }
}

boardEl.addEventListener("click", (event) => {
  const cell = event.target.closest(".cell");
  if (!cell) return;
  playCell(Number(cell.dataset.index));
});

modePicker.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (!button) return;
  mode = button.dataset.mode;
  updateModeButtons();
  newGame(true);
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
  if (state === "ready" && event.key === "Enter") {
    event.preventDefault();
    newGame(true);
    return;
  }
  if (state === "over" && event.key === "Enter") {
    event.preventDefault();
    newGame(true);
    return;
  }
  if (state !== "playing") return;
  if (/^[1-9]$/.test(event.key)) {
    event.preventDefault();
    playCell(Number(event.key) - 1);
  }
});

updateModeButtons();
newGame(false);
