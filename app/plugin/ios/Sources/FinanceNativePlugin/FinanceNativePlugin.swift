import AuthenticationServices
import Capacitor
import UIKit

/// ส่วนที่หน้าเว็บทำเองไม่ได้และไม่มี plugin ทางการของ Capacitor
@objc(FinanceNativePlugin)
public class FinanceNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FinanceNativePlugin"
    public let jsName = "FinanceNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportPdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isNewInstall", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?
    private var maker: PdfMaker?
    private var cover: UIView?

    /// เบลอหน้าจอทันทีที่ออกจากแอป — ภาพย่อในหน้าสลับแอปจึงไม่เห็นตัวเลขการเงิน (Android ทำใน MainActivity)
    /// วางเป็น view บนหน้าต่าง ไม่ใช่ present หน้าใหม่ เพราะจะไปชนกับแผ่นล็อกอิน/แผ่นแชร์ที่กำลังเปิดอยู่
    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.coverScreen(true) }
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.coverScreen(false) }
    }

    private func coverScreen(_ on: Bool) {
        cover?.removeFromSuperview()
        cover = nil
        guard on, let window = bridge?.webView?.window else { return }
        let view = UIVisualEffectView(effect: UIBlurEffect(style: .systemThickMaterial))
        view.frame = window.bounds
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(view)
        cover = view
    }

    /// เปิดหน้าเข้าสู่ระบบในแผ่นเบราว์เซอร์ของระบบ แล้วคืน URL ที่ Google ส่งกลับ
    /// ใช้ ASWebAuthenticationSession เพราะ Google ไม่ให้ล็อกอินใน WebView · รับ scheme ตอนรันได้ จึงไม่ต้องจด Client ID ลง Info.plist
    /// fresh = ไม่ใช้บัญชีที่ค้างอยู่ใน Safari (บังคับพิสูจน์ตัวตนใหม่)
    @objc func signIn(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url") ?? ""), url.scheme == "https", let scheme = call.getString("scheme") else {
            call.reject("url (https) and scheme are required", "FAILED")
            return
        }
        let fresh = call.getBool("fresh") ?? false
        DispatchQueue.main.async {
            var answered = false
            func answer(_ back: URL?, _ error: Error?) {
                if answered { return }
                answered = true
                self.session = nil
                if let back = back { call.resolve(["url": back.absoluteString]); return }
                let canceled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                call.reject(error?.localizedDescription ?? "Could not open the sign-in sheet", canceled ? "CANCELED" : "FAILED")
            }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { answer($0, $1) }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = fresh
            self.session = session
            if !session.start() { answer(nil, nil) }
        }
    }

    /// HTML → ไฟล์ PDF ขนาด A4 ในโฟลเดอร์ชั่วคราว (ฝั่ง JS เปิดแผ่นแชร์ต่อ)
    @objc func exportPdf(_ call: CAPPluginCall) {
        guard let html = call.getString("html") else { call.reject("html is required"); return }
        let name = call.getString("name") ?? "Report"
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController?.view else { call.reject("no window"); return }
            self.maker = PdfMaker(html: html, name: name, host: host) { result in
                self.maker = nil
                switch result {
                case .success(let file): call.resolve(["uri": file.url.absoluteString, "pages": file.pages])
                case .failure(let error): call.reject(error.localizedDescription)
                }
            }
        }
    }

    /// จริงครั้งเดียวหลังติดตั้ง — UserDefaults หายเมื่อลบแอป แต่ Keychain ไม่หาย ใช้แยก "ลงใหม่" ออกจาก "ระบบล้าง localStorage"
    @objc func isNewInstall(_ call: CAPPluginCall) {
        let key = "financeos_installed", store = UserDefaults.standard
        let fresh = !store.bool(forKey: key)
        store.set(true, forKey: key)
        call.resolve(["fresh": fresh])
    }
}

extension FinanceNativePlugin: ASWebAuthenticationPresentationContextProviding {
    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }
}
