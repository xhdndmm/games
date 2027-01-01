const canvas = document.querySelector("#board");
const context = canvas.getContext("2d");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const scoreElement = document.querySelector("#score");
const bestElement = document.querySelector("#best");
const difficultyButtons = document.querySelectorAll(".difficulty-button");
const cells = 16;
const cellSize = canvas.width / cells;
const difficultyConfig = {
  easy: 180,
  normal: 125,
  hard: 90,
};

let snake;
let food;
let direction;
let nextDirection;
let score;
let best = Number(localStorage.getItem("snake-best") || 0);
let timer;
let playing = false;
let ended = false;
let currentDifficulty = "normal";

bestElement.textContent = best;

function setDifficulty(level) {
  currentDifficulty = level;
  difficultyButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.difficulty === level);
  });

  if (playing) {
    clearInterval(timer);
    timer = setInterval(tick, difficultyConfig[level]);
  }
}

function randomFood() {
  let position;
  do {
    position = {
      x: Math.floor(Math.random() * cells),
      y: Math.floor(Math.random() * cells),
    };
  } while (snake.some((part) => part.x === position.x && part.y === position.y));
  return position;
}

function drawCell(position, color, radius = 4) {
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(position.x * cellSize + 3, position.y * cellSize + 3, cellSize - 6, cellSize - 6, radius);
  context.fill();
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  drawCell(food, "#f7c84b", 8);
  snake.forEach((part, index) => drawCell(part, index === 0 ? "#d8f45c" : "#49b5a5", 5));
}

function startGame() {
  clearInterval(timer);
  snake = [{ x: 7, y: 8 }, { x: 6, y: 8 }, { x: 5, y: 8 }];
  direction = { x: 1, y: 0 };
  nextDirection = direction;
  score = 0;
  scoreElement.textContent = "0";
  food = randomFood();
  playing = true;
  ended = false;
  overlay.hidden = true;
  draw();
  timer = setInterval(tick, difficultyConfig[currentDifficulty]);
}

function finishGame(win = false) {
  clearInterval(timer);
  playing = false;
  ended = true;
  overlayTitle.textContent = win ? "你赢了！" : "游戏结束";
  overlayCopy.textContent = win ? `填满了整个棋盘，得分 ${score}` : `本局得分 ${score}`;
  overlay.querySelector("#start").textContent = "再来一局";
  overlay.hidden = false;
}

function tick() {
  direction = nextDirection;
  const head = {
    x: snake[0].x + direction.x,
    y: snake[0].y + direction.y,
  };
  const hitWall = head.x < 0 || head.x >= cells || head.y < 0 || head.y >= cells;
  const willEat = head.x === food.x && head.y === food.y;
  // 不吃食物时尾巴会移开，所以允许走进尾巴当前所在的格子
  const body = willEat ? snake : snake.slice(0, -1);
  const hitSelf = body.some((part) => part.x === head.x && part.y === head.y);

  if (hitWall || hitSelf) {
    finishGame();
    return;
  }

  snake.unshift(head);
  if (willEat) {
    score += 10;
    scoreElement.textContent = score;
    if (score > best) {
      best = score;
      bestElement.textContent = best;
      localStorage.setItem("snake-best", best);
    }
    if (snake.length === cells * cells) {
      finishGame(true);
      return;
    }
    food = randomFood();
  } else {
    snake.pop();
  }
  draw();
}

function setDirection(name) {
  const directions = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };
  const selected = directions[name];
  if (!selected) return;
  // 未开始时先启动，否则 direction 还没有值
  if (!playing) {
    if (ended) return;
    startGame();
  }
  // 同时检查当前方向和已排队的下一步，避免快速两键绕过 180° 反向检查
  if (
    (selected.x === -direction.x && selected.y === -direction.y) ||
    (selected.x === -nextDirection.x && selected.y === -nextDirection.y)
  ) {
    return;
  }
  nextDirection = selected;
}

document.querySelector("#start").addEventListener("click", startGame);
document.querySelector("#restart").addEventListener("click", startGame);
difficultyButtons.forEach((button) => {
  button.addEventListener("click", () => setDifficulty(button.dataset.difficulty));
});
document.querySelectorAll("[data-direction]").forEach((button) => {
  button.addEventListener("click", () => setDirection(button.dataset.direction));
});
document.addEventListener("keydown", (event) => {
  const keys = {
    arrowup: "up",
    w: "up",
    arrowdown: "down",
    s: "down",
    arrowleft: "left",
    a: "left",
    arrowright: "right",
    d: "right",
  };
  const key = event.key.toLowerCase();
  if (keys[key]) {
    event.preventDefault();
    setDirection(keys[key]);
  }
});

snake = [{ x: 7, y: 8 }, { x: 6, y: 8 }, { x: 5, y: 8 }];
food = { x: 11, y: 8 };
draw();
