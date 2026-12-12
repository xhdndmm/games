/* 推箱子关卡：由 tools 中的求解器验证过，均可解 */
const LEVELS = [
  // 1 · 一步入门
  [
    "#########",
    "#       #",
    "#  @$.  #",
    "#       #",
    "#########",
  ],
  // 2 · 两个箱子
  [
    "##########",
    "#        #",
    "#  .  .  #",
    "#  $  $  #",
    "#   @    #",
    "##########",
  ],
  // 3 · 绕过一堵墙
  [
    "#########",
    "#       #",
    "#  ###  #",
    "#  $ .  #",
    "#  @    #",
    "#########",
  ],
  // 4 · 三只箱子
  [
    "##########",
    "#        #",
    "#  .  .. #",
    "#  $  $$ #",
    "#     @  #",
    "#        #",
    "##########",
  ],
  // 5 · 绕柱
  [
    "##########",
    "#  #     #",
    "#  # .   #",
    "#  # $   #",
    "#    @   #",
    "#     $  #",
    "#   .    #",
    "##########",
  ],
  // 6 · 分头行动
  [
    "##########",
    "#   #    #",
    "# . #  . #",
    "#  $#  $ #",
    "#   @    #",
    "#        #",
    "##########",
  ],
  // 7 · 先下后上
  [
    "##########",
    "#        #",
    "#  .  .  #",
    "#  $  $  #",
    "#  #  #  #",
    "#    @   #",
    "##########",
  ],
  // 8 · 换边
  [
    "##########",
    "#        #",
    "#  $  .  #",
    "#  #  #  #",
    "#  .  $  #",
    "#    @   #",
    "##########",
  ],
  // 9 · 穿门
  [
    "##########",
    "#    #   #",
    "# .  # $ #",
    "#  $ #   #",
    "#    @   #",
    "#  .     #",
    "#        #",
    "##########",
  ],
  // 10 · 最后的长路
  [
    "##########",
    "#   #    #",
    "# . #  $ #",
    "#  $#    #",
    "#   @    #",
    "#  .     #",
    "#        #",
    "##########",
  ],
];

const boardEl = document.querySelector("#board");
const boardHint = document.querySelector("#board-hint");
const levelEl = document.querySelector("#level");
const movesEl = document.querySelector("#moves");
const pushesEl = document.querySelector("#pushes");
const bestEl = document.querySelector("#best");
const pickerEl = document.querySelector("#level-picker");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const nextButton = document.querySelector("#next");
const replayButton = document.querySelector("#replay");
const restartButton = document.querySelector("#restart");
const undoButton = document.querySelector("#undo");
const soundButton = document.querySelector("#sound");
const padButtons = document.querySelectorAll(".pad button");

const BEST_KEY = "playground-sokoban-best";
const DEFAULT_HINT = "方向键 / WASD 移动 · Z 撤销 · R 重来";
const DIRS = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

let levelIndex = 0;
let cols = 0;
let rowCount = 0;
let walls = new Set();
let targets = new Set();
let boxes = [];
let player = { x: 0, y: 0 };
let playerEl = null;
let moves = 0;
let pushes = 0;
let history = [];
let solved = false;
let soundOn = true;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.06, type = "square", volume = 0.035) {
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

function winSound() {
  [523, 659, 784, 1046].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.16, "triangle", 0.05), index * 110);
  });
}

/* ---------- 最佳成绩 ---------- */
function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function saveBest(level, value) {
  try {
    const all = readBests();
    const current = Number(all[level]) || Infinity;
    if (value < current) all[level] = value;
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch (error) {
    /* 隐私模式下忽略 */
  }
}

/* ---------- 关卡构建 ---------- */
function parseLevel(rows) {
  cols = Math.max(...rows.map((row) => row.length));
  rows = rows.map((row) => row.padEnd(cols, "#"));
  rowCount = rows.length;

  walls = new Set();
  targets = new Set();
  boxes = [];
  player = { x: 0, y: 0 };

  rows.forEach((row, y) => {
    for (let x = 0; x < cols; x += 1) {
      const cell = row[x] || "#";
      const index = y * cols + x;
      if (cell === "#") walls.add(index);
      if (cell === "." || cell === "*" || cell === "+") targets.add(index);
      if (cell === "$" || cell === "*") boxes.push({ x, y, el: null });
      if (cell === "@" || cell === "+") player = { x, y };
    }
  });

  return rows;
}

function buildBoard(rows) {
  boardEl.innerHTML = "";
  boardEl.style.setProperty("--cols", cols);
  boardEl.style.setProperty("--rows", rows.length);
  boardEl.style.aspectRatio = `${cols} / ${rows.length}`;

  rows.forEach((row, y) => {
    for (let x = 0; x < cols; x += 1) {
      const cell = row[x] || "#";
      const tile = document.createElement("div");
      const isWall = cell === "#";
      tile.className = `tile ${isWall ? "wall" : "floor"}`;
      if (!isWall && (x + y) % 2 === 1) tile.classList.add("alt");
      if (targets.has(y * cols + x)) tile.classList.add("target");
      boardEl.appendChild(tile);
    }
  });

  boxes.forEach((box) => {
    const el = document.createElement("div");
    el.className = "box";
    boardEl.appendChild(el);
    box.el = el;
  });

  playerEl = document.createElement("div");
  playerEl.className = "player";
  boardEl.appendChild(playerEl);
}

function loadLevel(index) {
  levelIndex = (index + LEVELS.length) % LEVELS.length;
  const rows = parseLevel(LEVELS[levelIndex]);
  moves = 0;
  pushes = 0;
  history = [];
  solved = false;
  buildBoard(rows);
  renderPositions();
  updateHud();
  updatePicker();
  overlay.hidden = true;
  nextButton.textContent = levelIndex === LEVELS.length - 1 ? "回到第一关" : "下一关";
  setHint(DEFAULT_HINT, false);
  levelEl.textContent = String(levelIndex + 1).padStart(2, "0");
}

/* ---------- 渲染 ---------- */
function renderPositions() {
  const cellX = 100 / cols;
  const cellY = 100 / rowCount;
  boxes.forEach((box) => {
    box.el.style.left = `${box.x * cellX}%`;
    box.el.style.top = `${box.y * cellY}%`;
    box.el.classList.toggle("on-target", targets.has(box.y * cols + box.x));
  });
  playerEl.style.left = `${player.x * cellX}%`;
  playerEl.style.top = `${player.y * cellY}%`;
}

function updateHud() {
  movesEl.textContent = moves;
  pushesEl.textContent = pushes;
  const best = readBests()[levelIndex];
  bestEl.textContent = best ? `${best} 步` : "--";
}

function updatePicker() {
  const bests = readBests();
  [...pickerEl.children].forEach((button, index) => {
    button.classList.toggle("active", index === levelIndex);
    button.classList.toggle("done", Boolean(bests[index]));
  });
}

function setHint(text, warn) {
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
}

/* ---------- 移动 ---------- */
function snapshot() {
  return {
    player: { x: player.x, y: player.y },
    boxes: boxes.map((box) => ({ x: box.x, y: box.y })),
    moves,
    pushes,
  };
}

function boxAt(x, y) {
  return boxes.find((box) => box.x === x && box.y === y);
}

function step(dirX, dirY) {
  if (solved) return;
  const nextX = player.x + dirX;
  const nextY = player.y + dirY;
  if (nextX < 0 || nextY < 0 || nextX >= cols || nextY >= rowCount) return;
  const nextIndex = nextY * cols + nextX;

  if (walls.has(nextIndex)) {
    beep(120, 0.04, "sine", 0.02);
    return;
  }

  const box = boxAt(nextX, nextY);
  if (box) {
    const destX = nextX + dirX;
    const destY = nextY + dirY;
    if (destX < 0 || destY < 0 || destX >= cols || destY >= rowCount) return;
    const destIndex = destY * cols + destX;
    if (walls.has(destIndex) || boxAt(destX, destY)) {
      beep(120, 0.04, "sine", 0.02);
      return;
    }
    history.push(snapshot());
    if (history.length > 400) history.shift();
    box.x = destX;
    box.y = destY;
    pushes += 1;
    beep(240, 0.07, "square", 0.04);
  } else {
    history.push(snapshot());
    if (history.length > 400) history.shift();
    beep(520, 0.03, "sine", 0.02);
  }

  player.x = nextX;
  player.y = nextY;
  moves += 1;
  renderPositions();
  updateHud();
  checkState();
}

function undo() {
  if (solved || !history.length) return;
  const state = history.pop();
  player = { ...state.player };
  state.boxes.forEach((position, index) => {
    boxes[index].x = position.x;
    boxes[index].y = position.y;
  });
  moves = state.moves;
  pushes = state.pushes;
  renderPositions();
  updateHud();
  setHint(DEFAULT_HINT, false);
  boxes.forEach((box) => box.el.classList.remove("stuck"));
  beep(320, 0.06, "triangle", 0.03);
}

function isCorner(x, y) {
  const blocked = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rowCount) return true;
    return walls.has(cy * cols + cx);
  };
  return (blocked(x - 1, y) || blocked(x + 1, y)) && (blocked(x, y - 1) || blocked(x, y + 1));
}

function checkState() {
  const won = boxes.every((box) => targets.has(box.y * cols + box.x));
  if (won) {
    solved = true;
    const best = readBests()[levelIndex];
    const isNewBest = !best || moves < best;
    saveBest(levelIndex, moves);
    updateHud();
    updatePicker();
    overlayTitle.textContent = isNewBest ? "新纪录！" : "过关！";
    overlayCopy.textContent = `第 ${levelIndex + 1} 关 · 用了 ${moves} 步，推动箱子 ${pushes} 次。${
      isNewBest ? "\n这是你在这关的最少步数。" : `\n本关最佳：${readBests()[levelIndex]} 步。`
    }`;
    overlay.hidden = false;
    winSound();
    return;
  }

  const stuck = boxes.filter((box) => !targets.has(box.y * cols + box.x) && isCorner(box.x, box.y));
  boxes.forEach((box) => box.el.classList.toggle("stuck", stuck.includes(box)));
  if (stuck.length) {
    setHint("有箱子被推进死角了，按 Z 撤销一步。", true);
  } else {
    setHint(DEFAULT_HINT, false);
  }
}

/* ---------- 事件 ---------- */
function buildPicker() {
  pickerEl.innerHTML = "";
  LEVELS.forEach((_, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "level-button";
    button.textContent = String(index + 1);
    button.setAttribute("aria-label", `第 ${index + 1} 关`);
    button.addEventListener("click", () => loadLevel(index));
    pickerEl.appendChild(button);
  });
  updatePicker();
}

function moveBy(name) {
  const dir = DIRS[name];
  if (dir) step(dir[0], dir[1]);
}

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  const map = {
    arrowup: "up",
    w: "up",
    arrowdown: "down",
    s: "down",
    arrowleft: "left",
    a: "left",
    arrowright: "right",
    d: "right",
  };
  if (map[key]) {
    event.preventDefault();
    moveBy(map[key]);
    return;
  }
  if (key === "z") {
    event.preventDefault();
    undo();
    return;
  }
  if (key === "r") {
    event.preventDefault();
    loadLevel(levelIndex);
  }
});

padButtons.forEach((button) => {
  const dir = button.dataset.dir;
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    moveBy(dir);
  });
});

restartButton.addEventListener("click", () => loadLevel(levelIndex));
undoButton.addEventListener("click", undo);

nextButton.addEventListener("click", () => loadLevel(levelIndex + 1));
replayButton.addEventListener("click", () => loadLevel(levelIndex));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

/* 触摸滑动 */
let swipeStart = null;

boardEl.addEventListener("pointerdown", (event) => {
  swipeStart = { x: event.clientX, y: event.clientY };
});

boardEl.addEventListener("pointerup", (event) => {
  if (!swipeStart) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    step(dx > 0 ? 1 : -1, 0);
  } else {
    step(0, dy > 0 ? 1 : -1);
  }
});

buildPicker();
loadLevel(0);
