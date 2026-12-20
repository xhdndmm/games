## 贡献说明

### 结构说明
如添加新游戏，请以以下格式创建新游戏目录并
```
games/
  游戏英文名称/
    js/
    css/
    img/
    audio/
    index.html
```

### UI设计

#### 深色主题
- 默认跟随系统的 `prefers-color-scheme`，页头右上角的按钮可以手动切换
- 手动切换后记在 `localStorage`（键名 `playground-theme`），之后不再跟随系统
- 主题样式集中在 `assets/theme.css`，切换逻辑在 `assets/theme.js`

#### 移动端适配
- 所有页面通过`assets/mobile.css`统一处理点击高亮、双击缩放、iOS 输入框放大和刘海屏安全区
- 每款游戏都有窄屏布局，部分游戏应当支持触屏手势
- 横屏手机下棋盘应当按屏幕高度自动缩放，尽量避免页面滚动

### 生成 sitemap
仓库workflow会在主分支有新提交时自动更新sitemap，所以无需手动更新。若需要检查，可以运行：

```bash
python3 tools/generate_sitemap.py --check
```

### 其他事项
- 请在[PR](https://github.com/xhdndmm/games/pulls)中说明新游戏名称或更改内容
- 添加新游戏/修改游戏后，不要忘记更新`index.js`和`README.MD`中相关内容