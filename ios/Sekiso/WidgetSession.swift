import Foundation
import WebKit
import WidgetKit

/// ウィジェットの鍵の受け取りと破棄。ウィジェットはWebViewのログインを使えないので、ログイン中の画面から
/// 専用の鍵を受け取り、Keychainで渡す（サーバー側は `src/lib/widget/tokens.ts`）。
@MainActor
final class WidgetSession {
    private var isIssuing = false

    /// 画面を読み終えるたびに呼ぶ
    func pageLoaded(in webView: WKWebView) async {
        guard let url = webView.url, AppConfig.isAppURL(url) else { return }
        if url.path == "/login" {
            await revoke()
        } else if WidgetTokenStore.load() == .missing {
            await issue(in: webView)
        }
    }

    /// アプリを前面に出したときに呼ぶ。鍵が失効していたら取り直す（ウィジェットを長く置いていないと失効する）
    func appActivated(webView: WKWebView) async {
        if case .token(let token) = WidgetTokenStore.load() {
            guard await status(of: "GET", token: token) == 401, WidgetTokenStore.load() == .token(token) else { return }
            WidgetTokenStore.clear()
        }
        // 読み込み中なら、読み終えたときの `pageLoaded` に任せる
        if !webView.isLoading { await pageLoaded(in: webView) }
    }

    /// 更新の間隔はiOSが決めるので、アプリを開いた・離れたときには自分から頼む
    static func reload() {
        WidgetCenter.shared.reloadAllTimelines()
    }

    private func issue(in webView: WKWebView) async {
        guard !isIssuing else { return }
        isIssuing = true
        defer { isIssuing = false }
        // WebViewのCookieを使うために、ページの中から呼ぶ。鍵はページのスクリプトからは見えない
        let script = """
        const response = await fetch("/api/widget/token", { method: "POST" });
        return response.ok ? (await response.json()).token : null;
        """
        let token = try? await webView.callAsyncJavaScript(script, contentWorld: .defaultClient) as? String
        // 待っているあいだにログアウトしていたら、受け取らない
        guard let token, webView.url?.path != "/login" else { return }
        if WidgetTokenStore.save(token) { Self.reload() }
    }

    /// ログアウトした。圏外で届かなくても、鍵は端末から消える
    private func revoke() async {
        guard case .token(let token) = WidgetTokenStore.load() else { return }
        WidgetTokenStore.clear()
        Self.reload()
        _ = await status(of: "DELETE", token: token)
    }

    /// 応答のステータスコード。通信できなければ nil
    private func status(of method: String, token: String) async -> Int? {
        var request = URLRequest(url: AppConfig.widgetStatusURL)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let response = try? await URLSession.shared.data(for: request).1
        return (response as? HTTPURLResponse)?.statusCode
    }
}
