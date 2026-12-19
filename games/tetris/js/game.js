const canvas = document.querySelector("#board");
const context = canvas.getContext("2d");
const nextCanvas = document.querySelector("#next");
const nextContext = nextCanvas.getContext("2d");
const holdCanvas = document.querySelector("#hold");
const holdContext = holdCanvas.getContext("2d");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const scoreElement = document.querySelector("#score");
const linesElement = document.querySelector("#lines");
const levelElement = document.querySelector("#level");

const COLUMNS = 10;
const ROWS = 20;
const CELL = 30;
const LOCK_DELAY = 500; // 毫秒，俄罗斯方块准则的落地锁定延迟
const MAX_LOCK_RESETS = 15;
const LINES_PER_LEVEL = 10;
const COLORS = [null, "#f1745f", "#f7c84b", "#d8f45c", "#49b5a5", "#7b8ff2", "#e988c0", "#f7a34b"];

// SRS 标准形状（状态 0 = 出生朝向）
const SPAWN_MATRICES = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
};
const PIECE_ORDER = ["I", "O", "T", "S", "Z", "J", "L"];
const PIECE_COLORS = { I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7 };

function rotateCW(matrix) {
  return matrix[0].map((_, column) => matrix.map((row) => row[column]).reverse());
}

const STATES = {};
PIECE_ORDER.forEach((type) => {
  const states = [SPAWN_MATRICES[type]];
  for (let i = 1; i < 4; i += 1) states.push(rotateCW(states[i - 1]));
  STATES[type] = states;
});

// SRS 踢墙表：表内 y 以“向上为正”，使用时转换为屏幕坐标（向下为正）
const KICKS_JLSTZ = {
  "0>1": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "1>0": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  "1>2": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  "2>1": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "2>3": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  "3>2": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "3>0": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "0>3": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
};
const KICKS_I = {
  "0>1": [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  "1>0": [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  "1>2": [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  "2>1": [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  "2>3": [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  "3>2": [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  "3>0": [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  "0>3": [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
};

let board;
let piece;
let nextType;
let holdType = null;
let holdUsed = false;
let bag = [];
let score;
let lines;
let level;
let dropCounter;
let lockTimer;
let lockResets;
let lastTime;
let animationFrame;
let playing = false;

function createBoard() {
  return Array.from({ length: ROWS }, () => Array(COLUMNS).fill(0));
}

function nextShapeType() {
  // 7-bag 随机器：每七块保证出现一次所有方块
  if (!bag.length) {
    bag = PIECE_ORDER.slice();
    for (let i = bag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  return bag.pop();
}

function makePiece(type) {
  const matrix = STATES[type][0];
  return {
    type,
    rot: 0,
    x: Math.floor((COLUMNS - matrix[0].length) / 2),
    y: 0,
  };
}

function collides(targetPiece = piece, x = targetPiece.x, y = targetPiece.y, rot = targetPiece.rot) {
  const matrix = STATES[targetPiece.type][rot];
  return matrix.some((row, cy) => row.some((value, cx) => {
    if (!value) return false;
    const px = x + cx;
    const py = y + cy;
    if (px < 0 || px >= COLUMNS || py >= ROWS) return true;
    if (py < 0) return false; // 棋盘上方允许旋转踢墙
    return board[py][px] !== 0;
  }));
}

function gravitySeconds() {
  const value = 0.8 - (level - 1) * 0.007;
  return Math.max(0.02, Math.pow(Math.max(0.05, value), level - 1));
}

function updateHud() {
  scoreElement.textContent = score;
  linesElement.textContent = lines;
  levelElement.textContent = level;
}

function drawCell(target, x, y, color, size = CELL, alpha = 1) {
  if (alpha < 1) {
    target.save();
    target.globalAlpha = alpha;
  }
  target.fillStyle = color;
  target.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  if (alpha < 1) target.restore();
}

function drawMatrix(target, matrix, offset, size = CELL, alpha = 1) {
  matrix.forEach((row, y) => {
    row.forEach((value, x) => {
      if (value) drawCell(target, x + offset.x, y + offset.y, COLORS[value], size, alpha);
    });
  });
}

function ghostY() {
  let y = piece.y;
  while (!collides(piece, piece.x, y + 1, piece.rot)) y += 1;
  return y;
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  board.forEach((row, y) => {
    row.forEach((value, x) => {
      if (value) drawCell(context, x, y, COLORS[value]);
    });
  });
  if (piece) {
    const gy = ghostY();
    if (gy !== piece.y) drawMatrix(context, STATES[piece.type][piece.rot], { x: piece.x, y: gy }, CELL, 0.2);
    drawMatrix(context, STATES[piece.type][piece.rot], { x: piece.x, y: piece.y });
  }
}

function drawPreview(target, type) {
  target.clearRect(0, 0, target.canvas.width, target.canvas.height);
  if (!type) return;
  const matrix = STATES[type][0];
  let minX = 4;
  let maxX = -1;
  let minY = 4;
  let maxY = -1;
  matrix.forEach((row, y) => row.forEach((value, x) => {
    if (!value) return;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }));
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const size = 24;
  const offset = {
    x: (target.canvas.width / size - width) / 2 - minX,
    y: (target.canvas.height / size - height) / 2 - minY,
  };
  for (let cy = minY; cy <= maxY; cy += 1) {
    for (let cx = minX; cx <= maxX; cx += 1) {
      if (matrix[cy][cx]) drawCell(target, cx + offset.x, cy + offset.y, COLORS[PIECE_COLORS[type]], size);
    }
  }
}

function drawNext() {
  drawPreview(nextContext, nextType);
}

function drawHold() {
  drawPreview(holdContext, holdType);
}

function resetLockDelay() {
  if (!playing) return;
  if (!collides(piece, piece.x, piece.y + 1, piece.rot) && lockResets < MAX_LOCK_RESETS) {
    lockTimer = 0;
    lockResets += 1;
  }
}

function moveHorizontal(dx) {
  if (!playing) return false;
  if (collides(piece, piece.x + dx, piece.y, piece.rot)) return false;
  piece.x += dx;
  resetLockDelay();
  return true;
}

function rotate(direction) {
  if (!playing) return false;
  const from = piece.rot;
  const to = (from + direction + 4) % 4;
  const table = piece.type === "O"
    ? [[0, 0]]
    : (piece.type === "I" ? KICKS_I : KICKS_JLSTZ)[`${from}>${to}`] || [[0, 0]];
  for (const [dx, yUp] of table) {
    const dy = -yUp;
    if (!collides(piece, piece.x + dx, piece.y + dy, to)) {
      piece.x += dx;
      piece.y += dy;
      piece.rot = to;
      resetLockDelay();
      return true;
    }
  }
  return false;
}

function clearLines() {
  let cleared = 0;
  for (let y = ROWS - 1; y >= 0; y -= 1) {
    if (board[y].every(Boolean)) {
      board.splice(y, 1);
      board.unshift(Array(COLUMNS).fill(0));
      cleared += 1;
      y += 1;
    }
  }
  if (cleared) {
    // 准则计分：单消 100 / 双消 300 / 三消 500 / 四消 800，乘以当前等级
    score += [0, 100, 300, 500, 800][cleared] * level;
    lines += cleared;
    level = Math.floor(lines / LINES_PER_LEVEL) + 1;
    updateHud();
  }
  return cleared;
}

function lockPiece() {
  const matrix = STATES[piece.type][piece.rot];
  let aboveTop = false;
  matrix.forEach((row, cy) => row.forEach((value, cx) => {
    if (!value) return;
    if (piece.y + cy < 0) aboveTop = true;
  }));
  if (aboveTop) {
    endGame();
    return;
  }
  matrix.forEach((row, cy) => row.forEach((value, cx) => {
    if (value) board[piece.y + cy][piece.x + cx] = value;
  }));
  clearLines();
  spawnNext();
}

function spawnNext() {
  piece = makePiece(nextType);
  nextType = nextShapeType();
  holdUsed = false;
  dropCounter = 0;
  lockTimer = 0;
  lockResets = 0;
  drawNext();
  if (collides(piece, piece.x, piece.y, piece.rot)) {
    endGame();
  }
}

function softDrop() {
  if (!playing) return;
  if (collides(piece, piece.x, piece.y + 1, piece.rot)) return;
  piece.y += 1;
  score += 1;
  dropCounter = 0;
  lockTimer = 0;
  updateHud();
}

function hardDrop() {
  if (!playing) return;
  let dropped = 0;
  while (!collides(piece, piece.x, piece.y + 1, piece.rot)) {
    piece.y += 1;
    dropped += 1;
  }
  score += dropped * 2;
  updateHud();
  lockPiece();
}

function hold() {
  if (!playing || holdUsed || !piece) return;
  const currentType = piece.type;
  if (holdType == null) {
    holdType = currentType;
    piece = makePiece(nextType);
    nextType = nextShapeType();
    drawNext();
  } else {
    const swapType = holdType;
    holdType = currentType;
    piece = makePiece(swapType);
  }
  holdUsed = true;
  dropCounter = 0;
  lockTimer = 0;
  lockResets = 0;
  drawHold();
  if (collides(piece, piece.x, piece.y, piece.rot)) endGame();
}

function startGame() {
  cancelAnimationFrame(animationFrame);
  board = createBoard();
  bag = [];
  piece = makePiece(nextShapeType());
  nextType = nextShapeType();
  holdType = null;
  holdUsed = false;
  score = 0;
  lines = 0;
  level = 1;
  dropCounter = 0;
  lockTimer = 0;
  lockResets = 0;
  lastTime = 0;
  playing = true;
  updateHud();
  overlay.hidden = true;
  drawNext();
  drawHold();
  if (collides(piece, piece.x, piece.y, piece.rot)) {
    endGame();
    return;
  }
  draw();
  update();
}

function endGame() {
  playing = false;
  cancelAnimationFrame(animationFrame);
  overlayTitle.textContent = "游戏结束";
  overlayCopy.textContent = `最终得分 ${score} · 消行 ${lines} · 等级 ${level}`;
  overlay.querySelector("#start").textContent = "再来一局";
  overlay.hidden = false;
  draw();
}

function update(time = 0) {
  if (!playing) return;
  if (!lastTime) lastTime = time;
  const delta = Math.min(time - lastTime, 100);
  lastTime = time;

  if (!collides(piece, piece.x, piece.y + 1, piece.rot)) {
    lockTimer = 0;
    dropCounter += delta;
    const interval = gravitySeconds() * 1000;
    let guard = 0;
    while (dropCounter >= interval && guard < 24 && !collides(piece, piece.x, piece.y + 1, piece.rot)) {
      piece.y += 1;
      dropCounter -= interval;
      guard += 1;
    }
    if (collides(piece, piece.x, piece.y + 1, piece.rot)) dropCounter = 0;
  } else {
    dropCounter = 0;
    lockTimer += delta;
    if (lockTimer >= LOCK_DELAY) {
      lockPiece();
      if (!playing) return;
    }
  }

  draw();
  animationFrame = requestAnimationFrame(update);
}

document.querySelector("#start").addEventListener("click", startGame);
document.querySelector("#restart").addEventListener("click", startGame);

document.addEventListener("keydown", (event) => {
  const key = event.key;
  if (!playing) {
    if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " "].includes(key)) startGame();
    return;
  }
  if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " "].includes(key)) event.preventDefault();
  if (key === "ArrowLeft" || key === "a" || key === "A") { moveHorizontal(-1); draw(); }
  if (key === "ArrowRight" || key === "d" || key === "D") { moveHorizontal(1); draw(); }
  if (key === "ArrowDown" || key === "s" || key === "S") { softDrop(); draw(); }
  if (key === "ArrowUp" || key === "x" || key === "X") { rotate(1); draw(); }
  if (key === "z" || key === "Z") { rotate(-1); draw(); }
  if (key === " ") { hardDrop(); }
  if (key === "c" || key === "C" || key === "Shift") { hold(); draw(); }
});

board = createBoard();
piece = makePiece(nextShapeType());
nextType = nextShapeType();
score = 0;
lines = 0;
level = 1;
draw();
drawNext();
drawHold();

// 触屏操作按钮：单击一次，按住连发
const padActions = {
  left() {
    moveHorizontal(-1);
    draw();
  },
  right() {
    moveHorizontal(1);
    draw();
  },
  down() {
    softDrop();
    draw();
  },
  ccw() {
    rotate(-1);
    draw();
  },
  rotate() {
    rotate(1);
    draw();
  },
  hold() {
    hold();
    draw();
  },
  drop() {
    hardDrop();
    draw();
  },
};

document.querySelectorAll(".pad [data-action]").forEach((button) => {
  const action = button.dataset.action;
  let holdTimer = null;
  let repeatTimer = null;

  const stop = () => {
    clearTimeout(holdTimer);
    clearInterval(repeatTimer);
    holdTimer = null;
    repeatTimer = null;
  };

  const fire = () => {
    if (!playing) {
      startGame();
      return;
    }
    padActions[action]?.();
  };

  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    fire();
    if (["rotate", "ccw", "hold", "drop"].includes(action)) return;
    holdTimer = setTimeout(() => {
      repeatTimer = setInterval(fire, action === "down" ? 55 : 110);
    }, 240);
  });

  ["pointerup", "pointercancel", "pointerleave"].forEach((type) => {
    button.addEventListener(type, stop);
  });

  button.addEventListener("contextmenu", (event) => event.preventDefault());

  // 键盘或读屏软件触发的 click（detail 为 0）只处理一次
  button.addEventListener("click", (event) => {
    if (event.detail === 0) fire();
  });
});
