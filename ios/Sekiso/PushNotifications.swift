import UIKit
import UserNotifications
import WebKit

/// 通知（APNs）。許可・端末トークン・押したときの移動だけを受け持つ。端末の登録はWeb側
/// （`src/lib/push/native.ts`）が、ログイン済みの画面から行う。
@MainActor
final class PushNotifications: NSObject {
    static let shared = PushNotifications()

    /// Web側から呼ぶときの名前（`webkit.messageHandlers.push`）
    static let handlerName = "push"

    /// この端末で受け取る設定。iOSの許可とは別に持ち、画面で「受け取らない」にしたら、許可があっても登録しない
    private var isEnabled: Bool {
        get { UserDefaults.standard.bool(forKey: "pushEnabled") }
        set { UserDefaults.standard.set(newValue, forKey: "pushEnabled") }
    }

    private var token: String?
    private var tokenWaiters: [CheckedContinuation<Void, Never>] = []

    /// 通知を押したときに開くURL。画面の用意ができる前（通知からの起動）は、取り出されるまで残す
    private var pendingURL: URL?
    var onOpen: (() -> Void)?

    func takePendingURL() -> URL? {
        defer { pendingURL = nil }
        return pendingURL
    }

    // MARK: Web側への返事

    private func status() async -> [String: Any] {
        let permission: String
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: permission = "notDetermined"
        case .denied: permission = "denied"
        default: permission = "authorized"
        }
        if permission == "authorized", isEnabled, token == nil { await fetchToken() }

        // Xcodeから入れた開発ビルドと、TestFlightのビルドでは、APNsの接続先が違う
        #if DEBUG
        let sandbox = true
        #else
        let sandbox = false
        #endif
        return ["permission": permission, "enabled": isEnabled, "token": token ?? NSNull(), "sandbox": sandbox]
    }

    private func fetchToken() async {
        UIApplication.shared.registerForRemoteNotifications()
        // 圏外では成功も失敗も返らないので、待つ時間を区切る
        let timeout = Task {
            try? await Task.sleep(for: .seconds(10))
            if !Task.isCancelled { finishWaiting() }
        }
        await withCheckedContinuation { tokenWaiters.append($0) }
        timeout.cancel()
    }

    private func finishWaiting() {
        let waiters = tokenWaiters
        tokenWaiters = []
        waiters.forEach { $0.resume() }
    }

    fileprivate func registered(_ deviceToken: Data?) {
        if let deviceToken { token = deviceToken.map { String(format: "%02x", $0) }.joined() }
        finishWaiting()
    }

    fileprivate func open(path: String) {
        guard let url = URL(string: path, relativeTo: AppConfig.baseURL)?.absoluteURL, AppConfig.isAppURL(url) else { return }
        pendingURL = url
        onOpen?()
    }
}

extension PushNotifications: WKScriptMessageHandlerWithReply {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == "https", origin.host == AppConfig.baseURL.host else {
            return (nil, "forbidden")
        }
        switch message.body as? String {
        case "status":
            break
        case "enable":
            // 拒否したことがあれば、確認は出ずに false が返る
            let granted = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
            isEnabled = granted == true
        case "disable":
            isEnabled = false
        default:
            return (nil, "unknown action")
        }
        return (await status(), nil)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        // 起動が終わるまでに付けないと、通知を押して起動したことが伝わらない
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        PushNotifications.shared.registered(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        PushNotifications.shared.registered(nil)
    }

    /// アプリを開いているあいだも、バナーと音で知らせる
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        // `path` は src/lib/push/apns.ts が載せる
        guard let path = response.notification.request.content.userInfo["path"] as? String else { return }
        PushNotifications.shared.open(path: path)
    }
}
