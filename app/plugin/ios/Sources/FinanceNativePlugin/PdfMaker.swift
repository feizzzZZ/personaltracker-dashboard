import UIKit
import WebKit

/// วาดหน้า HTML ใน WebView ที่ซ่อนอยู่ แล้วแบ่งเป็นหน้า A4 ด้วยตัวจัดหน้าพิมพ์ของ iOS
final class PdfMaker: NSObject, WKNavigationDelegate {
    struct File { let url: URL; let pages: Int }

    private final class A4: UIPrintPageRenderer {
        static let paper = CGRect(x: 0, y: 0, width: 595.2, height: 841.8)
        override var paperRect: CGRect { return A4.paper }
        override var printableRect: CGRect { return A4.paper.insetBy(dx: 28, dy: 34) }
    }

    private let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 794, height: 1123))
    private let name: String
    private var done: ((Result<File, Error>) -> Void)?

    init(html: String, name: String, host: UIView, done: @escaping (Result<File, Error>) -> Void) {
        self.name = name
        self.done = done
        super.init()
        web.navigationDelegate = self
        host.insertSubview(web, at: 0)          // อยู่ในหน้าต่างแต่ใต้หน้าแอป — WebView ที่ไม่อยู่ในหน้าต่างถูกระบบหยุดงานได้
        web.loadHTMLString(html, baseURL: nil)
    }

    private func finish(_ result: Result<File, Error>) {
        web.removeFromSuperview()
        let cb = done
        done = nil
        cb?(result)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // รอฟอนต์ไทย ไม่เกิน 4 วิ (ออฟไลน์ = ใช้ฟอนต์ของเครื่อง)
        let wait = "await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 4000))]); return true"
        webView.callAsyncJavaScript(wait, arguments: [:], in: nil, in: .defaultClient) { _ in self.render() }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(.failure(error)) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(.failure(error)) }

    private func render() {
        let renderer = A4()
        renderer.addPrintFormatter(web.viewPrintFormatter(), startingAtPageAt: 0)
        let pages = renderer.numberOfPages
        let data = UIGraphicsPDFRenderer(bounds: A4.paper).pdfData { ctx in
            renderer.prepare(forDrawingPages: NSRange(location: 0, length: pages))
            for i in 0..<pages {
                ctx.beginPage()
                renderer.drawPage(at: i, in: ctx.pdfContextBounds)
            }
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name + ".pdf")
        do {
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            finish(.success(File(url: url, pages: pages)))
        } catch { finish(.failure(error)) }
    }
}
