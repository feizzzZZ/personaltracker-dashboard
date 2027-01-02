/* v95 — ล็อกอิน Google ครั้งเดียว: เปิดแอปจริงใน Chromium + Worker ตัวจริงใน Node + Google จำลอง
 *   node tests/ui/test_signin.cjs [--out โฟลเดอร์ภาพ]
 * สิ่งที่ต้องจริงเสมอ: หลังล็อกอินครั้งแรกไม่มีหน้าต่าง Google อีก · Worker ล้มแล้วยังใช้แอปได้ · ไม่มีสิทธิ์ของ Google ค้างแบบอ่านได้ */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const { PHONE, sleep, chk, crash, finish, isoAgo, txr, makeStore, createSheets, startServer, startWorker, openDevice } = require('./lib.cjs');
const OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null; if (OUT) fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const web = await startServer(), W = await startWorker(web), browser = await chromium.launch();
  const sheets = createSheets(makeStore([txr(isoAgo(2), 'Expense', 'Food', 'Coffee', { 0: -120 }), txr(isoAgo(1), 'Income', 'Salary', 'Pay', { 0: 50000 })]));
  const open = (dev, o) => openDevice(browser, web, sheets, dev, Object.assign({ gis: true, worker: W }, o, { ls: Object.assign({}, W.link, o && o.ls) })).then(d => { d.p.setDefaultTimeout(10000); return d; });
  const gis = d => d.p.evaluate(() => ({ token: __gis.token, code: __gis.code, revoke: __gis.revoke }));
  const store = d => d.p.evaluate(() => Object.fromEntries([...Array(localStorage.length).keys()].map(i => localStorage.key(i)).map(k => [k, localStorage.getItem(k)])));
  const expire = d => d.p.evaluate(() => { gsTokenExpiry = Date.now() - 1000; localStorage.setItem('gs_token_expiry', String(gsTokenExpiry)); });      // ผ่านไป 1 ชั่วโมง
  const acct = async d => { await d.p.evaluate(() => acctOpen()); await d.p.waitForTimeout(250); return d.p.txt('#acct-gw'); };
  const signIn = async d => { await acct(d); await d.p.click('#acct-gw button'); await d.p.waitForFunction(() => !!_gw.session, null, { timeout: 8000 }); await d.p.synced(); };
  const shot = async (d, n) => { if (OUT) await d.p.screenshot({ path: path.join(OUT, n + '.png') }); };
  const addTx = async ({ p }, details, amount) => {
    await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(120);
    await p.selectOption('#tx-f-type', 'Expense'); await p.selectOption('#tx-f-acct', '6');
    await p.fill('#tx-f-cat', 'Food'); await p.fill('#tx-f-detail', details); await p.fill('#tx-f-amt', String(amount)); await p.click('#tx-f-save');
  };
  const inSheet = t => sheets.store.Transaction.v.filter(r => r.includes(t)).length;
  try {
    console.log('\n═══ iPhone ที่ตั้งรหัสผ่านไว้ · ล็อกอินครั้งแรก ═══');
    const a = await open('phone', { ctx: PHONE });
    await a.p.evaluate(async () => { const e = await _vaultCreate('me', 'password1', 'password1'); if (e) throw new Error(e); });
    let ls = await store(a);
    chk('ตั้งรหัสผ่านแล้ว รหัส Worker ย้ายเข้าที่เข้ารหัส (เดิมค้างเป็นข้อความธรรมดาและแอปหาไม่เจอ)', !ls.finOS_botToken && !!ls['finOS_enc:botToken'] && !JSON.stringify(ls).includes(W.token));
    let t = await acct(a);
    chk('หน้าต่างบัญชีบอกว่าพร้อมใช้ + มีปุ่มล็อกอินครั้งเดียว', /พร้อมใช้/.test(t) && /ล็อกอินครั้งเดียว/.test(t), t); await shot(a, 'phone-ready');
    await a.p.click('#acct-gw button'); await a.p.waitForFunction(() => !!_gw.session, null, { timeout: 8000 }); await a.p.synced();
    let g = await gis(a); const asked = await a.p.evaluate(() => __gis.asked);
    chk('เปิดหน้าต่าง Google ครั้งเดียว แบบขอ code · ไม่ขอสิทธิ์อื่นพ่วง', g.code === 1 && g.token === 0 && asked.include_granted_scopes === false && /auth\/spreadsheets/.test(asked.scope), { g, asked });
    chk('sync ด้วย token จาก Worker', sheets.log.some(l => l.dev === 'phone' && /^tokw/.test(l.auth || '')));
    ls = await store(a); const all = JSON.stringify(ls) + await a.p.evaluate(() => JSON.stringify(Object.assign({}, sessionStorage)));
    chk('session เข้ารหัสในเครื่อง · ไม่มี refresh token หรือ token ให้อ่าน', !!ls['finOS_enc:gSession'] && !ls.finOS_gSession && !/REFRESH-|tokw|GOCSPX|v1\./.test(all));
    chk('Worker ไม่เคยส่ง refresh token ออกมา', !W.bodies.some(b => /REFRESH-|GOCSPX/.test(b)));
    t = await acct(a); chk('หน้าต่างบัญชี: เปิดอยู่ · มีปุ่มออกทุกเครื่อง', /เปิดอยู่/.test(t) && /ทุกเครื่อง/.test(await a.p.txt('#acct-body')) && /เข้ารหัส 2 ชั้น/.test(await a.p.txt('#acct-body')), t); await shot(a, 'phone-on');
    await a.p.evaluate(() => acctClose());

    console.log('\n═══ ผ่านไปหนึ่งชั่วโมง ═══');
    await expire(a); await addTx(a, 'after an hour', 45); 
    chk('กดบันทึกแล้วลงชีตเลย ไม่มีหน้าต่าง Google', await a.p.closed('tx-modal') && inSheet('after an hour') === 1 && (g = await gis(a), g.code === 1 && g.token === 0), g);
    await expire(a); const n1 = W.log.filter(l => l.path === '/google/token').length;
    sheets.store.Transaction.v.push(txr(isoAgo(0), 'Expense', 'Food', 'from the other device', { 0: -99 }));
    await a.p.evaluate(() => { _gsFullAt = 0; }); await a.p.waitForFunction(() => txRows.some(r => JSON.stringify(r).includes('from the other device')), null, { timeout: 15000 }).catch(() => {});
    chk('ไม่แตะอะไรเลย: ต่ออายุเองเบื้องหลัง แล้วเห็นรายการจากอีกเครื่อง', await a.p.evaluate(() => txRows.some(r => JSON.stringify(r).includes('from the other device')))
      && W.log.filter(l => l.path === '/google/token').length > n1 && (g = await gis(a), g.code === 1 && g.token === 0), g);

    console.log('\n═══ ปิดแอปแล้วเปิดใหม่วันรุ่งขึ้น ═══');
    await expire(a); await a.p.evaluate(() => sessionStorage.removeItem('finOS_vaultSession')); await a.p.reopen();
    const before = W.log.length; await a.p.waitForTimeout(600);
    chk('ล็อกอยู่: ไม่ขอสิทธิ์และไม่โหลดข้อมูล', W.log.length === before && await a.p.evaluate(() => !gsAccessToken && !_gw.session && !(txRows || []).length)); await shot(a, 'phone-locked');
    // iPhone กรอกรหัสที่บันทึกไว้ให้หลังสแกนหน้า: ค่ามาเอง + ช่องเป็น :autofill
    await a.p.evaluate(() => { const e = document.getElementById('au-pw'), m = e.matches.bind(e); e.matches = q => q === ':autofill' ? true : m(q); e.value = 'password1'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await a.p.waitForFunction(() => gsAccessToken && (txRows || []).length > 0 && _gsBusy === 0, null, { timeout: 15000 }).catch(() => {});
    chk('สแกนหน้า → เข้าแอปและ sync เลย ไม่ต้องกดปุ่ม ไม่มีหน้าต่าง Google', await a.p.evaluate(() => /^tokw/.test(gsAccessToken || '') && txRows.length > 0 && document.getElementById('app').style.display !== 'none') && (g = await gis(a), g.code + g.token === 0), g);
    await a.p.evaluate(() => { Vault.lock(); }); await a.p.reopen(); await a.p.waitForTimeout(300);
    await a.p.fill('#au-pw', 'password1'); await a.p.waitForTimeout(500);
    chk('พิมพ์รหัสเอง → รอให้กดปุ่มเหมือนเดิม', await a.p.evaluate(() => !Vault.isUnlocked())); await a.p.click('#au-go');
    await a.p.waitForFunction(() => gsConnected && (txRows || []).length > 0, null, { timeout: 15000 }); await a.p.synced();

    console.log('\n═══ Worker ล้ม ═══');
    await a.p.evaluate(() => gsShowReauth(_L('ล็อกอินครั้งเดียวไม่สำเร็จ: ','') + gwWhy('client') + _L(' — กดเข้าสู่ระบบอีกครั้งเพื่อใช้แบบเดิม',''))); await a.p.waitForTimeout(150); await shot(a, 'phone-long-message');
    const box = await a.p.$eval('#reauth-bar', e => { const r = e.getBoundingClientRect(), b = e.querySelector('button').getBoundingClientRect(); return { l: r.left, r: r.right, bh: b.height, vis: b.right <= innerWidth && b.bottom <= innerHeight }; });
    chk('ข้อความยาวบนมือถือไม่ล้นจอ ปุ่มกดได้', box.l >= 0 && box.r <= 390 && box.vis && box.bh >= 32, box); await a.p.evaluate(() => gsHideReauth());
    W.down = true; await expire(a); await addTx(a, 'worker is down', 10);
    await a.p.waitForSelector('#reauth-bar.show', { timeout: 8000 });
    chk('บันทึกยังไม่ลง ฟอร์มเปิดค้างพร้อมค่าที่กรอก + ปุ่มเข้าสู่ระบบ', await a.p.isOpen('tx-modal') && inSheet('worker is down') === 0 && await a.p.$eval('#tx-f-detail', e => e.value) === 'worker is down');
    await a.p.click('#reauth-bar button'); await a.p.waitForFunction(() => gsTokenValid(), null, { timeout: 8000 }); await a.p.synced(); await a.p.click('#tx-f-save');
    chk('ปุ่มนั้นใช้ทางเดิมของ Google แล้วบันทึกได้', await a.p.closed('tx-modal') && inSheet('worker is down') === 1 && (g = await gis(a), g.token === 1 && g.code === 0), g);
    chk('session ยังอยู่ (Worker กลับมาแล้วใช้ต่อ)', await a.p.evaluate(() => !!_gw.session));
    W.down = false; await expire(a); await a.p.evaluate(() => { _gw.downAt = 0; _gsSilentFail = 0; });
    await a.p.waitForFunction(() => /^tokw/.test(gsAccessToken || ''), null, { timeout: 15000 }).catch(() => {});
    chk('Worker กลับมา → ต่ออายุเองอีกครั้ง ไม่มีหน้าต่างเพิ่ม', await a.p.evaluate(() => /^tokw/.test(gsAccessToken)) && (g = await gis(a), g.token === 1 && g.code === 0), g);

    console.log('\n═══ อีกเครื่อง · ออกจากระบบ ═══');
    const b = await open('web', {}); await signIn(b);
    ls = await store(b); chk('เครื่องที่ไม่ตั้งรหัสผ่าน: เก็บ session ที่ Worker เข้ารหัสไว้ (อ่านสิทธิ์ไม่ได้)', /^v1\./.test(ls.finOS_gSession || '') && !/REFRESH-/.test(JSON.stringify(ls)));
    chk('สองเครื่องได้ session คนละอัน', ls.finOS_gSession !== await a.p.evaluate(() => _gw.session));
    b.p._acceptConfirm = 1; await Promise.all([b.p.waitForNavigation({ timeout: 8000 }).catch(() => {}), b.p.evaluate(() => { authSignOut(); }).catch(() => {})]); await b.p.waitForTimeout(500);
    ls = await store(b); chk('ออกจากระบบเครื่องเดียว: session หายจากเครื่องนี้ · ไม่ถอนสิทธิ์ของอีกเครื่อง', !ls.finOS_gSession && !ls.gs_access_token && ls.gs_ever_connected === '0' && (g = await gis(b), g.revoke + g.token + g.code === 0), [g, Object.keys(ls)]);
    await expire(a); await a.p.evaluate(() => gsSyncOrConnect()); await a.p.waitForFunction(() => gsTokenValid(), null, { timeout: 8000 }); await a.p.synced();
    // สองแท็บในเบราว์เซอร์เดียวกัน: ออกแท็บหนึ่ง อีกแท็บต้องออกด้วย และห้ามเขียนข้อมูลกลับลงเครื่อง
    await b.p.evaluate(() => { localStorage.setItem('gs_ever_connected', '1'); gsAccessToken = null; gsConnect(); }); await b.p.waitForFunction(() => !!_gw.session, null, { timeout: 8000 }); await b.p.synced();
    const [b2] = await Promise.all([b.ctx.waitForEvent('page'), b.p.evaluate(() => { window.open(location.href); })]);      // window.open = sessionStorage ตามไปด้วย (ไม่งั้น lib ล้าง localStorage)
    await b2.waitForFunction(() => typeof gsSync === 'function' && !!_gw.session && (txRows || []).length > 0, null, { timeout: 15000 });
    b.p._acceptConfirm = 1; await Promise.all([b2.waitForNavigation({ timeout: 8000 }).catch(() => {}), b.p.waitForNavigation({ timeout: 8000 }).catch(() => {}), b.p.evaluate(() => { authSignOut(); }).catch(() => {})]); await sleep(1800);
    ls = await store(b); chk('ออกจากระบบแท็บเดียว → อีกแท็บออกด้วย ไม่มีข้อมูลเขียนกลับ', await b2.evaluate(() => !gsAccessToken && !_gw.session && !(txRows || []).length) && !Object.keys(ls).some(k => /gSession|gs_access_token|Cache_v|dataCache/i.test(k)), Object.keys(ls)); await b2.close();
    chk('อีกเครื่องยังใช้ต่อได้ (กด Sync หลังหมดอายุ = ไม่มีหน้าต่าง)', (g = await gis(a), g.token === 1 && g.code === 0), g);

    console.log('\n═══ ถอนสิทธิ์ที่ Google (มือถือหาย) ═══');
    W.google = p => p.grant_type === 'refresh_token' ? { error: 'invalid_grant' } : W.ok(p);
    await expire(a); await a.p.evaluate(() => { _gsSilentFail = 0; }); await a.p.waitForFunction(() => !_gw.session, null, { timeout: 15000 }).catch(() => {});
    ls = await store(a); chk('session ที่ใช้ไม่ได้ถูกลบจากเครื่อง · ไม่มีหน้าต่างเด้งเอง', !ls['finOS_enc:gSession'] && (g = await gis(a), g.token === 1 && g.code === 0), g);
    chk('ข้อมูลเดิมยังดูได้', await a.p.evaluate(() => txRows.length > 0));
    await a.p.evaluate(() => gsSyncOrConnect()); await a.p.waitForFunction(() => !!_gw.session, null, { timeout: 8000 }); await a.p.synced(); W.google = W.ok;
    chk('ล็อกอินใหม่ครั้งเดียว ได้ session ใหม่', (g = await gis(a), g.code === 1) && /^tokw/.test(await a.p.evaluate(() => gsAccessToken)), g);
    a.p._acceptConfirm = 1; await Promise.all([a.p.waitForNavigation({ timeout: 8000 }).catch(() => {}), a.p.evaluate(() => { const r = google.accounts.oauth2.revoke; google.accounts.oauth2.revoke = (t, cb) => { sessionStorage.setItem('__rev', t); r(t, cb); }; authSignOutAll(); }).catch(() => {})]); await a.p.waitForTimeout(500);
    ls = await store(a); chk('ออกจากระบบทุกเครื่อง: สั่ง Google ถอนสิทธิ์ แล้วล้างเครื่องนี้', /^tokw/.test(await a.p.evaluate(() => sessionStorage.getItem('__rev') || '')) && !ls['finOS_enc:gSession'], Object.keys(ls));

    console.log('\n═══ ตั้งค่ายังไม่ครบ ═══');
    delete W.env.GOOGLE_CLIENT_SECRET;
    const c = await open('web2', {}); t = await acct(c); chk('Worker ยังไม่มี secret → บอกว่าขาดอะไร', /ยังไม่พร้อม/.test(t) && /GOOGLE_CLIENT_SECRET/.test(t), t);
    await c.p.evaluate(() => { acctClose(); gsTokenExpiry = 0; gsConnect(); }); await c.p.waitForFunction(() => gsTokenValid(), null, { timeout: 8000 }); await c.p.synced();
    chk('ล็อกอินแบบเดิมยังใช้ได้', (g = await gis(c), g.token === 1 && g.code === 0), g);
    W.env.GOOGLE_CLIENT_SECRET = 'GOCSPX-test';
    await acct(c); t = await c.p.txt('#acct-gw'); chk('ใส่ secret แล้วเปิดหน้าต่างบัญชีใหม่ → พร้อมใช้', /พร้อมใช้/.test(t), t);
    W.google = () => ({ error: 'invalid_client' }); await c.p.evaluate(() => { acctClose(); gsConnect(); }); await c.p.waitForSelector('#reauth-bar.show'); await c.p.waitForTimeout(200); W.google = W.ok;
    chk('ใส่ secret ของ Client ID อื่น → บอกตรง ๆ แล้วปุ่มถัดไปใช้ทางเดิม', /ไม่ใช่ของ Client ID/.test(await c.p.txt('#reauth-bar')) && await c.p.evaluate(() => !gwCanLogin()), await c.p.txt('#reauth-bar'));
    await shot(c, 'web-wrong-secret'); await c.p.click('#reauth-bar button'); await c.p.waitForTimeout(400); await c.p.synced(); g = await gis(c); const n3 = g.code;
    await c.p.evaluate(() => { _gw.downAt = 0; gsTokenExpiry = 0; gsConnect(); }); await c.p.waitForTimeout(400); await c.p.synced(); g = await gis(c);
    t = await acct(c); chk('ครั้งต่อ ๆ ไปไม่ลองทางที่ Google ปฏิเสธซ้ำ · หน้าบัญชีบอกสาเหตุ + ปุ่มลองใหม่', g.code === n3 && /ไม่ใช่ของ Client ID/.test(t) && /ลองล็อกอินอีกครั้ง/.test(t), { g, t });
    await c.p.click('#acct-gw button'); await c.p.waitForFunction(() => !!_gw.session, null, { timeout: 8000 }); await c.p.synced(); chk('แก้ secret แล้วกดลองใหม่ → ใช้ได้', (g = await gis(c), g.code === n3 + 1), g);
    W.down = true; await expire(c); await c.p.evaluate(() => { _gsSilentFail = 0; }); await c.p.waitForFunction(() => _gw.why === 'down', null, { timeout: 9000 }); t = await acct(c); W.down = false;
    chk('ต่ออายุไม่ได้ชั่วคราว → หน้าบัญชีบอกสาเหตุ ไม่ใช่ "เปิดอยู่" เฉย ๆ', /ต่ออายุไม่ได้ตอนนี้: ติดต่อ Worker ไม่ได้/.test(t), t);
    await c.p.evaluate(async () => { acctClose(); await gwKeep(''); _gw.downAt = 0; _gw.why = ''; }); await c.p.evaluate(() => gsConnect()); await c.p.waitForFunction(() => gsTokenValid(), null, { timeout: 8000 }); await c.p.synced(); await c.p.evaluate(() => gwKeep(''));
    W.env.BOT_TOKEN = 'y'.repeat(32); t = await acct(c); chk('รหัส Worker ไม่ตรง → บอกตรง ๆ', /BOT_TOKEN/.test(t), t); W.env.BOT_TOKEN = 'x'.repeat(32); await acct(c);
    await c.p.evaluate(() => { __gis.scope = 'email'; acctClose(); gsConnect(); }); await c.p.waitForTimeout(800);
    // Google ปลอมฝั่ง Worker ให้สิทธิ์ครบเสมอ → จำลอง "ไม่ได้ติ๊ก Sheets" ที่คำตอบของการแลก code
    W.google = p => Object.assign(W.ok(p), { scope: 'openid email' }); await c.p.evaluate(async () => { await gwKeep(''); gsTokenExpiry = 0; gsConnect(); }); await c.p.waitForTimeout(800);
    chk('ไม่ได้ติ๊กสิทธิ์ Sheets → ไม่เก็บ session และบอกให้ติ๊ก', await c.p.evaluate(() => !_gw.session && /ติ๊ก/.test(document.getElementById('reauth-bar')?.textContent || '')));
    W.google = p => Object.assign(W.ok(p), { refresh_token_expires_in: 604799 }); await signIn(c); t = await acct(c);
    chk('โปรเจกต์ Google ยังเป็น Testing → เตือนว่าอยู่ได้ 7 วัน + วิธีแก้', /7 วัน/.test(t) && /Publish app/.test(t), t); W.google = W.ok; await shot(c, 'web-testing');
    await c.close();

    console.log('\n═══ ยังไม่ได้เชื่อม Worker · ภาษาอังกฤษ ═══');
    const d = await open('web3', { ls: { finOS_botWorker: '', finOS_botToken: '', finOS_lang: 'en' } }); t = await acct(d);
    chk('ชวนเชื่อม Worker (อังกฤษ ไม่มีไทยปน)', /Connect Worker/.test(t) && !/[ก-๙]/.test(t), t);
    await d.p.click('#acct-gw button'); await d.p.waitForSelector('#abw-modal.show');
    await d.p.fill('#abw-url', W.url); await d.p.fill('#abw-token', W.token); await d.p.click('#abw-modal .gs-save-btn');
    await d.p.waitForSelector('#acct-modal.show', { timeout: 8000 }); await d.p.waitForTimeout(300); t = await d.p.txt('#acct-gw');
    chk('เชื่อมเสร็จกลับมาหน้าต่างบัญชี พร้อมล็อกอินครั้งเดียว', /Ready/.test(t) && /Sign in once/.test(t) && !/[ก-๙]/.test(t), t); await shot(d, 'web-ready-en');
    await d.p.click('#acct-gw button'); await d.p.waitForFunction(() => !!_gw.session, null, { timeout: 8000 }); await d.p.synced(); t = await acct(d); chk('เปิดใช้แล้ว (อังกฤษ)', /One-time sign-in On/.test(t) && !/[ก-๙]/.test(t), t);
    await d.p.evaluate(() => acctClose());
    await d.p.evaluate(async () => { const e = await _vaultCreate('me', 'password1', 'password1'); if (e) throw new Error(e); }); ls = await store(d);
    chk('ตั้งรหัสผ่านทีหลัง → session ย้ายเข้าที่เข้ารหัส', !ls.finOS_gSession && !!ls['finOS_enc:gSession']);
    await d.p.evaluate(async () => { window.prompt = () => 'password1'; await acctRemovePw(); }); ls = await store(d);
    chk('เลิกใช้รหัสผ่าน → session กับรหัส Worker ยังใช้ได้', /^v1\./.test(ls.finOS_gSession || '') && ls.finOS_botToken === W.token);
    await expire(d); await d.p.evaluate(() => gsSyncOrConnect()); await d.p.waitForFunction(() => gsTokenValid(), null, { timeout: 8000 }); await d.p.synced(); chk('ต่ออายุได้หลังย้ายที่เก็บ', (g = await gis(d), g.code === 1 && g.token === 0), g);
    for (const [n, x] of [['phone', a], ['web', b], ['web3', d]]) chk(`${n}: ไม่มี error หรือกล่องเตือนที่ไม่คาดไว้`, !x.errs.length && !x.warns.length, [...x.errs, ...x.warns]);
  } catch (e) { crash(e); }
  await browser.close(); web.close(); finish();
})();
