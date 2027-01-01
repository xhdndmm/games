const pads = [...document.querySelectorAll(".pad")];
const roundBadge = document.querySelector("#round-badge");
const scoreEl = document.querySelector("#score");
const lengthEl = document.querySelector("#length");
const bestEl = document.querySelector("#best");
const boardHint = document.querySelector("#board-hint");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const replayButton = document.querySelector("#replay");
const soundButton = document.querySelector("#sound");
const modeButtons = document.querySelectorAll(".difficulty-button");

const SPEEDS = { slow: 780, normal: 560, fast: 400 };
const FREQS = [329.63, 261.63, 392.0, 196.0];
const BEST_KEY = "playground-simon-best";

let mode = "normal";
let state = "ready"; // ready / playback / input / between / over
let sequence = [];
let inputIndex = 0;
let round = 0;
let soundOn = true;
let timers = [];
let runId = 0;

/* ---------- 音效 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.16, type = "sine", volume = 0.05) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch (error) {
    soundOn = false;
  }
}

/* ---------- 记录 ---------- */
function readBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function showBest() {
  bestEl.textContent = Number(readBests()[mode]) || 0;
}

function saveBest(value) {
  try {
    const all = readBests();
    all[mode] = Math.max(Number(all[mode]) || 0, value);
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch (error) {
    /* 隐私模式下忽略 */
  }
}

/* ---------- 状态 ---------- */
function clearTimers() {
  timers.forEach((timer) => clearTimeout(timer));
  timers = [];
}

function updateHud() {
  scoreEl.textContent = Math.max(0, round - 1);
  lengthEl.textContent = sequence.length;
  roundBadge.textContent = round ? String(round).padStart(2, "0") : "--";
}

function setHint(text) {
  boardHint.textContent = text;
}

function flash(index, duration) {
  const pad = pads.find((item) => Number(item.dataset.pad) === index);
  if (!pad) return;
  pad.classList.add("lit");
  beep(FREQS[index], Math.min(0.3, duration / 1000));
  timers.push(
    setTimeout(() => {
      pad.classList.remove("lit");
    }, Math.max(90, duration * 0.62)),
  );
}

/* ---------- 游戏流程 ---------- */
function start() {
  clearTimers();
  runId += 1;
  sequence = [];
  inputIndex = 0;
  round = 0;
  state = "ready";
  overlay.hidden = true;
  replayButton.disabled = true;
  pads.forEach((pad) => pad.classList.remove("lit"));
  updateHud();
  showBest();
  nextRound();
}

function nextRound() {
  round += 1;
  sequence.push(Math.floor(Math.random() * 4));
  inputIndex = 0;
  updateHud();
  playback();
}

function playback() {
  state = "playback";
  replayButton.disabled = true;
  setHint("看好了…");
  const interval = SPEEDS[mode];
  const id = runId;

  sequence.forEach((padIndex, step) => {
    timers.push(
      setTimeout(
        () => {
          if (id !== runId || state !== "playback") return;
          flash(padIndex, interval);
        },
        420 + step * interval,
      ),
    );
  });

  timers.push(
    setTimeout(
      () => {
        if (id !== runId || state !== "playback") return;
        state = "input";
        replayButton.disabled = false;
        setHint("轮到你了 · 按顺序点回去");
      },
      420 + sequence.length * interval,
    ),
  );
}

function press(index) {
  if (state !== "input") return;

  const id = runId;
  pads.forEach((pad) => pad.classList.remove("lit"));
  flash(index, 240);

  if (sequence[inputIndex] === index) {
    inputIndex += 1;
    if (inputIndex >= sequence.length) {
      state = "between";
      replayButton.disabled = true;
      setHint("很好！准备下一关…");
      timers.push(
        setTimeout(() => {
          if (id === runId && state === "between") nextRound();
        }, 700),
      );
    }
    return;
  }

  gameOver();
}

function gameOver() {
  state = "over";
  replayButton.disabled = true;
  clearTimers();
  pads.forEach((pad) => pad.classList.remove("lit"));
  beep(150, 0.35, "sawtooth", 0.07, 60);
  const completed = Math.max(0, round - 1);
  const isNewBest = completed > (Number(readBests()[mode]) || 0);
  saveBest(completed);
  showBest();
  setHint("按错了，再来一局？");
  overlayTitle.textContent = `记住了 ${completed} 关`;
  overlayCopy.textContent = isNewBest
    ? `新纪录！你复现了 ${sequence.length - 1} 步的灯序。\n最佳记录 ${Number(readBests()[mode]) || 0} 关。`
    : `你复现了 ${sequence.length - 1} 步的灯序。\n最佳记录 ${Number(readBests()[mode]) || 0} 关。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  updateHud();
}

/* ---------- 事件 ---------- */
pads.forEach((pad) => {
  pad.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    press(Number(pad.dataset.pad));
  });
});

startButton.addEventListener("click", start);
restartButton.addEventListener("click", start);

replayButton.addEventListener("click", () => {
  if (state !== "input") return;
  inputIndex = 0;
  playback();
});

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.08);
});

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    modeButtons.forEach((item) => item.classList.toggle("active", item === button));
    clearTimers();
    runId += 1;
    state = "ready";
    sequence = [];
    round = 0;
    inputIndex = 0;
    pads.forEach((pad) => pad.classList.remove("lit"));
    replayButton.disabled = true;
    updateHud();
    showBest();
    overlayTitle.textContent = "记忆灯序";
    overlayCopy.textContent = "四盏灯会依次亮起。看清顺序，再按同样的顺序点回去，每一关会多亮一盏。";
    startButton.textContent = "开始游戏";
    overlay.hidden = false;
    setHint("记住亮灯顺序，再按回去。");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === " ") {
    event.preventDefault();
    if (state !== "input" && state !== "playback" && state !== "between") start();
    return;
  }
  if (!/^[1-4]$/.test(event.key)) return;
  event.preventDefault();
  press(Number(event.key) - 1);
});

showBest();
updateHud();
