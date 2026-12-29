# sekiso

3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ

- 公開URL: https://sekiso.gucchii.com/
- 種別: Next.js + DB（本番ポート `3101`・PM2）
- データベース: `app_sekiso`（共有MariaDB）

このリポジトリは issue-deck の「新規アプリを立ち上げる」が作成し、CI・デプロイ・
マルチエージェント運用の雛形をコミットした状態で始まっています。

## アイコン

元は `public/sekiso-icon.svg`。PNG（192・512・180と、iOSの1024）は角丸を外して書き出し、アルファを落とす。

```bash
sed 's/ rx="192"//' public/sekiso-icon.svg > /tmp/square.svg
rsvg-convert -w 512 -h 512 /tmp/square.svg | convert png:- -alpha remove -alpha off -strip PNG24:public/sekiso-icon-512.png
```

## iOSアプリ

`ios/` にWeb版を開くだけのアプリがある（[ios/README.md](ios/README.md)）。

## 開発

```bash
pnpm install
pnpm env:init            # .env.local を作る
pnpm db:setup            # ローカルのMySQLにDBとユーザーを作る（sudo mysql を使う）
pnpm db:migrate:deploy
pnpm db:seed:dev         # ダミーデータと開発用ログインのシークレットを用意する
pnpm dev
```

`/login` の「開発用ダミーユーザーでログイン」から入れる。コマンドだけで確かめるときは次のとおり。

```bash
curl -s -c cookies.txt -X POST http://localhost:3000/api/dev/login
curl -s -b cookies.txt http://localhost:3000/
```

検証コマンドは `pnpm lint`・`pnpm typecheck`・`pnpm test`・`pnpm build:ci`。

### DBを使うテスト

`src/lib/filament/store.db.test.ts` は接続先を渡したときだけ動く（CIにはDBが無いのでとばされる）。
中身を全部消すため、ローカルの `_test` で終わるDBを使う。

```bash
mysql -h127.0.0.1 -usekiso_dev -p -e 'CREATE DATABASE IF NOT EXISTS app_sekiso_test'
url=mysql://sekiso_dev:sekiso_dev@127.0.0.1:3306/app_sekiso_test
DATABASE_URL=$url pnpm db:migrate:deploy
FILAMENT_TEST_DATABASE_URL=$url pnpm test
```

プリンター側（`src/lib/printer/store.db.test.ts`）は、並行して走るので別のDBを使う。

```bash
mysql -h127.0.0.1 -usekiso_dev -p -e 'CREATE DATABASE IF NOT EXISTS app_sekiso_printer_test'
url=mysql://sekiso_dev:sekiso_dev@127.0.0.1:3306/app_sekiso_printer_test
DATABASE_URL=$url pnpm db:migrate:deploy
PRINTER_TEST_DATABASE_URL=$url pnpm test
```

## プリンターの状態

VPSはプリンターと同じLANにいないので、DeskMini の常駐プログラム（`collector/`）がプリンターから読み、
`POST /api/printer/state` へ送る。画面はホーム。

- 受け口は `Authorization: Bearer <PRINTER_INGEST_TOKEN>` で認証する。未設定なら閉じる
- 最後の受信から180秒を超えると「現在の状態は不明」にする
- 完了は3MFの予定値、停止は進捗率で按分した概算を、使用中のスプールから引く。1色で、プリンターから
  3MFを読めた印刷だけ。収集が止まっていた間に終わった印刷は「結果不明」にして引かない

### 印刷の開始と停止

作品の画面の「印刷する」（スライス済みの `.gcode.3mf` だけ）とホームの「印刷を止める」は、指示をDBに置く。
収集プログラムが5秒ごとに取りに来て実行する。

- 開始できるのは、状態が最新（180秒以内）で待機中か完了（停止は「取り出した」の後）、エラーなし、
  A1 mini向けの1プレート・1色、使用中のスプールの素材が一致するとき。外付けスプールだけに対応する
- 指示の期限は2分。指示は1回だけ渡し、結果が分からないときは送り直さず「要確認」にする
- 停止は、指示を出したときに動いていた印刷だけを止める。収集プログラムが印刷ごとに番号を付け、送る直前に照合する。
  その印刷が途中で止まったら完了、最後まで終わったら失敗、どちらか分からなければ「要確認」にする。
  状態の受信が60秒を超えて途切れたら、同じ印刷か分からないので止めない
- 「プレートは空です」のチェックや指示のあとに別の印刷があったら、開始しない
- 認証は `Authorization: Bearer <PRINTER_COMMAND_TOKEN>`。未設定なら受け口を閉じる。
  DeskMiniの `printer.env` が空なら、状態の収集だけをする
- 収集が指示を取りに来た時刻を残し、60秒途切れたら開始できないようにする（停止は押せるまま、本体での操作を案内する）。
  収集は指示の実行中は取りに来ないので、受け取り済みの指示があるあいだは途切れと扱わない

### 収集プログラムを動かす（DeskMini）

**クラシオからの切り替えまでは起動しない**（手順は [docs/switch-from-kurashio.md](docs/switch-from-kurashio.md)）。
クラシオの収集と二重に動くと、同じ印刷を両方が引き、`pushall` の間隔も割れる。

```bash
cd ~/apps/sekiso
python3 -m venv collector/.venv
collector/.venv/bin/pip install -r collector/requirements.txt
mkdir -p ~/.config/sekiso && cp collector/printer.env.example ~/.config/sekiso/printer.env
chmod 600 ~/.config/sekiso/printer.env      # 実値を入れる
collector/.venv/bin/python collector/bambu_collector.py --dry-run --once 30 -v
cp collector/sekiso-printer.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now sekiso-printer.service
journalctl --user -u sekiso-printer.service -f
```

導入済みの環境を新しい版へ更新するときは、公開（`main` へのマージ）のあとに次を行う。

```bash
cd ~/apps/sekiso && git pull --ff-only   # 公開した内容が入るブランチで
collector/.venv/bin/pip install -r collector/requirements.txt
# printer.env.example に増えた項目があれば ~/.config/sekiso/printer.env へ足す
systemctl --user restart sekiso-printer.service
journalctl --user -u sekiso-printer.service -n 30
```

テストは `python3 -m unittest discover -s collector`（`paho-mqtt` が無くても動く）。

初回の接続でプリンターの証明書を2つ保存し、以後はその証明書の相手にしか繋がない。

- `~/.config/sekiso/printer-cert-8883.pem`（状態を読むMQTT）
- `~/.config/sekiso/printer-cert-990.pem`（3MFを読むFTPS）

保存するときは接続先を確かめないので、`BAMBU_HOST` がプリンターを指す状態で起動する。990番の取得に
失敗すると警告が出て、次の接続か最初に3MFを読むときに取り直す。取り直すときも
`BAMBU_HOST` がプリンターを指している必要がある。

プリンターの交換やファームウェア更新で証明書の検証に失敗するようになったら、次のように2つとも消して
再起動する。

```bash
rm -f ~/.config/sekiso/printer-cert-8883.pem ~/.config/sekiso/printer-cert-990.pem
systemctl --user restart sekiso-printer.service
```

## 印刷の結果と通知

印刷ごとの記録画面（`/prints/<id>`）で、出来・写真・メモ・はめ合いを残す。未記入の印刷はホームに出る。
はめ合いは `/fits` で相手ごとに見返せる。

- 写真は長辺1600pxのJPEGにし、位置情報などを除いてDBに保存する。1枚500KB・1回6枚・合計100MBまで
- 完了・停止は1回の印刷につき1通、エラーは同じ印刷の同じコードにつき1通を、登録した端末へ送る（Web Push）。
  収集が止まっていた間に終わった印刷は知らせず、未記入の一覧にだけ出す
- 端末の登録は設定画面の「通知」。iPhone・iPadは、ホーム画面に追加したsekisoか、iOSアプリから開いたときだけ登録できる
- 署名鍵は `VAPID_PRIVATE_KEY`（`openssl rand -hex 32`）。公開鍵は秘密鍵から計算する。鍵を変えたら、端末を登録し直す
- iOSアプリへはAPNsで送る（鍵は `APNS_*`。[ios/README.md](ios/README.md)）

## フィラメントの取り込み（クラシオから）

切り替え（[docs/switch-from-kurashio.md](docs/switch-from-kurashio.md)）が終わるまで、フィラメントの正本は
クラシオ。**終わった後は取り込まない**（sekiso で付いた使用量が消える）。画面は `/filament/import`。

1. 取り込むデータ: クラシオのDBの `app_settings` で、キー `filament_spools` の値（JSON）を書き出す。
   `mysql --raw -N -e "SELECT setting_value FROM app_settings WHERE setting_key='filament_spools'" <DB名> > filament.json`
2. 照合用（任意）: クラシオをPCのブラウザで開き、開発者ツールのネットワークで `/api/filament` の応答をコピーする
3. 「内容を確認」で残量とクラシオの値が一致することを見てから「取り込む」

何度実行しても重複しない。取り込むスプールはファイルの内容に置き換わる。

残量の計算は `src/lib/filament/calc.ts`。計算テストの期待値（`kurashio-remaining.json`）は、
クラシオの `compute_remaining()` に架空のデータを通して作った。

## AIDE向けの読み取り口

`Authorization: Bearer <AIDE_DATA_TOKEN>` で認証する。読み取り専用で、未設定なら閉じる。

- `GET /api/internal/printer`: プリンターの状態。現在値（`printer`）は `online` のときだけ入る
- `GET /api/aide-data/catalog`・`POST /api/aide-data/query`: フィラメントの在庫（`filament_spools`）。
  契約は guchi-apps/aide の `docs/app-data-contract.md`

## Googleドライブの取り込み

対象フォルダの3Dデータ（SLDPRT / SLDASM / f3d / STL / STEP / 3MF）を、起動の30秒後と1時間ごとに取り込む。
設定画面の「今すぐ取り込む」でも実行できる。ドライブは読み取るだけで、書き換えない。

準備（1回だけ）:

1. Google Cloudのプロジェクトで Google Drive API を有効にし、サービスアカウントを作って鍵（JSON）を発行する
2. 対象フォルダを、サービスアカウントのメールアドレスへ「閲覧者」で共有する
3. 次の2つを設定する（本番は1Passwordに登録して `scripts/sync-github-secrets.sh` で同期する）
   - `GOOGLE_SERVICE_ACCOUNT_KEY`: 鍵ファイルをbase64の1行にしたもの（`base64 -w0 key.json`。macOSは `base64 -i key.json`）
   - `DRIVE_FOLDER_ID`: フォルダのURLの `folders/` より後ろ

鍵ファイル・フォルダID・メールアドレスは、このリポジトリやIssueに書かない。

## 運用

- 日常の開発ブランチは `develop`。`main` は本番と一致するリリース用ブランチ
- `main` へのpushで `.github/workflows/deploy.yml` がVPSへ配る
- エージェント運用のルールは [CLAUDE.md](CLAUDE.md)
