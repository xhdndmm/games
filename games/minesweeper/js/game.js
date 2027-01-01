const LEVELS = {
  easy: { rows: 9, cols: 9, mines: 10, label: "简单" },
  normal: { rows: 16, cols: 16, mines: 40, label: "普通" },
  hard: { rows: 16, cols: 24, mines: 99, label: "困难" },
};

const boardEl = document.querySelector("#board");
const boardScroll = document.querySelector(".board-scroll");
const mineCountEl = document.querySelector("#mines");
const timerEl = document.querySelector("#timer");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const levelButtons = document.querySelectorAll(".difficulty-button");
const hintEl = document.querySelector("#board-hint");

let level = "easy";
let rows = 9;
let cols = 9;
let mineTotal = 10;
let cells = [];
let started = false;
let ended = false;
let flags = 0;
let revealedCount = 0;
let startTime = 0;
let timerId = null;
let elapsed = 0;
let pressTimer = null;
let pressCell = null;
let pressMoved = false;
let suppressClick = false;

function bestKey() {
  return `playground-minesweeper-best-${level}`;
}

function readBest() {
  const value = Number(localStorage.getItem(bestKey()));
  return value > 0 ? value : 0;
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function refreshBest() {
  const best = readBest();
  bestEl.textContent = best ? formatTime(best) : "--";
}

function updateMineCount() {
  mineCountEl.textContent = Math.max(mineTotal - flags, 0);
}

function computeCellSize(colCount, rowCount) {
  const maxWidth = Math.min(window.innerWidth - 90, 620);
  let size = Math.min(32, Math.floor((maxWidth - 3 * (colCount - 1) - 22) / colCount));

  // 横屏 / 矮屏时同时参考高度，尽量避免整页滚动
  if (window.innerHeight < 620) {
    const maxHeight = window.innerHeight - 250;
    const byHeight = Math.floor((maxHeight - 3 * (rowCount - 1) - 22) / rowCount);
    size = Math.min(size, Math.max(20, byHeight));
  }

  return Math.max(20, size);
}

function createBoard() {
  const config = LEVELS[level];
  rows = config.rows;
  cols = config.cols;
  mineTotal = config.mines;

  cells = [];
  started = false;
  ended = false;
  flags = 0;
  revealedCount = 0;
  elapsed = 0;
  startTime = 0;
  clearInterval(timerId);
  timerId = null;
  clearTimeout(pressTimer);
  pressTimer = null;
  suppressClick = false;

  boardEl.innerHTML = "";
  boardEl.style.setProperty("--cols", cols);
  boardEl.style.setProperty("--cell", `${computeCellSize(cols, rows)}px`);
  overlay.hidden = true;
  hintEl.hidden = false;
  timerEl.textContent = "0:00";
  updateMineCount();
  refreshBest();

  for (let i = 0; i < rows * cols; i += 1) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "cell";
    el.dataset.index = String(i);
    boardEl.appendChild(el);
    cells.push({ index: i, mine: false, revealed: false, flagged: false, count: 0, el });
  }

  boardScroll.scrollLeft = 0;
}

function neighbors(cell) {
  const r = Math.floor(cell.index / cols);
  const c = cell.index % cols;
  const list = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      list.push(cells[nr * cols + nc]);
    }
  }
  return list;
}

function placeMines(safeCell) {
  const safe = new Set([safeCell.index, ...neighbors(safeCell).map((cell) => cell.index)]);
  const pool = cells.filter((cell) => !safe.has(cell.index));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  pool.slice(0, mineTotal).forEach((cell) => {
    cell.mine = true;
  });
  cells.forEach((cell) => {
    if (cell.mine) return;
    cell.count = neighbors(cell).filter((item) => item.mine).length;
  });
}

function startTimer() {
  started = true;
  startTime = Date.now();
  tick();
  timerId = setInterval(tick, 500);
}

function tick() {
  if (ended) return;
  elapsed = Math.floor((Date.now() - startTime) / 1000);
  timerEl.textContent = formatTime(elapsed);
}

function renderCell(cell) {
  const el = cell.el;
  el.classList.toggle("revealed", cell.revealed);
  el.classList.toggle("flagged", cell.flagged && !cell.revealed);

  if (cell.revealed) {
    if (cell.mine) {
      el.textContent = "💣";
    } else {
      el.textContent = cell.count > 0 ? String(cell.count) : "";
      el.classList.remove("n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8");
      if (cell.count > 0) el.classList.add(`n${cell.count}`);
    }
  } else {
    el.textContent = cell.flagged ? "🚩" : "";
  }
}

function reveal(cell) {
  if (cell.revealed || cell.flagged || ended) return;
  if (!started) {
    placeMines(cell);
    startTimer();
  }

  if (cell.mine) {
    lose(cell);
    return;
  }

  const stack = [cell];
  while (stack.length) {
    const current = stack.pop();
    if (current.revealed || current.flagged) continue;
    current.revealed = true;
    current.flagged = false;
    revealedCount += 1;
    renderCell(current);
    if (current.count === 0) {
      neighbors(current).forEach((next) => {
        if (!next.revealed && !next.flagged && !next.mine) stack.push(next);
      });
    }
  }

  if (revealedCount === rows * cols - mineTotal) win();
}

function toggleFlag(cell) {
  if (cell.revealed || ended) return;
  if (!cell.flagged && flags >= mineTotal) return;
  cell.flagged = !cell.flagged;
  flags += cell.flagged ? 1 : -1;
  updateMineCount();
  renderCell(cell);
}

function chord(cell) {
  if (!cell.revealed || cell.count === 0 || ended) return;
  const around = neighbors(cell);
  const flagged = around.filter((item) => item.flagged).length;
  if (flagged !== cell.count) return;
  around.forEach((item) => {
    if (!item.flagged && !item.revealed) reveal(item);
  });
}

function win() {
  ended = true;
  clearInterval(timerId);
  elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  timerEl.textContent = formatTime(elapsed);
  cells.forEach((cell) => {
    if (cell.mine && !cell.flagged) {
      cell.flagged = true;
      renderCell(cell);
    }
  });
  flags = mineTotal;
  updateMineCount();
  hintEl.hidden = true;

  const best = readBest();
  if (!best || elapsed < best) {
    localStorage.setItem(bestKey(), String(elapsed));
  }
  refreshBest();

  overlayTitle.textContent = "排雷成功！";
  overlayCopy.textContent = `难度：${LEVELS[level].label} · 用时 ${formatTime(elapsed)}`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
}

function lose(boomCell) {
  ended = true;
  clearInterval(timerId);
  boomCell.revealed = true;
  boomCell.el.classList.add("boom");
  renderCell(boomCell);

  cells.forEach((cell) => {
    if (cell.mine && !cell.flagged) {
      cell.revealed = true;
      renderCell(cell);
    } else if (!cell.mine && cell.flagged) {
      cell.revealed = true;
      cell.el.classList.add("wrong");
      cell.el.textContent = "✕";
    }
  });
  hintEl.hidden = true;

  overlayTitle.textContent = "踩到地雷了";
  overlayCopy.textContent = `坚持了 ${formatTime(elapsed)}，再试一次吧。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
}

// 点击 / 长按
boardEl.addEventListener("click", (event) => {
  const el = event.target.closest(".cell");
  if (!el) return;
  const cell = cells[Number(el.dataset.index)];
  if (!cell) return;
  if (cell.revealed) {
    chord(cell);
  } else if (event.detail <= 1) {
    reveal(cell);
  }
});

boardEl.addEventListener("contextmenu", (event) => {
  const el = event.target.closest(".cell");
  if (!el) return;
  event.preventDefault();
  const cell = cells[Number(el.dataset.index)];
  if (cell) toggleFlag(cell);
});

boardEl.addEventListener("touchstart", (event) => {
  const el = event.target.closest(".cell");
  if (!el) return;
  pressCell = cells[Number(el.dataset.index)];
  pressMoved = false;
  pressTimer = setTimeout(() => {
    if (!pressCell) return;
    toggleFlag(pressCell);
    suppressClick = true;
    if (navigator.vibrate) navigator.vibrate(12);
  }, 380);
}, { passive: true });

boardEl.addEventListener("touchmove", () => {
  pressMoved = true;
  clearTimeout(pressTimer);
}, { passive: true });

boardEl.addEventListener("touchend", () => {
  clearTimeout(pressTimer);
  pressCell = null;
  // 长按插旗后，抑制随后的 click；点击处理器会负责重置
  if (suppressClick) {
    setTimeout(() => { suppressClick = false; }, 600);
  }
}, { passive: true });

// 长按已经处理为插旗，阻止随后的点击翻开
boardEl.addEventListener("click", (event) => {
  if (suppressClick) {
    suppressClick = false;
    event.stopPropagation();
    event.preventDefault();
  }
}, true);

levelButtons.forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.level === level) {
      createBoard();
      return;
    }
    level = button.dataset.level;
    levelButtons.forEach((item) => item.classList.toggle("active", item === button));
    createBoard();
  });
});

restartButton.addEventListener("click", createBoard);
startButton.addEventListener("click", createBoard);

window.addEventListener("resize", () => {
  boardEl.style.setProperty("--cell", `${computeCellSize(cols, rows)}px`);
});

createBoard();
