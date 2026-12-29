#!/usr/bin/env bash
# xcodebuild の出力から、署名IDの名前（氏名やメールアドレスが入る）とプロファイル名を消す。
# このリポジトリのActionsのログは公開される。Secretsのマスクは、これらを隠さない。
exec sed -E \
  -e 's/((Apple|iPhone|iOS|Mac) (Development|Distribution|Developer)( Managed)?): [^"]*/\1: ***/g' \
  -e 's/(Provisioning Profile:[[:space:]]*)"[^"]*"/\1"***"/g' \
  -e 's/[[:alnum:]._%+-]+@[[:alnum:]-]+(\.[[:alnum:]-]+)*\.[[:alpha:]]{2,}/***/g'
