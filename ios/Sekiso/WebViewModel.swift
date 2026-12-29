import Combine
import Network
import SwiftUI
import UIKit
import WebKit

enum LoadFailure {
    case offline
    case server
}

/// Web版を開く WKWebView と、その読み込み状態を持つ。
@MainActor
final class WebViewModel: NSObject, ObservableObject {
    @Published private(set) var failure: LoadFailure?

    let webView: WKWebView

    private let auth = NativeAuth()
    private let widgetSession = WidgetSession()
    private let pathMonitor = NWPathMonitor()
    private var isNetworkAvailable = true
    private var hasStarted = false
    /// 読み込みに失敗した画面。失敗すると `webView.url` は前の画面のままなので、再試行はこちらを開く。
    /// 失敗していないときの「今の画面」は、Next.jsの画面内の移動も反映する `webView.url` を使う
    private var failedURL: URL?
    /// `/auth/signin` を開いてから認証シートを出すまでのあいだの、ログイン後の戻り先
    private var pendingSignInNext: String?
    /// ダウンロード中のファイルの保存先
    private var downloads: [ObjectIdentifier: URL] = [:]

    override init() {
        let configuration = WKWebViewConfiguration()
        // Cookieを端末に残し、再起動してもログインを保つ
        configuration.websiteDataStore = .default()
        configuration.applicationNameForUserAgent = AppConfig.userAgentApplicationName
        configuration.userContentController.addScriptMessageHandler(
            PushNotifications.shared, contentWorld: .page, name: PushNotifications.handlerName
        )

        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()

        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        // 読み込み前に白い面が出ないよう、ヘッダーと同じ色を下地にする
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "HeaderBand")
        webView.scrollView.backgroundColor = UIColor(named: "HeaderBand")
    }

    deinit {
        pathMonitor.cancel()
    }

    func startIfNeeded() {
        guard !hasStarted else { return }
        hasStarted = true

        pathMonitor.pathUpdateHandler = { [weak self] path in
            let available = path.status == .satisfied
            DispatchQueue.main.async { self?.networkChanged(available: available) }
        }
        pathMonitor.start(queue: .main)
        PushNotifications.shared.onOpen = { [weak self] in self?.openFromNotification() }
        load(PushNotifications.shared.takePendingURL() ?? AppConfig.baseURL)
    }

    private func openFromNotification() {
        guard let url = PushNotifications.shared.takePendingURL() else { return }
        closeSheets()
        load(url)
    }

    /// ウィジェットを押した。起動の途中とホームを開いているときは、そのままでホームになる
    func openHome() {
        guard hasStarted else { return }
        closeSheets()
        if failure == nil, let url = webView.url, AppConfig.isAppURL(url), url.path == "/" { return }
        failure = nil
        load(AppConfig.baseURL)
    }

    func appActivated() {
        Task { await widgetSession.appActivated(webView: webView) }
    }

    private func closeSheets() {
        // 重ねて開いたページ（写真の拡大など）は閉じる。確認のダイアログは、答えを待つWeb側が止まるので閉じない
        let root = webView.window?.rootViewController
        if root?.presentedViewController is UINavigationController { root?.dismiss(animated: false) }
    }

    func retry() {
        failure = nil
        load(failedURL ?? webView.url ?? AppConfig.baseURL)
    }

    private func load(_ url: URL) {
        webView.load(URLRequest(url: url))
    }

    private func load(path: String, query: [URLQueryItem]) {
        var components = URLComponents(url: AppConfig.baseURL.appending(path: path), resolvingAgainstBaseURL: false)
        components?.queryItems = query
        if let url = components?.url { load(url) }
    }

    private func networkChanged(available: Bool) {
        let recovered = available && !isNetworkAvailable
        isNetworkAvailable = available
        if recovered, failure == .offline { retry() }
    }

    private func fail(with error: Error) {
        let nsError = error as NSError
        // 別の読み込みに置き換わった・自分で止めた（認証シート・ダウンロード・5xx）場合は失敗にしない
        if nsError.domain == NSURLErrorDomain, nsError.code == NSURLErrorCancelled { return }
        if nsError.domain == "WebKitErrorDomain", nsError.code == 102 { return }

        let failingURL = nsError.userInfo[NSURLErrorFailingURLErrorKey] as? URL
        failedURL = failingURL.flatMap { AppConfig.isAppURL($0) ? $0 : nil }

        let offlineCodes: Set<Int> = [
            NSURLErrorNotConnectedToInternet,
            NSURLErrorNetworkConnectionLost,
            NSURLErrorDataNotAllowed,
            NSURLErrorInternationalRoamingOff,
        ]
        let offline = !isNetworkAvailable || (nsError.domain == NSURLErrorDomain && offlineCodes.contains(nsError.code))
        failure = offline ? .offline : .server
    }

    /// Supabaseの認可URLで、戻り先がこのアプリのもの
    private func isAuthorizeURL(_ url: URL) -> Bool {
        guard url.scheme == "https", url.path == "/auth/v1/authorize" else { return false }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        let redirect = items?.first(where: { $0.name == "redirect_to" })?.value
        return redirect?.hasPrefix("\(AppConfig.authCallbackScheme)://") == true
    }

    private func signIn(url: URL, next: String) {
        auth.start(url: url) { [weak self] result in
            switch result {
            case .code(let code):
                self?.load(path: "auth/callback", query: [
                    URLQueryItem(name: "code", value: code),
                    URLQueryItem(name: "next", value: next),
                ])
            case .failed:
                self?.load(path: "login", query: [URLQueryItem(name: "error", value: "signin_failed")])
            case .cancelled:
                break
            }
        }
    }

    /// async の中で直接呼ぶと非同期版の `open` になるので、ここを通す
    private func openExternally(_ url: URL) {
        UIApplication.shared.open(url)
    }

    private func present(_ controller: UIViewController) -> Bool {
        guard var top = webView.window?.rootViewController else { return false }
        while let presented = top.presentedViewController { top = presented }
        top.present(controller, animated: true)
        return true
    }
}

// MARK: - 読み込み

extension WebViewModel: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url else { return .cancel }
        if ["about", "blob", "data"].contains(url.scheme ?? "") { return .allow }

        // targetFrame が無いのは別タブのリンク。createWebViewWith で扱う
        guard let frame = navigationAction.targetFrame else { return .allow }
        // 埋め込み（iframe）はそのまま
        if !frame.isMainFrame { return .allow }

        if AppConfig.isAppURL(url) {
            if url.path == "/auth/signin" {
                let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
                pendingSignInNext = items?.first(where: { $0.name == "next" })?.value ?? "/"
            } else {
                pendingSignInNext = nil
            }
            return .allow
        }

        // /auth/signin の転送先。code_verifier のCookieはここまでの応答でWebViewに入っている
        if let next = pendingSignInNext, isAuthorizeURL(url) {
            pendingSignInNext = nil
            signIn(url: url, next: next)
            return .cancel
        }

        // ほかのサイトへ移るものはSafariで開く
        openExternally(url)
        return .cancel
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse
    ) async -> WKNavigationResponsePolicy {
        let response = navigationResponse.response as? HTTPURLResponse
        // 再起動中などの 502/503 を、素のエラーページのまま見せない
        if navigationResponse.isForMainFrame, let response, response.statusCode >= 500 {
            failedURL = response.url
            failure = .server
            return .cancel
        }
        let disposition = response?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        if disposition.lowercased().hasPrefix("attachment") || !navigationResponse.canShowMIMEType {
            return .download
        }
        return .allow
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        failure = nil
        Task { await widgetSession.pageLoaded(in: webView) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(with: error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail(with: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // 描画プロセスが落ちると白い画面のまま戻らない
        // 失敗の画面を出しているあいだは、開こうとしていた画面を読み直す
        if failure == nil {
            load(webView.url ?? AppConfig.baseURL)
        } else {
            retry()
        }
    }
}

// MARK: - ダウンロード

extension WebViewModel: WKDownloadDelegate {
    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String
    ) async -> URL? {
        // 保存先にファイルがあると失敗するので、毎回新しい場所を作る
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            return nil
        }
        let destination = directory.appending(path: suggestedFilename)
        downloads[ObjectIdentifier(download)] = destination
        return destination
    }

    /// 受け取ったファイルは共有シートへ渡す（「ファイルに保存」や別のアプリで開ける）
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        // iPadは出す位置の指定が無いと落ちる
        share.popoverPresentationController?.sourceView = webView
        share.popoverPresentationController?.sourceRect = CGRect(
            x: webView.bounds.midX, y: webView.bounds.midY, width: 0, height: 0
        )
        share.completionWithItemsHandler = { _, _, _, _ in
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        _ = present(share)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(download))
        let alert = UIAlertController(title: nil, message: "ダウンロードできませんでした。", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        _ = present(alert)
    }
}

// MARK: - 別タブとダイアログ

extension WebViewModel: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // target="_blank" のリンク。アプリのページは重ねて開き、ほかのサイトはSafariで開く
        if let url = navigationAction.request.url {
            if AppConfig.isAppURL(url) {
                _ = present(UINavigationController(rootViewController: PageViewController(url: url)))
            } else {
                openExternally(url)
            }
        }
        return nil
    }

    /// `window.confirm()`。実装しないと常に false が返り、削除などが黙って効かなくなる
    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo
    ) async -> Bool {
        await withCheckedContinuation { continuation in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "キャンセル", style: .cancel) { _ in continuation.resume(returning: false) })
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in continuation.resume(returning: true) })
            guard present(alert) else { return continuation.resume(returning: false) }
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo
    ) async {
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in continuation.resume() })
            guard present(alert) else { return continuation.resume() }
        }
    }
}

/// SwiftUI に WKWebView を置くための入れ物。WebView は WebViewModel が持ち続ける
struct WebViewContainer: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> WKWebView { webView }

    func updateUIView(_ webView: WKWebView, context: Context) {}
}
