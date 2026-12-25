#!/usr/bin/env node
/* ซ้อมชุดตรวจตัวเอง (selftest.js + device.mjs) ใน Chromium ก่อนใช้กับเครื่องจำลองจริงใน CI — รอบจริงใช้เวลาหลายนาที
     node build-www.mjs --selftest --out test/out/www-st && node test/rehearse.mjs ios|android
   ใช้ native-bridge.js และตัวห่อ plugin ของจริง ปลอมเฉพาะฝั่ง Swift/Java (ฟังก์ชัน native ด้านล่าง) */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drive } from './device.mjs';

const require = createRequire(import.meta.url), { chromium } = require('playwright'), T = require('./phone.cjs');
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), platform = process.argv[2] || 'ios', ios = platform === 'ios';
const bridge = readFileSync(path.join(APP, ios ? 'node_modules/@capacitor/ios/Capacitor/Capacitor/assets/native-bridge.js' : 'node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js'), 'utf8');
const HEADERS = {
  App: ['getInfo', 'getState', 'minimizeApp', 'exitApp', 'getLaunchUrl'], SecureStorage: ['setSynchronizeKeychain', 'internalGetItem', 'internalSetItem', 'internalRemoveItem', 'internalClearItemsWithPrefix', 'internalGetPrefixedKeys'],
  BiometricAuthNative: ['checkBiometry', 'internalAuthenticate'], Filesystem: ['writeFile', 'readFile', 'stat'], Share: ['share', 'canShare'], SystemBars: ['setStyle', 'show', 'hide'],
  CapacitorHttp: ['request', 'get', 'post'], FinanceNative: ['signIn', 'exportPdf', 'isNewInstall'],
};
const headers = Object.entries(HEADERS).map(([name, m]) => ({ name, methods: [...m.map(x => ({ name: x, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }, { name: 'removeAllListeners', rtype: 'promise' }] }));

const web = await T.startServer(), browser = await chromium.launch(), ctx = await browser.newContext({ ...T.PHONE, userAgent: ios ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' : undefined, serviceWorkers: 'block' });
const store = new Map(), files = {}, subs = {}; let page, installed = false, face, scans = 0, on;
const fire = (key, data) => (subs[key] || []).forEach(id => page.evaluate(r => Capacitor.fromNative(r), { callbackId: id, success: true, save: true, data }));
const signin = u => { const q = new URL(u).searchParams; return `${q.get('redirect_uri')}?state=${encodeURIComponent(q.get('state'))}&code=selftest`; };
const native = {
  'App.getState': () => ({ isActive: true }),
  'SecureStorage.internalGetItem': o => ({ data: store.has(o.prefixedKey) ? store.get(o.prefixedKey) : null }), 'SecureStorage.internalSetItem': o => { store.set(o.prefixedKey, o.data); },
  'SecureStorage.internalRemoveItem': o => ({ success: store.delete(o.prefixedKey) }), 'FinanceNative.isNewInstall': () => { const fresh = !installed; installed = true; return { fresh }; },
  'FinanceNative.signIn': o => ({ url: signin(o.url) }), 'FinanceNative.exportPdf': () => ios ? { uri: 'file:///tmp/report.pdf', pages: 2 } : {},
  'BiometricAuthNative.checkBiometry': () => ({ isAvailable: ios, strongBiometryIsAvailable: ios, biometryType: ios ? 2 : 0, biometryTypes: ios ? [2] : [], deviceIsSecure: ios, reason: '', code: '' }),
  'BiometricAuthNative.internalAuthenticate': () => new Promise((r, no) => { if(scans++) face = r; else no(new Error('Authentication failure.')); }), 'Share.share': () => new Promise(() => {}), 'CapacitorHttp.request': () => ({ status: 400, data: {}, headers: {}, url: '' }),      // สแกนครั้งแรกไม่ผ่าน → ต้องกดใหม่
  'Filesystem.writeFile': o => { files['file:///cache/' + o.path] = Buffer.from(o.data, 'base64').toString('utf8'); return { uri: 'file:///cache/' + o.path }; },
  'Filesystem.readFile': o => ({ data: files[o.path] }), 'Filesystem.stat': o => ({ size: 9999, uri: o.path }),
};
await ctx.exposeBinding('__post', async ({ page: from }, raw) => {
  const m = typeof raw === 'string' ? JSON.parse(raw) : raw, { callbackId, pluginId, methodName, options } = m, key = pluginId + '.' + methodName;
  if(m.type === 'js.error' || pluginId === 'Console') return;
  if(methodName === 'addListener'){ (subs[`${pluginId}.${options.eventName}`] ||= []).push(callbackId); return; }
  if(methodName === 'removeListener') return;
  const r = { callbackId, pluginId, methodName, success: true }; try{ r.data = await (native[key] || (() => undefined))(options); }catch(e){ r.success = false; r.error = { message: e.message }; }
  await from.evaluate(x => Capacitor.fromNative(x), r).catch(() => {});
});
await ctx.addInitScript(({ ios, headers, bridge }) => {
  if(ios) window.webkit = { messageHandlers: { bridge: { postMessage: m => { window.__post(m); } } } }; else window.androidBridge = { postMessage: m => { window.__post(m); } };
  window.Capacitor = { DEBUG: true, isLoggingEnabled: false, Plugins: {}, PluginHeaders: headers }; window.CapacitorNativeConfig = { cookiesEnabled: false, httpEnabled: false };
  window.__fast = true; if(ios) delete Navigator.prototype.serviceWorker; (0, eval)(bridge);
  new MutationObserver((_, o) => { if(document.documentElement){ document.documentElement.style.setProperty('--safe-area-inset-top', '59px'); o.disconnect(); } }).observe(document, { childList: true });
}, { ios, headers, bridge });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, rt => { const u = rt.request().url(), send = (status, body) => rt.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body });
  if(u.startsWith('https://sheets.googleapis.com/')) return rt.request().method() === 'OPTIONS' ? send(200, '') : send(401, '{}');
  if(u.startsWith('https://oauth2.googleapis.com/')) return send(400, '{"error":"invalid_request"}');
  for(const b of [T.SITE, T.RAW]) if(u.startsWith(b + 'data/')) return send(200, readFileSync(path.join(T.ROOT, u.slice(b.length).split('?')[0])));
  return rt.abort(); });

const phone = {
  async prepare(){}, crash: () => '', back: async () => {}, face: async () => { for(let i = 0; i < 100 && !phone.scanned; i++){ if(face) face(); await new Promise(r => setTimeout(r, 100)); } },
  async start(h){ on = h; for(const k in subs) delete subs[k]; page = await ctx.newPage(); page.on('console', m => on.line(m.text())); page.on('pageerror', e => on.line('pageerror: ' + e.message)); await page.goto(web.url + 'app/test/out/www-st/index.html'); },
  async stop(){ if(page && !page.isClosed()) await page.close(); },
  async shoot(name){ const f = path.join(APP, 'test/out/device-' + platform, name + '.png'); await page.screenshot({ path: f }); return f; },
};
const n = await drive(phone, '', { quiet: 40e3, total: 120e3, pause: 300, out: path.join(APP, 'test/out/device-' + platform), images: false });
await browser.close(); web.close(); process.exit(n.fail || n.ok < 25 ? 1 : 0);
