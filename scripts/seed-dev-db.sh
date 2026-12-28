#!/usr/bin/env bash
# 開発DBへダミーデータを入れ、開発用ログイン（src/lib/dev-login.ts）を使える状態にする。
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ ! -f .env.local ]]; then
  echo "Error: .env.local がありません。先に pnpm env:init を実行してください。" >&2
  exit 1
fi

node --env-file=.env.local scripts/seed-ci-db.mjs

if ! grep -qE '^CI_LOGIN_BYPASS_SECRET="?[^"]' .env.local; then
  bash scripts/update-env-file.sh .env.local CI_LOGIN_BYPASS_SECRET "$(openssl rand -hex 32)"
  echo "CI_LOGIN_BYPASS_SECRET を .env.local へ生成しました。開発サーバーを起動し直してください。"
fi
echo "ログイン画面の「開発用ダミーユーザーでログイン」から入れます。"
