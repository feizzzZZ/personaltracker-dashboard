/* v94 — เทสต์ service worker ใน Chromium จริง: จำลองการ deploy ด้วยสำเนาของ repo ที่แก้เลขเวอร์ชันได้
 *
 *   node tests/ui/test_sw.cjs
 *
 * แอปเปิดจากไฟล์ในเครื่องเสมอ → ถ้าส่วนนี้พัง ผู้ใช้จะค้างอยู่ที่เวอร์ชันเก่า หรือได้ index.html ใหม่ + shared.js เก่า (เหตุการณ์ v45)
 * จึงตรวจ: เปิดได้ตอนไม่มีเน็ต · มีเวอร์ชันใหม่แล้วขึ้นแถบ กดแล้วได้ของใหม่ทั้งชุด · แก้ไฟล์โดยลืมเปลี่ยนเลขก็ยังได้ของใหม่ ·
 * deploy ที่มาไม่ครบชุด = ใช้ชุดเดิมต่อ · ไฟล์ราคาช้า/ล่มไม่ทำให้ค้าง
 */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright');
const { ROOT, chk, crash, finish } = require('./lib.cjs');

// ── สำเนาเว็บที่ "deploy" ได้ ──
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'finos-sw-'));
process.on('exit', () => fs.rmSync(SITE, { recursive: true, force: true }));
for (const d of ['js', 'data', 'icon']) fs.cpSync(path.join(ROOT, d), path.join(SITE, d), { recursive: true });
for (const f of ['index.html', 'manifest.json', 'service-worker.js']) fs.copyFileSync(path.join(ROOT, f), path.join(SITE, f));
fs.mkdirSync(path.join(SITE, 'docs')); fs.writeFileSync(path.join(SITE, 'docs', 'other.html'), '<title>other page</title>');
const read = f => fs.readFileSync(path.join(SITE, f), 'utf8'), write = (f, s) => fs.writeFileSync(path.join(SITE, f), s);
const CUR = +read('js/shared.js').match(/APP_BUILD = 'v(\d+)'/)[1], v = n => 'v' + (CUR + n);
const bump = { html: b => write('index.html', read('index.html').replace(/EXPECTED_SHARED_BUILD = 'v\d+'/, `EXPECTED_SHARED_BUILD = '${b}'`)),
  shared: b => write('js/shared.js', read('js/shared.js').replace(/APP_BUILD = 'v\d+'/, `APP_BUILD = '${b}'`)),
  sw: b => write('service-worker.js', read('service-worker.js').replace(/finance-os-v\d+/, 'finance-os-' + b)) };

const S = { down: false, hang: '' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (S.down) return q.socket.destroy();                 // ไม่มีเน็ต
  if (S.hang && u.includes(S.hang)) return;              // ต่อติดแต่ไม่ตอบ
  let f = path.join(SITE, u.replace('/personaltracker-dashboard/', '/')); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!u.startsWith('/personaltracker-dashboard') || !fs.existsSync(f)) { r.writeHead(404); return r.end('not found'); }
  const b = fs.readFileSync(f), etag = '"' + crypto.createHash('md5').update(b).digest('hex') + '"', h = { ETag: etag, 'Cache-Control': 'max-age=600' };   // max-age เหมือน GitHub Pages
  if (q.headers['if-none-match'] === etag) { r.writeHead(304, h); return r.end(); }
  r.writeHead(200, Object.assign({ 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }, h)); r.end(b);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const URL_ = `http://127.0.0.1:${server.address().port}/personaltracker-dashboard/`, browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.dismiss().catch(() => {}));
  const open = async () => { await p.goto('about:blank'); await p.goto(URL_, { waitUntil: 'load' }); };
  const build = () => p.evaluate(() => [EXPECTED_SHARED_BUILD, APP_BUILD].join(' / '));
  const bar = () => p.evaluate(() => { const b = document.getElementById('note-bar'); return b && b.classList.contains('show') ? b.textContent.replace(/\s+/g, ' ').trim() : ''; });
  const waitBar = (ms = 15000) => p.waitForFunction(() => { const b = document.getElementById('note-bar'); return b && b.classList.contains('show'); }, null, { timeout: ms }).then(bar, () => '');
  const reloadBtn = async () => { await Promise.all([p.waitForNavigation({ waitUntil: 'load' }), p.click('#note-bar button')]); };
  const caches_ = () => p.evaluate(() => caches.keys());

  console.log('\n═══ ติดตั้งครั้งแรก ═══');
  await open(); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  await p.waitForTimeout(500);
  chk('ติดตั้งแล้วคุมหน้านี้ทันที · ไม่ขึ้นแถบ "มีเวอร์ชันใหม่" (เป็นเวอร์ชันนี้อยู่แล้ว)', (await bar()) === '', await bar());
  chk(`มี cache ของ ${v(0)}`, (await caches_()).includes('finance-os-' + v(0)), await caches_());
  await p.evaluate(() => fetch('data/market-data.json').then(r => r.json()));
  chk('หน้าอื่นใน repo ไม่ถูกแทนด้วยหน้าแอป', /other page/.test(await p.evaluate(() => fetch('docs/other.html').then(r => r.text()))));

  console.log('\n═══ ไม่มีเน็ต ═══');
  S.down = true; await open();
  chk('เปิดแอปได้ · โค้ดครบ · Chart.js ใช้ได้', await p.evaluate(() => typeof Chart === 'function' && typeof gsSync === 'function' && typeof resolvePrices === 'function' && !!document.getElementById('sidebar')));
  chk('ไฟล์ราคาใช้ชุดล่าสุดที่เก็บไว้', await p.evaluate(() => fetch('data/market-data.json').then(r => r.json()).then(j => !!j.prices)));
  const none = await p.evaluate(() => fetch('data/never-seen.json').then(async r => [r.status, (await r.json()).error]));
  chk('ไฟล์ที่ไม่เคยโหลด → 504 แบบ JSON (ไม่ใช่หน้า HTML)', none[0] === 504 && none[1] === 'offline', none);
  S.down = false;

  console.log('\n═══ มีเวอร์ชันใหม่ ═══');
  bump.html(v(1)); bump.shared(v(1)); bump.sw(v(1)); await open();
  const first = await build(), txt = await waitBar();
  chk(`เปิดมาเห็นชุดเดิมทันที แล้วขึ้นแถบบอก ${v(1)}`, first === `${v(0)} / ${v(0)}` && txt.includes(v(1)), [first, txt]);
  await reloadBtn();
  chk('กดโหลดใหม่ → ได้ชุดใหม่ทั้งชุด', (await build()) === `${v(1)} / ${v(1)}`, await build());
  await p.waitForTimeout(500);
  chk('แถบหายไป · cache ของเวอร์ชันเก่าถูกลบ · ไฟล์ราคายังอยู่', (await bar()) === '' && !(await caches_()).includes('finance-os-' + v(0)) && (await caches_()).includes('finance-os-data'), await caches_());

  console.log('\n═══ แก้ไฟล์โดยไม่ได้เปลี่ยนเลขเวอร์ชัน ═══');
  write('index.html', read('index.html').replace('<title>Personal Tracker</title>', '<title>Hotfix</title>')); await open();
  const t0 = await p.title(), txt2 = await waitBar();
  await reloadBtn();
  chk('เห็นชุดเดิมก่อน → ขึ้นแถบ → โหลดใหม่ได้ไฟล์ที่แก้', t0 === 'Personal Tracker' && !!txt2 && (await p.title()) === 'Hotfix', [t0, txt2, await p.title()]);

  console.log('\n═══ deploy มาไม่ครบชุด (index.html ใหม่ แต่ shared.js ยังเก่า) ═══');
  bump.html(v(2)); bump.sw(v(2)); await open(); await p.waitForTimeout(7000);
  chk('ไม่ติดตั้งชุดที่ปนกัน — ยังใช้ชุดเดิมครบชุด', (await build()) === `${v(1)} / ${v(1)}` && (await bar()) === '', [await build(), await bar()]);
  bump.shared(v(2)); await open();
  chk('ไฟล์มาครบแล้ว → เปิดครั้งถัดไปได้เวอร์ชันใหม่', (await waitBar()).includes(v(2)), await bar());

  console.log('\n═══ ไฟล์ราคาไม่ตอบ ═══');
  S.hang = 'market-data.json';
  const slow = await p.evaluate(async () => { const t = performance.now(), j = await fetch('data/market-data.json', { cache: 'no-cache' }).then(r => r.json()); return { ms: Math.round(performance.now() - t), ok: !!j.prices }; });
  chk('รอไม่เกิน ~4 วิ แล้วใช้ชุดเดิม', slow.ok && slow.ms < 6000, slow);
  chk('ไม่มี page error', !errs.length, errs.slice(0, 3));

  await browser.close(); server.closeAllConnections(); server.close();
})().catch(crash).then(finish);
