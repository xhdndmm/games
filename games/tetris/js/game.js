const canvas = document.querySelector("#board");
const context = canvas.getContext("2d");
const nextCanvas = document.querySelector("#next");
const nextContext = nextCanvas.getContext("2d");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const scoreElement = document.querySelector("#score");
const linesElement = document.querySelector("#lines");

const columns = 10;
const rows = 20;
const cellSize = 30;
const colors = [null, "#f1745f", "#f7c84b", "#d8f45c", "#49b5a5", "#7b8ff2", "#e988c0", "#f7a34b"];
const shapes = [
  [[1, 1, 1, 1]],
  [[2, 2], [2, 2]],
  [[0, 3, 0], [3, 3, 3]],
  [[0, 4, 4], [4, 4, 0]],
  [[5, 5, 0], [0, 5, 5]],
  [[6, 0, 0], [6, 6, 6]],
  [[0, 0, 7], [7, 7, 7]],
];

let board;
let piece;
let nextPiece;
let bag = [];
let score;
let lines;
let dropCounter;
let lastTime;
let animationFrame;
let playing = false;

function createBoard() {
  return Array.from({ length: rows }, () => Array(columns).fill(0));
}

function nextShapeIndex() {
  // 7-bag 随机器：每七块保证出现一次所有方块
  if (!bag.length) {
    bag = shapes.map((_, index) => index);
    for (let i = bag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  return bag.pop();
}

function createPiece() {
  const shape = shapes[nextShapeIndex()].map((row) => [...row]);
  return {
    shape,
    x: Math.floor((columns - shape[0].length) / 2),
    y: 0,
  };
}

function drawCell(target, x, y, color, size = cellSize) {
  target.fillStyle = color;
  target.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
}

function drawMatrix(target, matrix, offset, size = cellSize) {
  matrix.forEach((row, y) => {
    row.forEach((value, x) => {
      if (value) drawCell(target, x + offset.x, y + offset.y, colors[value], size);
    });
  });
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  drawMatrix(context, board, { x: 0, y: 0 });
  drawMatrix(context, piece.shape, piece);
}

function drawNext() {
  nextContext.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const offset = {
    x: (4 - nextPiece.shape[0].length) / 2,
    y: (3 - nextPiece.shape.length) / 2,
  };
  drawMatrix(nextContext, nextPiece.shape, offset, 25);
}

function collides() {
  return piece.shape.some((row, y) => row.some((value, x) => (
    value && (
      board[y + piece.y]?.[x + piece.x] !== 0
      || x + piece.x < 0
      || x + piece.x >= columns
      || y + piece.y >= rows
    )
  )));
}

function merge() {
  piece.shape.forEach((row, y) => {
    row.forEach((value, x) => {
      if (value) board[y + piece.y][x + piece.x] = value;
    });
  });
}

function rotate() {
  const matrix = piece.shape[0].map((_, column) => piece.shape.map((row) => row[column]).reverse());
  const oldShape = piece.shape;
  // 贴墙或贴地旋转时尝试小幅平移（简化版 wall kick）
  const kicks = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]];
  for (const [dx, dy] of kicks) {
    piece.shape = matrix;
    piece.x += dx;
    piece.y += dy;
    if (!collides()) return;
    piece.x -= dx;
    piece.y -= dy;
  }
  piece.shape = oldShape;
}

function clearLines() {
  let cleared = 0;

  for (let y = rows - 1; y >= 0; y -= 1) {
    if (board[y].every(Boolean)) {
      board.splice(y, 1);
      board.unshift(Array(columns).fill(0));
      cleared += 1;
      y += 1;
    }
  }

  if (cleared) {
    lines += cleared;
    score += [0, 100, 300, 500, 800][cleared];
    scoreElement.textContent = score;
    linesElement.textContent = lines;
  }
}

function drop() {
  piece.y += 1;
  if (collides()) {
    piece.y -= 1;
    merge();
    clearLines();
    piece = nextPiece;
    nextPiece = createPiece();
    drawNext();
    if (collides()) endGame();
  }
  dropCounter = 0;
}

function startGame() {
  cancelAnimationFrame(animationFrame);
  board = createBoard();
  piece = createPiece();
  nextPiece = createPiece();
  score = 0;
  lines = 0;
  dropCounter = 0;
  lastTime = 0;
  bag = [];
  playing = true;
  scoreElement.textContent = "0";
  linesElement.textContent = "0";
  overlay.hidden = true;
  drawNext();
  update();
}

function endGame() {
  playing = false;
  overlayTitle.textContent = "游戏结束";
  overlayCopy.textContent = `最终得分 ${score}`;
  overlay.querySelector("#start").textContent = "再来一局";
  overlay.hidden = false;
}

function update(time = 0) {
  if (!playing) return;
  if (!lastTime) lastTime = time;
  const delta = Math.min(time - lastTime, 100);
  lastTime = time;
  dropCounter += delta;
  if (dropCounter > Math.max(120, 800 - lines * 35)) drop();
  draw();
  animationFrame = requestAnimationFrame(update);
}

document.querySelector("#start").addEventListener("click", startGame);
document.querySelector("#restart").addEventListener("click", startGame);
document.addEventListener("keydown", (event) => {
  if (!playing && ["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " "].includes(event.key)) {
    startGame();
    return;
  }
  if (!playing) return;
  if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " "].includes(event.key)) event.preventDefault();
  if (event.key === "ArrowLeft") { piece.x -= 1; if (collides()) piece.x += 1; }
  if (event.key === "ArrowRight") { piece.x += 1; if (collides()) piece.x -= 1; }
  if (event.key === "ArrowDown") drop();
  if (event.key === "ArrowUp") rotate();
  if (event.key === " ") { while (!collides()) piece.y += 1; piece.y -= 1; drop(); }
  draw();
});

board = createBoard();
piece = createPiece();
nextPiece = createPiece();
draw();
drawNext();

// 触屏操作按钮：单击一次，按住连发
const padActions = {
  left() {
    piece.x -= 1;
    if (collides()) piece.x += 1;
    draw();
  },
  right() {
    piece.x += 1;
    if (collides()) piece.x -= 1;
    draw();
  },
  down() {
    drop();
    draw();
  },
  rotate() {
    rotate();
    draw();
  },
  drop() {
    while (!collides()) piece.y += 1;
    piece.y -= 1;
    drop();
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
    if (action === "rotate" || action === "drop") return;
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
