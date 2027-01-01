//游戏列表库，请在添加/更新游戏时适当修改这里以及readme文件
const games = [
  {
    title: "俄罗斯方块",
    englishTitle: "TETRIS",
    category: "街机",
    tags: ["街机", "经典"],
    description: "7-bag 随机、SRS 踢墙、暂存与幽灵方块，经典消行玩法。",
    icon: "▦",
    path: "games/tetris/index.html",
    available: true,
  },
  {
    title: "五子棋",
    englishTitle: "GOMOKU",
    category: "棋类",
    tags: ["棋类", "对战"],
    description: "无禁手自由规则，横竖斜连成五子及以上即胜，三分钟学会。",
    icon: "◉",
    path: "games/gomoku/index.html",
    available: true,
  },
  {
    title: "贪吃蛇",
    englishTitle: "SNAKE",
    category: "益智",
    tags: ["益智", "反应"],
    description: "吃掉每一个方块，别撞到自己。",
    icon: "⌁",
    path: "games/snake/index.html",
    available: true,
  },
  {
    title: "打飞机",
    englishTitle: "PLANE",
    category: "街机",
    tags: ["街机", "射击"],
    description: "吃道具把火力刷到 10 级、导弹齐射，30 秒后小心敌机还击。",
    icon: "✈",
    path: "games/plane/index.html",
    available: true,
  },
  {
    title: "2048",
    englishTitle: "2048",
    category: "益智",
    tags: ["益智", "数字"],
    description: "滑动、合并，把相同的数字叠成 2048。",
    icon: "⊞",
    path: "games/2048/index.html",
    available: true,
  },
  {
    title: "打砖块",
    englishTitle: "BREAKOUT",
    category: "街机",
    tags: ["街机", "反应"],
    description: "控制挡板接住小球，一块一块敲掉整面砖墙。",
    icon: "▤",
    path: "games/breakout/index.html",
    available: true,
  },
  {
    title: "扫雷",
    englishTitle: "MINESWEEPER",
    category: "益智",
    tags: ["益智", "推理"],
    description: "根据数字推断地雷位置，安全翻开每一格。",
    icon: "✹",
    path: "games/minesweeper/index.html",
    available: true,
  },
  {
    title: "记忆翻牌",
    englishTitle: "MEMORY",
    category: "益智",
    tags: ["益智", "记忆"],
    description: "记住每张牌的位置，用最少的步数完成配对。",
    icon: "◫",
    path: "games/memory/index.html",
    available: true,
  },
  {
    title: "打地鼠",
    englishTitle: "WHACK",
    category: "街机",
    tags: ["街机", "反应"],
    description: "盯紧洞口，连击加分，小心别敲到炸弹。",
    icon: "◍",
    path: "games/whack/index.html",
    available: true,
  },
  {
    title: "推箱子",
    englishTitle: "SOKOBAN",
    category: "益智",
    tags: ["益智", "推理"],
    description: "只能推不能拉，把箱子送到目标点上，共十个关卡。",
    icon: "▧",
    path: "games/sokoban/index.html",
    available: true,
  },
  {
    title: "点灯",
    englishTitle: "LIGHTS OUT",
    category: "益智",
    tags: ["益智", "逻辑"],
    description: "按下一格会翻转相邻的灯，把所有灯都熄灭。",
    icon: "☀",
    path: "games/lights-out/index.html",
    available: true,
  },
  {
    title: "打字雨",
    englishTitle: "TYPING",
    category: "街机",
    tags: ["街机", "反应"],
    description: "单词从天上落下，敲出它们，别让它们掉到地面。",
    icon: "⌨",
    path: "games/typing/index.html",
    available: true,
  },
  {
    title: "记忆灯序",
    englishTitle: "SIMON",
    category: "益智",
    tags: ["益智", "记忆"],
    description: "看清四盏灯的亮起顺序，再按回去，每关多亮一盏。",
    icon: "◐",
    path: "games/simon/index.html",
    available: true,
  },
  {
    title: "弹球对战",
    englishTitle: "PONG",
    category: "街机",
    tags: ["街机", "对战"],
    description: "上下移动挡板，和电脑打一场先到 11 分且领先 2 分的乒乓对决。",
    icon: "⊙",
    path: "games/pong/index.html",
    available: true,
  },
  {
    title: "数字华容道",
    englishTitle: "SLIDE",
    category: "益智",
    tags: ["益智", "推理"],
    description: "滑动相邻的方块，把数字按顺序排好，3×3 到 5×5。",
    icon: "▩",
    path: "games/slide/index.html",
    available: true,
  },
  {
    title: "别踩白块",
    englishTitle: "TILES",
    category: "街机",
    tags: ["街机", "反应"],
    description: "黑色方块不断落下，点到空白处就结束了。",
    icon: "▮",
    path: "games/tiles/index.html",
    available: true,
  },
  {
    title: "围棋",
    englishTitle: "GO",
    category: "棋类",
    tags: ["棋类", "策略", "经典"],
    description: "中国规则数子法，黑贴 7.5 目；气尽提子、禁全同，支持 9/13/19 路与数子。",
    icon: "◎",
    path: "games/go/index.html",
    available: true,
  },
  {
    title: "数独",
    englishTitle: "SUDOKU",
    category: "益智",
    tags: ["益智", "逻辑"],
    description: "九行九列九宫，1 到 9 各一次，每局唯一解，还有笔记和提示。",
    icon: "▥",
    path: "games/sudoku/index.html",
    available: true,
  },
  {
    title: "连连看",
    englishTitle: "LINK",
    category: "益智",
    tags: ["益智", "反应"],
    description: "找出两个相同图案，连线拐弯不超过两次就能消除。",
    icon: "◈",
    path: "games/link/index.html",
    available: true,
  },
  {
    title: "纸牌接龙",
    englishTitle: "SOLITAIRE",
    category: "棋牌",
    tags: ["棋牌", "策略", "经典"],
    description: "经典 Klondike 接龙，把四种花色从 A 到 K 收进收牌区。",
    icon: "♠",
    path: "games/solitaire/index.html",
    available: true,
  },
  {
    title: "24点",
    englishTitle: "MATH24",
    category: "益智",
    tags: ["益智", "数学"],
    description: "四个数字各用一次，用加减乘除和括号算出 24。",
    icon: "∑",
    path: "games/math24/index.html",
    available: true,
  },
  {
    title: "小鸟冲冲",
    englishTitle: "FLAPPY",
    category: "街机",
    tags: ["街机", "反应"],
    description: "点击拍翅穿过管道，别撞到管道和地面。",
    icon: "☁",
    path: "games/flappy/index.html",
    available: true,
  },
  {
    title: "水果合成",
    englishTitle: "FRUIT",
    category: "益智",
    tags: ["益智", "休闲", "合成"],
    description: "投放五种小水果，相同水果合成升级，从樱桃一路合成大西瓜。",
    icon: "✿",
    path: "games/fruit/index.html",
    available: true,
  },
  {
    title: "黑白棋",
    englishTitle: "REVERSI",
    category: "棋类",
    tags: ["棋类", "策略"],
    description: "夹住并翻转对方的棋子，棋盘上棋子多者获胜。",
    icon: "♟",
    path: "games/reversi/index.html",
    available: true,
  },
  {
    title: "见缝插针",
    englishTitle: "NEEDLES",
    category: "街机",
    tags: ["街机", "反应"],
    description: "等圆盘空隙转到发射线时出针，别插到已有的针上。",
    icon: "✳",
    path: "games/needles/index.html",
    available: true,
  },
  {
    title: "接水管",
    englishTitle: "PIPES",
    category: "益智",
    tags: ["益智", "解谜"],
    description: "旋转水管，把所有格子接成一整张没有缺口和漏点的连通网。",
    icon: "⌗",
    path: "games/pipes/index.html",
    available: true,
  },
  {
    title: "二十一点",
    englishTitle: "BLACKJACK",
    category: "棋牌",
    tags: ["棋牌", "策略", "经典"],
    description: "和庄家比点数，要牌、停牌、双倍，黑杰克赔 3:2。",
    icon: "♣",
    path: "games/blackjack/index.html",
    available: true,
  },
  {
    title: "泡泡龙",
    englishTitle: "BUBBLE",
    category: "街机",
    tags: ["街机", "反应"],
    description: "发射彩色泡泡，三个同色相连就能消除，小心别越过警戒线。",
    icon: "◯",
    path: "games/bubble/index.html",
    available: true,
  },
  {
    title: "西洋跳棋",
    englishTitle: "CHECKERS",
    category: "棋类",
    tags: ["棋类", "策略"],
    description: "斜走、跳吃、连跳升王，有吃子时必须吃。",
    icon: "◆",
    path: "games/checkers/index.html",
    available: true,
  },
  {
    title: "消消乐",
    englishTitle: "MATCH 3",
    category: "益智",
    tags: ["益智", "休闲"],
    description: "交换相邻宝石凑成三连，连锁消除倍率翻倍，有限步数冲击高分。",
    icon: "✿",
    path: "games/match/index.html",
    available: true,
  },
  {
    title: "四子棋",
    englishTitle: "CONNECT FOUR",
    category: "棋类",
    tags: ["棋类", "策略", "对战"],
    description: "轮流向 7 列棋盘投子，横、竖、斜先连成四子者获胜。",
    icon: "●",
    path: "games/connect4/index.html",
    available: true,
  },
  {
    title: "跳一跳",
    englishTitle: "JUMP JUMP",
    category: "街机",
    tags: ["街机", "反应"],
    description: "按住蓄力、松开起跳，落在方块中心可累计连击高分。",
    icon: "➤",
    path: "games/jump/index.html",
    available: true,
  },
  {
    title: "数织",
    englishTitle: "NONOGRAM",
    category: "益智",
    tags: ["益智", "解谜"],
    description: "按行、列数字提示推理填格，揭开隐藏的像素图案。",
    icon: "▩",
    path: "games/nonogram/index.html",
    available: true,
  },
  {
    title: "汉诺塔",
    englishTitle: "TOWER OF HANOI",
    category: "益智",
    tags: ["益智", "逻辑", "经典"],
    description: "一次移动一个盘子，大盘不能压小盘，用最少步数把整叠盘子移到目标柱。",
    icon: "▥",
    path: "games/hanoi/index.html",
    available: true,
  },
  {
    title: "珠玑妙算",
    englishTitle: "MASTERMIND",
    category: "益智",
    tags: ["益智", "逻辑", "推理"],
    description: "猜出四位颜色密码，用黑钉和白钉的提示在十次内破解。",
    icon: "◉",
    path: "games/mastermind/index.html",
    available: true,
  },
  {
    title: "太空侵略者",
    englishTitle: "SPACE INVADERS",
    category: "街机",
    tags: ["街机", "射击", "经典"],
    description: "左右移动炮台，用激光击落一波波外星舰队，小心别让它们靠近底线。",
    icon: "✦",
    path: "games/invaders/index.html",
    available: true,
  },
  {
    title: "点格棋",
    englishTitle: "DOTS AND BOXES",
    category: "棋类",
    tags: ["棋类", "策略", "对战"],
    description: "轮流在圆点之间画线，围成方格就能得分并继续落子，方多者胜。",
    icon: "▦",
    path: "games/dots/index.html",
    available: true,
  },
  {
    title: "猜词",
    englishTitle: "WORDLE",
    category: "益智",
    tags: ["益智", "文字", "推理"],
    description: "六次机会猜出五字母英文单词，绿黄灰反馈字母与位置。",
    icon: "▣",
    path: "games/wordle/index.html",
    available: true,
  },
  {
    title: "青蛙过河",
    englishTitle: "FROGGER",
    category: "街机",
    tags: ["街机", "反应", "经典"],
    description: "躲开车流，踩着浮木渡过河流，把五只青蛙安全送回家。",
    icon: "◒",
    path: "games/frogger/index.html",
    available: true,
  },
  {
    title: "播棋",
    englishTitle: "MANCALA",
    category: "棋类",
    tags: ["棋类", "策略", "经典"],
    description: "抓子逆时针播种，落进自己仓库可再走一步，还能吃掉对面石子。",
    icon: "◌",
    path: "games/mancala/index.html",
    available: true,
  },
  {
    title: "海战棋",
    englishTitle: "BATTLESHIP",
    category: "棋类",
    tags: ["棋类", "策略", "对战"],
    description: "随机部署五艘战舰，轮流炮击敌方海域，先击沉对方全部舰队者胜。",
    icon: "⚓",
    path: "games/battleship/index.html",
    available: true,
  },
  {
    title: "井字棋",
    englishTitle: "TIC-TAC-TOE",
    category: "棋类",
    tags: ["棋类", "策略", "经典"],
    description: "3×3 棋盘轮流落子，三子连珠即胜；支持双人对弈与 Minimax 不败电脑。",
    icon: "井",
    path: "games/tictactoe/index.html",
    available: true,
  },
  {
    title: "猜单词",
    englishTitle: "HANGMAN",
    category: "益智",
    tags: ["益智", "文字", "经典"],
    description: "根据中文提示逐个猜字母，在六次错误机会用完前拼出完整英文单词。",
    icon: "✎",
    path: "games/hangman/index.html",
    available: true,
  },
  {
    title: "色彩洪流",
    englishTitle: "FLOOD IT",
    category: "益智",
    tags: ["益智", "策略", "经典"],
    description: "从左上角开始选择颜色扩散，28 步内把 14×14 六色棋盘染成同一色。",
    icon: "◆",
    path: "games/floodit/index.html",
    available: true,
  },
  {
    title: "快艇骰子",
    englishTitle: "YAHTZEE",
    category: "棋牌",
    tags: ["棋牌", "策略", "经典"],
    description: "五颗骰子最多掷三次，在 13 个计分格中凑出葫芦、顺子与快艇。",
    icon: "⚄",
    path: "games/yahtzee/index.html",
    available: true,
  },
];

const gameGrid = document.querySelector("#game-grid");
const searchInput = document.querySelector("#game-search");
const clearSearch = document.querySelector("#clear-search");
const resetSearch = document.querySelector("#reset-search");
const emptyState = document.querySelector("#empty-state");
const gameCount = document.querySelector("#game-count");
const resultNote = document.querySelector("#result-note");
const filterButtons = document.querySelectorAll(".filter-button");
const shuffleButton = document.querySelector("#shuffle-games");
const heroRandom = document.querySelector("#hero-random");

let activeFilter = "全部";

function shuffle(list) {
  const array = list.slice();
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function sameOrder(a, b) {
  return a.length === b.length && a.every((item, index) => item.path === b[index].path);
}

function shuffledOrder(previous = games) {
  let next = shuffle(games);
  if (sameOrder(next, previous)) {
    next = next.slice(1).concat(next[0]);
  }
  return next;
}

// 每次打开主页随机展示游戏顺序，筛选/搜索时保持顺序稳定
let displayOrder = shuffledOrder(games);

function cardTemplate(game, index) {
  const action = game.available
    ? `<a class="play-link" href="${game.path}">开始游戏 <span aria-hidden="true">↗</span></a>`
    : `<span class="play-link disabled">即将上线</span>`;

  return `
    <article class="game-card" style="animation-delay: ${index * 70}ms">
      <div class="game-visual">
        <span class="visual-pattern"></span>
        <span class="game-label">${game.englishTitle}</span>
        <span class="visual-icon" aria-hidden="true">${game.icon}</span>
      </div>
      <div class="game-content">
        <div class="game-meta">
          <span>${String(index + 1).padStart(2, "0")} / ${String(games.length).padStart(2, "0")}</span>
          <span>${game.available ? "可游玩" : "准备中"}</span>
        </div>
        <h3 class="game-title">${game.title}</h3>
        <p class="game-description">${game.description}</p>
        <div class="game-footer">
          <div class="tags">
            ${game.tags.map((tag) => `<span class="tag">${tag}</span>`).join("")}
          </div>
          ${action}
        </div>
      </div>
    </article>`;
}

function renderGames() {
  const keyword = searchInput.value.trim().toLowerCase();
  const visibleGames = displayOrder.filter((game) => {
    const matchesFilter = activeFilter === "全部" || game.category === activeFilter;
    const searchText = `${game.title} ${game.englishTitle} ${game.description} ${game.tags.join(" ")}`.toLowerCase();

    return matchesFilter && searchText.includes(keyword);
  });

  gameGrid.innerHTML = visibleGames.map(cardTemplate).join("");
  emptyState.hidden = visibleGames.length !== 0;
  gameCount.textContent = String(visibleGames.length).padStart(2, "0");
  resultNote.textContent = keyword || activeFilter !== "全部"
    ? `找到 ${visibleGames.length} 款小游戏`
    : `探索 ${games.length} 款小游戏`;
  clearSearch.hidden = !keyword;
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter;
    filterButtons.forEach((item) => item.classList.toggle("active", item === button));
    renderGames();
  });
});

searchInput.addEventListener("input", renderGames);

clearSearch.addEventListener("click", () => {
  searchInput.value = "";
  searchInput.focus();
  renderGames();
});

resetSearch.addEventListener("click", () => {
  activeFilter = "全部";
  searchInput.value = "";
  filterButtons.forEach((button) => button.classList.toggle("active", button.dataset.filter === "全部"));
  renderGames();
});

shuffleButton.addEventListener("click", () => {
  displayOrder = shuffledOrder(displayOrder);
  renderGames();
});

heroRandom.addEventListener("click", () => {
  const available = games.filter((game) => game.available);
  if (!available.length) return;
  const pick = available[Math.floor(Math.random() * available.length)];
  window.location.href = pick.path;
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== searchInput) {
    event.preventDefault();
    searchInput.focus();
  }
});

renderGames();
