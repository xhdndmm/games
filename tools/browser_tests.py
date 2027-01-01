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
EXPECTED_GAME_COUNT = 45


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
    wait_js(driver, f"return document.querySelectorAll('.game-card').length === {EXPECTED_GAME_COUNT}", message=f"首页游戏卡片数量不是 {EXPECTED_GAME_COUNT}")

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
    check(cards[0]["meta"].startswith(f"01 / {EXPECTED_GAME_COUNT}"), f"卡片序号异常：{cards[0]['meta']}")
    check(js(driver, "return document.querySelector('#game-count').textContent.trim();") == str(EXPECTED_GAME_COUNT), f"首页计数应为 {EXPECTED_GAME_COUNT}")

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

    # 汉诺塔：非法移动、悔棋与最优步数
    open_path(driver, base_url, "/games/hanoi/index.html")
    driver.find_element(By.CSS_SELECTOR, '#disk-picker .difficulty-button[data-disks="3"]').click()
    wait_js(driver, "return state === 'playing' && n === 3 && pegs[0].length === 3;")
    hanoi = js(
        driver,
        """
        const initial = pegs.map(p => p.slice());
        const okFirst = moveDisk(0, 2);
        const illegal = moveDisk(0, 2);
        const afterIllegal = moves;
        undo();
        const restored = JSON.stringify(pegs) === JSON.stringify(initial) && moves === 0;
        let guard = 0;
        while (state === 'playing' && guard < 30) {
          const move = optimalNextMove();
          if (!move) break;
          moveDisk(move.from, move.to);
          guard += 1;
        }
        return {
          okFirst,
          illegalOk: illegal === false && afterIllegal === 1,
          restored,
          solved: state === 'over' && pegs[2].join(',') === '3,2,1',
          moves,
          guard,
          overlay: !document.querySelector('#overlay').hidden,
        };
        """,
    )
    check(hanoi["okFirst"] and hanoi["illegalOk"], f"汉诺塔非法移动检查失败：{hanoi}")
    check(hanoi["restored"], f"汉诺塔悔棋检查失败：{hanoi}")
    check(hanoi["solved"] and hanoi["moves"] == 7 and hanoi["guard"] == 7 and hanoi["overlay"], f"汉诺塔三盘最优解检查失败：{hanoi}")
    print("  ✓ 汉诺塔：移动规则、悔棋与三盘七步最优解")

    # 珠玑妙算：黑钉/白钉计分、真实点击猜中与十次失败
    open_path(driver, base_url, "/games/mastermind/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && history.length === 0;")
    scores = js(
        driver,
        """
        return [
          scoreGuess([0, 0, 1, 2], [0, 1, 0, 2]),
          scoreGuess([0, 1, 2, 3], [0, 1, 3, 2]),
          scoreGuess([0, 0, 0, 0], [0, 1, 2, 3]),
        ];
        """,
    )
    check(
        scores == [{"black": 2, "white": 2}, {"black": 2, "white": 2}, {"black": 1, "white": 0}],
        f"珠玑妙算计分错误：{scores}",
    )
    js(driver, "secret = [0, 1, 2, 3]; currentGuess = []; history = []; render();")
    for color in (0, 1, 2, 3):
        driver.find_element(By.CSS_SELECTOR, f'.color-button[data-color="{color}"]').click()
    wait_js(driver, "return currentGuess.length === 4;", message="珠玑妙算点击颜色未填满四位")
    driver.find_element(By.ID, "submit").click()
    wait_js(driver, "return state === 'over' && history.length === 1 && history[0].black === 4 && !document.querySelector('#overlay').hidden;", message="珠玑妙算猜中后未结算")
    mastermind = js(
        driver,
        """
        const winTitle = document.querySelector('#overlay-title').textContent.trim();
        newGame(true);
        secret = [0, 0, 0, 0];
        for (let i = 0; i < 10; i += 1) {
          currentGuess = [1, 1, 1, 1];
          submitGuess();
        }
        return {
          winTitle,
          loseOk: state === 'over' && history.length === 10 && document.querySelector('#overlay-copy').textContent.includes('密码是'),
          overlay: !document.querySelector('#overlay').hidden,
        };
        """,
    )
    check(mastermind["winTitle"] == "密码破解！", f"珠玑妙算胜利标题错误：{mastermind}")
    check(mastermind["loseOk"] and mastermind["overlay"], f"珠玑妙算十次失败结算错误：{mastermind}")
    print("  ✓ 珠玑妙算：黑白钉计分、点击猜中与十次失败")

    # 太空侵略者：激光击落侵略者计分、生命耗尽结束
    open_path(driver, base_url, "/games/invaders/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && invaders.length === 40 && lives === 3;")
    invaders_result = js(
        driver,
        """
        const target = invaders.find(inv => inv.alive && inv.row === 4);
        const rect = invaderRect(target);
        bullets = [{ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 + 40, w: 4, h: 14, vy: -500 }];
        const before = aliveInvaders().length;
        let guard = 0;
        while (target.alive && guard < 60) {
          step(0.01);
          guard += 1;
        }
        const shot = { killed: !target.alive, score, before, after: aliveInvaders().length, value: target.score };
        newGame(true);
        lives = 1;
        player.x = 244;
        enemyBullets = [{ x: 244, y: PLAYER_Y - 30, w: 4, h: 12, vy: 250 }];
        guard = 0;
        while (state === 'playing' && guard < 40) {
          step(0.01);
          guard += 1;
        }
        return {
          shot,
          dead: state === 'over' && lives === 0 && !document.querySelector('#overlay').hidden,
        };
        """,
    )
    check(invaders_result["shot"]["killed"] and invaders_result["shot"]["after"] == invaders_result["shot"]["before"] - 1, f"太空侵略者击落检查失败：{invaders_result}")
    check(invaders_result["shot"]["score"] == invaders_result["shot"]["value"], f"太空侵略者计分错误：{invaders_result}")
    check(invaders_result["dead"], f"太空侵略者生命耗尽未结束：{invaders_result}")
    print("  ✓ 太空侵略者：击落计分与生命耗尽结束")

    # 点格棋：围格得分、额外回合、AI 优先吃格与真实点击画线
    open_path(driver, base_url, "/games/dots/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && size === 4 && turn === 1 && totalEdges() === 40;")
    driver.find_element(By.CSS_SELECTOR, '#mode-picker button[data-mode="pvp"]').click()
    wait_js(driver, "return state === 'playing' && mode === 'pvp' && turn === 1;")
    driver.find_element(By.CSS_SELECTOR, 'button.edge.h[data-r="0"][data-c="0"]').click()
    wait_js(driver, "return hEdges[0] === 1 && turn === 2 && moves === 1;", message="点格棋点击画线未生效")
    dots_result = js(
        driver,
        """
        mode = 'pvp';
        newGame(true);
        const first = placeEdge('h', 0, 0, 1);
        const second = placeEdge('v', 0, 0, 1);
        const third = placeEdge('v', 0, 1, 1);
        const before = boxes[0];
        const last = placeEdge('h', 1, 0, 1);
        const dup = placeEdge('h', 0, 0, 1).ok;
        const pure = {
          before,
          claimed: last.claimed.length,
          owner: boxes[0],
          dup,
          firstThree: first.claimed.length + second.claimed.length + third.claimed.length,
        };

        newGame(true);
        placeEdge('h', 0, 0, 1);
        placeEdge('v', 0, 0, 1);
        placeEdge('v', 0, 1, 1);
        playEdge('h', 1, 0);
        const afterClaim = { p1Score, turn, moves, owner: boxes[0] };
        playEdge('h', 1, 1);
        const afterMiss = { p1Score, turn, moves };

        newGame(true);
        placeEdge('h', 0, 0, 2);
        placeEdge('v', 0, 0, 2);
        placeEdge('v', 0, 1, 2);
        const ai = chooseAIMove();
        return { pure, afterClaim, afterMiss, ai };
        """,
    )
    check(
        dots_result["pure"] == {"before": 0, "claimed": 1, "owner": 1, "dup": False, "firstThree": 0},
        f"点格棋围格逻辑错误：{dots_result}",
    )
    check(
        dots_result["afterClaim"] == {"p1Score": 1, "turn": 1, "moves": 1, "owner": 1},
        f"点格棋围格后额外回合错误：{dots_result}",
    )
    check(
        dots_result["afterMiss"] == {"p1Score": 1, "turn": 2, "moves": 2},
        f"点格棋未围格未换手：{dots_result}",
    )
    check(
        dots_result["ai"] == {"kind": "h", "r": 1, "c": 0},
        f"点格棋 AI 未优先占据可完成方格：{dots_result}",
    )
    print("  ✓ 点格棋：画线围格、额外回合与 AI 吃格")

    assert_no_browser_errors(driver, "规则测试")



def test_extended_rules(driver, base_url):
    """补齐此前未覆盖的 19 款游戏规则，以及关键回归断言。"""

    # 五子棋：真实点击坐标映射、横线五连、长连算胜、AI 必堵
    open_path(driver, base_url, "/games/gomoku/index.html")
    wait_js(driver, "return Array.isArray(board) && board.length === 15 && moveCount === 0;")
    gomoku_click = js(
        driver,
        """
        const rect = canvas.getBoundingClientRect();
        const x = padding + 7 * spacing;
        const y = padding + 7 * spacing;
        canvas.dispatchEvent(new MouseEvent('click', {
          bubbles: true,
          clientX: rect.left + x * (rect.width / canvas.width),
          clientY: rect.top + y * (rect.height / canvas.height),
        }));
        return { value: board[7][7], moveCount };
        """,
    )
    check(gomoku_click == {"value": 1, "moveCount": 1}, f"五子棋点击落子坐标映射错误：{gomoku_click}")
    gomoku = js(
        driver,
        """
        applyMove(14, 14, 2);
        applyMove(7, 8, 1);
        applyMove(13, 14, 2);
        applyMove(7, 9, 1);
        applyMove(12, 14, 2);
        applyMove(7, 10, 1);
        applyMove(11, 14, 2);
        applyMove(7, 11, 1);
        const win = {
          over: gameOver,
          status: document.querySelector('#status').textContent.trim(),
          moves: document.querySelector('#moves').textContent.trim(),
          rejected: applyMove(5, 5, 2) === false,
        };
        resetGame();
        for (let c = 0; c < 6; c += 1) board[7][c] = 1;
        const overline = hasWon(7, 2, 1);
        resetGame();
        for (let c = 3; c <= 6; c += 1) board[7][c] = 1;
        const block = chooseBestMove();
        return { win, overline, block };
        """,
    )
    check(gomoku["win"]["over"] and gomoku["win"]["status"] == "黑方获胜", f"五子棋横线五连判胜失败：{gomoku}")
    check(gomoku["win"]["moves"] == "第 9 手" and gomoku["win"]["rejected"], f"五子棋终局锁定错误：{gomoku}")
    check(gomoku["overline"], "五子棋长连应算胜")
    check(gomoku["block"]["row"] == 7 and gomoku["block"]["column"] in (2, 7), f"五子棋 AI 未优先封堵四连：{gomoku}")
    print("  ✓ 五子棋：坐标落子、五连/长连判胜与 AI 封堵")

    # 贪吃蛇：吃食得分、允许进尾格、反向输入队列、结束后不自动重开、大写 WASD
    open_path(driver, base_url, "/games/snake/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return playing === true && snake.length === 3;")
    snake = js(
        driver,
        """
        const results = {};
        startGame();
        food = { x: 8, y: 8 };
        score = 0;
        tick();
        results.eat = { score, length: snake.length };

        startGame();
        snake = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }];
        direction = { x: -1, y: 0 };
        nextDirection = { x: -1, y: 0 };
        food = { x: 0, y: 0 };
        tick();
        results.tail = { alive: playing, head: snake[0], length: snake.length };

        startGame();
        direction = { x: 1, y: 0 };
        nextDirection = { x: 1, y: 0 };
        food = { x: 0, y: 0 };
        setDirection('up');
        setDirection('left');
        const queued = nextDirection;
        tick();
        results.queue = { queued, direction, alive: playing, head: snake[0] };

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'W', bubbles: true }));
        results.upper = nextDirection;

        finishGame();
        const endScore = score;
        setDirection('up');
        results.ended = { overlay: !overlay.hidden, playing, scoreSame: score === endScore };
        results.scoreSaved = Number(localStorage.getItem('snake-best') || 0) >= 0;
        return results;
        """,
    )
    check(snake["eat"] == {"score": 10, "length": 4}, f"贪吃蛇吃食得分/增长错误：{snake}")
    check(snake["tail"]["alive"] and snake["tail"]["head"] == {"x": 4, "y": 5} and snake["tail"]["length"] == 4, f"贪吃蛇不应阻止进入正在移开的尾格：{snake}")
    check(snake["queue"]["queued"] == {"x": 0, "y": -1} and snake["queue"]["direction"] == {"x": 0, "y": -1}, f"贪吃蛇快速反向输入队列错误：{snake}")
    check(snake["queue"]["alive"] and snake["queue"]["head"] == {"x": 7, "y": 7}, f"贪吃蛇快速连按不应撞进颈部：{snake}")
    check(snake["ended"]["overlay"] and not snake["ended"]["playing"], f"贪吃蛇结束后按方向键不应绕过结算：{snake}")
    print("  ✓ 贪吃蛇：吃食、尾格、反向队列与结束状态")

    # 打飞机：敌弹越界回收、护盾挡一次、火力上限与失焦清键
    open_path(driver, base_url, "/games/plane/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'running';")
    plane = js(
        driver,
        """
        resetGame();
        state = 'running';
        enemyBullets = [{ x: 100, y: -30, width: 3, height: 10, vx: 0, vy: -4 }];
        update();
        const cleanup = enemyBullets.length === 0;

        resetGame();
        state = 'running';
        lives = 3;
        shield = shieldDuration;
        hitPlayer();
        const shieldHit = { lives, shield, invincible };
        invincible = 0;
        hitPlayer();
        const realHit = { lives, invincible };

        weaponLevel = 1;
        bullets = [];
        fire();
        const level1 = bullets.length;
        weaponLevel = 10;
        bullets = [];
        fire();
        const level10 = bullets.length;

        keys.arrowleft = true;
        window.dispatchEvent(new Event('blur'));
        const blurCleared = keys.arrowleft === false;
        state = 'over';
        return { cleanup, shieldHit, realHit, level1, level10, blurCleared };
        """,
    )
    check(plane["cleanup"], "打飞机向上飞出的敌弹未被回收")
    check(plane["shieldHit"] == {"lives": 3, "shield": 0, "invincible": 45}, f"打飞机护盾挡击逻辑错误：{plane}")
    check(plane["realHit"] == {"lives": 2, "invincible": 90}, f"打飞机无护盾受击逻辑错误：{plane}")
    check(plane["level1"] == 2 and plane["level10"] == 12, f"打飞机火力弹道数量错误：{plane}")
    check(plane["blurCleared"], "打飞机窗口失焦后按键未清空")
    print("  ✓ 打飞机：敌弹回收、护盾、火力弹道与失焦清键")

    # 2048：合并与单次合并规则、无路可走检测
    open_path(driver, base_url, "/games/2048/index.html")
    js(driver, "startGame();")
    game2048 = js(
        driver,
        """
        function resetBoard() {
          boardEl.querySelectorAll('.tile').forEach(el => el.remove());
          grid = emptyGrid();
          tiles = [];
          score = 0;
          over = false;
          won = false;
          keepPlaying = false;
        }
        resetBoard();
        createTile(0, 0, 2, false);
        createTile(0, 1, 2, false);
        createTile(0, 2, 4, false);
        createTile(0, 3, 4, false);
        move('left');
        const row = grid[0].filter(Boolean).map(t => t.value);
        const merge = { score, firstTwo: row.slice(0, 2), count: row.length };

        resetBoard();
        for (let c = 0; c < 4; c += 1) createTile(0, c, 2, false);
        move('left');
        const row2 = grid[0].filter(Boolean).map(t => t.value);
        const doubleMerge = { score, firstTwo: row2.slice(0, 2) };

        grid = emptyGrid();
        for (let r = 0; r < SIZE; r += 1) {
          for (let c = 0; c < SIZE; c += 1) {
            grid[r][c] = { r, c, value: (r + c) % 2 === 0 ? 2 : 4 };
          }
        }
        const noMove = canMove();
        grid[0][1].value = 2;
        const hasMove = canMove();
        return { merge, doubleMerge, noMove, hasMove };
        """,
    )
    check(game2048["merge"]["score"] == 12 and game2048["merge"]["firstTwo"] == [4, 8], f"2048 合并计分错误：{game2048}")
    check(game2048["doubleMerge"] == {"score": 8, "firstTwo": [4, 4]}, f"2048 同一方块不应连续合并两次：{game2048}")
    check(game2048["noMove"] is False and game2048["hasMove"] is True, f"2048 无路可走判定错误：{game2048}")
    print("  ✓ 2048：合并计分、单次合并与无路可走判定")

    # 打砖块：击砖得分、挡板反弹、过关与生命耗尽
    open_path(driver, base_url, "/games/breakout/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && bricks.length > 0;")
    breakout = js(
        driver,
        """
        const before = bricks.length;
        const brick = bricks[Math.floor(bricks.length / 2)];
        ball.x = brick.x + brick.w / 2;
        ball.y = brick.y + brick.h / 2;
        ball.vx = 50;
        ball.vy = -50;
        stepPhysics(1 / 120);
        const hitBrick = { decreased: bricks.length === before - 1, score };

        paddle.x = W / 2 - paddle.w / 2;
        ball.x = paddle.x + paddle.w / 2;
        ball.y = paddle.y - ball.r + 1;
        ball.vx = 0;
        ball.vy = 200;
        stepPhysics(1 / 120);
        const bounce = { vy: ball.vy, vx: ball.vx };

        newGame();
        bricks = [];
        ball.x = W / 2;
        ball.y = H / 2;
        ball.vx = 0;
        ball.vy = 0;
        state = 'playing';
        stepPhysics(1 / 120);
        const advance = {
          level,
          state,
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
          bricks: bricks.length,
        };

        newGame();
        state = 'playing';
        lives = 1;
        ball.x = W / 2;
        ball.y = H + ball.r + 5;
        ball.vx = 0;
        ball.vy = 100;
        stepPhysics(1 / 120);
        const lost = { state, lives, overlay: !overlay.hidden };
        return { hitBrick, bounce, advance, lost };
        """,
    )
    check(breakout["hitBrick"] == {"decreased": True, "score": 10}, f"打砖块击砖得分错误：{breakout}")
    check(breakout["bounce"]["vy"] < 0, f"打砖块挡板反弹错误：{breakout}")
    check(breakout["advance"]["level"] == 2 and breakout["advance"]["overlay"] and breakout["advance"]["title"] == "第 2 关", f"打砖块过关流程错误：{breakout}")
    check(breakout["advance"]["bricks"] == 6 * 9, f"打砖块第二关砖块数量错误：{breakout}")
    check(breakout["lost"]["state"] == "over" and breakout["lost"]["lives"] == 0 and breakout["lost"]["overlay"], f"打砖块生命耗尽结算错误：{breakout}")
    print("  ✓ 打砖块：击砖、反弹、过关与生命耗尽")

    # 记忆翻牌：真实点击配对/错配翻回、完成结算与切难度重置
    open_path(driver, base_url, "/games/memory/index.html")
    wait_js(driver, "return cards.length === 12 && document.querySelectorAll('#board .card').length === 12;")
    memory_deck = js(
        driver,
        """
        const counts = {};
        cards.forEach(card => { counts[card.symbol] = (counts[card.symbol] || 0) + 1; });
        return { pairs: Object.values(counts).every(v => v === 2), kinds: Object.keys(counts).length };
        """,
    )
    check(memory_deck == {"pairs": True, "kinds": 6}, f"记忆翻牌初始牌组错误：{memory_deck}")
    pair = js(
        driver,
        """
        const seen = new Map();
        for (let i = 0; i < cards.length; i += 1) {
          const symbol = cards[i].symbol;
          if (seen.has(symbol)) return [seen.get(symbol), i];
          seen.set(symbol, i);
        }
        return null;
        """,
    )
    memory_cards = driver.find_elements(By.CSS_SELECTOR, "#board .card")
    memory_cards[pair[0]].click()
    memory_cards[pair[1]].click()
    wait_js(driver, "return matchedPairs === 1 && moves === 1 && lock === false;", timeout=5, message="记忆翻牌相同图案未配对")
    wrong_pair = js(
        driver,
        """
        const unmatched = cards.map((card, index) => ({ card, index })).filter(item => !item.card.matched);
        for (let i = 0; i < unmatched.length; i += 1) {
          for (let j = i + 1; j < unmatched.length; j += 1) {
            if (unmatched[i].card.symbol !== unmatched[j].card.symbol) return [unmatched[i].index, unmatched[j].index];
          }
        }
        return null;
        """,
    )
    memory_cards = driver.find_elements(By.CSS_SELECTOR, "#board .card")
    memory_cards[wrong_pair[0]].click()
    memory_cards[wrong_pair[1]].click()
    wait_js(driver, "return moves === 2 && matchedPairs === 1 && lock === false && firstCard === null && secondCard === null && document.querySelectorAll('#board .card.wrong').length === 0;", timeout=5, message="记忆翻牌错配未翻回")
    last_pair = js(
        driver,
        """
        const remaining = cards.filter(card => !card.matched);
        const symbol = remaining[0].symbol;
        const keep = remaining.filter(card => card.symbol === symbol);
        cards.forEach(card => {
          if (card !== keep[0] && card !== keep[1]) {
            card.matched = true;
            card.el.classList.add('matched');
          }
        });
        matchedPairs = totalPairs - 1;
        moves = 5;
        updateHud();
        return [cards.indexOf(keep[0]), cards.indexOf(keep[1])];
        """,
    )
    memory_cards = driver.find_elements(By.CSS_SELECTOR, "#board .card")
    memory_cards[last_pair[0]].click()
    memory_cards[last_pair[1]].click()
    wait_js(driver, "return matchedPairs === totalPairs && !document.querySelector('#overlay').hidden;", timeout=5, message="记忆翻牌全部配对后未结算")
    memory_done = js(
        driver,
        "return { title: document.querySelector('#overlay-title').textContent.trim(), best: localStorage.getItem('playground-memory-best-easy') };",
    )
    check(memory_done["title"] == "全部配对成功！" and memory_done["best"] == "6", f"记忆翻牌结算/最佳步数错误：{memory_done}")
    js(driver, "document.querySelector('.difficulty-button[data-level=\"hard\"]').click();")
    wait_js(driver, "return cards.length === 20 && moves === 0 && matchedPairs === 0 && lock === false;", message="记忆翻牌切换难度未重置")
    check(js(driver, "return new Set(cards.map(c => c.symbol)).size === 10;"), "记忆翻牌困难难度应有 10 对图案")
    print("  ✓ 记忆翻牌：真实配对/错配、完成结算与难度切换")

    # 打地鼠：命中与收洞双击不破连击、炸弹扣分、结束清理计时器
    open_path(driver, base_url, "/games/whack/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    whack = js(
        driver,
        """
        const normal = moles[0];
        resetMole(normal);
        normal.state = 'up';
        normal.type = 'normal';
        normal.downAt = elapsed + 5000;
        normal.el.className = 'mole up';
        whack(0);
        const first = { score, combo, clicks, hits, moleState: normal.state };
        whack(0);
        const doubleHit = { score, combo, clicks, hits };

        const bomb = moles[1];
        resetMole(bomb);
        bomb.state = 'up';
        bomb.type = 'bomb';
        bomb.downAt = elapsed + 5000;
        bomb.el.className = 'mole up bomb';
        whack(1);
        const bombResult = { score, combo, clicks, hits, moleState: bomb.state };

        end();
        const ended = {
          state,
          overlay: !overlay.hidden,
          cleaned: moles.every(mole => mole.timer === null && mole.state === 'down'),
        };
        return { first, doubleHit, bombResult, ended };
        """,
    )
    check(whack["first"] == {"score": 1, "combo": 1, "clicks": 1, "hits": 1, "moleState": "hit"}, f"打地鼠命中结算错误：{whack}")
    check(whack["doubleHit"] == {"score": 1, "combo": 1, "clicks": 1, "hits": 1}, f"打地鼠收洞期间再次点击不应清零连击：{whack}")
    check(whack["bombResult"]["score"] == 0 and whack["bombResult"]["combo"] == 0 and whack["bombResult"]["clicks"] == 2, f"打地鼠炸弹扣分错误：{whack}")
    check(whack["ended"]["state"] == "over" and whack["ended"]["overlay"] and whack["ended"]["cleaned"], f"打地鼠结束清理错误：{whack}")
    print("  ✓ 打地鼠：命中/双击连击、炸弹扣分与结束清理")

    # 推箱子：墙壁阻挡、撤销、推箱过关与下一关重置
    open_path(driver, base_url, "/games/sokoban/index.html")
    wait_js(driver, "return levelIndex === 0 && boxes.length === 1 && typeof step === 'function';")
    sokoban = js(
        driver,
        """
        const start = { x: player.x, y: player.y, moves, pushes, boxX: boxes[0].x };
        step(0, -1);
        const moved = { x: player.x, y: player.y, moves };
        step(0, -1);
        const blocked = { x: player.x, y: player.y, moves };
        undo();
        const restored = { x: player.x, y: player.y, moves, pushes, boxX: boxes[0].x };
        step(1, 0);
        return {
          start,
          moved,
          blocked,
          restored,
          solved: {
            solved,
            moves,
            pushes,
            boxX: boxes[0].x,
            overlay: !overlay.hidden,
            title: overlayTitle.textContent.trim(),
          },
        };
        """,
    )
    check(sokoban["moved"] == {"x": 3, "y": 1, "moves": 1}, f"推箱子普通移动错误：{sokoban}")
    check(sokoban["blocked"] == {"x": 3, "y": 1, "moves": 1}, f"推箱子撞墙不应移动或计步：{sokoban}")
    check(sokoban["restored"] == sokoban["start"], f"推箱子撤销未完全还原：{sokoban}")
    check(sokoban["solved"]["solved"] and sokoban["solved"]["moves"] == 1 and sokoban["solved"]["pushes"] == 1 and sokoban["solved"]["boxX"] == 5 and sokoban["solved"]["overlay"], f"推箱子过关判定错误：{sokoban}")
    driver.find_element(By.ID, "next").click()
    wait_js(driver, "return levelIndex === 1 && moves === 0 && pushes === 0 && overlay.hidden === true;", message="推箱子下一关未重置")
    check(js(driver, "return boxes.length === 2 && targets.size === 2;"), "推箱子第二关箱子/目标数量错误")
    print("  ✓ 推箱子：墙壁阻挡、撤销、过关与下一关")

    # 点灯：十字翻转、提示清理、按解通关与切换尺寸
    open_path(driver, base_url, "/games/lights-out/index.html")
    wait_js(driver, "return cells.length === 25 && remainingCount() > 0;")
    lights = js(
        driver,
        """
        const before = Array.from(lights);
        const movesBefore = moves;
        press(12);
        const after = Array.from(lights);
        const changed = [];
        for (let i = 0; i < 25; i += 1) {
          if (before[i] !== after[i]) changed.push(i);
        }
        const cross = {
          changed,
          movesDelta: moves - movesBefore,
          remainingDom: Number(document.querySelector('#remaining').textContent),
          remaining: remainingCount(),
        };
        hint();
        const hintShown = document.querySelectorAll('.cell.hint').length === 1;
        newGame();
        const hintCleared = document.querySelectorAll('.cell.hint').length === 0 && hintTimer === null;
        let guard = 0;
        while (!locked && guard < 100) {
          const index = Array.from(solution).findIndex(value => value === 1);
          if (index < 0) break;
          press(index);
          guard += 1;
        }
        const won = {
          locked,
          remaining: remainingCount(),
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
          steps: moves,
          guard,
        };
        return { cross, hintShown, hintCleared, won };
        """,
    )
    check(lights["cross"]["changed"] == [7, 11, 12, 13, 17] and lights["cross"]["movesDelta"] == 1, f"点灯十字翻转错误：{lights}")
    check(lights["cross"]["remainingDom"] == lights["cross"]["remaining"], "点灯剩余灯数 HUD 不同步")
    check(lights["hintShown"] and lights["hintCleared"], f"点灯提示高亮清理失败：{lights}")
    check(lights["won"]["locked"] and lights["won"]["remaining"] == 0 and lights["won"]["overlay"] and lights["won"]["title"] == "全部熄灭！", f"点灯按解通关失败：{lights}")
    js(driver, "document.querySelector('.difficulty-button[data-size=\"4\"]').click();")
    wait_js(driver, "return size === 4 && cells.length === 16 && remainingCount() > 0 && !locked;", message="点灯切换 4×4 失败")
    print("  ✓ 点灯：十字翻转、提示清理、按解通关与尺寸切换")

    # 打字雨：正确敲词、错误键不丢目标、漏词结束
    open_path(driver, base_url, "/games/typing/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    typing = js(
        driver,
        """
        state = 'playing';
        words = [];
        target = null;
        score = 0;
        combo = 0;
        lives = 3;
        correctKeys = 0;
        totalKeys = 0;
        elapsed = 1;
        const w = { text: 'cat', x: 100, y: 100, w: 60, typed: 0, factor: 1, hue: '#fff' };
        words.push(w);
        handleChar('c');
        handleChar('a');
        handleChar('t');
        const correct = {
          destroyed: !words.includes(w),
          score,
          combo,
          correctKeys,
          totalKeys,
          targetCleared: target === null,
        };

        words = [];
        target = null;
        score = 0;
        combo = 0;
        correctKeys = 0;
        totalKeys = 0;
        const v = { text: 'dog', x: 100, y: 100, w: 60, typed: 0, factor: 1, hue: '#fff' };
        words.push(v);
        handleChar('d');
        handleChar('x');
        const afterWrong = { typed: v.typed, combo, totalKeys, correctKeys, stillTarget: target === v };
        handleChar('o');
        handleChar('g');
        const afterFixed = {
          destroyed: !words.includes(v),
          score,
          combo,
          correctKeys,
          totalKeys,
          targetCleared: target === null,
        };

        words = [];
        target = null;
        lives = 1;
        const z = { text: 'fly', x: 100, y: GROUND, w: 60, typed: 0, factor: 1, hue: '#fff' };
        words.push(z);
        loseWord(z);
        return {
          correct,
          afterWrong,
          afterFixed,
          lost: { state, lives, overlay: !overlay.hidden, title: overlayTitle.textContent.trim() },
        };
        """,
    )
    check(typing["correct"] == {"destroyed": True, "score": 30, "combo": 1, "correctKeys": 3, "totalKeys": 3, "targetCleared": True}, f"打字雨敲词计分错误：{typing}")
    check(typing["afterWrong"] == {"typed": 1, "combo": 0, "totalKeys": 2, "correctKeys": 1, "stillTarget": True}, f"打字雨错键处理错误：{typing}")
    check(typing["afterFixed"] == {"destroyed": True, "score": 30, "combo": 1, "correctKeys": 3, "totalKeys": 4, "targetCleared": True}, f"打字雨错键后继续输入错误：{typing}")
    check(typing["lost"]["state"] == "over" and typing["lost"]["lives"] == 0 and typing["lost"]["overlay"], f"打字雨漏词结束错误：{typing}")
    print("  ✓ 打字雨：敲词计分、错键处理与漏词结束")

    # 记忆灯序：完成一关进入下一关、按错结算、切换速度禁用回放
    open_path(driver, base_url, "/games/simon/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playback' && sequence.length === 1 && round === 1;")
    first_seq = js(driver, "const s = sequence.slice(); state = 'input'; inputIndex = 0; press(s[0]); return s;")
    wait_js(driver, "return round === 2 && sequence.length === 2;", timeout=4, message="记忆灯序点对后未进入下一关")
    simon = js(
        driver,
        """
        const prefixOk = sequence[0] === arguments[0][0];
        state = 'input';
        inputIndex = 0;
        press((sequence[0] + 1) % 4);
        return {
          prefixOk,
          state,
          overlay: !overlay.hidden,
          title: document.querySelector('#overlay-title').textContent.trim(),
          score: document.querySelector('#score').textContent.trim(),
          best: JSON.parse(localStorage.getItem('playground-simon-best') || '{}'),
        };
        """,
        first_seq,
    )
    check(simon["prefixOk"], "记忆灯序下一关序列应保留上一关前缀")
    check(simon["state"] == "over" and simon["overlay"] and simon["title"] == "记住了 1 关" and simon["score"] == "1", f"记忆灯序按错结算错误：{simon}")
    check(simon["best"].get("normal", 0) >= 1, f"记忆灯序最佳关卡未保存：{simon}")
    js(driver, "document.querySelector('.difficulty-button[data-mode=\"slow\"]').click();")
    wait_js(driver, "return state === 'ready' && replayButton.disabled === true && !overlay.hidden;", message="记忆灯序切换速度后回放按钮未禁用")
    print("  ✓ 记忆灯序：过关推进、按错结算与速度切换")

    # 弹球对战：页头重新开始、11 分领先 2 分、接球加速
    open_path(driver, base_url, "/games/pong/index.html")
    js(driver, "document.querySelector('#start').click();")
    wait_js(driver, "return state === 'serving' || state === 'playing';")
    driver.find_element(By.ID, "restart").click()
    wait_js(driver, "return state === 'serving' && playerScore === 0 && aiScore === 0 && overlay.hidden === true;", message="弹球对战页头重新开始按钮无效")
    pong = js(
        driver,
        """
        start();
        state = 'playing';
        playerScore = 10;
        aiScore = 10;
        point('player');
        const advantage = { p: playerScore, a: aiScore, state };
        state = 'playing';
        point('player');
        const won = {
          p: playerScore,
          a: aiScore,
          state,
          title: document.querySelector('#overlay-title').textContent.trim(),
          overlay: !overlay.hidden,
        };
        start();
        state = 'playing';
        playerScore = 11;
        aiScore = 10;
        point('ai');
        const tied = { p: playerScore, a: aiScore, state };

        start();
        state = 'playing';
        ball.speed = 300;
        ball.x = 100;
        ball.y = 300;
        deflect({ x: 30, y: 300 - 43, w: 14, h: 86 }, 1);
        const firstSpeed = ball.speed;
        const vx = ball.vx;
        for (let i = 0; i < 120; i += 1) deflect({ x: 30, y: 300 - 43, w: 14, h: 86 }, 1);
        const capped = { speed: ball.speed, max: MODES[mode].max };
        state = 'over';
        return { advantage, won, tied, firstSpeed, vx, capped };
        """,
    )
    check(pong["advantage"] == {"p": 11, "a": 10, "state": "serving"}, f"弹球 11:10 不应结束：{pong}")
    check(pong["won"] == {"p": 12, "a": 10, "state": "over", "title": "你赢了！", "overlay": True}, f"弹球 12:10 应结束：{pong}")
    check(pong["tied"] == {"p": 11, "a": 11, "state": "serving"}, f"弹球 11:11 不应结束：{pong}")
    check(pong["firstSpeed"] > 300 and pong["vx"] > 0, f"弹球接球加速/方向错误：{pong}")
    check(abs(pong["capped"]["speed"] - pong["capped"]["max"]) < 1e-6, f"弹球速度应封顶：{pong}")
    print("  ✓ 弹球对战：重新开始、11 分领先 2 分与接球加速")

    # 数字华容道：可解性、相邻移动、非相邻无效、通关结算与切换尺寸
    open_path(driver, base_url, "/games/slide/index.html")
    wait_js(driver, "return board.length === 16 && !isSolved();")
    slide = js(
        driver,
        """
        function solvable(b, n) {
          const arr = b.filter(value => value !== 0);
          let inversions = 0;
          for (let i = 0; i < arr.length; i += 1) {
            for (let j = i + 1; j < arr.length; j += 1) {
              if (arr[i] > arr[j]) inversions += 1;
            }
          }
          if (n % 2 === 1) return inversions % 2 === 0;
          const blankRowFromBottom = n - Math.floor(b.indexOf(0) / n);
          return (inversions + blankRowFromBottom) % 2 === 1;
        }
        const initial = { solvable: solvable(board, size), time: timeEl.textContent };
        const col = blank % size;
        const row = Math.floor(blank / size);
        const neighbors = [];
        if (col > 0) neighbors.push(blank - 1);
        if (col < size - 1) neighbors.push(blank + 1);
        if (row > 0) neighbors.push(blank - size);
        if (row < size - 1) neighbors.push(blank + size);
        const adjacent = neighbors[0];
        const value = board[adjacent];
        tiles[value].click();
        const moved = { moves, blank, adjacent, targetBlank: board[adjacent] === 0, started };
        const farIndex = [...Array(board.length).keys()].find(index =>
          board[index] !== 0 && Math.abs((index % size) - (blank % size)) + Math.abs(Math.floor(index / size) - Math.floor(blank / size)) > 1
        );
        tiles[board[farIndex]].click();
        const stillSame = moves;

        clearInterval(timer);
        board = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0, 15];
        blank = 14;
        moves = 7;
        solved = false;
        started = true;
        startTime = Date.now() - 2000;
        timer = setInterval(updateTimer, 250);
        moveTile(15);
        const won = {
          solved,
          moves,
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
          timerCleared: timer === null,
          best: JSON.parse(localStorage.getItem('playground-slide-best') || '{}'),
        };
        return { initial, moved, stillSame, won };
        """,
    )
    check(slide["initial"]["solvable"], "数字华容道打乱后必须保证可解")
    check(slide["initial"]["time"] == "0:00", "数字华容道首次移动前不应开始计时")
    check(slide["moved"]["moves"] == 1 and slide["moved"]["blank"] == slide["moved"]["adjacent"] and slide["moved"]["targetBlank"] and slide["moved"]["started"], f"数字华容道相邻滑动错误：{slide}")
    check(slide["stillSame"] == 1, "数字华容道非相邻方块不应移动")
    check(slide["won"]["solved"] and slide["won"]["moves"] == 8 and slide["won"]["overlay"] and slide["won"]["title"] == "拼好了！" and slide["won"]["timerCleared"], f"数字华容道通关结算错误：{slide}")
    check(slide["won"]["best"].get("4") == 8, f"数字华容道最佳步数未保存：{slide}")
    js(driver, "document.querySelector('.difficulty-button[data-size=\"3\"]').click();")
    wait_js(driver, "return size === 3 && board.length === 9 && moves === 0 && solved === false && !isSolved();", message="数字华容道切换 3×3 失败")
    print("  ✓ 数字华容道：可解性、相邻滑动、通关与尺寸切换")

    # 别踩白块：按最低行得分、按错结束、漏块结束
    open_path(driver, base_url, "/games/tiles/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && rows.length > 0;")
    tiles_result = js(
        driver,
        """
        const current = lowestRow();
        tapLane(current.lane);
        const first = { score, state, hitCount: rows.filter(row => row.hit).length };
        const next = lowestRow();
        tapLane((next.lane + 1) % 4);
        const wrong = { state, score, overlay: !overlay.hidden, title: overlayTitle.textContent.trim() };

        start();
        const row = rows[0];
        row.y = H - TILE_H + 1;
        row.hit = false;
        update(0);
        const missed = { state, overlay: !overlay.hidden, title: overlayTitle.textContent.trim() };
        return { first, wrong, missed };
        """,
    )
    check(tiles_result["first"]["score"] == 1 and tiles_result["first"]["state"] == "playing" and tiles_result["first"]["hitCount"] >= 1, f"别踩白块命中得分错误：{tiles_result}")
    check(tiles_result["wrong"]["state"] == "over" and tiles_result["wrong"]["score"] == 1 and tiles_result["wrong"]["overlay"], f"别踩白块按错列结算错误：{tiles_result}")
    check(tiles_result["missed"]["state"] == "over" and tiles_result["missed"]["overlay"], f"别踩白块漏块结算错误：{tiles_result}")
    print("  ✓ 别踩白块：命中得分、按错与漏块结束")

    # 连连看：真实点击消除、外圈绕行、三拐角不可连、重开清空连线
    open_path(driver, base_url, "/games/link/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && remaining === 48;")
    link_pair = js(driver, "const pair = findAvailablePair(); return pair ? [pair.a, pair.b] : null;")
    check(link_pair is not None, "连连看开局没有可连的一对")
    link_cells = driver.find_elements(By.CSS_SELECTOR, "#board .ltile")
    link_cells[link_pair[0]].click()
    link_cells[link_pair[1]].click()
    wait_js(driver, f"return board[{link_pair[0]}] === 0 && board[{link_pair[1]}] === 0 && remaining === 46;", message="连连看点击两个相同图案未消除")
    link = js(
        driver,
        """
        const saved = board.slice();
        board = new Array(rows * cols).fill(1);
        const a = 0;
        const b = cols - 1;
        const outsidePath = findPath(a, b);
        const outside = {
          found: !!outsidePath,
          corners: outsidePath ? outsidePath.length - 2 : 99,
          usesOutside: outsidePath ? outsidePath.some(([x, y]) => x < 0 || x >= cols || y < 0 || y >= rows) : false,
        };
        const blocked = findPath(2 * cols + 2, 2 * cols + 5);
        board = saved;
        drawPath([[0, 0], [0, -1], [cols - 1, -1], [cols - 1, 0]]);
        const hasLine = linesEl.children.length > 0;
        newGame(true);
        return { outside, blockedIsNull: blocked === null, hasLine, linesCleared: linesEl.children.length === 0 };
        """,
    )
    check(link["outside"]["found"] and link["outside"]["corners"] <= 2 and link["outside"]["usesOutside"], f"连连看应允许绕棋盘外圈并最多两个拐角：{link}")
    check(link["blockedIsNull"], "连连看被完全堵住的相同图案不应可连")
    check(link["hasLine"] and link["linesCleared"], "连连看重开应清空旧连线")
    print("  ✓ 连连看：真实消除、外圈绕行与重开清空连线")

    # 24 点：分数求解器、表达式求值、非法输入拒绝与提示不增加连胜
    open_path(driver, base_url, "/games/math24/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    math24 = js(
        driver,
        """
        const solvable = solve24([4, 6, 2, 3]);
        const unsolvable = solve24([1, 1, 1, 1]);
        const fractional = evaluateExpression('8/(3-8/3)');
        const divideZero = Number.isNaN(evaluateExpression('1/(2-2)'));
        nums = [4, 6, 2, 3];
        solutionExpr = '((4*6)*(3-2))';
        exprEl.value = '';
        locked = false;
        hinted = false;
        solved = 0;
        streak = 0;
        best = 0;
        updateHud();
        exprEl.value = '1+2+3+4';
        submit();
        const wrongNumbers = { solved, locked };
        exprEl.value = '12+3+4';
        submit();
        const concatenated = { solved, locked };
        exprEl.value = '4*6*(3-2)';
        submit();
        const good = { solved, locked, streak };
        clearTimeout(nextTimer);

        newPuzzle(true);
        nums = [4, 6, 2, 3];
        solutionExpr = '((4*6)*(3-2))';
        exprEl.value = '';
        locked = false;
        hinted = false;
        solved = 0;
        streak = 0;
        updateHud();
        hint();
        const hintedState = { hinted, streak, hasAnswer: feedbackEl.textContent.includes('参考答案') };
        exprEl.value = '4*6*(3-2)';
        submit();
        clearTimeout(nextTimer);
        return {
          solvable: !!solvable,
          unsolvableIsNull: unsolvable === null,
          fractional,
          divideZero,
          wrongNumbers,
          concatenated,
          good,
          hintedState,
          afterHint: { solved, streak },
        };
        """,
    )
    check(math24["solvable"] and math24["unsolvableIsNull"], f"24 点求解器错误：{math24}")
    check(abs(math24["fractional"] - 24) < 1e-6 and math24["divideZero"], f"24 点表达式求值错误：{math24}")
    check(math24["wrongNumbers"] == {"solved": 0, "locked": False}, f"24 点应拒绝未使用给定数字的算式：{math24}")
    check(math24["concatenated"] == {"solved": 0, "locked": False}, f"24 点应拒绝拼接数字：{math24}")
    check(math24["good"] == {"solved": 1, "locked": True, "streak": 1}, f"24 点正确算式结算错误：{math24}")
    check(math24["hintedState"] == {"hinted": True, "streak": 0, "hasAnswer": True}, f"24 点提示显示错误：{math24}")
    check(math24["afterHint"] == {"solved": 1, "streak": 0}, f"24 点看提示后提交不应增加连胜：{math24}")
    print("  ✓ 24 点：求解器、求值、输入校验与提示连胜")

    # 小鸟冲冲：拍翅起飞、过管计分与撞地结束
    open_path(driver, base_url, "/games/flappy/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'waiting' && overlay.hidden === true;")
    flappy = js(
        driver,
        """
        const before = state;
        flap();
        const flapState = { state, vy: bird.vy };
        newGame(true);
        flap();
        pipes = [{ x: BIRD_X - PIPE_W - 1, top: 160, scored: false }];
        step(0.01);
        const scored = { score, state };
        newGame(true);
        flap();
        bird.y = FLOOR + 10;
        bird.vy = 120;
        step(0.01);
        const ground = { state, overlay: !overlay.hidden, title: overlayTitle.textContent.trim() };
        return { before, flapState, scored, ground };
        """,
    )
    check(flappy["before"] == "waiting" and flappy["flapState"]["state"] == "playing" and flappy["flapState"]["vy"] < 0, f"小鸟冲冲拍翅错误：{flappy}")
    check(flappy["scored"] == {"score": 1, "state": "playing"}, f"小鸟冲冲过管计分错误：{flappy}")
    check(flappy["ground"]["state"] == "over" and flappy["ground"]["overlay"] and flappy["ground"]["title"] == "游戏结束", f"小鸟冲冲撞地结束错误：{flappy}")
    print("  ✓ 小鸟冲冲：拍翅起飞、过管计分与撞地结束")

    # 见缝插针：插针得分、撞针结束、每 6 根反向加速
    open_path(driver, base_url, "/games/needles/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    needles = js(
        driver,
        """
        newGame(true);
        needles = [];
        score = 0;
        state = 'playing';
        flying = { tipY: CY + R + 1 };
        step(0.01);
        const success = { score, needles: needles.length, state };

        newGame(true);
        needles = [{ offset: BOTTOM_ANGLE - rotation, pop: 0 }];
        score = 5;
        state = 'playing';
        flying = { tipY: CY + R + 0.1 };
        step(0.001);
        const clash = { score, state, overlay: !overlay.hidden, title: overlayTitle.textContent.trim() };

        newGame(true);
        score = 0;
        const base = DIFFICULTIES[difficulty].baseSpeed;
        for (let i = 0; i < 6; i += 1) {
          needles = [];
          state = 'playing';
          flying = { tipY: CY + R + 0.1 };
          step(0.001);
        }
        const six = { score, direction, speed, base, sticks: sticksSinceChange };
        return { success, clash, six };
        """,
    )
    check(needles["success"] == {"score": 1, "needles": 1, "state": "playing"}, f"见缝插针成功插针错误：{needles}")
    check(needles["clash"] == {"score": 5, "state": "over", "overlay": True, "title": "撞针了！"}, f"见缝插针撞针判定错误：{needles}")
    check(needles["six"]["score"] == 6 and needles["six"]["direction"] == -1 and needles["six"]["speed"] > needles["six"]["base"] and needles["six"]["sticks"] == 0, f"见缝插针每 6 根反向加速错误：{needles}")
    print("  ✓ 见缝插针：插针得分、撞针结束与反向加速")

    # 泡泡龙：三连消除、悬空掉落、三连清盘与警戒线
    open_path(driver, base_url, "/games/bubble/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && remaining > 0;")
    bubble = js(
        driver,
        """
        newGame(true);
        grid = Array.from({ length: SNAP_ROWS }, () => new Array(COLS).fill(null));
        grid[0][0] = 0;
        grid[0][1] = 0;
        grid[0][2] = 0;
        grid[1][0] = 1;
        const cluster = findCluster(0, 0, 0);
        score = 0;
        popCells(cluster);
        const dropped = removeFloating();
        const floating = {
          cluster: cluster.length,
          dropped,
          score,
          cleared: grid[0][0] === null && grid[1][0] === null,
        };

        newGame(true);
        grid = Array.from({ length: SNAP_ROWS }, () => new Array(COLS).fill(null));
        grid[0][4] = 0;
        grid[0][5] = 0;
        remaining = 2;
        const center = cellCenter(0, 6);
        flying = { x: center.x, y: center.y + 12, vx: 0, vy: 0, color: 0 };
        state = 'playing';
        snapFlying();
        const snap = {
          state,
          score,
          remaining,
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
          cells: countRemaining(),
          colors: presentColors().length,
        };

        grid = Array.from({ length: SNAP_ROWS }, () => new Array(COLS).fill(null));
        grid[15][0] = 0;
        const low = anyTooLow();
        return { floating, snap, low };
        """,
    )
    check(bubble["floating"] == {"cluster": 3, "dropped": 1, "score": 50, "cleared": True}, f"泡泡龙三连/掉落计分错误：{bubble}")
    check(bubble["snap"] == {"state": "over", "score": 30, "remaining": 0, "overlay": True, "title": "全部消除！", "cells": 0, "colors": 0}, f"泡泡龙三连清盘结算错误：{bubble}")
    check(bubble["low"] is True, "泡泡龙越过警戒线检测失败")
    print("  ✓ 泡泡龙：三连消除、悬空掉落与警戒线")

    # 纸牌接龙：自动收牌撤销不丢牌、收牌区可移回牌列、堆叠规则
    open_path(driver, base_url, "/games/solitaire/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && stock.length + waste.length === 24;")
    solitaire = js(
        driver,
        """
        newGame(true);
        foundations = { S: [], H: [], D: [], C: [] };
        waste = [{ id: 'S1', suit: 'S', rank: 1, faceUp: true }];
        tableau = [[], [], [], [], [], [], []];
        stock = [];
        moves = 0;
        history = [];
        autoCollect();
        const autoDone = { foundation: foundations.S.length, waste: waste.length, moves };
        undo();
        const undone = {
          foundation: foundations.S.length,
          waste: waste.length,
          moves,
          cardId: waste[0] && waste[0].id,
        };

        newGame(true);
        foundations = { S: [{ id: 'SK', suit: 'S', rank: 13, faceUp: true }], H: [], D: [], C: [] };
        tableau = [[], [], [], [], [], [], []];
        waste = [];
        stock = [];
        history = [];
        moves = 0;
        onFoundationClick('S');
        const selected = selection && selection.type === 'foundation' && selectedCards()[0].id === 'SK';
        moveSelectionToTableau(0);
        const movedBack = {
          tableau: tableau[0].length,
          foundation: foundations.S.length,
          cardId: tableau[0][0] && tableau[0][0].id,
        };
        undo();
        const afterUndo = { tableau: tableau[0].length, foundation: foundations.S.length };

        const red7 = { suit: 'H', rank: 7 };
        const black8 = { suit: 'S', rank: 8 };
        const red8 = { suit: 'D', rank: 8 };
        return {
          autoDone,
          undone,
          selected,
          movedBack,
          afterUndo,
          stack: { redOnBlack: canStack(red7, black8), redOnRed: canStack(red7, red8) },
        };
        """,
    )
    check(solitaire["autoDone"] == {"foundation": 1, "waste": 0, "moves": 1}, f"纸牌接龙自动收牌错误：{solitaire}")
    check(solitaire["undone"] == {"foundation": 0, "waste": 1, "moves": 0, "cardId": "S1"}, f"纸牌接龙自动收牌撤销丢牌：{solitaire}")
    check(solitaire["selected"] and solitaire["movedBack"] == {"tableau": 1, "foundation": 0, "cardId": "SK"}, f"纸牌接龙收牌区移回牌列失败：{solitaire}")
    check(solitaire["afterUndo"] == {"tableau": 0, "foundation": 1}, f"纸牌接龙收牌区移回撤销失败：{solitaire}")
    check(solitaire["stack"] == {"redOnBlack": True, "redOnRed": False}, f"纸牌接龙堆叠规则错误：{solitaire}")
    print("  ✓ 纸牌接龙：自动收牌撤销、收牌区移回与堆叠规则")

    # 西洋跳棋：王连跳与升王标记回归
    open_path(driver, base_url, "/games/checkers/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    checkers = js(
        driver,
        """
        const b = new Int8Array(64);
        b[2 * 8 + 2] = WHITE + 2; // 白王
        b[3 * 8 + 3] = BLACK;
        b[5 * 8 + 5] = BLACK;
        const firstMoves = getStepMoves(b, WHITE, null);
        const first = firstMoves.find(move => move.from === 18 && move.to === 36);
        const step1 = first ? applyStep(b, first, WHITE) : null;
        const secondMoves = step1 ? getStepMoves(step1.board, WHITE, step1.chain) : [];
        const second = secondMoves.find(move => move.from === 36 && move.to === 54 && move.mid === 45);
        const step2 = second ? applyStep(step1.board, second, WHITE) : null;

        const kb = new Int8Array(64);
        kb[2 * 8 + 2] = WHITE + 2;
        const kingMove = getStepMoves(kb, WHITE, null)[0];
        const kingResult = applyStep(kb, kingMove, WHITE);

        const pb = new Int8Array(64);
        pb[1 * 8 + 1] = BLACK;
        const promoMove = getStepMoves(pb, BLACK, null).find(move => move.to === 0);
        const promoResult = applyStep(pb, promoMove, BLACK);
        return {
          first: !!first,
          chain: step1 && step1.chain,
          nextAfterFirst: step1 && step1.nextPlayer,
          second: !!second,
          nextAfterSecond: step2 && step2.nextPlayer,
          kingPromoted: kingResult.promoted,
          crown: { promoted: promoResult.promoted, piece: promoResult.board[0], nextPlayer: promoResult.nextPlayer },
        };
        """,
    )
    check(checkers["first"] and checkers["chain"] == 36 and checkers["nextAfterFirst"] == 2, f"西洋跳棋王跳吃后必须继续连跳：{checkers}")
    check(checkers["second"] and checkers["nextAfterSecond"] == 1, f"西洋跳棋王第二次连跳后应换手：{checkers}")
    check(checkers["kingPromoted"] is False, f"西洋跳棋王普通走子不应标记升王：{checkers}")
    check(checkers["crown"] == {"promoted": True, "piece": 3, "nextPlayer": 2}, f"西洋跳棋兵到底线应升王并换手：{checkers}")
    print("  ✓ 西洋跳棋：王连跳、升王标记与换手回归")

    # 黑白棋：官方初始布局与黑方合法点回归
    open_path(driver, base_url, "/games/reversi/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing';")
    reversi = js(
        driver,
        """
        const legal = legalMoves(board, BLACK).slice().sort((a, b) => a - b);
        const expected = [2 + 3 * 8, 3 + 2 * 8, 4 + 5 * 8, 5 + 4 * 8].sort((a, b) => a - b);
        return {
          layout: [board[27], board[28], board[35], board[36]],
          legal,
          expected,
        };
        """,
    )
    check(reversi["layout"] == [2, 1, 1, 2], f"黑白棋官方初始布局错误（应 d4/e5 白、e4/d5 黑）：{reversi}")
    check(reversi["legal"] == reversi["expected"], f"黑白棋黑方开局合法点错误：{reversi}")
    print("  ✓ 黑白棋：官方初始布局与合法点回归")

    # 扫雷：胜利后自动插旗与剩余雷数同步
    open_path(driver, base_url, "/games/minesweeper/index.html")
    wait_js(driver, "return cells.length === 81;")
    minesweeper = js(
        driver,
        """
        createBoard();
        cells[0].mine = true;
        cells[1].mine = true;
        mineTotal = 2;
        flags = 0;
        updateMineCount();
        win();
        return {
          mines: document.querySelector('#mines').textContent.trim(),
          flags,
          flagged: cells[0].flagged && cells[1].flagged,
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
        };
        """,
    )
    check(minesweeper["mines"] == "0" and minesweeper["flags"] == 2 and minesweeper["flagged"] and minesweeper["overlay"], f"扫雷胜利后剩余雷数未同步：{minesweeper}")
    print("  ✓ 扫雷：胜利自动插旗与雷数同步")

    # 数独：默认难度给定数符合目标且唯一解
    open_path(driver, base_url, "/games/sudoku/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && puzzle.some(v => v !== 0);", timeout=10)
    sudoku = js(
        driver,
        """
        let givens = 0;
        for (let i = 0; i < 81; i += 1) if (puzzle[i] !== 0) givens += 1;
        return { givens, target: LEVELS[level].givens, unique: countSolutions(puzzle, 2) === 1 };
        """,
    )
    check(sudoku["unique"], "数独题目应保证唯一解")
    check(sudoku["givens"] == sudoku["target"], f"数独给定数未达到难度目标：{sudoku}")
    print("  ✓ 数独：给定数目标与唯一解回归")

    # 二十一点：3:2 精确赔率、牌堆耗尽不重复、软 17 停牌
    open_path(driver, base_url, "/games/blackjack/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'betting';")
    blackjack = js(
        driver,
        """
        const card = (rank, suit = 'S') => ({ rank, suit });
        state = 'dealer';
        chips = 75;
        bet = 25;
        wins = 0;
        losses = 0;
        pushes = 0;
        playerCards = [card(1, 'S'), card(13, 'H')];
        dealerCards = [card(10, 'C'), card(9, 'D')];
        holeRevealed = true;
        settle();
        const natural = { chips, wins, display: chipsEl.textContent.trim() };

        state = 'dealer';
        chips = 90;
        bet = 10;
        pushes = 0;
        playerCards = [card(10, 'S'), card(10, 'H')];
        dealerCards = [card(10, 'C'), card(11, 'D')];
        holeRevealed = true;
        settle();
        const push = { chips, pushes };

        playerCards = [card(1, 'S')];
        dealerCards = [card(2, 'H')];
        deck = [];
        const a = drawCard();
        const b = drawCard();
        const all = [...playerCards, ...dealerCards, a, b].map(card => `${card.suit}${card.rank}`);
        const unique = new Set(all).size === 4;

        const soft17 = handValue([card(1, 'S'), card(6, 'H')]);
        return { natural, push, unique, soft17 };
        """,
    )
    check(blackjack["natural"] == {"chips": 137.5, "wins": 1, "display": "137.5"}, f"二十一点黑杰克应按 3:2 精确赔 37.5：{blackjack}")
    check(blackjack["push"] == {"chips": 100, "pushes": 1}, f"二十一点平局退注错误：{blackjack}")
    check(blackjack["unique"] and blackjack["soft17"] == 17, f"二十一点牌堆去重/软 17 错误：{blackjack}")
    print("  ✓ 二十一点：3:2 精确赔率、牌堆去重与软 17")

    # 太空侵略者：多敌弹命中玩家不崩溃、波次提示独立计时
    open_path(driver, base_url, "/games/invaders/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && lives === 3;")
    invaders = js(
        driver,
        """
        newGame(true);
        state = 'playing';
        lives = 3;
        player.x = 244;
        enemyBullets = [
          { x: 244, y: 80, w: 4, h: 12, vy: 0 },
          { x: 244, y: PLAYER_Y - 10, w: 4, h: 12, vy: 100 },
        ];
        step(0.01);
        const multi = { lives, state, bullets: enemyBullets.length, overlay: !overlay.hidden };
        newGame(true);
        elapsed = 12;
        nextWave();
        const waveState = { wave, bannerVisible: elapsed - waveStart < 1.8, waveStart };
        return { multi, wave: waveState };
        """,
    )
    check(invaders["multi"] == {"lives": 2, "state": "playing", "bullets": 0, "overlay": False}, f"太空侵略者多敌弹命中崩溃/结算错误：{invaders}")
    check(invaders["wave"] == {"wave": 2, "bannerVisible": True, "waveStart": 12}, f"太空侵略者波次提示计时错误：{invaders}")
    print("  ✓ 太空侵略者：多敌弹命中与波次提示回归")

    # 点格棋：双人模式双方都能落子计分与终局
    open_path(driver, base_url, "/games/dots/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && mode === 'ai';")
    driver.find_element(By.CSS_SELECTOR, '#mode-picker button[data-mode="pvp"]').click()
    wait_js(driver, "return state === 'playing' && mode === 'pvp' && turn === 1;")
    driver.find_element(By.CSS_SELECTOR, 'button.edge.h[data-r="0"][data-c="0"]').click()
    wait_js(driver, "return hEdges[0] === 1 && turn === 2 && moves === 1;", message="点格棋玩家一落子失败")
    enabled_after_p1 = js(driver, "return [...document.querySelectorAll('.edge')].filter(el => !el.disabled).length;")
    check(enabled_after_p1 > 0, "点格棋双人模式轮到玩家二时所有边都被禁用")
    driver.find_element(By.CSS_SELECTOR, 'button.edge.h[data-r="0"][data-c="1"]').click()
    wait_js(driver, "return hEdges[1] === 2 && turn === 1 && moves === 2;", message="点格棋双人模式玩家二无法落子")
    dots_pvp = js(
        driver,
        """
        mode = 'pvp';
        newGame(true);
        placeEdge('h', 0, 0, 1);
        placeEdge('v', 0, 0, 1);
        placeEdge('v', 0, 1, 1);
        playEdge('h', 1, 0);
        // 玩家一占格后继续落子；画一条非成格边换手给玩家二
        playEdge('h', 0, 2);
        const turnAfterMiss = turn;
        // 给玩家二摆好方格 (0,3) 的另外三边，第四边由玩家二画线完成
        placeEdge('h', 0, 3, 2);
        placeEdge('h', 1, 3, 2);
        placeEdge('v', 0, 3, 2);
        playEdge('v', 0, 4);
        const p2Claim = { turn, p2Score, p1Score, moves };
        return { turnAfterMiss, p2Claim };
        """,
    )
    check(dots_pvp["turnAfterMiss"] == 2, f"点格棋双人模式未换手：{dots_pvp}")
    check(dots_pvp["p2Claim"]["turn"] == 2 and dots_pvp["p2Claim"]["p2Score"] == 1, f"点格棋双人模式玩家二围格计分/继续落子错误：{dots_pvp}")
    print("  ✓ 点格棋：双人模式双端落子、计分与额外回合")

    assert_no_browser_errors(driver, "扩展规则测试")



def test_new_games_rules(driver, base_url):
    """新增四款游戏（猜词、青蛙过河、播棋、海战棋）的浏览器规则测试。"""

    # 猜词：重复字母计分、非法词拒绝、屏幕键盘输入与猜中/失败结算
    open_path(driver, base_url, "/games/wordle/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && guesses.length === 0;")
    wordle = js(
        driver,
        """
        return {
          allCorrect: evaluateGuess('crane', 'crane'),
          duplicate: evaluateGuess('paper', 'apple'),
          duplicateAbsent: evaluateGuess('epppp', 'apple'),
          dictOk: WORDS.length > 100 && new Set(WORDS).size === WORDS.length && WORDS.every(w => w.length === 5 && /^[a-z]+$/.test(w)),
        };
        """,
    )
    check(wordle["allCorrect"] == ["correct", "correct", "correct", "correct", "correct"], f"猜词全对反馈错误：{wordle}")
    check(wordle["duplicate"] == ["present", "present", "correct", "present", "absent"], f"猜词重复字母反馈错误：{wordle}")
    check(wordle["duplicateAbsent"] == ["present", "correct", "correct", "absent", "absent"], f"猜词重复字母数量限制错误：{wordle}")
    check(wordle["dictOk"], f"猜词内置词库格式异常：{wordle}")

    js(driver, "secret = 'crane'; guesses = []; current = ''; state = 'playing'; overlay.hidden = true; render();")
    for letter in ("z", "z", "z", "z", "z"):
        driver.find_element(By.CSS_SELECTOR, f'.key[data-key="{letter}"]').click()
    driver.find_element(By.CSS_SELECTOR, '.key[data-key="enter"]').click()
    wait_js(driver, "return guesses.length === 0 && feedbackEl.textContent.includes('不在内置词库');", message="猜词未拒绝词库外单词")
    for _ in range(5):
        driver.find_element(By.CSS_SELECTOR, '.key[data-key="backspace"]').click()
    wait_js(driver, "return current.length === 0;")
    for letter in ("c", "r", "a", "n", "e"):
        driver.find_element(By.CSS_SELECTOR, f'.key[data-key="{letter}"]').click()
    driver.find_element(By.CSS_SELECTOR, '.key[data-key="enter"]').click()
    wait_js(driver, "return state === 'over' && guesses.length === 1 && overlay.hidden === false;", message="猜词猜中后未结算")
    wordle_win = js(
        driver,
        """
        return {
          title: overlayTitle.textContent.trim(),
          best: localStorage.getItem('playground-wordle-best'),
          correctCells: document.querySelectorAll('.wcell.correct').length,
        };
        """,
    )
    check(wordle_win == {"title": "一发猜中！", "best": "1", "correctCells": 5}, f"猜词猜中结算/最佳成绩错误：{wordle_win}")
    wordle_lose = js(
        driver,
        """
        newGame(true);
        secret = 'crane';
        for (const word of ['about', 'above', 'actor', 'adult', 'after']) {
          current = word;
          submit();
        }
        current = 'again';
        submit();
        return {
          state,
          title: overlayTitle.textContent.trim(),
          guesses: guesses.length,
          reveals: overlayCopy.textContent.includes('CRANE'),
          overlay: !overlay.hidden,
        };
        """,
    )
    check(wordle_lose == {"state": "over", "title": "机会用完了", "guesses": 6, "reveals": True, "overlay": True}, f"猜词六次失败结算错误：{wordle_lose}")
    print("  ✓ 猜词：重复字母反馈、词库校验、屏幕键盘与胜负结算")

    # 青蛙过河：车流/落水/浮木漂移、回家得分、五家过关与游戏结束
    open_path(driver, base_url, "/games/frogger/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && frog.row === 12;")
    frogger = js(
        driver,
        """
        newGame(true);
        cars = [];
        logs = [];
        const start = { row: frog.row, x: frog.x, score };
        moveFrog('up');
        const road = { row: frog.row, score, state };

        frog = { x: 120, row: 8 };
        cars = [{ row: 8, x: 100, w: 80, speed: 0 }];
        lives = 3;
        state = 'playing';
        step(0.01);
        const carHit = { lives, row: frog.row, state };

        cars = [];
        logs = [];
        frog = { x: 120, row: 4 };
        lives = 2;
        state = 'playing';
        step(0.01);
        const riverDeath = { lives, row: frog.row, state };

        logs = [{ row: 4, x: 80, w: 120, speed: 40 }];
        cars = [];
        frog = { x: 100, row: 4 };
        lives = 1;
        state = 'playing';
        step(0.1);
        const carried = { x: frog.x, lives, state };

        logs = [];
        cars = [];
        lives = 1;
        homes = [false, false, false, false, false];
        level = 1;
        score = 0;
        frog = { x: 1 * CELL + CELL / 2, row: 1 };
        state = 'playing';
        moveFrog('up');
        const home = { filled: homes[0], score, row: frog.row, state };

        homes = [true, true, true, true, false];
        score = 0;
        frog = { x: 9 * CELL + CELL / 2, row: 1 };
        state = 'playing';
        moveFrog('up');
        const nextLevel = { level, filled: homes.filter(Boolean).length, row: frog.row };

        lives = 1;
        state = 'playing';
        frog = { x: 2 * CELL + CELL / 2, row: 1 };
        moveFrog('up');
        const badHome = { lives, state, overlay: !overlay.hidden, title: overlayTitle.textContent.trim() };
        return { start, road, carHit, riverDeath, carried, home, nextLevel, badHome };
        """,
    )
    check(frogger["start"] == {"row": 12, "x": 220, "score": 0}, f"青蛙过河初始位置错误：{frogger}")
    check(frogger["road"] == {"row": 11, "score": 10, "state": "playing"}, f"青蛙过河向上移动得分错误：{frogger}")
    check(frogger["carHit"] == {"lives": 2, "row": 12, "state": "playing"}, f"青蛙过河撞车处理错误：{frogger}")
    check(frogger["riverDeath"] == {"lives": 1, "row": 12, "state": "playing"}, f"青蛙过河落水处理错误：{frogger}")
    check(frogger["carried"]["x"] > 100 and frogger["carried"]["lives"] == 1 and frogger["carried"]["state"] == "playing", f"青蛙过河浮木漂移错误：{frogger}")
    check(frogger["home"] == {"filled": True, "score": 60, "row": 12, "state": "playing"}, f"青蛙过河回家得分/重置错误：{frogger}")
    check(frogger["nextLevel"] == {"level": 2, "filled": 0, "row": 12}, f"青蛙过河五家过关错误：{frogger}")
    check(frogger["badHome"]["lives"] == 0 and frogger["badHome"]["state"] == "over" and frogger["badHome"]["overlay"], f"青蛙过河撞灌木结束错误：{frogger}")
    print("  ✓ 青蛙过河：车流、落水、浮木、回家与过关")

    # 播棋：播种与跳过对手仓库、空坑吃子、额外回合、终局收子与 AI
    open_path(driver, base_url, "/games/mancala/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && pits[0] === 4 && pits[13] === 0;")
    driver.find_element(By.CSS_SELECTOR, '#mode-picker button[data-mode="pvp"]').click()
    wait_js(driver, "return state === 'playing' && mode === 'pvp' && turn === 1;")
    driver.find_element(By.CSS_SELECTOR, '.pit[data-index="0"]').click()
    wait_js(driver, "return pits[0] === 0 && moves === 1 && turn === 2;", message="播棋玩家一落子/换手失败")
    enabled_top = js(driver, "return [...document.querySelectorAll('.pit')].filter(el => !el.disabled && Number(el.dataset.index) >= 7).length;")
    check(enabled_top > 0, "播棋双人模式玩家二无坑可点")
    driver.find_element(By.CSS_SELECTOR, '.pit[data-index="12"]').click()
    wait_js(driver, "return moves === 2 && turn === 1 && pits[13] === 1;", message="播棋双人模式玩家二落子失败")
    mancala = js(
        driver,
        """
        mode = 'pvp';
        newGame(true);
        const initial = pits.slice();
        const basicMove = simulateMove(pits, 1, 0);
        const basic = {
          sourceUnchanged: JSON.stringify(pits) === JSON.stringify(initial),
          pit0: basicMove.pits[0],
          pit1: basicMove.pits[1],
          pit4: basicMove.pits[4],
          last: basicMove.last,
          extra: basicMove.extra,
          captured: basicMove.captured,
        };

        const extraPits = new Array(14).fill(0);
        extraPits[5] = 1;
        const extraMove = simulateMove(extraPits, 1, 5);

        const skipPits = new Array(14).fill(0);
        skipPits[5] = 9;
        const skipMove = simulateMove(skipPits, 1, 5);

        const capturePits = new Array(14).fill(0);
        capturePits[2] = 1;
        capturePits[9] = 5;
        const captureMove = simulateMove(capturePits, 1, 2);

        newGame(true);
        pits = new Array(14).fill(1);
        pits[6] = 0;
        pits[13] = 0;
        pits[7] = 1;
        for (let i = 9; i <= 12; i += 1) pits[i] = 1;
        pits = new Array(14).fill(0);
        pits[0] = 1;
        pits[5] = 1;
        pits[7] = 1;
        turn = 1;
        moves = 0;
        state = 'playing';
        const extraResult = applyMove(1, 5);
        const afterExtra = { turn, moves, store: pits[6], extra: extraResult.extra, ended: extraResult.ended };

        pits = new Array(14).fill(0);
        pits[0] = 1;
        pits[1] = 1;
        pits[7] = 1;
        turn = 1;
        moves = 0;
        state = 'playing';
        const normalResult = applyMove(1, 0);
        const afterNormal = { turn, moves, extra: normalResult.extra, pit1: pits[1] };

        pits = new Array(14).fill(0);
        pits[5] = 1;
        pits[7] = 3;
        pits[8] = 2;
        turn = 1;
        moves = 0;
        state = 'playing';
        const endResult = applyMove(1, 5);
        const ended = {
          state,
          p1: pits[6],
          p2: pits[13],
          ended: endResult.ended,
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
        };

        mode = 'ai';
        newGame(true);
        pits = new Array(14).fill(0);
        pits[12] = 1;
        const aiChoice = chooseAIMove();
        return {
          basic,
          extra: { last: extraMove.last, store: extraMove.pits[6], extra: extraMove.extra },
          skip: { last: skipMove.last, captured: skipMove.captured, store: skipMove.pits[6], oppStore: skipMove.pits[13], pit1: skipMove.pits[1], pit11: skipMove.pits[11] },
          capture: { last: captureMove.last, captured: captureMove.captured, store: captureMove.pits[6], pit3: captureMove.pits[3], pit9: captureMove.pits[9] },
          afterExtra,
          afterNormal,
          ended,
          aiChoice,
        };
        """,
    )
    check(mancala["basic"] == {"sourceUnchanged": True, "pit0": 0, "pit1": 5, "pit4": 5, "last": 4, "extra": False, "captured": 0}, f"播棋基础播种错误：{mancala}")
    check(mancala["extra"] == {"last": 6, "store": 1, "extra": True}, f"播棋落进自己仓库额外回合错误：{mancala}")
    check(mancala["skip"] == {"last": 1, "captured": 2, "store": 3, "oppStore": 0, "pit1": 0, "pit11": 0}, f"播棋跳过对手仓库/空坑吃子错误：{mancala}")
    check(mancala["capture"] == {"last": 3, "captured": 6, "store": 6, "pit3": 0, "pit9": 0}, f"播棋空坑吃子错误：{mancala}")
    check(mancala["afterExtra"] == {"turn": 1, "moves": 1, "store": 1, "extra": True, "ended": False}, f"播棋额外回合状态错误：{mancala}")
    check(mancala["afterNormal"] == {"turn": 2, "moves": 1, "extra": False, "pit1": 2}, f"播棋普通换手错误：{mancala}")
    check(mancala["ended"] == {"state": "over", "p1": 1, "p2": 5, "ended": True, "overlay": True, "title": "玩家二获胜！"}, f"播棋终局收子/胜负错误：{mancala}")
    check(mancala["aiChoice"] == 12, f"播棋 AI 应选择能落进仓库的坑：{mancala}")
    print("  ✓ 播棋：播种规则、空坑吃子、额外回合、终局与 AI")

    # 海战棋：舰队部署合法性、真实点击开火、命中/击沉/胜利与 AI 追击
    open_path(driver, base_url, "/games/battleship/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && enemyShips.length === 5 && playerShips.length === 5;")
    fleet = js(
        driver,
        """
        function validFleet(ships) {
          if (ships.length !== 5) return false;
          const sizes = ships.map(ship => ship.size).sort((a, b) => b - a);
          if (JSON.stringify(sizes) !== JSON.stringify(FLEET)) return false;
          const all = [];
          for (const ship of ships) {
            if (ship.cells.length !== ship.size) return false;
            const rows = ship.cells.map(cell => Math.floor(cell / SIZE));
            const cols = ship.cells.map(cell => cell % SIZE);
            const sameRow = rows.every(r => r === rows[0]);
            const sameCol = cols.every(c => c === cols[0]);
            if (!sameRow && !sameCol) return false;
            if (sameRow) {
              const sorted = ship.cells.slice().sort((a, b) => a - b);
              for (let i = 1; i < sorted.length; i += 1) if (sorted[i] !== sorted[i - 1] + 1) return false;
            } else {
              const sortedRows = rows.slice().sort((a, b) => a - b);
              for (let i = 1; i < sortedRows.length; i += 1) if (sortedRows[i] !== sortedRows[i - 1] + 1) return false;
            }
            for (const cell of ship.cells) {
              if (!Number.isInteger(cell) || cell < 0 || cell >= SIZE * SIZE) return false;
              all.push(cell);
            }
          }
          return all.length === 17 && new Set(all).size === 17;
        }
        const randomOk = Array.from({ length: 15 }, () => validFleet(randomFleet())).every(Boolean);
        return {
          initial: validFleet(playerShips) && validFleet(enemyShips),
          randomOk,
          occupied: new Set(playerShips.flatMap(ship => ship.cells)).size,
        };
        """,
    )
    check(fleet == {"initial": True, "randomOk": True, "occupied": 17}, f"海战棋舰队部署校验失败：{fleet}")

    target_index = js(driver, "return enemyShips[0].cells[0];")
    driver.find_element(By.CSS_SELECTOR, f'#enemy-board .bcell[data-index="{target_index}"]').click()
    wait_js(driver, f"return totalPlayerShots === 1 && (enemyShots[{target_index}] === 2 || enemyShots[{target_index}] === 3);", message="海战棋点击敌方格开火失败")
    battleship = js(
        driver,
        """
        clearAI();
        state = 'playing';
        turn = 1;
        enemyShips = [{ size: 3, cells: [0, 1, 2], hits: 0, sunk: false }];
        enemyShots = new Uint8Array(100);
        totalPlayerShots = 0;
        playerHits = 0;
        const miss = shootEnemy(50);
        clearTimeout(aiTimer);
        turn = 1;
        state = 'playing';
        const repeat = shootEnemy(50);
        const hit1 = shootEnemy(0);
        clearTimeout(aiTimer);
        turn = 1;
        state = 'playing';
        const hit2 = shootEnemy(1);
        clearTimeout(aiTimer);
        turn = 1;
        state = 'playing';
        const sunk = shootEnemy(2);
        const win = {
          state,
          overlay: !overlay.hidden,
          title: overlayTitle.textContent.trim(),
          sunkCell: enemyShots[2],
          left: document.querySelector('#enemy-left').textContent.trim(),
        };

        newGame(true);
        clearAI();
        playerShips = [{ size: 2, cells: [0, 10], hits: 0, sunk: false }];
        playerShots = new Uint8Array(100);
        aiQueue = [0];
        aiHuntIndex = 0;
        state = 'playing';
        turn = 2;
        const aiHit = aiShoot();
        const targeted = {
          result: aiHit.result,
          hit: playerShots[0],
          queued: aiQueue.includes(1) || aiQueue.includes(10),
        };
        playerShots = new Uint8Array(100);
        playerShots[0] = 2;
        playerShips[0].hits = 1;
        aiQueue = [10];
        state = 'playing';
        turn = 2;
        const aiSink = aiShoot();
        const aiWin = {
          result: aiSink.result,
          win: aiSink.win,
          state,
          title: overlayTitle.textContent.trim(),
          playerShots: [playerShots[0], playerShots[10]],
        };
        return {
          results: [miss.result, repeat.ok, hit1.result, hit2.result, sunk.result, sunk.win],
          win,
          targeted,
          aiWin,
        };
        """,
    )
    check(battleship["results"] == ["miss", False, "hit", "hit", "sunk", True], f"海战棋命中/击沉流程错误：{battleship}")
    check(battleship["win"] == {"state": "over", "overlay": True, "title": "你赢了！", "sunkCell": 3, "left": "0"}, f"海战棋击沉全部敌舰结算错误：{battleship}")
    check(battleship["targeted"] == {"result": "hit", "hit": 2, "queued": True}, f"海战棋 AI 命中后未追击相邻格：{battleship}")
    check(battleship["aiWin"] == {"result": "sunk", "win": True, "state": "over", "title": "电脑获胜", "playerShots": [3, 3]}, f"海战棋 AI 击沉全部舰队结算错误：{battleship}")
    print("  ✓ 海战棋：舰队部署、点击开火、击沉胜负与 AI 追击")

    assert_no_browser_errors(driver, "新游戏规则测试")



def test_classic_new_rules(driver, base_url):
    """新增四款经典游戏（井字棋、猜单词、色彩洪流、快艇骰子）的浏览器规则测试。"""

    # 井字棋：胜负判定、Minimax 堵截/取胜、双人真实点击与平局
    open_path(driver, base_url, "/games/tictactoe/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && mode === 'ai' && board.every(cell => cell === '');")
    ttt_logic = js(
        driver,
        """
        const win = winnerOf(['X', 'X', 'X', '', '', '', '', '', '']);
        const block = chooseMove(['X', 'X', '', '', 'O', '', '', '', '']);
        const takeWin = chooseMove(['O', 'O', '', 'X', 'X', '', '', '', '']);
        const draw = winnerOf(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']);
        return {
          win: win && win.winner,
          line: win && win.line,
          block,
          takeWin,
          draw: draw === null,
        };
        """,
    )
    check(ttt_logic == {"win": "X", "line": [0, 1, 2], "block": 2, "takeWin": 2, "draw": True}, f"井字棋胜负/Minimax 逻辑错误：{ttt_logic}")

    ai_move = js(
        driver,
        """
        mode = 'ai';
        newGame(true);
        clearAI();
        board = ['X', 'X', '', '', 'O', '', '', '', ''];
        current = 'O';
        state = 'playing';
        render();
        const moved = aiTurn();
        return { moved, cell: board[2], state, current };
        """,
    )
    check(ai_move == {"moved": True, "cell": "O", "state": "playing", "current": "X"}, f"井字棋 AI 落子错误：{ai_move}")

    driver.find_element(By.CSS_SELECTOR, '#mode-picker button[data-mode="pvp"]').click()
    wait_js(driver, "return state === 'playing' && mode === 'pvp' && current === 'X';")
    for index, expected_mark, expected_after in [(0, "X", "O"), (4, "O", "X"), (1, "X", "O"), (5, "O", "X")]:
        driver.find_element(By.CSS_SELECTOR, f'.cell[data-index="{index}"]').click()
        wait_js(driver, f"return board[{index}] === '{expected_mark}' && current === '{expected_after}';", message=f"井字棋双人落子失败：{index}")
    driver.find_element(By.CSS_SELECTOR, '.cell[data-index="2"]').click()
    wait_js(driver, "return state === 'over' && board[2] === 'X';", message="井字棋五步未结束")
    ttt_win = js(
        driver,
        """
        return {
          title: overlayTitle.textContent.trim(),
          line: winningLine,
          overlay: !overlay.hidden,
          wins: scores.X,
          winCells: document.querySelectorAll('.cell.win').length,
        };
        """,
    )
    check(ttt_win == {"title": "X 获胜！", "line": [0, 1, 2], "overlay": True, "wins": 1, "winCells": 3}, f"井字棋获胜结算错误：{ttt_win}")
    ttt_draw = js(
        driver,
        """
        mode = 'pvp';
        newGame(true);
        board = ['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', ''];
        current = 'X';
        state = 'playing';
        render();
        const moved = playCell(8);
        return {
          moved,
          state,
          title: overlayTitle.textContent.trim(),
          draw: scores.draw,
          full: board.every(Boolean),
          overlay: !overlay.hidden,
        };
        """,
    )
    check(ttt_draw == {"moved": True, "state": "over", "title": "平局", "draw": 1, "full": True, "overlay": True}, f"井字棋平局结算错误：{ttt_draw}")
    print("  ✓ 井字棋：三连判胜、Minimax 堵截/取胜、双人点击与平局")

    # 猜单词：词库校验、屏幕键盘、正确揭示、重复字母忽略与六次失败
    open_path(driver, base_url, "/games/hangman/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && wrongCount === 0 && guessed.size === 0 && secret.word.length >= 4;")
    hang_bank = js(
        driver,
        """
        return {
          bankOk: WORD_BANK.length >= 50 && WORD_BANK.every(item => /^[A-Z]{4,}$/.test(item.word) && item.hint.length > 0),
          unique: new Set(WORD_BANK.map(item => item.word)).size === WORD_BANK.length,
          keys: document.querySelectorAll('.letter-key').length,
        };
        """,
    )
    check(hang_bank == {"bankOk": True, "unique": True, "keys": 26}, f"猜单词词库或键盘异常：{hang_bank}")

    js(driver, "startGame({ word: 'DOG', hint: '狗' });")
    wait_js(driver, "return secret.word === 'DOG' && state === 'playing';")
    driver.find_element(By.CSS_SELECTOR, '.letter-key[data-letter="D"]').click()
    wait_js(driver, "return guessed.has('D') && mask().join('') === 'D__';", message="猜单词正确字母未揭示")
    driver.find_element(By.CSS_SELECTOR, '.letter-key[data-letter="Z"]').click()
    wait_js(driver, "return wrongCount === 1 && guessed.has('Z');", message="猜单词错误字母未计数")
    hang_step = js(
        driver,
        """
        return {
          parts: document.querySelectorAll('.hang-part.show').length,
          wrongKeys: document.querySelectorAll('.letter-key.wrong').length,
          disabled: document.querySelector('.letter-key[data-letter="Z"]').disabled,
          repeat: guessLetter('Z'),
          wrongAfterRepeat: wrongCount,
        };
        """,
    )
    check(hang_step == {"parts": 1, "wrongKeys": 1, "disabled": True, "repeat": "ignored", "wrongAfterRepeat": 1}, f"猜单词错误/重复字母处理错误：{hang_step}")
    driver.find_element(By.CSS_SELECTOR, '.letter-key[data-letter="O"]').click()
    wait_js(driver, "return guessed.has('O') && mask().join('') === 'DO_';")
    driver.find_element(By.CSS_SELECTOR, '.letter-key[data-letter="G"]').click()
    wait_js(driver, "return state === 'over' && result === 'win' && !overlay.hidden;", message="猜单词猜中未结算")
    hang_win = js(
        driver,
        """
        return {
          title: overlayTitle.textContent.trim(),
          mask: mask().join(''),
          wins,
          correctKeys: document.querySelectorAll('.letter-key.correct').length,
        };
        """,
    )
    check(hang_win == {"title": "猜中了！", "mask": "DOG", "wins": 1, "correctKeys": 3}, f"猜单词胜利结算错误：{hang_win}")
    hang_lose = js(
        driver,
        """
        startGame({ word: 'CAT', hint: '猫' });
        const first = guessLetter('X');
        const duplicate = guessLetter('X');
        const afterDup = wrongCount;
        for (const letter of ['D', 'E', 'F', 'G', 'H']) guessLetter(letter);
        return {
          first,
          duplicate,
          afterDup,
          state,
          result,
          title: overlayTitle.textContent.trim(),
          answerShown: overlayCopy.textContent.includes('CAT'),
          losses,
          parts: document.querySelectorAll('.hang-part.show').length,
          afterOver: guessLetter('A'),
          wrongLetters: [...guessed].filter(letter => !secret.word.includes(letter)).length,
        };
        """,
    )
    check(
        hang_lose
        == {
            "first": "wrong",
            "duplicate": "ignored",
            "afterDup": 1,
            "state": "over",
            "result": "lose",
            "title": "机会用完了",
            "answerShown": True,
            "losses": 1,
            "parts": 6,
            "afterOver": "ignored",
            "wrongLetters": 6,
        },
        f"猜单词六次失败/边界处理错误：{hang_lose}",
    )
    print("  ✓ 猜单词：词库校验、屏幕键盘、揭示/错误计数与胜负结算")

    # 色彩洪流：生成棋盘可解、同色不耗步、连锁吞并、提示、胜利与步数耗尽
    open_path(driver, base_url, "/games/floodit/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && grid.length === CELL_COUNT && flooded[0] === 1 && moves === 0;")
    flood_gen = js(
        driver,
        """
        const solution = solveGreedy(grid);
        return {
          solved: solution.solved,
          steps: solution.steps,
          withinLimit: solution.steps <= MAX_MOVES,
          cells: grid.length,
          size: SIZE,
          complete: isComplete(),
          flooded: floodCount(),
        };
        """,
    )
    check(
        flood_gen["solved"] and flood_gen["withinLimit"] and flood_gen["cells"] == 196 and flood_gen["size"] == 14 and not flood_gen["complete"],
        f"色彩洪流棋盘生成/可解性异常：{flood_gen}",
    )
    flood_custom = js(
        driver,
        """
        state = 'playing';
        moves = 0;
        maxMoves = 28;
        hintColor = null;
        grid = new Array(CELL_COUNT).fill(2);
        grid[0] = 0;
        grid[1] = 1;
        grid[2] = 1;
        grid[14] = 1;
        flooded = new Uint8Array(CELL_COUNT);
        flooded[0] = 1;
        expandRegion(grid, flooded, grid[0]);
        render();
        const same = doMove(0);
        const afterSame = moves;
        const hinted = hint();
        const highlighted = document.querySelector('.swatch.recommended').dataset.color;
        const first = doMove(1);
        const afterFirst = { moves, count: floodCount(), flooded: [...flooded].filter(Boolean).length };
        const second = doMove(2);
        return {
          same,
          afterSame,
          hinted,
          highlighted,
          first,
          afterFirst,
          second,
          moves,
          state,
          title: overlayTitle.textContent.trim(),
          overlay: !overlay.hidden,
          complete: isComplete(),
          count: floodCount(),
          best: localStorage.getItem('playground-flood-best'),
        };
        """,
    )
    check(
        flood_custom["same"] == "ignored" and flood_custom["afterSame"] == 0,
        f"色彩洪流同色不应消耗步数：{flood_custom}",
    )
    check(
        flood_custom["hinted"] == 1 and flood_custom["highlighted"] == "1",
        f"色彩洪流提示颜色错误：{flood_custom}",
    )
    check(
        flood_custom["first"] == "ok" and flood_custom["afterFirst"] == {"moves": 1, "count": 4, "flooded": 4},
        f"色彩洪流连锁吞并/计步错误：{flood_custom}",
    )
    check(
        flood_custom["second"] == "win"
        and flood_custom["state"] == "over"
        and flood_custom["title"] == "淹没完成！"
        and flood_custom["overlay"]
        and flood_custom["complete"]
        and flood_custom["count"] == 196
        and flood_custom["moves"] == 2
        and flood_custom["best"] == "2",
        f"色彩洪流胜利结算/最佳步数错误：{flood_custom}",
    )
    flood_lose = js(
        driver,
        """
        state = 'playing';
        moves = 27;
        maxMoves = 28;
        grid = new Array(CELL_COUNT).fill(2);
        grid[0] = 0;
        grid[1] = 1;
        grid[2] = 1;
        grid[14] = 1;
        flooded = new Uint8Array(CELL_COUNT);
        flooded[0] = 1;
        expandRegion(grid, flooded, grid[0]);
        render();
        const outcome = doMove(1);
        return {
          outcome,
          moves,
          state,
          title: overlayTitle.textContent.trim(),
          overlay: !overlay.hidden,
          complete: isComplete(),
          left: document.querySelector('#moves-left').textContent.trim(),
        };
        """,
    )
    check(
        flood_lose == {"outcome": "lose", "moves": 28, "state": "over", "title": "步数用完了", "overlay": True, "complete": False, "left": "0"},
        f"色彩洪流步数耗尽结算错误：{flood_lose}",
    )
    print("  ✓ 色彩洪流：可解棋盘、同色不耗步、连锁吞并、提示与胜负结算")

    # 快艇骰子：13 格计分、上格奖励、葫芦/顺子/快艇/百搭、真实点击掷骰与计分
    open_path(driver, base_url, "/games/yahtzee/index.html")
    driver.find_element(By.ID, "start").click()
    wait_js(driver, "return state === 'playing' && round === 1 && rollCount === 1 && scores.ones === null;")
    yahtzee_scores = js(
        driver,
        """
        const S = (id, cells, flag = false) => scoreCategory(id, cells, flag);
        return {
          rows: document.querySelectorAll('.score-row').length,
          ones: S('ones', [1, 1, 2, 3, 4]),
          sixes: S('sixes', [6, 6, 6, 1, 2]),
          three: S('threeKind', [2, 2, 2, 5, 6]),
          threeBad: S('threeKind', [2, 2, 5, 6, 1]),
          four: S('fourKind', [3, 3, 3, 3, 6]),
          fourBad: S('fourKind', [3, 3, 3, 6, 1]),
          full: S('fullHouse', [2, 2, 3, 3, 3]),
          notFull: S('fullHouse', [2, 2, 2, 2, 3]),
          small1: S('smallStraight', [1, 2, 3, 4, 4]),
          small2: S('smallStraight', [2, 3, 4, 5, 6]),
          smallBad: S('smallStraight', [1, 2, 4, 5, 6]),
          large1: S('largeStraight', [1, 2, 3, 4, 5]),
          large2: S('largeStraight', [2, 3, 4, 5, 6]),
          largeBad: S('largeStraight', [1, 2, 3, 4, 6]),
          yahtzee: S('yahtzee', [5, 5, 5, 5, 5]),
          yahtzeeBad: S('yahtzee', [5, 5, 5, 5, 4]),
          chance: S('chance', [1, 2, 3, 4, 5]),
          jokerFull: S('fullHouse', [4, 4, 4, 4, 4], true),
          jokerSmall: S('smallStraight', [4, 4, 4, 4, 4], true),
          jokerLarge: S('largeStraight', [4, 4, 4, 4, 4], true),
          noJokerFull: S('fullHouse', [4, 4, 4, 4, 4], false),
        };
        """,
    )
    check(
        yahtzee_scores
        == {
            "rows": 13,
            "ones": 2,
            "sixes": 18,
            "three": 17,
            "threeBad": 0,
            "four": 18,
            "fourBad": 0,
            "full": 25,
            "notFull": 0,
            "small1": 30,
            "small2": 30,
            "smallBad": 0,
            "large1": 40,
            "large2": 40,
            "largeBad": 0,
            "yahtzee": 50,
            "yahtzeeBad": 0,
            "chance": 15,
            "jokerFull": 25,
            "jokerSmall": 30,
            "jokerLarge": 40,
            "noJokerFull": 0,
        },
        f"快艇骰子计分表规则错误：{yahtzee_scores}",
    )

    js(
        driver,
        """
        state = 'playing';
        round = 1;
        rollCount = 1;
        scores = emptyScores();
        bonusYahtzee = 0;
        dice = [2, 2, 2, 3, 3];
        held = [false, false, false, false, false];
        render();
        """,
    )
    driver.find_element(By.CSS_SELECTOR, '.score-row[data-cat="fullHouse"]').click()
    wait_js(driver, "return scores.fullHouse === 25 && scores.ones === null && round === 2;", message="快艇骰子计分点击失败")
    driver.find_element(By.CSS_SELECTOR, '.die[data-index="0"]').click()
    wait_js(driver, "return held[0] === true;", message="快艇骰子点击保留失败")
    kept_die = js(driver, "return dice[0];")
    driver.find_element(By.ID, "roll").click()
    wait_js(driver, "return rollCount === 2 && held[0] === true && dice.length === 5;", message="快艇骰子重掷失败")
    yahtzee_roll = js(driver, "return { die0: dice[0], held0: held[0], rollCount, round, score: scores.fullHouse };")
    check(yahtzee_roll == {"die0": kept_die, "held0": True, "rollCount": 2, "round": 2, "score": 25}, f"快艇骰子保留骰子/重掷状态错误：{yahtzee_roll}")

    yahtzee_bonus = js(
        driver,
        """
        state = 'playing';
        round = 8;
        scores = emptyScores();
        scores.yahtzee = 50;
        bonusYahtzee = 0;
        dice = [6, 6, 6, 6, 6];
        held = [false, false, false, false, false];
        rollCount = 1;
        render();
        const fullBase = commitScore('fullHouse');
        const afterJoker = {
          base: fullBase,
          fullHouse: scores.fullHouse,
          bonusYahtzee,
          total: totalScore(),
          round,
        };

        state = 'playing';
        scores = emptyScores();
        for (const id of ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes']) scores[id] = 3;
        for (const id of ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'yahtzee']) scores[id] = 10;
        bonusYahtzee = 0;
        dice = [1, 2, 3, 4, 5];
        held = [false, false, false, false, false];
        rollCount = 1;
        render();
        const upper = { subtotal: upperSubtotal(), bonus: upperBonus() };
        const lastBase = commitScore('chance');
        return {
          afterJoker,
          upper,
          lastBase,
          state,
          total: totalScore(),
          title: overlayTitle.textContent.trim(),
          overlay: !overlay.hidden,
          best: localStorage.getItem('playground-yahtzee-best'),
        };
        """,
    )
    check(
        yahtzee_bonus["afterJoker"] == {"base": 25, "fullHouse": 25, "bonusYahtzee": 100, "total": 175, "round": 9},
        f"快艇骰子百搭/额外快艇奖励错误：{yahtzee_bonus}",
    )
    check(
        yahtzee_bonus["upper"] == {"subtotal": 18, "bonus": 0},
        f"快艇骰子上格小计错误：{yahtzee_bonus}",
    )
    check(
        yahtzee_bonus["lastBase"] == 15
        and yahtzee_bonus["state"] == "over"
        and yahtzee_bonus["total"] == 93
        and yahtzee_bonus["title"] == "本局结束"
        and yahtzee_bonus["overlay"]
        and yahtzee_bonus["best"] == "93",
        f"快艇骰子 13 格终局结算错误：{yahtzee_bonus}",
    )
    yahtzee_upper = js(
        driver,
        """
        scores = emptyScores();
        scores.ones = 3;
        scores.twos = 6;
        scores.threes = 9;
        scores.fours = 12;
        scores.fives = 15;
        scores.sixes = 18;
        bonusYahtzee = 0;
        const bonusAt63 = { subtotal: upperSubtotal(), bonus: upperBonus(), total: totalScore() };
        scores.sixes = 17;
        const at62 = { subtotal: upperSubtotal(), bonus: upperBonus(), total: totalScore() };
        return { bonusAt63, at62 };
        """,
    )
    check(
        yahtzee_upper["bonusAt63"] == {"subtotal": 63, "bonus": 35, "total": 98}
        and yahtzee_upper["at62"] == {"subtotal": 62, "bonus": 0, "total": 62},
        f"快艇骰子上格 63 分奖励错误：{yahtzee_upper}",
    )
    print("  ✓ 快艇骰子：计分表、上格 63 奖励、百搭/快艇奖励、保留骰子与终局")

    assert_no_browser_errors(driver, "经典新游戏规则测试")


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
        test_extended_rules(driver, base_url)
        test_new_games_rules(driver, base_url)
        test_classic_new_rules(driver, base_url)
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
