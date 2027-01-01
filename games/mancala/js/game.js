const boardEl = document.querySelector("#board");
const hintText = document.querySelector("#hint-text");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const soundButton = document.querySelector("#sound");
const turnDot = document.querySelector("#turn-dot");
const turnText = document.querySelector("#turn-text");
const moveNo = document.querySelector("#move-no");
const storeP1El = document.querySelector("#store-p1");
const storeP2El = document.querySelector("#store-p2");
const storeP2Label = document.querySelector("#store-p2-label");
const modeButtons = document.querySelectorAll("#mode-picker .difficulty-button");

const PLAYER_STORE = 6;
const OPP_STORE = 13;
const TOTAL_PITS = 14;
const INSTRUCTIONS =
  "双方轮流动自己一侧的六个坑。选一个坑抓起全部石子，按逆时针方向依次放进后面的坑和仓库，经过对手仓库时要跳过。最后一颗落进自己仓库可以再走一步；落进自己一侧的空坑时，可以同时拿走对面坑里的石子。一方六个坑都空时游戏结束，仓库石子多者获胜。";
const DEFAULT_HINT = "选择自己一侧有石子的坑，逆时针播种。";

let pits = new Array(TOTAL_PITS).fill(0);
let turn = 1;
let mode = "ai";
let state = "ready";
let moves = 0;
let lastPit = -1;
let soundOn = true;
let aiTimer = null;
let aiToken = 0;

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

function chime() {
  [523, 659, 784].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.05), index * 95);
  });
}

/* ---------- 规则 ---------- */
function ownPit(player, index) {
  if (player === 1) return index >= 0 && index <= 5;
  return index >= 7 && index <= 12;
}

function ownStore(player) {
  return player === 1 ? PLAYER_STORE : OPP_STORE;
}

function oppStore(player) {
  return player === 1 ? OPP_STORE : PLAYER_STORE;
}

function pitOwner(index) {
  if (index >= 0 && index <= 5) return 1;
  if (index >= 7 && index <= 12) return 2;
  return 0;
}

function initialPits() {
  const next = new Array(TOTAL_PITS).fill(0);
  for (let i = 0; i <= 5; i += 1) next[i] = 4;
  for (let i = 7; i <= 12; i += 1) next[i] = 4;
  return next;
}

// 纯函数：按播棋规则模拟一次播种（不修改传入的数组）
function simulateMove(source, player, pitIndex) {
  if (!ownPit(player, pitIndex) || source[pitIndex] <= 0) {
    return { ok: false };
  }
  const result = source.slice();
  let stones = result[pitIndex];
  result[pitIndex] = 0;
  const own = ownStore(player);
  const opp = oppStore(player);
  let index = pitIndex;
  let last = pitIndex;

  while (stones > 0) {
    index = (index + 1) % TOTAL_PITS;
    if (index === opp) continue;
    result[index] += 1;
    stones -= 1;
    last = index;
  }

  let captured = 0;
  // 最后一颗落进自己一侧原本为空的坑：连同对面坑一起收进自己仓库
  if (last !== own && ownPit(player, last) && result[last] === 1) {
    const opposite = 12 - last;
    const gain = result[last] + result[opposite];
    if (gain > 0) {
      result[own] += gain;
      result[last] = 0;
      result[opposite] = 0;
      captured = gain;
    }
  }

  return {
    ok: true,
    pits: result,
    last,
    captured,
    extra: last === own,
  };
}

function finishIfEnd(target) {
  const p1Empty = [0, 1, 2, 3, 4, 5].every((i) => target[i] === 0);
  const p2Empty = [7, 8, 9, 10, 11, 12].every((i) => target[i] === 0);
  if (!p1Empty && !p2Empty) return false;
  if (p1Empty && !p2Empty) {
    for (let i = 7; i <= 12; i += 1) {
      target[OPP_STORE] += target[i];
      target[i] = 0;
    }
  }
  if (p2Empty && !p1Empty) {
    for (let i = 0; i <= 5; i += 1) {
      target[PLAYER_STORE] += target[i];
      target[i] = 0;
    }
  }
  return true;
}

/* ---------- 状态与流程 ---------- */
function updateHud() {
  storeP1El.textContent = pits[PLAYER_STORE];
  storeP2El.textContent = pits[OPP_STORE];
  storeP2Label.textContent = mode === "ai" ? "电脑仓库" : "玩家二仓库";
  moveNo.textContent = `第 ${moves} 步`;

  turnDot.classList.toggle("p2", state === "playing" && turn === 2);
  turnDot.classList.toggle("p1", state === "playing" && turn === 1);
  turnDot.classList.toggle("idle", state !== "playing");

  if (state === "ready") turnText.textContent = "准备开始";
  else if (state === "over") turnText.textContent = "对局结束";
  else if (turn === 1) turnText.textContent = mode === "ai" ? "轮到你" : "玩家一";
  else turnText.textContent = mode === "ai" ? "电脑思考中" : "玩家二";
}

function render() {
  const parts = [];

  const makeStore = (index, column) => {
    const isOpponent = index === OPP_STORE;
    const label = isOpponent
      ? (mode === "ai" ? "电脑" : "玩家二")
      : (mode === "ai" ? "你" : "玩家一");
    return `<div class="store ${isOpponent ? "opponent" : "player"}" style="grid-column:${column};grid-row:1 / span 2">
      <span class="store-label">${label}</span>
      <strong>${pits[index]}</strong>
    </div>`;
  };

  parts.push(makeStore(OPP_STORE, 1));

  const topOrder = [12, 11, 10, 9, 8, 7];
  topOrder.forEach((pitIndex, order) => {
    const owner = 2;
    const canClick =
      state === "playing" &&
      turn === owner &&
      (mode === "pvp" || turn === 1) &&
      pits[pitIndex] > 0;
    const label = `${mode === "ai" ? "电脑" : "玩家二"}第 ${order + 1} 坑`;
    parts.push(
      `<button class="pit opponent${lastPit === pitIndex ? " last" : ""}" type="button" data-index="${pitIndex}" style="grid-column:${order + 2};grid-row:1" ${
        canClick ? "" : "disabled"
      } aria-label="${label}，${pits[pitIndex]} 颗石子">
        <span class="pit-name">${order + 1}</span>
        <strong>${pits[pitIndex]}</strong>
      </button>`,
    );
  });

  for (let pitIndex = 0; pitIndex <= 5; pitIndex += 1) {
    const owner = 1;
    const canClick =
      state === "playing" &&
      turn === owner &&
      (mode === "pvp" || turn === 1) &&
      pits[pitIndex] > 0;
    const label = `${mode === "ai" ? "你" : "玩家一"}第 ${pitIndex + 1} 坑`;
    parts.push(
      `<button class="pit player${lastPit === pitIndex ? " last" : ""}" type="button" data-index="${pitIndex}" style="grid-column:${pitIndex + 2};grid-row:2" ${
        canClick ? "" : "disabled"
      } aria-label="${label}，${pits[pitIndex]} 颗石子">
        <span class="pit-name">${pitIndex + 1}</span>
        <strong>${pits[pitIndex]}</strong>
      </button>`,
    );
  }

  parts.push(makeStore(PLAYER_STORE, 8));
  boardEl.innerHTML = parts.join("");
  updateHud();
}

function clearAI() {
  aiToken += 1;
  clearTimeout(aiTimer);
  aiTimer = null;
}

function scheduleAI(delay = 520) {
  clearTimeout(aiTimer);
  const token = ++aiToken;
  aiTimer = setTimeout(() => {
    if (token !== aiToken) return;
    if (state === "playing" && turn === 2 && mode === "ai") aiMove();
  }, delay);
}

function endGame() {
  state = "over";
  turn = 0;
  clearAI();
  const p1Name = mode === "ai" ? "你" : "玩家一";
  const p2Name = mode === "ai" ? "电脑" : "玩家二";
  const p1 = pits[PLAYER_STORE];
  const p2 = pits[OPP_STORE];
  let title;
  if (p1 > p2) title = mode === "ai" ? "你赢了！" : "玩家一获胜！";
  else if (p1 < p2) title = mode === "ai" ? "电脑赢了" : "玩家二获胜！";
  else title = "平局！";
  overlayTitle.textContent = title;
  overlayCopy.textContent = `${p1Name} ${p1} : ${p2} ${p2Name}\n共 ${moves} 步，仓库石子多者获胜。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  if (p1 >= p2) chime();
  else {
    beep(240, 0.16, "sawtooth", 0.04, 100);
    setTimeout(() => beep(180, 0.2, "sawtooth", 0.04, 80), 110);
  }
  render();
}

function applyMove(player, pitIndex) {
  if (state !== "playing" || turn !== player) return { ok: false };
  const result = simulateMove(pits, player, pitIndex);
  if (!result.ok) return { ok: false };
  pits = result.pits;
  moves += 1;
  lastPit = result.last;

  beep(420 + Math.min(5, result.captured) * 45, 0.055, "triangle", 0.035);
  if (result.extra) {
    setHint(player === 1 ? "最后一颗落进自己的仓库，继续落子！" : "电脑落进仓库，继续落子。");
  } else if (result.captured > 0) {
    setHint(`${player === 1 ? "你" : (mode === "ai" ? "电脑" : "玩家二")}吃掉了 ${result.captured} 颗石子！`);
  } else {
    setHint(player === 1 ? "轮到对手了。" : (mode === "ai" ? "轮到你了。" : "轮到玩家一了。"));
  }

  const ended = finishIfEnd(pits);
  if (ended) {
    endGame();
    return { ...result, ended: true };
  }

  if (!result.extra) turn = 3 - player;
  render();
  if (mode === "ai" && turn === 2) scheduleAI();
  return { ...result, ended: false };
}

function chooseAIMove() {
  let best = null;
  let bestScore = -Infinity;
  for (let pitIndex = 7; pitIndex <= 12; pitIndex += 1) {
    if (pits[pitIndex] <= 0) continue;
    const result = simulateMove(pits, 2, pitIndex);
    if (!result.ok) continue;
    const test = result.pits.slice();
    const ended = finishIfEnd(test);
    let value = (test[OPP_STORE] - pits[OPP_STORE]) * 3 - (test[PLAYER_STORE] - pits[PLAYER_STORE]) * 2;
    if (result.extra) value += 7;
    if (result.captured > 0) value += result.captured * 1.5;
    // 估算玩家下一步能获得的最大收益，尽量不把好机会留给对方
    if (!ended) {
      let danger = 0;
      for (let p = 0; p <= 5; p += 1) {
        if (test[p] <= 0) continue;
        const reply = simulateMove(test, 1, p);
        if (!reply.ok) continue;
        let replyScore = reply.captured * 1.5 + (reply.extra ? 4 : 0);
        if (finishIfEnd(reply.pits.slice())) {
          replyScore += reply.pits[PLAYER_STORE] >= reply.pits[OPP_STORE] ? 100 : -100;
        }
        danger = Math.max(danger, replyScore);
      }
      value -= danger * 1.6;
    }
    if (ended) value += test[OPP_STORE] > test[PLAYER_STORE] ? 500 : -500;
    if (value > bestScore) {
      bestScore = value;
      best = pitIndex;
    }
  }
  return best;
}

function aiMove() {
  if (state !== "playing" || turn !== 2 || mode !== "ai") return;
  const pitIndex = chooseAIMove();
  if (pitIndex == null) return;
  applyMove(2, pitIndex);
}

function setHint(text, warn = false) {
  hintText.textContent = text;
  hintText.classList.toggle("warn", warn);
}

function newGame(autoStart = true) {
  clearAI();
  pits = initialPits();
  turn = 1;
  moves = 0;
  lastPit = -1;
  state = autoStart ? "playing" : "ready";
  setHint(DEFAULT_HINT);
  overlayTitle.textContent = "播棋";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

boardEl.addEventListener("click", (event) => {
  const button = event.target.closest(".pit");
  if (!button || button.disabled) return;
  const pitIndex = Number(button.dataset.index);
  const owner = pitOwner(pitIndex);
  if (owner === 0) return;
  applyMove(owner, pitIndex);
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    modeButtons.forEach((item) => item.classList.toggle("active", item === button));
    newGame(true);
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && state === "ready") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
