import UIKit
import WebKit

/// 別タブで開くアプリ内のページ（写真の拡大など）を重ねて出し、閉じて戻れるようにする。
final class PageViewController: UIViewController {
    private let url: URL

    init(url: URL) {
        self.url = url
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) は使わない")
    }

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        // 本体と同じCookieを使う。無いとログインの確認で弾かれる
        configuration.websiteDataStore = .default()
        view = WKWebView(frame: .zero, configuration: configuration)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        navigationItem.rightBarButtonItem = UIBarButtonItem(
            systemItem: .close,
            primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) }
        )
        (view as? WKWebView)?.load(URLRequest(url: url))
    }
}
