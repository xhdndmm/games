const CATEGORIES = [
  { id: "ones", label: "一点", section: "upper" },
  { id: "twos", label: "二点", section: "upper" },
  { id: "threes", label: "三点", section: "upper" },
  { id: "fours", label: "四点", section: "upper" },
  { id: "fives", label: "五点", section: "upper" },
  { id: "sixes", label: "六点", section: "upper" },
  { id: "threeKind", label: "三条", section: "lower" },
  { id: "fourKind", label: "四条", section: "lower" },
  { id: "fullHouse", label: "葫芦", section: "lower" },
  { id: "smallStraight", label: "小顺", section: "lower" },
  { id: "largeStraight", label: "大顺", section: "lower" },
  { id: "yahtzee", label: "快艇", section: "lower" },
  { id: "chance", label: "机会", section: "lower" },
];
const UPPER_IDS = CATEGORIES.filter((item) => item.section === "upper").map((item) => item.id);
const LOWER_IDS = CATEGORIES.filter((item) => item.section === "lower").map((item) => item.id);
const FACE_IDS = { 1: "ones", 2: "twos", 3: "threes", 4: "fours", 5: "fives", 6: "sixes" };
const PIPS = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
const BEST_KEY = "playground-yahtzee-best";
const INSTRUCTIONS =
  "每回合掷五颗骰子，最多可以重掷两次：点击想保留的骰子将其锁定，再按「重掷」重新掷其余骰子。本回合结束后，必须在 13 个计分格中选择一个尚未使用的格子记录得分（即使得 0 分也要填）。上格总分达到 63 分奖励 35 分；快艇格已得 50 分后，每次再掷出五同可获 100 分额外奖励。13 个格子全部填满后结算总分。";

const diceRowEl = document.querySelector("#dice-row");
const rollButton = document.querySelector("#roll");
const rollHintEl = document.querySelector("#roll-hint");
const roundLabelEl = document.querySelector("#round-label");
const sheetEl = document.querySelector("#score-sheet");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const roundNoEl = document.querySelector("#round-no");
const rerollsLeftEl = document.querySelector("#rerolls-left");
const totalScoreEl = document.querySelector("#total-score");
const bestEl = document.querySelector("#best");
const upperSubtotalEl = document.querySelector("#upper-subtotal");
const upperBonusEl = document.querySelector("#upper-bonus");
const yahtzeeBonusEl = document.querySelector("#yahtzee-bonus");

let dice = [1, 2, 3, 4, 5];
let held = [false, false, false, false, false];
let rollCount = 1;
let round = 1;
let scores = {};
let bonusYahtzee = 0;
let state = "ready";
let soundOn = true;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

function emptyScores() {
  const result = {};
  for (const item of CATEGORIES) result[item.id] = null;
  return result;
}

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "sine", volume = 0.035, slideTo = 0) {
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

function chime() {
  [523, 659, 784, 1047].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.05), index * 90);
  });
}

/* ---------- 计分规则 ---------- */
function isYahtzee(cells) {
  return cells.length === 5 && cells.every((value) => value === cells[0]);
}

function scoreCategory(id, cells, yahtzeeScored = false) {
  if (!Array.isArray(cells) || cells.length !== 5) return 0;
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (const value of cells) {
    if (value < 1 || value > 6) return 0;
    counts[value] += 1;
    sum += value;
  }
  const fiveKind = isYahtzee(cells);
  const joker = fiveKind && yahtzeeScored;
  const upperFace = { ones: 1, twos: 2, threes: 3, fours: 4, fives: 5, sixes: 6 }[id];
  if (upperFace) return counts[upperFace] * upperFace;
  if (id === "threeKind") return counts.some((count) => count >= 3) ? sum : 0;
  if (id === "fourKind") return counts.some((count) => count >= 4) ? sum : 0;
  if (id === "fullHouse") {
    if (joker) return 25;
    const groups = counts.slice(1).filter((count) => count > 0).sort((a, b) => b - a);
    return groups.length === 2 && groups[0] === 3 && groups[1] === 2 ? 25 : 0;
  }
  if (id === "smallStraight") {
    if (joker) return 30;
    const present = counts.slice(1).map((count) => count > 0);
    return [1, 2, 3, 4].some((start) => {
      for (let value = start; value < start + 4; value += 1) {
        if (!present[value - 1]) return false;
      }
      return true;
    })
      ? 30
      : 0;
  }
  if (id === "largeStraight") {
    if (joker) return 40;
    const present = counts.slice(1).map((count) => count > 0);
    const straight = (start) => {
      for (let value = start; value < start + 5; value += 1) {
        if (!present[value - 1]) return false;
      }
      return true;
    };
    return straight(1) || straight(2) ? 40 : 0;
  }
  if (id === "yahtzee") return fiveKind ? 50 : 0;
  if (id === "chance") return sum;
  return 0;
}

function upperSubtotal() {
  let sum = 0;
  for (const id of UPPER_IDS) {
    if (typeof scores[id] === "number") sum += scores[id];
  }
  return sum;
}

function upperBonus() {
  return upperSubtotal() >= 63 ? 35 : 0;
}

function totalScore() {
  let sum = 0;
  for (const item of CATEGORIES) {
    if (typeof scores[item.id] === "number") sum += scores[item.id];
  }
  return sum + upperBonus() + bonusYahtzee;
}

/* ---------- 流程 ---------- */
function randomDie() {
  return 1 + Math.floor(Math.random() * 6);
}

function rollDice() {
  if (state !== "playing" || rollCount >= 3) return false;
  for (let i = 0; i < 5; i += 1) {
    if (!held[i]) dice[i] = randomDie();
  }
  rollCount += 1;
  beep(300 + rollCount * 80, 0.06, "triangle", 0.035);
  render();
  return true;
}

function toggleHold(index) {
  if (state !== "playing" || index < 0 || index >= 5 || rollCount >= 3) return false;
  held[index] = !held[index];
  beep(held[index] ? 600 : 420, 0.04, "square", 0.022);
  render();
  return true;
}

function commitScore(id) {
  const category = CATEGORIES.find((item) => item.id === id);
  if (!category || state !== "playing" || scores[id] !== null) return false;
  const priorYahtzee = scores.yahtzee;
  const base = scoreCategory(id, dice, priorYahtzee === 50);
  if (isYahtzee(dice) && priorYahtzee === 50 && id !== "yahtzee") {
    bonusYahtzee += 100;
  }
  scores[id] = base;
  beep(base > 0 ? 650 : 240, 0.08, base > 0 ? "triangle" : "sawtooth", 0.035);

  if (CATEGORIES.every((item) => scores[item.id] !== null)) {
    endGame();
  } else {
    round += 1;
    held = [false, false, false, false, false];
    dice = Array.from({ length: 5 }, () => randomDie());
    rollCount = 1;
    render();
  }
  return base;
}

function endGame() {
  state = "over";
  const total = totalScore();
  const isNewBest = !best || total > best;
  if (isNewBest) {
    best = total;
    localStorage.setItem(BEST_KEY, String(best));
  }
  overlayTitle.textContent = "本局结束";
  overlayCopy.textContent = isNewBest
    ? `总分 ${total} 分，刷新了最高分记录！\n上格 ${upperSubtotal()} 分（奖励 ${upperBonus()}），快艇额外奖励 ${bonusYahtzee} 分。`
    : `总分 ${total} 分。\n上格 ${upperSubtotal()} 分（奖励 ${upperBonus()}），快艇额外奖励 ${bonusYahtzee} 分。最高分：${best} 分。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  if (isNewBest) chime();
  render();
}

function newGame(autoStart = true) {
  scores = emptyScores();
  dice = Array.from({ length: 5 }, () => randomDie());
  held = [false, false, false, false, false];
  rollCount = 1;
  round = 1;
  bonusYahtzee = 0;
  state = autoStart ? "playing" : "ready";
  overlayTitle.textContent = "快艇骰子";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

/* ---------- 渲染 ---------- */
function renderDie(index) {
  const value = dice[index];
  const pips = PIPS[value] || [];
  let face = "";
  for (let cell = 0; cell < 9; cell += 1) {
    face += `<span class="pip-cell${pips.includes(cell) ? " on" : ""}"></span>`;
  }
  const classes = ["die"];
  if (held[index]) classes.push("held");
  const disabled = state !== "playing" || rollCount >= 3;
  return `<button class="${classes.join(" ")}" type="button" data-index="${index}" aria-label="第 ${index + 1} 颗骰子，点数 ${value}${held[index] ? "，已保留" : ""}" aria-pressed="${held[index]}"${disabled ? " disabled" : ""}><span class="die-face">${face}</span></button>`;
}

function renderSheet() {
  const joker = scores.yahtzee === 50;
  const column = (title, ids, foot) => {
    let rows = "";
    for (const id of ids) {
      const item = CATEGORIES.find((cat) => cat.id === id);
      const used = scores[id] !== null;
      const preview = used ? scores[id] : scoreCategory(id, dice, joker);
      const classes = ["score-row"];
      if (used) classes.push("used");
      if (!used && preview === 0) classes.push("preview-zero");
      const disabled = used || state !== "playing";
      rows += `<button class="${classes.join(" ")}" type="button" data-cat="${id}"${disabled ? " disabled" : ""}><span>${item.label}</span><span class="score-preview">${preview}</span></button>`;
    }
    return `<div class="sheet-column"><h3>${title}</h3>${rows}${foot}</div>`;
  };
  const upperFoot = `<div class="column-foot"><span>小计 ${upperSubtotal()} / 63</span><strong>+${upperBonus()}</strong></div>`;
  const lowerFoot = `<div class="column-foot"><span>快艇奖励</span><strong>+${bonusYahtzee}</strong></div>`;
  sheetEl.innerHTML = column("上格 · 点数", UPPER_IDS, upperFoot) + column("下格 · 组合", LOWER_IDS, lowerFoot);
}

function render() {
  diceRowEl.innerHTML = dice.map((_, index) => renderDie(index)).join("");
  rollButton.disabled = state !== "playing" || rollCount >= 3;
  rollButton.textContent = rollCount >= 3 ? "重掷次数已用完" : `重掷（还可 ${3 - rollCount} 次）`;
  rollHintEl.textContent =
    state === "playing"
      ? held.some(Boolean)
        ? `已保留 ${held.filter(Boolean).length} 颗骰子`
        : "点击骰子可保留，再点一次取消保留"
      : "点击开始后掷骰子";

  roundLabelEl.textContent = `第 ${round} / 13 回合`;
  roundNoEl.textContent = round;
  rerollsLeftEl.textContent = Math.max(0, 3 - rollCount);
  totalScoreEl.textContent = totalScore();
  bestEl.textContent = best || "--";
  upperSubtotalEl.textContent = upperSubtotal();
  upperBonusEl.textContent = upperBonus();
  yahtzeeBonusEl.textContent = bonusYahtzee;

  renderSheet();
}

diceRowEl.addEventListener("click", (event) => {
  const die = event.target.closest(".die");
  if (!die) return;
  toggleHold(Number(die.dataset.index));
});

rollButton.addEventListener("click", () => rollDice());

sheetEl.addEventListener("click", (event) => {
  const row = event.target.closest(".score-row");
  if (!row) return;
  commitScore(row.dataset.cat);
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

document.addEventListener("keydown", (event) => {
  if ((state === "ready" || state === "over") && event.key === "Enter") {
    event.preventDefault();
    newGame(true);
    return;
  }
  if (state !== "playing") return;
  if (event.key === " " || event.key === "Spacebar") {
    event.preventDefault();
    if (!event.repeat) rollDice();
  } else if (/^[1-5]$/.test(event.key)) {
    event.preventDefault();
    toggleHold(Number(event.key) - 1);
  }
});

scores = emptyScores();
newGame(false);
