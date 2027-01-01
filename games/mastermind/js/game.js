const currentRowEl = document.querySelector("#current-row");
const paletteEl = document.querySelector("#palette");
const historyEl = document.querySelector("#history");
const legendEl = document.querySelector("#legend");
const submitButton = document.querySelector("#submit");
const backspaceButton = document.querySelector("#backspace");
const clearButton = document.querySelector("#clear");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const guessCountEl = document.querySelector("#guess-count");
const guessesLeftEl = document.querySelector("#guesses-left");
const bestEl = document.querySelector("#best");

const COLORS = [
  { name: "红", color: "#e65a4b" },
  { name: "黄", color: "#f2b93b" },
  { name: "绿", color: "#3fa66b" },
  { name: "蓝", color: "#3d7fd9" },
  { name: "紫", color: "#8a63d2" },
  { name: "橙", color: "#e8823a" },
];
const PEGS = 4;
const MAX_GUESSES = 10;
const BEST_KEY = "playground-mastermind-best";
const INSTRUCTIONS =
  "电脑会藏起一个四位颜色密码，颜色可以重复。每次提交后，黑钉表示颜色和位置都正确，白钉表示颜色正确但位置不对。你有 10 次机会在 6 种颜色中破解它。";

let secret = [];
let currentGuess = [];
let history = [];
let state = "ready";
let soundOn = true;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.06, type = "triangle", volume = 0.04, slideTo = 0) {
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
    setTimeout(() => beep(freq, 0.16, "triangle", 0.055), index * 95);
  });
}

/* ---------- 规则 ---------- */
function scoreGuess(guess, code) {
  let black = 0;
  const guessCount = new Array(COLORS.length).fill(0);
  const codeCount = new Array(COLORS.length).fill(0);
  for (let i = 0; i < PEGS; i += 1) {
    if (guess[i] === code[i]) black += 1;
    guessCount[guess[i]] += 1;
    codeCount[code[i]] += 1;
  }
  let common = 0;
  for (let c = 0; c < COLORS.length; c += 1) {
    common += Math.min(guessCount[c], codeCount[c]);
  }
  return { black, white: common - black };
}

function randomSecret() {
  const code = [];
  for (let i = 0; i < PEGS; i += 1) code.push(Math.floor(Math.random() * COLORS.length));
  return code;
}

function colorName(index) {
  return COLORS[index] ? COLORS[index].name : "?";
}

function secretText(code) {
  return code.map((index) => colorName(index)).join(" ");
}

/* ---------- 操作 ---------- */
function addColor(index) {
  if (state !== "playing" || currentGuess.length >= PEGS) return;
  currentGuess.push(index);
  beep(360 + index * 55, 0.045, "square", 0.03);
  render();
}

function removeAt(index) {
  if (state !== "playing") return;
  currentGuess.splice(index, 1);
  beep(260, 0.04, "triangle", 0.025);
  render();
}

function backspace() {
  if (state !== "playing" || !currentGuess.length) return;
  currentGuess.pop();
  beep(260, 0.04, "triangle", 0.025);
  render();
}

function clearGuess() {
  if (state !== "playing" || !currentGuess.length) return;
  currentGuess = [];
  render();
}

function submitGuess() {
  if (state !== "playing" || currentGuess.length < PEGS) return;
  const guess = currentGuess.slice();
  const feedback = scoreGuess(guess, secret);
  history.push({ guess, black: feedback.black, white: feedback.white });
  currentGuess = [];
  beep(520, 0.06, "square", 0.035);
  if (feedback.black === PEGS) {
    win();
  } else if (history.length >= MAX_GUESSES) {
    lose();
  } else {
    render();
  }
}

function win() {
  state = "over";
  const guesses = history.length;
  const isNewBest = !best || guesses < best;
  if (isNewBest) {
    best = guesses;
    localStorage.setItem(BEST_KEY, String(best));
  }
  overlayTitle.textContent = "密码破解！";
  overlayCopy.textContent = isNewBest
    ? `第 ${guesses} 次猜中密码：${secretText(secret)}\n刷新了最佳成绩！`
    : `第 ${guesses} 次猜中密码：${secretText(secret)}\n最佳成绩是 ${best} 次。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  chime();
  render();
}

function lose() {
  state = "over";
  overlayTitle.textContent = "机会用完了";
  overlayCopy.textContent = `十次机会都没能破解。\n密码是：${secretText(secret)}\n再来一局试试吧。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  beep(220, 0.16, "sawtooth", 0.045, 90);
  setTimeout(() => beep(160, 0.22, "sawtooth", 0.04, 70), 120);
  render();
}

function newGame(autoStart = true) {
  secret = randomSecret();
  currentGuess = [];
  history = [];
  state = autoStart ? "playing" : "ready";
  overlayTitle.textContent = "珠玑妙算";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

/* ---------- 渲染 ---------- */
function pegHtml(colorIndex, className = "") {
  const info = COLORS[colorIndex];
  return `<span class="${className} peg" style="--peg:${info.color}" title="${info.name}"></span>`;
}

function buildStaticUi() {
  paletteEl.innerHTML = COLORS.map(
    (info, index) =>
      `<button class="color-button" data-color="${index}" type="button" aria-label="${info.name}色">
        <span class="peg" style="--peg:${info.color}"></span>
      </button>`,
  ).join("");

  legendEl.innerHTML = COLORS.map(
    (info, index) =>
      `<span class="legend-key"><i style="--peg:${info.color}"></i>${index + 1} ${info.name}</span>`,
  ).join("");
}

function render() {
  guessCountEl.textContent = history.length;
  guessesLeftEl.textContent = Math.max(0, MAX_GUESSES - history.length);
  bestEl.textContent = best || "--";

  currentRowEl.innerHTML = Array.from({ length: PEGS }, (_, index) => {
    const color = currentGuess[index];
    const hasColor = color !== undefined;
    return `<button class="slot" data-slot="${index}" type="button" aria-label="${
      hasColor ? `第 ${index + 1} 位：${colorName(color)}，点击取下` : `第 ${index + 1} 位：空`
    }">${hasColor ? pegHtml(color) : ""}</button>`;
  }).join("");

  historyEl.innerHTML = history.length
    ? history
        .map((item, index) => {
          const fb = [];
          for (let i = 0; i < item.black; i += 1) fb.push('<i class="fb black"></i>');
          for (let i = 0; i < item.white; i += 1) fb.push('<i class="fb white"></i>');
          for (let i = item.black + item.white; i < PEGS; i += 1) fb.push('<i class="fb"></i>');
          return `<div class="history-row${index === history.length - 1 ? " latest" : ""}">
            <span class="history-no">#${index + 1}</span>
            <span class="history-guess">${item.guess.map((c) => pegHtml(c)).join("")}</span>
            <span class="history-feedback" title="${item.black} 个位置正确，${item.white} 个颜色正确但位置不对">${fb.join("")}</span>
            <span class="history-text">${item.black}黑 ${item.white}白</span>
          </div>`;
        })
        .join("")
    : '<p class="history-empty">还没有猜测，选四种颜色开始吧。</p>';

  historyEl.scrollTop = historyEl.scrollHeight;
  submitButton.disabled = state !== "playing" || currentGuess.length < PEGS;
}

paletteEl.addEventListener("click", (event) => {
  const button = event.target.closest(".color-button");
  if (button) addColor(Number(button.dataset.color));
});

currentRowEl.addEventListener("click", (event) => {
  const slot = event.target.closest(".slot");
  if (!slot) return;
  if (currentGuess[Number(slot.dataset.slot)] !== undefined) removeAt(Number(slot.dataset.slot));
});

submitButton.addEventListener("click", submitGuess);
backspaceButton.addEventListener("click", backspace);
clearButton.addEventListener("click", clearGuess);
startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

document.addEventListener("keydown", (event) => {
  if (state !== "playing") {
    if (event.key === "Enter" && state === "ready") {
      event.preventDefault();
      newGame(true);
    }
    return;
  }
  if (event.key >= "1" && event.key <= "6") {
    event.preventDefault();
    addColor(Number(event.key) - 1);
  } else if (event.key === "Backspace") {
    event.preventDefault();
    backspace();
  } else if (event.key === "Enter") {
    event.preventDefault();
    submitGuess();
  } else if (event.key === "Escape") {
    clearGuess();
  }
});

buildStaticUi();
newGame(false);
