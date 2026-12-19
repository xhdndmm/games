# games

一些小游戏，使用纯前端实现（html+css+js）并完全开源

## 游玩
网页托管于`https://games.xhdndmm.net`并由[Github Page](https://docs.github.com/en/pages)驱动

## 游戏列表
- 俄罗斯方块
- 五子棋
- 贪吃蛇
- 打飞机
- 2048
- 打砖块
- 扫雷
- 记忆翻牌
- 打地鼠
- 推箱子
- 点灯（Lights Out）
- 打字雨（单词打字）
- 记忆灯序（Simon）
- 弹球对战（Pong）
- 数字华容道（15-Puzzle）
- 别踩白块（Piano Tiles）
- 围棋（中国规则 · 数子法 · 9/13/19 路 · 人机三档强度）
- 数独
- 连连看
- 纸牌接龙（Klondike）
- 24点

## 问题反馈
[Github Issues](https://github.com/xhdndmm/games/issues)

## 贡献说明
如添加新游戏，请以以下格式创建新游戏目录并在[PR](https://github.com/xhdndmm/games/pulls)中说明游戏名称
```
games/
  游戏英文名称/
    js/
    css/
    img/
    audio/
    index.html
```
修改/添加游戏后，不要忘记更新游戏列表

### 深色主题
- 默认跟随系统的 `prefers-color-scheme`，页头右上角的按钮可以手动切换
- 手动切换后记在 `localStorage`（键名 `playground-theme`），之后不再跟随系统
- 主题样式集中在 `assets/theme.css`，切换逻辑在 `assets/theme.js`

### 移动端适配
- 所有页面通过`assets/mobile.css`统一处理点击高亮、双击缩放、iOS 输入框放大和刘海屏安全区
- 每款游戏都有窄屏布局：俄罗斯方块、贪吃蛇、打飞机提供触屏方向键，记忆翻牌、扫雷、2048 支持触屏手势
- 横屏手机下棋盘会按屏幕高度自动缩放，尽量避免页面滚动

### 生成 sitemap
新增或修改游戏后运行：

```bash
python3 tools/generate_sitemap.py
```

脚本会扫描首页与`games/*/index.html`，自动读取`CNAME`中的域名，生成`sitemap.xml`（含`lastmod`）并确保`robots.txt`指向它。
常用参数：`--base-url` 指定域名、`--dry-run` 只预览、`--output` 指定输出路径、`--check` 校验是否最新（可用于 CI）。

## 许可证
[MIT](./LICENSE)