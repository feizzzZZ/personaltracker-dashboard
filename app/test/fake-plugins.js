/* plugin ปลอมของ test_app_ui.cjs (build-www.mjs --fake) — ทุกคำสั่งวิ่งไปหา "เครื่องจำลอง" ฝั่ง Node ผ่าน window.__native
   ของในเครื่องจำลอง (Keychain · Face ID · แผ่นแชร์) จึงอยู่ข้ามการรีโหลดหน้าและการล้าง localStorage เหมือนของจริง */
const subs = {};
const fake = name => new Proxy({}, { get: (_, m) => m === 'then' ? undefined : (...a) => {
  if(m === 'addListener'){
    const list = subs[name + '.' + a[0]] || (subs[name + '.' + a[0]] = []); list.push(a[1]);
    return Promise.resolve({ remove: async () => { const i = list.indexOf(a[1]); if(i >= 0) list.splice(i, 1); } });
  }
  return window.__native(name, m, a).then(r => { if(r && r.__error) throw Object.assign(new Error(r.__error.message), r.__error); return r; });
} });
window.__fire = (name, ev, data) => { const l = (subs[name + '.' + ev] || []).slice(); l.forEach(f => f(data)); return l.length; };

export const Capacitor = { getPlatform: () => window.__platform };
export const registerPlugin = fake;
export const CapacitorHttp = fake('CapacitorHttp'), SystemBars = fake('SystemBars'), App = fake('App'), Browser = fake('Browser'),
  Filesystem = fake('Filesystem'), Share = fake('Share'), SecureStorage = fake('SecureStorage'), BiometricAuth = fake('BiometricAuth');
export const KeychainAccess = { whenUnlocked: 0, whenUnlockedThisDeviceOnly: 1, afterFirstUnlock: 2, afterFirstUnlockThisDeviceOnly: 3, whenPasscodeSetThisDeviceOnly: 4 };
