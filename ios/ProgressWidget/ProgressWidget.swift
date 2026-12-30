import SwiftUI
import WidgetKit

@main
struct ProgressWidgetBundle: WidgetBundle {
    var body: some Widget {
        ProgressWidget()
    }
}

struct ProgressWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "PrintProgress", provider: ProgressProvider()) { entry in
            ProgressWidgetRoot(entry: entry)
        }
        .configurationDisplayName("印刷の進捗")
        .description("印刷の進み具合と、終了の目安を表示します")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular])
    }
}

struct ProgressEntry: TimelineEntry {
    let date: Date
    let content: WidgetContent
}

struct ProgressProvider: TimelineProvider {
    private static let minute: TimeInterval = 60

    func placeholder(in context: Context) -> ProgressEntry {
        ProgressEntry(date: Date(), content: .status(.sample))
    }

    func getSnapshot(in context: Context, completion: @escaping (ProgressEntry) -> Void) {
        if context.isPreview { return completion(placeholder(in: context)) }
        Task { completion(ProgressEntry(date: Date(), content: await PrintStatusLoader.load())) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ProgressEntry>) -> Void) {
        Task {
            let content = await PrintStatusLoader.load()
            completion(Self.timeline(content: content, now: Date()))
        }
    }

    /// 次の取得はiOSの都合で遅れる。それまでも残り時間を減らし、古くなったら「不明」に変わるように、先の分まで並べる
    static func timeline(content: WidgetContent, now: Date) -> Timeline<ProgressEntry> {
        guard case .status(let status) = content else {
            return Timeline(entries: [ProgressEntry(date: now, content: content)], policy: .after(now + 30 * minute))
        }
        let expiresAt = status.at + PrintStatus.validity
        var dates = [now]
        if status.isActive {
            dates += stride(from: 5 * minute, to: PrintStatus.validity, by: 5 * minute).map { now + $0 }.filter { $0 < expiresAt }
        }
        if expiresAt > now { dates.append(expiresAt) }

        var next = now + (status.isActive ? 15 : 30) * minute
        // 終わったことが早く分かるように、目安を過ぎたところで確かめる
        if let finishAt = status.finishAt, finishAt > now { next = min(next, max(finishAt + minute, now + 5 * minute)) }
        return Timeline(entries: dates.map { ProgressEntry(date: $0, content: content) }, policy: .after(next))
    }
}

struct ProgressWidgetRoot: View {
    let entry: ProgressEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        ProgressWidgetView(entry: entry, family: family)
            .containerBackground(for: .widget) {
                switch family {
                case .accessoryRectangular, .accessoryCircular: Color.clear
                default: Color(.systemBackground)
                }
            }
            .widgetURL(AppConfig.widgetOpenURL)
    }
}
