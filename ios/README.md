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

## まだ無いもの

- TestFlight配布
- 通知（WKWebViewではWeb Pushが届かない。通知はホーム画面へ追加したWeb版で受ける）
- ウィジェット

## ビルドと実機

`project.yml` を変えたら（ファイルの追加も含む）`ios/scripts/remote-build-check.sh --generate` で
プロジェクトを作り直してコミットする。コンパイルの確認だけなら引数なし。

実機へ入れるときは、Macで `ios/Sekiso.xcodeproj` を開き、Signing & Capabilities でTeamを選んでから実行する。
