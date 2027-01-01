const dealerHandEl = document.querySelector("#dealer-hand");
const playerHandEl = document.querySelector("#player-hand");
const dealerValueEl = document.querySelector("#dealer-value");
const playerValueEl = document.querySelector("#player-value");
const boardHint = document.querySelector("#board-hint");
const overlay = document.querySelector("#overlay");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const chipsEl = document.querySelector("#chips");
const recordEl = document.querySelector("#record");
const betPanel = document.querySelector("#bet-panel");
const playActions = document.querySelector("#play-actions");
const betButtons = document.querySelectorAll("[data-bet]");
const hitButton = document.querySelector("#hit");
const standButton = document.querySelector("#stand");
const doubleButton = document.querySelector("#double");
const soundButton = document.querySelector("#sound");

const SUITS = {
  S: { sym: "♠", red: false },
  H: { sym: "♥", red: true },
  D: { sym: "♦", red: true },
  C: { sym: "♣", red: false },
};
const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const STATS_KEY = "playground-blackjack-stats";

let deck = [];
let playerCards = [];
let dealerCards = [];
let holeRevealed = false;
let bet = 0;
let chips = 100;
let wins = 0;
let losses = 0;
let pushes = 0;
let state = "ready"; // ready / betting / player / dealer
let soundOn = true;
let actionToken = 0;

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

/* ---------- 数据与规则 ---------- */
function loadStats() {
  try {
    const saved = JSON.parse(localStorage.getItem(STATS_KEY) || "{}");
    chips = Number.isFinite(saved.chips) ? saved.chips : 100;
    wins = Number(saved.wins) || 0;
    losses = Number(saved.losses) || 0;
    pushes = Number(saved.pushes) || 0;
  } catch (error) {
    chips = 100;
    wins = 0;
    losses = 0;
    pushes = 0;
  }
  if (chips < 10) chips = 100;
}

function saveStats() {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify({ chips, wins, losses, pushes }));
  } catch (error) {
    /* 隐私模式忽略 */
  }
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function createDeck() {
  const cards = [];
  for (const suit of ["S", "H", "D", "C"]) {
    for (let rank = 1; rank <= 13; rank += 1) cards.push({ suit, rank });
  }
  return shuffle(cards);
}

function drawCard() {
  if (!deck.length) {
    // 牌堆耗尽时用未在桌上的牌重建，避免出现重复牌
    const used = new Set([...playerCards, ...dealerCards].map((card) => `${card.suit}${card.rank}`));
    const remaining = [];
    for (const suit of ["S", "H", "D", "C"]) {
      for (let rank = 1; rank <= 13; rank += 1) {
        if (!used.has(`${suit}${rank}`)) remaining.push({ suit, rank });
      }
    }
    deck = shuffle(remaining);
  }
  return deck.pop();
}

function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.rank === 1) {
      aces += 1;
      total += 11;
    } else {
      total += Math.min(card.rank, 10);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function isNatural(cards) {
  return cards.length === 2 && handValue(cards) === 21;
}

/* ---------- 界面 ---------- */
function makeCardEl(card, hidden) {
  const el = document.createElement("div");
  el.className = "bcard";
  if (hidden) {
    el.classList.add("back");
    return el;
  }
  if (SUITS[card.suit].red) el.classList.add("red");
  const rank = RANKS[card.rank];
  const sym = SUITS[card.suit].sym;
  el.innerHTML = `<span class="corner">${rank}<small>${sym}</small></span><span class="pip">${sym}</span>`;
  return el;
}

function setHint(text, tone = "") {
  boardHint.textContent = text;
  boardHint.className = `board-hint${tone ? ` ${tone}` : ""}`;
}

function renderHands() {
  dealerHandEl.innerHTML = "";
  dealerCards.forEach((card, index) => {
    dealerHandEl.appendChild(makeCardEl(card, !holeRevealed && index === 1));
  });

  playerHandEl.innerHTML = "";
  playerCards.forEach((card) => {
    playerHandEl.appendChild(makeCardEl(card, false));
  });

  if (!dealerCards.length) {
    dealerValueEl.textContent = "--";
  } else if (!holeRevealed) {
    dealerValueEl.textContent = `明牌 ${handValue([dealerCards[0]])}`;
  } else {
    dealerValueEl.textContent = String(handValue(dealerCards));
  }
  playerValueEl.textContent = playerCards.length ? String(handValue(playerCards)) : "--";
}

function formatChips(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function updateHud() {
  chipsEl.textContent = formatChips(chips);
  recordEl.textContent = `${wins} / ${losses} / ${pushes}`;
  betPanel.hidden = state !== "betting";
  playActions.hidden = state !== "player";
  betButtons.forEach((button) => {
    button.disabled = state !== "betting" || chips < Number(button.dataset.bet);
  });
  hitButton.disabled = state !== "player";
  standButton.disabled = state !== "player";
  doubleButton.disabled = state !== "player" || playerCards.length !== 2 || chips < bet;
}

function updateAll() {
  renderHands();
  updateHud();
}

/* ---------- 对局流程 ---------- */
function startRound(amount) {
  if (state !== "betting" || amount > chips) return;
  if (deck.length < 15) deck = createDeck();
  actionToken += 1;
  const token = actionToken;

  bet = amount;
  chips -= amount;
  saveStats();
  playerCards = [drawCard(), drawCard()];
  dealerCards = [drawCard(), drawCard()];
  holeRevealed = false;
  state = "player";

  updateAll();
  setHint("要牌、停牌，或首两张牌时双倍。");
  beep(520, 0.04, "triangle", 0.03);
  setTimeout(() => {
    if (token === actionToken) beep(600, 0.04, "triangle", 0.03);
  }, 90);

  const playerBJ = isNatural(playerCards);
  const dealerBJ = isNatural(dealerCards);
  if (playerBJ || dealerBJ) {
    holeRevealed = true;
    state = "dealer";
    setHint(dealerBJ ? "庄家黑杰克！" : "黑杰克！", dealerBJ ? "lose" : "win");
    updateAll();
    setTimeout(() => {
      if (token === actionToken) settle();
    }, 800);
  }
}

function hit() {
  if (state !== "player") return;
  playerCards.push(drawCard());
  updateAll();
  beep(540, 0.04, "triangle", 0.03);
  if (handValue(playerCards) > 21) {
    finishRound();
  }
}

function stand() {
  if (state !== "player") return;
  finishRound();
}

function doubleDown() {
  if (state !== "player" || playerCards.length !== 2 || chips < bet) return;
  chips -= bet;
  bet *= 2;
  saveStats();
  updateHud();
  playerCards.push(drawCard());
  updateAll();
  setHint("已双倍，补一张牌。");
  beep(620, 0.05, "triangle", 0.04);
  finishRound();
}

function finishRound() {
  if (state !== "player") return;
  state = "dealer";
  holeRevealed = true;
  updateAll();

  const token = actionToken;
  if (handValue(playerCards) > 21) {
    setHint("爆牌了…", "lose");
    setTimeout(() => {
      if (token === actionToken) settle();
    }, 550);
    return;
  }

  setHint("庄家行动中…");
  setTimeout(() => {
    if (token === actionToken) dealerStep(token);
  }, 500);
}

function dealerStep(token) {
  if (token !== actionToken) return;
  if (handValue(dealerCards) < 17) {
    dealerCards.push(drawCard());
    updateAll();
    beep(360, 0.05, "triangle", 0.03);
    setTimeout(() => dealerStep(token), 480);
  } else {
    setTimeout(() => {
      if (token === actionToken) settle();
    }, 380);
  }
}

function settle() {
  if (state !== "dealer") return;

  const playerTotal = handValue(playerCards);
  const dealerTotal = handValue(dealerCards);
  const playerBJ = isNatural(playerCards);
  const dealerBJ = isNatural(dealerCards);

  let outcome;
  let net = 0;
  let text;
  let tone = "";

  if (playerTotal > 21) {
    outcome = "lose";
    net = -bet;
    text = "爆牌了，你输了";
    tone = "lose";
  } else if (playerBJ && dealerBJ) {
    outcome = "push";
    net = 0;
    text = "双方黑杰克，平局";
  } else if (playerBJ) {
    outcome = "win";
    net = bet * 1.5;
    text = "黑杰克！你赢了";
    tone = "win";
  } else if (dealerBJ) {
    outcome = "lose";
    net = -bet;
    text = "庄家黑杰克，你输了";
    tone = "lose";
  } else if (dealerTotal > 21) {
    outcome = "win";
    net = bet;
    text = "庄家爆牌，你赢了";
    tone = "win";
  } else if (playerTotal > dealerTotal) {
    outcome = "win";
    net = bet;
    text = "你赢了";
    tone = "win";
  } else if (playerTotal < dealerTotal) {
    outcome = "lose";
    net = -bet;
    text = "庄家胜";
    tone = "lose";
  } else {
    outcome = "push";
    net = 0;
    text = "平局，退回下注";
  }

  if (outcome === "win") {
    chips += bet + net;
    wins += 1;
  } else if (outcome === "push") {
    chips += bet;
    pushes += 1;
  } else {
    losses += 1;
  }

  let extra = "";
  if (chips < 10) {
    chips = 100;
    extra = " · 筹码不足，已补充到 100";
  }
  saveStats();
  state = "betting";
  updateAll();

  const netText = net > 0 ? `+${net}` : net < 0 ? `${net}` : "±0";
  setHint(`${text}（下注 ${bet}，${netText}）${extra} · 选择下注继续`, tone);

  if (outcome === "win") {
    beep(660, 0.1, "triangle", 0.04);
    setTimeout(() => beep(880, 0.14, "triangle", 0.04), 100);
  } else if (outcome === "lose") {
    beep(200, 0.2, "sawtooth", 0.045, 100);
  } else {
    beep(420, 0.12, "triangle", 0.03);
  }
}

function newSession() {
  actionToken += 1;
  deck = createDeck();
  playerCards = [];
  dealerCards = [];
  holeRevealed = false;
  bet = 0;
  chips = 100;
  wins = 0;
  losses = 0;
  pushes = 0;
  state = "betting";
  saveStats();
  overlay.hidden = true;
  updateAll();
  setHint("选择下注金额开始一局。");
}

/* ---------- 事件 ---------- */
startButton.addEventListener("click", () => {
  if (state !== "ready") return;
  state = "betting";
  overlay.hidden = true;
  updateHud();
  setHint("选择下注金额开始一局。");
});

restartButton.addEventListener("click", newSession);
hitButton.addEventListener("click", hit);
standButton.addEventListener("click", stand);
doubleButton.addEventListener("click", doubleDown);

betButtons.forEach((button) => {
  button.addEventListener("click", () => startRound(Number(button.dataset.bet)));
});

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "h") {
    hit();
    return;
  }
  if (key === "s") {
    stand();
    return;
  }
  if (key === "d") {
    doubleDown();
    return;
  }
  if (event.key === " " && state === "ready") {
    event.preventDefault();
    startButton.click();
  }
});

loadStats();
deck = createDeck();
updateAll();
