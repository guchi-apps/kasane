import SwiftUI

struct ContentView: View {
    @StateObject private var model = WebViewModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            // ステータスバーの部分はWebのヘッダーと同じ色で塗る。WebViewはその下から始める
            Color("HeaderBand").ignoresSafeArea()

            // 下端はWeb側が env(safe-area-inset-bottom) で空ける。キーボードの分は避けたままにする
            WebViewContainer(webView: model.webView)
                .ignoresSafeArea(.container, edges: .bottom)

            if let failure = model.failure {
                ConnectionErrorView(failure: failure, retry: model.retry)
            }
        }
        .onAppear { model.startIfNeeded() }
        .onChange(of: scenePhase) { _, phase in
            // 別のアプリにいるあいだに回線が戻っていることがある
            if phase == .active, model.failure != nil { model.retry() }
            if phase == .active { model.appActivated() }
            if phase != .inactive { WidgetSession.reload() }
        }
        .onOpenURL { url in
            if url == AppConfig.widgetOpenURL { model.openHome() }
        }
    }
}

struct ConnectionErrorView: View {
    let failure: LoadFailure
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Text(failure == .offline ? "インターネットに接続できません" : "sekisoに接続できません")
                .font(.headline)
            Text(failure == .offline ? "回線を確認してください。" : "少し待ってから、もう一度お試しください。")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Button("再読み込み", action: retry)
                .buttonStyle(.borderedProminent)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemBackground))
    }
}
