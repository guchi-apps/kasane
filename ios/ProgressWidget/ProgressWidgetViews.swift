import SwiftUI
import WidgetKit

/// 表示の中身。文言はWeb版のホームの状態カード（`status-card.tsx`）に揃える
struct ProgressWidgetView: View {
    let entry: ProgressEntry
    let family: WidgetFamily

    var body: some View {
        let display = Display(entry: entry)
        switch family {
        case .accessoryCircular: CircularView(display: display)
        case .accessoryRectangular: RectangularView(display: display)
        default: HomeView(display: display, isWide: family == .systemMedium)
        }
    }
}

struct Display {
    enum Tone { case normal, good, warning, muted }

    let tag: String
    let tone: Tone
    /// ロック画面の円に、%の代わりに出す印
    let symbol: String
    var name: String?
    /// 進捗を出すとき（準備中・印刷中・一時停止）だけ入る
    var percent: Int?
    var message = ""
    var remaining: String?
    var finish: String?
    var layers: String?
    var checkedAt: String?

    init(entry: ProgressEntry) {
        guard case .status(let status) = entry.content else {
            if case .needsLogin = entry.content {
                (tag, tone, symbol) = ("未ログイン", .muted, "person.crop.circle.badge.questionmark")
                message = "アプリを開いてログインしてください"
            } else {
                (tag, tone, symbol) = ("不明", .muted, "questionmark")
                message = "状態を読み込めませんでした"
            }
            return
        }

        checkedAt = "\(Self.time(status.at))時点"
        let isFresh = entry.date < status.at + PrintStatus.validity
        switch isFresh ? status.state : "unknown" {
        case "preparing": (tag, tone, symbol) = ("準備中", .normal, "printer")
        case "printing": (tag, tone, symbol) = ("印刷中", .normal, "printer")
        case "paused": (tag, tone, symbol) = ("一時停止", .warning, "pause.fill")
        case "finished":
            (tag, tone, symbol) = ("完了", .good, "checkmark")
            message = "印刷が終わりました"
        case "failed":
            (tag, tone, symbol) = ("停止", .warning, "exclamationmark.triangle.fill")
            message = status.percent.map { "\($0)%で停止" } ?? "印刷が停止しました"
        case "idle":
            (tag, tone, symbol) = ("待機中", .muted, "zzz")
            message = "印刷していません"
            return
        default:
            (tag, tone, symbol) = ("不明", .muted, "questionmark")
            message = "いまの状態が分かりません"
            return
        }

        name = status.name
        guard status.isActive else { return }
        percent = status.percent
        message = "\(tag)です"
        if let layer = status.layer, let total = status.totalLayers, total > 0 { layers = "層 \(layer) / \(total)" }
        // 目安を過ぎたら、終わったかどうかは次に読むまで分からない
        if let finishAt = status.finishAt, finishAt > entry.date {
            let minutes = Int((finishAt.timeIntervalSince(entry.date) / 60).rounded(.up))
            remaining = "残り \(minutes >= 60 ? "\(minutes / 60)時間" : "")\(minutes % 60)分"
            finish = "\(Self.time(finishAt))ごろ終了"
        }
    }

    /// Web版と同じく日本時間で出す
    private static func time(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "Asia/Tokyo")
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }
}

// MARK: - ホーム画面

private struct HomeView: View {
    let display: Display
    let isWide: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            TagView(display: display)
            if let name = display.name {
                Text(name).font(.system(size: 13, weight: .bold)).lineLimit(1).padding(.top, 5)
            }
            Spacer(minLength: 2)
            if let percent = display.percent {
                progress(percent)
            } else {
                Text(display.message).font(.system(size: 14, weight: .bold)).fixedSize(horizontal: false, vertical: true)
                if let checkedAt = display.checkedAt { small(checkedAt).padding(.top, 2) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private func progress(_ percent: Int) -> some View {
        HStack(alignment: .lastTextBaseline) {
            (Text("\(percent)").font(.system(size: 36, weight: .bold)) + Text("%").font(.system(size: 17, weight: .bold)))
                .monospacedDigit()
                .widgetAccentable()
            if isWide {
                Spacer()
                VStack(alignment: .trailing, spacing: 1) {
                    if let remaining = display.remaining { Text(remaining).font(.system(size: 15, weight: .bold)) }
                    if let finish = display.finish { small(finish) }
                }
            }
        }
        Bar(percent: percent, color: display.tone == .warning ? .orange : Color(red: 0.02, green: 0.59, blue: 0.41))
            .frame(height: 7)
            .padding(.vertical, 5)
        if isWide {
            HStack {
                if let layers = display.layers { small(layers) }
                Spacer()
                if let checkedAt = display.checkedAt { small(checkedAt) }
            }
        } else if let remaining = display.remaining, let finish = display.finish {
            small(remaining)
            small(finish)
        } else if let checkedAt = display.checkedAt {
            small(checkedAt)
        }
    }

    private func small(_ text: String) -> some View {
        Text(text).font(.system(size: 11.5)).monospacedDigit().foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
    }
}

private struct TagView: View {
    let display: Display
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Text(display.tag)
            .font(.system(size: 11, weight: .bold))
            .foregroundStyle(foreground)
            .padding(.horizontal, 9)
            .padding(.vertical, 2)
            .background(background, in: Capsule())
    }

    private var isDark: Bool { colorScheme == .dark }

    private var foreground: Color {
        switch display.tone {
        case .normal: Color(.systemBackground)
        case .good: isDark ? .green : Color(red: 0.02, green: 0.37, blue: 0.27)
        case .warning: isDark ? .orange : Color(red: 0.57, green: 0.25, blue: 0.05)
        case .muted: .primary
        }
    }

    private var background: Color {
        switch display.tone {
        case .normal: .primary
        case .good: .green.opacity(0.22)
        case .warning: .orange.opacity(0.22)
        case .muted: .gray.opacity(0.25)
        }
    }
}

private struct Bar: View {
    let percent: Int
    let color: Color

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(.primary.opacity(0.15))
                Capsule().fill(color).frame(width: proxy.size.width * CGFloat(min(max(percent, 0), 100)) / 100).widgetAccentable()
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: - ロック画面（単色で描かれるので、色では区別しない）

private struct RectangularView: View {
    let display: Display

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(display.name ?? display.tag).font(.system(size: 15, weight: .bold)).lineLimit(1)
            if let percent = display.percent {
                Bar(percent: percent, color: .primary).frame(height: 6)
                line("\(percent)%・\(display.finish ?? display.tag)")
            } else {
                line(display.message)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func line(_ text: String) -> some View {
        Text(text).font(.system(size: 13)).monospacedDigit().lineLimit(2).minimumScaleFactor(0.8)
    }
}

private struct CircularView: View {
    let display: Display

    var body: some View {
        ZStack {
            Circle().stroke(.primary.opacity(0.25), lineWidth: 5)
            if let percent = display.percent {
                Circle()
                    .trim(from: 0, to: CGFloat(min(max(percent, 0), 100)) / 100)
                    .stroke(.primary, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .widgetAccentable()
                VStack(spacing: 0) {
                    if display.tone == .warning { Image(systemName: display.symbol).font(.system(size: 9)) }
                    Text("\(percent)%").font(.system(size: 16, weight: .bold)).monospacedDigit().minimumScaleFactor(0.7)
                }
                .padding(8)
            } else {
                Image(systemName: display.symbol).font(.system(size: 20, weight: .semibold))
            }
        }
        .padding(3)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(display.percent.map { "\(display.tag) \($0)%" } ?? display.message)
    }
}
