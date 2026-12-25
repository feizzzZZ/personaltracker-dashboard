/* ส่วนที่เทสต์หน้าจอใช้ร่วมกัน (v94 แยกจาก test_ui_smoke.cjs): Google Sheets จำลองในหน่วยความจำ + เว็บเซิร์ฟเวอร์ของไฟล์ใน repo
 * ชีตเดียวเปิดได้หลาย "เครื่อง" (หลาย browser context) — ใช้ทดสอบเว็บกับมือถือพร้อมกัน
 * ข้อมูลทั้งหมดเป็นตัวเลขสมมติ — repo เป็น public ห้ามใส่ข้อมูลจริงจากชีต */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..', '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let FAIL = 0;
const chk = (name, cond, detail) => { console.log(`  ${cond ? '✓' : '✗'} ${name}${cond || detail === undefined ? '' : '  ' + JSON.stringify(detail).slice(0, 500)}`); if (!cond) FAIL++; };
const crash = e => { console.error('HARNESS', e); FAIL++; };
const finish = () => { console.log(FAIL ? `\n✗ ${FAIL} ข้อไม่ผ่าน` : '\n✓ ผ่านทั้งหมด'); process.exit(FAIL ? 1 : 0); };

// ── ข้อมูลชีตสมมติ ─────────────────────────────────────────────────────────
const DAY = 864e5;
const isoAgo = n => { const d = new Date(Date.now() - n * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ser = iso => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / DAY;
const ACCT = ['Bank A', 'Bank B', 'Card C', 'Wallet D'];                 // คอลัมน์ G H I J
const txr = (iso, type, cat, det, m) => { const a = [ser(iso), '', '', type, cat, det, '', '', '', '']; Object.entries(m).forEach(([k, v]) => { a[6 + +k] = v; }); return a; };
// หัวตารางแถว 25 เหมือนชีตจริง · rows = รายการตั้งแต่แถว 26
function makeStore(rows) {
  const pre = a => ['', '', '', '', '', ''].concat(a);
  const TX = [pre(['Account #', 'Account #', 'Credit Card #', 'E-Wallet #']), pre(ACCT), ['Current Balance', '', '', '', '', '', 48380, 10000, -750, 500]];
  while (TX.length < 24) TX.push([]);
  TX.push(['Date', 'Month', 'Year', 'Transactions', 'Type', 'Details', 'Bank-A', 'Bank-B', 'Card-C', 'Wallet-D'], ...rows);
  return {
    Transaction: { v: TX },
    Asset_Tracker: { v: [['Date', 'Transaction_Type', 'Ticker', 'Name', 'Asset_Type', 'Industry', 'Platform', 'FX_Rate', 'Quantity', 'Price', 'Commission_THB', 'Total_Amount_THB'],
      [isoAgo(60), 'Buy', 'ZZTEST', 'Test Co', 'Thai Stock', 'Banking', 'Broker X', 1, 100, 20, 0, 2000]],
      f: { 1: { 3: '=VLOOKUP(C2,Asset_Live_Price_Feed!A:B,2,0)' } } },          // D Name = สูตรรายแถว → ต้องคัดลอกลงแถวใหม่ ห้ามเขียนทับ
    Asset_Live_Price_Feed: { v: [['Ticker', 'Name', 'Current_Price_THB', 'Industry', 'Asset_Type', 'Active'],
      ['ZZTEST', 'Test Co', 25, 'Banking', 'Thai Stock', 'Active'], ['ZZNEW', 'New Co', 100, 'Technology', 'US Stock', 'Active']],
      f: { 1: { 2: '=GOOGLEFINANCE("SET:"&A2)' }, 2: { 2: '=GOOGLEFINANCE(A3)' } } },   // C ราคา = สูตรรายแถว
    Reconcile: { v: [['Date', 'Account', 'Actual_Balance', 'Note'],
      [ser(isoAgo(3)), 'Bank A', 48500, ''],      // สด — 48,500 − ค่ากาแฟ 120 (2 วันก่อน) = 48,380 ตรงกับชีต
      [ser(isoAgo(80)), 'Card C', -700, '']] },    // เก่า 80 วัน → แอปกลับไปใช้ยอดคำนวณ ต้องบอกผู้ใช้
    Insurance_Policies: { v: [['Insurance Policies'], ['Status', 'Policy_ID', 'Provider', 'Plan_Name', 'Policy_Category', 'Annual_Premium', 'Renewal_Date', 'Policy_Date', 'Maturity_Date', 'Surrender_Value', 'Notes'],
      ['In-Force', 'POL-001', 'Insurer X', 'Health Plan', 'Health', 12000, ser(isoAgo(-120)), ser(isoAgo(900)), '', 0, '']] },
    Insurance_Coverage: { v: [['Insurance Coverage'], ['Policy_ID', 'Coverage_Type', 'Coverage_Amount', 'Unit', 'Benefit_Name', 'Target_Amount'],
      ['POL-001', 'Medical_IPD', 500000, 'Per Year', 'IPD', 0]] },
  };
}

/* ── Sheets API จำลอง ────────────────────────────────────────────────────────
   log = [{dev, kind, auth, …}] · คำขอที่แตะแต่แท็บ App_State ได้ kind = 'state' (op = ชนิดจริง) เพื่อไม่ปนกับการเขียนรายการ
   s.latency = หน่วงทุกคำขอ (ms) · s.fail = (r) => null | 'lost' (ทำแล้วแต่คำตอบไม่ถึง) | 'drop' (ไม่ถึงเซิร์ฟเวอร์) | เลข HTTP */
function createSheets(store) {
  const s = { store, log: [], latency: 0, fail: null }, ids = {};
  let nid = 100;
  const gid = t => ids[t] || (ids[t] = nid++), byGid = g => Object.keys(ids).find(k => ids[k] === g);
  const colN = x => { let c = 0; for (const ch of x) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
  const parse = rg => {      // 'Tab!A5:M20' · 'Tab!A1:Z' · 'Tab!B7' · 'Tab!A1'
    const i = rg.lastIndexOf('!'), tab = rg.slice(0, i).replace(/^'|'$/g, ''), m = rg.slice(i + 1).match(/^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/);
    if (!m) return { tab, c0: 0, r0: 0, c1: 25, r1: Infinity };
    return { tab, c0: colN(m[1]), r0: m[2] ? +m[2] - 1 : 0, c1: m[3] ? colN(m[3]) : (m[2] ? colN(m[1]) : 25), r1: m[3] ? (m[4] ? +m[4] - 1 : Infinity) : (m[2] ? +m[2] - 1 : Infinity) };
  };
  const read = (rg, formulas) => {
    const p = parse(rg), t = store[p.tab]; if (!t) return null;
    const out = [];
    for (let r = p.r0; r <= Math.min(p.r1, t.v.length - 1); r++) {
      const row = (t.v[r] || []).slice(p.c0, p.c1 + 1).map((v, j) => (formulas && t.f && t.f[r] && t.f[r][p.c0 + j]) || (v == null ? '' : v));
      while (row.length && row[row.length - 1] === '') row.pop();
      out.push(row);
    }
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  };
  // USER_ENTERED: Sheets แปลงข้อความเองเหมือนพิมพ์ในช่อง (ยกเว้นคอลัมน์ใน store[แท็บ].plain = "ข้อความธรรมดา") — ' นำหน้า = ข้อความ · วันที่ → เลขวันที่ ("1-2" · "5 Dec" ก็ใช่) · "007" → 7 · "10%" → 0.1 · "true" → true · RAW = เก็บตามที่ส่ง
  const enter = v => {
    if (typeof v !== 'string') return v;
    const md = v.replace(/^(\d{1,2}) Dec$/i, '12-$1').match(/^(\d{1,2})-(\d{1,2})$/);
    return v[0] === "'" ? v.slice(1) : /^\d{4}-\d\d-\d\d$/.test(v) ? ser(v) : md ? ser(`2026-${md[1].padStart(2, 0)}-${md[2].padStart(2, 0)}`)
      : /^\d+(\.\d+)?%$/.test(v) ? parseFloat(v) / 100 : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : /^(true|false)$/i.test(v) ? /^t/i.test(v) : v;
  };
  const put = (tab, r, c, v, raw) => { const t = store[tab]; while (t.v.length <= r) t.v.push([]); const row = t.v[r]; while (row.length <= c) row.push(''); row[c] = raw || (t.plain || []).includes(c) ? v : enter(v); };
  const putRows = (rg, values, raw) => { const p = parse(rg); values.forEach((row, i) => row.forEach((v, j) => { if (v !== null) put(p.tab, p.r0 + i, p.c0 + j, v, raw); })); };
  const used = t => { let n = t.v.length; while (n > 0 && !(t.v[n - 1] || []).some(x => String(x == null ? '' : x).trim() !== '')) n--; return n; };
  // คำขอ → {kind, tabs, run()}: run คืน body · null = 400 (ไม่มีแท็บ)
  const handle = (m, url, body) => {
    const F = /valueRenderOption=FORMULA/.test(url), raw = /valueInputOption=RAW/.test(url), rg = (url.match(/\/values\/([^?]+)/) || [])[1];
    const has = r => !!store[parse(r).tab];
    if (m === 'GET' && /\?fields=sheets/.test(url)) return { kind: 'meta', run: () => ({ sheets: Object.keys(store).map(t => ({ properties: { title: t, sheetId: gid(t) } })) }) };
    if (m === 'GET' && /values:batchGet/.test(url)) {
      const ranges = [...url.matchAll(/ranges=([^&]+)/g)].map(x => x[1]);
      return { kind: 'batchGet', ranges, run: () => ranges.every(has) ? { valueRanges: ranges.map(r => ({ range: r, values: read(r, F) })) } : null };
    }
    if (m === 'GET' && rg) return { kind: 'get', range: rg, tabs: [parse(rg).tab], run: () => { const v = read(rg, F); return v && { range: rg, values: v }; } };
    if (m === 'POST' && /values:batchUpdate/.test(url)) return { kind: 'write', data: body.data.map(d => [d.range, d.values[0][0]]), tabs: [...new Set(body.data.map(d => parse(d.range).tab))],
      run: () => body.data.every(d => has(d.range)) ? (body.data.forEach(d => putRows(d.range, d.values, body.valueInputOption === 'RAW')),
        { responses: body.data.map(d => Object.assign({ updatedRange: d.range }, body.includeValuesInResponse ? { updatedData: { range: d.range, values: read(d.range) } } : {})) }) : null };
    if (m === 'POST' && /:append/.test(url)) {
      const tab = parse(url.match(/\/values\/([^:?]+)/)[1]).tab, L = { kind: 'append', tab, tabs: [tab], values: body.values };
      L.run = () => { if (!store[tab]) return null; const at = used(store[tab]); L.row = at + 1; body.values.forEach((row, i) => row.forEach((v, j) => put(tab, at + i, j, v, raw))); return { updates: { updatedRange: `${tab}!A${at + 1}` } }; };
      return L;
    }
    if (m === 'PUT' && rg) return { kind: 'put', tab: parse(rg).tab, tabs: [parse(rg).tab], values: body.values, run: () => has(rg) ? (putRows(rg, body.values, raw), {}) : null };
    if (m === 'POST' && /:batchUpdate/.test(url)) return { kind: 'batchUpdate', many: true, run: L => {
      for (const q of body.requests) {
        if (q.addSheet) { const t = q.addSheet.properties.title; if (store[t]) return null; store[t] = { v: [] }; L({ kind: 'addSheet', tab: t }); }
        if (q.deleteDimension) { const g = q.deleteDimension.range, tab = byGid(g.sheetId); store[tab].v.splice(g.startIndex, 1); L({ kind: 'deleteRow', tab, row: g.startIndex + 1 }); }
        if (q.copyPaste) L({ kind: 'copyFormula', tab: byGid(q.copyPaste.source.sheetId), col: q.copyPaste.source.startColumnIndex, from: q.copyPaste.source.startRowIndex + 1, to: q.copyPaste.destination.startRowIndex + 1 });
      }
      return {};
    } };
    return { kind: 'other', run: () => ({}) };
  };
  s.route = dev => async rt => {
    const req = rt.request(), m = req.method(), url = decodeURIComponent(req.url()), auth = (req.headers().authorization || '').replace(/^Bearer /, '');
    const reply = (status, j) => rt.fulfill({ status, contentType: 'application/json', body: JSON.stringify(j) }).catch(() => {});   // หน้าเลิกรอไปแล้ว = ไม่มีใครรับ
    const L = o => s.log.push(Object.assign({ dev, m, auth, t: Date.now() }, o));
    if (s.latency) await sleep(s.latency);
    if (!/^tok/.test(auth)) { L({ kind: 'unauth' }); return reply(401, { error: { code: 401, message: 'Invalid Credentials' } }); }
    const h = handle(m, url, req.postData() ? JSON.parse(req.postData()) : null), { run, tabs, ...info } = h;
    if (tabs && tabs.every(t => t === 'App_State')) { info.op = info.kind; info.kind = 'state'; }
    const f = s.fail && s.fail(Object.assign({ dev, m, url }, info));
    if (f === 'drop') { L({ kind: 'dropped', of: info.kind }); return rt.abort('connectionreset').catch(() => {}); }
    if (typeof f === 'number') { L({ kind: 'http' + f, of: info.kind }); return reply(f, { error: { code: f, message: 'injected' } }); }
    const out = run(L);
    if (!h.many) L(Object.assign(info, h.row ? { row: h.row } : {}));
    if (f === 'lost') return rt.abort('connectionreset').catch(() => {});
    return out ? reply(200, out) : reply(400, { error: { code: 400, message: 'Unable to parse range' } });
  };
  return s;
}

// ── เว็บเซิร์ฟเวอร์ของไฟล์ใน repo (path เดียวกับ GitHub Pages) ────────────────
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml' };
async function startServer() {
  const served = [], delay = {};       // delay['market-data.json'] = ms
  const server = http.createServer(async (q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]); served.push(u);
    const d = delay[path.basename(u)]; if (d) await sleep(d);
    if (!u.startsWith('/personaltracker-dashboard/')) { r.writeHead(404); return r.end(); }
    let f = path.join(ROOT, u.slice('/personaltracker-dashboard/'.length));
    if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, served, delay, url: `http://127.0.0.1:${server.address().port}/personaltracker-dashboard/`, close: () => { server.closeAllConnections(); server.close(); } };
}

/* ── v95: Google Sign-In ปลอม (o.gis) ──  window.__gis นับหน้าต่างที่เปิด: token = แบบเดิม (1 ชม.) · code = ล็อกอินครั้งเดียว
   mode: 'ok' · 'blocked' = เบราว์เซอร์บล็อกหน้าต่าง · scope = สิทธิ์ที่ผู้ใช้ติ๊ก (null = ครบ) */
function fakeGis() {
  const g = window.__gis = { token: 0, code: 0, revoke: 0, mode: 'ok', scope: null, asked: null };
  const open = (kind, c, answer) => { g[kind]++; g.asked = Object.assign({ kind }, c); setTimeout(() => g.mode === 'blocked' ? c.error_callback({ type: 'popup_failed_to_open' }) : c.callback(answer), 30); };
  window.google = { accounts: { oauth2: {
    hasGrantedAllScopes: (r, s) => String(r.scope || '').split(' ').includes(s),
    revoke: (t, cb) => { g.revoke++; cb({ successful: true }); },
    initTokenClient: c => ({ requestAccessToken() { open('token', c, { access_token: 'tokpopup' + (g.token + 1), expires_in: 3599, scope: g.scope || c.scope }); } }),
    initCodeClient: c => ({ requestCode() { open('code', c, { code: 'code-' + (g.code + 1), scope: g.scope || c.scope }); } }),
  } } };
}
/* ── v95: Cloudflare Worker ตัวจริง (worker.js ใน repo) รันใน Node · ปลายทางของ Google เป็นของปลอม ──
   w.google = (params) => คำตอบของ https://oauth2.googleapis.com/token · w.down = ติดต่อ Worker ไม่ได้ · w.log = [path] · w.env แก้ได้ (เช่นลบ secret) */
async function startWorker(web) {
  for (const f of ['autobot', 'liveport']) new Function(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8'))();
  const src = fs.readFileSync(path.join(ROOT, 'cloudflare-worker/autobot/worker.js'), 'utf8').replace(/^import '\.\.\/\.\.\/js\/(autobot|liveport)\.js';$/mg, '');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uiw-')), 'worker.mjs'); fs.writeFileSync(f, src);
  const W = (await import(pathToFileURL(f).href)).default, kv = new Map(), origin = new URL(web.url).origin;
  const w = { url: 'https://bot.test.workers.dev', token: 'x'.repeat(32), log: [], bodies: [], down: false, n: 0,
    env: { BOT_TOKEN: 'x'.repeat(32), GOOGLE_CLIENT_SECRET: 'GOCSPX-test', ALLOWED_ORIGIN: origin, MARKET_URL: 'https://md.test/m.json', START_THB: '100000',
      BOT: { get: async (k, t) => kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); } } } };
  w.ok = p => ({ access_token: 'tokw' + ++w.n, expires_in: 3599, scope: 'openid https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email',
    ...(p.grant_type === 'authorization_code' ? { refresh_token: 'REFRESH-' + w.n } : {}) });
  w.google = w.ok; w.asked = [];
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://oauth2.googleapis.com/token') { const p = Object.fromEntries(new URLSearchParams(init.body)); w.asked.push(p); const j = w.google(p); return new Response(JSON.stringify(j), { status: j.error ? 400 : 200 }); }
    return new Response('{}');
  };
  w.route = dev => async rt => {
    const q = rt.request(), u = new URL(q.url()); if (w.down) return rt.abort('connectionrefused').catch(() => {});
    const r = await W.fetch(new Request(q.url(), { method: q.method(), headers: { ...q.headers(), origin }, body: q.postData() || undefined }), w.env), body = await r.text();
    w.log.push({ dev, path: u.pathname, status: r.status }); w.bodies.push(body);
    await rt.fulfill({ status: r.status, contentType: 'application/json', body }).catch(() => {});
  };
  w.link = { finOS_botWorker: { url: w.url }, finOS_botToken: w.token };       // localStorage ของเครื่องที่เชื่อม Worker แล้ว
  return w;
}

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
/* หนึ่งเครื่อง = หนึ่ง browser context (localStorage แยกกัน) ที่ล็อกอินชีตเดียวกันแล้ว · o.ls = ค่าใน localStorage ก่อนเปิดแอปครั้งแรก
   p.synced() = รอ sync ที่กำลังทำอยู่ให้จบ · p.reopen() = ปิดแล้วเปิดแอปใหม่ (ข้อมูลในเครื่องยังอยู่) */
async function openDevice(browser, web, sheets, dev, o) {
  o = o || {};
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }, o.ctx || {}));
  // gs_scope_ver = 2 — ไม่งั้น gsInit() ล้าง gs_ever_connected ทิ้งเพราะคิดว่าเป็น token สิทธิ์อ่านอย่างเดียวรุ่นเก่า
  await ctx.addInitScript(ls => { try { if (sessionStorage.getItem('__t')) return; sessionStorage.setItem('__t', '1'); localStorage.clear();
    Object.entries(Object.assign({ finOS_lang: 'th', gs_scope_ver: '2' }, ls)).forEach(([k, v]) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))); } catch (e) {} }, o.ls || {});
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, rt => rt.abort());       // ไม่ออกเน็ตจริงเลย
  await ctx.route(/sheets\.googleapis\.com/, sheets.route(dev));
  await ctx.route(/googleapis\.com\/oauth2/, rt => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o.gis ? { email: 'me@example.com', name: 'Test User', given_name: 'Test' } : {}) }));
  if (o.gis) await ctx.addInitScript(fakeGis);
  if (o.worker) await ctx.route(o.worker.url + '/**', o.worker.route(dev));
  const p = await ctx.newPage(), errs = [], warns = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => {
    if (d.type() === 'confirm' && p._acceptConfirm) { p._acceptConfirm--; d.accept().catch(() => {}); return; }
    errs.push('DIALOG: ' + d.message().slice(0, 160)); d.dismiss().catch(() => {});
  });
  p.on('console', m => {
    const t = m.text();
    if (m.type() === 'warning' && /^\[(v44|Page|build|div|guard|feeds\] freshness|feeds\] re-price|state)/.test(t)) warns.push(t);
    if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|WebSocket|net::/.test(t)) warns.push('error: ' + t);
  });
  const load = async () => { await p.goto('about:blank'); await p.goto(web.url, { waitUntil: 'load' }); await p.waitForFunction(() => typeof Chart !== 'undefined' && typeof gsSync === 'function', null, { timeout: 30000 }); };
  p.synced = () => p.waitForFunction(() => _gsBusy === 0 && !_st.busy && !_st.making, null, { timeout: 20000 });
  p.closed = (id, ms) => p.waitForFunction(i => !document.getElementById(i).classList.contains('show'), id, { timeout: ms || 8000 }).then(() => p.synced()).then(() => true, () => false);
  p.txt = sel => p.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  p.isOpen = id => p.$eval('#' + id, e => e.classList.contains('show'));
  p.reopen = load;
  await load();
  await p.evaluate(async ([gis, CID]) => {
    document.getElementById('up').style.display = 'none'; document.getElementById('app').style.display = 'flex';
    GS_CONFIG.spreadsheetId = 'MOCK'; GS_CONFIG.clientId = CID;
    gsAccessToken = 'tok'; gsTokenExpiry = Date.now() + 3600e3; gsConnected = true;
    Object.entries({ gs_ever_connected: '1', gs_sheet_id: 'MOCK', gs_client_id: CID, gs_access_token: 'tok', gs_token_expiry: String(gsTokenExpiry) }).forEach(([k, v]) => localStorage.setItem(k, v));
    // library Google Sign-In จริงถูกบล็อกในเทสต์ — แทนด้วยตัวปลอมที่ไม่ทำอะไร (แต่ละข้อเปลี่ยน gsTokenClient เอง)
    if (gis) gsInitTokenClient();
    else { window.google = { accounts: { oauth2: { initTokenClient: () => ({ requestAccessToken() {} }) } } }; gsTokenClient = google.accounts.oauth2.initTokenClient({}); }
    await gsSync();
  }, [!!o.gis, '1234567-testclient00.apps.googleusercontent.com']);
  await p.waitForTimeout(400); await p.synced();
  await p.evaluate(() => { const n = document.getElementById('lock-nudge'); if (n) n.remove(); });
  return { p, errs, warns, ctx, close: () => ctx.close() };
}

module.exports = { ROOT, PHONE, sleep, chk, crash, finish, isoAgo, ser, txr, makeStore, createSheets, startServer, startWorker, openDevice };
