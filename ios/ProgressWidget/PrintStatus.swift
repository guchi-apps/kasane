import Foundation

/// `/api/widget/status` の応答（`src/lib/widget/status.ts`）
struct PrintStatus: Codable {
    let at: Date
    let state: String
    let name: String?
    let percent: Int?
    let layer: Int?
    let totalLayers: Int?
    let finishAt: Date?

    /// これより古い値は、いまの状態として出さない
    static let validity: TimeInterval = 2 * 60 * 60

    var isActive: Bool { ["preparing", "printing", "paused"].contains(state) }

    static var sample: PrintStatus {
        PrintStatus(
            at: Date(), state: "printing", name: "サンプルの箱", percent: 42, layer: 88, totalLayers: 210,
            finishAt: Date().addingTimeInterval(80 * 60)
        )
    }

    static func decode(_ data: Data) throws -> PrintStatus {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode(PrintStatus.self, from: data)
    }
}

enum WidgetContent {
    case status(PrintStatus)
    case needsLogin
    /// 一度も読めていない
    case unavailable
}

enum PrintStatusLoader {
    private static let cacheKey = "lastStatus"

    static func load() async -> WidgetContent {
        let token: String
        switch WidgetTokenStore.load() {
        case .token(let value): token = value
        case .missing:
            UserDefaults.standard.removeObject(forKey: cacheKey)
            return .needsLogin
        case .locked: return cached()
        }

        var request = URLRequest(url: AppConfig.widgetStatusURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let status = (response as? HTTPURLResponse)?.statusCode
        else { return cached() }

        if status == 401 {
            // 失効した鍵を残すと、アプリが新しい鍵を受け取らない。待っているあいだに入れ替わっていたら消さない
            if WidgetTokenStore.load() == .token(token) { WidgetTokenStore.clear() }
            UserDefaults.standard.removeObject(forKey: cacheKey)
            return .needsLogin
        }
        guard status == 200, let value = try? PrintStatus.decode(data) else { return cached() }
        UserDefaults.standard.set(data, forKey: cacheKey)
        return .status(value)
    }

    /// 通信できないときは前回の値を、確かめた時刻とともに出す
    private static func cached() -> WidgetContent {
        guard let data = UserDefaults.standard.data(forKey: cacheKey), let value = try? PrintStatus.decode(data) else {
            return .unavailable
        }
        return .status(value)
    }
}
