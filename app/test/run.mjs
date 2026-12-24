#!/usr/bin/env node
/* เทสต์ทั้งหมดของแอป: npm test — ต้องมี Playwright (ใน CI ลงให้ · เครื่องตัวเอง: npx playwright install chromium)
   สร้างหน้าแอปแบบ plugin ปลอมก่อน แล้วรันทุกส่วนพร้อมกัน พิมพ์ผลเรียงตามลำดับ */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (...a) => new Promise(done => { const p = spawn('node', a, { cwd: APP }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', code => done({ name: a.join(' '), code, out })); });

await mkdir(path.join(APP, 'test/out'), { recursive: true });
await writeFile(path.join(APP, 'test/out/config.json'), JSON.stringify({ iosClientId: '1234567890-iosiosiosios.apps.googleusercontent.com', androidClientId: '1234567890-droiddroiddroid.apps.googleusercontent.com', spreadsheetId: 'MOCKSHEETMOCKSHEETMOCKSHEET1' }));
const built = await Promise.all([run('build-www.mjs', '--fake', '--out', 'test/out/www', '--config', 'none'), run('build-www.mjs', '--fake', '--out', 'test/out/www-cfg', '--config', 'test/out/config.json'),
  run('build-www.mjs', '--selftest', '--out', 'test/out/www-st')]);
if(built.some(b => b.code)){ console.log(built.map(b => b.out).join('')); process.exit(1); }

const results = await Promise.all([
  run('test/test_google.mjs'), run('test/test_contract.mjs'),
  run('test/test_app_ui.cjs', 'ios', '1/3'), run('test/test_app_ui.cjs', 'ios', '2/3'), run('test/test_app_ui.cjs', 'ios', '3/3'), run('test/test_app_ui.cjs', 'android'),
  run('test/rehearse.mjs', 'ios'), run('test/rehearse.mjs', 'android'),
]);
for(const r of results) console.log(`\n━━ ${r.name} ${r.code ? '✗' : '✓'}\n${r.out.trim()}`);
const bad = results.filter(r => r.code).length;
console.log(bad ? `\n✗ ไม่ผ่าน ${bad} จาก ${results.length} ชุด` : `\n✓ ผ่านทั้ง ${results.length} ชุด`); process.exit(bad ? 1 : 0);
