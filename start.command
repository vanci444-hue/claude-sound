#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "🔊 Claude Sound 启动中..."
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "❌ 未检测到 Node.js"
  echo "   请先安装：https://nodejs.org （建议 18+）"
  echo ""
  read -p "按回车键关闭此窗口..."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "📦 首次启动，安装依赖（约 10 秒）..."
  npm install --silent || {
    echo "❌ 依赖安装失败"
    read -p "按回车键关闭..."
    exit 1
  }
  echo "✅ 依赖安装完成"
  echo ""
fi

(sleep 1 && open http://localhost:3737) &

exec node server.js
