# sekiso iOSアプリ

`https://sekiso.gucchii.com/` を開くだけの、SwiftUI + WKWebView の薄いアプリ。**画面と機能はWeb版が正本**で、
ここには「Web版を開く・Googleログインを往復させる・WebViewに無い操作を補う」ことだけを書く。

| 項目 | 値 |
|---|---|
| Bundle ID | `com.gucchii.sekiso` |
| 対応 | iPhone（縦向き）・iPad（全方向）・iOS 18以上 |
| ログインの戻り先 | `sekiso://auth-callback` |

## ログインの流れ

1. アプリのWebViewが `/auth/signin` を開く。User-Agentの `SekisoIOS/` を見て、Web側は戻り先を
   `sekiso://auth-callback` にする（`src/lib/auth-native.ts`）
2. アプリは認可URLを認証シート（`ASWebAuthenticationSession`）で開く
3. 戻った `code` を、同じWebViewの `/auth/callback` へ読ませる（`code_verifier` のCookieはWebViewにある）

**Supabaseの Authentication → URL Configuration → Redirect URLs に `sekiso://auth-callback` が必要。**
無いとSupabaseはエラーを出さずにSite URL（別のアプリ）へ戻す。

## WebViewに足している操作

- 外部サイトへのリンクはSafari、アプリ内の別タブ（写真の拡大）は重ねて開く
- 添付ファイルは受け取ってから共有シートへ渡す
- `confirm()` / `alert()`、写真の撮影の許可、通信できないときの再読み込み

## 通知（APNs）

WKWebViewにはWeb Pushが無いので、アプリの端末へはAPNsで送る。端末の登録は設定画面の「通知」から行う。

- アプリ（`PushNotifications.swift`）は、許可・端末トークン・押したときの移動だけを受け持つ。画面は
  `webkit.messageHandlers.push` に `status` / `enable` / `disable` を送って状態を受け取り、サーバーへ登録する
  （`src/lib/push/native.ts`）。登録はアプリを開くたびにやり直す（端末トークンは入れ直しや復元で変わる）
- 送信先は `push_subscriptions` に、APNsのURLのまま置く。**開発ビルド（Debug）とTestFlightでは接続先が違う**ので、
  XcodeからはDebugで入れる（Releaseを開発用の署名で入れると、通知は届かない）
- 鍵は `APNS_KEY_ID`・`APNS_TEAM_ID`・`APNS_KEY_P8`（他アプリと共通）
- 同じiPhoneで、ホーム画面に追加したWeb版の通知も登録していると、両方に届く。どちらかを設定画面で外す

## TestFlightへの配布

本番デプロイが成功すると `ios-testflight-trigger.yml` が `ios-testflight.yml` を起動し、**アプリの中身（`ios/Sekiso/`・
`ios/ProgressWidget/`・`ios/Shared/`・`ios/Sekiso.xcodeproj/`）が前回の配布から変わったときだけ**、内部テストグループへ配る。Web版だけの更新では配らない。

- 版は `package.json`、ビルド番号は実行番号から、ビルドのときに渡す。`project.yml` の値は手元のビルド用
- 前回の配布は、タグ `ios-testflight/<ビルド番号>` で見分ける。配り終えたときだけ付く
- 失敗したら、原因を直して「Re-run failed jobs」。判定だけ試すなら、手動実行で `dry_run` を選ぶ
- 鍵（`ASC_*`）と署名用の証明書（`IOS_DEV_CERT_*`）は、他アプリと共通の1Passwordの項目から同期する。値を替えたら、
  このリポジトリでも同期し直す

### 初回の準備（App Store Connectで1回だけ）

1. Apple Developer の Identifiers で、App ID `com.gucchii.sekiso` を Push Notifications 付きで登録する
2. App Store Connect の「マイApp」で、そのBundle IDのアプリを作る
3. TestFlightで内部テストグループを1つ作り、自分を加える（2つ以上にするときは、変数 `TESTFLIGHT_GROUP` に名前を入れる）
4. `ios-testflight.yml` を手動で実行する

ウィジェットのApp IDは、配布のときの自動署名が登録する。署名が `No profiles for 'com.gucchii.sekiso.ProgressWidget'` で
落ちるときは、1と同じ画面で登録してから再実行する（Push Notificationsは要らない）。

2が済むまでは、配布を「要らない」と判定して終わる（失敗にはしない）。

## ウィジェット（印刷の進捗）

`ProgressWidget/`。ホーム画面の小・中と、ロック画面の長方形・円。Bundle IDは `com.gucchii.sekiso.ProgressWidget`。

- ウィジェットはWebViewのログインを使えないので、専用の鍵で `/api/widget/status` を自分で読む。鍵は、ログイン中の画面を
  アプリが読み終えたときに `/api/widget/token` で受け取る（`Sekiso/WidgetSession.swift`）。`/login` を開いたら無効にして消す。
  90日使わないと失効するので、アプリを前面に出すたびに確かめ、失効していたら取り直す
- **手元に無い端末の鍵**は、画面からは止められない。`widget_tokens` の行を消す（読めるのは印刷名と進捗だけ）
- 鍵はKeychainの共有グループで渡す（`Shared/WidgetTokenStore.swift`）。渡すのは鍵だけなので**App Groupは使わない**。
  App Groupは、Apple Developerで両方のApp IDへ割り当てる手作業が要る。値も共有したくなったら、そのときに足す
- 取得は印刷中が15分、それ以外は30分おきに頼むが、間隔はiOSが決める。残り時間は終了の目安から数え直し、%は取得した時点の値。
  確かめてから2時間を過ぎた値は「不明」にする（`PrintStatus.validity`）
- 応答の項目（`src/lib/widget/status.ts`）は、前の版のアプリからも読まれるので、消したり意味を変えたりしない

## ビルドと実機

`project.yml` を変えたら（ファイルの追加も含む）`ios/scripts/remote-build-check.sh --generate` で
プロジェクトを作り直してコミットする。コンパイルの確認だけなら引数なし。

実機へ入れるときは、Macで `ios/Sekiso.xcodeproj` を開き、Signing & Capabilities でTeamを選んでから実行する。
