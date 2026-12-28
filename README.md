# sekiso

3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ

- 公開URL: https://sekiso.gucchii.com/
- 種別: Next.js + DB（本番ポート `3101`・PM2）
- データベース: `app_sekiso`（共有MariaDB）

このリポジトリは issue-deck の「新規アプリを立ち上げる」が作成し、CI・デプロイ・
マルチエージェント運用の雛形をコミットした状態で始まっています。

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

## フィラメントの取り込み（クラシオから）

切り替え（#8）が終わるまで、フィラメントの正本はクラシオ。画面は `/filament/import`。

1. 取り込むデータ: クラシオのDBの `app_settings` で、キー `filament_spools` の値（JSON）を書き出す。
   `mysql --raw -N -e "SELECT setting_value FROM app_settings WHERE setting_key='filament_spools'" <DB名> > filament.json`
2. 照合用（任意）: クラシオをPCのブラウザで開き、開発者ツールのネットワークで `/api/filament` の応答をコピーする
3. 「内容を確認」で残量とクラシオの値が一致することを見てから「取り込む」

何度実行しても重複しない。取り込むスプールはファイルの内容に置き換わる。

残量の計算は `src/lib/filament/calc.ts`。計算テストの期待値（`kurashio-remaining.json`）は、
クラシオの `compute_remaining()` に架空のデータを通して作った。

## 運用

- 日常の開発ブランチは `develop`。`main` は本番と一致するリリース用ブランチ
- `main` へのpushで `.github/workflows/deploy.yml` がVPSへ配る
- エージェント運用のルールは [CLAUDE.md](CLAUDE.md)
