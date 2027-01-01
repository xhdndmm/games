const boardEl = document.querySelector("#board");
const scalerEl = document.querySelector("#scaler");
const boardHint = document.querySelector("#board-hint");
const movesEl = document.querySelector("#moves");
const timerEl = document.querySelector("#timer");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const undoButton = document.querySelector("#undo");
const collectButton = document.querySelector("#collect");
const soundButton = document.querySelector("#sound");
const drawButtons = document.querySelectorAll("#draw-picker .difficulty-button");

const SUITS = {
  S: { sym: "♠", red: false, name: "黑桃" },
  H: { sym: "♥", red: true, name: "红桃" },
  D: { sym: "♦", red: true, name: "方块" },
  C: { sym: "♣", red: false, name: "梅花" },
};
const SUIT_ORDER = ["S", "H", "D", "C"];
const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const CARD_W = 88;
const CARD_H = 124;
const GAP = 10;
const COLS = 7;
const BOARD_W = COLS * CARD_W + (COLS - 1) * GAP;
const TOP_Y = 0;
const TAB_Y = 150;
const FACE_DOWN_STEP = 14;
const FACE_UP_STEP = 28;
const DEFAULT_HINT = "点击牌堆翻牌；点击一张牌，再点目标列或收牌区移动。";

let stock = [];
let waste = [];
let foundations = { S: [], H: [], D: [], C: [] };
let tableau = [[], [], [], [], [], [], []];
let moves = 0;
let elapsed = 0;
let startTime = 0;
let timerId = null;
let state = "ready"; // ready / playing / over
let drawMode = 1;
let selection = null;
let history = [];
let soundOn = true;
let logicalHeight = 540;
let hintTimer = null;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "triangle", volume = 0.035, slideTo = 0) {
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
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function bestKey() {
  return `playground-solitaire-best-${drawMode}`;
}

function showBest() {
  const best = Number(localStorage.getItem(bestKey()));
  bestEl.textContent = best > 0 ? formatTime(best) : "--";
}

function setHint(text, warn = false, duration = 1500) {
  boardHint.textContent = text;
  boardHint.classList.toggle("warn", warn);
  clearTimeout(hintTimer);
  if (duration) {
    hintTimer = setTimeout(() => {
      boardHint.textContent = DEFAULT_HINT;
      boardHint.classList.remove("warn");
    }, duration);
  }
}

function clearHint() {
  clearTimeout(hintTimer);
  hintTimer = null;
  boardHint.textContent = DEFAULT_HINT;
  boardHint.classList.remove("warn");
}

function colX(col) {
  return col * (CARD_W + GAP);
}

function isRed(suit) {
  return SUITS[suit].red;
}

function canStack(card, targetTop) {
  if (!targetTop) return card.rank === 13;
  return targetTop.rank === card.rank + 1 && isRed(targetTop.suit) !== isRed(card.suit);
}

function cardLabel(card) {
  return `${SUITS[card.suit].sym}${RANKS[card.rank]}`;
}

/* ---------- 历史与计时 ---------- */
function cloneCard(card) {
  return { id: card.id, suit: card.suit, rank: card.rank, faceUp: card.faceUp };
}

function snapshot() {
  history.push({
    stock: stock.map(cloneCard),
    waste: waste.map(cloneCard),
    foundations: {
      S: foundations.S.map(cloneCard),
      H: foundations.H.map(cloneCard),
      D: foundations.D.map(cloneCard),
      C: foundations.C.map(cloneCard),
    },
    tableau: tableau.map((column) => column.map(cloneCard)),
    moves,
  });
  if (history.length > 300) history.shift();
}

function undo() {
  if (state !== "playing" || !history.length) return;
  const previous = history.pop();
  stock = previous.stock;
  waste = previous.waste;
  foundations = previous.foundations;
  tableau = previous.tableau;
  moves = previous.moves;
  selection = null;
  clearHint();
  beep(300, 0.07, "triangle", 0.03);
  render();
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

/* ---------- 发牌 ---------- */
function createDeck() {
  const deck = [];
  for (const suit of SUIT_ORDER) {
    for (let rank = 1; rank <= 13; rank += 1) {
      deck.push({ id: `${suit}${rank}`, suit, rank, faceUp: false });
    }
  }
  return shuffle(deck);
}

function deal() {
  const deck = createDeck();
  tableau = [[], [], [], [], [], [], []];
  for (let col = 0; col < 7; col += 1) {
    for (let row = 0; row <= col; row += 1) {
      const card = deck.pop();
      card.faceUp = row === col;
      tableau[col].push(card);
    }
  }
  stock = deck;
  stock.forEach((card) => {
    card.faceUp = false;
  });
  waste = [];
  foundations = { S: [], H: [], D: [], C: [] };
  selection = null;
  history = [];
  moves = 0;
  elapsed = 0;
  clearHint();
}

function newGame(autoStart = true) {
  stopTimer();
  deal();
  clearTimeout(hintTimer);
  boardHint.textContent = DEFAULT_HINT;
  boardHint.classList.remove("warn");
  movesEl.textContent = "0";
  timerEl.textContent = "0:00";
  showBest();

  if (autoStart) {
    state = "playing";
    overlay.hidden = true;
    startTimer();
  } else {
    state = "ready";
    overlayTitle.textContent = "纸牌接龙";
    overlayCopy.textContent =
      "把四种花色从 A 到 K 收进上方四个收牌区。下方牌列按红黑交替、点数递减排列，空列只能放 K。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
  }
  render();
}

/* ---------- 渲染 ---------- */
function makeSlot(x, y, className, text, onClick) {
  const slot = document.createElement("div");
  slot.className = `slot ${className}`;
  slot.style.left = `${x}px`;
  slot.style.top = `${y}px`;
  slot.textContent = text || "";
  if (onClick) slot.addEventListener("click", onClick);
  boardEl.appendChild(slot);
  return slot;
}

function makeCard(card, x, y, z, selected) {
  const el = document.createElement("div");
  el.className = "card";
  if (isRed(card.suit)) el.classList.add("red");
  if (!card.faceUp) {
    el.classList.add("back");
  } else {
    const rank = RANKS[card.rank];
    const sym = SUITS[card.suit].sym;
    el.innerHTML = `<span class="corner">${rank}<small>${sym}</small></span><span class="pip">${sym}</span><span class="corner bottom">${rank}<small>${sym}</small></span>`;
  }
  if (selected) el.classList.add("selected");
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.zIndex = String(z);
  return el;
}

function render() {
  boardEl.innerHTML = "";
  let maxBottom = TAB_Y + CARD_H;
  movesEl.textContent = moves;
  undoButton.disabled = state !== "playing" || !history.length;
  collectButton.disabled = state !== "playing";

  // 牌堆与废牌区
  const recycle = !stock.length && waste.length > 0;
  makeSlot(colX(0), TOP_Y, `stock-slot${recycle ? " recycle" : ""}`, recycle ? "↻" : "", () => drawFromStock());
  if (stock.length) {
    const back = makeCard(stock[stock.length - 1], colX(0), TOP_Y, 20, false);
    back.addEventListener("click", () => drawFromStock());
    boardEl.appendChild(back);

    const badge = document.createElement("div");
    badge.className = "stock-count";
    badge.textContent = String(stock.length);
    badge.style.left = `${colX(0) + CARD_W - 24}px`;
    badge.style.top = `${TOP_Y + 6}px`;
    boardEl.appendChild(badge);
  }

  makeSlot(colX(1), TOP_Y, "waste-slot", "", () => {});
  if (waste.length) {
    const visible = drawMode === 3 ? waste.slice(-3) : waste.slice(-1);
    visible.forEach((card, order) => {
      const el = makeCard(
        card,
        colX(1) + order * 16,
        TOP_Y,
        10 + order,
        selection && selection.type === "waste" && order === visible.length - 1,
      );
      if (order === visible.length - 1) el.addEventListener("click", onWasteClick);
      boardEl.appendChild(el);
    });
  }

  // 收牌区
  SUIT_ORDER.forEach((suit, index) => {
    const x = colX(3 + index);
    makeSlot(x, TOP_Y, "foundation-slot", SUITS[suit].sym, () => onFoundationClick(suit));
    const pile = foundations[suit];
    if (pile.length) {
      const el = makeCard(
        pile[pile.length - 1],
        x,
        TOP_Y,
        20,
        selection && selection.type === "foundation" && selection.suit === suit,
      );
      el.addEventListener("click", () => onFoundationClick(suit));
      boardEl.appendChild(el);
    }
  });

  // 牌列
  for (let col = 0; col < COLS; col += 1) {
    const x = colX(col);
    const pile = tableau[col];

    makeSlot(x, TAB_Y, "empty-col", "", () => {
      if (selection) moveSelectionToTableau(col);
    });

    let y = TAB_Y;
    pile.forEach((card, index) => {
      const selected =
        selection &&
        selection.type === "tableau" &&
        selection.col === col &&
        index >= selection.index;
      const el = makeCard(card, x, y, 10 + index, selected);
      el.addEventListener("click", () => onTableauClick(col, index));
      boardEl.appendChild(el);
      y += card.faceUp ? FACE_UP_STEP : FACE_DOWN_STEP;
    });

    if (pile.length) {
      const lastTop = TAB_Y + (y - TAB_Y) - (pile[pile.length - 1].faceUp ? FACE_UP_STEP : FACE_DOWN_STEP);
      maxBottom = Math.max(maxBottom, lastTop + CARD_H);
    }
  }

  logicalHeight = Math.max(540, maxBottom + 16);
  boardEl.style.height = `${logicalHeight}px`;
  layoutScaler();
}

function layoutScaler() {
  if (!scalerEl.clientWidth) return;
  const scale = scalerEl.clientWidth / BOARD_W;
  boardEl.style.transform = `scale(${scale})`;
  scalerEl.style.height = `${logicalHeight * scale}px`;
}

/* ---------- 选择 ---------- */
function onWasteClick() {
  if (state !== "playing") return;
  if (!waste.length) return;
  if (selection && selection.type === "waste") {
    selection = null;
    render();
    return;
  }
  selection = { type: "waste" };
  setHint(`已选中 ${cardLabel(waste[waste.length - 1])}，点击目标牌列或收牌区。`, false, 0);
  beep(520, 0.035, "sine", 0.025);
  render();
}

function onTableauClick(col, index) {
  if (state !== "playing") return;
  if (selection) {
    if (selection.type === "tableau" && selection.col === col) {
      selection = null;
      clearHint();
      render();
      return;
    }
    moveSelectionToTableau(col);
    return;
  }

  const pile = tableau[col];
  const card = pile[index];
  if (!card || !card.faceUp) return;

  for (let i = index; i < pile.length - 1; i += 1) {
    const upper = pile[i];
    const lower = pile[i + 1];
    if (!(upper.rank === lower.rank + 1 && isRed(upper.suit) !== isRed(lower.suit))) {
      setHint("这一组牌不是合法的连续序列。", true, 1400);
      beep(150, 0.07, "sawtooth", 0.035, 100);
      return;
    }
  }

  selection = { type: "tableau", col, index };
  setHint(`已选中 ${pile.length - index} 张牌（${cardLabel(card)} 起），点击目标牌列或收牌区。`, false, 0);
  beep(520, 0.035, "sine", 0.025);
  render();
}

function selectedCards() {
  if (!selection) return [];
  if (selection.type === "waste") return waste.length ? [waste[waste.length - 1]] : [];
  if (selection.type === "foundation") {
    const pile = foundations[selection.suit];
    return pile && pile.length ? [pile[pile.length - 1]] : [];
  }
  if (selection.type === "tableau") {
    const pile = tableau[selection.col];
    if (!pile || selection.index < 0 || selection.index >= pile.length) return [];
    return pile.slice(selection.index);
  }
  return [];
}

function autoFlip(col) {
  const pile = tableau[col];
  if (pile.length && !pile[pile.length - 1].faceUp) {
    pile[pile.length - 1].faceUp = true;
  }
}

function onFoundationClick(suit) {
  if (state !== "playing") return;
  if (!selection) {
    const pile = foundations[suit];
    if (!pile.length) return;
    selection = { type: "foundation", suit };
    setHint(`已选中 ${cardLabel(pile[pile.length - 1])}，点击目标牌列移回。`, false, 0);
    beep(520, 0.035, "sine", 0.025);
    render();
    return;
  }
  if (selection.type === "foundation") {
    if (selection.suit === suit) {
      selection = null;
      clearHint();
      render();
    }
    return;
  }
  moveSelectionToFoundation(suit);
}

function moveSelectionToTableau(col) {
  if (!selection || state !== "playing") return;
  if (selection.type === "tableau" && selection.col === col) {
    selection = null;
    clearHint();
    render();
    return;
  }

  const moving = selectedCards();
  if (!moving.length) return;
  const targetPile = tableau[col];
  const targetTop = targetPile.length ? targetPile[targetPile.length - 1] : null;

  if (targetTop && (!targetTop.faceUp || !canStack(moving[0], targetTop))) {
    setHint("这里不能放：牌列需要红黑交替、点数递减。", true, 1500);
    beep(150, 0.07, "sawtooth", 0.035, 100);
    return;
  }
  if (!targetTop && moving[0].rank !== 13) {
    setHint("空牌列只能放 K。", true, 1500);
    beep(150, 0.07, "sawtooth", 0.035, 100);
    return;
  }

  snapshot();
  let cards;
  if (selection.type === "waste") {
    cards = [waste.pop()];
  } else if (selection.type === "foundation") {
    cards = [foundations[selection.suit].pop()];
  } else {
    cards = tableau[selection.col].splice(selection.index);
    autoFlip(selection.col);
  }
  targetPile.push(...cards);
  moves += 1;
  selection = null;
  clearHint();
  beep(460, 0.05, "triangle", 0.03);
  render();
}

function moveSelectionToFoundation(suit) {
  if (!selection || state !== "playing") return;

  let card;
  if (selection.type === "waste") {
    if (!waste.length) return;
    card = waste[waste.length - 1];
  } else if (selection.type === "tableau") {
    const pile = tableau[selection.col];
    if (selection.index !== pile.length - 1) {
      setHint("收牌区一次只能收最上面的一张牌。", true, 1500);
      beep(150, 0.07, "sawtooth", 0.035, 100);
      return;
    }
    card = pile[pile.length - 1];
  } else if (selection.type === "foundation") {
    setHint("收牌区的牌只能移回下方牌列。", true, 1500);
    return;
  } else {
    return;
  }

  if (card.suit !== suit) {
    setHint("收牌区只能放同一花色的牌。", true, 1500);
    beep(150, 0.07, "sawtooth", 0.035, 100);
    return;
  }
  if (foundations[suit].length + 1 !== card.rank) {
    setHint(`收牌区需要从 A 开始按顺序放入，下一张是 ${RANKS[foundations[suit].length + 1]}。`, true, 1700);
    beep(150, 0.07, "sawtooth", 0.035, 100);
    return;
  }

  snapshot();
  if (selection.type === "waste") {
    waste.pop();
  } else {
    tableau[selection.col].pop();
    autoFlip(selection.col);
  }
  foundations[suit].push(card);
  moves += 1;
  selection = null;
  clearHint();
  beep(680, 0.06, "triangle", 0.035);
  render();
  checkWin();
}

/* ---------- 牌堆 ---------- */
function drawFromStock() {
  if (state !== "playing") return;
  if (stock.length) {
    snapshot();
    const count = Math.min(drawMode, stock.length);
    for (let i = 0; i < count; i += 1) {
      const card = stock.pop();
      card.faceUp = true;
      waste.push(card);
    }
    moves += 1;
    selection = null;
    clearHint();
    beep(420, 0.04, "triangle", 0.03);
    render();
    return;
  }
  if (waste.length) {
    snapshot();
    const recycled = waste.slice().reverse();
    recycled.forEach((card) => {
      card.faceUp = false;
    });
    stock = recycled;
    waste = [];
    moves += 1;
    selection = null;
    clearHint();
    beep(280, 0.06, "triangle", 0.03, 380);
    render();
    return;
  }
  setHint("牌堆和废牌都已经空了。", true, 1400);
}

function autoCollect() {
  if (state !== "playing") return;
  let moved = 0;
  let snapTaken = false;

  const ensureSnapshot = () => {
    if (!snapTaken) {
      snapshot();
      snapTaken = true;
    }
  };
  const take = (card, suit) => {
    foundations[suit].push(card);
    moves += 1;
    moved += 1;
  };

  let keepGoing = true;
  while (keepGoing) {
    keepGoing = false;

    if (waste.length) {
      const card = waste[waste.length - 1];
      if (foundations[card.suit].length + 1 === card.rank) {
        ensureSnapshot();
        waste.pop();
        take(card, card.suit);
        keepGoing = true;
        continue;
      }
    }

    for (let col = 0; col < COLS; col += 1) {
      const pile = tableau[col];
      const card = pile[pile.length - 1];
      if (card && card.faceUp && foundations[card.suit].length + 1 === card.rank) {
        ensureSnapshot();
        pile.pop();
        autoFlip(col);
        take(card, card.suit);
        keepGoing = true;
        break;
      }
    }
  }

  if (!moved) {
    setHint("现在没有可以直接收进收牌区的牌。", false, 1400);
    return;
  }
  selection = null;
  clearHint();
  beep(760, 0.06, "triangle", 0.035);
  render();
  checkWin();
}

/* ---------- 胜负 ---------- */
function checkWin() {
  const won = SUIT_ORDER.every((suit) => foundations[suit].length === 13);
  if (!won) return;
  state = "over";
  stopTimer();
  elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  timerEl.textContent = formatTime(elapsed);

  const best = Number(localStorage.getItem(bestKey())) || 0;
  const isNewBest = !best || elapsed < best;
  if (isNewBest) localStorage.setItem(bestKey(), String(elapsed));
  showBest();

  overlayTitle.textContent = isNewBest ? "新纪录，恭喜过关！" : "恭喜过关！";
  overlayCopy.textContent = `抽 ${drawMode} 张模式 · ${moves} 步 · 用时 ${formatTime(elapsed)}\n${
    isNewBest ? "刷新了这个模式的最佳用时。" : `本模式最佳用时 ${formatTime(Number(localStorage.getItem(bestKey())) || elapsed)}。`
  }`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  [523, 659, 784, 1046].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.04), index * 90);
  });
  render();
}

/* ---------- 事件 ---------- */
startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
undoButton.addEventListener("click", undo);
collectButton.addEventListener("click", autoCollect);

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

drawButtons.forEach((button) => {
  button.addEventListener("click", () => {
    drawMode = Number(button.dataset.draw);
    drawButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

boardEl.addEventListener("click", (event) => {
  if (event.target !== boardEl) return;
  if (!selection) return;
  selection = null;
  clearHint();
  render();
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "u") {
    event.preventDefault();
    undo();
    return;
  }
  if (key === "a") {
    event.preventDefault();
    autoCollect();
    return;
  }
  if (key === " " && state !== "playing") {
    event.preventDefault();
    newGame(true);
  }
});

window.addEventListener("resize", layoutScaler);

newGame(false);
