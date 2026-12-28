# kasane

3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ

- 公開URL: https://kasane.gucchii.com/
- 種別: Next.js + DB（本番ポート `3101`・PM2）
- データベース: `app_kasane`（共有MariaDB）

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

## 運用

- 日常の開発ブランチは `develop`。`main` は本番と一致するリリース用ブランチ
- `main` へのpushで `.github/workflows/deploy.yml` がVPSへ配る
- エージェント運用のルールは [CLAUDE.md](CLAUDE.md)
