const LEVELS = {
  easy: { cols: 4, pairs: 6, label: "轻松" },
  normal: { cols: 4, pairs: 8, label: "普通" },
  hard: { cols: 5, pairs: 10, label: "挑战" },
};

const SYMBOLS = ["🦊", "🐼", "🐸", "🦉", "🐙", "🦄", "🐝", "🦋", "🐳", "🦁", "🐧", "🐨", "🦖", "🌵", "🍄", "🌞", "🍉", "🎈", "🚀", "⚡"];

const boardEl = document.querySelector("#board");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const levelButtons = document.querySelectorAll(".difficulty-button");
const movesEl = document.querySelector("#moves");
const pairsEl = document.querySelector("#pairs");
const timerEl = document.querySelector("#timer");
const bestEl = document.querySelector("#best");
const hintEl = document.querySelector("#board-hint");

let level = "easy";
let cards = [];
let firstCard = null;
let secondCard = null;
let lock = false;
let moves = 0;
let matchedPairs = 0;
let totalPairs = 6;
let started = false;
let startTime = 0;
let timerId = null;
let elapsed = 0;
let generation = 0;

function bestKey() {
  return `playground-memory-best-${level}`;
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function refreshBest() {
  const value = Number(localStorage.getItem(bestKey()));
  bestEl.textContent = value > 0 ? `${value} 步` : "--";
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function buildDeck(pairs) {
  const picked = shuffle([...SYMBOLS]).slice(0, pairs);
  return shuffle([...picked, ...picked]);
}

function startTimer() {
  started = true;
  startTime = Date.now();
  timerId = setInterval(() => {
    elapsed = Math.floor((Date.now() - startTime) / 1000);
    timerEl.textContent = formatTime(elapsed);
  }, 500);
}

function updateHud() {
  movesEl.textContent = moves;
  pairsEl.textContent = `${matchedPairs} / ${totalPairs}`;
}

function createBoard() {
  const config = LEVELS[level];
  totalPairs = config.pairs;
  generation += 1;

  cards = [];
  firstCard = null;
  secondCard = null;
  lock = false;
  moves = 0;
  matchedPairs = 0;
  started = false;
  elapsed = 0;
  clearInterval(timerId);
  timerId = null;

  overlay.hidden = true;
  hintEl.hidden = false;
  timerEl.textContent = "0:00";
  updateHud();
  refreshBest();

  boardEl.innerHTML = "";
  boardEl.style.setProperty("--cols", config.cols);

  buildDeck(config.pairs).forEach((symbol) => {
    const card = document.createElement("button");
    card.className = "card";
    card.type = "button";
    card.innerHTML = `
      <span class="card-inner">
        <span class="face card-back"></span>
        <span class="face card-front">${symbol}</span>
      </span>`;

    const data = { symbol, el: card, matched: false };
    card.addEventListener("click", () => flip(data));
    boardEl.appendChild(card);
    cards.push(data);
  });
}

function flip(card) {
  if (lock || card.matched || card.el.classList.contains("flipped")) return;
  if (!started) startTimer();

  card.el.classList.add("flipped");

  if (!firstCard) {
    firstCard = card;
    return;
  }

  secondCard = card;
  moves += 1;
  updateHud();
  lock = true;

  const boardGeneration = generation;

  if (firstCard.symbol === secondCard.symbol) {
    setTimeout(() => {
      if (boardGeneration !== generation) return;
      firstCard.matched = true;
      secondCard.matched = true;
      firstCard.el.classList.add("matched");
      secondCard.el.classList.add("matched");
      firstCard = null;
      secondCard = null;
      lock = false;
      matchedPairs += 1;
      updateHud();
      if (matchedPairs === totalPairs) finish();
    }, 420);
    return;
  }

  firstCard.el.classList.add("wrong");
  secondCard.el.classList.add("wrong");

  setTimeout(() => {
    if (boardGeneration !== generation) return;
    [firstCard, secondCard].forEach((item) => {
      item.el.classList.remove("flipped", "wrong");
    });
    firstCard = null;
    secondCard = null;
    lock = false;
  }, 720);
}

function finish() {
  clearInterval(timerId);
  elapsed = Math.floor((Date.now() - startTime) / 1000);
  timerEl.textContent = formatTime(elapsed);
  hintEl.hidden = true;

  const best = Number(localStorage.getItem(bestKey())) || 0;
  if (!best || moves < best) {
    localStorage.setItem(bestKey(), String(moves));
  }
  refreshBest();

  overlayTitle.textContent = "全部配对成功！";
  overlayCopy.textContent = `${LEVELS[level].label}难度 · ${moves} 步 · ${formatTime(elapsed)}`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
}

levelButtons.forEach((button) => {
  button.addEventListener("click", () => {
    level = button.dataset.level;
    levelButtons.forEach((item) => item.classList.toggle("active", item === button));
    createBoard();
  });
});

restartButton.addEventListener("click", createBoard);
startButton.addEventListener("click", createBoard);

createBoard();
