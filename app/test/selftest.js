/* ชุดตรวจตัวเอง — ทำงาน "ในแอปจริง" บน iPhone / Android จำลอง (build-www.mjs --selftest · ใช้ใน CI เท่านั้น)
   ตรวจสิ่งที่ Chromium ตรวจแทนไม่ได้: WKWebView / Android WebView · Keychain / Keystore · แผ่นล็อกอินของระบบ · Face ID · PDF · แผ่นแชร์
   Google กับชีตเป็นของจำลองในหน้า (ชุดเดียวกับ tests/ui/lib.cjs) — ไม่มีบัญชีจริง ไม่มีข้อมูลจริง
   โหลดก่อน native.js จึงดัก fetch กับคำสั่ง native ได้ · คุยกับ device.mjs ผ่าน console: [SELFTEST] {json}
   แอปถูกปิด-เปิดระหว่างทาง → จำไว้ใน localStorage ว่าถึงช่วงไหน */
import T from '../../tests/ui/lib.cjs';

const cap = window.Capacitor, ios = !window.androidBridge, PHASE = 'st_phase', NOSCAN = 'st_noscan', PW = 'correct-horse';
const SITE = 'https://feizzzzz.github.io/personaltracker-dashboard/', RAW = 'https://raw.githubusercontent.com/feizzzZZ/personaltracker-dashboard/main/';
const CID = ios ? '1234567890-iosiosiosios.apps.googleusercontent.com' : '1234567890-droiddroiddroid.apps.googleusercontent.com';
const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth', LOCAL = ios ? 'https://localhost:8443/auth' : 'http://localhost:8080/auth';   // เซิร์ฟเวอร์ของ device.mjs แทน Google
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets', RT = 'rt-selftest';

const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
const say = o => console.log('[SELFTEST] ' + JSON.stringify(o));
const ok = (name, cond, detail) => say({ t: cond ? 'ok' : 'fail', name, detail: cond || detail === undefined ? undefined : (JSON.stringify(detail) || '').slice(0, 900) });
const info = (name, detail) => say({ t: 'info', name, detail: String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) });
// รอจนจริง · เครื่องจำลองใน CI ค้างได้ทีละเกือบ 30 วิ → รอบที่หน้าเว็บไม่ได้ทำงานนับแค่ครึ่งวิ ไม่งั้นหมดเวลาทั้งที่ยังไม่ได้ลอง
const until = async (f, ms = 15000) => { for(let t = 0, at = Date.now(), now; t < ms; t += Math.min(now - at, 500), at = now){ try{ const v = await f(); if(v) return v; }catch(e){ /* ยังไม่พร้อม */ } await sleep(100); now = Date.now(); } return false; };
// device.mjs ถ่ายภาพหน้าจอ · iPhone จำลองใน CI ถ่ายช้า (เคยนานเกือบ 2 นาที) จึงถามซ้ำจนเซิร์ฟเวอร์บอกว่าถ่ายแล้ว ไม่งั้นได้ภาพของขั้นถัดไป
const shot = async name => { say({ t: 'shot', name }); if(window.__fast) return sleep(300); if(!ios) return sleep(3500);
  for(let i = 0; i < 15; i++){
    const r = await np('CapacitorHttp', 'request', { url: LOCAL.replace('/auth', '/shot?name=') + name, method: 'GET', connectTimeout: 60000 })
      .catch(e => { const n = bad.lastIndexOf('error: ' + e.message); if(n >= 0) bad.splice(n, 1); return sleep(2000); });      // คำขอนี้เป็นของชุดตรวจ ไม่ใช่ของแอป
    if(r && r.status === 200) return;
  }
  info('รอภาพไม่ได้', name); };
const need = what => say({ t: 'need', what });                                        // ให้ device.mjs ทำแทนคน: face · back · relaunch

// ── สิ่งผิดปกติในหน้า ──
let bad = [];
const clean = name => { ok(name + ': ไม่มี error', !bad.length, bad); bad = []; };
addEventListener('error', e => bad.push('error: ' + (e.message || (e.target && e.target.src))), true);
addEventListener('unhandledrejection', e => bad.push('reject: ' + ((e.reason && e.reason.message) || e.reason)));
document.addEventListener('securitypolicyviolation', e => bad.push(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
for(const k of ['warn', 'error']){ const f = console[k].bind(console);
  console[k] = (...a) => { const t = a.map(x => (x && x.message) || String(x)).join(' '); if(k === 'error' || /^\[(v44|Page|build|div|guard|state|app)/.test(t)) bad.push(k + ': ' + t); f(...a); }; }
window.alert = m => info('alert', m); window.confirm = m => { info('confirm', m); return true; }; window.prompt = () => PW;

// ── Google + ชีตจำลอง ──
let live = false, auth = null; const tokens = [], sheets = T.createSheets(T.makeStore([
  T.txr(T.isoAgo(65), 'Income', 'Salary', 'Company', { 0: 50000 }), T.txr(T.isoAgo(40), 'Expense', 'Travel', 'Train', { 0: -90 }),
  T.txr(T.isoAgo(5), 'Expense', 'Food', 'Coffee', { 0: -120 }), T.txr(T.isoAgo(2), 'Expense', 'Gasoline', 'Fuel', { 0: -800 }),
]));
const json = (status, j) => new Response(typeof j === 'string' ? j : JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
const viaMock = (url, opt) => new Promise((done, fail) => sheets.route('app')({
  request: () => ({ method: () => opt.method || 'GET', url: () => url, postData: () => opt.body || null, headers: () => Object.fromEntries(Object.entries(opt.headers || {}).map(([k, v]) => [k.toLowerCase(), v])) }),
  fulfill: async r => done(json(r.status, r.body)), abort: async () => fail(new TypeError('Load failed')) }));
async function token(opt){
  const b = Object.fromEntries(new URLSearchParams(opt.body)); tokens.push(b.grant_type);
  if(b.grant_type === 'refresh_token') return b.refresh_token === RT ? json(200, { access_token: 'tok2', expires_in: 3599, scope: SCOPE }) : json(400, { error: 'invalid_grant' });
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.code_verifier)));
  const s = btoa(String.fromCharCode(...h)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return b.code === 'selftest' && auth && s === auth.get('code_challenge') ? json(200, { access_token: 'tok1', refresh_token: RT, expires_in: 3599, scope: SCOPE + ' openid' }) : json(400, { error: 'invalid_grant' });
}
const fetch0 = window.fetch.bind(window);
window.fetch = (u, opt = {}) => {
  const url = String(u);
  if(live) return fetch0(u, opt);
  if(url.startsWith('https://sheets.googleapis.com/')) return viaMock(url, opt);
  if(url === 'https://oauth2.googleapis.com/token') return token(opt);
  if(url.startsWith('https://www.googleapis.com/oauth2/')) return Promise.resolve(json(200, { email: 'me@example.com', name: 'Me' }));
  return fetch0(u, opt);
};

// ── คำสั่ง native ทุกตัววิ่งผ่านตรงนี้ (ต้องส่งต่อในจังหวะเดียวกัน — shell.js พึ่งลำดับนี้ตอนออกจากระบบ) ──
const calls = [], results = {}, fails = {}, shared = [], revoked = [], BIO = 'BiometricAuthNative.internalAuthenticate'; let realShare = false;
const np = cap.nativePromise.bind(cap), called = id => calls.filter(c => c === id).length;
cap.nativePromise = async (p, m, o) => {
  const id = p + '.' + m; calls.push(id);
  if(id === 'FinanceNative.signIn'){ auth = new URL(o.url).searchParams; o = { ...o, url: o.url.replace(GOOGLE, LOCAL), fresh: true }; }
  if(id === 'Share.share'){ shared.push(o); if(!realShare) return {}; }
  if(p === 'CapacitorHttp'){ revoked.push(o); return { status: 200, data: {}, headers: {}, url: '' }; }
  if(id === BIO && localStorage.getItem(NOSCAN)) return;
  try{ const r = await np(p, m, o); results[id] = r; return r; }catch(e){ fails[id] = (fails[id] || 0) + 1; info('native ไม่สำเร็จ', [id, e.code, e.message]); throw e; }
};
const secret = async k => { const { data } = await np('SecureStorage', 'internalGetItem', { prefixedKey: 'financeos_' + k, sync: false }); return data === null || data === undefined ? null : JSON.parse(data); };
const hasData = () => Array.isArray(txRows) && txRows.length > 0 && $('app').style.display === 'flex';
const settled = () => until(() => _gsBusy === 0 && !_st.busy && !_st.making, 20000);
const view = () => $('app').style.display === 'flex' ? 'app' : $('up').dataset.view;
const signins = () => called('FinanceNative.signIn');
const next = n => localStorage.setItem(PHASE, n);
/* สแกนหน้า: iOS ให้หน้าสแกนขึ้นภายใน 5 วิ แต่เครื่องจำลองที่ช้าเปิดหน้านั้นครั้งแรกนานกว่า 20 วิ ("UI activation timed out") → เว้นสักพักแล้วกดใหม่เหมือนคน */
async function scan(press, done){
  for(let i = 0, r; i < 5; i++){
    if(i) await sleep(10000);
    const was = fails[BIO] || 0; need('face'); await press(i);
    await until(async () => (r = await done()) || (fails[BIO] || 0) > was, 45000); say({ t: 'got' });
    if(r){ bad = bad.filter(x => !/Authentication failure/.test(x)); return r; }
  }
}
/* แอปกลับมาเต็มจอหลังสแกน: ไม่ active = หน้าสแกนยังอยู่ และผ้าคลุมกันแอบดูยังไม่หาย · ต้อง active ติดกันสักพัก
   เพราะเครื่องจำลองที่ช้าปลดล็อกเสร็จก่อนหน้าสแกนจะขึ้นด้วยซ้ำ */
const front = async () => { let n = 0; ok('สแกนเสร็จแล้วแอปกลับมาเต็มจอ', await until(async () => (n = (await np('App', 'getState', {})).isActive ? n + 1 : 0) > (window.__fast ? 2 : 60), 60000)); };

const phases = {
  async 1(){
    // ── เครื่องและ plugin ──
    info('WebView', navigator.userAgent); info('ที่อยู่ของหน้า', location.origin); info('เวอร์ชัน', SHARED_BUILD);
    ok('secure context + crypto.subtle (PKCE · รหัสล็อกแอป)', isSecureContext && !!(window.crypto && crypto.subtle), location.origin);
    ok('ไม่มี service worker ในแอป', !('serviceWorker' in navigator));
    const want = ['App', 'SecureStorage', 'BiometricAuthNative', 'Filesystem', 'Share', 'SystemBars', 'CapacitorHttp', 'FinanceNative'];
    ok('plugin ครบ', want.every(p => cap.isPluginAvailable(p)), want.filter(p => !cap.isPluginAvailable(p)));
    const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;padding-top:var(--safe-area-inset-top, env(safe-area-inset-top, 0px));padding-bottom:var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))'; document.body.append(d);
    const edge = k => parseFloat(getComputedStyle(d)[k]), t0 = performance.now(); if(ios) await until(() => edge('paddingTop') > 0, 8000);      // iOS บอกค่าหลังหน้าขึ้นจอแล้ว
    const top = edge('paddingTop'), bottom = edge('paddingBottom'), late = Math.round(performance.now() - t0); d.remove();
    info('ขอบจอ บน/ล่าง · หน้า · จอ · รอ (ms)', [top, bottom, innerWidth, innerHeight, screen.height, late]);
    // หน้าเต็มจอ → เว็บต้องรู้ความสูงแถบสถานะ · Android ที่ WebView เก่ากว่า 140 → Capacitor ย่อหน้าให้อยู่ใต้แถบแทน (ค่าเป็น 0 ถูกแล้ว)
    ok('เนื้อหาไม่มุดใต้นาฬิกา', (top >= 20 && top < (ios ? 80 : 130)) || (!ios && !top && screen.height - innerHeight >= 40), [top, innerHeight, screen.height]);

    // ── ที่เก็บลับ ──
    await np('SecureStorage', 'internalSetItem', { prefixedKey: 'financeos_st', data: '"กุญแจ ✓"', sync: false, access: 1 });
    ok((ios ? 'Keychain' : 'Keystore') + ' เขียนแล้วอ่านกลับได้', await secret('st') === 'กุญแจ ✓');
    ok('อ่านของที่ไม่มี = null', await secret('nothing') === null);
    info('ยืนยันตัวตนของเครื่อง', await np('BiometricAuthNative', 'checkBiometry', {}).catch(e => 'ใช้ไม่ได้: ' + e.message));

    // ── เน็ตจริง: ปลายทางเหล่านี้ต้องยอมรับคำขอจากที่อยู่ของแอป (CORS) ──
    live = true;
    const net = async (name, url, opt, good, must = true) => { let r, b = '';
      try{ r = await fetch(url, opt); b = await r.text(); }catch(e){ b = e.message; }
      const pass = !!r && good(r.status, b); must ? ok('เน็ตจริง · ' + name, pass, [r && r.status, b.slice(0, 160)]) : info('เน็ตจริง · ' + name, pass ? 'ได้' : ['ไม่ได้', r && r.status, b.slice(0, 160)]); };
    const form = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&client_id=selftest&refresh_token=selftest' };
    await Promise.all([
      net('Google Sheets', 'https://sheets.googleapis.com/v4/spreadsheets/selftest?fields=sheets.properties', { headers: { Authorization: 'Bearer selftest' } }, s => s === 401),
      net('ต่ออายุ token', 'https://oauth2.googleapis.com/token', form, (s, b) => s >= 400 && s < 500 && /"error"/.test(b)),
      net('ไฟล์ราคาจาก GitHub Pages', SITE + 'data/market-data.json', {}, (s, b) => s === 200 && b.length > 1000),
      net('ไฟล์ราคาจาก repo (สำรอง)', RAW + 'data/market-data.json', {}, (s, b) => s === 200 && b.length > 1000),
      net('ราคาสดจาก Binance', 'https://data-api.binance.vision/api/v3/ping', {}, s => s === 200, false),       // Binance ปิดบางประเทศ — เครื่อง CI อยู่ต่างประเทศ
    ]);
    const h = await np('CapacitorHttp', 'request', { url: 'https://oauth2.googleapis.com/revoke', method: 'POST', headers: form.headers, data: 'token=selftest', connectTimeout: 10000, readTimeout: 10000 }).catch(e => ({ status: e.message }));
    ok('ถอนสิทธิ์ที่ Google ส่งถึง (ไม่ผ่าน WebView)', h.status === 400, h.status);
    live = false;

    // ── ตั้งค่าครั้งแรก → ล็อกอินผ่านแผ่นของระบบ → ข้อมูลขึ้น ──
    ok('เปิดครั้งแรกเจอหน้าเข้าสู่ระบบ', view() === 'welcome' && $('wv-warn').hidden, view());
    const tools = Math.min(...[...document.querySelectorAll('.auth-tools button')].map(b => b.getBoundingClientRect().top)); ok('ปุ่มภาษา/ธีมไม่มุดใต้นาฬิกา', tools >= top, [tools, top]); await shot('1-welcome');
    gsOpenModal(); await sleep(300); await shot('2-setup');
    $('gs-client-id-input').value = CID; $('gs-sheet-id-input').value = 'https://docs.google.com/spreadsheets/d/MOCKSHEETMOCKSHEETMOCKSHEET1/edit#gid=0';
    const stuck = setTimeout(() => say({ t: 'shot', name: 'signin-stuck' }), 40000);
    document.querySelector('#gs-modal .gs-save-btn, .gs-modal-overlay.show .gs-save-btn').click();
    const got = await until(hasData, 60000); clearTimeout(stuck); await settled();
    ok('ล็อกอินผ่านแผ่นของระบบ แล้วข้อมูลจากชีตขึ้น', got && signins() === 1, { got, signins: signins(), tokens, view: view(), auth: String(auth) });
    const g = await secret('google');
    ok('refresh token อยู่ในที่เก็บลับ ไม่อยู่ใน localStorage', !!g && g.rt === RT && g.cid === CID && !JSON.stringify(localStorage).includes(RT), g && Object.keys(g));
    await sleep(1200); await shot('3-overview'); clean('ล็อกอิน');

    // ── ทุกหน้า ──
    const pages = Object.keys(pageRenderFns), off = [], wide = [];
    for(const id of pages){ switchPage(id); await sleep(250); if(curPage !== id) off.push(id); const w = document.documentElement.scrollWidth - innerWidth; if(w > 1) wide.push([id, w]); }
    ok(`เปิดครบทุกหน้า (${pages.length})`, !off.length, off); ok('ไม่มีหน้าไหนล้นจอไปทางขวา', !wide.length, wide);
    for(const [id, name] of [['portfolio', '4-portfolio'], ['budget', '5-budget']]) if(pages.includes(id)){ switchPage(id); await sleep(500); await shot(name); }
    clean('ทุกหน้า');

    // ── บันทึกรายการ ──
    const keys = () => window.__fast || visualViewport.height < innerHeight - 100;      // แป้นพิมพ์ขึ้นแล้ว (ตัวซ้อมใน Chromium ไม่มีแป้น)
    switchPage('overview'); fabPick('tx'); if(ios) await until(keys, 30000); await sleep(ios ? 1500 : 400);
    if(ios){                                                                            // iPhone เปิดแป้นพิมพ์ให้ทันทีที่โฟกัส (Android รอให้แตะช่องก่อน)
      /* ตำแหน่งบนจอ = ระยะจากขอบกรอบฟอร์ม (กรอบเต็มหน้า ยึดกับหน้า) ลบส่วนที่ iOS เลื่อนหน้าขึ้นหลบแป้นพิมพ์
         ใช้ r.top ตรง ๆ ไม่ได้: ตอนแป้นพิมพ์เปิด WebKit นับพิกัดจากขอบบนของส่วนที่มองเห็น ไม่ใช่ของหน้า */
      const a = document.activeElement, r = a.getBoundingClientRect(), v = visualViewport, box = (a.closest('.gs-modal-overlay') || document.body).getBoundingClientRect();
      const top = r.top - box.top - v.offsetTop, see = [a.id, ...[top, top + r.height, v.height, v.offsetTop, box.top, innerHeight].map(Math.round)];
      info('แป้นพิมพ์ · ช่องบนจอ บน/ล่าง · ส่วนที่เห็นสูง · เลื่อนขึ้น · ขอบฟอร์ม · หน้า', see); ok('ช่องที่กำลังพิมพ์ไม่โดนแป้นพิมพ์บัง', keys() && a.id === 'tx-f-amt' && top >= 0 && top + r.height <= v.height, see);
    }
    await shot('6-form');
    const row = ['tx-f-date', 'tx-f-type', 'tx-f-acct', 'tx-f-amt'].filter($).map(i => { const r = $(i).getBoundingClientRect(); return { i, l: r.left, r: r.right, t: r.top, b: r.bottom }; });
    const hit = row.flatMap((a, i) => row.slice(i + 1).filter(b => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1).map(b => a.i + ' × ' + b.i));
    ok('ช่องในฟอร์มไม่ทับกัน ไม่ล้นจอ', row.length === 4 && !hit.length && row.every(x => x.l >= 0 && x.r <= innerWidth), hit.length ? hit : row);
    const set = (id, v) => { const e = $(id); e.value = v; for(const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); };
    set('tx-f-type', 'Expense'); set('tx-f-acct', '6'); set('tx-f-cat', 'Food'); set('tx-f-detail', 'From app'); set('tx-f-amt', '55'); $('tx-f-save').click();
    await until(() => !$('tx-modal').classList.contains('show'), 10000); await settled();
    ok('บันทึกรายการลงชีต', sheets.store.Transaction.v.some(r => r && r[5] === 'From app' && r[6] === -55), $('tx-f-status') && $('tx-f-status').textContent);
    clean('บันทึกรายการ');

    // ── ส่งไฟล์ออก ──
    exportSettings(); await until(() => shared.length, 20000);
    const f = shared[0] && shared[0].files[0], bk = f && await np('Filesystem', 'readFile', { path: f, encoding: 'utf8' }).catch(e => ({ data: e.message }));
    ok('Backup: เขียนไฟล์จริงแล้วส่งให้แผ่นแชร์', /backup.*\.json$/.test(f || '') && /"app": "finance-os"/.test(bk.data), [f, bk && String(bk.data).slice(0, 80)]);
    // เตรียมเปิดใหม่: token หมดอายุ + ข้อมูลอยู่ในเครื่อง
    saveDataCache(); await sleep(500); next(2); localStorage.setItem('gs_token_expiry', '1');
    realShare = true; generateMonthlyPDF();
    if(ios){
      const r = await until(() => results['FinanceNative.exportPdf'], 20000);
      const st = r && await np('Filesystem', 'stat', { path: r.uri }).catch(e => ({ size: 0, e: e.message }));
      ok('PDF: ได้ไฟล์จริง', !!r && r.pages >= 1 && st.size > 3000, [r, st]); if(r) say({ t: 'pdf', uri: r.uri, pages: r.pages });
      await until(() => shared.length > 1, 5000); await sleep(1500); await shot('7-share-pdf');
    }else{ await until(() => results['FinanceNative.exportPdf'], 20000); ok('PDF: เปิดหน้าพิมพ์ของระบบ', !!results['FinanceNative.exportPdf']); await sleep(4000); await shot('7-print'); need('back'); await sleep(2500); }
    clean('ส่งไฟล์ออก'); need('relaunch');
  },

  // ── เปิดแอปใหม่หลัง token หมดอายุ ──
  async 2(){
    ok('เปิดแอปใหม่: เห็นข้อมูลจากในเครื่องเลย', await until(hasData, 15000), view());
    ok('…ต่ออายุเองเงียบ ๆ ไม่มีหน้าต่างล็อกอิน', await until(() => gsTokenValid() && tokens.includes('refresh_token'), 15000) && signins() === 0, { tokens, signins: signins() }); await settled();
    ok('ที่เก็บลับยังอยู่หลังปิดแอป', await secret('st') === 'กุญแจ ✓'); await np('SecureStorage', 'internalRemoveItem', { prefixedKey: 'financeos_st', sync: false });
    ok('สำรองค่าตั้งค่าไว้นอก WebView', ((await until(() => secret('device'), 8000)) || {}).gs_client_id === CID);
    // รหัสผ่าน (+ Face ID บน iPhone จำลอง)
    const e = await _vaultCreate('me', PW, PW); ok('ตั้งรหัสผ่านได้', !e, e); authAfterData();
    if(ios){
      ok('แอปชวนเปิด Face ID', await until(() => $('bio-nudge') && /Face ID/.test($('bio-nudge').innerText), 5000)); await shot('8-face-nudge');
      const kept = await scan(async i => { if(!i) return document.querySelector('#bio-nudge button.go').click(); acctOpen(); await sleep(400); $('acct-bio').querySelector('button').click(); }, () => secret('vaultKey'));
      acctClose(); ok('สแกนหน้า แล้วกุญแจอยู่ใน Keychain', kept); await front();
      if(!kept){                                                                        // เครื่องจำลองสแกนให้ไม่ได้ → ใช้ผลสแกนปลอม ขั้นที่เหลือจะได้ยังถูกตรวจ
        localStorage.setItem(NOSCAN, '1'); acctOpen(); await sleep(400); $('acct-bio').querySelector('button').click();
        ok('เปิด Face ID จากหน้าบัญชี (ผลสแกนปลอม)', await until(() => secret('vaultKey'), 8000)); acctClose();
      }
      await shot('9-face-on');
    }
    saveDataCache(); await sleep(800); clean('รหัสผ่าน'); next(3); authLock();
  },

  // ── ล็อกอยู่ ──
  async 3(){
    ok('ล็อกแล้วต้องปลดก่อน ข้อมูลไม่ค้างบนจอ', await until(() => view() === 'unlock', 10000) && !(Array.isArray(txRows) && txRows.length), view()); await sleep(600); await shot('10-locked');
    if(ios){ ok('มีปุ่ม Face ID · ไม่สแกนเองเพราะกดล็อกเอง', !!$('au-bio') && !called(BIO)); await scan(() => $('au-bio').click(), hasData); }
    else{ $('au-pw').value = PW; $('au-go').click(); }
    const open = await until(hasData, ios ? 100 : 30000); ok(ios ? 'ปลดล็อกด้วย Face ID' : 'ปลดล็อกด้วยรหัสผ่าน', open, [view(), $('au-msg').textContent]); await settled(); if(ios) await front(); await sleep(800); await shot('11-unlocked');
    clean('ปลดล็อก'); next(4); authSignOut();
  },

  // ── ออกจากระบบแล้ว ──
  async 4(){
    await until(async () => !(await secret('google')), 8000); await sleep(800);
    ok('ออกจากระบบ: refresh token หายจากที่เก็บลับ', await secret('google') === null);
    ok('…ไม่มีข้อมูลการเงินค้างในเครื่อง', view() !== 'app' && !(Array.isArray(txRows) && txRows.length) && !Object.keys(localStorage).some(k => /^finOS_(enc:|dataCache|cacheAt|lastPrice|notifLocal)|^gs_access_token/.test(k)), [view(), Object.keys(localStorage)]);
    info('ค้างในเครื่องหลังออกจากระบบ', Object.keys(localStorage)); clean('ออกจากระบบ'); say({ t: 'done' });
  },
};

addEventListener('load', async () => {
  const n = localStorage.getItem(PHASE) || '1';
  try{
    if(!await until(() => typeof gsSync === 'function' && typeof Chart !== 'undefined' && window.Vault, 20000)) throw new Error('โค้ดเว็บโหลดไม่ครบ');
    await sleep(700); say({ t: 'phase', n }); await phases[n]();
  }catch(e){ ok('ช่วงที่ ' + n, false, e.message + ' · ' + String(e.stack).slice(0, 500)); say({ t: 'done' }); }
});
