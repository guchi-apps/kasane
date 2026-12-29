#!/usr/bin/env bash
# 署名用の固定の証明書（IOS_DEV_CERT_P12・IOS_DEV_CERT_PASSWORD）を、使い捨てのキーチェーンへ入れる。
# 無いとXcodeが配布のたびに証明書を作り、他アプリと共用のチームの上限に達するので、読めなければ失敗させる。
set -euo pipefail

P12="$RUNNER_TEMP/signing.p12"
KEYCHAIN="$RUNNER_TEMP/signing.keychain-db"
PASSWORD="$(uuidgen)"
trap 'rm -f "$P12"' EXIT
printf '%s' "$IOS_DEV_CERT_P12" | base64 --decode > "$P12"

security create-keychain -p "$PASSWORD" "$KEYCHAIN"
security set-keychain-settings -lut 21600 "$KEYCHAIN"
security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
security import "$P12" -k "$KEYCHAIN" -P "$IOS_DEV_CERT_PASSWORD" -A -t cert -f pkcs12
# codesign が確認の画面なしで鍵を使えるようにする
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$PASSWORD" "$KEYCHAIN" > /dev/null
# 元のキーチェーンも残す
security list-keychains -d user | tr -d '"' | xargs security list-keychains -d user -s "$KEYCHAIN"

# 期限切れの証明書は、ここに出てこない
if ! security find-identity -v -p codesigning "$KEYCHAIN" | grep -q "Apple Development"; then
  echo "::error::使える署名用の証明書がありません。期限切れなら、1Passwordの証明書を更新して同期してください"
  exit 1
fi
