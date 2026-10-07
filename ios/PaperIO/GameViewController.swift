import UIKit
import WebKit

/**
 * The whole game is the web build, served from the app bundle by
 * `GameSchemeHandler`, full screen in a WKWebView. Nothing of the game
 * lives here.
 */
final class GameViewController: UIViewController, WKNavigationDelegate {

    private var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "GameBackground")
        showGame()
    }

    /**
     * A fresh WebView on the start page. Progress lives in the page's
     * localStorage, so a start after the web process died resumes where
     * the player was.
     */
    private func showGame() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(GameSchemeHandler(), forURLScheme: GameSchemeHandler.scheme)
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        let webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.navigationDelegate = self
        // The page lays itself out with env(safe-area-inset-*); no scrolling or zoom.
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif

        self.webView?.removeFromSuperview()
        self.webView = webView
        view.addSubview(webView)
        webView.load(URLRequest(url: startURL()))
    }

    /// Debug builds take the page's URL parameters from the launch
    /// arguments: `simctl launch <device> me.slavshik.paperio -query autoplay&play`.
    private func startURL() -> URL {
        #if DEBUG
        if let query = UserDefaults.standard.string(forKey: "query"),
           var parts = URLComponents(url: GameSchemeHandler.startURL, resolvingAgainstBaseURL: false) {
            parts.query = query
            if let url = parts.url { return url }
        }
        #endif
        return GameSchemeHandler.startURL
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    // A joystick drag near an edge must not pull in Control Center or go home.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

    // The game stays in the WebView; any other link opens outside it.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == GameSchemeHandler.scheme && url.host == GameSchemeHandler.host {
            return decisionHandler(.allow)
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated || action.targetFrame == nil {
            UIApplication.shared.open(url)
        }
    }

    // The web process was killed (usually for memory) or crashed: replace
    // the dead WebView rather than leave a blank screen.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === self.webView else { return }
        showGame()
    }
}
