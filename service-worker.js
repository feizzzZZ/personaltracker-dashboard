/* Finance OS — service worker (v94 เขียนใหม่)
 *
 * แอปเปิดจากไฟล์ในเครื่องทันที แล้วค่อยเช็คของใหม่เบื้องหลัง
 *   ตัวแอป (index.html + js)  เก็บเป็น "ชุด" ต่อหนึ่งเวอร์ชัน · เปิดจากชุดนี้เสมอ
 *   data/*.json              ถามเน็ตก่อน รอไม่เกิน 4 วิ แล้วใช้ชุดล่าสุดที่เก็บไว้
 *   Google Fonts             เก็บถาวรหลังใช้ครั้งแรก
 *   ที่เหลือ (Google Sheets · Binance · docs/)  ไม่ยุ่ง
 *
 * เวอร์ชันใหม่มาอย่างไร
 *   เบราว์เซอร์เช็คไฟล์นี้ทุกครั้งที่เปิดแอป (ลงทะเบียนด้วย updateViaCache:'none') → CACHE_NAME เปลี่ยน = ติดตั้งชุดใหม่ทั้งชุด
 *   → บอกหน้าที่เปิดอยู่ให้ขึ้นแถบ "มีเวอร์ชันใหม่ · โหลดใหม่" · ไม่กดก็ได้ เปิดครั้งหน้าเป็นชุดใหม่เอง
 *
 * บทเรียนที่ห้ามพลาดซ้ำ
 *   v45 — index.html ใหม่ + shared.js เก่า ทำงานคู่กัน = Sync ล้ม หน้าหนี้ขึ้น ฿0 โดยไม่มี error
 *         → เก็บทั้งชุดพร้อมกัน และตรวจเลขเวอร์ชันของสองไฟล์ให้ตรงกับไฟล์นี้ก่อนเสมอ (loadShell) ไม่ตรง = ไม่ติดตั้ง ใช้ชุดเดิมต่อ
 *   v40 — ไฟล์รูปหายไฟล์เดียวแล้ว install ล้มทั้งชุด = ออฟไลน์พังเงียบ ๆ → ไฟล์ที่ไม่ใช่โค้ดหายได้ แค่ข้าม
 *   v41 — ห้ามคืน index.html ให้คำขอที่รอ JSON (SyntaxError "Unexpected token <") → คืน 504 ตรง ๆ
 *   v94 — แก้ไฟล์โดยลืมเปลี่ยนเลขเวอร์ชัน = ผู้ใช้ไม่มีวันเห็น → refreshShell เทียบทั้งชุดกับของจริงหลังเปิดแอปทุกครั้ง
 */
const CACHE_NAME = 'finance-os-v94';     // = APP_BUILD ใน js/shared.js — เปลี่ยนทุกครั้งที่ออกเวอร์ชัน (tests/check_build.cjs ตรวจ)
const BUILD      = CACHE_NAME.replace('finance-os-', '');
const DATA_CACHE = 'finance-os-data';    // ราคา/แจ้งเตือนล่าสุด — ไม่ผูกกับเวอร์ชัน: เพิ่งอัปเดตแอปก็ยังเปิดแบบไม่มีเน็ตได้
const FONT_CACHE = 'finance-os-fonts';
const BASE = '/personaltracker-dashboard';
const HOME = BASE + '/index.html';

// ไฟล์ของแอป — ทุก <script src> ใน index.html ต้องอยู่ในนี้ (tests/check_build.cjs ตรวจ)
// splash/*.png ไม่อยู่ในนี้โดยตั้งใจ: iOS อ่านก่อน service worker ทำงาน และเครื่องหนึ่งใช้จริงไฟล์เดียวจาก 30
const SHELL_FILES = [
  BASE + '/index.html',
  BASE + '/js/i18n.js',
  BASE + '/js/shared.js',
  BASE + '/js/vault.js',
  BASE + '/js/autobot.js',
  BASE + '/js/liveport.js',
  BASE + '/js/vendor/chart-4.4.1.umd.js',
  BASE + '/manifest.json',
  BASE + '/icon/icon-192x192.png',
  BASE + '/icon/icon-512x512.png',
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tell = msg => self.clients.matchAll({ type: 'window' }).then(cs => cs.forEach(c => c.postMessage(msg)));

// ดึงแอปทั้งชุด · โค้ดต้องครบและเป็นเวอร์ชันเดียวกับไฟล์นี้ ไม่งั้น throw (หลัง deploy ใหม่ ๆ GitHub Pages อาจยังส่งไฟล์เก่าปนใหม่ → ลองใหม่ครั้งหน้า)
async function loadShell(mode) {
  const got = await Promise.all(SHELL_FILES.map(async url => {
    try { const res = await fetch(url, { cache: mode }); return { url, res: res.ok ? res : null, why: 'HTTP ' + res.status }; }
    catch (e) { return { url, res: null, why: e.message }; }
  }));
  const gone = got.filter(x => !x.res);
  if (gone.some(x => /\.(html|js)$/.test(x.url))) throw new Error('โหลดโค้ดไม่ครบ: ' + gone.map(x => x.url + ' ' + x.why).join(', '));
  if (gone.length) console.warn('[SW] ข้ามไฟล์ที่หาไม่เจอ:', gone.map(x => x.url + ' ' + x.why));
  const build = async (url, re) => ((await got.find(x => x.url === url).res.clone().text()).match(re) || [])[1];
  const html = await build(HOME, /EXPECTED_SHARED_BUILD = '(v\d+)'/), shared = await build(BASE + '/js/shared.js', /APP_BUILD = '(v\d+)'/);
  if (html !== BUILD || shared !== BUILD) throw new Error(`คนละเวอร์ชัน: index.html ${html} · shared.js ${shared} · service worker ${BUILD}`);
  return got.filter(x => x.res);
}
async function saveShell(got) {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(got.map(x => cache.put(x.url, x.res)));
}

self.addEventListener('install', event => {
  event.waitUntil(loadShell('reload').then(saveShell).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = [CACHE_NAME, DATA_CACHE, FONT_CACHE];
    await Promise.all((await caches.keys()).filter(k => k.startsWith('finance-os-') && !keep.includes(k)).map(k => caches.delete(k)));
    await self.clients.claim();
    await tell({ type: 'app-updated', build: BUILD });      // หน้าที่เป็นเวอร์ชันนี้อยู่แล้วไม่ขึ้นแถบ (เทียบ APP_BUILD)
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { event.respondWith(font(event)); return; }
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE + '/')) return;
  const path = url.pathname === BASE + '/' ? HOME : url.pathname;     // ไม่สน ?query — ลิงก์ตั้งค่า/แจ้งเตือนเปิดหน้าเดียวกัน
  if (path.startsWith(BASE + '/data/')) event.respondWith(freshJson(event, path));
  else if (SHELL_FILES.includes(path)) event.respondWith(shell(event, path));
});

// ตัวแอป: จากเครื่องทันที · หายไปจากเครื่อง (ระบบล้างที่เก็บ) → เน็ต แล้วเก็บชุดใหม่
async function shell(event, path) {
  const hit = await (await caches.open(CACHE_NAME)).match(path);
  // รอ 5 วิ: หน้านี้ขอไฟล์ js ครบจากชุดเดิมก่อนแล้วค่อยเปลี่ยนชุด (ไม่งั้นได้ html เก่า + js ใหม่)
  if (path === HOME) event.waitUntil(sleep(5000).then(() => refreshShell(!hit)).catch(e => console.log('[SW] refresh:', e.message)));
  return hit || fetch(event.request);
}
// เลขเวอร์ชันเดิมแต่เนื้อไฟล์เปลี่ยน (แก้ด่วนโดยไม่ได้เปลี่ยนเลข) → เปลี่ยนทั้งชุด · ไม่มีอะไรเปลี่ยน = เซิร์ฟเวอร์ตอบ 304 ไม่กี่ร้อยไบต์
async function refreshShell(refill) {
  if (!refill && !(await caches.has(CACHE_NAME))) return;             // มี service worker เวอร์ชันใหม่ทำงานแทนแล้ว
  const got = await loadShell('no-cache'), cache = await caches.open(CACHE_NAME);
  const diff = await Promise.all(got.map(async x => { const old = await cache.match(x.url); return !old || (await old.text()) !== (await x.res.clone().text()); }));
  if (!diff.includes(true)) return;
  await saveShell(got);
  if (!refill) await tell({ type: 'app-updated', build: BUILD, changed: true });
}

// ไฟล์ราคา/แจ้งเตือน: ของใหม่ก่อน แต่เน็ตช้าไม่ทำให้หน้าค้าง (มาช้ากว่า 4 วิ → ใช้ชุดเดิม ของใหม่เก็บไว้รอบหน้า)
async function freshJson(event, path) {
  const cache = await caches.open(DATA_CACHE), tag = r => r.headers.get('etag') || r.headers.get('last-modified');
  let saved = null;
  const net = fetch(event.request).then(res => {
    if (res.ok) { const copy = res.clone(); saved = cache.match(path).then(old => (old && tag(old) && tag(old) === tag(copy)) || cache.put(path, copy)); }
    return res;
  });
  event.waitUntil(net.then(() => saved).catch(() => {}));
  const res = await Promise.race([net, sleep(4000)]).catch(() => null);
  if (res && (res.ok || res.status === 404)) return res;               // 404 = ยังไม่มีไฟล์นี้จริง ๆ
  return (await cache.match(path)) || res || net.catch(() => new Response(
    JSON.stringify({ error: 'offline', message: 'ไม่มีข้อมูลใน cache และเชื่อมต่อไม่ได้' }),
    { status: 504, statusText: 'Gateway Timeout', headers: { 'Content-Type': 'application/json' } }));
}

// <link> ธรรมดาเป็นคำขอแบบ no-cors → คำตอบ "opaque" ที่เก็บไม่ได้ (v93 ฟอนต์จึงไม่เคยถูกเก็บเลย) · Google Fonts เปิด CORS → ขอแบบ cors
async function font(event) {
  const cache = await caches.open(FONT_CACHE), url = event.request.url, hit = await cache.match(url);
  if (hit) return hit;
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (res.ok) event.waitUntil(cache.put(url, res.clone()));
  return res;
}

// หน้าแอปถามหาของใหม่เอง (เปิดค้างไว้เกินชั่วโมง) · 'SKIP_WAITING' = หน้ารุ่นเก่ากว่า v94
self.addEventListener('message', event => {
  const d = event.data;
  if (d === 'SKIP_WAITING') self.skipWaiting();
  if (d && d.type === 'refresh') event.waitUntil(refreshShell(false).catch(e => console.log('[SW] refresh:', e.message)));
});

// ══ v67 — Web Push (แทน LINE) ═════════════════════════════════════════
// ตัวส่งคือ GitHub Actions (scripts/notify_store.py · pywebpush) · payload เข้ารหัสแบบ Web Push มาตรฐาน
// เนื้อหาเต็มอยู่ใน notifications.enc.json — ที่นี่แสดงแค่หัวข้อ + ตัวอย่าง แล้วบอกหน้าที่เปิดอยู่ให้รีเฟรช inbox
const PUSH_ICON = BASE + '/icon/icon-192x192.png';
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; }
  catch (e) { d = { title: 'FinanceTracker', body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'FinanceTracker';
  const opts = {
    body: d.body || '',
    icon: PUSH_ICON, badge: PUSH_ICON,
    tag: 'finos-' + (d.kind || 'system'),      // หมวดเดียวกันแทนที่อันเก่า ไม่กองเต็มจอล็อก
    renotify: true,
    data: { url: d.url || (BASE + '/#notify'), id: d.id || null },
  };
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, opts),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(cs => cs.forEach(c => c.postMessage({ type: 'notif-refresh' }))),
  ]));
});

// v67.2 — browser เปลี่ยน/ยกเลิก subscription เอง (นาน ๆ ครั้ง) → ลงทะเบียนต่อด้วยกุญแจเดิมทันที
// endpoint ใหม่ยังต้องคัดลอกไป secret: หน้าแอปตรวจตอนเปิด (ntCheckPush) แล้วเตือนในกล่องแจ้งเตือน
self.addEventListener('pushsubscriptionchange', event => {
  const old = event.oldSubscription;
  const key = old && old.options && old.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(
    self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      .catch(e => console.warn('[SW] resubscribe failed', e))
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || (BASE + '/#notify'),
                         self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
      for (const c of cs) {
        if (c.url.startsWith(self.registration.scope)) {
          c.postMessage({ type: 'notif-open' });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
