/* v94 — เทสต์ใช้เว็บกับมือถือพร้อมกัน: สองเครื่อง (Chromium คนละ context) ต่อชีตจำลองเดียวกัน
 *
 *   node tests/ui/test_two_devices.cjs
 *
 * ทุกข้อเคยพังจริงใน v93 (วัดก่อนแก้): ค่าที่ตั้งไม่ตามไปอีกเครื่อง · บันทึกพร้อมกันแล้วหายไปหนึ่งรายการ · เลขแถวเลื่อนแล้วเขียนทับรายการอื่น ·
 * sync รอบเก่าทับรอบใหม่ · เด้งไปเดือนล่าสุดเอง — และ "ไม่ได้คำตอบ" (เน็ตหลุดหลังส่ง) ที่กดซ้ำแล้วได้สองแถว
 */
const { chromium } = require('playwright');
const T = require('./lib.cjs'), { chk, isoAgo, txr } = T;

const BGT = 'finOS_budget_v1', GOAL = 'finance_os_goals_v1', DEBT = 'finOS_debtCfg';
const D70 = isoAgo(70), D5 = isoAgo(5), TODAY = isoAgo(0);
const mk = () => T.createSheets(T.makeStore([
  txr(D70, 'Income', 'Salary', 'Company', { 0: 50000 }),            // แถว 26
  txr(isoAgo(65), 'Expense', 'Food', 'Lunch', { 2: -250 }),         // 27
  txr(isoAgo(40), 'Expense', 'Travel', 'Train', { 0: -90 }),        // 28
  txr(isoAgo(35), 'Expense', 'Food', 'Dinner', { 0: -400 }),        // 29
  txr(D5, 'Expense', 'Food', 'Coffee', { 0: -120 }),                // 30
  txr(isoAgo(2), 'Expense', 'Gasoline', 'Fuel', { 0: -800 }),       // 31
]));
// แถวรายการในชีต: [{row, cat, det, a (Bank A)}]
const rows = s => s.store.Transaction.v.map((r, i) => ({ row: i + 1, cat: (r || [])[4], det: (r || [])[5], a: (r || [])[6], type: (r || [])[3] })).slice(25).filter(r => r.type);
const by = (s, det) => rows(s).filter(r => r.det === det);
const ls = (p, k) => p.evaluate(x => JSON.parse(localStorage.getItem(x) || 'null'), k);
const poll = async p => { await p.evaluate(() => statePoll()); await p.synced(); };       // เหมือนรอบ 20 วิของ gsTick แต่ไม่ต้องรอ
const fill = async (p, det, amt, cat) => {
  await p.evaluate(() => fabPick('tx')); await p.waitForTimeout(120);
  await p.selectOption('#tx-f-type', 'Expense'); await p.selectOption('#tx-f-acct', '6');
  await p.fill('#tx-f-cat', cat || 'Food'); await p.fill('#tx-f-detail', det); await p.fill('#tx-f-amt', String(amt));
};
const buy = async (p, ticker, qty) => {
  await p.evaluate(() => fabPick('at')); await p.waitForTimeout(150); await p.selectOption('#at-f-type', 'Buy'); await p.fill('#at-f-ticker', ticker); await p.dispatchEvent('#at-f-ticker', 'input');
  await p.fill('#at-f-qty', String(qty)); await p.fill('#at-f-price', '21'); await p.dispatchEvent('#at-f-price', 'input');
};
const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await T.sleep(100); } return null; };

(async () => {
  const web$ = await T.startServer(), browser = await chromium.launch();
  const open = (s, dev, o) => T.openDevice(browser, web$, s, dev, Object.assign({}, dev === 'phone' ? { ctx: T.PHONE } : {}, o));
  const sec = async (title, fn) => { console.log(`\n═══ ${title} ═══`); try { await fn(); } catch (e) { T.crash(e); } };
  try {
    await sec('ค่าที่ตั้งในแอปตามไปทุกเครื่อง', async () => {
      const s = mk(), goal = { id: 'g1', name: 'Emergency', type: 'amount', target: 50000, current: 1000, createdAt: '2026-01-05T00:00:00.000Z' };
      const web = await open(s, 'web', { ls: { [BGT]: { exp_Food: 3000 }, [GOAL]: [goal], [DEBT]: { apr: { 'Card C': 16 }, free: {}, minPct: 8, minFloor: 500 } } });
      const st = () => (s.store.App_State || { v: [] }).v;
      chk('เปิดครั้งแรก: สร้างแท็บ App_State แล้วส่งงบ · เป้าหมาย · ดอกเบี้ยของเครื่องนี้ขึ้นไป', st().some(r => r[0] === 'budget:exp_Food' && r[1] === '3000') && st().some(r => r[0] === 'goal:g1') && st().some(r => r[0] === 'debtApr:Card C'), st());
      chk('ไม่มีความลับในแท็บ (Client ID · Spreadsheet ID · token)', !/testclient00|MOCK|"tok/.test(JSON.stringify(st())));
      const ph = await open(s, 'phone');
      const got = { b: await ls(ph.p, BGT), g: await ls(ph.p, GOAL), d: await ls(ph.p, DEBT) };
      chk('มือถือที่ไม่เคยตั้งอะไร เห็นครบ', got.b && got.b.exp_Food === 3000 && got.g && got.g[0].name === 'Emergency' && got.d && got.d.apr['Card C'] === 16 && got.d.minPct === 8, got);
      // มือถือแก้งบ → เว็บที่เปิดอยู่เห็นเอง
      await ph.p.evaluate(() => bgtSave(Object.assign(bgtLoad(), { exp_Food: 3500 })));
      const sent = await until(() => st().some(r => r[0] === 'budget:exp_Food' && r[1] === '3500'), 6000);
      await poll(web.p);
      chk('มือถือแก้งบ → ถึงชีตเองภายใน 6 วิ · เว็บเห็น', sent !== null && (await ls(web.p, BGT)).exp_Food === 3500, { sent, web: await ls(web.p, BGT) });
      chk('เว็บบอกว่ามีข้อมูลใหม่จากเครื่องไหน', /มีข้อมูลใหม่จาก/.test(await web.p.txt('#saved-toast')), await web.p.txt('#saved-toast'));
      // ลบเป้าหมายบนเว็บ + มือถือเพิ่มอีกเป้าในเวลาเดียวกัน
      await web.p.evaluate(() => { goals = goals.filter(g => g.id !== 'g1'); saveGoals(); });
      await ph.p.evaluate(() => { goals.push({ id: 'g2', name: 'Car', type: 'amount', target: 9000, current: 0, createdAt: '2026-02-01T00:00:00.000Z' }); saveGoals(); });
      await T.sleep(2300); await poll(web.p); await poll(ph.p); await poll(web.p);
      const gw = (await web.p.evaluate(() => goals.map(g => g.name))).join(), gp = (await ph.p.evaluate(() => goals.map(g => g.name))).join();
      chk('เว็บลบเป้าหนึ่ง + มือถือเพิ่มอีกเป้าพร้อมกัน → สองเครื่องเหลือเป้าเดียวกัน', gw === 'Car' && gp === 'Car', { gw, gp });
      // แก้ค่าเดียวกันเป็นคนละค่า โดยเครื่องหลังยังไม่เห็นของเครื่องแรก → ถาม ไม่เดา
      const setB = (d, v) => d.p.evaluate(x => bgtSave(Object.assign(bgtLoad(), { exp_Food: x })), v), inSheet = v => until(() => st().some(r => r[0] === 'budget:exp_Food' && r[1] === String(v)), 6000);
      await setB(web, 4000); await inSheet(4000); await setB(ph, 4500);
      const asked = await until(async () => /ไม่ตรงกับอีกเครื่อง 1 รายการ/.test(await ph.p.txt('#note-bar.show')), 6000);
      chk('แก้งบเดียวกันคนละค่า → เครื่องที่ส่งทีหลังมีแถบให้เลือก · ยังไม่ทับค่าของใคร', asked !== null && (await ls(web.p, BGT)).exp_Food === 4000 && (await ls(ph.p, BGT)).exp_Food === 4500 && await inSheet(4000) !== null, { asked, st: st().slice(0, 4) });
      await ph.p.click('#note-bar button'); const body = await ph.p.txt('#st-body');
      chk('หน้าต่างเลือก: เห็นชื่อค่าและทั้งสองค่า · ยังไม่เลือกกดใช้ไม่ได้', /งบ Food/.test(body) && /4,000/.test(body) && /4,500/.test(body) && await ph.p.$eval('#st-save', b => b.disabled), body);
      await ph.p.click('#st-body .st-row .st-opt >> nth=0'); await ph.p.click('#st-save'); await inSheet(4500); await poll(web.p);
      chk('เลือก "เครื่องนี้" → อีกเครื่องได้ค่านี้ · แถบหายไป', (await ls(web.p, BGT)).exp_Food === 4500 && (await ls(ph.p, BGT)).exp_Food === 4500 && !(await ph.p.txt('#note-bar.show')), { w: await ls(web.p, BGT), p: await ls(ph.p, BGT) });
      chk('ไม่มี page error / คำเตือน', !web.errs.length && !ph.errs.length && !web.warns.length && !ph.warns.length, [web.errs, ph.errs, web.warns, ph.warns]);
      await web.close(); await ph.close();
    });

    await sec('บันทึกพร้อมกัน · เลขแถวเลื่อน · อีกเครื่องแก้หรือลบแถวเดียวกัน', async () => {
      const s = mk(), web = await open(s, 'web'), ph = await open(s, 'phone');
      // ทั้งสองเครื่องเห็นแถวว่างเดียวกัน แล้วเขียนทับกัน
      s.latency = 250; await fill(web.p, 'WEB', 111); await fill(ph.p, 'PHONE', 111);      // ต่างกันแค่รายละเอียด
      await Promise.all([web.p.click('#tx-f-save'), ph.p.click('#tx-f-save')]); await Promise.all([web.p.closed('tx-modal'), ph.p.closed('tx-modal')]);
      const lost = by(s, 'WEB').length + by(s, 'PHONE').length;
      s.latency = 0;
      const both = await until(() => by(s, 'WEB').length === 1 && by(s, 'PHONE').length === 1, 9000);
      chk(`กดบันทึกวินาทีเดียวกัน (${lost === 1 ? 'ทับกันจริงในรอบแรก' : 'ลงคนละแถวตั้งแต่แรก'}) → ได้ครบทั้งสองรายการ ไม่ซ้ำ`, both !== null, rows(s).slice(5));
      await T.sleep(400); await poll(web.p); await poll(ph.p);
      const n = await Promise.all([web, ph].map(d => d.p.evaluate(() => txRows.length)));
      chk('สองเครื่องเห็น 8 รายการเท่ากัน', n[0] === 8 && n[1] === 8, n);

      // เว็บเปิดแก้ Fuel (แถว 31) ค้างไว้ · มือถือลบแถว 28 → Fuel เลื่อนไปแถว 30
      await web.p.evaluate(() => txOpenForm(31)); await web.p.fill('#tx-f-amt', '850');
      ph.p._acceptConfirm = 1; await ph.p.evaluate(() => txOpenForm(28)); await ph.p.click('#tx-f-del'); await ph.p.closed('tx-modal');
      await web.p.click('#tx-f-save'); const ok = await web.p.closed('tx-modal');
      chk('แก้รายการหลังอีกเครื่องลบแถวข้างบน → แก้ถูกรายการ (แถว 30) ไม่ทับรายการอื่น', ok && by(s, 'Fuel').length === 1 && by(s, 'Fuel')[0].row === 30 && by(s, 'Fuel')[0].a === -850 && by(s, 'Coffee')[0].a === -120 && by(s, 'Train').length === 0 && rows(s).length === 7, rows(s));

      // แถวเดียวกันถูกแก้จากอีกเครื่องไปแล้ว
      await poll(ph.p);
      const fuel = p => p.evaluate(() => txRows.find(r => r.details === 'Fuel').sheetRow);
      await web.p.evaluate(r => txOpenForm(r), await fuel(web.p)); await web.p.fill('#tx-f-amt', '900');
      await ph.p.evaluate(r => txOpenForm(r), await fuel(ph.p)); await ph.p.fill('#tx-f-amt', '870'); await ph.p.click('#tx-f-save'); await ph.p.closed('tx-modal');
      await web.p.click('#tx-f-save'); await until(async () => /ไม่พบรายการนี้ในชีตแล้ว/.test(await web.p.txt('#tx-f-status')), 5000);
      chk('อีกเครื่องแก้รายการเดียวกันไปก่อน → ไม่เขียนทับ บอกเหตุผล ฟอร์มยังเปิด', by(s, 'Fuel')[0].a === -870 && await web.p.isOpen('tx-modal') && /ไม่พบรายการนี้ในชีตแล้ว/.test(await web.p.txt('#tx-f-status')), { a: by(s, 'Fuel'), m: await web.p.txt('#tx-f-status') });
      await web.p.evaluate(() => txCloseForm());
      // ลบรายการที่อีกเครื่องลบไปแล้ว → ห้ามลบแถวที่เลื่อนมาแทน
      await poll(web.p); const k0 = rows(s).length;
      await web.p.evaluate(r => txOpenForm(r), await web.p.evaluate(() => txRows.find(r => r.details === 'Dinner').sheetRow));
      ph.p._acceptConfirm = 1; await ph.p.evaluate(() => txOpenForm(txRows.find(r => r.details === 'Dinner').sheetRow)); await ph.p.click('#tx-f-del'); await ph.p.closed('tx-modal');
      web.p._acceptConfirm = 1; await web.p.click('#tx-f-del'); await until(async () => /ไม่พบรายการนี้ในชีตแล้ว/.test(await web.p.txt('#tx-f-status')), 5000);
      chk('ลบรายการที่อีกเครื่องลบไปแล้ว → ไม่ลบแถวอื่นแทน', rows(s).length === k0 - 1 && by(s, 'Coffee').length === 1 && /ไม่พบรายการนี้ในชีตแล้ว/.test(await web.p.txt('#tx-f-status')), rows(s));
      await web.p.evaluate(() => txCloseForm());

      // รายการลงทุน: ซื้อพร้อมกันสองเครื่อง
      const qty = () => s.store.Asset_Tracker.v.slice(1).map(r => r[8]).sort((a, b) => a - b).join();
      s.latency = 250; await buy(web.p, 'ZZTEST', 7); await buy(ph.p, 'ZZTEST', 9);
      await Promise.all([web.p.click('#at-f-save'), ph.p.click('#at-f-save')]); await Promise.all([web.p.closed('at-modal'), ph.p.closed('at-modal')]);
      s.latency = 0; await until(() => qty() === '7,9,100', 9000);
      chk('ซื้อหุ้นพร้อมกันสองเครื่อง → ได้ครบทั้งสองรายการ', qty() === '7,9,100', qty());
      chk('ไม่มี page error / คำเตือน', !web.errs.length && !ph.errs.length && !web.warns.length && !ph.warns.length, [web.errs, ph.errs, web.warns, ph.warns]);
      await web.close(); await ph.close();
    });

    // ข้อความที่ Sheets แปลงเองตอนรับ ("5 Dec" → วันที่ · "0700" → 700): รอบตรวจหลังบันทึก (4 วิ) ต้องรู้ว่ายังเป็นรายการของเรา ไม่เขียนซ้ำ — ทำไปพร้อมหัวข้อถัดไป
    const conv = (async () => {
      const s = mk(), d = await open(s, 'web'), p = d.p;
      await fill(p, '5 Dec', 12); await p.click('#tx-f-save'); await p.closed('tx-modal');
      await buy(p, '0700', 3); await p.click('#at-f-save'); await p.closed('at-modal');
      await T.sleep(5000); await p.synced();
      const r = { tx: rows(s).filter(x => x.a === -12), at: s.store.Asset_Tracker.v.filter(x => x[8] === 3), errs: d.errs.concat(d.warns), own: await p.evaluate(() => _own.length) };
      await d.close(); return r;
    })().catch(e => ({ crash: e }));

    await sec('เน็ตไม่ดี', async () => {
      const s = mk(), web = await open(s, 'web'), p = web.p, say = () => p.txt('#tx-f-status');
      const press = async re => { await p.click('#tx-f-save'); return until(async () => re.test(await say()), 8000); };
      // ชีตรับแล้ว แต่คำตอบไม่ถึงมือถือ
      let n = 0; s.fail = r => r.kind === 'write' && !n++ ? 'lost' : null;
      await fill(p, 'LOST', 333); await press(/อาจบันทึกไปแล้ว/);
      chk('ส่งแล้วไม่ได้คำตอบ → บอกว่าอาจบันทึกไปแล้ว ฟอร์มยังเปิด', /อาจบันทึกไปแล้ว/.test(await say()) && await p.isOpen('tx-modal'), await say());
      await p.click('#tx-f-save'); await p.closed('tx-modal');
      chk('กดบันทึกอีกครั้ง → ยังมีแถวเดียว', by(s, 'LOST').length === 1 && by(s, 'LOST')[0].a === -333, by(s, 'LOST'));
      n = 0; await fill(p, 'LOST2', 444); await press(/อาจบันทึกไปแล้ว/); await p.fill('#tx-f-amt', '445'); await p.click('#tx-f-save'); await p.closed('tx-modal');
      chk('แก้ยอดก่อนกดซ้ำ → แก้แถวเดิม ไม่ใช่เพิ่มแถวที่สอง', by(s, 'LOST2').length === 1 && by(s, 'LOST2')[0].a === -445, by(s, 'LOST2'));
      // คำขอไม่ถึงชีตเลย
      n = 0; s.fail = r => r.kind === 'write' && !n++ ? 'drop' : null;
      await fill(p, 'DROP', 555); await press(/อาจบันทึกไปแล้ว/); await p.click('#tx-f-save'); await p.closed('tx-modal');
      chk('คำขอไม่ถึงชีต → กดอีกครั้งแล้วลงหนึ่งแถว', by(s, 'DROP').length === 1, by(s, 'DROP'));
      // ออฟไลน์
      await fill(p, 'OFFLINE', 666); s.fail = () => 'drop'; await web.ctx.setOffline(true);
      await p.click('#tx-f-save'); await until(async () => /เชื่อมต่อ Google Sheets ไม่ได้|อ่านชีตล่าสุดไม่ได้/.test(await say()), 9000);
      chk('ไม่มีเน็ต → บอกตรง ๆ · ค่าที่กรอกยังอยู่', /เชื่อมต่อ Google Sheets ไม่ได้|อ่านชีตล่าสุดไม่ได้/.test(await say()) && await p.$eval('#tx-f-amt', e => e.value) === '666', await say());
      s.fail = null; await web.ctx.setOffline(false); await p.click('#tx-f-save'); await p.closed('tx-modal');
      chk('เน็ตกลับมา กดบันทึก → ลงหนึ่งแถว', by(s, 'OFFLINE').length === 1, by(s, 'OFFLINE'));
      // แท็บเสริมล้มชั่วคราวต้องไม่กลายเป็น "ไม่มีแท็บ"
      const before = await p.evaluate(() => Object.keys(reconMap || {}).length);
      s.fail = r => r.kind === 'batchGet' ? 503 : null; await p.evaluate(() => gsSync({ quiet: true })); await p.synced(); s.fail = null;
      chk('ชีตล่มชั่วคราว → ยอดจริงและรายการในจอยังอยู่ครบ', before > 0 && await p.evaluate(() => Object.keys(reconMap || {}).length) === before && await p.evaluate(() => txRows.length) === rows(s).length);
      chk('ไม่มี page error', !web.errs.length, web.errs);
      await web.close();
    });

    await sec('ข้อความที่ Google Sheets แปลงเอง', async () => {
      const r = await conv; if (r.crash) throw r.crash;
      chk('รายละเอียด "5 Dec" (ชีตแปลงเป็นวันที่ แอปเขียนกลับเป็นข้อความ) → ตรวจแล้วยังมีแถวเดียว', r.tx.length === 1 && r.tx[0].det === '5 Dec', r);
      chk('ticker "0700" (ชีตเก็บเป็น 700) → ตรวจแล้วยังมีแถวเดียว', r.at.length === 1 && r.at[0][2] === 700, r);
      chk('ไม่มี page error / คำเตือน', !r.errs.length, r.errs);
    });

    await sec('sync เบื้องหลังไม่รบกวนสิ่งที่ทำอยู่', async () => {
      const s = mk(), web = await open(s, 'web'), ph = await open(s, 'phone'), p = web.p;
      // sync เต็มรอบที่ช้า (ไฟล์ราคา) เริ่มก่อนบันทึก
      web$.delay['market-data.json'] = 1200;
      await fill(p, 'FAST', 77); await p.evaluate(() => { gsSync(); }); await T.sleep(100);
      await p.click('#tx-f-save'); await p.closed('tx-modal'); await T.sleep(1500); await p.synced(); web$.delay['market-data.json'] = 0;
      chk('บันทึกระหว่าง sync ช้ากำลังทำ → รายการใหม่ไม่หายจากจอ', await p.evaluate(() => txRows.some(r => r.details === 'FAST')));
      // ดูเดือนเก่าอยู่ + เลื่อนลงมา แล้วอีกเครื่องเพิ่มรายการ
      await poll(ph.p); await p.evaluate(m => { switchPage('cashflow'); curMonthIdx = availableMonths.indexOf(m); populateMonthSelect(); refreshView(); window.scrollTo(0, 240); }, D70.slice(0, 7)); await p.waitForTimeout(200);
      const pos = () => p.evaluate(() => ({ m: availableMonths[curMonthIdx], y: Math.round(window.scrollY), page: curPage, n: txRows.length })), a = await pos();
      await fill(ph.p, 'FROMPHONE', 55); await ph.p.click('#tx-f-save'); await ph.p.closed('tx-modal'); await T.sleep(500); await poll(p);
      const b = await pos();
      chk('อีกเครื่องเพิ่มรายการ → เห็นทันที · อยู่หน้า/เดือน/ตำแหน่งเดิม', b.n === a.n + 1 && a.m === D70.slice(0, 7) && b.m === a.m && b.page === 'cashflow' && Math.abs(b.y - a.y) < 3, { a, b });
      // กำลังกรอกฟอร์มอยู่ → รอจนปิดฟอร์ม
      await fill(p, 'TYPING', 99); await fill(ph.p, 'SECOND', 66); await ph.p.click('#tx-f-save'); await ph.p.closed('tx-modal'); await T.sleep(500); await poll(p);
      const typed = { v: await p.$eval('#tx-f-detail', e => e.value), open: await p.isOpen('tx-modal'), n: await p.evaluate(() => txRows.length) };
      chk('มีข้อมูลใหม่ระหว่างกรอกฟอร์ม → ฟอร์มและค่าที่พิมพ์ไม่ถูกแตะ', typed.v === 'TYPING' && typed.open && typed.n === b.n, typed);
      await p.click('#tx-f-save'); await p.closed('tx-modal');
      chk('กดบันทึก → ลงแถวถัดจากรายการของอีกเครื่อง ไม่ทับกัน', by(s, 'TYPING').length === 1 && by(s, 'SECOND').length === 1 && by(s, 'TYPING')[0].row === by(s, 'SECOND')[0].row + 1, rows(s).slice(-3));
      // ปิดแล้วเปิดใหม่: เห็นข้อมูลในเครื่องก่อน · ไม่มีใครเขียน = ถามช่อง rev ช่องเดียว
      const n0 = s.log.length, t0 = Date.now(); await p.reopen(); const vis = await until(() => p.evaluate(() => txRows.length > 0), 5000);
      await T.sleep(700); const req = s.log.slice(n0).filter(x => x.dev === 'web');
      chk('เปิดแอปใหม่ภายใน 5 นาที → เห็นข้อมูลเลย · อ่านชีตแค่ช่องเดียว', vis !== null && req.length === 1 && req[0].op === 'get', { ms: Date.now() - t0, req: req.map(x => x.kind + ' ' + (x.op || '') + ' ' + (x.range || '')) });
      chk('ไม่มี page error / คำเตือน', !web.errs.length && !ph.errs.length && !web.warns.length && !ph.warns.length, [web.errs, ph.errs, web.warns, ph.warns]);
      await web.close(); await ph.close();
    });
  } catch (e) { T.crash(e); } finally { await browser.close(); web$.close(); }
  T.finish();
})();
