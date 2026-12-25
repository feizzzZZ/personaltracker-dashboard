/* v92 — เทสต์หน้าจอ: เปิดแอปจริงใน Chromium กับ Google Sheets จำลอง (เก็บในหน่วยความจำ) แล้วกรอกฟอร์มเหมือนผู้ใช้
 *
 *   node tests/ui/test_ui_smoke.cjs [--out <โฟลเดอร์ภาพหน้าจอ>]
 *
 * ต้องมี Playwright + Chromium (CI: .github/workflows/tests.yml ติดตั้งให้) · ชีตจำลองอยู่ใน lib.cjs · สองเครื่องพร้อมกัน → test_two_devices.cjs
 *
 * แต่ละข้อมาจากบั๊กที่เคยเจอจริง (v85–v91) หรือสิ่งที่ v92 เพิ่ม: บันทึกลงช่องถูกต้อง · เตือนรายการซ้ำ · ต่ออายุ session
 * ระหว่างกรอก · sync หลังบันทึกไม่ดึงข้อมูลตลาด · ยอดจริงเก่าเกิน 45 วัน · ช่องวันที่ไม่ทับกันบน iPhone · ทุกหน้าเปิดได้ไม่มี error
 */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const T = require('./lib.cjs'), { chk, isoAgo, txr } = T;

const OUT = (() => { const i = process.argv.indexOf('--out'); return i > 0 ? process.argv[i + 1] : null; })();
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const DUP_DATE = isoAgo(2);
const sheets = T.createSheets(T.makeStore([
  txr(isoAgo(40), 'Income', 'Salary', 'Company', { 0: 50000 }),                    // แถว 26
  txr(isoAgo(35), 'Expense', 'Food', 'Lunch', { 2: -250 }),                        // 27
  txr(isoAgo(30), 'Debt', 'Clear Debt Card C', 'Card C', { 0: -1000, 2: 1000 }),   // 28
  txr(isoAgo(20), 'Transfer', 'Top up', 'Wallet D', { 0: -500, 3: 500 }),          // 29
  txr(DUP_DATE, 'Expense', 'Food', 'Coffee', { 0: -120 }),                         // 30
])), { store, log } = sheets;

(async () => {
  const web = await T.startServer(), { served } = web, browser = await chromium.launch();
  const shot = async (p, n) => { if (OUT) await p.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {}); };
  try {
    const { p, errs, warns, close } = await T.openDevice(browser, web, sheets, 'web');
    const val = id => p.$eval('#' + id, e => e.value);
    const { txt, isOpen, closed: waitClosed } = p;
    const closeAll = () => p.evaluate(() => { document.querySelectorAll('.gs-modal-overlay.show').forEach(m => m.classList.remove('show')); try { txCloseForm(); atCloseForm(); } catch (e) {} });
    const since = n => log.slice(n);

    console.log('\n═══ เปิดแอป + sync ครั้งแรก ═══');
    const b = await p.evaluate(() => ({ shared: window.SHARED_BUILD, expected: EXPECTED_SHARED_BUILD, tx: txRows.length, assets: assets.length, banks: bankBals.length }));
    chk(`shared.js (${b.shared}) ตรงกับ index.html (${b.expected})`, b.shared && b.shared === b.expected, b);
    chk('อ่านรายการ 5 แถว · ถือหุ้น 1 ตัว · 4 บัญชี', b.tx === 5 && b.assets === 1 && b.banks === 4, b);
    const first = log.filter(x => x.kind === 'batchGet'), rg = first.map(x => x.ranges.map(r => r.split('!')[0]));
    chk('sync ครั้งแรกอ่านทุกแท็บที่มีในคำขอเดียว (ไม่ขอแท็บที่ไม่มี)', first.length === 1 && rg[0].length === 6 && rg[0].includes('Reconcile') && !rg[0].includes('Debts'), rg);
    chk('sync ครั้งแรกดึง market-data.json', served.some(u => /data\/market-data\.json$/.test(u)));

    console.log('\n═══ ทุกหน้าเปิดได้ ไม่มี error ═══');
    const pages = await p.evaluate(() => Object.keys(pageRenderFns));
    for (const pg of pages) { await p.evaluate(x => switchPage(x), pg); await p.waitForTimeout(120); }
    chk(`${pages.length} หน้า · ไม่มี page error`, errs.length === 0, errs);
    chk('ไม่มีคำเตือน render ([div] [Page] [guard] …)', warns.length === 0, warns);
    await p.evaluate(() => switchPage('accounts')); await p.waitForTimeout(300);

    console.log('\n═══ ยอดจริงเก่ากว่า 45 วัน ═══');
    const cardC = await p.$$eval('#acc-bank-grid .bank-card', a => (a.find(c => /Card C/.test(c.innerText)) || {}).innerText || '');
    chk('การ์ด Card C บอกว่ายอดจริงเก่า 80 วัน', /⏳/.test(cardC) && /80/.test(cardC), cardC);
    const bankA = await p.$$eval('#acc-bank-grid .bank-card', a => (a.find(c => /Bank A/.test(c.innerText)) || {}).innerText || '');
    chk('การ์ด Bank A (ยอดจริง 3 วัน) ไม่มีคำเตือนเก่า · มี ✓', !/⏳/.test(bankA) && /✓/.test(bankA), bankA);
    await p.evaluate(() => switchPage('overview')); await p.waitForTimeout(300);
    const ov = await p.$eval('#ov-action', e => e.textContent.replace(/\s+/g, ' '));   // เรื่องที่ 4+ ซ่อนไว้ใต้ "ดูอีก" — ใช้ textContent
    chk('หน้าภาพรวม "ต้องลงมือ" บอกยอดจริงเก่ากว่า 45 วัน', /เก่ากว่า 45 วัน/.test(ov), ov.slice(0, 300));
    await shot(p, 'overview');

    console.log('\n═══ ปุ่ม + ═══');
    await p.evaluate(() => fabRender());
    const fab = await p.$$eval('#fab-menu .fab-opt', a => a.map(x => x.dataset.k + (x.disabled ? '(off)' : '')));
    chk('13 รายการ เปิดได้ทุกอัน', fab.length === 13 && !fab.some(k => /off/.test(k)), fab);

    console.log('\n═══ บันทึกรายรับ: ช่องและเครื่องหมายถูก · sync หลังบันทึกไม่ดึงข้อมูลตลาด ═══');
    await p.evaluate(() => gsSync({ light: true, quiet: true })); await p.synced();      // แท็บ App_State เพิ่งถูกสร้างตอนเปิดครั้งแรก → รอบนี้แอปรู้จักแท็บแล้ว รอบต่อไปอ่านคำขอเดียว
    let n0 = log.length, s0 = served.length;
    await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(200);
    await p.selectOption('#tx-f-type', 'Income'); await p.selectOption('#tx-f-acct', '6'); await p.fill('#tx-f-cat', 'Bonus'); await p.fill('#tx-f-amt', '1234.5');
    await p.click('#tx-f-save'); const closed = await waitClosed('tx-modal');
    const w1 = since(n0).filter(x => x.kind === 'write');
    chk('ฟอร์มปิด + ข้อความ "บันทึกลงชีตแล้ว"', closed && /บันทึก/.test(await txt('#saved-toast')), await txt('#tx-f-status'));
    chk('เขียนแถว 31: Income · Bonus · Bank A +1234.5', w1.length === 1 && JSON.stringify(w1[0].data).includes('"Transaction!D31","Income"')
      && JSON.stringify(w1[0].data).includes('"Transaction!G31",1234.5'), w1.map(x => x.data));
    const after = log.slice(log.lastIndexOf(w1[0])).filter(x => x.kind === 'batchGet');
    chk('sync หลังบันทึกอ่านชีตคำขอเดียว', after.length === 1, after.length);
    chk('sync หลังบันทึกไม่ดึง market-data.json ซ้ำ', !served.slice(s0).some(u => /market-data\.json/.test(u)), served.slice(s0));
    chk('รายการใหม่เข้าแอปแล้ว (6 แถว)', await p.evaluate(() => txRows.length) === 6);

    console.log('\n═══ เตือนรายการซ้ำ ═══');
    n0 = log.length;
    await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(200);
    await p.fill('#tx-f-date', DUP_DATE);
    await p.selectOption('#tx-f-type', 'Expense'); await p.selectOption('#tx-f-acct', '6'); await p.fill('#tx-f-cat', 'Food'); await p.fill('#tx-f-amt', '120');
    await p.click('#tx-f-save'); await p.waitForTimeout(300);
    const dupMsg = await txt('#tx-f-status');
    chk('กดครั้งแรก: เตือน "มีรายการนี้ในชีตแล้ว (แถว 30 …)" ไม่เขียน', /แถว 30/.test(dupMsg) && await isOpen('tx-modal') && !since(n0).some(x => x.kind === 'write'), dupMsg);
    await shot(p, 'dup-warning');
    await p.click('#tx-f-save'); await waitClosed('tx-modal');
    chk('กดอีกครั้ง = ยืนยัน → เขียนลงชีต', since(n0).filter(x => x.kind === 'write').length === 1);
    n0 = log.length;
    await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(200);
    await p.fill('#tx-f-date', DUP_DATE);
    await p.selectOption('#tx-f-type', 'Expense'); await p.selectOption('#tx-f-acct', '6'); await p.fill('#tx-f-cat', 'Food'); await p.fill('#tx-f-amt', '121');
    await p.click('#tx-f-save'); await waitClosed('tx-modal');
    chk('ยอดต่างกัน → ไม่เตือน บันทึกเลย', since(n0).filter(x => x.kind === 'write').length === 1);

    console.log('\n═══ โอน · จ่ายบัตร ═══');
    await p.evaluate(() => fabPick('xfer')); await p.waitForTimeout(200);
    const xf = { from: await val('tx-f-acct'), to: await val('tx-f-acct2') };
    chk('โอน: บัญชีปลายทางเริ่มต้นไม่ใช่บัญชีเดียวกับต้นทาง', xf.from !== xf.to, xf);
    await closeAll();
    n0 = log.length;
    await p.evaluate(() => fabPick('card')); await p.waitForTimeout(200);
    await p.fill('#tx-f-amt', '300'); await p.selectOption('#tx-f-acct', '6');
    await p.selectOption('#tx-f-acct2', '8');
    await p.click('#tx-f-save'); await waitClosed('tx-modal');
    const wc = JSON.stringify(since(n0).filter(x => x.kind === 'write').map(x => x.data));
    chk('จ่ายบัตร: Bank A −300 และ Card C +300 ในแถวเดียว', /"Transaction!G\d+",-300/.test(wc) && /"Transaction!I\d+",300/.test(wc), wc);

    console.log('\n═══ Session หมดอายุระหว่างกรอก ═══');
    // ต่ออายุเงียบสำเร็จ → บันทึกต่อได้เลย ไม่ต้องปิดฟอร์ม
    await p.evaluate(() => { gsTokenExpiry = Date.now() + 30e3;   // เหลือ 30 วินาที (< 3 นาที) = ต้องต่ออายุก่อนเขียน
      gsTokenClient = { requestAccessToken() { setTimeout(() => gsTokenCallback({ access_token: 'tok2', expires_in: 3600 }), 50); } }; });
    n0 = log.length;
    await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(200);
    await p.selectOption('#tx-f-type', 'Income'); await p.fill('#tx-f-cat', 'Refund'); await p.fill('#tx-f-amt', '77');
    await p.click('#tx-f-save'); await waitClosed('tx-modal');
    const w2 = since(n0).filter(x => x.kind === 'write');
    chk('token ใกล้หมด → ต่ออายุเงียบ แล้วเขียนด้วย token ใหม่', w2.length === 1 && w2[0].auth === 'tok2', { auth: w2.map(x => x.auth), msg: await txt('#tx-f-status') });
    // ต่ออายุเงียบไม่ได้ → แถบเข้าสู่ระบบ · ฟอร์มยังเปิด ค่าที่กรอกยังอยู่ · เข้าระบบแล้วกดบันทึกซ้ำได้
    await p.evaluate(() => { gsTokenExpiry = 0; gsTokenClient = { requestAccessToken() { throw new Error('popup blocked'); } }; });
    n0 = log.length;
    await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(200);
    await p.selectOption('#tx-f-type', 'Expense'); await p.fill('#tx-f-cat', 'Taxi'); await p.fill('#tx-f-amt', '88');
    await p.click('#tx-f-save'); await p.waitForTimeout(400);
    const st = { msg: await txt('#tx-f-status'), bar: await p.$eval('#reauth-bar', e => e.classList.contains('show')).catch(() => false), open: await isOpen('tx-modal'), amt: await val('tx-f-amt') };
    chk('ต่ออายุไม่ได้: แถบ "เข้าสู่ระบบ Google" · ฟอร์มยังเปิด · ยอดที่กรอกยังอยู่ · ไม่เขียน', st.bar && st.open && st.amt === '88' && /🔑/.test(st.msg)
      && !since(n0).some(x => x.kind === 'write'), st);
    await shot(p, 'reauth');
    await p.evaluate(() => { gsTokenClient = { requestAccessToken() { setTimeout(() => gsTokenCallback({ access_token: 'tok2', expires_in: 3600 }), 50); } }; });
    await p.click('#reauth-bar button'); await p.waitForTimeout(1200);
    chk('กดเข้าสู่ระบบ → แถบบอก "กดบันทึกอีกครั้ง" · ฟอร์มยังเปิดพร้อมค่าเดิม', /บันทึกอีกครั้ง/.test(await txt('#reauth-bar')) && await isOpen('tx-modal') && await val('tx-f-amt') === '88');
    n0 = log.length;
    await p.click('#tx-f-save'); await waitClosed('tx-modal');
    chk('กดบันทึกอีกครั้ง → เขียนลงชีต', since(n0).filter(x => x.kind === 'write').length === 1);

    console.log('\n═══ ฟอร์มลงทุน ═══');
    await p.evaluate(() => fabPick('at')); await p.waitForTimeout(300);
    await p.fill('#at-f-ticker', 'ZZTEST'); await p.dispatchEvent('#at-f-ticker', 'input'); await p.waitForTimeout(100);
    const a1 = { asset: await val('at-f-asset'), platform: await val('at-f-platform') };
    await p.fill('#at-f-ticker', 'ZZNEW'); await p.dispatchEvent('#at-f-ticker', 'input'); await p.waitForTimeout(100);
    const a2 = { asset: await val('at-f-asset'), platform: await val('at-f-platform') };
    chk('เปลี่ยน ticker → ค่าที่ฟอร์มเติมเองของตัวเดิมไม่ค้าง', a1.platform === 'Broker X' && a2.platform === '', { a1, a2 });
    await p.fill('#at-f-ticker', 'ZZTEST'); await p.dispatchEvent('#at-f-ticker', 'input');
    await p.selectOption('#at-f-type', 'Buy'); await p.fill('#at-f-date', store.Asset_Tracker.v[1][0]); await p.fill('#at-f-qty', '100'); await p.fill('#at-f-price', '20'); await p.dispatchEvent('#at-f-price', 'input');
    n0 = log.length;
    await p.click('#at-f-save'); await p.waitForTimeout(400);
    chk('ซื้อซ้ำกับแถว 2 (วัน · จำนวน · ราคาเดียวกัน) → เตือนก่อน', /แถว 2/.test(await txt('#at-f-status')) && !since(n0).some(x => x.kind === 'write' || x.kind === 'append'), await txt('#at-f-status'));
    await p.fill('#at-f-qty', '10'); await p.dispatchEvent('#at-f-qty', 'input');
    await p.click('#at-f-save'); await waitClosed('at-modal');
    const wa = since(n0).filter(x => x.kind === 'write');
    chk('จำนวนต่าง → เขียนแถวใหม่ใน Asset_Tracker', wa.length === 1 && JSON.stringify(wa[0].data).includes('Asset_Tracker!C3'), wa.map(x => x.data));
    const cf = since(n0).filter(x => x.kind === 'copyFormula');
    chk('คอลัมน์สูตร (D Name) คัดลอกจากแถว 2 → แถว 3 · ไม่เขียนทับ', cf.length === 1 && cf[0].tab === 'Asset_Tracker' && cf[0].col === 3 && cf[0].from === 2 && cf[0].to === 3
      && !JSON.stringify(wa[0].data).includes('Asset_Tracker!D3'), { cf, w: wa.map(x => x.data) });

    console.log('\n═══ ยอดจริงจากธนาคาร ═══');
    await p.evaluate(() => fabPick('rc')); await p.waitForTimeout(300);
    const oldLbl = await p.$eval('#rc-body .rc-row[data-n="Card C"] small', e => ({ t: e.textContent, old: e.classList.contains('rc-old') }));
    chk('แถว Card C บอกว่าจดล่าสุดเก่า 80 วัน', oldLbl.old && /80/.test(oldLbl.t), oldLbl);
    n0 = log.length;
    await p.fill('#rc-body .rc-row[data-n="Card C"] .rc-in', '800');
    await p.click('#rc-save'); await waitClosed('rc-modal');
    const ra = since(n0).filter(x => x.kind === 'append');
    chk('บัตรกรอกยอดค้าง 800 → เก็บ −800', ra.length === 1 && ra[0].tab === 'Reconcile' && ra[0].values[0][2] === -800, ra);
    await p.evaluate(() => switchPage('accounts')); await p.waitForTimeout(300);
    const cardC2 = await p.$$eval('#acc-bank-grid .bank-card', a => (a.find(c => /Card C/.test(c.innerText)) || {}).innerText || '');
    chk('จดใหม่แล้ว → การ์ด Card C ไม่ขึ้นว่าเก่าอีก', !/⏳/.test(cardC2), cardC2);

    console.log('\n═══ ปันผล = จำนวนหุ้น × ปันผลต่อหุ้น ═══');
    await p.evaluate(() => fabPick('at')); await p.waitForTimeout(300);
    await p.selectOption('#at-f-type', 'Dividend Payout');
    await p.fill('#at-f-ticker', 'ZZTEST'); await p.dispatchEvent('#at-f-ticker', 'input'); await p.waitForTimeout(100);
    const dv = { lq: await txt('#at-l-qty'), lp: await txt('#at-l-price'), qty: await val('at-f-qty'), held: await p.evaluate(() => (assets.find(a => a.ticker === 'ZZTEST') || {}).qty) };
    chk('ป้าย "จำนวนหุ้นที่ได้ปันผล" / "ปันผลต่อหุ้น" · เติมจำนวนหุ้นที่ถือให้', /จำนวนหุ้น/.test(dv.lq) && /ปันผลต่อหุ้น/.test(dv.lp) && +dv.qty === dv.held && dv.held > 0, dv);
    n0 = log.length;
    await p.click('#at-f-save'); await p.waitForTimeout(300);
    chk('ไม่ใส่ปันผลต่อหุ้น → บอกให้ใส่ ไม่เขียน', /ปันผลต่อหุ้น/.test(await txt('#at-f-status')) && !since(n0).some(x => x.kind === 'write'), await txt('#at-f-status'));
    await p.fill('#at-f-price', '0.5'); await p.dispatchEvent('#at-f-price', 'input'); await p.waitForTimeout(100);
    const dcalc = await txt('#at-f-calc');
    chk('คำนวณ "110 หุ้น × ปันผลหุ้นละ 0.5 = ฿55.00"', /110 หุ้น × ปันผลหุ้นละ 0\.5/.test(dcalc) && /฿55\.00/.test(dcalc), dcalc);
    await p.click('#at-f-save'); await waitClosed('at-modal');
    const wd = JSON.stringify(since(n0).filter(x => x.kind === 'write').map(x => x.data));
    chk('เขียน Dividend Payout · จำนวน 110 · ราคา 0.5 · ยอด 55', /"Dividend Payout"/.test(wd) && /"Asset_Tracker!I\d+",110\b/.test(wd) && /"Asset_Tracker!J\d+",0\.5/.test(wd) && /"Asset_Tracker!L\d+","?55(\.00)?"?/.test(wd), wd);
    await p.evaluate(() => fabPick('at')); await p.waitForTimeout(200);
    await p.selectOption('#at-f-type', 'Dividend Payout'); await p.fill('#at-f-ticker', 'ZZTEST'); await p.dispatchEvent('#at-f-ticker', 'input');
    await p.selectOption('#at-f-type', 'Buy'); await p.dispatchEvent('#at-f-type', 'input'); await p.waitForTimeout(100);
    chk('เปลี่ยนจากปันผลเป็นซื้อ → จำนวนที่เติมให้ถูกล้าง · ป้ายกลับเป็น "จำนวน"', await val('at-f-qty') === '' && (await txt('#at-l-qty')) === 'จำนวน');
    await closeAll();

    console.log('\n═══ ฟอร์มเป้าหมาย (ไทย / อังกฤษ) ═══');
    await p.evaluate(() => fabPick('goal')); await p.waitForTimeout(400);
    const gl = await p.$$eval('#goal-form .gf-lbl', a => a.map(e => e.textContent.trim()));
    chk('ป้ายเป็นภาษาไทย', gl.includes('ชื่อเป้าหมาย') && gl.includes('ยอดเป้าหมาย (฿)') && !gl.some(t => /^[A-Za-z ()%฿]+$/.test(t)), gl);
    await p.evaluate(() => I18N.setLang('en')); await p.waitForTimeout(300);
    const ge = await p.$$eval('#goal-form .gf-lbl, #goal-form button', a => a.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    chk('สลับเป็นอังกฤษ → Goal name · Target amount · Save goal', ge.includes('Goal name') && ge.includes('Target amount (฿)') && ge.some(t => t === 'Save goal'), ge);
    await p.evaluate(() => I18N.setLang('th')); await p.waitForTimeout(200);
    await p.fill('#gf-name', 'Emergency'); await p.fill('#gf-target', '50000'); await p.click('#goal-form .gf-submit'); await p.waitForTimeout(200);
    chk('บันทึกเป้าหมายได้', await p.evaluate(() => JSON.parse(localStorage.getItem(GOALS_KEY) || '[]').some(g => g.name === 'Emergency' && g.target === 50000)));

    console.log('\n═══ แก้ · ลบ รายการ (เส้นทางเขียนชีตที่เหลือ) ═══');
    n0 = log.length;
    await p.evaluate(() => txOpenForm(27)); await p.waitForTimeout(200);
    await p.fill('#tx-f-amt', '260'); await p.click('#tx-f-save'); await waitClosed('tx-modal');
    const we = JSON.stringify(since(n0).filter(x => x.kind === 'write').map(x => x.data));
    chk('แก้แถว 27: Card C −260 · ล้างคอลัมน์บัญชีอื่น', /"Transaction!I27",-260/.test(we) && /"Transaction!G27",""/.test(we), we);
    // Sheets แปลง "7-11" เป็นวันที่ → เดิมแอปแสดง 46214 · plain = คอลัมน์ที่ตั้งเป็น "ข้อความธรรมดา" (เก็บ ' ที่ใส่กันแปลงไว้ด้วย)
    const texts = [];
    for (const [det, plain] of [['7-11', []], ['5 Dec', []], ['50%', [5]], ['หมูปิ้ง 10 ไม้', []], ['7-11', []]]) {
      store.Transaction.plain = plain; await p.evaluate(() => txOpenForm(27)); await p.waitForTimeout(150);
      await p.fill('#tx-f-detail', det); await p.click('#tx-f-save'); await waitClosed('tx-modal'); await p.synced();
      texts.push([det, store.Transaction.v[26][5], await p.evaluate(() => txRows.find(r => r.sheetRow === 27).details)]);
    }
    chk('รายละเอียดอย่าง "7-11" · "5 Dec" · "50%" เก็บและแสดงตามที่พิมพ์', texts.every(x => x[0] === x[1] && x[0] === x[2]), texts);
    n0 = log.length; p._acceptConfirm = 1;
    await p.evaluate(() => txOpenForm(29)); await p.waitForTimeout(200);
    await p.click('#tx-f-del'); await waitClosed('tx-modal');
    chk('ลบแถว 29 ของ Transaction', since(n0).some(x => x.kind === 'deleteRow' && x.tab === 'Transaction') && !store.Transaction.v.some(r => r && r[5] === 'Wallet D' && r[3] === 'Transfer'));
    n0 = log.length; p._acceptConfirm = 1;
    const atRow = await p.evaluate(() => (tracker.find(r => r.txType === 'Dividend Payout') || {}).sheetRow);
    await p.evaluate(r => atOpenForm(r), atRow); await p.waitForTimeout(200);
    await p.click('#at-f-del'); await waitClosed('at-modal');
    chk('ลบรายการปันผลใน Asset_Tracker', since(n0).some(x => x.kind === 'deleteRow' && x.tab === 'Asset_Tracker') && !store.Asset_Tracker.v.some(r => r && r[1] === 'Dividend Payout'));

    console.log('\n═══ รายการราคา · หนี้ · เอกสาร ═══');
    n0 = log.length;
    await p.evaluate(() => fabPick('feed')); await p.waitForSelector('#srf-f-0', { timeout: 5000 });
    await p.fill('#srf-f-0', 'zzfeed'); await p.fill('#srf-f-1', 'Feed Co'); await p.click('#srf-save'); await waitClosed('srf-modal');
    const fa = since(n0).filter(x => x.kind === 'write' || x.kind === 'append');
    chk('เพิ่ม ticker ในรายการราคา (ตัวพิมพ์ใหญ่)', store.Asset_Live_Price_Feed.v.some(r => r && r[0] === 'ZZFEED'), fa);
    const cf2 = since(n0).filter(x => x.kind === 'copyFormula');
    chk('รายการราคา: สูตรราคา (คอลัมน์ C) คัดลอกลงแถวใหม่', cf2.length === 1 && cf2[0].tab === 'Asset_Live_Price_Feed' && cf2[0].col === 2 && cf2[0].to === 4, cf2);
    await p.evaluate(() => fabPick('pol')); await p.waitForSelector('#srf-f-1', { timeout: 5000 });   // กรมธรรม์: หัวตารางแถว 2 · ลบได้
    await p.fill('#srf-f-1', 'POL-002'); await p.fill('#srf-f-2', 'Insurer Y'); await p.click('#srf-save'); await waitClosed('srf-modal');
    chk('เพิ่มกรมธรรม์ใต้หัวตารางแถว 2', store.Insurance_Policies.v.some(r => r && r[1] === 'POL-002'), store.Insurance_Policies.v.slice(-2));
    n0 = log.length; p._acceptConfirm = 1;
    await p.evaluate(() => srfOpen('pol', { match: { Policy_ID: 'POL-002' } })); await p.waitForSelector('#srf-del:not([hidden])', { timeout: 5000 });
    await p.click('#srf-del'); await waitClosed('srf-modal');
    chk('ลบกรมธรรม์ (ลบทั้งแถว)', since(n0).some(x => x.kind === 'deleteRow' && x.tab === 'Insurance_Policies') && !store.Insurance_Policies.v.some(r => r && r[1] === 'POL-002'));
    n0 = log.length;
    await p.evaluate(() => fabPick('debt')); await p.waitForTimeout(300);
    await p.fill('#dbf-name', 'Test loan'); await p.fill('#dbf-inst', '1000'); await p.fill('#dbf-term', '12'); await p.click('#dbf-save'); await waitClosed('dbf-modal');
    chk('เพิ่มหนี้ → สร้างแท็บ Debts + เพิ่มแถว', !!store.Debts && store.Debts.v.some(r => r && r.includes('Test loan')), since(n0).map(x => x.kind + ':' + (x.tab || '')));
    n0 = log.length;
    await p.evaluate(() => fabPick('doc')); await p.waitForTimeout(300);
    await p.fill('#doc-f-title', 'Tax 2025'); await p.click('#doc-f-save'); await waitClosed('doc-modal');
    chk('เพิ่มเอกสาร → สร้างแท็บ Documents + เพิ่มแถว', !!store.Documents && store.Documents.v.some(r => r && r.includes('Tax 2025')), since(n0).map(x => x.kind + ':' + (x.tab || '')));

    chk('ไม่มีคำขอที่ชีตปฏิเสธ (401/400)', !log.some(x => /unauth|http/.test(x.kind)), log.filter(x => /unauth|http/.test(x.kind)));
    chk('ทั้งรอบไม่มี page error / dialog', errs.length === 0, errs);
    chk('ทั้งรอบไม่มีคำเตือน render', warns.length === 0, warns);

    // เครื่องช้า: ผู้ใช้แตะช่องอื่นไปก่อนที่ฟอร์มจะโฟกัสช่องแรกให้ → ต้องไม่เด้งกลับ (ที่พิมพ์จะลงผิดช่อง)
    const foc = await p.evaluate(async () => { const out = {}, wait = () => new Promise(r => setTimeout(r, 150)), id = () => document.activeElement.id;
      for (const [k, first, other] of [['tx', 'tx-f-amt', 'tx-f-detail'], ['at', 'at-f-ticker', 'at-f-qty'], ['debt', 'dbf-name', 'dbf-inst'], ['doc', 'doc-f-cat', 'doc-f-title']]) {
        fabPick(k); await wait(); const a = id(); document.activeElement.blur(); document.querySelectorAll('.gs-modal-overlay.show').forEach(m => m.classList.remove('show'));
        fabPick(k); $(other).focus(); await wait(); const b = id(); document.querySelectorAll('.gs-modal-overlay.show').forEach(m => m.classList.remove('show'));
        if (a !== first || b !== other) out[k] = [a, b]; }
      try { txCloseForm(); atCloseForm(); dbfClose(); } catch (e) {} return out; });
    chk('เปิดฟอร์มแล้วโฟกัสช่องแรก · ถ้าแตะช่องอื่นไปแล้วไม่ดึงกลับ', !Object.keys(foc).length, foc);

    console.log('\n═══ รายงาน PDF ═══');
    const rpt = await p.evaluate(() => { let h = ''; const open = window.open; window.open = () => ({ document: { write: x => { h += x; }, close() {} } });
      const r = txRows.find(x => x.type === 'Expense'), c = r.category; r.category = 'Food <b>&'; curMonthIdx = availableMonths.indexOf(r.month);
      try { generateMonthlyPDF(); } finally { window.open = open; r.category = c; } return h; });
    chk('รายงานเดือนสร้างได้ · ชื่อหมวดที่มี < & แสดงตามที่พิมพ์', /Monthly Report — /.test(rpt) && rpt.includes('Food &lt;b&gt;&amp;') && !rpt.includes('Food <b>&'), rpt.slice(0, 200));
    chk('พิมพ์ด้วยสีจริง (ไม่งั้น iPhone ปรับตัวอักษรสีเทาจางจนอ่านไม่ออก)', /[^-]print-color-adjust:exact/.test(rpt) && /-webkit-print-color-adjust:exact/.test(rpt));
    const paper = await browser.newPage(); await paper.setContent(rpt.replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g, ''));
    const bars = await paper.$$eval('.cat-bar', l => l.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })); await paper.close();
    chk('แถบสัดส่วนรายหมวดในรายงานมีสี (หมวดแรกเต็มแถบ)', bars.length > 0 && bars[0][0] === 120 && bars.every(b => b[1] === 6), bars);

    console.log('\n═══ ออกจากระบบ ═══');
    // หน้าเพิ่งวาดเสร็จ = มีรอบเก็บข้อมูลลงเครื่องรออยู่ → ต้องไม่ถูกเขียนกลับตอนหน้ารีโหลด
    p._acceptConfirm = 1; await Promise.all([p.waitForEvent('load'), p.evaluate(() => { saveDataCacheSoon(); authSignOut(); })]); await p.waitForTimeout(600);
    const left = await p.evaluate(() => Object.entries(localStorage).filter(([k, v]) => k !== 'finOS_fund' && /Coffee|ZZTEST|tok/.test(v)).map(x => x[0]));   // finOS_fund = งบบริษัทจากไฟล์ใน repo
    chk('ออกจากระบบ: ไม่มีรายการเงิน/พอร์ต/token ค้างในเครื่อง · กลับไปหน้าเข้าสู่ระบบ', !left.length && await p.evaluate(() => document.getElementById('app').style.display) !== 'flex', left);
    await close();

    console.log('\n═══ iPhone: ช่องวันที่ไม่ทับช่องข้าง ๆ · ไม่มีอะไรมุดใต้แถบสถานะ ═══');
    const mob = await T.openDevice(browser, web, sheets, 'phone', { ctx: Object.assign({}, T.PHONE, { viewport: { width: 375, height: 812 } }) });
    // iOS ให้ input วันที่กว้างอย่างน้อยเท่าข้อความ ("12 Nov BE 2569") และไม่สน width:100% — Chromium ไม่ทำแบบนั้น จึงจำลองด้วย min-width
    await mob.p.addStyleTag({ content: 'input[type="date"]{min-width:236px}' });
    // แถบสถานะ (นาฬิกา · แบตเตอรี่) 59px และแถบล่าง 34px ของ iPhone — Chromium ไม่มี จึงแทนค่าใน CSS
    const BAR = 59, HOME = 34;
    const notch = q => q.evaluate(([t, b]) => document.querySelectorAll('style').forEach(s => { if (/safe-area/.test(s.textContent))
      s.textContent = s.textContent.replace(/env\(safe-area-inset-top(,0px)?\)/g, t + 'px').replace(/env\(safe-area-inset-bottom(,0px)?\)/g, b + 'px'); }), [BAR, HOME]);
    await notch(mob.p);
    for (const k of ['tx', 'card', 'xfer', 'rc', 'at', 'feed', 'rule', 'debt', 'pol', 'cov', 'doc', 'docimp']) {
      await mob.p.evaluate(x => fabPick(x), k); await mob.p.waitForSelector('.gs-modal-overlay.show .gs-modal', { timeout: 5000 }).catch(() => {}); await mob.p.waitForTimeout(250);
      const f = await mob.p.evaluate(() => { const m = document.querySelector('.gs-modal-overlay.show .gs-modal'); if (!m) return null;
        const at = e => e.getBoundingClientRect(), x = at(m.querySelector('.gs-modal-close')), t = at(m.querySelector('.gs-modal-title') || m);
        m.scrollTop = 1e6; const b = Math.max(...[...m.querySelectorAll('button')].filter(e => e.offsetParent).map(e => at(e).bottom)); m.scrollTop = 0;
        return { top: Math.min(x.top, t.top), bottom: b, wide: m.scrollWidth - m.clientWidth, h: innerHeight }; });
      chk(`+ ${k}: หัวฟอร์มกับ ✕ อยู่ใต้แถบสถานะ · เลื่อนถึงปุ่มล่างสุด`, !!f && f.top >= BAR && f.bottom <= f.h - HOME && f.wide <= 1, f);
      await mob.p.evaluate(() => document.querySelectorAll('.gs-modal-overlay.show').forEach(x => x.classList.remove('show')));
    }
    await mob.p.evaluate(() => { try { txCloseForm(); atCloseForm(); dbfClose(); } catch (e) {} switchPage('overview'); });
    for (const [k, modal] of [['tx', 'tx-modal'], ['at', 'at-modal'], ['debt', 'dbf-modal']]) {
      await mob.p.evaluate(x => fabPick(x), k); await mob.p.waitForTimeout(300);
      const o = await mob.p.evaluate(id => {
        const box = document.querySelector('#' + id + ' .gs-modal, #' + id + ' > div');
        const ins = [...document.querySelectorAll('#' + id + ' input, #' + id + ' select')].filter(e => e.offsetParent && e.type !== 'hidden' && e.type !== 'checkbox');
        const R = ins.map(e => ({ id: e.id, r: e.getBoundingClientRect() }));
        const hit = [];
        R.forEach(a => R.forEach(b => { if (a.id < b.id && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) hit.push(a.id + '×' + b.id); }));
        const wide = R.filter(a => a.r.right > window.innerWidth + 1).map(a => a.id);
        return { hit, wide, n: R.length, scroll: box ? box.scrollWidth > box.clientWidth + 1 : false };
      }, modal);
      chk(`${k}: ${o.n} ช่อง · ไม่ทับกัน · ไม่ล้นจอ`, o.n > 2 && !o.hit.length && !o.wide.length, o);
      await shot(mob.p, 'iphone-' + k);
      await mob.p.evaluate(() => { document.querySelectorAll('.gs-modal-overlay.show').forEach(x => x.classList.remove('show')); try { txCloseForm(); atCloseForm(); dbfClose(); } catch (e) {} });
    }
    chk('มือถือ: ไม่มี page error', mob.errs.length === 0, mob.errs);
    const tools = await mob.p.evaluate(() => { $('app').style.display = 'none'; const u = $('up'); u.style.display = ''; u.dataset.view = 'welcome'; return Math.min(...[...u.querySelectorAll('.auth-tools button')].map(b => b.getBoundingClientRect().top)); });
    chk('หน้าเข้าสู่ระบบ: ปุ่มภาษา/ธีมอยู่ใต้แถบสถานะ', tools >= BAR, tools);
    await shot(mob.p, 'iphone-login');
    await mob.close();
  } catch (e) { T.crash(e); } finally { await browser.close(); web.close(); }
  T.finish();
})();
