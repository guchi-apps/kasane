#!/usr/bin/env bash
# XcodeのないサブPCから、ios/ をMacへ送り、署名なしでビルドできるかを確かめる。
#
#   ios/scripts/remote-build-check.sh             # コミットしてあるプロジェクトでビルド
#   ios/scripts/remote-build-check.sh --generate  # project.yml から作り直して持ち帰ってからビルド（XcodeGen）
#
# 環境変数（任意）: MAC_HOST（既定 guchimac-mini）・MAC_WORK_DIR（Mac上の作業場所。毎回中身を置き換える）
set -euo pipefail

HOST="${MAC_HOST:-guchimac-mini}"
WORK_DIR="${MAC_WORK_DIR:-/tmp/sekiso-ios-build-check}"
IOS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

ssh "$HOST" "mkdir -p '$WORK_DIR'"
rsync -az --delete "$IOS_DIR/" "$HOST:$WORK_DIR/ios/"

if [[ "${1:-}" == "--generate" ]]; then
  ssh "$HOST" "cd '$WORK_DIR/ios' && PATH=\"/opt/homebrew/bin:\$PATH\" xcodegen generate"
  rsync -az --delete "$HOST:$WORK_DIR/ios/Sekiso.xcodeproj/" "$IOS_DIR/Sekiso.xcodeproj/"
  for target in Sekiso ProgressWidget; do
    rsync -az "$HOST:$WORK_DIR/ios/$target/Info.plist" "$HOST:$WORK_DIR/ios/$target/$target.entitlements" "$IOS_DIR/$target/"
  done
fi

# SSH先のシェルはzshなので、bashを明示して pipefail で xcodebuild の失敗を伝える
ssh "$HOST" bash -l -s <<REMOTE
set -o pipefail
cd '$WORK_DIR/ios'
xcodebuild -project Sekiso.xcodeproj -scheme Sekiso -configuration Debug \\
  -destination 'generic/platform=iOS Simulator' -derivedDataPath '$WORK_DIR/DerivedData' \\
  CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E '(warning|error):|\*\* BUILD' | sort -u
REMOTE
