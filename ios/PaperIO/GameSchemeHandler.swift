import Foundation
import WebKit

/**
 * Serves the web build packed into the app bundle under `game/` at
 * `app://game/`, so the page, its module worker, `fetch` and WebAssembly
 * share one origin as they do on the web. MIME types are set here:
 * streaming WebAssembly compilation refuses anything but `application/wasm`.
 */
final class GameSchemeHandler: NSObject, WKURLSchemeHandler {

    static let scheme = "app"
    static let host = "game"
    static let startURL = URL(string: "\(scheme)://\(host)/index.html")!

    private let root: URL? = Bundle.main.resourceURL?.appendingPathComponent("game", isDirectory: true)

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        guard let file = root?.appendingPathComponent(path).standardizedFileURL,
              let root, file.path.hasPrefix(root.standardizedFileURL.path),
              let data = try? Data(contentsOf: file) else {
            respond(task, url: url, status: 404, type: "text/plain", data: Data("Not Found".utf8))
            return
        }
        respond(task, url: url, status: 200, type: Self.mimeType(path), data: data)
    }

    // Every response is sent whole in `start`, so there is nothing to cancel.
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, type: String, data: Data) {
        let headers = ["Content-Type": type, "Content-Length": String(data.count)]
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    static func mimeType(_ file: String) -> String {
        switch (file as NSString).pathExtension.lowercased() {
        case "html": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "wasm": return "application/wasm"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "mp3": return "audio/mpeg"
        case "ogg": return "audio/ogg"
        case "wav": return "audio/wav"
        case "txt": return "text/plain"
        default: return "application/octet-stream"
        }
    }
}
