# sekiso 固有ルール

このリポジトリで作業するClaude Codeエージェント向けのルール。

**このファイルはissue-deckの画面の「新規アプリを立ち上げる」が置いた雛形である**
（`guchi-apps/issue-deck#2247`）。アプリ固有の前提（構成・認証・検証コマンド・
デプロイの注意点）は、初期化を進めながらここへ書き足していく。

ローカル実行ではユーザー個人環境のグローバルルール（`~/.claude/CLAUDE.md`）も読み込まれるが、
**GitHub Actions上での無人実行はリポジトリをチェックアウトしたワークツリーしか参照できない**
ため、それらは読み込まれない。無人実行でも守られる必要があるルールは、このファイルに
明文化しておく必要がある。

## アプリ概要

| 項目 | 値 |
|---|---|
| 公開URL | https://sekiso.gucchii.com/ |
| 種別 | Next.js + DB |
| 本番ポート | `3101` |
| プロセス管理 | PM2 |
| データベース | `app_sekiso`（共有MariaDB） |

3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ

## 出力言語

エージェントの出力は日本語で書く。対象は成果物（コミットメッセージ・PR・Issueコメント）
だけでなく、**応答本文・作業の要約・TODO・提示する計画・ツール実行時の説明といった画面に
出る文章も含む**。コード・識別子・ファイルパス・コマンド・設定値・ログやエラーメッセージの
引用は原文（英語）のままでよい。

## 検証コマンド

```bash
pnpm lint
pnpm typecheck
pnpm test
python3 -m unittest discover -s slicer
pnpm build:ci
```

**`typecheck` は `next typegen && tsc --noEmit` にしておくこと**（guchi-apps/issue-deck#2378）。
Next.js 16の `PageProps` / `LayoutProps` / `RouteContext` は `.next/types` へ生成される
グローバル型で、生成前は `Cannot find name 'LayoutProps'` になる。`next build` は内部で
型生成するため、**ビルドは通るのに `typecheck` だけが落ちる**という分かりにくい形になる。

**依存を足したら `pnpm approve-builds` を実行し、`pnpm-workspace.yaml` の差分をコミットする。**
pnpm 10系は依存のビルドスクリプトを既定で実行せず、警告だけ出して終了コード0で素通りする。

**型チェック・Lintが通ることと、実際の動作が正しいことは別。** 振る舞いが変わる変更では
両方を確かめる。

## アプリの構成

- **認証**: Supabase Auth（Google）。使えるのは `ALLOWED_GOOGLE_EMAILS` のアカウントだけで、
  未設定なら全員を拒否する。`src/proxy.ts` は**全経路を既定で保護**し、ログイン前に要るものだけを
  `matcher` で除外している。`public/` のファイルをログイン前に配るときは、除外へ足す
- **ページ側の認証**: ログイン状態を確認できないとき、`src/proxy.ts` は画面の表示（GET）を通す。
  レイアウトとページは別々に描画されるので、レイアウトの分岐だけではページのデータ取得は止まらない。
  **ページとServer Actionは、データを読み書きする前に `getCurrentUser()` で
  `authenticated` を確かめる**
- **本番のログイン戻り先の確認**: アカウントを使わずに確かめられる。`/auth/signin` の転送先を開いて
  `state` を取り、Supabaseの `/auth/v1/callback?state=…&error=access_denied` を呼ぶ。転送先が
  `https://sekiso.gucchii.com/auth/callback` なら、戻り先は許可されている
- **公開できたかの確認**: 公開URLの200・3xxだけで判断しない。同じポートで別の版（改名前のアプリなど）が
  残っていても応答が返る。`/api/app-version` の `sha` が、公開した `main` のコミットと一致することを
  確かめる
- **アプリ名・鍵・DB名を変えたとき**: 1Passwordを直しただけではデプロイに効かない。
  `scripts/sync-github-secrets.sh` でGitHubへ同期する
- **ログアウト**: `src/lib/auth-signout.ts` の `signOutThisApp()` を使う。引数なしの `signOut()` は、
  同じSupabaseを使う他アプリ・他端末までログアウトさせる
- **Server Actionをcurlで確かめる**: IDは `.next/**/server-reference-manifest.json` にある。`Next-Action` ヘッダーを
  付けて画面のURLへmultipartでPOSTし、`0` に引数のJSON（`FormData` は `"$K1"`）、中身は `_1_<項目名>` で送る。
  `_1_` の項目は `0` より**先に**並べる（後ろに置くと、エラーにならず `FormData` が空になる）
- **開発用ログイン**: `POST /api/dev/login`（`src/lib/dev-login.ts`）。`NODE_ENV=production` または
  `CI_LOGIN_BYPASS_SECRET` が空なら404。手順はREADMEの「開発」
- **ログイン後の画面**は `src/app/(app)/` に置く。`layout.tsx` の `dynamic = "force-dynamic"` は外さない。
  レイアウトがCookieを読んでいても、これが無いと `next build` がページを実行してDBへ接続しに行く
- **メニューと画面の分担**: メニューは「ホーム・作品・プリンター・設定」の4つ（`(app)/tab-bar.tsx`）。操作（停止・取り消し）と
  エラーの対処は `/printer`、ホームは短い版（`(home)/printer-summary.tsx`・`CommandNotice`）だけを出す。ウィジェットから
  開くのはホームなので、エラー・未解決の指示（要確認・失敗・期限切れ）・「取り出した」はホームから外さない。
  `/filament` は `/printer` へ送る（取り込みの `/filament/import` は残っている）
- **画面の移動**: 画面を足したら同じ場所に `loading.tsx` を置く（無いと、データが揃うまで前の画面で止まって
  見える）。下に別の画面を持つホームと作品の一覧は `(home)/`・`works/(list)/` に置く（枠が下の画面に出ないようにするため）。
  件数で増える一覧のリンクは `link-pending.tsx` の `IntentLink` を使う。ホームとプリンターの `router.refresh()`
  （15秒ごと）は見えているリンクの先読みをすべてやり直し、そのたびに `proxy.ts` がSupabaseへ確認しに行く
- **作品一覧へ戻る**（`works/list-link.tsx`）: 絞り込みは `/works` のURLに持ち、直前の値をタブ内に覚えて
  「‹ 作品一覧」の行き先にする
- **共通の見た目**（`globals.css`）: カードは `rounded-card bg-white`（枠線なし）、副ボタンは `btn-soft`、見出しは
  `page-title`、浮いたメニューは `glass`。ガラスはメニューだけに使う（カードまで透かすと読みにくい）。地の色
  `#eef1f5` は `globals.css`・`layout.tsx`・`manifest.ts`・`HeaderBand.colorset` の4か所で揃える
- **DB**: テーブルを足したら `pnpm db:migrate:dev` でマイグレーションを作り、画面の確認に要るデータを
  `scripts/seed-ci-db.mjs` へ足す。`prisma.config.ts` は本番の配布物に入れない（`dotenv` が無く落ちる）
- **Googleドライブの取り込み**（`src/lib/drive/`）: ドライブへは書き込まない（権限は `drive.readonly`、
  ドライブのAPIはGETだけ）。エラー文言・ログにフォルダID・ファイルID・メールアドレスを出さない。
  作品名・分類を編集する処理は `nameEdited` / `categoryEdited` を立てる（立てないと次の取り込みで戻る）。
  取り込みは作品一覧（`works/drive-import-bar.tsx`）と設定の両方から同じServer Actionを呼ぶ。直前の結果は
  `app_settings` の `drive_import` に1件だけ持ち、失敗で上書きしても `lastOkAt` で最後の成功日時を残す
- **制御されたラジオ・チェックボックスを持つフォーム**は `<form action>` に渡さない。React 19は完了後にフォームを
  リセットするので、保存に失敗すると表示だけが前の値へ戻り、state とずれる。`onSubmit` で `preventDefault` し、
  `startTransition` から action を呼ぶ（`result-form.tsx`）
- **作品の画面**（`src/app/(app)/works/`・`src/lib/works/`）: 手元にドライブは無いので、開発サーバーは
  `driveFileId` が `seed-` で始まるファイルに架空の箱（`dev-files.ts`）を返す（本番では無効）。ドライブの
  ファイルはメモリに溜めずに流す（本番のヒープ上限は128MB）。3MFの解析は `DOMParser` を使うので
  Workerへ出せない。一覧は `work_thumbnails` の画像を使い、無い・古いものだけを、画面に見えた順に
  1件ずつブラウザで描いて保存する（`works/render-queue.ts`。`MAX_LIST_DRAW_BYTES` を超えるファイルは描かない）。
  ブラウザが描いた画像の受け付けは `acceptsRendered()` で決める（`ensureThumbnail` の `null` は読み取り失敗も
  含むので、判定に使わない）。
  `work_thumbnails.sourceKey` は元ファイルの印と一致するとは限らない（画像の無い3MFの代わりにSTLを描くと
  `renderedKeyOf()` の形になる）ので、比べるときは `isStoredFor()` / `isThumbnailCurrent()` を使う。
  一覧と詳細の「印刷済み」は `works.printed` か完了した印刷の記録のどちらかがあれば出す（`isPrinted()`。
  プリンターの記録は `printed` を立てないため）。一覧の表示の形はCookie（`works/view.ts`）に持つ
- **一覧のフォルダ**（`src/lib/works/folders.ts`）: 分類より下の階層は、ファイルの `path` から組み立てる（DBには持たない）。
  分類を選んだときだけ出し、検索・印刷の絞り込み中は下の階層もまとめて出す
- **作成日と部品セット**: 作成日はドライブの `createdTime`（`files.driveCreatedAt`。上書き保存では変わらない）で、
  未取得なら `createdAtOf()` が更新日で代用する。`pickThumbnailSource()` は更新日のまま（表示する版の選び方は別）。
  部品セットは `works.setKey` が同じ作品の組（1作品1セット。ファイルは移さない）。作品を消す・移す処理を足したら、
  残り1点のセットを `dissolveLonely()` で解消する（`src/lib/works/sets.ts`）
- **作品の仕分け**（`works.keep`・`/works/tidy`）: 使う・しまう・消す。ドライブのファイルは変えず、消すのは利用者が
  ドライブで行う。3Dデータの置き場所と残し方の判断は [docs/storage.md](docs/storage.md)。作品を一覧に出す画面を
  足したら、`isHidden()` の作品をふだんは出さない
- **worktreeごとの開発用DB**: `sudo` が使えないときは `.env.local` のDB名を `app_sekiso_…` に変え、開発用ユーザーで
  `mysql` から `CREATE DATABASE` してから `pnpm db:migrate:deploy` する（DBが無いままだと `P1010` で失敗する）
- **環境変数の値は1行にする**。デプロイは1行1変数で、値の `\` はエスケープされるため、
  改行を含む鍵はbase64にする
- **プリンター**: DeskMini の `collector/`（Python。テストは `python3 -m unittest discover -s collector`）が
  `POST /api/printer/state` へ送る。この受け口は `proxy.ts` のログイン確認から除外し、専用トークンで認証する。
  状態と `prints` の書き込みは、差し引きと同じトランザクションになるように `filamentStore.update()` の中で行う。
  収集が途切れた印（`gap`）は全状態が届くまで持ち越す（再起動直後の `connected: false` で受信時刻が
  更新され、止まっていた間の完了を「いま完了した」と扱ってしまうため）
- **印刷の記録とファイルの結び付け**（`src/lib/printer/match.ts`）: 自動で結ぶのは記録を作るときだけ。
  続きの受信で照合し直すと、画面で選んだ・解除した結果が戻る
- **印刷の開始・停止**（`src/lib/printer/command*.ts`・`/api/printer/command/*`・収集の `CommandRunner`）: 指示は
  条件付きの `updateMany` で1回だけ状態を進める。期限（2分）を過ぎた指示は実行せず、開始の直前にサーバーの許可
  （`go`）を取る。**結果が分からないときに自動で送り直す処理を足さない。** 停止の相手は
  ジョブ名ではなく `print_key`（収集が印刷1回ごとに付ける番号）で照合する。開始の完了は「開始待ち」のあいだに
  同じ名前の印刷が始まったときだけ（要確認になった指示は、後の印刷で変えない）。停止の結果は
  応答や「印刷中でない」ことではなく、その番号の印刷の終わり方（`PrinterRecord.ended`）で決める。途中で止まれば
  完了、最後まで終われば失敗、分からなければ要確認。画面での確認（停止の相手・
  プレートが空）は、確認した時点の番号（`printKey`・`lastPrintId()`）を一緒に送り、変わっていれば断る。認証は状態の送信とは別の
  `PRINTER_COMMAND_TOKEN`。状態が届いていても指示の受け取りは止まっていることがあるので、認証を通った呼び出しを
  `markSeen()` で残し、開始は `startBlocker()`（受け取りも確かめる）で止める。開始直前の `go()` は受け取りを
  確かめない。開発サーバーでは `/api/printer/command/claim` を呼ぶまで開始できない。AIDEなど外部に操作の口を作らない。アプリから始めた印刷の使用量は、転送した中身から
  読む（SDの `/cache` に古い同名ファイルがありうる）
- **画面からのスライス**（`slicer/`・`src/lib/slice/`・`/api/slicer/*`）: subpcが依頼を取りに来る。結果はドライブの
  専用フォルダで、書くのは subpc の本人認証（`drive.file`）だけ。**VPSのサービスアカウントは読み取り専用のまま。**
  取り込みは `properties.sekisoSlice` の付いたファイルを除く。印刷の指示と記録は元ファイルへ結び（`fileId`）、
  転送する中身だけ `print_commands.sliceDriveFileId` で差し替える。送る中身は `printSource()`・`loadPrintTarget()` で
  決める（元ファイルと結果の両方のmd5を確かめる）。対応素材（`SLICE_MATERIALS`）は `slicer/slicing.py` の
  `FILAMENTS` と揃える。Bambu Studio のコマンドラインは STEP を読めず（`gmsh` で変換）、プレートの種類を指定しないと
  ベッドが35℃になり、`printer_model_id` は空になる（`finish_result()` が書き込む）。画面の無い環境では
  プレートの画像が付かない。結果の確認でドライブを一時的に読めないときは、受け口は何も保存せず503を返し、
  送り直しても通らなければスライサーが失敗を報告する（`running` のまま残さない）。途中で止まったかは、依頼ごとの
  `slices.heartbeatAt` で判定する（`slicer_seen` は再起動したスライサーも更新するので使えない。空なら古い版なので
  `LOST_MS`）。応答は別スレッドで送るため、子プロセスの起動に `preexec_fn` を使わない（上限は `prlimit`）。
  段階を足すときは `SLICE_STAGES` と `slicer/sekiso_slicer.py` を揃える。結果の3MFには、向きの調整と配置を反映した
  3Dモデルがプレート座標（左手前が原点）で入っているので、印刷の確認は元ファイルではなく結果を表示する
  （`/api/files/[id]?sliced=1`。PCでスライスして書き出した `.gcode.3mf` はモデルを含むとは限らない）。結果は形を `3D/Objects/*.model` に
  分けて持つが、`ThreeMFLoader` は参照先のファイル名を見ず `objectid` だけで引く。Bambu Studio の出力はIDがファイルを
  またいで重複しないので描ける。重複する作りの3MFは描けない
- **AIDE向けの読み取り口**（`src/lib/aide-data/`・`/api/internal/printer`・`/api/aide-data/*`）: `proxy.ts` の
  ログイン確認から除外し、`respond()` が `AIDE_DATA_TOKEN` で認証する。**書き込みの口を足さない。** AIDEが
  項目名に依存しているので、名前は変えない。テーブルを足したら `TABLE_EXPOSURE` に、出すか出さない理由を書く
- **手で登録した印刷**（`prints.manual`）: 作品詳細の「印刷を登録」で作る。日付だけを持ち（時刻は日本時間の正午）、
  残量は引かない。ホームの「最近の印刷」「未記入」には出さない。日付の変更と削除は手の記録に限る
  （プリンターの記録は差し引きと結び付いている）。履歴の並びは登録順ではなく印刷日
- **印刷日の指定なし**（`prints.undated`）: 手の記録は日付を省ける。`startedAt` / `endedAt` は登録・変更した時刻の
  仮の値なので、日付を表示・比較する処理は `undated` を見る（表示は `UNDATED_LABEL`、履歴では最後）
- **日付の欄**（`input[type="date"]`）: iOSのSafariは独自の最小幅で枠からはみ出す。`globals.css` でiOSだけ打ち消している。
  手元にiOSのSafariは無いので、見た目は実機で確かめる
- **印刷の結果**（`src/app/(app)/prints/`・`src/lib/results/`）: 写真は端末で縮小し、保存の直前にサーバーでも
  `stripJpegMetadata()` を通す（位置情報を消すのを端末任せにしない）。写真はDBに入り、毎日のバックアップ
  30日分にそのまま乗るので、上限（`MAX_TOTAL_PHOTO_BYTES`）を上げるときはVPSの空きも確かめる
- **通知**（`src/lib/push/`・`public/sw.js`）: 遷移と同じトランザクションで `print_notices` に足し、応答を返したあとに
  送る。**二重に届かないことを優先し、送る前に `claimedAt` を付ける。** 届いたか分からない失敗（時間切れ）は
  送り直さない。通知の種類を足すときは `key` を印刷ごとに一意にする
- **iOSアプリへの通知**（`src/lib/push/apns.ts`）: `push_subscriptions` の endpoint にAPNsのURLを置き、送る処理は
  そのホストで振り分ける（鍵の列は空）。開発ビルドとTestFlightで接続先が違い、URLがその区別を持つ。
  アプリとの受け渡し（`src/lib/push/native.ts` と `ios/Sekiso/PushNotifications.swift`）を変えるときは、
  古い版のアプリからも開かれる（Web版は先に公開される）ので、前の形も受け付ける
- **iOSのウィジェット**（`ios/ProgressWidget/`・`src/lib/widget/`・`/api/widget/*`）: `status` は `proxy.ts` のログイン確認から
  除外し、端末ごとの鍵（`widget_tokens`。DBはハッシュだけ）で認証する。**この鍵でできることを、進捗を読むことと自分の失効より
  増やさない。** 応答の項目は、前の版のアプリからも読まれるので変えない。詳しくは [ios/README.md](ios/README.md)
- **エラーの説明**（`src/lib/printer/error-guide.ts`）: ホームと通知で同じ表を使う。印刷エラーとHMSは表が別。
  コードの意味は `https://e.bambulab.com/query.php?lang=ja&d=030`（`030` はA1 mini）で確かめて足し、
  **文章は写さず自分の言葉で書く**。他機種の説明は流用しない。確かめられないコードは足さない（コードだけを出す）
- **アイコン**: 元は `public/sekiso-icon.svg`（積み重なる層）。PNGは角丸を外して書き出し、アルファを落とす
  （READMEの「アイコン」）。差し替えるときはファイル名を変え、`layout.tsx`・`manifest.ts`・`proxy.ts`・`sw.js` も直す
- **スマホの幅（640px未満）のメニュー**は画面の下、広い幅では上に浮く（`(app)/tab-bar.tsx`）。画面の下へ
  固定する要素は、メニューの高さぶん上げる。はめ合いの画面は無くした（`print_fits` は過去の内容を残すためにある）
- **iOSアプリ**（`ios/`・[ios/README.md](ios/README.md)）: Web版を開くだけの薄いアプリ。Swiftを変えたら
  `ios/scripts/remote-build-check.sh` でビルドする。`target="_blank"`・ダウンロード・`confirm()`・写真の撮影は、
  WKWebViewではアプリ側の実装が要る。Web側に新しい種類の操作（別スキームなど）を足すときは確かめる。
  配布は本番デプロイの後に `ios-testflight.yml` が行う。アプリの中身になるフォルダを足したら、
  `ios/scripts/testflight.mjs` の `APP_PATHS` にも足す（無いと、変えても配られない）

## 依存関係の追加

新しい依存関係（パッケージ・ライブラリ・ツール）を追加する前には、必ずユーザーに確認を取る。

GitHub Actions上の無人実行では、その場で確認を取る相手がいない。追加が必要だと判断した場合は
追加せずに作業を止め、`00.check-user`ラベル（と理由を表す`01.check-blocked`）を付与した
うえで、なぜ必要かをIssueコメントで相談する。

## シークレットの扱い

- APIキー・トークン・パスワード等の実シークレットをコミットしない。コミットしてよいのは、
  値を空にしたサンプル（`.env.example`）と、1Passwordの`op://vault/item/field`形式の
  参照だけを書いた対応表（`.github/secrets-manifest.tsv`）に限る
- **1Passwordは「人が管理する唯一の正」だが、GitHub Actionsの実行時の取得先ではない。**
  1Passwordサービスアカウントには日次レート制限（アカウント全体で1,000リクエスト/日）が
  あり、実行のたびに読むとフリート全体のデプロイが止まる。`ci.yml`・`deploy.yml`は
  GitHubのsecret/variableから取得する。対応表は`.github/secrets-manifest.tsv`、同期は
  `scripts/sync-github-secrets.sh`（値を変更したときだけ実行する）
- `.github/secrets-manifest.tsv`で**`scope`が`repo`の行に`SOURCE`が`-`のものを
  作らない。** 同期スクリプトが`op read -`を実行して必ず失敗し、GitHub側に値が
  作られないままワークフローの参照が空で通る（`guchi-apps/aide-bot#5`）
- **待受ポートは1Passwordでもマニフェストでも管理しない。** `deploy.yml`に平文で持つ
  （`guchi-apps/docs`の`standards/ports.md`）

## 全アプリ共通の共有知識（shared context）

複数アプリで再利用できる知識は共有知識リポジトリ（`guchi-apps/docs`）で管理する。
GitHub Actions実行では`.shared-context/`へcheckoutされ、ローカル実行では`~/apps/_docs`を
参照できる。**`.shared-context/`配下は読み取り専用として扱い、編集・`git add`・
コミットを行わない。**

読む順序は、`CLAUDE.md`（索引）→ 自分の役割の`agent-rules/` → 必要に応じて
`knowledge/` → 設計判断が要るときだけ`standards/` → 手作業の設定手順が要るときだけ
`guides/`。内容が矛盾する場合はこのファイルを優先する。

実装中に得た知見は、このリポジトリの`docs/`か`CLAUDE.md`へ書くのと、同じ内容を
「知見メモ」コメント（`<!-- knowledge-candidate -->`）としてIssueへ投稿するのを**両方**行う。
共有知識へ格上げすべきかどうかは判定しない。

# Issueごとの複数Claude Codeエージェント運用

## ブランチ運用

- `main`は本番環境と一致するリリース用ブランチで、直接コミット・pushしない。`develop`が
  日常の開発ブランチで、本番へ反映する変更は`develop`→`main`のPull RequestをCI通過後に
  マージする
- Issue単位の作業ブランチは`develop`から作成し、**ブランチ名は`issue-<Issue番号>`とする**
  （例: `issue-123`）。進捗の遷移とcloseはこの命名だけを見ているため、違う命名では
  進捗が一切動かない

## Issueの進捗

**進捗はGitHub ProjectsのStatusで管理する。唯一の正はStatusで、進捗ラベルは存在しない。**
Statusを進めるのはissue-deckだけで、各ワークフローは進捗報告API（`POST /api/progress`）へ
報告する。`gh issue edit`で進捗を付け替えることはできない。

`Ready` → `Planning`（`21.plan-required`のときだけ）→ `Implementation` →
`Develop PR` → `Develop` → `Release` → `Done`（mainへマージ完了。この時点でclose）。

`00.check-user`（ユーザーのチェックが必要）はどの段階でも併用でき、**付けるときは理由を
表す`01.check-*`ラベルも1枚あわせて付ける**（そのリポジトリに定義が無ければ付けなくてよい）。
`11.local`が付いている間は無人実行がそのIssueに対して何も行わない。

## 実装エージェントの禁止事項

- `main` / `develop` への直接コミット・push
- 他Issueのブランチ・worktreeの編集
- **担当Issue以外の実装。** 作業中に別件を新規Issueとして起票するのはよいが、そのIssueを
  このセッション・このブランチで実装しない
- 不要なforce push
- 自分が作成したPull Requestの自己マージ

## `develop`宛PRの自動マージ

`claude-review-develop.yml`が判定し、問題が無ければCI（`lint-and-build`）の通過後に自動でマージする。
方針は**`relaxed`**（`with:`に`merge-policy`を書かない。#24）で、次の変更は**該当するだけでは
止めず、Claudeのレビューを必ず通す**。レビューで問題が見つかれば`00.check-user`が付いて止まる。

認証・認可／DBスキーマ変更・マイグレーション／本番環境の設定／GitHub Actionsやデプロイ設定／
Secretsや環境変数／課金・決済／大規模な依存関係の更新

- パス名から認証と判別できないファイルは、callerの`risk-paths`に挙げてある。認証まわりのファイルを
  `src/lib/`などへ足したら、`risk-paths`も直す
- `.github/workflows/**`を変えるPRはClaudeのレビューが実行されないため、別の手段で判定できなければ
  人がマージする
- **`develop`→`main`のマージは自動化しない。** 人がマージする

## PR本文テンプレート

`develop`宛のPRには次を記載する。対応Issueは`closes #番号`を使わず`#番号`のみ
（developマージ時点ではissueをcloseしない運用のため）。

- 対応Issue
- 実装内容
- テスト内容
- 確認方法
- 注意点

## ワークフローの構成

`.github/workflows/`のうち`uses:`で`guchi-apps/issue-deck`を参照しているものは
**トリガー定義だけを持つ薄いcaller**で、ジョブ本体はissue-deck側にある。参照は
`@workflows/vN`のタグ固定で、**`uses:`のタグと`prompts-ref`は必ず同じ値にする。**
タグを上げるPull Requestはissue-deckの画面（設定＞フリート運用）から配られる。

- `release-flow-version.yml` … 公開（issue-deckの公開画面の「公開する」）の版上げ。ファイル名を変えないこと
- `issue-labels.yml` … 進捗の状態遷移をイベント駆動で報告する
- `version-tag-check.yml` … バージョンの上げ忘れをmain宛PRで落とす。**消さないこと**——
  初回の`main`マージが作った`vX.Y.Z`タグと同じバージョンのまま2回目のリリースを出すと、
  `deploy.yml`のタグ作成が落ちて本番デプロイが止まる（guchi-apps/issue-deck#2378）
- `ios-testflight.yml`・`ios-testflight-trigger.yml` … iOSアプリの配布（[ios/README.md](ios/README.md)）。issue-deckを参照しない
- `sync-secrets.yml` … 1Passwordから`.github/secrets-manifest.tsv`のとおりに同期する

`claude-review-develop.yml` … `develop`宛PRのリスク判定・自動レビュー・自動マージ（上記）。

自動修復系はissue-deckの雛形（`.github/templates/callers/`）から手で置いた（#45）。

- `claude-ci-fix.yml` … `develop`宛PRのCI失敗を直す
- `claude-conflict-resolve.yml` … `develop`宛PRのコンフリクトを解く
- `claude-review-fix.yml` … 自動レビューの「要修正」の指摘を直す
- `claude-pr-repair.yml` … バージョンbump PR・リリースPRのCI失敗やコンフリクトを直す（画面のボタンから）
- `deploy-retry.yml` … 本番デプロイの一時的な失敗を1回だけ再実行する

`claude-*`の4本の`with:`の`build-env`は、`ci.yml`のBuildステップのプレースホルダーと揃える。
`CI`・`Deploy to Production`・`Claude Code Review (develop向けPR)`の名前は
`workflow_run`が購読しているので、変えるときは購読側も直す。

**callerに書ける`with:`は、参照しているタグ時点の再利用ワークフローが持つ入力だけ。**
宣言されていない入力を渡すとワークフローの読み込み自体が失敗する。
