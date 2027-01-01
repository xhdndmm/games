const boardEl = document.querySelector("#board");
const movesEl = document.querySelector("#moves");
const remainingEl = document.querySelector("#remaining");
const bestEl = document.querySelector("#best");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const restartButton = document.querySelector("#restart");
const nextButton = document.querySelector("#next");
const hintButton = document.querySelector("#hint");
const soundButton = document.querySelector("#sound");
const sizeButtons = document.querySelectorAll(".difficulty-button");

let size = 5;
let cells = [];
let lights = new Uint8Array(25);
let solution = new Uint8Array(25);
let moves = 0;
let locked = false;
let soundOn = true;
let hintTimer = null;

/* ---------- 音效：Web Audio 现场合成，不依赖音频文件 ---------- */
let audioCtx = null;

function beep(freq, duration = 0.08, type = "sine", volume = 0.05) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (error) {
    soundOn = false;
  }
}

function chime() {
  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.18, "triangle", 0.06), index * 100);
  });
}

/* ---------- 游戏逻辑 ---------- */
function around(index) {
  const row = Math.floor(index / size);
  const col = index % size;
  const result = [index];
  if (row > 0) result.push(index - size);
  if (row < size - 1) result.push(index + size);
  if (col > 0) result.push(index - 1);
  if (col < size - 1) result.push(index + 1);
  return result;
}

function bestKey() {
  return `playground-lightsout-best-${size}`;
}

function readBest() {
  const value = Number(localStorage.getItem(bestKey()));
  return value > 0 ? value : 0;
}

function showBest() {
  const best = readBest();
  bestEl.textContent = best ? best : "--";
}

function remainingCount() {
  let count = 0;
  for (let i = 0; i < lights.length; i += 1) count += lights[i];
  return count;
}

function buildBoard() {
  boardEl.style.setProperty("--n", size);
  boardEl.innerHTML = "";
  cells = [];
  for (let i = 0; i < size * size; i += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cell";
    button.setAttribute("role", "gridcell");
    button.setAttribute("aria-label", `第 ${Math.floor(i / size) + 1} 行第 ${(i % size) + 1} 列`);
    button.addEventListener("click", () => press(i));
    boardEl.appendChild(button);
    cells.push(button);
  }
}

function draw() {
  for (let i = 0; i < lights.length; i += 1) {
    cells[i].classList.toggle("on", lights[i] === 1);
  }
  movesEl.textContent = moves;
  remainingEl.textContent = remainingCount();
}

function toggleCell(index) {
  around(index).forEach((i) => {
    lights[i] ^= 1;
  });
}

function press(index) {
  if (locked) return;
  toggleCell(index);
  solution[index] ^= 1;
  moves += 1;
  draw();
  beep(lights[index] ? 620 : 300, 0.05, "square", 0.035);
  if (remainingCount() === 0) win();
}

function win() {
  locked = true;
  boardEl.dataset.won = "true";
  const best = readBest();
  const isNewBest = !best || moves < best;
  if (isNewBest) localStorage.setItem(bestKey(), String(moves));
  showBest();
  overlayTitle.textContent = "全部熄灭！";
  overlayCopy.textContent = isNewBest
    ? `用了 ${moves} 步，刷新了 ${size}×${size} 的最佳纪录。`
    : `用了 ${moves} 步，${size}×${size} 的最佳纪录是 ${readBest()} 步。`;
  overlay.hidden = false;
  chime();
}

function clearHintHighlight() {
  clearTimeout(hintTimer);
  hintTimer = null;
  cells.forEach((cell) => cell.classList.remove("hint"));
}

function newGame() {
  clearHintHighlight();
  locked = false;
  overlay.hidden = true;
  boardEl.dataset.won = "false";
  moves = 0;
  lights = new Uint8Array(size * size);
  solution = new Uint8Array(size * size);

  // 从全灭状态倒着乱按，生成的局面一定可解
  do {
    lights.fill(0);
    solution.fill(0);
    const presses = size * 2 + Math.floor(Math.random() * size);
    for (let k = 0; k < presses; k += 1) {
      const index = Math.floor(Math.random() * lights.length);
      toggleCell(index);
      solution[index] ^= 1;
    }
  } while (remainingCount() === 0);

  draw();
  showBest();
}

function hint() {
  if (locked) return;
  clearHintHighlight();
  for (let i = 0; i < solution.length; i += 1) {
    if (solution[i] === 1) {
      cells[i].classList.add("hint");
      hintTimer = setTimeout(() => {
        cells[i].classList.remove("hint");
        hintTimer = null;
      }, 1900);
      beep(880, 0.09, "triangle", 0.04);
      return;
    }
  }
}

restartButton.addEventListener("click", newGame);
nextButton.addEventListener("click", newGame);
hintButton.addEventListener("click", hint);

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.07);
});

sizeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    size = Number(button.dataset.size);
    sizeButtons.forEach((item) => item.classList.toggle("active", item === button));
    buildBoard();
    newGame();
  });
});

buildBoard();
newGame();
