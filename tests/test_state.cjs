/* v94 — ค่าที่ตั้งในแอปใช้ร่วมกันหลายเครื่อง (แท็บ App_State) + หาแถวเดิมเมื่อเลขแถวเลื่อน
 *
 *   node tests/test_state.cjs js/shared.js
 *
 * ส่วนท้ายจำลองหลายเครื่องแก้ค่าสลับกันแบบสุ่ม (seed คงที่) แล้วตรวจว่า ทุกเครื่องลงเอยตรงกัน และไม่มีการแก้ไหนหายเงียบ ๆ
 * ข้อมูลทั้งหมดเป็นตัวเลขสมมติ (repo เป็น public — ห้ามใส่ข้อมูลจริงจากชีต)
 */
const fs = require('fs');
global.window = {};
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
eval(fs.readFileSync(process.argv[2] || 'js/shared.js', 'utf8') + '\nObject.assign(global, { STATE_HEADER, STATE_GROUPS });');   // const ใน eval ไม่ออกมาข้างนอก

let FAIL = 0;
const chk = (name, cond, detail) => { console.log(`  ${cond ? '✓' : '✗'} ${name}${cond ? '' : '  ' + JSON.stringify(detail)}`); if (!cond) FAIL++; };
const eq = (a, b) => stableJson(a) === stableJson(b);

const BGT = 'finOS_budget_v1', GOAL = 'finance_os_goals_v1', DEBT = 'finOS_debtCfg', RB = 'finOS_rebalTargets', VL = 'finOS_valueLog', RD = 'finOS_notifRead';
const HEAD = STATE_HEADER;
// เครื่องหนึ่งเครื่อง = localStorage จำลอง + base
class Dev {
  constructor(name, ls) { this.name = name; this.ls = Object.assign({}, ls); this.base = {}; this.conf = []; }
  get(k) { return k in this.ls ? this.ls[k] : null; }
  set(k, v) { this.ls[k] = String(v); }
  obj(k) { return JSON.parse(this.get(k) || 'null'); }
  put(k, o) { this.set(k, JSON.stringify(o)); }
  // เหมือน stateTake + statePush ใน index.html: อ่านชีต → รวม → เขียนลงเครื่อง → เขียนส่วนต่างลงชีต
  sync(sheet, t, opt) {
    const o = Object.assign({ today: '2026-12-24' }, opt), g = k => this.get(k);
    const m = stateMerge(this.base, stateFlatten(g, o), stateParse(sheet), o);
    this.changed = stateApply(g, (k, v) => this.set(k, v), m.apply, o);
    this.base = m.base; this.conf = m.conflicts;
    const P = stateParse(sheet);
    Object.entries(m.push).forEach(([k, v]) => {
      const row = [k, v == null ? '' : v, new Date(t).toISOString(), this.name];
      if (P.items[k]) sheet[P.items[k].row - 1] = row; else sheet.push(row);
      this.base[k] = v;
    });
    return m;
  }
}
const newSheet = () => [HEAD.slice(), ['rev', 'r1-x']];

console.log('\n═══ stableJson · แปลงค่าในเครื่องเป็นแถว ═══');
{
  chk('ลำดับ key ไม่มีผล', stableJson({ b: 1, a: { d: 2, c: [1, { y: 1, x: 2 }] } }) === stableJson({ a: { c: [1, { x: 2, y: 1 }], d: 2 }, b: 1 }));
  chk('undefined ถูกตัดออก (เหมือน JSON.stringify)', stableJson({ a: 1, b: undefined }) === '{"a":1}');
  const d = new Dev('A', { [BGT]: '{"exp_Food":"5000","sav_Gold":0}', [GOAL]: '[{"id":"g1","name":"บ้าน","target":100}]',
    [DEBT]: '{"apr":{"Card C":16},"free":{},"minPct":10,"minFloor":500,"strategy":"avalanche","extraPerMonth":0}', [RB]: '{"AAA":50}' });
  const f = stateFlatten(k => d.get(k));
  chk('งบเก็บเป็นข้อความ "5000" กับเลข 5000 = ค่าเดียวกัน', f.items['budget:exp_Food'] === '5000', f.items);
  chk('0 = ปิดงบ ต้องถูกส่งด้วย (ไม่ใช่ "ไม่มีค่า")', f.items['budget:sav_Gold'] === '0');
  chk('เป้าหมายละแถว · ดอกเบี้ยแยกรายบัญชี · apr/free ไม่ซ้ำในกลุ่ม debt', !!f.items['goal:g1'] && f.items['debtApr:Card C'] === '16' && f.items['debt:minPct'] === '10' && !('debt:apr' in f.items) && !('debt:free' in f.items), Object.keys(f.items));
  chk('กลุ่มที่เครื่องนี้ไม่มีข้อมูล → ไม่ known', !f.known.goalCfg && f.known.budget && f.known.goal && f.known['set:rebalTargets'] && !f.known['set:targets'], f.known);
  chk('ไม่มีความลับในรายการที่ส่งขึ้นชีต (Client ID · กุญแจแจ้งเตือน · token)', !/client_id|sheet_id|notifyKey|vapid|token|botWorker/i.test(JSON.stringify(STATE_GROUPS)));
}

console.log('\n═══ อ่านแท็บ App_State ═══');
{
  const p = stateParse([HEAD, ['rev', 'r1766-web'], ['budget:exp_Food', '5000', '2026-12-20T00:00:00.000Z', 'web'], ['budget:exp_X', '', '2026-12-20T00:00:00.000Z', 'web'],
    ['', ''], ['budget:exp_Food', '6000', '2026-12-21T00:00:00.000Z', 'phone'], ['goal:g1', '{oops', '', 'web'], ['budget:exp_N', 700, '', '']]);
  chk('rev', p.rev === 'r1766-web' && p.revRow === 2 && eq(stateRevInfo(p.rev), { t: 1766, dev: 'web' }));
  const p2 = stateParse([HEAD, ['budget:exp_A', '1', '', 'web'], ['rev', 'r5-web'], ['rev', 'r9-phone']]);
  chk('แถว rev อยู่ที่ไหนก็ได้ (มีคนเรียงชีตใหม่) · มีสองแถว = ใช้แถวแรกเสมอ ทุกเครื่องดูช่องเดียวกัน', p2.rev === 'r5-web' && p2.revRow === 3, p2);
  chk('คีย์ซ้ำสองแถว → ใช้แถวที่ใหม่กว่า', p.items['budget:exp_Food'].v === '6000' && p.items['budget:exp_Food'].row === 6, p.items['budget:exp_Food']);
  chk('Value ว่าง = ลบแล้ว', p.items['budget:exp_X'].v === null && !p.items['budget:exp_X'].bad);
  chk('อ่านไม่ออก (มีคนแก้ในชีต) → bad ไม่ใช่ "ลบ"', p.items['goal:g1'].bad === true);
  chk('พิมพ์ตัวเลขในชีตเอง (ไม่ใช่ข้อความ) ก็อ่านได้', p.items['budget:exp_N'].v === '700');
  chk('แท็บว่าง / ไม่มีแท็บ', eq(stateParse([]).items, {}) && stateParse(null).rev === null);
  chk('rev ผิดรูปแบบ → null', stateRevInfo('abc') === null && stateRevInfo(null) === null && stateRevInfo(stateRev('iPhone-a1', 5)).dev === 'iPhone-a1');
}

console.log('\n═══ สองเครื่อง: รวมค่า ═══');
{
  const S = newSheet(), web = new Dev('web', { [BGT]: '{"exp_Food":5000}', [GOAL]: '[{"id":"g1","name":"บ้าน","target":100,"createdAt":"2026-01-01T00:00:00Z"}]' }), ph = new Dev('phone', {});
  web.sync(S, 1000); ph.sync(S, 2000);
  chk('ตั้งบนเว็บ → มือถือ (ที่ไม่เคยตั้ง) เห็นงบและเป้าหมาย', eq(ph.obj(BGT), { exp_Food: 5000 }) && ph.obj(GOAL)[0].name === 'บ้าน', ph.ls);
  chk('บอกได้ว่า localStorage ตัวไหนเปลี่ยน', ph.changed.sort().join() === [GOAL, BGT].sort().join(), ph.changed);
  ph.sync(S, 2500); chk('sync ซ้ำโดยไม่มีอะไรเปลี่ยน → ไม่เขียนอะไร', ph.changed.length === 0);
  // แก้คนละเรื่องพร้อมกัน (ต่างคนต่างไม่รู้)
  web.put(BGT, { exp_Food: 5500 }); ph.put(GOAL, [...ph.obj(GOAL), { id: 'g2', name: 'รถ', target: 50, createdAt: '2026-02-01T00:00:00Z' }]);
  ph.sync(S, 3000); web.sync(S, 3100); ph.sync(S, 3200);
  chk('เว็บแก้งบ + มือถือเพิ่มเป้าหมาย พร้อมกัน → ได้ทั้งคู่ทั้งสองเครื่อง', eq(web.obj(GOAL), ph.obj(GOAL)) && web.obj(GOAL).length === 2 && eq(ph.obj(BGT), { exp_Food: 5500 }) && !web.conf.length && !ph.conf.length, { w: web.ls, p: ph.ls });
  // ลบ
  web.put(GOAL, web.obj(GOAL).filter(g => g.id !== 'g1')); web.sync(S, 4000); ph.sync(S, 4100);
  chk('ลบเป้าหมายบนเว็บ → หายจากมือถือ', ph.obj(GOAL).length === 1 && ph.obj(GOAL)[0].id === 'g2');
  chk('ในชีตเป็นแถว Value ว่าง (ไม่ลบแถว)', S.some(r => r[0] === 'goal:g1' && r[1] === ''));
  ph.sync(S, 4200); web.sync(S, 4300);
  chk('sync ต่อ → เป้าที่ลบไม่กลับมา', web.obj(GOAL).length === 1 && ph.obj(GOAL).length === 1);
  // กลับไปใช้ค่าตั้งต้นของงบ = ลบคีย์
  ph.put(BGT, {}); ph.sync(S, 5000); web.sync(S, 5100);
  chk('กด "ค่าตั้งต้น" บนมือถือ → เว็บลบค่าที่ตั้งด้วย', eq(web.obj(BGT), {}));
}

console.log('\n═══ ค่าไม่ตรงกัน: ถามคน ไม่เดา ═══');
{
  const S = newSheet(), web = new Dev('web', { [BGT]: '{"exp_Food":5000,"exp_Gas":1000}' }), ph = new Dev('phone', { [BGT]: '{"exp_Food":6000,"exp_Gas":1000,"exp_Tax":2000}' });
  web.sync(S, 1000); const m = ph.sync(S, 2000);
  chk('ตั้งไว้ก่อนใช้ร่วมกัน คนละค่า → conflict เฉพาะค่าที่ต่าง', m.conflicts.length === 1 && m.conflicts[0].key === 'budget:exp_Food' && m.conflicts[0].local === '6000' && m.conflicts[0].remote === '5000' && m.conflicts[0].dev === 'web', m.conflicts);
  chk('ระหว่างรอเลือก: ไม่มีฝั่งไหนถูกทับ', ph.obj(BGT).exp_Food === 6000 && stateParse(S).items['budget:exp_Food'].v === '5000');
  chk('ค่าที่มีเครื่องเดียว (Tax) ยังถูกส่งตามปกติ', stateParse(S).items['budget:exp_Tax'].v === '2000');
  web.sync(S, 3000); chk('เว็บได้ Tax จากมือถือ', web.obj(BGT).exp_Tax === 2000);
  // เลือก "ใช้ของอีกเครื่อง"
  stateApply(k => ph.get(k), (k, v) => ph.set(k, v), { 'budget:exp_Food': '5000' }); ph.base['budget:exp_Food'] = '5000';
  chk('เลือกของอีกเครื่องแล้ว → ไม่ถามอีก', ph.sync(S, 4000).conflicts.length === 0 && ph.obj(BGT).exp_Food === 5000);
  // แก้ทั้งสองเครื่องระหว่างที่ไม่ได้ต่อเน็ต
  web.put(BGT, { ...web.obj(BGT), exp_Gas: 1200 }); ph.put(BGT, { ...ph.obj(BGT), exp_Gas: 1300 });
  web.sync(S, 5000); const m2 = ph.sync(S, 5100);
  chk('แก้ค่าเดียวกันทั้งสองเครื่อง → ถาม', m2.conflicts.length === 1 && m2.conflicts[0].key === 'budget:exp_Gas');
  // เลือก "ใช้ของเครื่องนี้" = ถือว่าเห็นค่าในชีตแล้ว แล้วส่งของเครื่องนี้ทับ
  ph.base['budget:exp_Gas'] = m2.conflicts[0].remote; ph.sync(S, 5200); web.sync(S, 5300);
  chk('เลือกของเครื่องนี้ → อีกเครื่องได้ค่านี้', web.obj(BGT).exp_Gas === 1300 && !web.conf.length);
  // แก้ + ลบชนกัน
  web.put(BGT, { ...web.obj(BGT), exp_Tax: 2500 }); const b = ph.obj(BGT); delete b.exp_Tax; ph.put(BGT, b);
  ph.sync(S, 6000); const m3 = web.sync(S, 6100);
  chk('เครื่องหนึ่งแก้ อีกเครื่องลบ → ถาม', m3.conflicts.length === 1 && m3.conflicts[0].remote === null && web.obj(BGT).exp_Tax === 2500, m3.conflicts);
}

console.log('\n═══ ค่าในเครื่องต้องไม่หายเพราะชีต ═══');
{
  const S = newSheet(), web = new Dev('web', { [BGT]: '{"exp_Food":5000}', [GOAL]: '[{"id":"g1","name":"บ้าน","target":100}]' });
  web.sync(S, 1000);
  const S2 = newSheet(); web.sync(S2, 2000);
  chk('เผลอลบแท็บ App_State ทิ้ง → ค่าในเครื่องอยู่ครบ และเติมกลับลงชีต', web.obj(GOAL).length === 1 && web.obj(BGT).exp_Food === 5000 && !!stateParse(S2).items['goal:g1'], S2);
  S2.forEach(r => { if (r[0] === 'budget:exp_Food') r[1] = 'พังแล้ว'; }); web.sync(S2, 3000);
  chk('ช่องในชีตถูกแก้จนอ่านไม่ออก → เขียนค่าของเครื่องกลับ', web.obj(BGT).exp_Food === 5000 && stateParse(S2).items['budget:exp_Food'].v === '5000');
  const wiped = new Dev('web', {}); wiped.base = web.base; wiped.sync(S2, 4000);
  chk('ล้างเบราว์เซอร์ (ไม่มีข้อมูลในเครื่อง) → ดึงกลับจากชีต ไม่ใช่ลบในชีต', wiped.obj(BGT).exp_Food === 5000 && wiped.obj(GOAL).length === 1 && stateParse(S2).items['goal:g1'].v !== null);
  S2.push(['future:thing', '{"x":1}', '', 'v99']); const m = web.sync(S2, 5000);
  chk('คีย์จากแอปรุ่นใหม่กว่า → ไม่แตะ', !('future:thing' in m.push) && !('future:thing' in m.apply) && !('future:thing' in m.base));
  // รีเซ็ตเป้าปรับสมดุล = เขียน {} (ไม่ใช่ลบ key)
  const a = new Dev('a', { [RB]: '{"AAA":60,"BBB":40}' }), b = new Dev('b', {}), S3 = newSheet();
  a.sync(S3, 1); b.sync(S3, 2); a.put(RB, {}); a.sync(S3, 3); b.sync(S3, 4);
  chk('รีเซ็ตเป้าปรับสมดุล → อีกเครื่องรีเซ็ตด้วย', eq(b.obj(RB), {}) && eq(a.obj(RB), {}));
}

console.log('\n═══ ประวัติมูลค่าพอร์ต · แจ้งเตือนที่อ่านแล้ว: รวมกันเสมอ ═══');
{
  const E = (d, v, x) => Object.assign({ d, v }, x), O = { union: true, today: '2026-12-24' };
  const web = new Dev('web', { [VL]: JSON.stringify([E('2026-11-30', 100, { nw: 500 }), E('2026-12-01', 101, { nw: 501 }), E('2026-12-02', 102, { nw: 502, partial: true }), E('2026-12-24', 999, { nw: 1 })]) });
  const ph = new Dev('phone', { [VL]: JSON.stringify([E('2026-12-02', 103, { nw: 503 }), E('2026-12-05', 105, { nw: 505 }), E('2026-12-24', 888, { nw: 2 })]) });
  const S = newSheet();
  web.sync(S, 1, O); ph.sync(S, 2, O); web.sync(S, 3, O); ph.sync(S, 4, O);
  const days = d => d.obj(VL).map(e => e.d + '=' + e.v).join(' ');
  chk('แต่ละเครื่องได้วันที่อีกเครื่องจดไว้', web.obj(VL).length === 5 && ph.obj(VL).length === 5, { w: days(web), p: days(ph) });
  chk('วันเดียวกัน: ใช้แถวที่ราคาครบ (ไม่ใช่ partial)', web.obj(VL).find(e => e.d === '2026-12-02').v === 103);
  chk('วันนี้ยังเป็นของใครของมัน (มูลค่ายังเปลี่ยนทั้งวัน)', web.obj(VL).slice(-1)[0].v === 999 && ph.obj(VL).slice(-1)[0].v === 888 && !JSON.stringify(S).includes('2026-12-24'));
  const before = JSON.stringify(S); web.sync(S, 5, O); ph.sync(S, 6, O);
  chk('นิ่งแล้วไม่เขียนชีตซ้ำ', JSON.stringify(S) === before && !web.changed.length && !ph.changed.length, { w: web.changed, p: ph.changed });
  const old = new Dev('old', { [VL]: JSON.stringify([E('2024-01-05', 1, { nw: 1 }), E('2026-10-01', 2, { nw: 2 })]) }); const So = newSheet(); old.sync(So, 1, O);
  chk('เก่ากว่า 23 เดือนไม่ส่งขึ้นชีต แต่ยังอยู่ในเครื่อง', !JSON.stringify(So).includes('2024-01') && old.obj(VL).length === 2);
  chk('sync เร็วหลังบันทึก (ไม่ขอ union) → ไม่แตะประวัติ', !Object.keys(stateMerge({}, stateFlatten(k => web.get(k)), stateParse(S), {}).push).length);
  const r1 = new Dev('web', { [RD]: '["n1","n2","gone"]' }), r2 = new Dev('phone', { [RD]: '["n3"]' }), Sr = newSheet(), R = { ...O, readIds: ['n1', 'n2', 'n3', 'n4'] };
  r1.sync(Sr, 1, R); r2.sync(Sr, 2, R); r1.sync(Sr, 3, R);
  chk('อ่านบนเว็บ → มือถือนับว่าอ่านแล้ว (และกลับกัน)', ['n1', 'n2', 'n3'].every(x => r1.obj(RD).includes(x) && r2.obj(RD).includes(x)) && !r1.obj(RD).includes('n4'), { w: r1.obj(RD), p: r2.obj(RD) });
  chk('id ที่หมดอายุไปแล้วไม่ส่งขึ้นชีต', !JSON.stringify(Sr).includes('gone'));
  const br = JSON.stringify(Sr); r1.sync(Sr, 4, R); r2.sync(Sr, 5, R); chk('นิ่งแล้วไม่เขียนซ้ำ', JSON.stringify(Sr) === br);
}

console.log('\n═══ ข้อความตอนค่าไม่ตรงกัน (ไทย / อังกฤษ) ═══');
{
  chk('งบ', stateTitle('budget:exp_Food').th === 'งบ Food' && stateTitle('budget:sav_Gold').en === 'Savings target Gold');
  chk('เป้าหมายใช้ชื่อ ไม่ใช่ id', stateTitle('goal:g_1', '{"name":"บ้าน"}').th === 'เป้าหมาย บ้าน' && stateTitle('goal:g_1', null).th === 'เป้าหมาย g_1');
  chk('ชื่อบัญชีมี : ได้', stateTitle('debtApr:Card: C').th === 'ดอกเบี้ย Card: C');
  chk('ค่า', stateText('budget:exp_Food', '5000').th === '5,000' && stateText('budget:exp_Food', '0').th === 'ปิดงบ' && stateText('budget:exp_Food', null).en === 'not set' && stateText('goal:g', '{"target":100000}').en === '100,000');
}

console.log('\n═══ หาแถวเดิมเมื่อเลขแถวเลื่อน ═══');
{
  const T = (r, det, amt, x) => Object.assign({ sheetRow: r, dateStr: '2026-12-20', type: 'Expense', category: 'Food', details: det, acct: { 'Bank A': amt } }, x);
  const rows = [T(30, 'Coffee', -120), T(31, 'Lunch', -250), T(32, 'Dinner', -400), T(35, 'Dinner', -400)];
  const find = (rec, near) => (nearestRow(rows, r => sameTx(r, rec), near) || {}).sheetRow;
  chk('แถวเลื่อนขึ้น 1 → เจอที่ใหม่', find(T(33, 'Dinner', -400), 33) === 32);
  chk('เหมือนกันสองแถว → ตัวที่ใกล้แถวเดิม', find(T(34, 'Dinner', -400), 34) === 35);
  chk('ยอดเปลี่ยน / รายละเอียดเปลี่ยน / บัญชีเปลี่ยน → ไม่ใช่รายการเดิม', !find(T(32, 'Dinner', -450), 32) && !find(T(32, 'Dinner!', -400), 32) && !find(T(32, 'Dinner', 0, { acct: { 'Card C': -400 } }), 32));
  chk('วัน/บัญชี/ยอดเดียวกัน แต่คนละรายละเอียดหรือคนละหมวด = คนละรายการ', !sameTx(T(1, 'Lunch', -400), T(1, 'Dinner', -400)) && !sameTx(T(1, 'x', -400, { category: 'Travel' }), T(1, 'x', -400)));
  chk('ช่องว่างกับ "Other" = หมวดเดียวกัน', sameTx(T(1, 'x', -1, { category: 'Other' }), T(1, 'x', -1, { category: '' })));
  const D = s => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)), A = (q, p, x) => Object.assign({ date: D('2026-12-20'), ticker: 'AAA', txType: 'Buy', qty: q, price: p }, x);
  chk('ลงทุน: จำนวน/ราคาต่างกัน = คนละรายการ', sameAt(A(100, 20), { date: '2026-12-20', ticker: 'aaa', txType: 'Buy', qty: 100, price: 20 }) && !sameAt(A(100, 20), A(100, 21)) && !sameAt(A(100, 20), A(101, 20)) && !sameAt(A(0.00012345, 1), A(0.00012346, 1)));
  chk('ลงทุน: ช่องราคาเป็นสูตรในชีต (price = null) → เทียบจากช่องอื่น', sameAt(A(100, 20.37), A(100, null)) && !sameAt(A(101, 20.37), A(100, null)));
}

console.log('\n═══ ตรวจแถวก่อนเขียน: ยอด/จำนวน (sheetRowMatches kind num) ═══');
{
  const ser = iso => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;
  const spec = [{ col: 0, expect: '2026-12-20', kind: 'date' }, { col: 1, expect: 'Food' }, { col: 2, expect: -400, kind: 'num', tol: 0.005 }, { col: 3, expect: 0, kind: 'num', tol: 0.005 }];
  chk('ตรงทุกช่อง (ช่องว่าง = 0)', sheetRowMatches([ser('2026-12-20'), 'Food', -400, ''], spec).ok && sheetRowMatches([ser('2026-12-20'), 'Food', -400], spec).ok);
  chk('วัน+หมวดเดียวกัน แต่คนละยอด → ไม่ผ่าน (เคสเขียนทับผิดแถวก่อน v94)', !sheetRowMatches([ser('2026-12-20'), 'Food', -120], spec).ok);
  chk('ยอดเท่ากันแต่คนละบัญชี → ไม่ผ่าน', !sheetRowMatches([ser('2026-12-20'), 'Food', '', -400], spec).ok);
  chk('อ่านตัวเลขแบบเดียวกับ parser: "1,200" = 1', sheetRowMatches(['1,200'], [{ col: 0, expect: 1, kind: 'num' }]).ok);
  chk('จำนวนขายในชีตติดลบ เทียบด้วยค่าสัมบูรณ์', sheetRowMatches([-50], [{ col: 0, expect: 50, kind: 'num', abs: true }]).ok);
  chk('คริปโตทศนิยม 8 ตำแหน่งไม่ถูกปัดทิ้ง', !sheetRowMatches([0.00012345], [{ col: 0, expect: 0.00012346, kind: 'num' }]).ok);
}

console.log('\n═══ จำลอง 3 เครื่องแก้สลับกันแบบสุ่ม ═══');
{
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = a => a[Math.floor(rnd() * a.length)];
  let rounds = 0, diverged = 0, lost = 0, conflicts = 0;
  for (let run = 0; run < 150; run++) {
    const S = newSheet(), devs = ['web', 'phone', 'ipad'].map(n => new Dev(n, {})); let t = 1e12;
    const owner = {};                                   // คีย์ละเครื่องเดียว (คนใช้คนเดียว ไม่แก้ค่าเดียวกันสองที่) → ต้องไม่มี conflict และไม่มีค่าไหนหาย
    const want = {};
    for (let i = 0; i < 40; i++) {
      const d = pick(devs), cat = 'exp_' + pick(['A', 'B', 'C', 'D', 'E', 'F']); t += 1000;
      owner[cat] = owner[cat] || d;
      if (rnd() < 0.5) {
        const o = owner[cat], b = o.obj(BGT) || {};
        if (rnd() < 0.25) { delete b[cat]; delete want[cat]; } else { b[cat] = Math.floor(rnd() * 9000); want[cat] = b[cat]; }
        o.put(BGT, b);
      } else { conflicts += d.sync(S, t).conflicts.length; rounds++; }
    }
    for (let k = 0; k < 2; k++) devs.forEach(d => { t += 1000; conflicts += d.sync(S, t).conflicts.length; });
    if (!devs.every(d => eq(d.obj(BGT) || {}, devs[0].obj(BGT) || {}))) diverged++;
    if (!eq(devs[0].obj(BGT) || {}, want)) { lost++; if (lost === 1) console.log('    ตัวอย่าง', want, devs.map(d => d.obj(BGT))); }
  }
  chk(`150 รอบ (${rounds} sync ระหว่างแก้): ทุกเครื่องลงเอยตรงกัน`, diverged === 0, diverged);
  chk('ไม่มีค่าที่ตั้งไว้หายหรือกลับเป็นค่าเก่า', lost === 0, lost);
  chk('แก้คนละค่ากัน → ไม่มีการถามเลย', conflicts === 0, conflicts);
}

console.log(FAIL ? `\n✗ ${FAIL} ข้อไม่ผ่าน` : '\n✓ ผ่านทั้งหมด');
process.exit(FAIL ? 1 : 0);
