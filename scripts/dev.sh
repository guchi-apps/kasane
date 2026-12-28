#!/usr/bin/env bash
# 開発サーバーを起動する。next dev は .env.local の PORT を待受ポートに使わないため、ここで渡す。
# 環境変数で渡された PORT を優先する。
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ -z "${PORT:-}" && -f .env.local ]]; then
  PORT="$(sed -nE 's/^PORT="?([0-9]+)"?$/\1/p' .env.local | tail -n 1)"
fi

exec next dev -p "${PORT:-3000}" "$@"
