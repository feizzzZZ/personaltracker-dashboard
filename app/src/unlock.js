/* Face ID / ลายนิ้วมือ แทนการพิมพ์รหัสผ่าน (vault.js)
   ─────────────────────────────────────────────────────
   รหัสผ่านยังเป็นกุญแจจริงของข้อมูลในเครื่อง (PBKDF2 → AES-GCM) ไฟล์นี้แค่เก็บ "กุญแจที่คำนวณแล้ว" ไว้ใน
   Keychain/Keystore ของเครื่องนี้ (ไม่ขึ้น iCloud · หายเองถ้าผู้ใช้เลิกใช้รหัสล็อกเครื่อง) แล้วหยิบมาใช้หลังสแกนผ่าน
   ไม่เคยเก็บตัวรหัสผ่าน · สแกนไม่ผ่าน/ยกเลิก = ใส่รหัสผ่านได้เหมือนเดิม

   vault.js จำกุญแจของรอบนี้ไว้ใน sessionStorage (รีโหลดหน้าไม่ต้องใส่รหัสใหม่) แล้วอ่านกลับด้วย Vault.resume()
   → สแกนผ่าน = วางกุญแจกลับที่เดิมแล้วเรียก resume() ซึ่งตรวจกุญแจให้อีกชั้น จึงไม่ต้องแก้ vault.js */
const KEY = 'vaultKey', SESSION = 'finOS_vaultSession', ASKED = 'finOS_appBioAsked', MANUAL = 'finOS_appLockedByHand';

export function installUnlock(win, { Bio, secrets, wipe, ready, L }){
  const doc = win.document, V = win.Vault, ls = win.localStorage, ss = win.sessionStorage;
  let info = null, has = false, busy = false, idle = false;
  const loaded = ready.then(async () => {
    info = await Bio.checkBiometry().catch(() => null);
    has = !!(await secrets.get(KEY));
  });
  const usable = () => !!(info && info.isAvailable);
  const label = () => info && info.biometryType === 2 ? 'Face ID' : info && info.biometryType === 1 ? 'Touch ID' : L('ลายนิ้วมือ/ใบหน้า', 'fingerprint / face');
  const ask = (reason, credential) => Bio.authenticate({
    reason, cancelTitle: L('ใช้รหัสผ่าน', 'Use password'), iosFallbackTitle: credential ? undefined : '', allowDeviceCredential: !!credential,
    androidTitle: 'Finance OS', androidSubtitle: reason, androidConfirmationRequired: false, androidBiometryStrength: 1 });
  const cancelled = e => /cancel|fallback/i.test(String(e && e.code));
  // ข้อความของระบบเป็นอังกฤษล้วน ("Authentication failure.") → บอกว่าทำอะไรต่อได้
  const why = e => /lockout/i.test(String(e && e.code)) ? L('สแกนไม่ผ่านหลายครั้ง — ใช้รหัสผ่านแทน', 'Too many attempts — use your password instead')
    : /NotAvailable|NotEnrolled|NotSet|noDevice/i.test(String(e && e.code)) ? L('เครื่องนี้ยังไม่เปิดให้แอปใช้ ' + label() + ' — ดูในการตั้งค่าของเครื่อง', label() + ' is not available to this app — check the device settings')
    : L('สแกนไม่สำเร็จ — ลองใหม่ หรือใช้รหัสผ่าน', 'The scan did not work — try again or use your password');

  const keep = async () => { const k = ss.getItem(SESSION); if(k) await secrets.set(KEY, k); };
  async function turnOn(){
    if(!V.isUnlocked()) return false;
    try{ await ask(L('เปิดใช้การปลดล็อกแบบนี้', 'Turn on this way of unlocking')); }
    catch(e){ if(!cancelled(e)) win.alert(why(e)); return false; }
    try{ await keep(); return has = true; }
    catch(e){ win.alert(L('สแกนผ่าน แต่เก็บกุญแจในเครื่องไม่สำเร็จ: ', 'The scan worked, but the key could not be stored on this device: ') + e.message); return false; }
  }
  async function turnOff(){ has = false; await secrets.remove(KEY); }

  async function unlock(){
    if(busy) return; busy = true;
    const msg = doc.getElementById('au-msg'), say = t => { if(msg){ msg.className = 'auth-msg'; msg.textContent = t; } };
    say('');
    try{
      await ask(L('ปลดล็อก Finance OS', 'Unlock Finance OS'));
      const k = await secrets.get(KEY);
      if(k) ss.setItem(SESSION, k);
      if(k && await V.resume()) return win.authOnUnlocked(false);
      await turnOff(); paint();                          // กุญแจไม่ตรงกับรหัสผ่านปัจจุบัน
      say(L('ใช้ ' + label() + ' ไม่ได้แล้ว — ใส่รหัสผ่าน แล้วเปิดใช้ใหม่ได้ที่ บัญชีและความปลอดภัย', label() + ' no longer works — enter your password, then turn it on again in Account & security'));
    }catch(e){ if(!cancelled(e)) say(why(e)); }
    finally{ busy = false; }
  }

  // ปุ่มบนหน้าปลดล็อก
  function paint(){
    let b = doc.getElementById('au-bio'); const go = doc.getElementById('au-go');
    if(!has || !usable()){ if(b) b.remove(); return false; }
    if(!b && go){
      b = doc.createElement('button'); b.type = 'button'; b.id = 'au-bio'; b.className = 'auth-btn'; b.style.cssText = 'background:transparent;color:var(--fg);border-color:var(--border2)'; b.onclick = unlock; go.after(b);
    }
    if(b) b.textContent = L('ปลดล็อกด้วย ' + label(), 'Unlock with ' + label());
    return !!b;
  }

  // ── ต่อเข้ากับโค้ดเว็บ ──
  const after = (name, cb) => { const f = V[name]; V[name] = async (...a) => { const r = await f(...a); try{ await cb(r); }catch(e){ console.warn('[app] bio:', e.message); } return r; }; };
  after('create', () => has && keep());                 // รหัสใหม่ = กุญแจใหม่
  after('changePassword', () => has && keep());
  const destroy = V.destroy;
  V.destroy = () => { has = false; wipe('vault'); destroy(); };

  return {
    // เรียกหลังโค้ดเว็บโหลดครบ (ฟังก์ชันของเว็บเป็น global ทั้งหมด แทนที่ได้ตรง ๆ)
    hook(){
      const show = win.authShowLogin, lock = win.authLock, tick = win.authCheckIdle, data = win.authAfterData, acct = win.acctRender;
      win.authShowLogin = () => {
        show();
        loaded.then(() => {
          const byHand = ss.getItem(MANUAL); ss.removeItem(MANUAL);
          if(paint() && !byHand) unlock();               // กด "ล็อกตอนนี้" เอง → ไม่สแกนให้ทันที ไม่งั้นล็อกไม่อยู่
        });
      };
      win.authCheckIdle = () => { idle = true; try{ tick(); }finally{ idle = false; } };
      win.authLock = () => { if(!idle && V.exists()) ss.setItem(MANUAL, '1'); lock(); };
      win.authAfterData = () => {
        data();
        loaded.then(() => {
          if(!usable() || has || !V.isUnlocked() || ls.getItem(ASKED) === '1' || doc.getElementById('lock-nudge')) return;
          win._nudge('bio-nudge', '<svg class="ic" aria-hidden="true"><use href="#i-lock"/></svg><span>' + L('ปลดล็อกครั้งหน้าด้วย ' + label() + ' แทนรหัสผ่าน?', 'Unlock with ' + label() + ' next time instead of your password?') + '</span>',
            [[L('เปิดใช้', 'Turn on'), 'go', () => { ls.setItem(ASKED, '1'); turnOn(); }], [L('ไม่ใช่ตอนนี้', 'Not now'), '', () => ls.setItem(ASKED, '1')]]);
        });
      };
      win.acctRender = () => {
        acct();
        const row = doc.querySelector('#acct-body .acct-kv');
        if(!row || !usable() || !V.exists() || !V.isUnlocked()) return;
        row.insertAdjacentHTML('afterend', '<div class="acct-kv" id="acct-bio"><span></span><button type="button" class="acct-sel"></button></div>');
        const [t, b] = doc.getElementById('acct-bio').children;
        const draw = () => { t.textContent = L('ปลดล็อกด้วย ', 'Unlock with ') + label(); b.textContent = has ? L('เปิดอยู่ · แตะเพื่อปิด', 'On · tap to turn off') : L('ปิดอยู่ · แตะเพื่อเปิด', 'Off · tap to turn on'); };
        b.onclick = async () => { b.disabled = true; if(has) await turnOff(); else await turnOn(); b.disabled = false; draw(); };
        draw();
      };
    },
    /* เข้าด้วย Google ทั้งที่แอปล็อกอยู่ → ต้องเป็นเจ้าของเครื่องก่อน (Face ID หรือรหัสล็อกเครื่อง)
       true = ผ่าน · false = ไม่ผ่าน/ยกเลิก · null = เครื่องนี้ไม่มีรหัสล็อก ยืนยันไม่ได้ (google.js บังคับล็อกอินใหม่เต็มขั้นแทน) */
    async confirmOwner(){
      await loaded;
      if(!info || !info.deviceIsSecure) return null;
      try{ await ask(L('ยืนยันว่าเป็นเจ้าของเครื่อง', 'Confirm this is your device'), true); return true; }
      catch(e){ return false; }
    },
  };
}
