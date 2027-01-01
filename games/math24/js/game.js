const numbersEl = document.querySelector("#numbers");
const keypadEl = document.querySelector("#keypad");
const exprEl = document.querySelector("#expr");
const feedbackEl = document.querySelector("#feedback");
const overlay = document.querySelector("#overlay");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const solvedEl = document.querySelector("#solved");
const streakEl = document.querySelector("#streak");
const bestEl = document.querySelector("#best");
const hintButton = document.querySelector("#hint");
const skipButton = document.querySelector("#skip");
const soundButton = document.querySelector("#sound");
const levelButtons = document.querySelectorAll("#level-picker .difficulty-button");

const DEFAULT_FEEDBACK = "把四个数字各用一次，用 + − × ÷ 和括号算出 24。";
const BEST_KEY = "playground-math24-best";

let difficulty = "easy";
let nums = [1, 2, 3, 4];
let solutionExpr = "";
let state = "ready"; // ready / playing
let solved = 0;
let streak = 0;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let locked = false;
let hinted = false;
let soundOn = true;
let nextTimer = null;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.05, type = "square", volume = 0.035, slideTo = 0) {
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

/* ---------- 分数运算与求解器 ---------- */
function gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) {
    [a, b] = [b, a % b];
  }
  return a || 1;
}

function makeFraction(n, d) {
  if (d === 0) return null;
  if (d < 0) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

function fracAdd(a, b) {
  return makeFraction(a.n * b.d + b.n * a.d, a.d * b.d);
}

function fracSub(a, b) {
  return makeFraction(a.n * b.d - b.n * a.d, a.d * b.d);
}

function fracMul(a, b) {
  return makeFraction(a.n * b.n, a.d * b.d);
}

function fracDiv(a, b) {
  if (b.n === 0) return null;
  return makeFraction(a.n * b.d, a.d * b.n);
}

function solve24(numbers) {
  const items = numbers.map((value) => ({ value: makeFraction(value, 1), expr: String(value) }));

  function search(list) {
    if (list.length === 1) {
      return list[0].value.n === 24 * list[0].value.d ? list[0].expr : null;
    }

    for (let i = 0; i < list.length; i += 1) {
      for (let j = 0; j < list.length; j += 1) {
        if (i === j) continue;
        const a = list[i];
        const b = list[j];
        const rest = list.filter((_, index) => index !== i && index !== j);
        const candidates = [
          { value: fracAdd(a.value, b.value), expr: `(${a.expr}+${b.expr})` },
          { value: fracSub(a.value, b.value), expr: `(${a.expr}-${b.expr})` },
          { value: fracSub(b.value, a.value), expr: `(${b.expr}-${a.expr})` },
          { value: fracMul(a.value, b.value), expr: `(${a.expr}*${b.expr})` },
          { value: fracDiv(a.value, b.value), expr: `(${a.expr}/${b.expr})` },
          { value: fracDiv(b.value, a.value), expr: `(${b.expr}/${a.expr})` },
        ];

        for (const candidate of candidates) {
          if (!candidate.value) continue;
          const found = search(rest.concat([candidate]));
          if (found) return found;
        }
      }
    }
    return null;
  }

  return search(items);
}

/* ---------- 表达式解析 ---------- */
function evaluateExpression(expression) {
  let pos = 0;
  const source = expression;

  function skipSpaces() {
    while (pos < source.length && source[pos] === " ") pos += 1;
  }

  function parseFactor() {
    skipSpaces();
    const ch = source[pos];
    if (ch === "-") {
      pos += 1;
      return -parseFactor();
    }
    if (ch === "+") {
      pos += 1;
      return parseFactor();
    }
    if (ch === "(") {
      pos += 1;
      const value = parseExpression();
      skipSpaces();
      if (source[pos] !== ")") throw new Error("括号不匹配");
      pos += 1;
      return value;
    }
    const start = pos;
    while (pos < source.length && source[pos] >= "0" && source[pos] <= "9") pos += 1;
    if (start === pos) throw new Error("表达式不完整");
    return Number(source.slice(start, pos));
  }

  function parseTerm() {
    let value = parseFactor();
    skipSpaces();
    while (source[pos] === "*" || source[pos] === "/") {
      const op = source[pos];
      pos += 1;
      const right = parseFactor();
      if (op === "*") value *= right;
      else value = right === 0 ? NaN : value / right;
      skipSpaces();
    }
    return value;
  }

  function parseExpression() {
    let value = parseTerm();
    skipSpaces();
    while (source[pos] === "+" || source[pos] === "-") {
      const op = source[pos];
      pos += 1;
      const right = parseTerm();
      value = op === "+" ? value + right : value - right;
      skipSpaces();
    }
    return value;
  }

  const result = parseExpression();
  skipSpaces();
  if (pos !== source.length) throw new Error("表达式有多余符号");
  return result;
}

/* ---------- 工具 ---------- */
function pretty(expr) {
  return expr.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−");
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 100) / 100);
}

function normalize(raw) {
  return raw
    .replace(/\s+/g, "")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-");
}

function setFeedback(text, type = "") {
  feedbackEl.textContent = text;
  feedbackEl.className = `feedback${type ? ` ${type}` : ""}`;
}

function defaultFeedback() {
  setFeedback(DEFAULT_FEEDBACK);
}

/* ---------- 题目 ---------- */
function generatePuzzle() {
  const max = difficulty === "easy" ? 9 : 13;
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const candidate = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * max));
    const solvedExpr = solve24(candidate);
    if (solvedExpr) return { numbers: candidate, expr: solvedExpr };
  }
  return { numbers: [4, 6, 2, 3], expr: "((4*6)*(3-2))" };
}

function newPuzzle(resetStreak = false) {
  clearTimeout(nextTimer);
  nextTimer = null;
  if (resetStreak) streak = 0;
  const puzzle = generatePuzzle();
  nums = puzzle.numbers;
  solutionExpr = puzzle.expr;
  exprEl.value = "";
  locked = false;
  hinted = false;
  defaultFeedback();
  renderNumbers();
  updateHud();
}

function renderNumbers() {
  numbersEl.innerHTML = "";
  nums.forEach((value, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "num-card";
    button.textContent = String(value);
    button.setAttribute("aria-label", `数字 ${value}`);
    button.addEventListener("click", () => insertText(String(value)));
    numbersEl.appendChild(button);
  });
}

function updateHud() {
  solvedEl.textContent = solved;
  streakEl.textContent = streak;
  bestEl.textContent = best;
}

/* ---------- 输入 ---------- */
function insertText(text) {
  if (locked || state !== "playing") return;
  exprEl.value += text;
  if (feedbackEl.className !== "feedback") defaultFeedback();
}

function backspace() {
  if (locked || state !== "playing") return;
  exprEl.value = exprEl.value.slice(0, -1);
  if (feedbackEl.className !== "feedback") defaultFeedback();
}

function clearInput() {
  if (locked || state !== "playing") return;
  exprEl.value = "";
  if (feedbackEl.className !== "feedback") defaultFeedback();
}

function fail(message) {
  setFeedback(message, "bad");
  beep(150, 0.09, "sawtooth", 0.035, 100);
}

function submit() {
  if (state !== "playing" || locked) return;
  const normalized = normalize(exprEl.value);
  if (!normalized) {
    fail("请先写出一个算式。");
    return;
  }
  if (!/^[0-9+\-*/()]+$/.test(normalized)) {
    fail("只能使用数字、+ − × ÷ 和括号。");
    return;
  }

  const tokens = normalized.match(/\d+/g) || [];
  if (tokens.some((token) => token.length > 1 && token[0] === "0")) {
    fail("不能拼接数字。");
    return;
  }
  const usedNumbers = tokens.map(Number).sort((a, b) => a - b);
  const targetNumbers = nums.slice().sort((a, b) => a - b);
  if (
    usedNumbers.length !== 4 ||
    usedNumbers.some((value, index) => value !== targetNumbers[index])
  ) {
    fail("必须把给出的四个数字各用一次，不能拼接数字。");
    return;
  }

  let value;
  try {
    value = evaluateExpression(normalized);
  } catch (error) {
    fail("算式写错了：括号或运算符位置不对。");
    return;
  }
  if (!Number.isFinite(value)) {
    fail("除数不能为 0。");
    return;
  }
  if (Math.abs(value - 24) > 1e-6) {
    fail(`结果是 ${formatNumber(value)}，不是 24。`);
    return;
  }

  locked = true;
  solved += 1;
  if (hinted) {
    streak = 0;
  } else {
    streak += 1;
  }
  if (streak > best) {
    best = streak;
    localStorage.setItem(BEST_KEY, String(best));
  }
  updateHud();
  setFeedback(`答对了！${pretty(normalized)} = 24`, "ok");
  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.13, "triangle", 0.04), index * 90);
  });

  nextTimer = setTimeout(() => {
    if (state === "playing") newPuzzle(false);
  }, 950);
}

function hint() {
  if (state !== "playing" || locked) return;
  setFeedback(`参考答案：${pretty(solutionExpr)} = 24`, "hint");
  hinted = true;
  streak = 0;
  updateHud();
  beep(600, 0.06, "sine", 0.03);
}

function skip() {
  if (state !== "playing" || locked) return;
  streak = 0;
  updateHud();
  newPuzzle(false);
  beep(360, 0.06, "triangle", 0.03, 460);
}

/* ---------- 事件 ---------- */
keypadEl.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.insert) insertText(button.dataset.insert);
});

document.querySelector("#backspace").addEventListener("click", backspace);
document.querySelector("#clear").addEventListener("click", clearInput);
document.querySelector("#submit").addEventListener("click", submit);

exprEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    submit();
  }
});

exprEl.addEventListener("input", () => {
  if (feedbackEl.className !== "feedback") defaultFeedback();
});

startButton.addEventListener("click", () => {
  if (state !== "ready") return;
  state = "playing";
  overlay.hidden = true;
  defaultFeedback();
});

restartButton.addEventListener("click", () => {
  solved = 0;
  streak = 0;
  state = "playing";
  overlay.hidden = true;
  updateHud();
  newPuzzle(true);
});

hintButton.addEventListener("click", hint);
skipButton.addEventListener("click", skip);

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

levelButtons.forEach((button) => {
  button.addEventListener("click", () => {
    difficulty = button.dataset.level;
    levelButtons.forEach((item) => item.classList.toggle("active", item === button));
    newPuzzle(true);
    beep(520, 0.05, "triangle", 0.03);
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (document.activeElement === exprEl) return;
  if (key === "h") {
    event.preventDefault();
    hint();
    return;
  }
  if (key === "n") {
    event.preventDefault();
    skip();
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    submit();
    return;
  }
  if (event.key === " " && state === "ready") {
    event.preventDefault();
    startButton.click();
  }
});

newPuzzle(true);
updateHud();
