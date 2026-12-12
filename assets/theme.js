/*
 * 深色 / 浅色主题
 * - 默认跟随系统 prefers-color-scheme
 * - 手动切换后写入 localStorage，之后不再跟随系统
 * - 在页面渲染前设置 data-theme，避免闪烁
 * - 自动往页头注入切换按钮，并派发 themechange 事件给 Canvas 游戏
 */
(function () {
  const KEY = "playground-theme";
  const root = document.documentElement;
  const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  let stored = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch (error) {
    stored = null;
  }

  const hasStored = stored === "dark" || stored === "light";
  const initial = hasStored ? stored : media && media.matches ? "dark" : "light";

  root.dataset.theme = initial;
  root.style.colorScheme = initial;
  if (hasStored) root.dataset.userTheme = "1";

  function current() {
    return root.dataset.theme === "dark" ? "dark" : "light";
  }

  function paint(theme) {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0c1210" : "#f7f8f3");

    const button = document.querySelector(".theme-toggle");
    if (button) updateButton(button);

    document.dispatchEvent(new CustomEvent("themechange", { detail: { theme } }));
  }

  function updateButton(button) {
    const dark = current() === "dark";
    const label = dark ? "切换到浅色主题" : "切换到深色主题";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(dark));
    button.title = label;
    const icon = button.querySelector(".theme-icon");
    if (icon) icon.textContent = dark ? "☀" : "☾";
  }

  function set(theme, persist) {
    paint(theme);
    if (persist) {
      try {
        localStorage.setItem(KEY, theme);
      } catch (error) {
        /* 隐私模式下忽略 */
      }
    }
  }

  function toggle() {
    root.dataset.userTheme = "1";
    set(current() === "dark" ? "light" : "dark", true);
  }

  if (media && media.addEventListener) {
    media.addEventListener("change", function (event) {
      if (root.dataset.userTheme) return;
      paint(event.matches ? "dark" : "light");
    });
  }

  function inject() {
    const header = document.querySelector(".site-header") || document.querySelector(".game-header");
    if (!header || header.querySelector(".theme-toggle")) return;

    const actions = document.createElement("div");
    actions.className = "header-actions";

    const anchor = header.querySelector(".restart-button, .github-button");
    if (anchor && anchor.parentElement === header) {
      header.insertBefore(actions, anchor);
      actions.appendChild(anchor);
    } else {
      header.appendChild(actions);
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";
    button.innerHTML = '<span class="theme-icon" aria-hidden="true">☾</span>';
    button.addEventListener("click", function () {
      toggle();
      button.classList.remove("spin");
      void button.offsetWidth;
      button.classList.add("spin");
    });

    actions.appendChild(button);
    updateButton(button);
  }

  window.playgroundTheme = {
    get: current,
    set: function (theme) {
      root.dataset.userTheme = "1";
      set(theme === "dark" ? "dark" : "light", true);
    },
    toggle: toggle,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", inject);
  } else {
    inject();
  }
})();
