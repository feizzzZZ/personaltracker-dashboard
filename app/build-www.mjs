#!/usr/bin/env node
/* ประกอบโฟลเดอร์ www/ ของแอปจากโค้ดเว็บชุดเดียวกัน (../index.html + ../js) + ชั้น native (src/)
     node build-www.mjs                         ใช้ตามปกติ (npm run ios / android เรียกให้)
     node build-www.mjs --selftest              แถมชุดตรวจตัวเอง (เฉพาะ CI — ห้ามใช้กับแอปที่ใช้จริง)
     node build-www.mjs --fake --out <dir>      plugin ปลอม ไว้เปิดใน Chromium (test/test_app_ui.cjs)
   www/ ไม่ถูก commit — สร้างใหม่ทุกครั้ง จึงตรงกับเว็บเวอร์ชันนั้นเสมอ */
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toApp } from './html.mjs';

const APP = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(APP, '..');
const argv = process.argv.slice(2), has = f => argv.includes(f), val = (f, d) => has(f) ? argv[argv.indexOf(f) + 1] : d;
const OUT = path.resolve(val('--out', path.join(APP, 'www'))), fake = has('--fake'), selftest = has('--selftest');

// ── ค่าของผู้ใช้ (ไม่ถูก commit) ──
const cap = JSON.parse(await readFile(path.join(APP, 'capacitor.config.json'), 'utf8'));
const cfgFile = path.resolve(val('--config', path.join(APP, 'config.local.json')));
const local = existsSync(cfgFile) && !selftest ? JSON.parse(await readFile(cfgFile, 'utf8')) : {};
const CID = /^\d{6,}-[a-z0-9]{10,}\.apps\.googleusercontent\.com$/;
const wrong = why => { console.error(`✗ ${path.basename(cfgFile)}: ${why}`); process.exit(1); };
for(const k of ['iosClientId', 'androidClientId']) if(local[k] && (!CID.test(local[k]) || local[k].includes('xxxxxxxx'))) wrong(`${k} ผิดรูปแบบหรือยังเป็นค่าตัวอย่าง — ต้องลงท้ายด้วย .apps.googleusercontent.com`);
const sheetId = String(local.spreadsheetId || '').replace(/^.*\/d\/([\w-]+).*$/, '$1').trim();          // วางมาทั้งลิงก์ก็ได้
if(sheetId && !/^[\w-]{20,}$/.test(sheetId)) wrong('spreadsheetId ผิดรูปแบบหรือยังเป็นค่าตัวอย่าง — วางลิงก์ชีตทั้งลิงก์ก็ได้');
const config = { appId: cap.appId, iosClientId: local.iosClientId || '', androidClientId: local.androidClientId || '', spreadsheetId: sheetId };

// ── ไฟล์ของเว็บ ──
await rm(OUT, { recursive: true, force: true });
await mkdir(path.join(OUT, 'icon'), { recursive: true });
await cp(path.join(WEB, 'js'), path.join(OUT, 'js'), { recursive: true });
for(const f of ['icon-180x180.png', 'icon-192x192.png']) await cp(path.join(WEB, 'icon', f), path.join(OUT, 'icon', f));
const html = toApp(await readFile(path.join(WEB, 'index.html'), 'utf8'), { selftest });
await writeFile(path.join(OUT, 'index.html'), html);
const ver = (await readFile(path.join(WEB, 'js/shared.js'), 'utf8')).match(/APP_BUILD\s*=\s*'(v\d+)'/)[1];

// ── ชั้น native → ไฟล์เดียว · target ตรงกับ iOS 15 / Android WebView ที่แอปรองรับ ──
const plugins = ['@capacitor/core', '@capacitor/app', '@capacitor/filesystem', '@capacitor/share',
  '@aparajita/capacitor-secure-storage', '@aparajita/capacitor-biometric-auth'];
const bundle = (entry, outfile, alias) => build({
  entryPoints: [entry], outfile, bundle: true, format: 'iife', target: ['safari15', 'chrome90'], legalComments: 'none', charset: 'utf8', logLevel: 'warning', absWorkingDir: APP,
  define: { __CONFIG__: JSON.stringify(config), __BUILD__: JSON.stringify(ver), __dirname: '""' }, alias,
});
const swapAll = (names, file) => Object.fromEntries(names.map(n => [n, path.join(APP, 'test', file)]));
await bundle(path.join(APP, 'src/main.js'), path.join(OUT, 'native.js'), fake ? swapAll(plugins, 'fake-plugins.js') : {});
if(selftest) await bundle(path.join(APP, 'test/selftest.js'), path.join(OUT, 'selftest.js'), swapAll(['http', 'fs', 'path'], 'node-stub.js'));

for(const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) if(!existsSync(path.join(OUT, m[1]))) throw new Error('หน้าในแอปอ้างไฟล์ที่ไม่มี: ' + m[1]);
console.log(`✓ www/ จากเว็บ ${ver}${selftest ? ' + ชุดตรวจตัวเอง' : ''}${fake ? ' (plugin ปลอม)' : ''}`
  + (config.iosClientId || config.androidClientId ? ' · ใช้ค่าจาก ' + path.basename(cfgFile) : selftest || fake ? '' : ' · ยังไม่มี config.local.json (กรอกในแอปได้)'));
