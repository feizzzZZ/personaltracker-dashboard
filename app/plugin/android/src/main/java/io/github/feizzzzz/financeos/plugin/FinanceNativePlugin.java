package io.github.feizzzzz.financeos.plugin;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** ส่วนที่หน้าเว็บทำเองไม่ได้ (ฝั่ง iPhone: FinanceNativePlugin.swift — คำสั่งชุดเดียวกัน) */
@CapacitorPlugin(name = "FinanceNative")
public class FinanceNativePlugin extends Plugin {

    private WebView printView; // ถือไว้จนระบบพิมพ์อ่านเสร็จ ไม่งั้นถูกเก็บกวาดกลางทาง
    private PluginCall signing; // เปิดหน้าล็อกอินอยู่ รอ Google ส่งกลับ (อ่าน/เขียนจาก main thread เท่านั้น)
    private boolean inFront = true;

    /**
     * หน้าล็อกอินของ Google ในเบราว์เซอร์ของระบบ (Custom Tab) → คืนลิงก์ที่ Google ส่งกลับเข้าแอป
     * ไม่ใช้ @capacitor/browser: ตัวนั้นเปิดหน้าโปร่งใสมาคั่นก่อน แล้วตั้งตัวรับทีหลัง เครื่องช้าจึงได้หน้าโปร่งใสค้างทับแอป
     * กดอะไรไม่ได้ และหน้าล็อกอินไม่ขึ้น (เจอบนเครื่องจำลอง 2 ใน 5 รอบ)
     */
    @PluginMethod
    public void signIn(PluginCall call) {
        String url = call.getString("url", "");
        getActivity().runOnUiThread(() -> {
            signing = call;
            try {
                new CustomTabsIntent.Builder().setShareState(CustomTabsIntent.SHARE_STATE_OFF).build().launchUrl(getActivity(), Uri.parse(url));
            } catch (RuntimeException e) { // ไม่มีเบราว์เซอร์ในเครื่อง
                signing = null;
                call.reject(e.getMessage());
            }
        });
    }

    /** Google ส่งกลับด้วยลิงก์ของแอป (จดไว้ใน AndroidManifest) — ระบบเรียกตรงนี้ก่อน onResume เสมอ */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        Uri back = intent.getData();
        if (signing == null || back == null || !signing.getString("scheme", "").equals(back.getScheme())) return;
        JSObject r = new JSObject();
        r.put("url", back.toString());
        signing.resolve(r);
        signing = null;
    }

    @Override
    protected void handleOnPause() {
        inFront = false;
    }

    /** กลับมาที่แอปโดยไม่มีลิงก์จาก Google = ผู้ใช้ปิดหน้าล็อกอินเอง · รอครู่หนึ่ง เผื่อเบราว์เซอร์แค่สลับหน้าตอนเปิดครั้งแรก */
    @Override
    protected void handleOnResume() {
        inFront = true;
        PluginCall waiting = signing;
        if (waiting == null) return;
        getBridge().getWebView().postDelayed(() -> {
            if (!inFront || signing != waiting) return;
            signing = null;
            waiting.reject("closed", "CANCELED");
        }, 800);
    }

    /** เปิดหน้าพิมพ์ของระบบ — เลือก "บันทึกเป็น PDF" ได้ในนั้น */
    @PluginMethod
    public void exportPdf(PluginCall call) {
        String html = call.getString("html");
        String name = call.getString("name", "Report");
        if (html == null) {
            call.reject("html is required");
            return;
        }
        getActivity().runOnUiThread(() -> {
            WebView web = new WebView(getActivity());
            printView = web;
            web.setWebViewClient(
                new WebViewClient() {
                    private boolean done;

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (done) return;
                        done = true;
                        PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        PrintAttributes a4 = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
                        printer.print(name, view.createPrintDocumentAdapter(name), a4);
                        call.resolve(new JSObject());
                    }
                }
            );
            web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }

    /** จริงครั้งเดียวหลังติดตั้ง */
    @PluginMethod
    public void isNewInstall(PluginCall call) {
        SharedPreferences store = getContext().getSharedPreferences("financeos", Context.MODE_PRIVATE);
        boolean fresh = !store.getBoolean("installed", false);
        store.edit().putBoolean("installed", true).apply();
        JSObject r = new JSObject();
        r.put("fresh", fresh);
        call.resolve(r);
    }
}
