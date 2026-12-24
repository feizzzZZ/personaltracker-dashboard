package io.github.feizzzzz.financeos;

import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // หน้าสลับแอปไม่โชว์ตัวเลขการเงิน (Android 13+) — ไม่ใช้ FLAG_SECURE เพราะจะจับภาพหน้าจอเองไม่ได้ด้วย
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        // พื้นก่อนหน้าเว็บวาดเสร็จ: ตามโหมดมืด/สว่างของเครื่อง ไม่ให้วาบขาวตอนกลางคืน
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(getColor(R.color.launch));
    }
}
