const PALETTE = [
  { name: "珊瑚", symbol: "●" },
  { name: "明黄", symbol: "▲" },
  { name: "青绿", symbol: "■" },
  { name: "天蓝", symbol: "◆" },
  { name: "紫罗兰", symbol: "★" },
  { name: "薄荷", symbol: "✚" },
];
const SIZE = 14;
const CELL_COUNT = SIZE * SIZE;
const COLOR_COUNT = PALETTE.length;
const MAX_MOVES = 28;
const BEST_KEY = "playground-flood-best";
const INSTRUCTIONS =
  "整块棋盘由六种颜色随机铺满。左上角相连的同色区域是最初的「已淹没区」。每次选择一种颜色，已淹没区会整体变色，并吞并所有与它上下左右相邻的该颜色格子（可连锁扩散）。在 28 步内把全部 196 格变成同一颜色即获胜；选择当前相同的颜色不消耗步数。";

const boardEl = document.querySelector("#board");
const paletteEl = document.querySelector("#palette");
const legendEl = document.querySelector("#legend");
const feedbackEl = document.querySelector("#feedback");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const hintButton = document.querySelector("#hint");
const soundButton = document.querySelector("#sound");
const movesUsedEl = document.querySelector("#moves-used");
const movesLeftEl = document.querySelector("#moves-left");
const floodedCountEl = document.querySelector("#flooded-count");
const bestEl = document.querySelector("#best");

let grid = new Array(CELL_COUNT).fill(0);
let flooded = new Uint8Array(CELL_COUNT);
let moves = 0;
let maxMoves = MAX_MOVES;
let state = "ready";
let hintColor = null;
let soundOn = true;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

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

/* ---------- 棋盘算法 ---------- */
function neighborIndices(index) {
  const row = Math.floor(index / SIZE);
  const col = index % SIZE;
  const result = [];
  if (row > 0) result.push(index - SIZE);
  if (row < SIZE - 1) result.push(index + SIZE);
  if (col > 0) result.push(index - 1);
  if (col < SIZE - 1) result.push(index + 1);
  return result;
}

function expandRegion(cells, region, color) {
  const visited = new Uint8Array(CELL_COUNT);
  const queue = [0];
  visited[0] = 1;
  region[0] = 1;
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    for (const next of neighborIndices(index)) {
      if (visited[next] || cells[next] !== color) continue;
      visited[next] = 1;
      region[next] = 1;
      queue.push(next);
    }
  }
}

function applyColorTo(cells, region, color) {
  for (let i = 0; i < CELL_COUNT; i += 1) {
    if (region[i]) cells[i] = color;
  }
  expandRegion(cells, region, color);
}

function countFlooded(region) {
  let count = 0;
  for (let i = 0; i < CELL_COUNT; i += 1) {
    if (region[i]) count += 1;
  }
  return count;
}

function greedyChoice(cells, region) {
  const currentColor = cells[0];
  let bestColor = null;
  let bestGain = -1;
  for (let color = 0; color < COLOR_COUNT; color += 1) {
    if (color === currentColor) continue;
    const trialCells = cells.slice();
    const trialRegion = region.slice();
    applyColorTo(trialCells, trialRegion, color);
    const gain = countFlooded(trialRegion) - countFlooded(region);
    if (gain > bestGain) {
      bestGain = gain;
      bestColor = color;
    }
  }
  return bestColor;
}

function solveGreedy(sourceGrid) {
  const cells = sourceGrid.slice();
  const region = new Uint8Array(CELL_COUNT);
  const startColor = cells[0];
  region[0] = 1;
  expandRegion(cells, region, startColor);
  const sequence = [];
  let steps = 0;
  while (countFlooded(region) < CELL_COUNT && steps < 120) {
    const color = greedyChoice(cells, region);
    if (color === null) break;
    applyColorTo(cells, region, color);
    sequence.push(color);
    steps += 1;
  }
  return { steps, sequence, solved: countFlooded(region) === CELL_COUNT };
}

function generateBoard() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const cells = new Array(CELL_COUNT);
    for (let i = 0; i < CELL_COUNT; i += 1) {
      cells[i] = Math.floor(Math.random() * COLOR_COUNT);
    }
    if (cells.every((color) => color === cells[0])) continue;
    const solution = solveGreedy(cells);
    if (solution.solved && solution.steps <= MAX_MOVES) return cells;
  }
  // 极端保底：生成保证可在几步内完成的棋盘
  const cells = new Array(CELL_COUNT).fill(0);
  for (let i = 0; i < CELL_COUNT; i += 1) {
    cells[i] = i % 4 === 0 ? 0 : (Math.floor(i / SIZE) + i) % 3;
  }
  return cells;
}

function isComplete() {
  return countFlooded(flooded) === CELL_COUNT;
}

function floodCount() {
  return countFlooded(flooded);
}

function bestColor() {
  if (state !== "playing" || isComplete()) return null;
  return greedyChoice(grid, flooded);
}

function doMove(color) {
  if (state !== "playing") return "ignored";
  if (!Number.isInteger(color) || color < 0 || color >= COLOR_COUNT) return "invalid";
  if (color === grid[0]) {
    setFeedback("已经是你当前的颜色，不消耗步数。请选择其他颜色。", true);
    beep(180, 0.04, "sine", 0.02);
    return "ignored";
  }
  clearHint();
  applyColorTo(grid, flooded, color);
  moves += 1;
  beep(300 + color * 55, 0.05, "triangle", 0.03);
  let outcome;
  if (isComplete()) {
    state = "over";
    outcome = "win";
    finish(true);
  } else if (moves >= maxMoves) {
    state = "over";
    outcome = "lose";
    finish(false);
  } else {
    outcome = "ok";
    setFeedback(`已淹没 ${floodCount()} / ${CELL_COUNT} 格，还剩 ${maxMoves - moves} 步。`);
    render();
  }
  return outcome;
}

function hint() {
  if (state !== "playing") return null;
  const color = bestColor();
  if (color === null) return null;
  hintColor = color;
  setFeedback(`提示：试试「${PALETTE[color].name}」，它能吞并最多相邻格子。`);
  render();
  return color;
}

function clearHint() {
  hintColor = null;
}

function finish(win) {
  clearHint();
  if (win) {
    const isNewBest = !best || moves < best;
    if (isNewBest) {
      best = moves;
      localStorage.setItem(BEST_KEY, String(best));
    }
    overlayTitle.textContent = "淹没完成！";
    overlayCopy.textContent = isNewBest
      ? `你用了 ${moves} 步淹没整个棋盘，创下最少步数记录！`
      : `你用了 ${moves} 步淹没整个棋盘。\n最少步数记录：${best} 步。`;
    startButton.textContent = "再来一局";
    chime();
  } else {
    overlayTitle.textContent = "步数用完了";
    overlayCopy.textContent = `28 步内没能淹没整个棋盘。\n已淹没 ${floodCount()} / ${CELL_COUNT} 格，再来一局试试吧。`;
    startButton.textContent = "再来一局";
    beep(220, 0.16, "sawtooth", 0.045, 90);
    setTimeout(() => beep(160, 0.22, "sawtooth", 0.04, 70), 120);
  }
  overlay.hidden = false;
  render();
}

function setFeedback(text, warn = false) {
  feedbackEl.textContent = text;
  feedbackEl.classList.toggle("warn", warn);
}

function newGame(autoStart = true) {
  clearHint();
  grid = generateBoard();
  flooded = new Uint8Array(CELL_COUNT);
  flooded[0] = 1;
  expandRegion(grid, flooded, grid[0]);
  moves = 0;
  maxMoves = MAX_MOVES;
  state = autoStart ? "playing" : "ready";
  overlayTitle.textContent = "色彩洪流";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  setFeedback(
    autoStart
      ? `已淹没 ${floodCount()} / ${CELL_COUNT} 格，点击色块开始扩张。`
      : "点击开始，把左上角区域扩散到整块棋盘。",
  );
  render();
}

/* ---------- 渲染 ---------- */
function buildPalette() {
  paletteEl.innerHTML = PALETTE.map(
    (item, index) =>
      `<button class="swatch c${index}" type="button" data-color="${index}"><span class="swatch-symbol">${item.symbol}</span>${item.name}</button>`,
  ).join("");
  legendEl.innerHTML = PALETTE.map(
    (item, index) =>
      `<span class="legend-item"><i class="legend-chip c${index}">${item.symbol}</i>${item.name}</span>`,
  ).join("");
}

function render() {
  const currentColor = grid[0];
  let html = "";
  for (let i = 0; i < CELL_COUNT; i += 1) {
    const color = grid[i];
    const symbol = PALETTE[color] ? PALETTE[color].symbol : "";
    html += `<button class="fcell c${color}${flooded[i] ? " flooded" : ""}" type="button" data-index="${i}" data-color="${color}" aria-label="第 ${Math.floor(i / SIZE) + 1} 行第 ${(i % SIZE) + 1} 列，${PALETTE[color].name}">${symbol}</button>`;
  }
  boardEl.innerHTML = html;

  paletteEl.querySelectorAll(".swatch").forEach((button) => {
    const color = Number(button.dataset.color);
    button.classList.toggle("recommended", hintColor === color);
    button.classList.toggle("current", color === currentColor);
  });

  movesUsedEl.textContent = moves;
  movesLeftEl.textContent = Math.max(0, maxMoves - moves);
  floodedCountEl.textContent = `${floodCount()}/${CELL_COUNT}`;
  bestEl.textContent = best || "--";
}

boardEl.addEventListener("click", (event) => {
  const cell = event.target.closest(".fcell");
  if (!cell) return;
  doMove(Number(cell.dataset.color));
});

paletteEl.addEventListener("click", (event) => {
  const swatch = event.target.closest(".swatch");
  if (!swatch) return;
  doMove(Number(swatch.dataset.color));
});

hintButton.addEventListener("click", () => hint());
startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

document.addEventListener("keydown", (event) => {
  if ((state === "ready" || state === "over") && event.key === "Enter") {
    event.preventDefault();
    newGame(true);
    return;
  }
  if (state !== "playing") return;
  if (/^[1-6]$/.test(event.key)) {
    event.preventDefault();
    doMove(Number(event.key) - 1);
  } else if (event.key.toLowerCase() === "h") {
    event.preventDefault();
    hint();
  }
});

buildPalette();
newGame(false);
