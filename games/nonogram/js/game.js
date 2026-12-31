const boardEl = document.querySelector("#board");
const boardHint = document.querySelector("#board-hint");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const timerEl = document.querySelector("#timer");
const hintsEl = document.querySelector("#hints");
const bestEl = document.querySelector("#best");
const hintButton = document.querySelector("#hint");
const checkButton = document.querySelector("#check");
const clearButton = document.querySelector("#clear");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const BEST_KEY = "playground-nonogram-best";
const LEVELS = {
  easy: { label: "5×5 轻松", size: 5 },
  normal: { label: "8×8 普通", size: 8 },
  hard: { label: "10×10 挑战", size: 10 },
};

// 全部题目均已通过求解器验证为唯一解
const PATTERNS = {
  easy: [
    { name: "爱心", rows: ["01110", "11111", "11111", "01110", "00100"] },
    { name: "箭头", rows: ["00100", "01110", "11111", "00100", "00100"] },
    { name: "菱形", rows: ["00100", "01110", "11111", "01110", "00100"] },
    { name: "十字", rows: ["00100", "00100", "11111", "00100", "00100"] },
    { name: "小屋", rows: ["00100", "01110", "11111", "11011", "11011"] },
    { name: "笑脸", rows: ["01010", "01010", "00000", "10001", "01110"] },
    { name: "杯子", rows: ["10001", "10001", "10001", "11111", "01110"] },
  ],
  normal: [
    { name: "猫脸", rows: ["11000011", "11100111", "11111111", "11011011", "11111111", "11100111", "01111110", "00100100"] },
    { name: "火箭", rows: ["00011000", "00111100", "00111100", "01111110", "01111110", "00111100", "01100110", "11000011"] },
    { name: "松树", rows: ["00011000", "00111100", "01111110", "00111100", "01111110", "11111111", "11111111", "00111100"] },
    { name: "小鱼", rows: ["00000000", "00111100", "01111110", "11011111", "11011111", "01111110", "00111100", "00000000"] },
    { name: "星星", rows: ["00011000", "00011000", "11111111", "01111110", "00111100", "01111110", "11100111", "11000011"] },
    { name: "蘑菇", rows: ["00111100", "01111110", "11111111", "11111111", "00111100", "00111100", "01111110", "01111110"] },
  ],
  hard: [
    { name: "大蘑菇", rows: ["0001111000", "0011111100", "0111111110", "1111111111", "1111111111", "0111111100", "0011111100", "0011111100", "0111111110", "0111111110"] },
    { name: "小屋", rows: ["0000110000", "0001111000", "0011111100", "0111111110", "1111111111", "0111111110", "0111111110", "0110011000", "0110011000", "0111111110"] },
    { name: "火箭", rows: ["0000110000", "0001111000", "0001111000", "0011111100", "0011111100", "0111111110", "0111111110", "0011111100", "0110000110", "1100000011"] },
    { name: "飞船", rows: ["0001111000", "0011111100", "0111111110", "1111111111", "0111111110", "0011111100", "0001111000", "0010011000", "0110011100", "0110111110"] },
    { name: "花朵", rows: ["0000110000", "0011111000", "0111111100", "1111111110", "0111111100", "0011111000", "0000110000", "0010011000", "0110111100", "0010011000"] },
    { name: "幽灵", rows: ["0011111100", "0111111110", "1111111111", "1110011111", "1110011111", "1111111111", "1111111111", "1111111111", "0110011000", "0110011000"] },
  ],
};

let level = "easy";
let puzzle = null;
let size = 5;
let solution = new Uint8Array(0);
let cells = new Uint8Array(0);
let rowClues = [];
let colClues = [];
let cellEls = [];
let rowClueEls = [];
let colClueEls = [];
let state = "ready"; // ready / playing / over
let hintsUsed = 0;
let startTime = 0;
let timerId = null;
let elapsed = 0;
let soundOn = true;
let lastPatternIndex = { easy: -1, normal: -1, hard: -1 };
let hintText = "";
let hintWarn = false;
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

/* ---------- 工具 ---------- */
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function showBest() {
  const best = Number(readBests()[level]) || 0;
  bestEl.textContent = best ? formatTime(best) : "--";
}

function saveBest() {
  try {
    const bests = readBests();
    if (!bests[level] || elapsed < bests[level]) {
      bests[level] = elapsed;
      localStorage.setItem(BEST_KEY, JSON.stringify(bests));
    }
  } catch (error) {
    /* 隐私模式下忽略 */
  }
  showBest();
}

function clearHint() {
  clearTimeout(hintTimer);
  hintTimer = null;
  hintText = "";
  hintWarn = false;
}

function setHint(text, warn = false, duration = 1700) {
  hintText = text;
  hintWarn = warn;
  clearTimeout(hintTimer);
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
  hintTimer = setTimeout(() => {
    hintText = "";
    hintWarn = false;
    restoreHint();
  }, duration);
}

function restoreHint() {
  boardHint.classList.remove("warn");
  boardHint.textContent = state === "over"
    ? "已完成！点击“再来一局”选择新题目。"
    : puzzle
      ? `图案：${puzzle.name} · 点击格子切换 填色 / × / 空`
      : "根据行、列数字提示填出图案。";
}

/* ---------- 规则引擎 ---------- */
function lineRuns(line) {
  const runs = [];
  let count = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i]) {
      count += 1;
    } else if (count) {
      runs.push(count);
      count = 0;
    }
  }
  if (count) runs.push(count);
  return runs;
}

function buildClues(grid) {
  const n = grid.length;
  const rows = [];
  const cols = [];
  for (let r = 0; r < n; r += 1) rows.push(lineRuns(grid[r]));
  for (let c = 0; c < n; c += 1) {
    const line = [];
    for (let r = 0; r < n; r += 1) line.push(grid[r][c]);
    cols.push(lineRuns(line));
  }
  return { rows, cols };
}

function runsEqual(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function currentRowRuns(r) {
  const line = [];
  for (let c = 0; c < size; c += 1) line.push(cells[r * size + c] === 1 ? 1 : 0);
  return lineRuns(line);
}

function currentColRuns(c) {
  const line = [];
  for (let r = 0; r < size; r += 1) line.push(cells[r * size + c] === 1 ? 1 : 0);
  return lineRuns(line);
}

function isSolved() {
  for (let i = 0; i < solution.length; i += 1) {
    if ((cells[i] === 1) !== (solution[i] === 1)) return false;
  }
  return true;
}

/* ---------- 渲染 ---------- */
function clueHTMLClues(clue) {
  const list = clue.length ? clue : [0];
  return list.map((number) => `<span>${number}</span>`).join("");
}

function buildBoard() {
  boardEl.innerHTML = "";
  boardEl.style.setProperty("--n", String(size));
  cellEls = [];
  rowClueEls = [];
  colClueEls = [];

  const corner = document.createElement("div");
  corner.className = "ncorner";
  boardEl.appendChild(corner);

  for (let c = 0; c < size; c += 1) {
    const clueEl = document.createElement("div");
    clueEl.className = "nclue ncol-clue";
    clueEl.innerHTML = clueHTMLClues(colClues[c]);
    boardEl.appendChild(clueEl);
    colClueEls.push(clueEl);
  }

  for (let r = 0; r < size; r += 1) {
    const clueEl = document.createElement("div");
    clueEl.className = "nclue nrow-clue";
    clueEl.innerHTML = clueHTMLClues(rowClues[r]);
    boardEl.appendChild(clueEl);
    rowClueEls.push(clueEl);

    for (let c = 0; c < size; c += 1) {
      const index = r * size + c;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ncell";
      button.dataset.index = String(index);
      button.setAttribute("aria-label", `第 ${r + 1} 行第 ${c + 1} 列`);
      boardEl.appendChild(button);
      cellEls.push(button);
    }
  }
}

function render() {
  for (let i = 0; i < cells.length; i += 1) {
    const el = cellEls[i];
    const value = cells[i];
    el.classList.toggle("filled", value === 1);
    el.classList.toggle("marked", value === 2);
    el.textContent = value === 2 ? "×" : "";
    const r = Math.floor(i / size);
    const c = i % size;
    el.setAttribute("aria-label", `第 ${r + 1} 行第 ${c + 1} 列${value === 1 ? "，已填色" : value === 2 ? "，已标记为空" : "，空"}`);
  }
  for (let r = 0; r < size; r += 1) {
    rowClueEls[r].classList.toggle("done", runsEqual(currentRowRuns(r), rowClues[r]));
  }
  for (let c = 0; c < size; c += 1) {
    colClueEls[c].classList.toggle("done", runsEqual(currentColRuns(c), colClues[c]));
  }
}

function updateHud() {
  hintsEl.textContent = hintsUsed;
  showBest();
}

/* ---------- 计时 ---------- */
function tick() {
  elapsed = Math.floor((Date.now() - startTime) / 1000);
  timerEl.textContent = formatTime(elapsed);
}

function startTimer() {
  stopTimer();
  startTime = Date.now();
  elapsed = 0;
  timerEl.textContent = "0:00";
  timerId = setInterval(tick, 500);
}

function stopTimer() {
  clearInterval(timerId);
  timerId = null;
}

/* ---------- 游戏流程 ---------- */
function newGame(autoStart = true) {
  stopTimer();
  clearHint();
  const items = PATTERNS[level];
  let index = Math.floor(Math.random() * items.length);
  if (items.length > 1 && index === lastPatternIndex[level]) {
    index = (index + 1) % items.length;
  }
  lastPatternIndex[level] = index;
  puzzle = items[index];
  size = puzzle.rows.length;

  const grid = puzzle.rows.map((row) => [...row].map((ch) => (ch === "1" ? 1 : 0)));
  solution = new Uint8Array(size * size);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      solution[r * size + c] = grid[r][c];
    }
  }
  const clues = buildClues(grid);
  rowClues = clues.rows;
  colClues = clues.cols;
  cells = new Uint8Array(size * size);
  hintsUsed = 0;
  elapsed = 0;
  timerEl.textContent = "0:00";
  state = autoStart ? "playing" : "ready";

  buildBoard();
  render();
  updateHud();
  restoreHint();

  if (autoStart) {
    overlay.hidden = true;
    startTimer();
    beep(520, 0.05, "triangle", 0.03);
  } else {
    overlayTitle.textContent = "数织";
    overlayCopy.textContent =
      "每行左侧和每列上方的数字，表示该行/列中连续填色格子的长度与顺序；多个数字之间至少间隔一个空格。点击格子循环切换：填色 → ×（标记为空）→ 空；右键可直接标记/取消 ×。所有填色格子与答案完全一致即过关。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
}

function finish() {
  state = "over";
  stopTimer();
  elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  timerEl.textContent = formatTime(elapsed);
  const previousBest = Number(readBests()[level]) || 0;
  const isNewBest = !previousBest || elapsed < previousBest;
  saveBest();
  render();
  restoreHint();
  overlayTitle.textContent = isNewBest ? `新纪录！${puzzle.name}` : `完成：${puzzle.name}`;
  overlayCopy.textContent = `${LEVELS[level].label} · 用时 ${formatTime(elapsed)} · 提示 ${hintsUsed} 次\n${
    isNewBest ? "刷新了这项难度的最佳用时。" : `本难度最佳用时 ${formatTime(Number(readBests()[level]) || elapsed)}。`
  }`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  [523, 659, 784, 1046].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.14, "triangle", 0.04), index * 90);
  });
}

function checkWin() {
  if (state !== "playing") return;
  if (isSolved()) finish();
}

function handleLeft(index) {
  if (state !== "playing") return;
  cells[index] = (cells[index] + 1) % 3;
  beep(cells[index] === 1 ? 520 : cells[index] === 2 ? 360 : 300, 0.035, "square", 0.025);
  render();
  checkWin();
}

function handleRight(index) {
  if (state !== "playing") return;
  cells[index] = cells[index] === 2 ? 0 : 2;
  beep(cells[index] === 2 ? 360 : 300, 0.035, "square", 0.025);
  render();
  checkWin();
}

function hint() {
  if (state !== "playing") return;
  let target = -1;
  for (let i = 0; i < solution.length; i += 1) {
    if (solution[i] === 1 && cells[i] !== 1) {
      target = i;
      break;
    }
  }
  if (target < 0) {
    for (let i = 0; i < solution.length; i += 1) {
      if (solution[i] === 0 && cells[i] === 1) {
        target = i;
        break;
      }
    }
  }
  if (target < 0) return;

  cells[target] = solution[target] === 1 ? 1 : 2;
  hintsUsed += 1;
  updateHud();
  render();
  const el = cellEls[target];
  el.classList.add("hinted");
  setTimeout(() => el.classList.remove("hinted"), 1100);
  beep(680, 0.06, "triangle", 0.035);
  setHint(solution[target] === 1 ? "已为你填出一格正确填色。" : "已为你标出一格确定为空的格子。", false, 1400);
  checkWin();
}

function checkBoard() {
  if (state !== "playing") return;
  const wrong = [];
  const missing = [];
  for (let i = 0; i < solution.length; i += 1) {
    if (cells[i] === 1 && solution[i] === 0) wrong.push(i);
    else if (solution[i] === 1 && cells[i] !== 1) missing.push(i);
  }
  if (wrong.length) {
    wrong.forEach((index) => cellEls[index].classList.add("wrong"));
    setTimeout(() => wrong.forEach((index) => cellEls[index].classList.remove("wrong")), 1100);
    setHint(`发现 ${wrong.length} 个填错的格子（已用红框标出）。`, true, 1900);
    beep(150, 0.09, "sawtooth", 0.035, 100);
    return;
  }
  if (missing.length) {
    setHint(`目前没有填错的格子，还需要填色 ${missing.length} 格。`, false, 1700);
    beep(620, 0.06, "triangle", 0.03);
    return;
  }
  setHint("当前填色完全正确！", false, 1600);
  checkWin();
}

function clearBoard() {
  if (state !== "playing") return;
  cells.fill(0);
  render();
  setHint("已清空棋盘，计时继续。", false, 1400);
  beep(300, 0.05, "square", 0.025);
}

/* ---------- 事件 ---------- */
boardEl.addEventListener("click", (event) => {
  const button = event.target.closest(".ncell");
  if (!button) return;
  handleLeft(Number(button.dataset.index));
});

boardEl.addEventListener("contextmenu", (event) => {
  const button = event.target.closest(".ncell");
  if (!button) return;
  event.preventDefault();
  handleRight(Number(button.dataset.index));
});

hintButton.addEventListener("click", hint);
checkButton.addEventListener("click", checkBoard);
clearButton.addEventListener("click", clearBoard);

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
