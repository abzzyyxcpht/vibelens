#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装 Node.js 20+：https://nodejs.org/"
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "[1/3] 安装依赖..."
  npm install
fi

echo "[2/3] 构建生产版本..."
npm run build

echo "[3/3] 启动本地服务：http://localhost:4173"
( sleep 2; (open http://localhost:4173 2>/dev/null || xdg-open http://localhost:4173 2>/dev/null || true) ) &
npm run preview -- --port 4173
