package io.github.feizzzzz.financeos.plugin;

import android.content.Context;
import android.content.SharedPreferences;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** ส่วนที่หน้าเว็บทำเองไม่ได้ — ล็อกอินของ Android ใช้ @capacitor/browser (Custom Tab) จึงไม่มี signIn ที่นี่ */
@CapacitorPlugin(name = "FinanceNative")
public class FinanceNativePlugin extends Plugin {

    private WebView printView; // ถือไว้จนระบบพิมพ์อ่านเสร็จ ไม่งั้นถูกเก็บกวาดกลางทาง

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
