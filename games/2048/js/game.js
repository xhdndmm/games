const SIZE = 4;
const POS = ["12px", "calc(25% + 9px)", "calc(50% + 6px)", "calc(75% + 3px)"];
const BEST_KEY = "playground-2048-best";

const boardEl = document.querySelector("#board");
const scoreEl = document.querySelector("#score");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");

let grid = [];
let tiles = [];
let score = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let over = false;
let won = false;
let keepPlaying = false;
let locked = false;
let overlayAction = startGame;

bestEl.textContent = best;

// 画背景格子
for (let r = 0; r < SIZE; r += 1) {
  for (let c = 0; c < SIZE; c += 1) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.style.left = POS[c];
    cell.style.top = POS[r];
    boardEl.appendChild(cell);
  }
}

function emptyGrid() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
}

function valueClass(value) {
  return value > 2048 ? "value-super" : `value-${value}`;
}

function createTile(r, c, value, isNew) {
  const el = document.createElement("div");
  el.className = `tile ${valueClass(value)}`;
  el.dataset.len = String(value).length;
  el.textContent = value;
  el.style.left = POS[c];
  el.style.top = POS[r];
  if (isNew) {
    el.classList.add("new");
    el.addEventListener("animationend", () => el.classList.remove("new"), { once: true });
  }
  boardEl.appendChild(el);

  const tile = { r, c, value, el };
  grid[r][c] = tile;
  tiles.push(tile);
  return tile;
}

function moveTile(tile) {
  tile.el.style.left = POS[tile.c];
  tile.el.style.top = POS[tile.r];
}

function updateTileValue(tile) {
  tile.el.classList.remove("value-2", "value-4", "value-8", "value-16", "value-32", "value-64",
    "value-128", "value-256", "value-512", "value-1024", "value-2048", "value-super");
  tile.el.classList.add(valueClass(tile.value));
  tile.el.dataset.len = String(tile.value).length;
  tile.el.textContent = tile.value;
}

function emptyCells() {
  const cells = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (!grid[r][c]) cells.push([r, c]);
    }
  }
  return cells;
}

function addRandomTile() {
  const cells = emptyCells();
  if (!cells.length) return;
  const [r, c] = cells[Math.floor(Math.random() * cells.length)];
  createTile(r, c, Math.random() < 0.9 ? 2 : 4, true);
}

function setScore(next) {
  score = next;
  scoreEl.textContent = score;
  if (score > best) {
    best = score;
    bestEl.textContent = best;
    localStorage.setItem(BEST_KEY, String(best));
  }
}

function linesFor(direction) {
  const lines = [];
  if (direction === "left" || direction === "right") {
    for (let r = 0; r < SIZE; r += 1) {
      const line = [];
      for (let i = 0; i < SIZE; i += 1) {
        line.push([r, direction === "left" ? i : SIZE - 1 - i]);
      }
      lines.push(line);
    }
  } else {
    for (let c = 0; c < SIZE; c += 1) {
      const line = [];
      for (let i = 0; i < SIZE; i += 1) {
        line.push([direction === "up" ? i : SIZE - 1 - i, c]);
      }
      lines.push(line);
    }
  }
  return lines;
}

function move(direction) {
  if (over || locked || !overlay.hidden) return;

  let moved = false;
  let gained = 0;
  const dead = [];
  const mergedTiles = new Set();

  linesFor(direction).forEach((line) => {
    const source = line.map(([r, c]) => grid[r][c]).filter(Boolean);
    const result = [];

    source.forEach((tile) => {
      const last = result[result.length - 1];
      if (last && last.value === tile.value && !mergedTiles.has(last)) {
        mergedTiles.add(last);
        last.value *= 2;
        gained += last.value;
        tiles = tiles.filter((item) => item !== tile);
        dead.push({ el: tile.el, target: last });
        moved = true;
      } else {
        result.push(tile);
      }
    });

    // 清空当前行/列，再按压缩后的结果重新落位
    line.forEach(([r, c]) => {
      grid[r][c] = null;
    });

    result.forEach((tile, index) => {
      const [r, c] = line[index];
      if (tile.r !== r || tile.c !== c) moved = true;
      tile.r = r;
      tile.c = c;
      grid[r][c] = tile;
    });
  });

  if (!moved) return;

  tiles.forEach(moveTile);

  mergedTiles.forEach((tile) => {
    updateTileValue(tile);
    setTimeout(() => {
      tile.el.classList.add("merged");
      tile.el.addEventListener("animationend", () => tile.el.classList.remove("merged"), { once: true });
    }, 120);
  });

  // 被合并的方块先滑到目标位置再消失
  dead.forEach(({ el, target }) => {
    el.classList.add("ghost");
    el.style.left = POS[target.c];
    el.style.top = POS[target.r];
    setTimeout(() => el.remove(), 160);
  });

  setScore(score + gained);
  addRandomTile();

  if (!won && tiles.some((tile) => tile.value >= 2048)) {
    won = true;
    if (!keepPlaying) {
      showOverlay("达到 2048！", "很棒！你可以继续冲更高的分数。", "继续挑战", () => {
        keepPlaying = true;
        overlay.hidden = true;
        if (!canMove()) {
          over = true;
          showOverlay("没有可以移动的方块了", `本局得分 ${score}，最高分 ${best}。`, "再来一局", startGame);
        }
      });
      return;
    }
  }

  if (!canMove()) {
    over = true;
    showOverlay("没有可以移动的方块了", `本局得分 ${score}，最高分 ${best}。`, "再来一局", startGame);
  }
}

function canMove() {
  if (emptyCells().length) return true;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const value = grid[r][c].value;
      if (c + 1 < SIZE && grid[r][c + 1].value === value) return true;
      if (r + 1 < SIZE && grid[r + 1][c].value === value) return true;
    }
  }
  return false;
}

function showOverlay(title, copy, buttonText, action) {
  overlayTitle.textContent = title;
  overlayCopy.textContent = copy;
  startButton.textContent = buttonText;
  overlayAction = action;
  overlay.hidden = false;
}

function startGame() {
  boardEl.querySelectorAll(".tile").forEach((el) => el.remove());
  grid = emptyGrid();
  tiles = [];
  over = false;
  won = false;
  keepPlaying = false;
  locked = false;
  setScore(0);
  overlay.hidden = true;
  addRandomTile();
  addRandomTile();
}

restartButton.addEventListener("click", startGame);

startButton.addEventListener("click", () => {
  overlayAction();
});

const keyDirections = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  a: "left",
  d: "right",
  w: "up",
  s: "down",
  A: "left",
  D: "right",
  W: "up",
  S: "down",
};

document.addEventListener("keydown", (event) => {
  const direction = keyDirections[event.key];
  if (!direction) return;
  event.preventDefault();
  move(direction);
});

document.querySelectorAll("[data-direction]").forEach((button) => {
  button.addEventListener("click", () => move(button.dataset.direction));
});

// 触屏滑动
let touchStart = null;
boardEl.addEventListener("touchstart", (event) => {
  const touch = event.changedTouches[0];
  touchStart = { x: touch.clientX, y: touch.clientY };
}, { passive: true });

boardEl.addEventListener("touchend", (event) => {
  if (!touchStart) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStart.x;
  const dy = touch.clientY - touchStart.y;
  touchStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    move(dx > 0 ? "right" : "left");
  } else {
    move(dy > 0 ? "down" : "up");
  }
}, { passive: true });

showOverlay("合并到 2048", "用方向键滑动方块，相同的数字会合并。", "开始游戏", startGame);
