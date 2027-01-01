const WORDS = "crane about above actor adult after again agent agree ahead alarm album alert alike alive allow alone along alter among angel anger angle angry ankle apart apple apply arena argue arise array aside asset audio avoid award aware badly baker basic basis beach began begin begun being below bench berry birth black blade blame blank blast blend blind block blood board boost booth bound brain brand bread break breed brief bring broad broke brown build built buyer cable canal candy carry catch cause chain chair chaos charm chart chase cheap check chest chief child choir chose civil claim class clean clear clerk click cliff climb clock close cloth coach coast could count court cover craft crash cream crime cross crowd crown curve cycle daily dance dealt death debut delay depth doing doubt dozen draft drama drank drawn dream dress drink drive drove dying eager early earth eight elite empty enemy enjoy enter entry equal error event every exact exist extra faith false fault fence field fifth fifty fight final first floor focus force forth forty forum found frame frank front fruit fully funny giant given glass globe going grace grade grand grant grass great green gross group grown guard guess guest guide happy harsh heart heavy hence horse hotel house human ideal image index inner input irony issue joint judge known label large laser later laugh layer learn lease least leave legal lemon level light local logic loose lower lucky lunch magic major maker march match maybe mayor meant medal media metal might minor minus mixed model money month moral motor mount mouse mouth movie music naked nerve never newly night noise north noted novel nurse occur ocean offer often order other ought paint panel paper party peace phase phone photo piano piece pilot pitch place plain plane plant plate point pound power press price pride prime print prior prize proof proud prove purse queen quick quiet quite quote radio raise range rapid ratio reach react ready refer right rival river robot roman rough round route royal rural scale scene scope score sense serve seven shall shape share sharp sheet shelf shell shift shirt shock shoot short shown sight since sixth sixty sized skill sleep slide small smart smile smoke solid solve sorry sound south space spare speak speed spend spent split spoke sport staff stage stake stand start state steam steel stick still stock stone stood store storm story strip stuck study stuff style sugar suite super sweet table taken taste teach teeth thank theft their theme there these thick thing think third those three threw throw tight times tired title today topic total touch tough tower track trade train treat trend trial tried tries truck truly trust truth twice under union unity until upper upset urban usage usual valid value video virus visit vital voice waste watch water wheel where which while white whole whose woman world worry worse worst worth would wound write wrong wrote yield young youth zebra".split(" ");

const boardEl = document.querySelector("#board");
const keyboardEl = document.querySelector("#keyboard");
const feedbackEl = document.querySelector("#feedback");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const guessCountEl = document.querySelector("#guess-count");
const guessesLeftEl = document.querySelector("#guesses-left");
const bestEl = document.querySelector("#best");

const WORD_LEN = 5;
const MAX_GUESSES = 6;
const BEST_KEY = "playground-wordle-best";
const INSTRUCTIONS =
  "在六次机会内猜出一个五字母英文单词。每次提交后，绿色表示字母和位置都正确，黄色表示字母存在但位置不对，灰色表示该字母已不在答案中（重复字母按实际数量计算）。";
const KEY_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["enter", "z", "x", "c", "v", "b", "n", "m", "backspace"],
];

let secret = "";
let guesses = [];
let current = "";
let state = "ready";
let soundOn = true;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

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
    setTimeout(() => beep(freq, 0.15, "triangle", 0.05), index * 95);
  });
}

/* ---------- 规则 ---------- */
function evaluateGuess(guess, target) {
  const letters = guess.toLowerCase().split("");
  const answer = target.toLowerCase().split("");
  const result = new Array(WORD_LEN).fill("absent");
  const remaining = {};
  for (let i = 0; i < WORD_LEN; i += 1) {
    if (letters[i] === answer[i]) {
      result[i] = "correct";
    } else {
      remaining[answer[i]] = (remaining[answer[i]] || 0) + 1;
    }
  }
  for (let i = 0; i < WORD_LEN; i += 1) {
    if (result[i] === "correct") continue;
    const letter = letters[i];
    if (remaining[letter] > 0) {
      result[i] = "present";
      remaining[letter] -= 1;
    }
  }
  return result;
}

function keyStatus() {
  const rank = { absent: 1, present: 2, correct: 3 };
  const status = {};
  for (const item of guesses) {
    item.result.forEach((value, index) => {
      const letter = item.word[index];
      if (!status[letter] || rank[value] > rank[status[letter]]) status[letter] = value;
    });
  }
  return status;
}

function randomWord() {
  return WORDS[Math.floor(Math.random() * WORDS.length)];
}

/* ---------- 流程 ---------- */
function setFeedback(text, warn = false) {
  feedbackEl.textContent = text;
  feedbackEl.classList.toggle("warn", warn);
}

function newGame(autoStart = true) {
  secret = randomWord();
  guesses = [];
  current = "";
  state = autoStart ? "playing" : "ready";
  overlayTitle.textContent = "猜词";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  setFeedback("输入一个五字母英文单词后按回车提交。");
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

function addLetter(letter) {
  if (state !== "playing" || current.length >= WORD_LEN) return;
  if (!/^[a-z]$/.test(letter)) return;
  current += letter;
  beep(360 + current.length * 35, 0.03, "square", 0.022);
  setFeedback("按 Enter 提交，Backspace 删除。");
  render();
}

function backspace() {
  if (state !== "playing" || !current.length) return;
  current = current.slice(0, -1);
  render();
}

function submit() {
  if (state !== "playing") return;
  if (current.length < WORD_LEN) {
    setFeedback(`还需要 ${WORD_LEN - current.length} 个字母。`, true);
    beep(160, 0.06, "sawtooth", 0.03);
    return;
  }
  if (!WORDS.includes(current)) {
    setFeedback("这个词不在内置词库中，换一个常见五字母单词试试。", true);
    beep(160, 0.06, "sawtooth", 0.03);
    return;
  }
  const result = evaluateGuess(current, secret);
  guesses.push({ word: current, result });
  const word = current;
  current = "";
  beep(520, 0.05, "triangle", 0.035);

  if (word === secret) {
    state = "over";
    const used = guesses.length;
    const isNewBest = !best || used < best;
    if (isNewBest) {
      best = used;
      localStorage.setItem(BEST_KEY, String(best));
    }
    overlayTitle.textContent = used === 1 ? "一发猜中！" : "猜中了！";
    overlayCopy.textContent = isNewBest
      ? `第 ${used} 次猜中答案：${secret.toUpperCase()}
刷新了最佳成绩！`
      : `第 ${used} 次猜中答案：${secret.toUpperCase()}
最佳成绩是 ${best} 次。`;
    startButton.textContent = "再来一局";
    overlay.hidden = false;
    chime();
  } else if (guesses.length >= MAX_GUESSES) {
    state = "over";
    overlayTitle.textContent = "机会用完了";
    overlayCopy.textContent = `六次机会都没能猜出答案。
答案是：${secret.toUpperCase()}
再来一局试试吧。`;
    startButton.textContent = "再来一局";
    overlay.hidden = false;
    beep(220, 0.16, "sawtooth", 0.045, 90);
    setTimeout(() => beep(160, 0.22, "sawtooth", 0.04, 70), 120);
  } else {
    setFeedback(`已经猜了 ${guesses.length} 次，还剩 ${MAX_GUESSES - guesses.length} 次机会。`);
  }
  render();
}

/* ---------- 渲染 ---------- */
function buildKeyboard() {
  keyboardEl.innerHTML = KEY_ROWS.map(
    (row) =>
      `<div class="key-row">${row
        .map((key) => {
          if (key === "enter") return '<button class="key wide" data-key="enter" type="button">Enter</button>';
          if (key === "backspace") return '<button class="key wide" data-key="backspace" type="button">⌫</button>';
          return `<button class="key" data-key="${key}" type="button">${key}</button>`;
        })
        .join("")}</div>`,
  ).join("");
}

function render() {
  const status = keyStatus();
  const rows = [];
  for (let r = 0; r < MAX_GUESSES; r += 1) {
    const guess = guesses[r];
    let cells = "";
    for (let c = 0; c < WORD_LEN; c += 1) {
      let letter = "";
      let classes = "wcell";
      if (guess) {
        letter = guess.word[c].toUpperCase();
        classes += ` filled ${guess.result[c]}`;
      } else if (r === guesses.length) {
        if (current[c]) {
          letter = current[c].toUpperCase();
          classes += " filled";
        }
        if (r === guesses.length && c === current.length && state === "playing") classes += " cursor";
      }
      cells += `<span class="${classes}" role="gridcell" aria-label="${letter || '空'}">${letter}</span>`;
    }
    rows.push(`<div class="row">${cells}</div>`);
  }
  boardEl.innerHTML = rows.join("");

  guessCountEl.textContent = guesses.length;
  guessesLeftEl.textContent = Math.max(0, MAX_GUESSES - guesses.length);
  bestEl.textContent = best || "--";

  keyboardEl.querySelectorAll(".key").forEach((button) => {
    const key = button.dataset.key;
    button.classList.remove("correct", "present", "absent");
    if (status[key]) button.classList.add(status[key]);
  });
}

keyboardEl.addEventListener("click", (event) => {
  const button = event.target.closest(".key");
  if (!button) return;
  if (button.dataset.key === "enter") submit();
  else if (button.dataset.key === "backspace") backspace();
  else addLetter(button.dataset.key);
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
  if (state === "ready" && event.key === "Enter") {
    event.preventDefault();
    newGame(true);
    return;
  }
  if (state !== "playing") return;
  if (/^[a-zA-Z]$/.test(event.key)) {
    event.preventDefault();
    addLetter(event.key.toLowerCase());
  } else if (event.key === "Backspace") {
    event.preventDefault();
    backspace();
  } else if (event.key === "Enter") {
    event.preventDefault();
    submit();
  }
});

buildKeyboard();
newGame(false);
