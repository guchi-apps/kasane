import Foundation
import Security

/// ウィジェットが進捗を読むための鍵の置き場所。アプリが入れて、ウィジェットが読む。
///
/// 置く先（アクセスグループ）は書かない。両方の entitlements の `keychain-access-groups` の先頭が
/// 同じグループなので、省くとそこに入る。
enum WidgetTokenStore {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.gucchii.sekiso.widget",
        kSecAttrAccount as String: "token",
    ]

    /// `locked` は端末を再起動してから一度もロックを解いていないときなど。鍵が無いのとは区別する
    enum Value: Equatable {
        case token(String)
        case missing
        case locked
    }

    static func load() -> Value {
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &item)
        if status == errSecItemNotFound { return .missing }
        guard status == errSecSuccess, let data = item as? Data, let token = String(data: data, encoding: .utf8) else {
            return .locked
        }
        return .token(token)
    }

    static func save(_ token: String) -> Bool {
        clear()
        let values: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            // ロック画面のウィジェットからも読む。ほかの端末へは移さない
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        return SecItemAdd(query.merging(values) { $1 } as CFDictionary, nil) == errSecSuccess
    }

    static func clear() {
        SecItemDelete(query as CFDictionary)
    }
}
