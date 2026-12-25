/* แอปทั้งตัวบนเครื่องจำลอง (ดู phone.cjs) — สร้างหน้าก่อน: node build-www.mjs --fake --out test/out/www
     node test/test_app_ui.cjs ios [คำในชื่อหัวข้อ | 1/3]      ล็อกอิน · Face ID · ออกจากระบบ · ไฟล์ · ออฟไลน์ · ใช้พร้อมเว็บ
     node test/test_app_ui.cjs android                       ล็อกอินผ่าน Custom Tab · ปุ่มย้อนกลับ · PDF
   1/3 = แบ่งหัวข้อเป็นสามส่วนรันพร้อมกัน (run.mjs ทำให้) */
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const T = require('./phone.cjs'), { chk, isoAgo, txr, sleep } = T;

const only = process.argv[2] || 'ios', OUT = path.join(__dirname, 'out');
const mk = () => T.createSheets(T.makeStore([
  txr(isoAgo(65), 'Income', 'Salary', 'Company', { 0: 50000 }), txr(isoAgo(40), 'Expense', 'Travel', 'Train', { 0: -90 }),
  txr(isoAgo(5), 'Expense', 'Food', 'Coffee', { 0: -120 }), txr(isoAgo(2), 'Expense', 'Gasoline', 'Fuel', { 0: -800 }),
]));
const PW = 'correct-horse';

(async () => {
  const web = await T.startServer(), browser = await chromium.launch(), all = [];
  const start = async (n, o, s = mk()) => { const a = await T.openApp(browser, web, s, n, o); a.s = s; all.push(a); return a; };
  const ready = async (n, o, s) => { const a = await start(n, o, s); await a.connect(); if(!await a.data()) throw new Error('ข้อมูลไม่ขึ้นหลังล็อกอิน: ' + JSON.stringify([a.dialogs, a.warns])); return a; };
  const sec = async (title, fn) => { console.log(`\n═══ ${title} ═══`); try{ await fn(); }catch(e){ T.crash(e); } };
  const shot = (a, name) => a.p.screenshot({ path: path.join(OUT, `${only}-${name}.png`) });
  const clean = (a, name) => chk(`${name}: ไม่มี error · CSP ไม่บล็อกอะไรของแอป`, !a.errs.length && !a.warns.length, [a.errs, a.warns]);
  fs.mkdirSync(OUT, { recursive: true });

  const ios = {
    async 'เปิดครั้งแรก → ตั้งค่า → ล็อกอินครั้งเดียว'(){
      const n = T.newPhone('ios'), a = await start(n), p = a.p;
      chk('เปิดมาที่หน้าเข้าสู่ระบบ ไม่มีคำเตือน "เปิดในแอปอื่น" / "เพิ่มไปหน้าจอโฮม"', await a.view() === 'welcome' && await p.$eval('#wv-warn', e => e.hidden) && await p.$eval('#a2hs', e => e.hidden));
      await p.evaluate(() => gsOpenModal());
      chk('หน้าต่างตั้งค่าบอกว่าต้องใช้ Client ID ชนิด iOS · ซ่อนปุ่มสร้างลิงก์ตั้งค่า', /ชนิด iOS/.test(await a.txt('#app-gs-hint')) && await p.$eval('#gs-link-btn', e => e.hidden));
      await shot(a, 'setup'); await p.evaluate(() => gsCloseModal());
      await a.connect(); chk('ล็อกอินแล้วข้อมูลจากชีตขึ้น', await a.data());
      const q = n.signins[0] && n.signins[0].q;
      chk('เปิดแผ่นล็อกอินครั้งเดียว (PKCE)', n.signins.length === 1 && q.get('code_challenge_method') === 'S256' && q.get('redirect_uri') === 'com.googleusercontent.apps.1234567890-iosiosiosios:/oauthredirect');
      chk('refresh token อยู่ใน Keychain (เฉพาะเครื่องนี้) ไม่อยู่ใน localStorage', JSON.parse(n.secrets.get('google') || '{}').rt === n.rt && n.access.google === 1 && !(await p.evaluate(() => JSON.stringify(localStorage))).includes(n.rt));
      chk('ราคา/สัญญาณมาจากไฟล์ของเว็บ', n.web.some(x => x[0] === 'site' && x[1] === 'data/market-data.json') && !n.web.some(x => x[0] === 'raw'), n.web);
      chk('ชื่อเครื่องในชีตบอกว่าเป็นแอป', /^iPhone-app-/.test(await a.ls('finOS_deviceId')), await a.ls('finOS_deviceId'));
      await p.waitForTimeout(400); await shot(a, 'overview');
      // token หมดอายุ → ต่อเองเงียบ ๆ (เว็บทำไม่ได้: iPhone ต้องแตะ)
      const t0 = n.tokens.length; await p.evaluate(async () => { gsTokenExpiry = Date.now() - 1000; await gsWriteAuth(); });
      chk('token หมดอายุ: ต่ออายุเอง ไม่มีหน้าต่าง', n.tokens.length === t0 + 1 && n.signins.length === 1 && await p.evaluate(() => gsTokenValid()));
      // บันทึกรายการจริง
      await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(120);
      await p.selectOption('#tx-f-type', 'Expense'); await p.selectOption('#tx-f-acct', '6'); await p.fill('#tx-f-cat', 'Food'); await p.fill('#tx-f-detail', 'From app'); await p.fill('#tx-f-amt', '55'); await p.click('#tx-f-save');
      await p.waitForFunction(() => !document.getElementById('tx-modal').classList.contains('show'), null, { timeout: 8000 }).catch(() => {}); await a.synced();
      chk('บันทึกรายการจากแอปลงชีต', a.s.store.Transaction.v.some(r => r && r[5] === 'From app' && r[6] === -55));
      // ปิดแล้วเปิดใหม่ชั่วโมงถัดไป
      await p.evaluate(() => { saveDataCache(); localStorage.setItem('gs_token_expiry', '1'); }); await a.relaunch();
      const seen = await a.data(); await a.p.waitForFunction(() => gsTokenValid(), null, { timeout: 5000 }).catch(() => {});
      chk('เปิดแอปใหม่หลัง token หมดอายุ: เห็นข้อมูลเลย ต่ออายุเอง ไม่ต้องล็อกอิน', seen && n.signins.length === 1 && await a.p.evaluate(() => gsTokenValid()));
      clean(a, 'รอบนี้');
    },
    async 'ทุกหน้าเปิดได้ (TH/EN)'(){
      const a = await ready(T.newPhone('ios'));
      const bad = await a.p.evaluate(async () => { const out = []; for(const id of Object.keys(pageRenderFns)){ try{ switchPage(id); await new Promise(r => setTimeout(r, 60)); if(curPage !== id) out.push(id); }catch(e){ out.push(id + ': ' + e.message); } } return out; });
      chk('เปิดครบทุกหน้าไม่พัง', !bad.length, bad);
      await a.p.evaluate(() => switchPage('live')); await a.p.waitForTimeout(300);
      chk('ป้ายชื่อระบบไม่บังคับ: หน้าตั้งค่าแจ้งเตือนไม่ชวนเพิ่มไปหน้าจอโฮม', !/หน้าจอโฮม/.test(await a.p.evaluate(() => { ntOpenSetup(); return document.getElementById('nt-set-modal').innerText; })));
      a.accept = 1; await a.p.evaluate(() => ntSubscribe()); chk('กดเปิดแจ้งเตือนในแอป: บอกตรง ๆ ว่ายังไม่รองรับ', /ยังไม่รับแจ้งเตือน/.test(a.dialogs.at(-1) || ''), a.dialogs.at(-1));
      await a.p.evaluate(() => { ntCloseSetup(); switchPage('overview'); });
      clean(a, 'ทุกหน้า');
    },
    async 'ปิดหน้าต่าง / ไม่อนุญาต / เน็ตหลุดตอนล็อกอิน'(){
      const n = T.newPhone('ios', { signin: 'cancel' }), a = await start(n);
      await a.connect(); await a.p.waitForTimeout(400);
      chk('ปิดแผ่นล็อกอินเอง: กลับมาหน้าเดิม ไม่มีหน้าต่างช่วยเหลือเด้ง', await a.view() === 'welcome' && !await a.has() && !a.dialogs.length, a.dialogs);
      n.signin = 'ok'; await a.p.evaluate(() => gsConnect()); chk('แตะใหม่: เข้าได้', await a.data());
      // สิทธิ์ถูกถอนระหว่างใช้
      n.google = 'expired'; await a.p.evaluate(() => { gsTokenExpiry = Date.now() - 1000; }); const r = await a.p.evaluate(() => gsWriteAuth().then(() => 'ok', e => e.message));
      chk('Google ถอนสิทธิ์: ขึ้นแถบให้ล็อกอินใหม่ ข้อมูลบนจอยังอยู่', r !== 'ok' && await a.p.$eval('#reauth-bar', e => e.classList.contains('show')) && await a.has() && !n.secrets.has('google'), r);
      n.google = 'ok'; await a.p.evaluate(() => gsConnect()); await a.p.waitForFunction(() => gsTokenValid(), null, { timeout: 8000 }); chk('…ล็อกอินใหม่ผ่านแผ่นเดิม', n.signins.length === 2 && n.secrets.has('google'), n.signins.length);
      clean(a, 'รอบนี้');
    },
    async 'ค่าตั้งค่าไม่หาย · ลงแอปใหม่เริ่มสะอาด'(){
      const n = T.newPhone('ios'), a = await ready(n); await a.pause();
      const dev = JSON.parse(n.secrets.get('device') || '{}');
      chk('มีสำเนาค่าตั้งค่าใน Keychain · ไม่มีข้อมูลการเงินหรือ token', dev.gs_sheet_id === T.SHEET && dev.gs_client_id === T.CID.ios && !/tok\d|rt\d|Salary/.test(n.secrets.get('device')), dev);
      // iOS ล้าง localStorage ทิ้ง (พื้นที่เครื่องใกล้เต็ม)
      await a.wipeStorage(); await a.relaunch();
      chk('ระบบล้าง localStorage: เปิดแอปมาเข้าได้เอง ไม่ต้องกรอก ไม่ต้องล็อกอิน', await a.data() && n.signins.length === 1, { view: await a.view(), sign: n.signins.length });
      chk('ชื่อเครื่องเดิม', await a.ls('finOS_deviceId') === dev.finOS_deviceId);
      // ลบแอปแล้วลงใหม่: Keychain ยังอยู่ แต่ต้องไม่ล็อกอินค้าง
      await a.wipeStorage(); n.installed = false; await a.relaunch(); await a.p.waitForTimeout(500);
      chk('ลงแอปใหม่: เริ่มที่หน้าเข้าสู่ระบบ ของเก่าใน Keychain ถูกลบ', await a.view() === 'welcome' && !n.secrets.has('google') && !n.secrets.has('device'), [await a.view(), ...n.secrets.keys()]);
      clean(a, 'รอบนี้');
      // ใส่ค่าไว้ตอน build (config.local.json) → เปิดครั้งแรกเหลือแค่แตะปุ่มเดียว
      const m = T.newPhone('ios'), b = await start(m, { www: 'www-cfg' }); await b.p.waitForTimeout(800);
      chk('ใส่ค่าไว้ตอน build: เปิดครั้งแรกไม่เด้งอะไรเอง', await b.view() === 'welcome' && !b.dialogs.length && !m.signins.length, [await b.view(), b.dialogs]);
      await b.p.evaluate(() => authGoogle()); chk('…แตะ "เข้าด้วย Google" ครั้งเดียวได้ข้อมูล', await b.data() && m.signins.length === 1);
      clean(b, 'รอบใส่ค่าไว้ตอน build');
    },
    async 'ออกจากระบบ'(){
      const n = T.newPhone('ios'), a = await ready(n), rt = n.rt; await a.pause();
      a.accept = 1; await a.reloads(() => a.p.evaluate(() => authSignOut())); await a.p.waitForTimeout(500);
      chk('ออกจากระบบ: ลบ refresh token จาก Keychain + ถอนสิทธิ์ที่ Google', !n.secrets.has('google') && n.revoked.includes(rt), { keys: [...n.secrets.keys()], revoked: n.revoked });
      await a.relaunch(); await a.p.waitForTimeout(700);
      chk('เปิดใหม่: ยังออกอยู่ ไม่ล็อกอินกลับเอง', await a.view() === 'welcome' && !await a.has() && n.signins.length === 1);
      await a.p.evaluate(() => gsConnect()); chk('ล็อกอินใหม่ได้โดยไม่ต้องกรอกค่าอีก', await a.data() && n.signins.length === 2);
      // 401 กลางทาง (token เสียก่อนเวลา) ต้องไม่นับเป็นการออกจากระบบ
      await a.p.evaluate(async () => { gsAccessToken = 'bad'; await gsSync().catch(() => {}); }); await a.p.waitForTimeout(600);
      chk('token เสียกลางทาง: การล็อกอินใน Keychain ยังอยู่', n.secrets.has('google') && n.revoked.length === 1, n.revoked);
      a.warns = a.warns.filter(w => !/Sync error/.test(w));                                          // ข้อผิดพลาดที่ตั้งใจสร้าง
      clean(a, 'รอบนี้');
    },
    async 'รหัสผ่าน + Face ID'(){
      const n = T.newPhone('ios'), a = await ready(n), P = () => a.p, scans = () => n.count('BiometricAuth', 'authenticate');
      await P().evaluate(async pw => { const e = await _vaultCreate('me', pw, pw); if(e) throw new Error(e); authAfterData(); }, PW);
      await P().waitForSelector('#bio-nudge', { timeout: 4000 }).catch(() => {});
      chk('ตั้งรหัสผ่านแล้ว แอปชวนเปิด Face ID', /Face ID/.test(await a.txt('#bio-nudge')), await a.txt('#bio-nudge'));
      await shot(a, 'bio-nudge'); await P().click('#bio-nudge button.go'); await P().waitForTimeout(300);
      chk('เปิดใช้: กุญแจอยู่ใน Keychain แบบต้องมีรหัสล็อกเครื่อง · ไม่ใช่ตัวรหัสผ่าน', n.secrets.has('vaultKey') && n.access.vaultKey === 4 && !n.secrets.get('vaultKey').includes(PW));
      await P().evaluate(() => saveDataCache()); await P().waitForTimeout(300);
      // เปิดแอปใหม่ → สแกนให้เอง
      let k = scans(); await a.relaunch(); chk('เปิดแอปใหม่: สแกนหน้าให้เลย แล้วเห็นข้อมูล', await a.data() && scans() === k + 1 && n.signins.length === 1);
      // กดล็อกเอง → ไม่สแกนให้ทันที
      k = scans(); await a.reloads(() => P().evaluate(() => authLock())); await P().waitForTimeout(500);
      chk('กด "ล็อกตอนนี้": ล็อกจริง ไม่สแกนกลับเข้าเอง มีปุ่ม Face ID ให้กด', await a.view() === 'unlock' && scans() === k && /Face ID/.test(await a.txt('#au-bio')), await a.view());
      await shot(a, 'locked'); n.scan = 'cancel'; await P().click('#au-bio'); await P().waitForTimeout(300);
      chk('ยกเลิกสแกน: ยังล็อกอยู่ ใส่รหัสผ่านได้', await a.view() === 'unlock' && !await a.txt('#au-msg'));
      const says = []; for(n.scan of ['lockout', 'odd']){ await P().click('#au-bio'); await P().waitForTimeout(300); says.push(await a.txt('#au-msg')); }
      chk('สแกนไม่ผ่าน: ยังล็อกอยู่ บอกเป็นภาษาไทยว่าทำอะไรต่อได้', await a.view() === 'unlock' && /หลายครั้ง/.test(says[0]) && /ลองใหม่/.test(says[1]) && says.every(s => /รหัสผ่าน/.test(s) && !/[a-z]{4}/i.test(s)), says);
      await P().fill('#au-pw', PW); await P().click('#au-go'); chk('ใส่รหัสผ่านแทน: เข้าได้', await a.data());
      // ล็อกเองเพราะไม่ได้ใช้ → สแกนให้
      n.scan = 'ok'; k = scans(); await a.reloads(() => P().evaluate(() => { sessionStorage.setItem('finOS_lastActive', '1'); authCheckIdle(); }));
      chk('ล็อกอัตโนมัติ: กลับมาแล้วสแกนให้เลย', await a.data() && scans() === k + 1, scans() - k);
      // เปลี่ยนรหัสผ่าน → กุญแจใหม่ตามไปด้วย
      const old = n.secrets.get('vaultKey'); await P().evaluate(async pw => { const r = await Vault.changePassword(pw, pw + '2'); if(r && r.ok === false) throw new Error(r.reason); }, PW); await P().waitForTimeout(200);
      chk('เปลี่ยนรหัสผ่าน: กุญแจใน Keychain เปลี่ยนตาม', n.secrets.get('vaultKey') !== old); await a.relaunch(); chk('…แล้ว Face ID ยังเข้าได้', await a.data());
      // หน้าบัญชี: ปิด/เปิด
      await P().evaluate(() => acctOpen()); chk('หน้าบัญชีมีสวิตช์ Face ID', /Face ID.*เปิดอยู่/.test(await a.txt('#acct-bio')), await a.txt('#acct-bio')); await shot(a, 'account');
      await P().click('#acct-bio button'); await P().waitForTimeout(200); chk('แตะปิด: ลบกุญแจ', !n.secrets.has('vaultKey') && /ปิดอยู่/.test(await a.txt('#acct-bio')));
      n.keyFail = true; const d = a.dialogs.length; await P().click('#acct-bio button'); await P().waitForTimeout(200); n.keyFail = false;
      chk('เครื่องไม่ยอมเก็บกุญแจ: บอกตามจริง ไม่ขึ้นว่าเปิดอยู่', a.dialogs.length === d + 1 && /เก็บกุญแจ/.test(a.dialogs[d]) && !n.secrets.has('vaultKey') && /ปิดอยู่/.test(await a.txt('#acct-bio')), a.dialogs.slice(d));
      await P().click('#acct-bio button'); await P().waitForTimeout(200); chk('แตะเปิด: เก็บกุญแจใหม่', n.secrets.has('vaultKey') && /เปิดอยู่/.test(await a.txt('#acct-bio')));
      // กุญแจใน Keychain เสีย → ไม่ค้าง
      const good = n.secrets.get('vaultKey'); n.secrets.set('vaultKey', JSON.stringify(Buffer.alloc(32).toString('base64'))); await a.relaunch(); await P().waitForTimeout(600);
      chk('กุญแจใช้ไม่ได้: บอกให้ใส่รหัสผ่าน และเลิกใช้กุญแจนั้น', await a.view() === 'unlock' && /รหัสผ่าน/.test(await a.txt('#au-msg')) && !n.secrets.has('vaultKey'), [await a.view(), await a.txt('#au-msg')]);
      n.secrets.set('vaultKey', good); await a.relaunch(); await a.data();
      // เลิกใช้รหัสผ่าน
      await P().evaluate(() => acctOpen()); a.accept = 1; a.answer = PW + '2'; await P().evaluate(() => acctRemovePw()); await P().waitForTimeout(400);
      chk('เลิกใช้รหัสผ่าน: กุญแจใน Keychain หายด้วย', !n.secrets.has('vaultKey') && !await P().evaluate(() => Vault.exists()));
      chk('ค่าตั้งค่าที่สำรองไว้ไม่มีรหัสล็อกเก่าค้าง', !/finOS_vault/.test(n.secrets.get('device') || ''));
      clean(a, 'รอบนี้');
    },
    async 'ล็อกอยู่แล้วเลือก "เข้าด้วย Google"'(){
      const n = T.newPhone('ios'), a = await ready(n), P = () => a.p;
      await P().evaluate(async pw => { await _vaultCreate('me', pw, pw); saveDataCache(); }, PW); await P().waitForTimeout(300); await a.relaunch(); await P().waitForTimeout(300);
      chk('ล็อกอยู่: ไม่มีการใช้ refresh token เบื้องหลัง', await a.view() === 'unlock' && !await a.has());
      n.scan = 'cancel'; const t = n.tokens.length; await P().evaluate(() => authGoogle()); await P().waitForTimeout(500);
      chk('ยืนยันเจ้าของเครื่องไม่ผ่าน: เข้าไม่ได้', !await a.has() && n.tokens.length === t && n.signins.length === 1);
      n.scan = 'ok'; await P().evaluate(() => authGoogle()); chk('ยืนยันผ่าน (Face ID/รหัสเครื่อง): เข้าได้ ไม่ต้องพิมพ์รหัส Google', await a.data() && n.signins.length === 1);
      // เครื่องไม่มีรหัสล็อก
      n.bio = { ...n.bio, isAvailable: false, deviceIsSecure: false }; await a.relaunch(); await P().waitForTimeout(300); await P().evaluate(() => authGoogle());
      chk('เครื่องไม่มีรหัสล็อก: ต้องล็อกอิน Google ใหม่เต็มขั้น (ไม่ใช้บัญชีที่ค้างใน Safari)', await a.data() && n.signins.length === 2 && n.fresh === true);
      // ลืมรหัสผ่าน = ล้างทุกอย่างในเครื่อง รวมถึงการล็อกอิน Google
      await a.relaunch(); a.accept = 1; const rt = n.rt; await a.reloads(() => P().evaluate(() => authForgot())); await P().waitForTimeout(700);
      chk('ลืมรหัสผ่าน: ล้างบัญชี + ถอนการล็อกอิน Google', !await P().evaluate(() => Vault.exists()) && !n.secrets.has('google') && n.revoked.includes(rt) && !await a.has(), [...n.secrets.keys()]);
      clean(a, 'รอบนี้');
    },
    async 'ส่งไฟล์ออก · กู้คืนไฟล์จากเว็บ'(){
      const n = T.newPhone('ios'), a = await ready(n, { ls: { finOS_budget_v1: '{"exp_Food":3000}' } }), p = a.p;
      await p.evaluate(() => exportSettings()); await p.waitForTimeout(500); const bk = Object.keys(n.files).find(f => /backup/.test(f));
      chk('Backup: เปิดแผ่นแชร์พร้อมไฟล์ JSON ที่อ่านได้', bk && n.shared.length === 1 && n.shared[0].files[0].endsWith(bk) && JSON.parse(n.files[bk]).data.finOS_budget_v1 === '{"exp_Food":3000}', Object.keys(n.files));
      chk('Backup ของแอปไม่มี Client ID (ของเว็บกับแอปคนละตัว)', !n.files[bk].includes(T.CID.ios));
      await p.evaluate(() => generateMonthlyPDF()); await p.waitForTimeout(400);
      chk('Export PDF: ส่ง HTML ให้ระบบทำ PDF แล้วแชร์', n.pdfs.length === 1 && /<html/i.test(n.pdfs[0].html) && !/<script/i.test(n.pdfs[0].html) && n.shared.length === 2 && /\.pdf$/.test(n.shared[1].files[0]), n.pdfs.map(x => x.name));
      fs.writeFileSync(path.join(OUT, 'report.html'), n.pdfs[0].html);
      n.share = 'cancel'; const d = a.dialogs.length; await p.evaluate(() => exportSettings()); await p.waitForTimeout(400); chk('ปิดแผ่นแชร์เอง: ไม่ขึ้นข้อความผิดพลาด', !a.dialogs.slice(d).some(x => /ไม่สำเร็จ/.test(x)), a.dialogs.slice(d));
      // กู้คืนไฟล์ที่ backup จากเว็บ → Client ID ของแอปต้องไม่ถูกทับ
      const file = JSON.parse(n.files[bk]); file.data.gs_client_id = T.CID.android; file.data.finOS_budget_v1 = '{"exp_Food":4000}'; a.accept = 9;
      await a.reloads(async () => { await p.evaluate(j => importSettings({ files: [new File([j], 'b.json', { type: 'application/json' })], value: '' }), JSON.stringify(file)); });
      chk('กู้คืนไฟล์จากเว็บ: งบเข้ามา · Client ID ของแอปยังเดิม', await a.ls('gs_client_id') === T.CID.ios && JSON.parse(await a.ls('finOS_budget_v1')).exp_Food === 4000, [await a.ls('gs_client_id'), await a.ls('finOS_budget_v1')]);
      // วางลิงก์ตั้งค่าจากเว็บ
      chk('วาง "ลิงก์ตั้งค่า" จากเว็บในช่องชีตได้', await a.p.evaluate(x => extractSheetId('https://feizzzzz.github.io/personaltracker-dashboard/?setup=' + btoa(JSON.stringify(x)).replace(/=+$/, '')), { c: T.CID.android, s: T.SHEET }) === T.SHEET);
      clean(a, 'รอบนี้');
    },
    async 'ออฟไลน์ · เว็บล่ม · เวอร์ชันใหม่'(){
      const n = T.newPhone('ios'), a = await ready(n); await a.p.evaluate(() => saveDataCache());
      n.offline = true; await a.relaunch(); await a.p.waitForFunction(() => txRows && txRows.length, null, { timeout: 8000 }).catch(() => {});
      chk('ไม่มีเน็ต: แอปเปิดได้ เห็นข้อมูลล่าสุด', await a.has() && await a.view() === 'app'); chk('…และยังไม่หลุดล็อกอิน', n.secrets.has('google'));
      n.offline = false; n.siteDown = true; n.web = []; await a.p.evaluate(() => { localStorage.removeItem('finOS_actions'); }); await a.relaunch(); await a.data();
      for(let i = 0; i < 60 && !await a.ls('finOS_actions'); i++) await sleep(100);
      chk('GitHub Pages ล่ม: ดึงราคาจาก repo ตรงแทน', n.web.some(x => x[0] === 'raw' && x[1] === 'data/market-data.json') && !!await a.ls('finOS_actions'), n.web.slice(0, 6));
      n.siteDown = false; n.webVer = 99; await a.p.evaluate(() => localStorage.removeItem('finOS_appVerAt')); await a.relaunch(); await a.data();
      await a.p.waitForFunction(() => { const b = document.getElementById('note-bar'); return b && /v99/.test(b.innerText); }, null, { timeout: 17000 }).catch(() => {});
      chk('เว็บเป็นเวอร์ชันใหม่กว่า: แอปบอกให้อัปเดต', /v99/.test(await a.txt('#note-bar')), await a.txt('#note-bar'));
    },
    async 'แอปกับเว็บเปิดพร้อมกันบนชีตเดียวกัน'(){
      const s = mk(), a = await ready(T.newPhone('ios'), {}, s), w = await T.openDevice(browser, web, s, 'web');
      const add = async (p, det) => { await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(120); await p.selectOption('#tx-f-type', 'Expense'); await p.selectOption('#tx-f-acct', '6'); await p.fill('#tx-f-cat', 'Food'); await p.fill('#tx-f-detail', det); await p.fill('#tx-f-amt', '10'); await p.click('#tx-f-save'); };
      const sees = (p, det) => p.evaluate(d => txRows.some(r => (r.details || r.detail || r.desc || JSON.stringify(r)).includes(d)), det);
      const poll = async p => { await p.evaluate(() => statePoll()); await p.waitForFunction(() => _gsBusy === 0 && !_st.busy); };
      const inSheet = () => s.store.Transaction.v.map(r => r && r[5]).filter(x => /-row$/.test(x || '')).sort().join();
      await Promise.all([add(a.p, 'app-row'), add(w.p, 'web-row')]);
      for(let i = 0; i < 160 && inSheet() !== 'app-row,web-row'; i++) await sleep(100);                 // แถวชนกัน → แอปตรวจซ้ำที่ 4 และ 12 วิ แล้วเพิ่มให้ใหม่
      const names = inSheet();
      chk('บันทึกพร้อมกันจากแอปและเว็บ: ครบทั้งสองรายการ', names === 'app-row,web-row', names);
      await poll(a.p); await poll(w.p); chk('แอปเห็นของเว็บ · เว็บเห็นของแอป', await sees(a.p, 'web-row') && await sees(w.p, 'app-row'));
      await a.p.evaluate(() => bgtSave(Object.assign(bgtLoad(), { exp_Food: 3500 }))); for(let i = 0; i < 60 && !(s.store.App_State && s.store.App_State.v.some(r => r[0] === 'budget:exp_Food')); i++) await sleep(100);
      await poll(w.p); chk('ตั้งงบในแอป → เว็บเห็น', await w.p.evaluate(() => bgtLoad().exp_Food) === 3500);
      chk('App_State ไม่มี Client ID ของแอป', !JSON.stringify(s.store.App_State.v).includes('apps.googleusercontent.com'));
      n0(a); await w.close();
    },
  };
  const n0 = a => clean(a, 'แอป');
  const android = {
    async 'ล็อกอินผ่าน Custom Tab'(){
      const n = T.newPhone('android'), a = await ready(n);
      chk('กลับเข้าแอปด้วยลิงก์ของแอป', n.signins.length === 1 && n.signins[0].q.get('redirect_uri') === 'io.github.feizzzzz.financeos:/oauthredirect' && n.secrets.has('google'));
      await a.p.evaluate(() => { saveDataCache(); localStorage.setItem('gs_token_expiry', '1'); }); await a.relaunch(); chk('เปิดใหม่: ไม่ต้องล็อกอิน', await a.data() && n.signins.length === 1);
      chk('ไม่ลงทะเบียน service worker (ไฟล์อยู่ในแอปแล้ว)', await a.p.evaluate(() => !('serviceWorker' in navigator)));
      const m = T.newPhone('android', { signin: 'cancel' }), b = await start(m); await b.connect(); await b.p.waitForTimeout(1500);
      chk('ปิด Custom Tab: กลับหน้าเดิมเงียบ ๆ แล้วแตะใหม่ได้', await b.view() === 'welcome' && !b.dialogs.length); m.signin = 'ok'; await b.p.evaluate(() => gsConnect()); chk('…เข้าได้', await b.data());
      clean(a, 'รอบนี้'); clean(b, 'รอบยกเลิก');
    },
    async 'ปุ่มย้อนกลับ'(){
      const n = T.newPhone('android'), a = await ready(n), p = a.p, back = async () => { await p.evaluate(() => window.__fire('App', 'backButton', { canGoBack: false })); await p.waitForTimeout(280); };
      const open = {
        'ฟอร์มเพิ่มรายการ': [() => fabPick('tx'), '#tx-modal'], 'ฟอร์มลงทุน': [() => fabPick('at'), '#at-modal'], 'ยอดธนาคาร': [() => rcOpen(), '#rc-modal'], 'หนี้': [() => dbfOpen(), '#dbf-modal'],
        'ฟอร์มทั่วไป': [() => srfOpen('pol'), '#srf-modal'], 'เอกสาร': [() => docsOpenForm(), '#doc-modal'], 'ตั้งค่าชีต': [() => gsOpenModal(), '#gs-modal'], 'บัญชี': [() => acctOpen(), '#acct-modal'], 'ตั้งค่าแจ้งเตือน': [() => ntOpenSetup(), '#nt-set-modal'],
      }, bad = [];
      for(const [name, [fn, sel]] of Object.entries(open)){
        await p.evaluate(fn); await p.waitForTimeout(250); const was = await p.$eval(sel, e => e.classList.contains('show')).catch(() => null); await back();
        const now = await p.$eval(sel, e => e.classList.contains('show')).catch(() => null); if(!was || now) bad.push([name, was, now]);
      }
      chk('ย้อนกลับ = ปิดหน้าต่างที่เปิดอยู่ (ครบทุกแบบ)', !bad.length && n.count('App', 'minimizeApp') === 0, bad);
      await p.click('#tx-fab'); await p.waitForTimeout(150); const f1 = await p.$eval('#fab-menu', e => !e.hidden && getComputedStyle(e).display !== 'none'); await back(); chk('เมนู + ปิด', f1 && await p.$eval('#fab-menu', e => e.hidden || getComputedStyle(e).display === 'none'), f1);
      await p.evaluate(() => { document.querySelector('.sidebar').classList.add('open'); }); await back(); chk('แถบเมนูข้างปิด', !await p.$eval('.sidebar', e => e.classList.contains('open')));
      await p.evaluate(() => switchPage('budget')); await back(); chk('หน้าอื่น → กลับหน้าแรก', await p.evaluate(() => curPage) === 'overview' && n.count('App', 'minimizeApp') === 0);
      await back(); chk('หน้าแรก → ย่อแอป (ไม่ปิดทิ้ง)', n.count('App', 'minimizeApp') === 1);
      clean(a, 'รอบนี้');
    },
    async 'PDF · แถบสถานะ · กลับมาที่แอป'(){
      const n = T.newPhone('android'), a = await ready(n), p = a.p;
      await p.evaluate(() => generateMonthlyPDF()); await p.waitForTimeout(300); chk('Export PDF: เปิดหน้าพิมพ์ของ Android (ไม่ซ้อนแผ่นแชร์)', n.pdfs.length === 1 && !n.shared.length);
      const style = () => n.log.filter(x => x[0] === 'SystemBars').at(-1)[2][0].style; await p.evaluate(() => { while(document.documentElement.getAttribute('data-theme') !== 'light') cycleTheme(); }); await p.waitForTimeout(100); const l = style();
      await p.evaluate(() => { while(document.documentElement.getAttribute('data-theme') === 'light') cycleTheme(); }); await p.waitForTimeout(100); chk('สีตัวอักษรบนแถบสถานะตามธีม', l === 'LIGHT' && style() === 'DARK', [l, style()]);
      const k = a.s.log.length; a.s.store.App_State && a.s.store.App_State.v.forEach(r => { if(r[0] === 'rev') r[1] = 'other-device'; }); await p.evaluate(() => { _st.pollAt = 0; window.__fire('App', 'resume'); }); await p.waitForTimeout(900);
      chk('สลับกลับมาที่แอป: เช็คข้อมูลใหม่ทันที', a.s.log.length > k, a.s.log.length - k);
      clean(a, 'รอบนี้');
    },
  };

  try{
    const jobs = Object.entries({ ios, android }[only]), pick = process.argv[3] || '', shard = pick.match(/^(\d+)\/(\d+)$/);
    for(const [i, [t, fn]] of jobs.entries()) if(shard ? i % +shard[2] === shard[1] - 1 : t.includes(pick)){ const t0 = Date.now(); await sec(t, fn); console.log(`  (${((Date.now() - t0) / 1000).toFixed(1)} วิ)`); }
  }finally{ await browser.close(); web.close(); }
  T.finish();
})();
