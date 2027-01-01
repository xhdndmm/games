const boardEl = document.querySelector("#board");
const pegsEls = [...document.querySelectorAll(".peg")];
const movesEl = document.querySelector("#moves");
const minMovesEl = document.querySelector("#min-moves");
const bestEl = document.querySelector("#best");
const hintText = document.querySelector("#hint-text");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const hintButton = document.querySelector("#hint");
const undoButton = document.querySelector("#undo");
const soundButton = document.querySelector("#sound");
const diskButtons = document.querySelectorAll("#disk-picker .difficulty-button");

const DEFAULT_HINT = "把整叠盘子从 A 柱移到 C 柱。";

let n = 4;
let pegs = [[4, 3, 2, 1], [], []];
let moves = 0;
let selectedPeg = null;
let state = "ready";
let history = [];
let soundOn = true;
let hintMove = null;
let hintTimer = null;
let warnTimer = null;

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
function bestKey() {
  return `playground-hanoi-best-${n}`;
}

function readBest() {
  const value = Number(localStorage.getItem(bestKey()));
  return value > 0 ? value : 0;
}

function updateBest() {
  const best = readBest();
  bestEl.textContent = best ? best : "--";
}

function topDisk(peg) {
  return pegs[peg].length ? pegs[peg][pegs[peg].length - 1] : 0;
}

function canMove(from, to) {
  if (from === to || !pegs[from].length) return false;
  const moving = topDisk(from);
  const target = topDisk(to);
  return target === 0 || moving < target;
}

function moveDisk(from, to, record = true) {
  if (state !== "playing") return false;
  if (!canMove(from, to)) {
    rejectMove(to);
    return false;
  }
  if (record) history.push(pegs.map((peg) => peg.slice()));
  const disk = pegs[from].pop();
  pegs[to].push(disk);
  moves += 1;
  selectedPeg = null;
  hintMove = null;
  clearHintHighlight();
  setMessage(`把盘子 ${disk} 从 ${"ABC"[from]} 移到了 ${"ABC"[to]}。`);
  beep(360 + disk * 55, 0.06, "square", 0.03);
  render();
  if (pegs[2].length === n) win();
  return true;
}

function selectPeg(index) {
  if (state !== "playing") return;
  clearWarn();
  if (selectedPeg === null) {
    if (!pegs[index].length) {
      rejectMove(index, "这根柱子上没有盘子。");
      return;
    }
    selectedPeg = index;
    hintMove = null;
    clearHintHighlight();
    setMessage(`拿起了 ${"ABC"[index]} 柱最上面的盘子 ${topDisk(index)}，再选一根柱子放下。`);
    beep(520, 0.04, "triangle", 0.03);
    render();
    return;
  }
  if (selectedPeg === index) {
    selectedPeg = null;
    setMessage(DEFAULT_HINT);
    render();
    return;
  }
  const from = selectedPeg;
  if (!moveDisk(from, index)) {
    // 非法移动时保留原来的选择，方便重新点另一根柱子
    render();
  }
}

function undo() {
  if (state !== "playing" || !history.length) return;
  pegs = history.pop();
  moves = Math.max(0, moves - 1);
  selectedPeg = null;
  hintMove = null;
  clearHintHighlight();
  clearWarn();
  setMessage("已经撤销上一步。");
  beep(300, 0.05, "triangle", 0.03);
  render();
}

function encodeState(stacks) {
  const pos = new Array(n).fill(0);
  for (let p = 0; p < 3; p += 1) {
    for (const disk of stacks[p]) pos[disk - 1] = p;
  }
  return pos.join("");
}

// 用 BFS 在 3ⁿ 个局面中找最优解，返回当前位置的下一步
function optimalNextMove() {
  const startKey = encodeState(pegs);
  const goalKey = "2".repeat(n);
  if (startKey === goalKey) return null;

  const queue = [{ stacks: pegs.map((peg) => peg.slice()), first: null }];
  const seen = new Set([startKey]);
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    const stacks = current.stacks;
    for (let from = 0; from < 3; from += 1) {
      if (!stacks[from].length) continue;
      const disk = stacks[from][stacks[from].length - 1];
      for (let to = 0; to < 3; to += 1) {
        if (to === from) continue;
        const target = stacks[to][stacks[to].length - 1];
        if (target && target < disk) continue;
        const next = stacks.map((peg) => peg.slice());
        next[from].pop();
        next[to].push(disk);
        const key = encodeState(next);
        if (seen.has(key)) continue;
        const first = current.first || { from, to };
        if (key === goalKey) return first;
        seen.add(key);
        queue.push({ stacks: next, first });
      }
    }
  }
  return null;
}

function hint() {
  if (state !== "playing") return;
  clearWarn();
  const move = optimalNextMove();
  if (!move) return;
  hintMove = move;
  selectedPeg = null;
  setMessage(`提示：把 ${"ABC"[move.from]} 柱最上面的盘子移到 ${"ABC"[move.to]} 柱。`);
  beep(880, 0.08, "triangle", 0.035);
  render();
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hintMove = null;
    clearHintHighlight();
  }, 2200);
}

function clearHintHighlight() {
  clearTimeout(hintTimer);
  pegsEls.forEach((peg) => peg.classList.remove("hint"));
}

function clearWarn() {
  clearTimeout(warnTimer);
  pegsEls.forEach((peg) => peg.classList.remove("invalid"));
  hintText.classList.remove("warn");
}

function rejectMove(pegIndex, message = "大盘不能放在小盘上面，换一根柱子试试。") {
  clearWarn();
  setMessage(message, true);
  beep(170, 0.12, "sawtooth", 0.04, 120);
  const target = pegsEls[pegIndex];
  if (target) {
    target.classList.remove("invalid");
    void target.offsetWidth;
    target.classList.add("invalid");
    warnTimer = setTimeout(() => target.classList.remove("invalid"), 340);
  }
}

function setMessage(text, warn = false) {
  hintText.textContent = text;
  hintText.classList.toggle("warn", warn);
}

function win() {
  state = "over";
  selectedPeg = null;
  clearHintHighlight();
  clearWarn();
  const minimum = 2 ** n - 1;
  const best = readBest();
  const isNewBest = !best || moves < best;
  if (isNewBest) localStorage.setItem(bestKey(), String(moves));
  updateBest();
  overlayTitle.textContent = "完成！";
  overlayCopy.textContent = isNewBest
    ? `用了 ${moves} 步完成 ${n} 个盘子，刷新了最佳纪录（理论最少 ${minimum} 步）。`
    : `用了 ${moves} 步完成 ${n} 个盘子（理论最少 ${minimum} 步，最佳 ${readBest()} 步）。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  setMessage(`完成！用了 ${moves} 步。`);
  chime();
  render();
}

function newGame(autoStart = true) {
  clearHintHighlight();
  clearWarn();
  pegs = [[], [], []];
  for (let disk = n; disk >= 1; disk -= 1) pegs[0].push(disk);
  moves = 0;
  selectedPeg = null;
  history = [];
  hintMove = null;
  state = autoStart ? "playing" : "ready";
  setMessage(DEFAULT_HINT);
  overlayTitle.textContent = "汉诺塔";
  overlayCopy.textContent =
    "一次只能移动一个盘子，且只能移动柱子最上面的盘子；大盘不能放在小盘上面。先点击一根柱子拿起顶盘，再点击另一根柱子放下，把整叠盘子移到最右边的 C 柱即获胜。";
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

function render() {
  movesEl.textContent = moves;
  minMovesEl.textContent = 2 ** n - 1;
  updateBest();

  const stepWidth = n > 1 ? 50 / (n - 1) : 0;
  pegsEls.forEach((pegEl, pegIndex) => {
    const floor = pegEl.querySelector(".stack");
    floor.innerHTML = pegs[pegIndex]
      .map((disk) => {
        const width = Math.round(42 + (disk - 1) * stepWidth);
        return `<span class="disk d${disk}" style="--w:${width}%">${disk}</span>`;
      })
      .join("");
    pegEl.classList.toggle("selected", selectedPeg === pegIndex);
    pegEl.classList.toggle("hint", !!hintMove && (hintMove.from === pegIndex || hintMove.to === pegIndex));
    pegEl.setAttribute("aria-pressed", String(selectedPeg === pegIndex));
  });

  boardEl.dataset.won = String(state === "over");
  undoButton.disabled = state !== "playing" || !history.length;
}

pegsEls.forEach((pegEl) => {
  pegEl.addEventListener("click", () => selectPeg(Number(pegEl.dataset.peg)));
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
hintButton.addEventListener("click", hint);
undoButton.addEventListener("click", undo);

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

diskButtons.forEach((button) => {
  button.addEventListener("click", () => {
    n = Number(button.dataset.disks);
    diskButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "u") {
    event.preventDefault();
    undo();
    return;
  }
  if (key === "h") {
    event.preventDefault();
    hint();
    return;
  }
  const map = { "1": 0, "2": 1, "3": 2, a: 0, s: 1, d: 2 };
  if (key in map) {
    event.preventDefault();
    if (state === "playing") selectPeg(map[key]);
  } else if (event.key === "Enter" && state === "ready") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
