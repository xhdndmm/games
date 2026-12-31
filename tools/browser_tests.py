#!/usr/bin/env python3
"""跨浏览器端到端测试：在本地启动静态服务器，用 Selenium 驱动 Chromium / Firefox 检查全部页面与核心玩法。

用法：
    BROWSER=chromium python3 tests/browser_tests.py
    BROWSER=firefox  python3 tests/browser_tests.py
如果已经手动启动了站点，可用 TEST_BASE_URL=http://127.0.0.1:8899 指定地址。
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import shutil
import sys
import threading
import time
import traceback
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.chrome.options import Options as ChromeOptions
from selenium.webdriver.chrome.service import Service as ChromeService
from selenium.webdriver.common.by import By
from selenium.webdriver.firefox.options import Options as FirefoxOptions
from selenium.webdriver.firefox.service import Service as FirefoxService
from selenium.webdriver.support.ui import WebDriverWait  # noqa: F401  (保留给未来显式等待)

ROOT = Path(__file__).resolve().parent.parent
EXPECTED_GAME_COUNT = 33


# ---------------------------------------------------------------------------
# 静态文件服务器
# ---------------------------------------------------------------------------
class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):  # noqa: D401 - 静默访问日志
        return

    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()


def start_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


# ---------------------------------------------------------------------------
# 浏览器驱动
# ---------------------------------------------------------------------------
def find_binary(candidates, env_dirs=()):
    for name in candidates:
        path = shutil.which(name)
        if path:
            return path
    for name in candidates:
        candidate = Path(name)
        if candidate.is_absolute() and candidate.exists():
            return str(candidate)
    for directory in env_dirs:
        if not directory:
            continue
        candidate = Path(directory)
        if candidate.is_file():
            return str(candidate)
        if candidate.is_dir():
            for name in (candidate.name, "chromedriver", "geckodriver"):
                child = candidate / name
                if child.exists() and child.is_file():
                    return str(child)
    return None


def find_driver(names, env_var):
    directory = os.environ.get(env_var)
    if directory:
        base = Path(directory)
        if base.is_file():
            return str(base)
        if base.is_dir():
            for name in names:
                candidate = base / name
                if candidate.exists() and candidate.is_file():
                    return str(candidate)
    for name in names:
        path = shutil.which(name)
        if path:
            return path
    return None


def build_driver(browser: str):
    if browser == "chromium":
        binary = find_binary(
            ["chromium", "chromium-browser", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/lib/chromium/chromium"],
        )
        if not binary:
            raise RuntimeError("未找到 Chromium 浏览器，请在 ubuntu runner 上运行或先安装 chromium")

        options = ChromeOptions()
        options.binary_location = binary
        for arg in [
            "--headless=new",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
            "--hide-scrollbars",
            "--window-size=1280,900",
        ]:
            options.add_argument(arg)
        options.set_capability("goog:loggingPrefs", {"browser": "ALL"})

        driver_path = find_driver(["chromedriver"], "CHROMEWEBDRIVER")
        service = ChromeService(executable_path=driver_path) if driver_path else ChromeService()
        driver = webdriver.Chrome(service=service, options=options)
    elif browser == "firefox":
        binary = find_binary(
            ["firefox", "/usr/bin/firefox", "/opt/firefox/firefox", "/snap/bin/firefox"],
            env_dirs=[os.environ.get("FIREFOX_PATH", "")],
        )
        if not binary:
            raise RuntimeError("未找到 Firefox 浏览器，请在 ubuntu runner 上运行或先安装 firefox")

        options = FirefoxOptions()
        options.binary_location = binary
        options.add_argument("-headless")
        options.add_argument("--width=1280")
        options.add_argument("--height=900")

        driver_path = find_driver(["geckodriver"], "GECKOWEBDRIVER")
        service = FirefoxService(executable_path=driver_path) if driver_path else FirefoxService()
        driver = webdriver.Firefox(service=service, options=options)
    else:
        raise ValueError(f"不支持的浏览器：{browser}")

    driver.set_page_load_timeout(20)
    driver.set_script_timeout(20)
    try:
        driver.set_window_size(1280, 900)
    except Exception:
        pass
    return driver


# ---------------------------------------------------------------------------
# 测试工具
# ---------------------------------------------------------------------------
class TestFailure(AssertionError):
    pass


def check(condition, message):
    if not condition:
        raise TestFailure(message)


def js(driver, script, *args):
    # 通过 window.eval 在页面真实全局作用域中执行，这样 Chromium 与 Firefox 都能访问
    # 游戏脚本顶层的 let/const（Firefox 的 execute_script 沙箱会把它们与带 id 的 DOM 节点混淆）。
    wrapper = "(function(args){return (function(){" + script + "}).apply(null, args);})"
    code = f"return window.eval({json.dumps(wrapper)})({json.dumps(list(args))});"
    return driver.execute_script(code)


def wait_js(driver, script, timeout=5.0, message=None):
    deadline = time.time() + timeout
    last_error = None
    while time.time() < deadline:
        try:
            result = js(driver, script)
            if result:
                return result
        except Exception as error:  # 页面刷新/过渡期间的重试
            last_error = error
        time.sleep(0.05)
    raise TestFailure(message or f"等待脚本超时：{script[:90]}" + (f"（{last_error}）" if last_error else ""))


def browser_errors(driver):
    try:
        logs = driver.get_log("browser")
    except Exception:
        return []
    errors = []
    for entry in logs:
        message = entry.get("message", "")
        if entry.get("level") == "SEVERE" and "favicon" not in message:
            errors.append(message)
    return errors


def assert_no_browser_errors(driver, context):
    errors = browser_errors(driver)
    if errors:
        raise TestFailure(f"{context} 出现浏览器端错误：\n" + "\n".join(errors))


def open_path(driver, base_url, path):
    driver.get(base_url + path)
    wait_js(
        driver,
        "return document.readyState === 'complete' && !!document.querySelector('h1')",
        message=f"页面未正常加载：{path}",
    )


def click_start(driver):
    js(
        driver,
        """
        const button = document.querySelector('#start, #restart');
        if (button && !button.disabled) button.click();
        """,
    )


# ---------------------------------------------------------------------------
# 测试用例
# ---------------------------------------------------------------------------
def test_homepage(driver, base_url):
    open_path(driver, base_url, "/index.html")
    wait_js(driver, f"return document.querySelectorAll('.game-card').length === {EXPECTED_GAME_COUNT}", message="首页游戏卡片数量不是 33")

    source = js(driver, "return games.map(game => ({ title: game.title, path: game.path, category: game.category }));")
    check(len(source) == EXPECTED_GAME_COUNT, f"games 列表数量应为 {EXPECTED_GAME_COUNT}，实际 {len(source)}")

    cards = js(
        driver,
        """
        return [...document.querySelectorAll('.game-card')].map(card => ({
          title: card.querySelector('.game-title').textContent.trim(),
          href: (card.querySelector('.play-link') || {}).getAttribute ? card.querySelector('.play-link').getAttribute('href') : null,
          meta: card.querySelector('.game-meta span').textContent.trim(),
        }));
        """,
    )
    check(len(cards) == EXPECTED_GAME_COUNT, "首页卡片数量错误")
    check({card["title"] for card in cards} == {game["title"] for game in source}, "首页展示的游戏集合与游戏库不一致")
    check(
        [card["title"] for card in cards] != [game["title"] for game in source],
        "主页游戏顺序应随机打乱，不应与源列表顺序完全相同",
    )
    check(cards[0]["meta"].startswith("01 / 33"), f"卡片序号异常：{cards[0]['meta']}")
    check(js(driver, "return document.querySelector('#game-count').textContent.trim();") == "33", "首页计数应为 33")

    # 换一批：顺序必然变化，且仍然是全部游戏的排列
    before = [card["title"] for card in cards]
    driver.find_element(By.ID, "shuffle-games").click()
    wait_js(driver, f"return document.querySelectorAll('.game-card').length === {EXPECTED_GAME_COUNT}")
    after = js(driver, "return [...document.querySelectorAll('.game-title')].map(el => el.textContent.trim());")
    check(after != before, "点击“换一批”后游戏顺序应发生变化")
    check(set(after) == {game["title"] for game in source}, "换一批后游戏集合应保持不变")

    # 搜索与分类筛选
    search = driver.find_element(By.ID, "game-search")
    search.send_keys("消消乐")
    wait_js(driver, "return document.querySelectorAll('.game-card').length === 1", message="搜索“消消乐”应只显示 1 条结果")
    check(js(driver, "return document.querySelector('.game-title').textContent.trim();") == "消消乐", "搜索结果不是消消乐")
    driver.find_element(By.ID, "clear-search").click()
    wait_js(driver, f"return document.querySelectorAll('.game-card').length === {EXPECTED_GAME_COUNT}")

    driver.find_element(By.CSS_SELECTOR, '.filter-button[data-filter="棋牌"]').click()
    wait_js(driver, "return document.querySelectorAll('.game-card').length > 0", message="棋牌筛选应有结果")
    check(
        js(driver, "return [...document.querySelectorAll('.game-card')].every(card => [...card.querySelectorAll('.tag')].some(tag => tag.textContent.trim() === '棋牌'));"),
        "棋牌筛选结果包含非棋牌游戏",
    )
    driver.find_element(By.CSS_SELECTOR, '.filter-button[data-filter="全部"]').click()
    wait_js(driver, f"return document.querySelectorAll('.game-card').length === {EXPECTED_GAME_COUNT}")

    # 随机玩一款：应跳转到某个合法游戏页
    driver.find_element(By.ID, "hero-random").click()
    wait_js(
        driver,
        "return location.pathname.startsWith('/games/') && document.readyState === 'complete' && !!document.querySelector('h1');",
        message="点击“随机玩一款”后未跳转到游戏页面",
    )
    current = driver.current_url
    valid_paths = {game["path"] for game in source}
    check(
        any(current.endswith(path) or ("/" + path) in current for path in valid_paths),
        f"随机跳转到了未知地址：{current}",
    )

    # 主题切换
    open_path(driver, base_url, "/index.html")
    before_theme = js(driver, "return document.documentElement.dataset.theme;")
    driver.find_element(By.CSS_SELECTOR, ".theme-toggle").click()
    after_theme = js(driver, "return document.documentElement.dataset.theme;")
    check(after_theme != before_theme and after_theme in ("dark", "light"), "主题切换按钮未生效")
    stored = js(driver, "return localStorage.getItem('playground-theme');")
    check(stored == after_theme, "主题切换未写入 localStorage")
    driver.find_element(By.CSS_SELECTOR, ".theme-toggle").click()
    check(js(driver, "return document.documentElement.dataset.theme;") == before_theme, "再次切换主题未恢复")
    assert_no_browser_errors(driver, "首页")
    print("  ✓ 主页随机顺序、换一批、搜索筛选、随机游玩、主题切换")


def test_all_game_pages(driver, base_url):
    open_path(driver, base_url, "/index.html")
    games = js(driver, "return games.map(game => ({ title: game.title, path: game.path, available: game.available }));")
    check(len(games) == EXPECTED_GAME_COUNT, f"games 列表数量应为 {EXPECTED_GAME_COUNT}")
    assert_no_browser_errors(driver, "首页加载")

    for game in games:
        if not game.get("available"):
            continue
        driver.get(base_url + "/" + game["path"])
        wait_js(
            driver,
            "return document.readyState === 'complete' && !!document.querySelector('h1') && !!document.body.dataset.game;",
            message=f"页面加载失败：{game['path']}",
        )
        title = js(driver, "return document.title;")
        heading = js(driver, "return document.querySelector('h1').textContent.trim();")
        check(title.endswith("· 轻游"), f"{game['path']} 标题格式错误：{title}")
        check(heading == game["title"], f"{game['path']} h1 应为 {game['title']}，实际 {heading}")
        check(js(driver, "return !!document.querySelector('.theme-toggle');"), f"{game['path']} 缺少主题切换按钮")
        back = js(driver, "return (document.querySelector('.back-link') || {}).getAttribute ? document.querySelector('.back-link').getAttribute('href') : '';")
        check(back.endswith("../../index.html"), f"{game['path']} 返回链接错误：{back}")

        click_start(driver)
        time.sleep(0.18)
        check(js(driver, "return document.readyState === 'complete' && !!document.querySelector('h1');"), f"{game['path']} 开始后页面异常")
        assert_no_browser_errors(driver, game["path"])

    print(f"  ✓ 全部 {EXPECTED_GAME_COUNT} 个游戏页面加载、开始与返回链接")


def test_game_rules(driver, base_url):
    # 消消乐：真实点击完成一次合法交换
    open_path(driver, base_url, "/games/match/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && !busy;")
    pair = js(driver, "return findValidSwap();")
    check(pair is not None, "消消乐开局没有合法交换")
    a, b = pair
    driver.find_element(By.CSS_SELECTOR, f'.mtile[data-index="{a}"]').click()
    driver.find_element(By.CSS_SELECTOR, f'.mtile[data-index="{b}"]').click()
    wait_js(driver, "return state === 'playing' && !busy && movesLeft === 24 && score > 0;", timeout=10, message="消消乐合法交换未结算")
    check(js(driver, "return findMatches().size === 0;"), "消消乐结算后仍有三连")
    print("  ✓ 消消乐：点击交换、消除与连锁结算")

    # 四子棋：点击列按钮落子 + 胜负/平局逻辑
    open_path(driver, base_url, "/games/connect4/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    driver.find_element(By.CSS_SELECTOR, '#col-buttons button[data-col="3"]').click()
    wait_js(driver, "return moveCount === 1 && board[5 * 7 + 3] === 1;", message="四子棋落子位置错误")
    win_ok = js(
        driver,
        """
        const cells = winningCells(Int8Array.from([0,0,0,0,0,0,0, 0,0,0,0,0,0,0, 0,0,0,0,0,0,0, 0,0,0,0,0,0,0, 0,0,0,0,0,0,0, 1,1,1,1,0,0,0]), 5, 3, 1);
        return cells.length >= 4;
        """,
    )
    check(win_ok, "四子棋四连检测失败")
    print("  ✓ 四子棋：落子重力与四连检测")

    # 跳一跳：真实指针蓄力/松开触发跳跃 + 完美连击计分
    open_path(driver, base_url, "/games/jump/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    js(
        driver,
        """
        const canvas = document.querySelector('#board');
        canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
        """,
    )
    time.sleep(0.16)
    check(js(driver, "return charging === true && charge > 0;"), "跳一跳按住未开始蓄力")
    js(driver, "window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));")
    wait_js(driver, "return state === 'jumping' || state === 'playing' || state === 'falling' || state === 'over';", message="跳一跳松开未起跳")
    check(js(driver, "return charging === false;"), "跳一跳松开后仍在蓄力")
    jump_score = js(
        driver,
        """
        newGame(true);
        let results = [];
        for (let k = 0; k < 3; k += 1) {
          state = 'jumping';
          const next = platforms[1];
          results.push(resolveLanding(next.x + next.w / 2));
        }
        return { gains: results.map(r => r.gained), streak: perfectStreak, score };
        """,
    )
    check(jump_score["gains"] == [2, 4, 6], f"跳一跳连续居中计分错误：{jump_score}")
    check(jump_score["score"] == 12 and jump_score["streak"] == 3, "跳一跳连击累计错误")
    print("  ✓ 跳一跳：蓄力起跳、完美连击计分")

    # 数织：按答案填色完成一关
    open_path(driver, base_url, "/games/nonogram/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && solution.length > 0;")
    check(js(driver, "return JSON.stringify(buildClues(Array.from({length:size},(_,r)=>Array.from({length:size},(_,c)=>solution[r*size+c]))).rows) === JSON.stringify(rowClues);"), "数织行提示与答案不一致")
    solved = js(
        driver,
        """
        for (let i = 0; i < solution.length; i += 1) {
          if (solution[i] === 1 && cells[i] !== 1 && state === 'playing') handleLeft(i);
        }
        return state === 'over' && !document.querySelector('#overlay').hidden;
        """,
    )
    check(solved, "数织按答案填色后未判定过关")
    print("  ✓ 数织：提示一致性、填色过关")

    # 俄罗斯方块：7-bag 与暂存
    open_path(driver, base_url, "/games/tetris/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return playing === true;")
    tetris = js(
        driver,
        """
        startGame();
        const types = [];
        for (let i = 0; i < 7; i += 1) {
          types.push(piece.type);
          hardDrop();
        }
        const bagOk = new Set(types).size === 7;
        startGame();
        const first = piece.type;
        const next = nextType;
        hold();
        const holdOk = holdType === first && piece.type === next && holdUsed === true;
        return { bagOk, holdOk, ghostOk: ghostY() >= piece.y };
        """,
    )
    check(tetris["bagOk"] and tetris["holdOk"] and tetris["ghostOk"], f"俄罗斯方块规则检查失败：{tetris}")
    print("  ✓ 俄罗斯方块：7-bag、暂存与幽灵")

    # 黑白棋 / 西洋跳棋：perft
    open_path(driver, base_url, "/games/reversi/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    reversi = js(
        driver,
        """
        const perft = (b, p, d) => {
          if (d === 0) return 1;
          const moves = legalMoves(b, p);
          if (!moves.length) return legalMoves(b, 3 - p).length ? perft(b, 3 - p, d - 1) : 1;
          let total = 0;
          for (const move of moves) total += perft(applyToBoard(b, move, p).board, 3 - p, d - 1);
          return total;
        };
        return [1, 2, 3, 4].map(depth => perft(board, BLACK, depth));
        """,
    )
    check(reversi == [4, 12, 56, 244], f"黑白棋 perft 错误：{reversi}")
    print("  ✓ 黑白棋：初始局面 perft 4/12/56/244")

    open_path(driver, base_url, "/games/checkers/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    checkers = js(
        driver,
        """
        const perft = (target, player, chain, depth) => {
          if (depth === 0) return 1;
          const moves = getStepMoves(target, player, chain);
          if (!moves.length) return 1;
          let total = 0;
          for (const move of moves) {
            const next = applyStep(target, move, player);
            total += perft(next.board, next.nextPlayer, next.chain, depth - 1);
          }
          return total;
        };
        return [1, 2, 3, 4].map(depth => perft(board, BLACK, null, depth));
        """,
    )
    check(checkers == [7, 49, 302, 1469], f"西洋跳棋 perft 错误：{checkers}")
    print("  ✓ 西洋跳棋：初始局面 perft 7/49/302/1469")

    # 围棋：提子 / 禁自杀 / 全局同形
    open_path(driver, base_url, "/games/go/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    go = js(
        driver,
        """
        const n = size;
        const idx = (r, c) => r * n + c;
        const capBoard = new Int8Array(n * n);
        capBoard[idx(1, 1)] = WHITE;
        capBoard[idx(0, 1)] = BLACK;
        capBoard[idx(1, 0)] = BLACK;
        capBoard[idx(2, 1)] = BLACK;
        const capture = computeMove(capBoard, idx(1, 2), BLACK);
        const suicideBoard = new Int8Array(n * n);
        suicideBoard[idx(0, 1)] = BLACK;
        suicideBoard[idx(1, 0)] = BLACK;
        suicideBoard[idx(2, 1)] = BLACK;
        suicideBoard[idx(1, 2)] = BLACK;
        const suicide = computeMove(suicideBoard, idx(1, 1), WHITE);
        const empty = new Int8Array(n * n);
        const move = computeMove(empty, idx(5, 5), BLACK);
        const seen = new Set([move.board.join('')]);
        const repeat = tryLegal(empty, idx(5, 5), BLACK, seen);
        return { captured: capture.captured, suicide: suicide.ok, repeat: repeat.ok };
        """,
    )
    check(go == {"captured": 1, "suicide": False, "repeat": False}, f"围棋规则检查失败：{go}")
    print("  ✓ 围棋：提子、禁自杀、全局同形")

    # 数独：唯一解与完成判定
    open_path(driver, base_url, "/games/sudoku/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && puzzle.some(v => v !== 0);")
    sudoku = js(
        driver,
        """
        const unique = countSolutions(puzzle, 2) === 1;
        for (let i = 0; i < 81 && state === 'playing'; i += 1) {
          if (puzzle[i] === 0) {
            selectCell(i);
            inputDigit(solution[i]);
          }
        }
        return { unique, done: state === 'over' && !document.querySelector('#overlay').hidden };
        """,
    )
    check(sudoku["unique"] and sudoku["done"], f"数独检查失败：{sudoku}")
    print("  ✓ 数独：唯一解与完成判定")

    # 二十一点：点数与黑杰克
    open_path(driver, base_url, "/games/blackjack/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'betting';")
    blackjack = js(
        driver,
        """
        const card = (rank, suit = 'S') => ({ rank, suit });
        return {
          a10: handValue([card(1), card(13)]),
          aa9: handValue([card(1), card(1), card(9)]),
          bust: handValue([card(10), card(9), card(5)]),
          natural: isNatural([card(1), card(13)]) && !isNatural([card(7), card(7), card(7)]),
        };
        """,
    )
    check(blackjack == {"a10": 21, "aa9": 21, "bust": 24, "natural": True}, f"二十一点点数检查失败：{blackjack}")
    print("  ✓ 二十一点：软硬 A、爆牌与黑杰克")

    # 水果合成：11 级链条、双西瓜与投放池
    open_path(driver, base_url, "/games/fruit/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    fruit = js(
        driver,
        """
        const pool = new Set();
        for (let i = 0; i < 2000; i += 1) pool.add(randomDropLevel());
        const max = FRUITS.length - 1;
        fruits = [makeFruit(max, 200, 500, 0, 0, 1), makeFruit(max, 232, 500, 0, 0, 1)];
        score = 0;
        mergeFruits(0, 1);
        return {
          levels: FRUITS.length,
          scores: FRUITS.map(f => f.score),
          pool: [...pool].sort(),
          doubleGone: fruits.length === 0,
          doubleScore: score,
        };
        """,
    )
    check(fruit["levels"] == 11, "水果合成应有 11 级")
    check(fruit["scores"] == [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66], f"水果得分序列错误：{fruit['scores']}")
    check(fruit["pool"] == [0, 1, 2, 3, 4], f"水果投放池错误：{fruit['pool']}")
    check(fruit["doubleGone"] and fruit["doubleScore"] == 66, f"双西瓜结算错误：{fruit}")
    print("  ✓ 水果合成：11 级链条与双西瓜")

    # 扫雷：首次点击安全区（页面载入即建好棋盘，overlay 默认隐藏）
    open_path(driver, base_url, "/games/minesweeper/index.html")
    wait_js(driver, "return !!document.querySelector('#board .cell');", message="扫雷棋盘未创建")
    mines = js(
        driver,
        """
        let safe = true;
        for (let t = 0; t < 10; t += 1) {
          createBoard();
          const start = Math.floor(Math.random() * cells.length);
          reveal(cells[start]);
          if (cells[start].mine || neighbors(cells[start]).some(c => c.mine) || cells.filter(c => c.mine).length !== mineTotal) safe = false;
        }
        return safe;
        """,
    )
    check(mines, "扫雷首次点击未保证自身及周围安全")
    print("  ✓ 扫雷：首次点击安全区")

    # 纸牌接龙：发牌结构 + 接水管：生成解可还原
    open_path(driver, base_url, "/games/solitaire/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    solitaire = js(
        driver,
        """
        const allCards = [...stock, ...waste, ...tableau.flat(), ...Object.values(foundations).flat()];
        return {
          tableau: tableau.reduce((sum, pile) => sum + pile.length, 0),
          stock: stock.length,
          unique: new Set(allCards.map(c => c.id)).size,
        };
        """,
    )
    check(solitaire == {"tableau": 28, "stock": 24, "unique": 52}, f"纸牌接龙发牌异常：{solitaire}")
    print("  ✓ 纸牌接龙：28/24 发牌与 52 张唯一牌")

    open_path(driver, base_url, "/games/pipes/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    pipes = js(
        driver,
        """
        let degree = 0;
        for (const tile of tiles) degree += tile.mask.toString(2).split('1').length - 1;
        tiles.forEach(tile => { tile.rot = 0; });
        return { solved: isSolved(), degree, expected: 2 * (n * n - 1) };
        """,
    )
    check(pipes["solved"] and pipes["degree"] == pipes["expected"], f"接水管生成解检查失败：{pipes}")
    print("  ✓ 接水管：生成树解与度数校验")

    assert_no_browser_errors(driver, "规则测试")


def main():
    browser = os.environ.get("BROWSER", "chromium").strip().lower()
    if browser not in ("chromium", "firefox"):
        print(f"不支持的 BROWSER：{browser}", file=sys.stderr)
        return 2

    base_url = os.environ.get("TEST_BASE_URL", "").rstrip("/")
    httpd = None
    if not base_url:
        httpd, base_url = start_server()

    print(f"浏览器测试开始：browser={browser} base={base_url}")
    driver = None
    try:
        driver = build_driver(browser)
        test_homepage(driver, base_url)
        test_all_game_pages(driver, base_url)
        test_game_rules(driver, base_url)
        assert_no_browser_errors(driver, "全部测试结束时")
        print(f"全部测试通过：{browser}")
        return 0
    except Exception:
        traceback.print_exc()
        if driver is not None:
            try:
                driver.save_screenshot(f"/tmp/browser-test-{browser}.png")
                print(f"失败截图已保存：/tmp/browser-test-{browser}.png")
            except Exception:
                pass
        return 1
    finally:
        if driver is not None:
            try:
                driver.quit()
            except Exception:
                pass
        if httpd is not None:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    sys.exit(main())
