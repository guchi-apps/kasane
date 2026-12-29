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
        var request = URLRequest(url: AppConfig.widgetStatusURL)
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        _ = try? await URLSession.shared.data(for: request)
    }
}
