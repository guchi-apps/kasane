# DBまわりの注意点

## 同時に行を作ると Prisma が P2034 になる

MariaDBでは、`createMany({ skipDuplicates: true })` を同じキーで同時に実行すると、片方が
デッドロック（`P2034: Transaction failed due to a write conflict or a deadlock`）で失敗することがある。
失敗した側は何も書いていないので、やり直せばよい（`src/lib/filament/store.ts` の `retryOnConflict`）。

## 開発DBは worktree 間で共用しない

`.env.local.example` の `DATABASE_URL` のままだと、すべての worktree が同じDBを使う。
別のブランチのマイグレーションが入ったDBでは `prisma migrate dev` がリセットを求めるので、
リセットせずに worktree ごとのDB（`app_sekiso_` で始まる名前）を作って向け先を変える。
