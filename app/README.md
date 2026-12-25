# Finance OS — แอป iPhone / Android

แอปที่ลงในเครื่องจริง ใช้**โค้ดหน้าเว็บชุดเดียวกัน** (`../index.html` + `../js/`) และ**ชีตเดียวกัน** — เว็บกับแอปเปิดพร้อมกันได้ แก้ที่ไหนอีกฝั่งเห็นตาม
เว็บเดิมใช้ได้ตามปกติ ไม่มีไฟล์ไหนของเว็บถูกแก้เพื่อแอป

## ได้อะไรเพิ่มจากเว็บ

| | เว็บ (เพิ่มไปหน้าจอโฮม) | แอป |
|---|---|---|
| ล็อกอิน Google | อยู่ได้ ~1 ชั่วโมง แล้วต้องแตะต่ออายุ | ล็อกอินครั้งเดียว ต่ออายุเองเงียบ ๆ |
| ปลดล็อก | พิมพ์รหัสผ่าน | Face ID / ลายนิ้วมือ (หรือรหัสผ่าน) |
| กลับมาที่แอป | รอแตะ Sync เมื่อการล็อกอินหมดอายุ | อัปเดตเองทุกครั้ง |
| หน้าสลับแอป | เห็นตัวเลข | เบลอ (iPhone) / ไม่มีภาพ (Android 13 ขึ้นไป) |
| Backup · PDF | ดาวน์โหลดผ่านเบราว์เซอร์ | แผ่นแชร์ของเครื่อง (iPhone) · หน้าพิมพ์ (Android) |
| แจ้งเตือนแบบเด้ง | ✓ | **ยังไม่มี** — ให้เว็บรับไปก่อน (รายการใน 🔔 ครบเหมือนกัน) |
| อัปเดตเวอร์ชัน | เอง | ต้อง build ใหม่ (แอปบอกเมื่อเว็บใหม่กว่า) |

## 1. ตั้งค่า Google (ครั้งเดียว ~10 นาที)

แอปใช้ Client ID คนละตัวกับเว็บ แนะนำให้**สร้างโปรเจกต์ใหม่แยกจากของเว็บ** เพราะเลือกผู้ใช้แบบ Personal ได้:
การล็อกอินไม่หมดอายุทุก 7 วัน ไม่ต้องส่งแอปให้ Google ตรวจ และไม่มีหน้าเตือนว่าแอปยังไม่ผ่านการตรวจ

1. เปิด [Google Cloud Console](https://console.cloud.google.com/) ด้วยบัญชีที่เป็นเจ้าของชีต → สร้างโปรเจกต์ใหม่ เช่น `Finance OS app`
2. **APIs & Services → Library** → เปิดใช้ **Google Sheets API** (และ **Google Drive API** ถ้าใช้ "นำเข้าจาก Drive")
3. **Google Auth Platform → Get started** → ชื่อแอป + อีเมล · ประเภทผู้ใช้เลือก **Personal** (ใช้ได้เฉพาะบัญชีที่สร้าง และเปลี่ยนทีหลังไม่ได้)
4. **Google Auth Platform → Clients → Create client**
   - iPhone: ชนิด **iOS** · Bundle ID `io.github.feizzzzz.financeos`
   - Android: ชนิด **Android** · Package name `io.github.feizzzzz.financeos` · SHA-1 ของกุญแจที่เซ็น APK → หลังสร้างเปิด **Advanced settings → Enable custom URI scheme** (ปิดอยู่เป็นค่าเริ่มต้น ถ้าไม่เปิดจะล็อกอินไม่ได้)
5. คัดลอก Client ID ที่ได้ — ไม่มี client secret ให้เก็บ แอปชนิดนี้ไม่ใช้

> ถ้าใช้โปรเจกต์เดิมของเว็บที่ยังเป็นสถานะ **Testing** Google จะให้ล็อกอินใหม่ทุก 7 วัน

## 2. ลงบน iPhone (ต้องมี Mac)

ต้องมี [Node.js](https://nodejs.org/) 22 ขึ้นไป และ Xcode รุ่นที่เครื่องคุณใช้ได้ (เปิดครั้งแรกให้เลือกติดตั้ง **iOS** ด้วย · เผื่อที่ว่างราว 30 GB):

| Mac | Xcode | iPhone |
|---|---|---|
| ชิป Apple (M1 ขึ้นไป) · macOS 26.6 ขึ้นไป | **27** จาก App Store | iOS 17 ขึ้นไป |
| ชิป Apple · macOS เก่ากว่า 26.6 | [อัปเดต macOS](https://support.apple.com/en-us/127455) ก่อน (ชิป Apple ทุกรุ่นไปถึง macOS 27 ได้ · สำรองไฟล์ก่อน) แล้วใช้ **27** จาก App Store | iOS 17 ขึ้นไป |
| ชิป Intel หรืออัปเดตไม่ได้ (macOS 26.2–26.x · ใช้บน macOS 27 ไม่ได้) | **26.6** จาก[หน้าดาวน์โหลดของ Apple](https://developer.apple.com/download/all/) (ใช้ Apple ID ฟรีได้) | iOS 16.2 ขึ้นไป |

```bash
git clone https://github.com/feizzzZZ/personaltracker-dashboard.git
cd personaltracker-dashboard && git checkout claude/native-app
cd app && npm ci
cp config.example.json config.local.json    # แล้วแก้ใส่ Client ID กับลิงก์ชีต (ข้ามได้ — กรอกในแอปครั้งแรกก็ได้)
npm run ios                                  # ประกอบหน้าแอปจากโค้ดเว็บ แล้วเปิด Xcode ให้
```

ใน Xcode:
1. คลิก **App** (ซ้ายบน) → แท็บ **Signing & Capabilities** → **Team** เลือก Apple ID ของคุณ (ครั้งแรกกด **Add an Account…** แล้วล็อกอิน)
2. เสียบ iPhone → เลือกเครื่องที่แถบบน → กด ▶
3. ครั้งแรก iPhone จะให้เปิด **Settings → Privacy & Security → Developer Mode** และ (Apple ID ฟรี) กดเชื่อถือที่ **Settings → General → VPN & Device Management**

| บัญชี Apple | แอปอยู่ได้ | หมดแล้วทำอย่างไร |
|---|---|---|
| ฟรี | 7 วัน | เสียบสายแล้วกด ▶ ใหม่ — ข้อมูลไม่หาย |
| Apple Developer (จ่ายรายปี) | 1 ปี · หรือส่งผ่าน TestFlight โดยไม่ต้องเสียบสาย | build ใหม่ |

`config.local.json` ไม่ถูก commit (repo เป็น public) — อย่าใส่ค่าจริงใน `config.example.json`

## 3. ลงบน Android

- **ลองเร็ว ๆ:** GitHub → **Actions → app** → รอบล่าสุดของสาขานี้ → **Artifacts → finance-os-android** → แตกไฟล์ แล้วเปิด `app-debug.apk` ในโทรศัพท์
  SHA-1 ของไฟล์รอบนั้น (ใส่ตอนสร้าง Client ID) อยู่ในหน้า Summary เดียวกัน
  ไฟล์นี้เซ็นด้วยกุญแจชั่วคราวที่เปลี่ยนทุกรอบ → ลงทับรอบก่อนไม่ได้ ต้องลบแอปก่อน (ข้อมูลอยู่ในชีต ไม่หาย)
- **ใช้ประจำ:** `npm run android` แล้วกด ▶ ใน Android Studio — ใช้กุญแจของเครื่องคุณเอง ลงทับได้ตลอด
  SHA-1 ของกุญแจนั้น: `keytool -list -v -keystore ~/.android/debug.keystore -storepass android | grep SHA1`

ต้องใช้ Android 8 ขึ้นไป และ Android System WebView / Chrome รุ่น 90 ขึ้นไป (อัปเดตผ่าน Play Store อยู่แล้ว)
ระหว่างล็อกอิน Google ถ้าสลับไปแอปอื่น (เช่นไปดูรหัสยืนยัน) ให้กลับมาทางหน้าสลับแอป — ถ้าแตะไอคอนแอป หน้า Google จะปิดและต้องเริ่มใหม่

## 4. ใช้ครั้งแรก

1. เปิดแอป → **เข้าสู่ระบบด้วย Google** (ถ้าไม่ได้ใส่ค่าไว้ตอน build จะให้กรอก Client ID กับลิงก์ชีตก่อน — ช่องชีตวาง "ลิงก์ตั้งค่า" จากเว็บได้)
2. ตั้งรหัสผ่าน → แอปจะชวนเปิด Face ID · เปิด/ปิดทีหลังได้ที่ **บัญชีและความปลอดภัย**
3. หน้าพอร์ตสด/บอทเทรด: ใส่ที่อยู่ Worker กับ token ในแอปอีกครั้ง (ค่านี้ไม่ข้ามเครื่องโดยตั้งใจ)
   ก่อนใช้ครั้งแรกต้อง deploy Worker ใหม่หนึ่งครั้งเพื่อให้รับคำขอจากแอป: `cd cloudflare-worker/autobot && npx wrangler deploy`

**อัปเดตเมื่อเว็บมีเวอร์ชันใหม่:** `git pull --autostash` → `npm run ios` (หรือ `android`) → กด ▶

## ข้อมูลอยู่ที่ไหน

| อะไร | ที่เก็บ |
|---|---|
| การล็อกอิน Google (refresh token) | Keychain / Keystore ของเครื่องนี้เท่านั้น ไม่ขึ้น iCloud |
| กุญแจของ Face ID | Keychain แบบที่หายเองถ้าเลิกใช้รหัสล็อกเครื่อง · ไม่เก็บตัวรหัสผ่าน |
| ข้อมูลที่โหลดจากชีต | ในแอป เข้ารหัสเมื่อตั้งรหัสผ่าน |
| Client ID · เลขชีต | ในแอป + สำเนาใน Keychain (iOS ล้างพื้นที่ของ WebView เองได้เมื่อเครื่องเต็ม) |

- ออกจากระบบ = ถอนสิทธิ์ที่ Google + ลบการล็อกอิน รายการเงิน และพอร์ตออกจากเครื่อง · งบ เป้าหมาย และมูลค่าพอร์ตรายวันยังค้างในแอป (เหมือนเว็บ) จะล้างหมดต้องลบแอป
- ลบแอปแล้วลงใหม่ = เริ่มสะอาด
- หน้าในแอปต่อเน็ตได้เฉพาะปลายทางที่กำหนด (รายชื่อใน `html.mjs`)
- แอป**ไม่มี**คำสั่งซื้อขายหรือถอนเงิน เหมือนเว็บ · ห้ามใส่ seed phrase หรือ private key ที่ไหนทั้งนั้น

---

## สำหรับคนแก้โค้ด

```
build-www.mjs · html.mjs   ประกอบ www/ จากโค้ดเว็บ (www/ ไม่ถูก commit)
src/        ชั้น native: google.js ล็อกอิน · unlock.js Face ID · shell.js ค่าตั้งค่า/ปุ่มย้อนกลับ/เวอร์ชัน · data.js ไฟล์ราคา · files.js แชร์/PDF
plugin/     ส่วน Swift/Java ของเราเอง: หน้าล็อกอินของระบบ · PDF · เบลอหน้าจอ
ios/ android/   โปรเจกต์ Xcode / Android Studio
test/       ดูหัวไฟล์แต่ละตัว
```

- **เพิ่มความสามารถทั่วไป → แก้ที่เว็บ** แอปได้ไปด้วยเอง · แก้ใน `src/` เฉพาะเรื่องที่มีแต่ในแอป
- แอป "แทนที่" ฟังก์ชันของเว็บตามชื่อ — `test/test_contract.mjs` แดงเมื่อเว็บเปลี่ยนชื่อ ย้าย id หรือต่อปลายทางใหม่ พร้อมบอกว่าต้องแก้ตรงไหน
- เทสต์: `npm test` (~30 วินาที ต้องมี Playwright) · บน GitHub `.github/workflows/app.yml` เปิดแอปจริงบน iPhone จำลองสองรุ่น (iOS 26 · 27) และ Android จำลองสองรุ่น (16 · 17) ด้วยทุกครั้งที่ push
- เพิ่ม/อัปเดต plugin: `npm install … && npx cap sync` แล้ว commit ไฟล์ใน `ios/` กับ `android/` ที่เปลี่ยน (CI ตรวจว่าตรงกัน)
