/* ส่วนที่ทำให้หน้าเว็บ "เป็นแอป": จำค่าตั้งค่าไว้นอก WebView · แถบสถานะ · ปุ่มย้อนกลับ (Android) · กลับมาที่แอป
   ฟังก์ชันของเว็บที่แทนที่/เรียกจากโฟลเดอร์ src ทั้งหมด มีรายชื่อใน test/test_contract.mjs — เว็บเปลี่ยนชื่อเมื่อไร เทสต์แดงทันที */
import { SITE, GUIDE } from './env.js';

const MARK = 'finOS_app';                 // มีอยู่ = เครื่องนี้เคยเปิดแอปแล้ว
const WIPE = 'finOS_appWipe';             // งานลบที่ยังไม่เสร็จ (หน้าเว็บรีโหลดทันทีหลังออกจากระบบ)
const DEVICE = ['gs_client_id', 'gs_sheet_id', 'finOS_notifyKey', 'finOS_vapidPub', 'finOS_vault', 'finOS_autoLock', 'finOS_lang', 'finOS_theme', 'finOS_deviceId'];

/* iOS ลบ localStorage ของ WebView ได้เองเมื่อเครื่องพื้นที่ใกล้เต็ม → ค่าที่ต้องกรอกมือ (Client ID · ชีต · รหัสล็อกแอป)
   จึงมีสำเนาใน Keychain/Keystore · ข้อมูลการเงินไม่ต้องสำเนา เพราะอ่านจากชีตใหม่ได้เสมอ */
export function createKeep(win, { secrets, Native, forgetGoogle, defaults }){
  const ls = win.localStorage; let last = '';
  const snap = () => JSON.stringify(Object.fromEntries(DEVICE.map(k => [k, ls.getItem(k)]).filter(x => x[1] !== null)));
  const save = async () => { const s = snap(); if(s !== last && ls.getItem('gs_sheet_id')){ last = s; await secrets.set('device', JSON.parse(s)); } };
  const wipes = () => (ls.getItem(WIPE) || '').split(',').filter(Boolean);

  async function runWipes(){
    for(const w of wipes()){
      if(w === 'google') await forgetGoogle();
      if(w === 'vault'){ await secrets.remove('vaultKey'); last = ''; await save(); }
      const left = wipes().filter(x => x !== w);
      if(left.length) ls.setItem(WIPE, left.join(',')); else ls.removeItem(WIPE);
    }
  }
  /* ลบของในที่เก็บลับ: จดไว้ก่อน แล้วค่อยลบ — เว็บสั่งรีโหลดหน้าในจังหวะเดียวกัน ถ้าลบไม่ทัน เปิดหน้าใหม่จะลบต่อให้จบ
     ก่อนมีใครอ่าน (google.js / unlock.js รอ ready) → ไม่มีทางที่ออกจากระบบแล้วยังล็อกอินค้างอยู่ */
  function wipe(what){
    ls.setItem(WIPE, [...new Set([...wipes(), what])].join(','));
    runWipes().catch(e => console.warn('[app] wipe:', e.message));
  }

  // ทำก่อนสคริปต์ของเว็บ: ค่าเริ่มต้นจาก config.local.json (มีแล้วไม่ทับ)
  for(const [k, v] of Object.entries(defaults)) if(v && !ls.getItem(k)) ls.setItem(k, v);
  if(!ls.getItem('finOS_deviceId')) ls.setItem('finOS_deviceId', (Native.platform !== 'ios' ? 'Android' : /iPhone/.test(win.navigator.userAgent) ? 'iPhone' : 'iPad') + '-app-' + Math.random().toString(36).slice(2, 6));

  async function boot(){
    // ลบแอปแล้วลงใหม่: Keychain ของ iOS ยังอยู่ → เริ่มสะอาด ไม่ล็อกอินค้างจากการติดตั้งครั้งก่อน
    const { fresh } = await Native.isNewInstall().catch(() => ({ fresh: false }));
    if(fresh) for(const k of ['google', 'device', 'vaultKey']) await secrets.remove(k);
    await runWipes();
    const dev = !fresh && !ls.getItem(MARK) ? await secrets.get('device') : null;
    ls.setItem(MARK, '1');
    if(dev && dev.gs_sheet_id){                              // localStorage เพิ่งถูกระบบล้าง → คืนค่าแล้วเริ่มใหม่ (รวมถึงรหัสล็อกแอป)
      for(const [k, v] of Object.entries(dev)) ls.setItem(k, v);
      ls.setItem('gs_ever_connected', '1'); ls.setItem('gs_scope_ver', '2');
      win.location.reload();
      return new Promise(() => {});                          // หน้านี้กำลังจะหายไป — อย่าให้ใครทำต่อ
    }
  }
  return { boot, save, wipe };
}

// ── หน้าต่างตั้งค่า Google Sheets: อธิบายว่าต้องใช้ Client ID คนละตัวกับเว็บ ──
function setupHints(win, { platform, L }){
  const doc = win.document, open = win.gsOpenModal, kind = platform === 'ios' ? 'iOS' : 'Android';
  win.gsOpenModal = () => {
    open();
    doc.getElementById('gs-link-btn').hidden = true;         // ลิงก์ตั้งค่าที่สร้างจากในแอปใช้กับเว็บไม่ได้ (คนละ Client ID)
    let h = doc.getElementById('app-gs-hint'); const c = doc.getElementById('gs-client-id-input');
    if(!h && c){ h = doc.createElement('p'); h.id = 'app-gs-hint'; h.className = 'acct-p'; c.after(h); }
    if(h) h.textContent = L(`ในแอปใช้ Client ID ชนิด ${kind} (คนละตัวกับของเว็บ) · ช่องล่างวางลิงก์ชีต หรือ "ลิงก์ตั้งค่า" ที่คัดลอกจากเว็บก็ได้`,
                           `The app needs a Client ID of type ${kind} (not the website's) · below you can paste the sheet link or the "setup link" copied from the website`);
  };
  // วางลิงก์ตั้งค่าจากเว็บ (…?setup=…) ในช่อง Spreadsheet ID ได้ — ใช้เฉพาะเลขชีต เพราะ Client ID ของเว็บใช้ในแอปไม่ได้
  const xs = win.extractSheetId;
  win.extractSheetId = input => {
    const m = String(input || '').match(/[?&]setup=([A-Za-z0-9\-_]+)/);
    if(m) try{ const s = JSON.parse(win.atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))).s; if(s) return s; }catch(e){}
    return xs(input);
  };
  /* Client ID ของเว็บกับแอปต่างกัน → ไฟล์ Backup จากอีกฝั่งต้องไม่ทับ
     (BACKUP_KEYS เป็น const ระดับสคริปต์ของเว็บ — สคริปต์ธรรมดาอ้างชื่อถึงกันได้) */
  const i = BACKUP_KEYS.indexOf('gs_client_id'); if(i >= 0) BACKUP_KEYS.splice(i, 1);
}

// ── ปุ่มย้อนกลับของ Android: ปิดสิ่งที่เปิดอยู่บนสุดก่อน → กลับหน้าแรก → ย่อแอป ──
const OPEN = '.gs-modal-overlay.show, .doc-drawer.show, #fab-menu:not([hidden]), .acct-menu:not([hidden]), #cmdk:not([hidden])';
export function closeTop(win){
  const doc = win.document, side = doc.querySelector('.sidebar.open'), n = doc.querySelectorAll(OPEN).length;
  if(n){
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));   // เว็บผูก Esc ไว้ครบเกือบทุกหน้าต่าง
    const left = [...doc.querySelectorAll('.gs-modal-overlay.show')].pop();
    if(doc.querySelectorAll(OPEN).length === n && left){ const x = left.querySelector('.gs-modal-close'); if(x) x.click(); }
    return true;
  }
  if(side){ side.classList.remove('open'); return true; }
  return false;
}

export function installShell(win, { App, SystemBars, keep, platform, L, say, build }){
  const doc = win.document, root = doc.documentElement;
  root.classList.add('native-app', 'native-' + platform);
  const theme = () => SystemBars.setStyle({ style: root.getAttribute('data-theme') === 'light' ? 'LIGHT' : 'DARK' }).catch(() => {});
  theme(); new win.MutationObserver(theme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  return {
    hook(){
      win.isInAppBrowser = () => false;                      // WKWebView ไม่มีคำว่า Safari → เว็บเข้าใจผิดว่าเปิดใน LINE/Messenger
      win.isStandalone = () => true;
      setupHints(win, { platform, L });

      // แจ้งเตือนแบบเด้ง: Web Push ใช้ใน WebView ไม่ได้ · ของแอปต้องมีบัญชี Apple Developer/Firebase (ยังไม่ทำ)
      win._ntEnv = () => ({ push: false, perm: 'unsupported', ios: false, standalone: true });
      win.ntSubscribe = () => say('แอปนี้ยังไม่รับแจ้งเตือนแบบเด้ง — ให้เว็บที่ติดตั้งไว้รับไปก่อน · รายการในกระดิ่งเห็นครบเหมือนกัน',
                                  'This app does not receive push yet — keep the installed website for that. The bell list here is complete.');
      win.ntSetupLink = btn => {                             // ลิงก์ต้องชี้ไปเว็บ ไม่ใช่ capacitor://localhost
        const k = win._ntKey(), p = win.localStorage.getItem('finOS_vapidPub') || '';
        if(k) win._ntCopy(SITE + '#nsetup=' + win.bytesToB64(new TextEncoder().encode(JSON.stringify({ k, p })), true), btn);
        else say('ยังไม่มีกุญแจ', 'No key yet');
      };

      App.addListener('resume', () => { win.gsWake(); });
      App.addListener('pause', () => { keep.save(); });
      setTimeout(() => keep.save(), 4000);
      // เว็บไม่ต่ออายุ token เองถ้าเพิ่งอ่านข้อมูลไป (เลี่ยงหน้าต่าง Google) · ในแอปต่อได้เงียบ ๆ จึงให้พร้อมใช้เสมอ
      setTimeout(() => { if(!win.gsTokenValid()) win.gsWake(); }, 1500);
      if(platform === 'android') App.addListener('backButton', () => {
        if(closeTop(win)) return;
        if(curPage !== 'overview' && win.authDataAllowed()) win.switchPage('overview'); else App.minimizeApp();
      });
      setTimeout(() => newer().catch(() => {}), 6000);
    },
  };

  /* เว็บอัปเดตเองได้ แต่แอปต้อง build ใหม่ → สองฝั่งใช้ชีตเดียวกัน จึงบอกเมื่อเวอร์ชันห่างกัน (วันละครั้ง) */
  async function newer(){
    const ls = win.localStorage, day = new Date().toISOString().slice(0, 10);
    if(ls.getItem('finOS_appVerAt') === day) return;
    const web = +((await (await win.fetch(SITE + 'service-worker.js', { cache: 'no-cache' })).text()).match(/finance-os-v(\d+)/) || [])[1];
    ls.setItem('finOS_appVerAt', day);
    if(web > +String(build).replace(/\D/g, '')) win.noteBar('app', { btn: L('วิธีอัปเดต', 'How to update'), go: () => win.open(GUIDE),
      text: L(`เว็บเป็น v${web} แล้ว แต่แอปนี้ยังเป็น ${build}`, `The website is on v${web}; this app is still ${build}`) });
  }
}
