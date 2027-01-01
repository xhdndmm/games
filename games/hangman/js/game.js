const WORD_BANK = [
  { word: "APPLE", hint: "苹果" },
  { word: "BANANA", hint: "香蕉" },
  { word: "ORANGE", hint: "橙子" },
  { word: "GRAPE", hint: "葡萄" },
  { word: "LEMON", hint: "柠檬" },
  { word: "PEACH", hint: "桃子" },
  { word: "CHERRY", hint: "樱桃" },
  { word: "STRAWBERRY", hint: "草莓" },
  { word: "TIGER", hint: "老虎" },
  { word: "ELEPHANT", hint: "大象" },
  { word: "GIRAFFE", hint: "长颈鹿" },
  { word: "DOLPHIN", hint: "海豚" },
  { word: "PENGUIN", hint: "企鹅" },
  { word: "RABBIT", hint: "兔子" },
  { word: "MONKEY", hint: "猴子" },
  { word: "BUTTERFLY", hint: "蝴蝶" },
  { word: "OCTOPUS", hint: "章鱼" },
  { word: "KANGAROO", hint: "袋鼠" },
  { word: "COMPUTER", hint: "电脑" },
  { word: "KEYBOARD", hint: "键盘" },
  { word: "MONITOR", hint: "显示器" },
  { word: "INTERNET", hint: "互联网" },
  { word: "ALGORITHM", hint: "算法" },
  { word: "JAVASCRIPT", hint: "网页脚本语言" },
  { word: "BROWSER", hint: "浏览器" },
  { word: "PIXEL", hint: "像素" },
  { word: "SATELLITE", hint: "卫星" },
  { word: "TELESCOPE", hint: "望远镜" },
  { word: "GUITAR", hint: "吉他" },
  { word: "PIANO", hint: "钢琴" },
  { word: "VIOLIN", hint: "小提琴" },
  { word: "ORCHESTRA", hint: "管弦乐队" },
  { word: "PYRAMID", hint: "金字塔" },
  { word: "CASTLE", hint: "城堡" },
  { word: "BRIDGE", hint: "桥梁" },
  { word: "LIBRARY", hint: "图书馆" },
  { word: "MUSEUM", hint: "博物馆" },
  { word: "HOSPITAL", hint: "医院" },
  { word: "AIRPORT", hint: "机场" },
  { word: "STATION", hint: "车站" },
  { word: "MOUNTAIN", hint: "山脉" },
  { word: "VOLCANO", hint: "火山" },
  { word: "GLACIER", hint: "冰川" },
  { word: "DESERT", hint: "沙漠" },
  { word: "FOREST", hint: "森林" },
  { word: "THUNDER", hint: "雷声" },
  { word: "TORNADO", hint: "龙卷风" },
  { word: "RAINBOW", hint: "彩虹" },
  { word: "PLANET", hint: "行星" },
  { word: "GALAXY", hint: "星系" },
  { word: "COMET", hint: "彗星" },
  { word: "ROCKET", hint: "火箭" },
  { word: "ASTRONAUT", hint: "宇航员" },
  { word: "PUZZLE", hint: "谜题" },
  { word: "DIAMOND", hint: "钻石" },
  { word: "CRYSTAL", hint: "水晶" },
  { word: "LANTERN", hint: "灯笼" },
  { word: "COMPASS", hint: "指南针" },
  { word: "HARBOR", hint: "港口" },
  { word: "VILLAGE", hint: "村庄" },
  { word: "KITCHEN", hint: "厨房" },
  { word: "GARDEN", hint: "花园" },
  { word: "UMBRELLA", hint: "雨伞" },
];

const wordSlotsEl = document.querySelector("#word-slots");
const keyboardEl = document.querySelector("#keyboard");
const feedbackEl = document.querySelector("#feedback");
const hintTextEl = document.querySelector("#hint-text");
const wrongListEl = document.querySelector("#wrong-list");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const chancesLeftEl = document.querySelector("#chances-left");
const guessedCountEl = document.querySelector("#guessed-count");
const winsEl = document.querySelector("#wins");
const lossesEl = document.querySelector("#losses");
const gallowsEl = document.querySelector("#gallows");

const MAX_WRONG = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const KEY_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"].map((row) => row.split(""));
const INSTRUCTIONS =
  "根据中文提示猜出一个英文单词。每次选择或输入一个字母：如果字母在单词中，会揭示它的所有位置；如果不在，就画出一笔，错误达到 6 次即失败。字母猜过之后不能重复计算。";

let secret = { word: "", hint: "" };
let guessed = new Set();
let wrongCount = 0;
let state = "ready";
let result = "";
let wins = 0;
let losses = 0;
let soundOn = true;
let lastWord = "";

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

/* ---------- 规则 ---------- */
function pickWord() {
  let choice = WORD_BANK[Math.floor(Math.random() * WORD_BANK.length)];
  for (let tries = 0; tries < 8 && WORD_BANK.length > 1 && choice.word === lastWord; tries += 1) {
    choice = WORD_BANK[Math.floor(Math.random() * WORD_BANK.length)];
  }
  lastWord = choice.word;
  return choice;
}

function mask() {
  return [...secret.word].map((letter) => (guessed.has(letter) ? letter : "_"));
}

function isSolved() {
  if (!secret.word) return false;
  return [...secret.word].every((letter) => guessed.has(letter));
}

function startGame(wordObj = null) {
  secret = wordObj ? { word: wordObj.word.toUpperCase(), hint: wordObj.hint || "" } : pickWord();
  guessed = new Set();
  wrongCount = 0;
  state = "playing";
  result = "";
  overlay.hidden = true;
  setFeedback("按键盘或点击屏幕键盘猜一个字母。");
  beep(480, 0.05, "triangle", 0.03);
  render();
}

function guessLetter(rawLetter) {
  if (state !== "playing") return "ignored";
  const letter = String(rawLetter || "").toUpperCase();
  if (letter.length !== 1 || !/^[A-Z]$/.test(letter)) return "invalid";
  if (guessed.has(letter)) return "ignored";
  guessed.add(letter);
  let outcome;
  if (secret.word.includes(letter)) {
    outcome = "correct";
    beep(540, 0.05, "triangle", 0.035);
    if (isSolved()) {
      state = "over";
      result = "win";
      wins += 1;
      overlayTitle.textContent = "猜中了！";
      overlayCopy.textContent = `答案是 ${secret.word}（${secret.hint}）。\n你用了 ${guessed.size} 个字母猜出它，错误 ${wrongCount} 次。`;
      startButton.textContent = "再来一题";
      overlay.hidden = false;
      setFeedback("全部字母都已揭示，单词拼出来了！");
      chime();
    } else {
      setFeedback(`猜对了！字母 ${letter} 在单词中。`);
    }
  } else {
    outcome = "wrong";
    wrongCount += 1;
    beep(220, 0.09, "sawtooth", 0.035, 120);
    if (wrongCount >= MAX_WRONG) {
      state = "over";
      result = "lose";
      losses += 1;
      overlayTitle.textContent = "机会用完了";
      overlayCopy.textContent = `正确答案是 ${secret.word}（${secret.hint}）。\n六次错误机会已经用完，再来一题试试吧。`;
      startButton.textContent = "再来一题";
      overlay.hidden = false;
      setFeedback(`错误达到 ${MAX_WRONG} 次，游戏结束。`);
      setTimeout(() => beep(160, 0.2, "sawtooth", 0.04, 70), 110);
    } else {
      setFeedback(`字母 ${letter} 不在单词中，还剩 ${MAX_WRONG - wrongCount} 次机会。`, true);
    }
  }
  render();
  return outcome;
}

function setFeedback(text, warn = false) {
  feedbackEl.textContent = text;
  feedbackEl.classList.toggle("warn", warn);
}

function newGame(autoStart = true) {
  if (autoStart) {
    startGame();
    return;
  }
  secret = { word: "", hint: "" };
  guessed = new Set();
  wrongCount = 0;
  state = "ready";
  result = "";
  overlayTitle.textContent = "猜单词";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = false;
  setFeedback("点击开始后，根据提示猜出整个单词。");
  render();
}

/* ---------- 渲染 ---------- */
function buildKeyboard() {
  keyboardEl.innerHTML = KEY_ROWS.map(
    (row) =>
      `<div class="key-row">${row
        .map((letter) => `<button class="letter-key" type="button" data-letter="${letter}">${letter}</button>`)
        .join("")}</div>`,
  ).join("");
}

function render() {
  if (secret.word) {
    wordSlotsEl.innerHTML = [...secret.word]
      .map((letter) => {
        const revealed = guessed.has(letter);
        return `<span class="letter-slot${revealed ? " revealed" : ""}">${revealed ? letter : ""}</span>`;
      })
      .join("");
    hintTextEl.textContent = secret.hint || "—";
  } else {
    wordSlotsEl.innerHTML = '<span class="letter-slot"></span>'.repeat(5);
    hintTextEl.textContent = "等待开始";
  }

  const wrongLetters = [...guessed].filter((letter) => !secret.word.includes(letter));
  wrongListEl.textContent = wrongLetters.length ? wrongLetters.join(" · ") : "—";

  chancesLeftEl.textContent = Math.max(0, MAX_WRONG - wrongCount);
  guessedCountEl.textContent = guessed.size;
  winsEl.textContent = wins;
  lossesEl.textContent = losses;

  gallowsEl.querySelectorAll(".hang-part").forEach((part) => {
    part.classList.toggle("show", Number(part.dataset.part) <= wrongCount);
  });

  keyboardEl.querySelectorAll(".letter-key").forEach((button) => {
    const letter = button.dataset.letter;
    button.classList.remove("correct", "wrong");
    const wasGuessed = guessed.has(letter);
    if (wasGuessed) {
      button.classList.add(secret.word.includes(letter) ? "correct" : "wrong");
    }
    button.disabled = wasGuessed || state !== "playing";
  });
}

keyboardEl.addEventListener("click", (event) => {
  const button = event.target.closest(".letter-key");
  if (!button) return;
  guessLetter(button.dataset.letter);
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
  if (/^[a-zA-Z]$/.test(event.key)) {
    event.preventDefault();
    guessLetter(event.key);
  }
});

buildKeyboard();
newGame(false);
