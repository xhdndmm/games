const enemyBoardEl = document.querySelector("#enemy-board");
const playerBoardEl = document.querySelector("#player-board");
const hintText = document.querySelector("#hint-text");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const startButton = document.querySelector("#start");
const restartButton = document.querySelector("#restart");
const redeployButton = document.querySelector("#redeploy");
const soundButton = document.querySelector("#sound");
const turnDot = document.querySelector("#turn-dot");
const turnText = document.querySelector("#turn-text");
const moveNo = document.querySelector("#move-no");
const enemyLeftEl = document.querySelector("#enemy-left");
const playerLeftEl = document.querySelector("#player-left");
const shotCountEl = document.querySelector("#shot-count");

const SIZE = 10;
const CELL_COUNT = SIZE * SIZE;
const FLEET = [5, 4, 3, 3, 2];
const INSTRUCTIONS =
  "双方各有 10×10 海域和五艘战舰（长度 5、4、3、3、2）。点击敌方海域的格子开火，命中会标记为红色，击沉整艘战舰后会揭开它；随后电脑会反击一炮。率先击沉对方全部五艘战舰的一方获胜。";
const DEFAULT_HINT = "点击敌方海域开始炮击，电脑随后会反击。";
const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

let playerShips = [];
let enemyShips = [];
let playerShots = new Uint8Array(CELL_COUNT); // 电脑对玩家的炮击结果：0 未打，1 未中，2 命中，3 击沉
let enemyShots = new Uint8Array(CELL_COUNT); // 玩家对电脑的炮击结果
let state = "ready";
let turn = 1;
let totalPlayerShots = 0;
let totalAIShots = 0;
let playerHits = 0;
let aiHits = 0;
let aiQueue = [];
let aiHuntIndex = 0;
let aiTimer = null;
let aiToken = 0;
let soundOn = true;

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

function chime() {
  [523, 659, 784, 1047].forEach((freq, index) => {
    setTimeout(() => beep(freq, 0.15, "triangle", 0.05), index * 95);
  });
}

/* ---------- 舰队与规则 ---------- */
function randomFleet() {
  const occupied = new Set();
  const ships = [];
  for (const size of FLEET) {
    let placed = false;
    for (let attempt = 0; attempt < 1200 && !placed; attempt += 1) {
      const horizontal = Math.random() < 0.5;
      const maxRow = horizontal ? SIZE - 1 : SIZE - size;
      const maxCol = horizontal ? SIZE - size : SIZE - 1;
      const row = Math.floor(Math.random() * (maxRow + 1));
      const col = Math.floor(Math.random() * (maxCol + 1));
      const cells = [];
      for (let k = 0; k < size; k += 1) {
        const r = row + (horizontal ? 0 : k);
        const c = col + (horizontal ? k : 0);
        cells.push(r * SIZE + c);
      }
      if (cells.some((cell) => occupied.has(cell))) continue;
      cells.forEach((cell) => occupied.add(cell));
      ships.push({ size, cells, hits: 0, sunk: false });
      placed = true;
    }
    if (!placed) return randomFleet();
  }
  return ships;
}

function shipAt(ships, index) {
  return ships.find((ship) => ship.cells.includes(index)) || null;
}

function markSunk(shots, ship) {
  ship.sunk = true;
  ship.cells.forEach((cell) => {
    shots[cell] = 3;
  });
}

function addTargets(index) {
  const row = Math.floor(index / SIZE);
  const col = index % SIZE;
  for (const [dr, dc] of DIRS) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) continue;
    const next = r * SIZE + c;
    if (playerShots[next] === 0 && !aiQueue.includes(next)) aiQueue.push(next);
  }
}

function chooseAIShot() {
  while (aiQueue.length) {
    const index = aiQueue.pop();
    if (playerShots[index] === 0) return index;
  }
  for (let step = 0; step < CELL_COUNT; step += 1) {
    const index = (aiHuntIndex + step) % CELL_COUNT;
    if (playerShots[index] === 0) {
      aiHuntIndex = (index + 1) % CELL_COUNT;
      return index;
    }
  }
  return -1;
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
    if (state === "playing" && turn === 2) aiShoot();
  }, delay);
}

function setHint(text, warn = false) {
  hintText.textContent = text;
  hintText.classList.toggle("warn", warn);
}

function updateHud() {
  enemyLeftEl.textContent = enemyShips.filter((ship) => !ship.sunk).length;
  playerLeftEl.textContent = playerShips.filter((ship) => !ship.sunk).length;
  shotCountEl.textContent = totalPlayerShots;
  moveNo.textContent = `第 ${totalPlayerShots} 发`;

  turnDot.classList.toggle("p2", state === "playing" && turn === 2);
  turnDot.classList.toggle("p1", state === "playing" && turn === 1);
  turnDot.classList.toggle("idle", state !== "playing");

  if (state === "ready") turnText.textContent = "准备开始";
  else if (state === "over") turnText.textContent = "海战结束";
  else if (turn === 1) turnText.textContent = "轮到你开火";
  else turnText.textContent = "电脑瞄准中…";
}

function renderGrid(boardEl, shots, isEnemy) {
  const cells = [];
  for (let index = 0; index < CELL_COUNT; index += 1) {
    const status = shots[index];
    const classes = ["bcell"];
    if (!isEnemy && shipAt(playerShips, index)) classes.push("ship");
    if (status === 1) classes.push("miss");
    else if (status === 2) classes.push("hit");
    else if (status === 3) classes.push("sunk");
    const disabled = isEnemy
      ? state !== "playing" || turn !== 1 || status !== 0
      : true;
    const row = Math.floor(index / SIZE);
    const col = index % SIZE;
    cells.push(
      `<button class="${classes.join(" ")}" type="button" data-index="${index}" ${
        disabled ? "disabled" : ""
      } aria-label="${isEnemy ? "敌方" : "我方"}第 ${row + 1} 行第 ${col + 1} 列"></button>`,
    );
  }
  boardEl.innerHTML = cells.join("");
}

function render() {
  renderGrid(enemyBoardEl, enemyShots, true);
  renderGrid(playerBoardEl, playerShots, false);
  updateHud();
}

function endGame(winner) {
  state = "over";
  turn = 0;
  clearAI();
  overlayTitle.textContent = winner === "player" ? "你赢了！" : "电脑获胜";
  overlayCopy.textContent =
    winner === "player"
      ? `你击沉了全部五艘敌舰，用了 ${totalPlayerShots} 发炮弹。\n电脑命中你 ${aiHits} 次，还剩 ${playerShips.filter((ship) => !ship.sunk).length} 艘战舰。`
      : `你的舰队被全部击沉，电脑用了 ${totalAIShots} 发炮弹。\n你击沉了敌方 ${enemyShips.filter((ship) => ship.sunk).length} 艘战舰。`;
  startButton.textContent = "再来一局";
  overlay.hidden = false;
  render();
  if (winner === "player") chime();
  else {
    beep(220, 0.18, "sawtooth", 0.05, 80);
    setTimeout(() => beep(150, 0.24, "sawtooth", 0.045, 60), 120);
  }
}

function shootEnemy(index) {
  if (state !== "playing" || turn !== 1 || enemyShots[index] !== 0) {
    return { ok: false };
  }
  const ship = shipAt(enemyShips, index);
  enemyShots[index] = ship ? 2 : 1;
  totalPlayerShots += 1;
  if (ship) {
    playerHits += 1;
    ship.hits += 1;
    if (ship.hits === ship.cells.length) markSunk(enemyShots, ship);
  }
  const result = ship ? (ship.sunk ? "sunk" : "hit") : "miss";
  if (result === "sunk") {
    setHint("击沉一艘敌舰！");
    beep(760, 0.09, "triangle", 0.045, 1040);
  } else if (result === "hit") {
    setHint("命中敌舰！");
    beep(620, 0.06, "triangle", 0.04);
  } else {
    setHint("没有命中，轮到电脑反击。", true);
    beep(260, 0.05, "sine", 0.03);
  }

  if (enemyShips.every((item) => item.sunk)) {
    endGame("player");
    return { ok: true, result, win: true };
  }
  turn = 2;
  render();
  scheduleAI();
  return { ok: true, result, win: false };
}

function aiShoot() {
  if (state !== "playing" || turn !== 2) return { ok: false };
  clearTimeout(aiTimer);
  aiTimer = null;
  const index = chooseAIShot();
  if (index < 0) return { ok: false };
  const ship = shipAt(playerShips, index);
  playerShots[index] = ship ? 2 : 1;
  totalAIShots += 1;
  if (ship) {
    aiHits += 1;
    ship.hits += 1;
    if (ship.hits === ship.cells.length) {
      markSunk(playerShots, ship);
      aiQueue = aiQueue.filter((cell) => playerShots[cell] === 0);
    } else {
      addTargets(index);
    }
  }
  const result = ship ? (ship.sunk ? "sunk" : "hit") : "miss";
  if (result === "sunk") {
    setHint("电脑击沉了你的一艘战舰！", true);
    beep(240, 0.14, "sawtooth", 0.045, 90);
  } else if (result === "hit") {
    setHint("电脑命中了你的战舰！", true);
    beep(420, 0.07, "square", 0.035);
  } else {
    setHint("电脑没有命中，轮到你开火。");
    beep(300, 0.05, "sine", 0.03);
  }

  if (playerShips.every((item) => item.sunk)) {
    endGame("ai");
    return { ok: true, result, index, win: true };
  }
  turn = 1;
  render();
  return { ok: true, result, index, win: false };
}

function newGame(autoStart = true) {
  clearAI();
  playerShips = randomFleet();
  enemyShips = randomFleet();
  playerShots = new Uint8Array(CELL_COUNT);
  enemyShots = new Uint8Array(CELL_COUNT);
  state = autoStart ? "playing" : "ready";
  turn = 1;
  totalPlayerShots = 0;
  totalAIShots = 0;
  playerHits = 0;
  aiHits = 0;
  aiQueue = [];
  aiHuntIndex = 0;
  setHint(DEFAULT_HINT);
  overlayTitle.textContent = "海战棋";
  overlayCopy.textContent = INSTRUCTIONS;
  startButton.textContent = "开始游戏";
  overlay.hidden = autoStart;
  if (autoStart) beep(480, 0.05, "triangle", 0.03);
  render();
}

enemyBoardEl.addEventListener("click", (event) => {
  const cell = event.target.closest(".bcell");
  if (!cell || cell.disabled) return;
  shootEnemy(Number(cell.dataset.index));
});

startButton.addEventListener("click", () => newGame(true));
restartButton.addEventListener("click", () => newGame(true));
redeployButton.addEventListener("click", () => newGame(true));

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "音效：开" : "音效：关";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) beep(660, 0.06);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && state === "ready") {
    event.preventDefault();
    newGame(true);
  }
});

newGame(false);
