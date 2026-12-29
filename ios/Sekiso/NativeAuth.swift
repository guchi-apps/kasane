import AuthenticationServices
import UIKit

enum NativeAuthResult {
    case code(String)
    case failed
    case cancelled
}

/// Googleログインを iOS 標準の認証シートで行う。Googleは埋め込みのWebViewでのログインを拒むため。
/// 戻る `code` は一度きりで、WKWebViewのCookieにある `code_verifier` が無ければ交換できない。
final class NativeAuth: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    func start(url: URL, completion: @escaping (NativeAuthResult) -> Void) {
        // 連打で2枚目のシートを出さない
        guard session == nil else { return }

        let session = ASWebAuthenticationSession(
            url: url,
            callback: .customScheme(AppConfig.authCallbackScheme)
        ) { [weak self] callbackURL, error in
            DispatchQueue.main.async {
                self?.session = nil
                completion(Self.result(callbackURL: callbackURL, error: error))
            }
        }
        session.presentationContextProvider = self
        // SafariのGoogleのログイン状態を使い、毎回パスワードを求められないようにする
        session.prefersEphemeralWebBrowserSession = false
        self.session = session

        if !session.start() {
            self.session = nil
            completion(.failed)
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            let windows = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows)
            return windows.first(where: \.isKeyWindow) ?? windows.first ?? ASPresentationAnchor()
        }
    }

    private static func result(callbackURL: URL?, error: Error?) -> NativeAuthResult {
        if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
            return .cancelled
        }
        guard
            let callbackURL,
            let items = URLComponents(url: callbackURL, resolvingAgainstBaseURL: false)?.queryItems,
            let code = items.first(where: { $0.name == "code" })?.value,
            !code.isEmpty
        else {
            return .failed
        }
        return .code(code)
    }
}
