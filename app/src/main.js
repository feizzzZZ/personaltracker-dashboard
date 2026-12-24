/* จุดเริ่มของชั้น native — build-www.mjs รวมทั้งโฟลเดอร์นี้เป็น www/native.js แล้วใส่แทนสคริปต์ล็อกอินของ Google ใน <head>
   จึงรันก่อนสคริปต์หลักของเว็บ (ตัวแทน google / fetch / window.open ต้องพร้อมก่อน) และได้ DOMContentLoaded เป็นตัวแรก
   (ตอนนั้นฟังก์ชันของเว็บมีครบแล้ว แต่ยังไม่มีใครเรียก → แทนที่ได้ทัน) · โค้ดเว็บไม่ถูกแก้แม้แต่บรรทัดเดียว */
import { Capacitor, CapacitorHttp, SystemBars, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { SecureStorage, KeychainAccess } from '@aparajita/capacitor-secure-storage';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { createGoogle } from './google.js';
import { installDataFetch } from './data.js';
import { installFiles } from './files.js';
import { installUnlock } from './unlock.js';
import { createKeep, installShell } from './shell.js';

const win = window, platform = Capacitor.getPlatform();
const Native = registerPlugin('FinanceNative');
const L = (th, en) => win.I18N && win.I18N.lang === 'en' ? en : th;
const say = (th, en) => win.alert(L(th, en));
/* eslint-disable no-undef */
const CONFIG = __CONFIG__, BUILD = __BUILD__;               // build-www.mjs ใส่ให้

// ที่เก็บลับของระบบ: Keychain (iOS) · Keystore (Android) — เฉพาะเครื่องนี้ ไม่ขึ้น iCloud
const secrets = {
  get: k => SecureStorage.get(k, false).catch(e => { console.warn('[app] secret', k, e.message); return null; }),
  set: (k, v) => SecureStorage.set(k, v, false, false, k === 'vaultKey' ? KeychainAccess.whenPasscodeSetThisDeviceOnly : KeychainAccess.whenUnlockedThisDeviceOnly),
  remove: k => SecureStorage.remove(k).catch(() => false),
};

let bootDone; const ready = new Promise(r => { bootDone = r; });
let unlock = null;

// iOS: แผ่นล็อกอินของระบบ (ASWebAuthenticationSession) · Android: Custom Tab แล้วกลับเข้าแอปด้วยลิงก์
async function openSignIn({ url, redirect, fresh }){
  if(platform === 'ios'){
    try{ return (await Native.signIn({ url, scheme: redirect.split(':')[0], fresh: !!fresh })).url; }
    catch(e){ throw Object.assign(new Error(e.message), { type: e.code === 'CANCELED' ? 'popup_closed' : 'popup_failed_to_open' }); }
  }
  const subs = [];
  try{
    return await new Promise((resolve, reject) => {
      const closed = () => reject(Object.assign(new Error('closed'), { type: 'popup_closed' }));
      const add = (src, ev, fn) => src.addListener(ev, fn).then(h => subs.push(h));
      Promise.all([
        add(App, 'appUrlOpen', e => { if(String(e.url).startsWith(redirect)) resolve(e.url); }),
        add(Browser, 'browserFinished', () => setTimeout(closed, 1000)),   // ลิงก์กลับแอปมาถึงหลังหน้าต่างปิดเล็กน้อยได้
      ]).then(() => Browser.open({ url })).catch(e => reject(Object.assign(e, { type: 'popup_failed_to_open' })));
    });
  }finally{ subs.forEach(h => h.remove()); }
}

const google = createGoogle({
  platform, appId: CONFIG.appId, secrets, openSignIn, say, ready, fetch: win.fetch.bind(win),
  locked: () => !!(win.Vault && win.Vault.exists() && !win.Vault.isUnlocked()),
  confirmOwner: () => unlock.confirmOwner(),
  revoke: token => CapacitorHttp.post({ url: 'https://oauth2.googleapis.com/revoke', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    data: 'token=' + encodeURIComponent(token), connectTimeout: 10000, readTimeout: 10000 }),
});
const keep = createKeep(win, { secrets, forgetGoogle: google.forget,
  Native: { platform, isNewInstall: () => Native.isNewInstall() },
  defaults: { gs_client_id: platform === 'ios' ? CONFIG.iosClientId : CONFIG.androidClientId, gs_sheet_id: CONFIG.spreadsheetId } });

win.google = { accounts: { oauth2: google.api } };
installDataFetch(win);
installFiles(win, { Filesystem, Share, Native, say });
unlock = installUnlock(win, { Bio: BiometricAuth, secrets, wipe: keep.wipe, ready, L });
const shell = installShell(win, { App, SystemBars, keep, platform, L, say, build: BUILD });
if(platform === 'android') delete win.Navigator.prototype.serviceWorker;       // ไฟล์อยู่ในแอปแล้ว ไม่ต้องมี service worker (iOS ไม่มีอยู่แล้ว)

SecureStorage.setKeyPrefix('financeos_').then(keep.boot).catch(e => console.error('[app] boot:', e.message)).then(bootDone);

win.document.addEventListener('DOMContentLoaded', () => {
  shell.hook(); unlock.hook();
  /* ออกจากระบบ / ลืมรหัสผ่าน → ทิ้ง refresh token ด้วย · gsClearToken ถูกเรียกตอน token หมดอายุกลางคันเหมือนกัน
     (ตอนนั้นห้ามทิ้ง) จึงดูว่ามาจากสองปุ่มนี้หรือไม่ — ทั้งสองปุ่มถามยืนยันก่อน แล้วเรียก gsClearToken เฉพาะเมื่อผู้ใช้ตกลง */
  let leaving = false; const clear = win.gsClearToken;
  win.gsClearToken = () => { clear(); if(leaving) keep.wipe('google'); };
  for(const n of ['authSignOut', 'authForgot']){ const f = win[n]; win[n] = () => { leaving = true; try{ f(); }finally{ leaving = false; } }; }
});
