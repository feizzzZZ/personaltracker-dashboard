#!/usr/bin/env node
/* ตัวคุมชุดตรวจบนเครื่องจำลองจริง (GitHub Actions รันให้ — .github/workflows/app.yml)
     node test/device.mjs ios <App.app>        ต้องมี iPhone จำลองที่เปิดอยู่แล้ว (xcrun simctl boot)
     node test/device.mjs android <app.apk>    ต้องมี Android จำลองที่เปิดอยู่แล้ว (adb devices)
   แอปต้องประกอบด้วย build-www.mjs --selftest · แอปรายงานผลทาง console ([SELFTEST] {json} — ดู selftest.js)
   ไฟล์นี้ทำส่วนที่ต้องมีคน: เป็น "Google" ให้หน้าล็อกอิน · ถ่ายภาพ · สแกนหน้า · กดย้อนกลับ · ปิดแล้วเปิดแอปใหม่
   ภาพอยู่ใน test/out/device/ · ใน CI พิมพ์เป็น base64 ลงบันทึกด้วย (อ่านภาพจากบันทึกได้เลย) */
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DIR = path.join(APP, 'test/out/device');
const ID = JSON.parse(readFileSync(path.join(APP, 'capacitor.config.json'), 'utf8')).appId;
// รอแอปเปิดครั้งแรก (iPhone จำลองที่เพิ่งบูตเคยใช้เกือบ 2 นาที) / หลังจากนั้นไม่มีข่าวจากแอปนานเท่านี้ / รวมทั้งหมด = หยุด
const FIRST = 8 * 60e3, QUIET = 150e3, TOTAL = 15 * 60e3;
const CRASH = new RegExp(`Process: ${ID},|Fatal error|Terminating app due to`);       // Android รวมบันทึกของทุกแอป — แอปอื่นในเครื่องจำลองล้มไม่เกี่ยวกับเรา
let OUT = DIR;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sh = async (cmd, ...args) => (await promisify(execFile)(cmd, args, { maxBuffer: 64e6, timeout: 180e3, encoding: 'buffer' })).stdout;
const text = async (...a) => (await sh(...a)).toString('utf8').trim();

// หน้าล็อกอินแทน Google: ได้คำขอแล้วส่งกลับเข้าแอปทันที เหมือน Google หลังผู้ใช้กดยินยอม · /shot = ตอบ 200 เมื่อถ่ายภาพนั้นเสร็จ (202 = ยัง ถามใหม่)
const taken = new Set(); let asked = 0;                                               // asked = แอปมาถามครั้งล่าสุด (รอภาพอยู่ ไม่ได้เงียบ)
const google = async (q, r) => {
  const u = new URL(q.url, 'http://localhost');
  if(u.pathname === '/shot'){ const name = u.searchParams.get('name'), end = Date.now() + 20e3; asked = Date.now(); while(!taken.has(name) && Date.now() < end) await sleep(100); r.writeHead(taken.has(name) ? 200 : 202); return r.end(); }
  if(u.pathname !== '/auth'){ r.writeHead(404); return r.end(); }
  console.log('  · เบราว์เซอร์ของระบบเปิดหน้าล็อกอิน: ' + String(q.headers['user-agent']).slice(0, 160));
  r.writeHead(302, { Location: `${u.searchParams.get('redirect_uri')}?state=${encodeURIComponent(u.searchParams.get('state'))}&code=selftest` }); r.end();
};

const devices = {
  ios: {
    async prepare(app){
      const key = path.join(OUT, 'key.pem'), crt = path.join(OUT, 'cert.pem');
      await sh('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-addext', 'extendedKeyUsage=serverAuth', '-keyout', key, '-out', crt);
      await sh('xcrun', 'simctl', 'keychain', 'booted', 'add-root-cert', crt);
      https.createServer({ key: readFileSync(key), cert: readFileSync(crt) }, google).listen(8443);
      await sh('xcrun', 'simctl', 'install', 'booted', app);
      // Face ID: มีใบหน้าลงทะเบียนไว้ + อนุญาตให้แอปใช้แล้ว (คำถามครั้งแรกของ iOS ไม่มีใครกดให้ใน CI)
      const note = (...a) => sh('xcrun', 'simctl', 'spawn', 'booted', 'notifyutil', ...a);
      await note('-s', 'com.apple.BiometricKit.enrollmentChanged', '1'); await note('-p', 'com.apple.BiometricKit.enrollmentChanged');
      const udid = Object.values(JSON.parse(await text('xcrun', 'simctl', 'list', 'devices', 'booted', '-j')).devices).flat()[0].udid;
      const db = path.join(homedir(), 'Library/Developer/CoreSimulator/Devices', udid, 'data/Library/TCC/TCC.db');
      await sh('sqlite3', db, `INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, flags) VALUES ('kTCCServiceFaceID', '${ID}', 0, 2, 2, 1, 0);`)
        .catch(e => console.log('  · ตั้งสิทธิ์ Face ID ล่วงหน้าไม่ได้: ' + String(e.stderr || e.message).trim()));
      // หน้าต่างสแกนขึ้นช้าเร็วไม่แน่นอน → ยื่นหน้าซ้ำจนแอปบอกว่าจบแล้ว · ไม่ถี่ เพราะคำสั่งนี้เองก็แย่งเครื่องตอนหน้าสแกนกำลังขึ้น (iOS รอแค่ 5 วิ)
      this.face = async () => { for(let i = 0; i < 9 && !this.scanned; i++){ await sleep(4000); if(!this.scanned) await note('-p', 'com.apple.BiometricKit_Sim.pearl.match'); } };
    },
    why: () => text('xcrun', 'simctl', 'spawn', 'booted', 'log', 'show', '--last', '6m', '--info', '--style', 'compact', '--predicate',
      `process == "coreauthd" OR process == "biometrickitd" OR subsystem == "com.apple.LocalAuthentication" OR (process == "tccd" AND eventMessage CONTAINS "FaceID")`),
    start(on){ this.proc = follow('xcrun', ['simctl', 'launch', '--console-pty', '--terminate-running-process', 'booted', ID], on); },
    async stop(){ this.proc.closing = true; await sh('xcrun', 'simctl', 'terminate', 'booted', ID).catch(() => {}); },
    async shoot(name){ const png = path.join(OUT, name + '.png'); await sh('xcrun', 'simctl', 'io', 'booted', 'screenshot', png); return small(png, name); },
    back: async () => {},
    async pdf(m){ const f = path.join(OUT, 'report.pdf'); copyFileSync(new URL(m.uri), f); return small(f, 'report'); },
    crash(){ const d = path.join(homedir(), 'Library/Logs/DiagnosticReports'); try{ const f = readdirSync(d).filter(x => /^App/.test(x)).map(x => path.join(d, x)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]; return f ? readFileSync(f, 'utf8').slice(0, 5000) : ''; }catch{ return ''; } },
  },
  android: {
    async prepare(apk){
      http.createServer(google).listen(8080); await sh('adb', 'reverse', 'tcp:8080', 'tcp:8080');
      // Chrome ในเครื่องจำลองเพิ่งเปิดครั้งแรก: ข้ามหน้าต้อนรับ ไม่งั้นหน้าล็อกอินไม่ขึ้น
      const f = path.join(OUT, 'chrome-command-line'); writeFileSync(f, '_ --disable-fre --no-default-browser-check --no-first-run\n');
      await sh('adb', 'push', f, '/data/local/tmp/chrome-command-line'); await sh('adb', 'shell', 'chmod 644 /data/local/tmp/chrome-command-line; am set-debug-app --persistent com.android.chrome').catch(() => {});
      // เครื่องที่เพิ่งบูตยังไม่ต่อเน็ต ข้อ "เน็ตจริง" จะตกทั้งที่แอปไม่ผิด → รอจนหาชื่อโฮสต์เจอ (ไม่เกิน ~1.5 นาที)
      let tries = 0; while(tries++ < 30 && !/^ping [\w.-]+ ?\(/i.test(await text('adb', 'shell', 'ping -c1 -W1 oauth2.googleapis.com 2>&1 | head -1').catch(() => ''))) await sleep(2000);
      console.log(`  · เน็ตของเครื่องจำลอง: ${tries > 30 ? 'ยังไม่มา — ลองต่อ' : 'พร้อม (เช็ก ' + tries + ' ครั้ง)'}`);
      await sh('adb', 'install', '-r', '-t', apk); await sh('adb', 'logcat', '-c').catch(() => {});
      console.log('  · WebView: ' + (await text('adb', 'shell', 'dumpsys webviewupdate | grep -m1 "Current WebView package"').catch(() => '?')));
    },
    async start(on){
      if(!this.proc) this.proc = follow('adb', ['logcat', '-v', 'raw', 'Capacitor/Console:V', 'AndroidRuntime:E', 'Capacitor:E', '*:S'], on);
      await sh('adb', 'shell', 'am', 'start', '-W', '-n', `${ID}/.MainActivity`);
    },
    stop: () => sh('adb', 'shell', 'am', 'force-stop', ID),
    async shoot(name){ const png = path.join(OUT, name + '.png'); writeFileSync(png, await sh('adb', 'exec-out', 'screencap', '-p')); return png; },
    back: () => sh('adb', 'shell', 'input', 'keyevent', '4'),
    crash: () => '',
    async why(){
      const stack = await text('adb', 'shell', 'dumpsys activity activities | grep -E "ResumedActivity|\\* Hist|\\* Task"; pm list packages | grep -iE "chrome|browser|webview"; cmd package query-activities --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d http://localhost:8080/');
      const log = (await text('adb', 'logcat', '-d', '-v', 'time')).split('\n').filter(l => /ActivityTaskManager|ActivityManager|F\/(libc|DEBUG)|chrom|CustomTab|loopback|BackgroundActivity/i.test(l) && !/Capacitor|WebViewFactory|cr_Child|SplitCompat/.test(l));
      return stack + '\n' + log.slice(-220).join('\n');
    },
  },
};
// ภาพเล็กพอจะพิมพ์ลงบันทึก · PDF = หน้าแรก (sips มากับ macOS)
async function small(src, name){ const f = path.join(OUT, name + '.jpg'); await sh('sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '-Z', '1100', src, '--out', f); return f; }

const tail = [];
function follow(cmd, args, on){
  const p = spawn(cmd, args); let buf = '';
  const eat = d => { buf += d; const l = buf.split(/\r?\n/); buf = l.pop(); for(const x of l){ appendFileSync(path.join(OUT, 'device.log'), x + '\n'); on.line(x);
    if(!/SecureStorage internalGetItem|TO JS {"data":null}/.test(x) && tail.push(x.slice(0, 400)) > 200) tail.shift(); } };
  p.stdout.setEncoding('utf8').on('data', eat); p.stderr.setEncoding('utf8').on('data', eat);
  p.on('close', () => { if(!p.closing) on.exit(); }); return p;
}
const show = f => { const b = readFileSync(f).toString('base64');
  console.log(`::group::ภาพ ${path.basename(f)}\n[IMG ${path.basename(f)}]\n${b.replace(/(.{4000})/g, '$1\n')}\n[/IMG]\n::endgroup::`); };

export async function drive(d, file, { first = FIRST, quiet = QUIET, total = TOTAL, pause = 1800, out = DIR, images = !!process.env.CI } = {}){
  OUT = out; rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
  const n = { ok: 0, fail: 0 }; let began, last, heard = false, finish; const over = new Promise(r => { finish = r; });
  const problem = why => { n.fail++; console.log('  ✗ ' + why); finish(why); };
  const act = {
    ok: m => { n.ok++; console.log('  ✓ ' + m.name); }, fail: m => { n.fail++; console.log(`  ✗ ${m.name}${m.detail ? '  ' + m.detail : ''}`); },
    info: m => console.log(`  · ${m.name}: ${m.detail}`), phase: m => console.log(`\n═══ เปิดแอปครั้งที่ ${m.n} ═══`),
    shot: async m => { try{ const f = await d.shoot(m.name); if(images) show(f); }catch(e){ console.log(`  · ถ่ายภาพ ${m.name} ไม่ได้: ${String(e.stderr || e.message).trim()}`); }finally{ taken.add(m.name); } }, pdf: async m => { if(d.pdf) show(await d.pdf(m)); }, done: () => finish(),
    need: async m => { if(m.what === 'relaunch'){ await d.stop(); await sleep(pause); await d.start(on); } else { await sleep(pause); await d[m.what](); } },
  };
  let chain = Promise.resolve();
  const on = {
    line(l){
      if(CRASH.test(l)) problem('แอปล้ม: ' + l);
      const i = l.indexOf('[SELFTEST] {'); if(i < 0) return; last = Date.now(); if(!heard){ heard = true; began = last; }
      let m; try{ m = JSON.parse(l.slice(i + 11)); }catch{ return problem('อ่านผลไม่ออก: ' + l.slice(0, 300)); }
      if(m.t === 'need' || m.t === 'got') d.scanned = m.t === 'got'; if(m.t === 'got') return;      // ไม่ต่อคิว: d.face กำลังรอคำนี้อยู่
      chain = chain.then(() => act[m.t](m)).catch(e => problem(`${m.t} ${m.name || m.what || ''}: ${String(e.stderr || e.message).trim()}`));
    },
    exit: () => problem('แอปปิดไปเอง'),
  };
  await d.prepare(file); began = last = Date.now(); await d.start(on);          // นับเวลาหลังเตรียมเครื่องเสร็จ — iPhone จำลองที่เพิ่งบูตใช้เวลาเตรียมหลายนาทีได้
  const watch = setInterval(() => { const why = Date.now() - Math.max(last, asked) > (heard ? quiet : first) ? (heard ? 'แอปเงียบไปนานเกิน' : 'แอปไม่ขึ้น') : Date.now() - began > total ? 'ใช้เวลานานเกิน' : ''; if(why){ clearInterval(watch); problem(why); } }, 1000);
  await over; clearInterval(watch); await chain;
  if(n.fail){ await d.shoot('last').then(f => images && show(f)).catch(() => {}); console.log('::group::บันทึกช่วงท้ายของแอป\n' + tail.join('\n') + '\n' + d.crash() + '\n::endgroup::');
    if(d.why) console.log('::group::บันทึกของระบบ\n' + (await d.why().catch(e => e.message)).split('\n').slice(-260).map(x => x.slice(0, 420)).join('\n') + '\n::endgroup::'); }
  await d.stop().catch?.(() => {});
  console.log(`\n${n.fail ? '✗' : '✓'} ผ่าน ${n.ok} ข้อ · ไม่ผ่าน ${n.fail} ข้อ · ${Math.round((Date.now() - began) / 1000)} วินาที`); return n;
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  const n = await drive(devices[process.argv[2]], path.resolve(process.argv[3]));
  process.stdout.write('', () => process.exit(n.fail || !n.ok ? 1 : 0));          // บน macOS บันทึกท้าย ๆ หายถ้าไม่รอให้พิมพ์ออกไปหมดก่อน
}
