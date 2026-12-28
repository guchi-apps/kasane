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
