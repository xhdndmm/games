#!/usr/bin/env bash

set -euo pipefail

if git diff --quiet -- sitemap.xml robots.txt; then
echo "sitemap.xml / robots.txt 已是最新，无需提交。"
exit 0
fi

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

git add sitemap.xml robots.txt
git commit -m "chore: 自动更新 sitemap [skip ci]"

for attempt in 1 2 3; do
if git push origin HEAD:main; then
    echo "已提交并推送 sitemap 更新。"
    exit 0
fi

echo "推送失败，第 ${attempt} 次重试：先同步远端 main 再重新生成。"
git pull --rebase origin main
python3 tools/generate_sitemap.py
if ! git diff --quiet -- sitemap.xml robots.txt; then
    git add sitemap.xml robots.txt
    git commit --amend --no-edit
fi
done

echo "推送 sitemap 更新失败，请检查工作流权限或分支保护设置。" >&2
exit 1