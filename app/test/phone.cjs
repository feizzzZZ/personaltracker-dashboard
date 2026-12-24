/* "เครื่องจำลอง" ของ test_app_ui.cjs: สิ่งที่อยู่นอก WebView (Keychain · Face ID · แผ่นล็อกอิน · แผ่นแชร์) + Google + เว็บจริง
   รันหน้าแอปตัวจริง (build-www.mjs --fake) ใน Chromium กับ Google Sheets จำลองชุดเดียวกับเทสต์ของเว็บ (tests/ui/lib.cjs) */
const fs = require('fs'), path = require('path'), { createHash } = require('crypto');
const T = require('../../tests/ui/lib.cjs');

const SITE = 'https://feizzzzz.github.io/personaltracker-dashboard/', RAW = 'https://raw.githubusercontent.com/feizzzZZ/personaltracker-dashboard/main/';
const CID = { ios: '1234567890-iosiosiosios.apps.googleusercontent.com', android: '1234567890-droiddroiddroid.apps.googleusercontent.com' };
// UA ของ WebView จริง: iPhone ไม่มีคำว่า Safari · Android มี "wv" → เว็บเคยเข้าใจว่าเปิดใน LINE/Messenger
const UA = { ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36' };
const SHEET = 'MOCKSHEETMOCKSHEETMOCKSHEET1', SHEETS = 'https://www.googleapis.com/auth/spreadsheets';

function newPhone(platform, o = {}){
  const n = { platform, secrets: new Map(), access: {}, log: [], installed: false, signins: [], tokens: [], revoked: [], shared: [], files: {}, pdfs: [],
    bio: { isAvailable: true, strongBiometryIsAvailable: true, biometryType: platform === 'ios' ? 2 : 3, deviceIsSecure: true }, scan: 'ok', signin: 'ok', google: 'ok', siteDown: false, offline: false, n: 0, codes: {}, ...o };
  const err = (message, code) => ({ __error: { message, code } });
  n.count = (plugin, m) => n.log.filter(x => x[0] === plugin && x[1] === m).length;
  const back = url => {                                          // Google ถามแล้วส่งกลับพร้อม code
    const q = new URL(url).searchParams; n.signins.push({ url, q });
    if(n.signin === 'deny') return `${q.get('redirect_uri')}?state=${q.get('state')}&error=access_denied`;
    const c = 'code' + (++n.n); n.codes[c] = q; return `${q.get('redirect_uri')}?state=${encodeURIComponent(q.get('state'))}&code=${c}`;
  };
  n.call = async (page, plugin, m, a) => {
    n.log.push([plugin, m, a]);
    const fire = (p, ev, d) => page.evaluate(x => window.__fire(...x), [p, ev, d]).catch(() => {});
    switch(plugin + '.' + m){
      case 'SecureStorage.get': return n.secrets.has(a[0]) ? JSON.parse(n.secrets.get(a[0])) : null;
      case 'SecureStorage.set': n.secrets.set(a[0], JSON.stringify(a[1])); n.access[a[0]] = a[4]; return null;
      case 'SecureStorage.remove': return n.secrets.delete(a[0]);
      case 'FinanceNative.isNewInstall': { const fresh = !n.installed; n.installed = true; return { fresh }; }
      case 'FinanceNative.signIn': n.fresh = a[0].fresh; if(n.signin === 'cancel') return err('canceled', 'CANCELED'); return { url: back(a[0].url) };
      case 'FinanceNative.exportPdf': n.pdfs.push(a[0]); return platform === 'ios' ? { uri: 'file:///tmp/' + a[0].name + '.pdf', pages: 1 } : {};
      case 'Browser.open': setTimeout(() => { if(n.signin !== 'cancel') fire('App', 'appUrlOpen', { url: back(a[0].url) }); setTimeout(() => fire('Browser', 'browserFinished'), 30); }, 20); return null;
      case 'BiometricAuth.checkBiometry': return n.bio;
      case 'BiometricAuth.authenticate': return n.scan === 'ok' ? null : err(n.scan === 'cancel' ? 'User canceled' : 'Too many attempts', n.scan === 'cancel' ? 'userCancel' : 'biometryLockout');
      case 'Filesystem.writeFile': n.files[a[0].path] = Buffer.from(a[0].data, 'base64').toString('utf8'); return { uri: 'file:///cache/' + a[0].path };
      case 'Share.share': n.shared.push(a[0]); return n.share === 'cancel' ? err('Share canceled') : {};
      case 'CapacitorHttp.post': n.revoked.push(new URLSearchParams(a[0].data).get('token')); return { status: 200 };
      default: return null;
    }
  };
  // https://oauth2.googleapis.com/token — ตรวจ PKCE จริง
  n.token = async rt => {
    const b = Object.fromEntries(new URLSearchParams(rt.request().postData() || '')), send = (status, j) => rt.fulfill({ status, contentType: 'application/json', body: JSON.stringify(j) });
    n.tokens.push(b);
    if(n.google === 'expired' && b.grant_type === 'refresh_token') return send(400, { error: 'invalid_grant' });
    const ok = { access_token: 'tok' + (++n.n), expires_in: n.ttl || 3599, token_type: 'Bearer' };
    if(b.grant_type === 'refresh_token') return b.refresh_token === n.rt ? send(200, { ...ok, scope: `${SHEETS} openid` }) : send(400, { error: 'invalid_grant' });
    const q = n.codes[b.code]; delete n.codes[b.code];
    if(!q || createHash('sha256').update(b.code_verifier).digest('base64url') !== q.get('code_challenge')) return send(400, { error: 'invalid_grant' });
    const drive = /drive/.test(q.get('scope')); if(!drive) n.rt = 'refresh-secret-' + n.n;
    send(200, { ...ok, refresh_token: drive ? 'rt-drive' : n.rt, scope: q.get('scope').replace(' email profile', ' openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile') });
  };
  return n;
}

/* เปิดแอปบนเครื่องจำลอง · app.relaunch() = ปิดแล้วเปิดใหม่ (sessionStorage หาย localStorage อยู่) */
async function openApp(browser, web, sheets, n, o = {}){
  const ctx = await browser.newContext({ ...T.PHONE, userAgent: UA[n.platform], serviceWorkers: 'block' });
  await ctx.exposeBinding('__native', ({ page }, ...x) => n.call(page, ...x));
  await ctx.addInitScript(p => { window.__platform = p; }, n.platform);
  await ctx.addInitScript(x => { try{ if(localStorage.getItem('__t')) return; localStorage.setItem('__t', '1'); Object.entries(x).forEach(([k, v]) => localStorage.setItem(k, v)); }catch(e){} }, { finOS_lang: 'th', ...(o.ls || {}) });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, rt => rt.abort());                      // ไม่ออกเน็ตจริงเลย
  const net = f => rt => n.offline ? rt.abort('internetdisconnected') : f(rt);
  await ctx.route(/sheets\.googleapis\.com/, net(sheets.route(o.dev || 'app')));
  await ctx.route('https://oauth2.googleapis.com/token', net(n.token));
  await ctx.route(/googleapis\.com\/oauth2/, net(rt => rt.fulfill({ status: 200, contentType: 'application/json', body: '{"email":"me@example.com","name":"Me"}' })));
  const files = base => net(rt => {
    const f = rt.request().url().slice(base.length).split('?')[0]; (n.web = n.web || []).push([base === SITE ? 'site' : 'raw', f]);
    if(base === SITE && n.siteDown) return rt.abort('connectionrefused');
    if(f === 'service-worker.js') return rt.fulfill({ status: 200, contentType: 'text/javascript', body: `const CACHE_NAME = 'finance-os-v${n.webVer || 94}';` });
    const p = path.join(T.ROOT, f); return fs.existsSync(p) ? rt.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(p) }) : rt.fulfill({ status: 404, body: '' });
  });
  await ctx.route(u => u.href.startsWith(SITE), files(SITE)); await ctx.route(u => u.href.startsWith(RAW), files(RAW));
  const app = { n, ctx, errs: [], warns: [], dialogs: [], accept: 0, loads: 0 };
  const open = async () => {
    const p = app.p = await ctx.newPage();
    p.on('pageerror', e => app.errs.push(e.message));
    p.on('load', () => { app.loads++; });
    p.on('dialog', d => { app.dialogs.push(d.message()); (app.accept ? (app.accept--, d.accept(app.answer)) : d.dismiss()).catch(() => {}); });
    p.on('console', m => { const t = m.text();
      if(m.type() === 'warning' && /^\[(v44|Page|build|div|guard|feeds\] freshness|feeds\] re-price|state|app)/.test(t)) app.warns.push(t);
      if(m.type() === 'error' && !/Failed to load resource|ERR_FAILED|WebSocket connection|net::/.test(t)) app.warns.push('error: ' + t); });
    await p.goto(web.url + 'app/test/out/' + (o.www || 'www') + '/index.html', { waitUntil: 'load' });
    await app.ready();
  };
  app.ready = () => app.p.waitForFunction(() => typeof Chart !== 'undefined' && typeof gsSync === 'function' && document.readyState === 'complete', null, { timeout: 30000 });
  app.synced = () => app.p.waitForFunction(() => _gsBusy === 0 && !_st.busy && !_st.making, null, { timeout: 20000 });
  app.data = () => app.p.waitForFunction(() => Array.isArray(txRows) && txRows.length > 0 && document.getElementById('app').style.display === 'flex', null, { timeout: 20000 }).then(app.synced).then(() => true, () => false);
  app.has = () => app.p.evaluate(() => Array.isArray(txRows) && txRows.length > 0);
  app.view = () => app.p.evaluate(() => document.getElementById('app').style.display === 'flex' ? 'app' : document.getElementById('up').dataset.view);
  app.txt = sel => app.p.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  app.ls = k => app.p.evaluate(x => localStorage.getItem(x), k);
  app.relaunch = async () => { if(!app.p.isClosed()) await app.p.close(); await open(); };
  app.pause = async () => { await app.p.evaluate(() => window.__fire('App', 'pause')); await app.p.waitForTimeout(150); };        // กดปุ่มโฮม
  // WebView โดนล้างที่เก็บข้อมูล (ลบแอป หรือ iOS เก็บกวาดตอนพื้นที่ใกล้เต็ม) — ทำตอนแอปปิดอยู่เหมือนของจริง
  app.wipeStorage = async () => { await app.p.close(); const q = await ctx.newPage(); await q.goto(web.url + 'manifest.json'); await q.evaluate(() => { localStorage.clear(); localStorage.setItem('__t', '1'); }); await q.close(); };
  // หน้ารีโหลดตัวเอง (ล็อก · ออกจากระบบ · คืนค่าตั้งค่า) — รอหน้าใหม่ให้พร้อม
  app.reloads = async fn => { const k = app.loads; await fn(); for(let i = 0; i < 200 && app.loads === k; i++) await T.sleep(50); await app.ready(); };
  // กรอก Client ID + ชีต แล้วล็อกอินแบบที่ผู้ใช้ทำครั้งแรก
  app.connect = async (cid = CID[n.platform], sheet = `https://docs.google.com/spreadsheets/d/${SHEET}/edit#gid=0`) => {
    await app.p.evaluate(() => gsOpenModal()); await app.p.fill('#gs-client-id-input', cid); await app.p.fill('#gs-sheet-id-input', sheet);
    await app.p.click('.gs-save-btn');
  };
  await open(); return app;
}
module.exports = { ...T, SITE, RAW, CID, SHEET, newPhone, openApp };
