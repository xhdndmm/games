const boardEl = document.querySelector("#board");
const padEl = document.querySelector("#pad");
const timerEl = document.querySelector("#timer");
const hintsUsedEl = document.querySelector("#hints-used");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const notesButton = document.querySelector("#notes");
const hintButton = document.querySelector("#hint");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const LEVELS = {
  easy: { givens: 40, label: "简单" },
  normal: { givens: 33, label: "普通" },
  hard: { givens: 27, label: "困难" },
};

let level = "normal";
let puzzle = new Uint8Array(81);
let solution = new Uint8Array(81);
let values = new Uint8Array(81);
let notes = new Uint16Array(81);
let selected = -1;
let notesMode = false;
let hintsUsed = 0;
let state = "ready"; // ready / playing / over
let startTime = 0;
let elapsed = 0;
let timerId = null;
let soundOn = true;
let cells = [];

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "square", volume = 0.03) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch (error) {
    soundOn = false;
  }
}

/* ---------- 数独生成与求解 ---------- */
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function canPlace(grid, index, digit) {
  const row = Math.floor(index / 9);
  const col = index % 9;
  for (let i = 0; i < 9; i += 1) {
    if (grid[row * 9 + i] === digit || grid[i * 9 + col] === digit) return false;
  }
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  for (let r = boxRow; r < boxRow + 3; r += 1) {
    for (let c = boxCol; c < boxCol + 3; c += 1) {
      if (grid[r * 9 + c] === digit) return false;
    }
  }
  return true;
}

function generateSolved() {
  const grid = new Uint8Array(81);
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  function fill(index) {
    if (index === 81) return true;
    const order = shuffle(digits.slice());
    for (const digit of order) {
      if (!canPlace(grid, index, digit)) continue;
      grid[index] = digit;
      if (fill(index + 1)) return true;
      grid[index] = 0;
    }
    return false;
  }

  fill(0);
  return grid;
}

function countSolutions(source, limit) {
  const grid = source.slice();
  let solutions = 0;

  function candidates(index) {
    const row = Math.floor(index / 9);
    const col = index % 9;
    let used = 0;
    for (let i = 0; i < 9; i += 1) {
      used |= 1 << grid[row * 9 + i];
      used |= 1 << grid[i * 9 + col];
    }
    const boxRow = Math.floor(row / 3) * 3;
    const boxCol = Math.floor(col / 3) * 3;
    for (let r = boxRow; r < boxRow + 3; r += 1) {
      for (let c = boxCol; c < boxCol + 3; c += 1) {
        used |= 1 << grid[r * 9 + c];
      }
    }
    const list = [];
    for (let digit = 1; digit <= 9; digit += 1) {
      if (!(used & (1 << digit))) list.push(digit);
    }
    return list;
  }

  function search() {
    let bestIndex = -1;
    let bestCandidates = null;
    for (let i = 0; i < 81; i += 1) {
      if (grid[i]) continue;
      const options = candidates(i);
      if (options.length === 0) return;
      if (!bestCandidates || options.length < bestCandidates.length) {
        bestIndex = i;
        bestCandidates = options;
        if (options.length === 1) break;
      }
    }
    if (bestIndex === -1) {
      solutions += 1;
      return;
    }
    for (const digit of bestCandidates) {
      grid[bestIndex] = digit;
      search();
      grid[bestIndex] = 0;
      if (solutions >= limit) return;
    }
  }

  search();
  return solutions;
}

function makePuzzle(targetGivens) {
  const answer = generateSolved();
  const board = answer.slice();
  const order = shuffle([...Array(81).keys()]);
  let givens = 81;

  // 多轮重试：前一轮因破坏唯一解而保留下来的格子，局面变化后可能可以再次挖掉
  for (let round = 0; round < 6 && givens > targetGivens; round += 1) {
    let changed = false;
    const indices = round === 0 ? order : shuffle(order.filter((index) => board[index] !== 0));
    for (const index of indices) {
      if (givens <= targetGivens) break;
      const backup = board[index];
      board[index] = 0;
      if (countSolutions(board, 2) !== 1) {
        board[index] = backup;
      } else {
        givens -= 1;
        changed = true;
      }
    }
    if (!changed) break;
  }

  return { puzzle: board, solution: answer };
}

/* ---------- 界面构建 ---------- */
function buildBoard() {
  boardEl.innerHTML = "";
  cells = [];

  for (let index = 0; index < 81; index += 1) {
    const row = Math.floor(index / 9);
    const col = index % 9;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scell";
    if (col === 2 || col === 5) button.classList.add("br");
    if (row === 2 || row === 5) button.classList.add("bb");
    button.innerHTML = '<span class="val"></span><span class="notes"></span>';
    const notesEl = button.querySelector(".notes");
    for (let n = 1; n <= 9; n += 1) {
      const span = document.createElement("span");
      span.textContent = String(n);
      notesEl.appendChild(span);
    }
    button.addEventListener("click", () => selectCell(index));
    boardEl.appendChild(button);
    cells.push(button);
  }
}

function buildPad() {
  padEl.innerHTML = "";
  for (let digit = 1; digit <= 9; digit += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(digit);
    button.setAttribute("aria-label", `输入 ${digit}`);
    button.addEventListener("click", () => inputDigit(digit));
    padEl.appendChild(button);
  }
  const erase = document.createElement("button");
  erase.type = "button";
  erase.className = "erase";
  erase.textContent = "擦除";
  erase.addEventListener("click", eraseCell);
  padEl.appendChild(erase);
}

/* ---------- 计时与记录 ---------- */
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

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

function bestKey() {
  return `playground-sudoku-best-${level}`;
}

function showBest() {
  const best = Number(localStorage.getItem(bestKey()));
  bestEl.textContent = best > 0 ? formatTime(best) : "--";
}

/* ---------- 渲染与状态 ---------- */
function conflictSet() {
  const conflicts = new Set();

  function markGroup(indices) {
    const seen = new Map();
    for (const index of indices) {
      const value = values[index];
      if (!value) continue;
      if (!seen.has(value)) seen.set(value, []);
      seen.get(value).push(index);
    }
    for (const list of seen.values()) {
      if (list.length > 1) list.forEach((index) => conflicts.add(index));
    }
  }

  for (let r = 0; r < 9; r += 1) {
    const row = [];
    const col = [];
    for (let c = 0; c < 9; c += 1) {
      row.push(r * 9 + c);
      col.push(c * 9 + r);
    }
    markGroup(row);
    markGroup(col);
  }
  for (let br = 0; br < 3; br += 1) {
    for (let bc = 0; bc < 3; bc += 1) {
      const box = [];
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          box.push((br * 3 + r) * 9 + (bc * 3 + c));
        }
      }
      markGroup(box);
    }
  }
  return conflicts;
}

function render() {
  const conflicts = conflictSet();
  const selectedValue = selected >= 0 ? values[selected] : 0;
  const selectedRow = selected >= 0 ? Math.floor(selected / 9) : -1;
  const selectedCol = selected >= 0 ? selected % 9 : -1;
  const selectedBoxRow = selectedRow >= 0 ? Math.floor(selectedRow / 3) : -1;
  const selectedBoxCol = selectedCol >= 0 ? Math.floor(selectedCol / 3) : -1;

  for (let index = 0; index < 81; index += 1) {
    const cell = cells[index];
    const row = Math.floor(index / 9);
    const col = index % 9;
    const value = values[index];
    const isPeer =
      selected >= 0 &&
      index !== selected &&
      (row === selectedRow ||
        col === selectedCol ||
        (Math.floor(row / 3) === selectedBoxRow && Math.floor(col / 3) === selectedBoxCol));

    cell.classList.toggle("given", puzzle[index] !== 0);
    cell.classList.toggle("user", puzzle[index] === 0 && value !== 0);
    cell.classList.toggle("peer", isPeer && !value);
    cell.classList.toggle("same", Boolean(selectedValue) && value === selectedValue && index !== selected);
    cell.classList.toggle("selected", index === selected);
    cell.classList.toggle("conflict", conflicts.has(index));

    cell.querySelector(".val").textContent = value ? String(value) : "";

    const notesEl = cell.querySelector(".notes");
    const mask = notes[index];
    const noteSpans = notesEl.children;
    for (let n = 1; n <= 9; n += 1) {
      const show = !value && Boolean(mask & (1 << (n - 1)));
      noteSpans[n - 1].classList.toggle("shown", show);
    }
  }
}

function updateHud() {
  hintsUsedEl.textContent = hintsUsed;
  showBest();
}

/* ---------- 操作 ---------- */
function selectCell(index) {
  if (state !== "playing") return;
  selected = index;
  beep(520, 0.03, "sine", 0.02);
  render();
}

function clearPeerNotes(index, digit) {
  const row = Math.floor(index / 9);
  const col = index % 9;
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  const bit = ~(1 << (digit - 1));

  for (let i = 0; i < 81; i += 1) {
    const r = Math.floor(i / 9);
    const c = i % 9;
    if (r === row || c === col || (r >= boxRow && r < boxRow + 3 && c >= boxCol && c < boxCol + 3)) {
      notes[i] &= bit;
    }
  }
}

function inputDigit(digit) {
  if (state !== "playing") return;
  if (selected < 0) {
    boardHintFlash("先点选一个空格");
    return;
  }
  if (puzzle[selected] !== 0) {
    boardHintFlash("题目给出的数字不能修改");
    return;
  }
  if (notesMode) {
    if (values[selected] !== 0) return;
    notes[selected] ^= 1 << (digit - 1);
    beep(420, 0.03, "sine", 0.02);
    render();
    return;
  }

  if (values[selected] === digit) {
    values[selected] = 0;
  } else {
    values[selected] = digit;
    notes[selected] = 0;
    clearPeerNotes(selected, digit);
  }
  beep(560, 0.04, "square", 0.025);
  render();
  checkWin();
}

function eraseCell() {
  if (state !== "playing") return;
  if (selected < 0 || puzzle[selected] !== 0) return;
  if (!values[selected] && !notes[selected]) return;
  values[selected] = 0;
  notes[selected] = 0;
  beep(240, 0.04, "sine", 0.02);
  render();
}

function hint() {
  if (state !== "playing") return;
  let target = -1;
  if (selected >= 0 && puzzle[selected] === 0 && values[selected] !== solution[selected]) {
    target = selected;
  } else {
    const options = [];
    for (let i = 0; i < 81; i += 1) {
      if (puzzle[i] === 0 && values[i] !== solution[i]) options.push(i);
    }
    if (options.length) target = options[Math.floor(Math.random() * options.length)];
  }
  if (target < 0) return;

  values[target] = solution[target];
  notes[target] = 0;
  clearPeerNotes(target, solution[target]);
  hintsUsed += 1;
  selected = target;
  updateHud();
  render();

  const cell = cells[target];
  cell.classList.add("hinted");
  setTimeout(() => cell.classList.remove("hinted"), 750);
  beep(680, 0.07, "triangle", 0.04);
  checkWin();
}

function checkWin() {
  for (let i = 0; i < 81; i += 1) {
    if (values[i] !== solution[i]) return;
  }
  state = "over";
  stopTimer();
  elapsed = Math.max(1, Math.floor((Date.now() - startTime) / 1000));
  timerEl.textContent = formatTime(elapsed);

  const best = Number(localStorage.getItem(bestKey())) || 0;
  const isNewBest = !best || elapsed < best;
  if (isNewBest) localStorage.setItem(bestKey(), String(elapsed));
  showBest();

  overlayTitle.textContent = isNewBest ? "新纪录！" : "完成了！";
  overlayCopy.textContent = `${LEVELS[level].label}难度 · 用时 ${formatTime(elapsed)} · 提示 ${hintsUsed} 次\n${
    isNewBest ? "刷新了这项难度的最佳用时。" : `本难度最佳用时 ${formatTime(Number(localStorage.getItem(bestKey())) || elapsed)}。`
  }`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.16, "triangle", 0.045), index * 100);
  });
}

/* ---------- 新局 ---------- */
function newGame(autoStart = true) {
  stopTimer();
  clearTimeout(boardHintFlash.timer);
  document.querySelector("#board-hint").textContent = "点击格子后输入数字，每行、每列、每宫 1-9 各一次。";
  const generated = makePuzzle(LEVELS[level].givens);
  puzzle = generated.puzzle;
  solution = generated.solution;
  values = puzzle.slice();
  notes = new Uint16Array(81);
  selected = -1;
  hintsUsed = 0;
  elapsed = 0;
  timerEl.textContent = "0:00";
  updateHud();

  if (autoStart) {
    state = "playing";
    overlay.hidden = true;
    startTimer();
    beep(520, 0.06, "triangle", 0.03);
  } else {
    state = "ready";
    overlayTitle.textContent = "数独";
    overlayCopy.textContent = "九行九列九宫，1 到 9 各出现一次。填满整个棋盘即可过关，每道题都保证只有唯一解。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
  render();
}

function boardHintFlash(message) {
  const hintEl = document.querySelector("#board-hint");
  const original = "点击格子后输入数字，每行、每列、每宫 1-9 各一次。";
  hintEl.textContent = message;
  clearTimeout(boardHintFlash.timer);
  boardHintFlash.timer = setTimeout(() => {
    hintEl.textContent = original;
  }, 1400);
}

/* ---------- 事件 ---------- */
startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
hintButton.addEventListener("click", hint);
notesButton.addEventListener("click", () => {
  notesMode = !notesMode;
  notesButton.textContent = notesMode ? "笔记：开" : "笔记：关";
  notesButton.classList.toggle("on", notesMode);
  notesButton.setAttribute("aria-pressed", String(notesMode));
});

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

document.addEventListener("keydown", (event) => {
  if (event.key === " ") {
    if (state !== "playing") {
      event.preventDefault();
      newGame(true);
    }
    return;
  }

  const key = event.key.toLowerCase();
  if (key === "n") {
    notesButton.click();
    return;
  }
  if (key === "h") {
    hint();
    return;
  }

  if (state !== "playing") return;

  if (event.key >= "1" && event.key <= "9") {
    event.preventDefault();
    inputDigit(Number(event.key));
    return;
  }
  if (event.key === "Backspace" || event.key === "Delete" || event.key === "0") {
    event.preventDefault();
    eraseCell();
    return;
  }

  const moves = {
    ArrowUp: -9,
    ArrowDown: 9,
    ArrowLeft: -1,
    ArrowRight: 1,
  };
  if (moves[event.key] !== undefined) {
    event.preventDefault();
    if (selected < 0) {
      selected = 40;
    } else {
      const row = Math.floor(selected / 9);
      const col = selected % 9;
      if (event.key === "ArrowUp" && row > 0) selected -= 9;
      if (event.key === "ArrowDown" && row < 8) selected += 9;
      if (event.key === "ArrowLeft" && col > 0) selected -= 1;
      if (event.key === "ArrowRight" && col < 8) selected += 1;
    }
    render();
  }
});

buildBoard();
buildPad();
newGame(false);
