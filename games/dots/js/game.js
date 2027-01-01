const boardEl = document.querySelector("#board");
const hintText = document.querySelector("#hint-text");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const turnDot = document.querySelector("#turn-dot");
const turnText = document.querySelector("#turn-text");
const moveNo = document.querySelector("#move-no");
const scoreP1El = document.querySelector("#score-p1");
const scoreP2El = document.querySelector("#score-p2");
const scoreP2Label = document.querySelector("#score-p2-label");
const modeButtons = document.querySelectorAll("#mode-picker .difficulty-button");
const sizeButtons = document.querySelectorAll("#size-picker .difficulty-button");

const PAD = 6;
const SPAN = 88;
const INSTRUCTIONS =
  "双方轮流在相邻的两颗圆点之间画一条线。谁画出方格的第四条边，谁就占据这个方格并可以继续落子。棋盘所有边画满后，占据方格多的一方获胜。";
const DEFAULT_HINT = "点击相邻两颗圆点之间的位置画线，围成方格即可得分。";

let size = 4; // 每边方格数（圆点数为 size + 1）
let hEdges = new Int8Array((size + 1) * size);
let vEdges = new Int8Array(size * (size + 1));
let boxes = new Int8Array(size * size);
let turn = 1;
let state = "ready";
let mode = "ai"; // ai / pvp
let p1Score = 0;
let p2Score = 0;
let moves = 0;
let soundOn = true;
let aiTimer = null;
let aiToken = 0;
let warnTimer = null;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.055, type = "triangle", volume = 0.035, slideTo = 0) {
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
  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.16, "triangle", 0.055), index * 95);
  });
}

/* ---------- 棋盘数据 ---------- */
function totalEdges() {
  return 2 * size * (size + 1);
}

function newArrays(gridSize) {
  hEdges = new Int8Array((gridSize + 1) * gridSize);
  vEdges = new Int8Array(gridSize * (gridSize + 1));
  boxes = new Int8Array(gridSize * gridSize);
}

function hIndex(r, c) {
  return r * size + c;
}

function vIndex(r, c) {
  return r * (size + 1) + c;
}

function edgeOwner(kind, r, c) {
  if (kind === "h") {
    if (r < 0 || r > size || c < 0 || c >= size) return 1;
    return hEdges[hIndex(r, c)];
  }
  if (r < 0 || r >= size || c < 0 || c > size) return 1;
  return vEdges[vIndex(r, c)];
}

function setEdge(kind, r, c, player) {
  if (kind === "h") hEdges[hIndex(r, c)] = player;
  else vEdges[vIndex(r, c)] = player;
}

function boxComplete(h, v, r, c) {
  return (
    h[hIndex(r, c)] !== 0 &&
    h[hIndex(r + 1, c)] !== 0 &&
    v[vIndex(r, c)] !== 0 &&
    v[vIndex(r, c + 1)] !== 0
  );
}

function boxSides(r, c) {
  return (
    (hEdges[hIndex(r, c)] ? 1 : 0) +
    (hEdges[hIndex(r + 1, c)] ? 1 : 0) +
    (vEdges[vIndex(r, c)] ? 1 : 0) +
    (vEdges[vIndex(r, c + 1)] ? 1 : 0)
  );
}

// 在指定数组上模拟落子，返回会被新占据的方格
function applyToBoard(h, v, b, kind, r, c, player) {
  if (kind === "h") h[hIndex(r, c)] = player;
  else v[vIndex(r, c)] = player;
  const claimed = [];
  const candidates = kind === "h" ? [[r - 1, c], [r, c]] : [[r, c - 1], [r, c]];
  for (const [br, bc] of candidates) {
    if (br < 0 || br >= size || bc < 0 || bc >= size) continue;
    const bi = br * size + bc;
    if (b[bi]) continue;
    if (boxComplete(h, v, br, bc)) {
      b[bi] = player;
      claimed.push({ r: br, c: bc });
    }
  }
  return claimed;
}

function placeEdge(kind, r, c, player) {
  if (state !== "playing") return { ok: false, claimed: [] };
  if (edgeOwner(kind, r, c) !== 0) return { ok: false, claimed: [] };
  const claimed = applyToBoard(hEdges, vEdges, boxes, kind, r, c, player);
  return { ok: true, claimed };
}

function drawnCount() {
  let count = 0;
  for (let i = 0; i < hEdges.length; i += 1) if (hEdges[i]) count += 1;
  for (let i = 0; i < vEdges.length; i += 1) if (vEdges[i]) count += 1;
  return count;
}

function availableEdges() {
  const moves = [];
  for (let r = 0; r <= size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (hEdges[hIndex(r, c)] === 0) moves.push({ kind: "h", r, c });
    }
  }
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c <= size; c += 1) {
      if (vEdges[vIndex(r, c)] === 0) moves.push({ kind: "v", r, c });
    }
  }
  return moves;
}

/* ---------- 电脑 ---------- */
function chooseAIMove() {
  const moves = availableEdges();
  if (!moves.length) return null;

  // 1. 能直接围成方格的走法，优先拿最多的
  let captureMoves = [];
  let bestCapture = 0;
  for (const move of moves) {
    const h = hEdges.slice();
    const v = vEdges.slice();
    const b = boxes.slice();
    const claimed = applyToBoard(h, v, b, move.kind, move.r, move.c, 2);
    if (claimed.length > bestCapture) {
      bestCapture = claimed.length;
      captureMoves = [move];
    } else if (claimed.length === bestCapture && claimed.length > 0) {
      captureMoves.push(move);
    }
  }
  if (bestCapture > 0) {
    return captureMoves[Math.floor(Math.random() * captureMoves.length)];
  }

  // 2. 无法得分时，避免送给对手三边已满的方格
  let safeMoves = [];
  let minDanger = Infinity;
  for (const move of moves) {
    const h = hEdges.slice();
    const v = vEdges.slice();
    const b = boxes.slice();
    applyToBoard(h, v, b, move.kind, move.r, move.c, 2);
    let danger = 0;
    for (let br = 0; br < size; br += 1) {
      for (let bc = 0; bc < size; bc += 1) {
        if (b[br * size + bc]) continue;
        const sides =
          (h[hIndex(br, bc)] ? 1 : 0) +
          (h[hIndex(br + 1, bc)] ? 1 : 0) +
          (v[vIndex(br, bc)] ? 1 : 0) +
          (v[vIndex(br, bc + 1)] ? 1 : 0);
        if (sides === 3) danger += 1;
      }
    }
    if (danger < minDanger) {
      minDanger = danger;
      safeMoves = [move];
    } else if (danger === minDanger) {
      safeMoves.push(move);
    }
  }
  return safeMoves[Math.floor(Math.random() * safeMoves.length)];
}

function clearAI() {
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
}

function scheduleAI(delay = 420) {
  clearTimeout(aiTimer);
  const token = ++aiToken;
  aiTimer = setTimeout(() => {
    if (token !== aiToken) return;
    if (state === "playing" && turn === 2) aiPlay();
  }, delay);
}

function aiPlay() {
  if (state !== "playing" || turn !== 2) return;
  const move = chooseAIMove();
  if (!move) return;
  const result = placeEdge(move.kind, move.r, move.c, 2);
  if (!result.ok) return;
  moves += 1;
  if (result.claimed.length) {
    p2Score += result.claimed.length;
    setMessage(`电脑占据了 ${result.claimed.length} 个方格，继续落子。`);
    beep(420 + result.claimed.length * 90, 0.09, "triangle", 0.035);
    render();
    if (checkGameOver()) return;
    scheduleAI(380);
    return;
  }
  turn = 1;
  setMessage("轮到你了，点击相邻两颗圆点之间画线。");
  beep(320, 0.05, "square", 0.03);
  render();
  checkGameOver();
}

/* ---------- 玩家操作 ---------- */
function playEdge(kind, r, c) {
  if (state !== "playing") return false;
  if (mode === "ai" && turn !== 1) return false;
  const player = turn;
  clearWarn();
  const result = placeEdge(kind, r, c, player);
  if (!result.ok) return false;
  moves += 1;
  const label = player === 1 ? (mode === "ai" ? "你" : "玩家一") : (mode === "ai" ? "电脑" : "玩家二");
  if (result.claimed.length) {
    if (player === 1) p1Score += result.claimed.length;
    else p2Score += result.claimed.length;
    setMessage(`${label}占据了 ${result.claimed.length} 个方格，可以继续落子！`);
    beep(440 + result.claimed.length * 100, 0.09, "triangle", 0.04);
  } else {
    turn = 3 - player;
    if (turn === 2 && mode === "ai") {
      setMessage("轮到电脑思考，请稍候…");
      beep(330, 0.05, "square", 0.03);
    } else {
      setMessage(
        turn === 1
          ? "轮到你了，点击相邻两颗圆点之间画线。"
          : "轮到玩家二，点击相邻两颗圆点之间画线。",
      );
      beep(330, 0.05, "square", 0.03);
    }
  }
  render();
  if (checkGameOver()) return true;
  if (turn === 2 && mode === "ai") scheduleAI(440);
  return true;
}

function checkGameOver() {
  if (state !== "playing") return false;
  if (drawnCount() < totalEdges()) return false;
  state = "over";
  turn = 0;
  clearAI();
  let title;
  if (p1Score > p2Score) title = mode === "ai" ? "你赢了！" : "玩家一获胜！";
  else if (p1Score < p2Score) title = mode === "ai" ? "电脑赢了" : "玩家二获胜！";
  else title = "平局！";
  const p1Name = mode === "ai" ? "你" : "玩家一";
  const p2Name = mode === "ai" ? "电脑" : "玩家二";
  overlayTitle.textContent = title;
  overlayCopy.textContent = `${p1Name} ${p1Score} : ${p2Score} ${p2Name}\n${size}×${size} 共 ${size * size} 个方格，${moves} 步画完。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  if (p1Score >= p2Score) chime();
  else {
    beep(240, 0.16, "sawtooth", 0.04, 100);
    setTimeout(() => beep(180, 0.2, "sawtooth", 0.04, 80), 110);
  }
  render();
  return true;
}

function setMessage(text, warn = false) {
  hintText.textContent = text;
  hintText.classList.toggle("warn", warn);
}

function clearWarn() {
  clearTimeout(warnTimer);
  hintText.classList.remove("warn");
}

function newGame(autoStart = true) {
  clearAI();
  clearWarn();
  newArrays(size);
  p1Score = 0;
  p2Score = 0;
  moves = 0;
  turn = 1;
  state = autoStart ? "playing" : "ready";
  setMessage(DEFAULT_HINT);
  overlayTitle.textContent = "点格棋";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

/* ---------- 渲染 ---------- */
function render() {
  const step = SPAN / size;
  const parts = [];

  // 方格
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const owner = boxes[r * size + c];
      const symbol = owner === 1 ? "●" : owner === 2 ? "◆" : "";
      parts.push(
        `<div class="box${owner ? ` p${owner}` : ""}" style="left:${PAD + c * step}%;top:${PAD + r * step}%;width:${step}%;height:${step}%">${
          owner ? `<span aria-hidden="true">${symbol}</span>` : ""
        }</div>`,
      );
    }
  }

  // 横线
  const canPlay = state === "playing" && (mode === "pvp" || turn === 1);
  for (let r = 0; r <= size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const owner = hEdges[hIndex(r, c)];
      const x = PAD + (c + 0.5) * step;
      const y = PAD + r * step;
      parts.push(
        `<button class="edge h${owner ? ` drawn p${owner}` : ""}" type="button" data-kind="h" data-r="${r}" data-c="${c}" ${
          owner || !canPlay ? "disabled" : ""
        } aria-label="横线 第 ${r + 1} 行 第 ${c + 1} 列" style="left:${x}%;top:${y}%;width:${step * 0.74}%;height:${step * 0.48}%">
          <span class="edge-line"></span>
        </button>`,
      );
    }
  }

  // 竖线
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c <= size; c += 1) {
      const owner = vEdges[vIndex(r, c)];
      const x = PAD + c * step;
      const y = PAD + (r + 0.5) * step;
      parts.push(
        `<button class="edge v${owner ? ` drawn p${owner}` : ""}" type="button" data-kind="v" data-r="${r}" data-c="${c}" ${
          owner || !canPlay ? "disabled" : ""
        } aria-label="竖线 第 ${r + 1} 行 第 ${c + 1} 列" style="left:${x}%;top:${y}%;width:${step * 0.48}%;height:${step * 0.74}%">
          <span class="edge-line"></span>
        </button>`,
      );
    }
  }

  // 圆点
  for (let r = 0; r <= size; r += 1) {
    for (let c = 0; c <= size; c += 1) {
      parts.push(
        `<i class="dot" style="left:${PAD + c * step}%;top:${PAD + r * step}%"></i>`,
      );
    }
  }

  boardEl.innerHTML = parts.join("");

  scoreP1El.textContent = p1Score;
  scoreP2El.textContent = p2Score;
  scoreP2Label.textContent = mode === "ai" ? "电脑方格" : "玩家二方格";
  moveNo.textContent = `已画 ${drawnCount()} / ${totalEdges()} 条线`;

  turnDot.classList.toggle("p2", state === "playing" && turn === 2);
  turnDot.classList.toggle("p1", state === "playing" && turn === 1);
  turnDot.classList.toggle("idle", state !== "playing");

  if (state === "ready") turnText.textContent = "准备开始";
  else if (state === "over") turnText.textContent = "对局结束";
  else if (turn === 1) turnText.textContent = mode === "ai" ? "轮到你" : "玩家一";
  else turnText.textContent = mode === "ai" ? "电脑思考中" : "玩家二";
}

boardEl.addEventListener("click", (event) => {
  const button = event.target.closest(".edge");
  if (!button || button.disabled) return;
  playEdge(button.dataset.kind, Number(button.dataset.r), Number(button.dataset.c));
});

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
    modeButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

sizeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    size = Number(button.dataset.size);
    sizeButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && state === "ready") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
