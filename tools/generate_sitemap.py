#!/usr/bin/env python3
"""生成 sitemap.xml（纯标准库，无第三方依赖）。

规则：
  * 首页 / 与 games/*/index.html 会被收录为新页面
  * 域名默认读取仓库根目录的 CNAME 文件，可用 --base-url 覆盖
  * <lastmod> 优先取该文件最后一次 git 提交时间，没有 git 记录时回退到文件修改时间
  * 默认同时确保 robots.txt 中带有指向 sitemap 的 Sitemap 行（可用 --no-robots 关闭）

用法：
  python3 tools/generate_sitemap.py
  python3 tools/generate_sitemap.py --base-url https://example.com --dry-run
  python3 tools/generate_sitemap.py --check      # CI 中使用：文件过期时返回非 0
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = ROOT / "sitemap.xml"
ROBOTS = ROOT / "robots.txt"

TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)


def read_cname_domain() -> str | None:
    cname = ROOT / "CNAME"
    if not cname.exists():
        return None
    domain = cname.read_text(encoding="utf-8").strip().splitlines()
    return domain[0].strip() if domain else None


def normalize_base_url(value: str) -> str:
    value = value.strip().rstrip("/")
    if not re.match(r"^https?://", value):
        raise ValueError("base url 需要以 http:// 或 https:// 开头")
    return value


def base_url_arg(value: str) -> str:
    try:
        return normalize_base_url(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(str(exc)) from exc


def display_path(path: Path) -> str:
    """仓库内路径展示为相对路径，仓库外保留原路径。"""
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        return str(path)


def page_title(path: Path) -> str:
    try:
        match = TITLE_RE.search(path.read_text(encoding="utf-8"))
    except OSError:
        return path.parent.name
    return re.sub(r"\s+", " ", match.group(1)).strip() if match else path.parent.name


def git_lastmod(path: Path) -> str | None:
    try:
        result = subprocess.run(
            ["git", "log", "-1", "--format=%cI", "--", str(path)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (FileNotFoundError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    value = result.stdout.strip()
    return value[:10] if value else None


def file_lastmod(path: Path) -> str:
    return date.fromtimestamp(path.stat().st_mtime).isoformat()


def lastmod(path: Path) -> str:
    return git_lastmod(path) or file_lastmod(path)


def discover_pages() -> list[dict]:
    pages: list[dict] = []

    home = ROOT / "index.html"
    if home.is_file():
        pages.append(
            {
                "file": home,
                "url_path": "/",
                "priority": "1.0",
                "changefreq": "weekly",
            }
        )

    for index in sorted((ROOT / "games").glob("*/index.html")):
        folder = index.parent.name
        if folder.startswith((".", "_")):
            continue
        pages.append(
            {
                "file": index,
                "url_path": f"/games/{folder}/",
                "priority": "0.8",
                "changefreq": "monthly",
            }
        )

    return pages


def build_sitemap(pages: list[dict], base_url: str) -> tuple[str, list[dict]]:
    entries = []
    for page in pages:
        entries.append(
            {
                "loc": f"{base_url}{page['url_path']}",
                "lastmod": lastmod(page["file"]),
                "changefreq": page["changefreq"],
                "priority": page["priority"],
                "title": page_title(page["file"]),
                "file": page["file"],
            }
        )

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for entry in entries:
        lines.extend(
            [
                "  <url>",
                f"    <loc>{escape(entry['loc'])}</loc>",
                f"    <lastmod>{entry['lastmod']}</lastmod>",
                f"    <changefreq>{entry['changefreq']}</changefreq>",
                f"    <priority>{entry['priority']}</priority>",
                "  </url>",
            ]
        )
    lines.append("</urlset>")
    return "\n".join(lines) + "\n", entries


def update_robots(base_url: str) -> bool:
    """确保 robots.txt 包含 Sitemap 行，返回是否发生修改。"""
    sitemap_line = f"Sitemap: {base_url}/sitemap.xml"
    content = ROBOTS.read_text(encoding="utf-8") if ROBOTS.exists() else ""

    body = "\n".join(
        line for line in content.splitlines() if not line.strip().lower().startswith("sitemap:")
    ).strip()

    if not body:
        body = "User-agent: *\nAllow: /"

    updated = f"{body}\n\n{sitemap_line}\n"
    if updated == content:
        return False
    ROBOTS.write_text(updated, encoding="utf-8")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(
        description="生成 games 项目的 sitemap.xml",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--base-url",
        type=base_url_arg,
        help="站点根地址，如 https://games.example.com（默认读取 CNAME）",
    )
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="sitemap 输出路径")
    parser.add_argument("--no-robots", action="store_true", help="不要修改 robots.txt")
    parser.add_argument("--dry-run", action="store_true", help="只打印结果，不写入文件")
    parser.add_argument(
        "--check",
        action="store_true",
        help="只校验磁盘上的 sitemap.xml 是否与生成结果一致，不一致时返回 1",
    )
    parser.add_argument("-q", "--quiet", action="store_true", help="不输出逐条收录信息")
    args = parser.parse_args()

    domain = read_cname_domain()
    if args.base_url:
        base_url = args.base_url
    elif domain:
        try:
            base_url = normalize_base_url(f"https://{domain}")
        except ValueError as exc:
            parser.error(str(exc))
    else:
        parser.error("找不到 CNAME 文件，请通过 --base-url 指定站点地址")

    pages = discover_pages()
    if not pages:
        print("没有找到可收录的页面", file=sys.stderr)
        return 1

    xml, entries = build_sitemap(pages, base_url)

    if args.check:
        current = args.output.read_text(encoding="utf-8") if args.output.exists() else ""
        if current != xml:
            print(f"sitemap 已过期，请运行：python3 {Path(__file__).relative_to(ROOT)}")
            return 1
        print(f"sitemap 已是最新（{len(entries)} 个页面）")
        return 0

    if args.dry_run:
        print(xml, end="")
        return 0

    args.output.write_text(xml, encoding="utf-8")
    print(f"已生成 {display_path(args.output)} · {len(entries)} 个页面 · 站点 {base_url}")

    if not args.quiet:
        for entry in entries:
            print(f"  {entry['loc']:<45} {entry['lastmod']}  {entry['title']}")

    if not args.no_robots:
        if update_robots(base_url):
            print(f"已更新 {ROBOTS.name} 中的 Sitemap 指向")
        else:
            print(f"{ROBOTS.name} 已包含正确的 Sitemap 指向")

    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
