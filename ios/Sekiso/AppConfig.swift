import Foundation

/// アプリとウィジェットで使う定数。画面と機能はすべてWeb版にあり、アプリはそれを開くだけにする。
enum AppConfig {
    /// Web版のURL。開発サーバーへ向けるときはここだけを変える
    static let baseURL = URL(string: "https://sekiso.gucchii.com/")!

    /// Googleログインの戻り先のスキーム。`src/lib/auth-native.ts` の `NATIVE_AUTH_REDIRECT` と、
    /// Supabaseの許可リダイレクトURLに揃える
    static let authCallbackScheme = "sekiso"

    /// ウィジェットの読み取り口（`src/app/api/widget/status`）
    static let widgetStatusURL = baseURL.appending(path: "api/widget/status")

    /// ウィジェットを押したときのURL。iOSはウィジェットの持ち主のアプリへ渡すので、スキームの登録は要らない
    static let widgetOpenURL = URL(string: "\(authCallbackScheme)://home")!

    /// User-Agentの末尾に足す印。Web側は `SekisoIOS/` でアプリと判定する。
    /// 既定の `Mobile/…` は、消すとスマホ向けの判定が崩れるので残して足す
    static var userAgentApplicationName: String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        return "Mobile/15E148 SekisoIOS/\(version)"
    }

    /// アプリの中で開くWeb版の画面か（ホスト・スキーム・ポートまで一致）
    static func isAppURL(_ url: URL) -> Bool {
        url.scheme == baseURL.scheme && url.host == baseURL.host && url.port == baseURL.port
    }
}
