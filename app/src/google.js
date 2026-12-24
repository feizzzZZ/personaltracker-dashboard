/* ล็อกอิน Google ในแอป — ตัวแทนของ Google Identity Services (GIS) ที่เว็บใช้
   ───────────────────────────────────────────────────────────────────────────
   เว็บเรียก google.accounts.oauth2.initTokenClient(...).requestAccessToken(...) อยู่แล้ว
   ไฟล์นี้ทำ "หน้าตาเดียวกัน" ให้ โค้ดเว็บจึงไม่ต้องแก้สักบรรทัด ต่างกันที่ข้างใน:

     เว็บ  : ได้ access token อายุ ~1 ชม. · ต่ออายุต้องเปิดหน้าต่าง Google (iPhone ต้องแตะ)
     แอป  : ล็อกอินครั้งแรกผ่านเบราว์เซอร์ของระบบ (PKCE) → ได้ refresh token เก็บใน Keychain/Keystore
            ครั้งต่อไปขอ access token ใหม่เองเงียบ ๆ ไม่มีหน้าต่าง ไม่ต้องแตะ

   Google ไม่ให้ล็อกอินใน WebView (disallowed_useragent) จึงต้องออกไปเบราว์เซอร์ของระบบเสมอ
   ไม่มี client secret: client ชนิด iOS/Android เป็น public client ป้องกันด้วย PKCE + state

   ไฟล์นี้ไม่แตะ DOM และไม่ import plugin ใด ๆ — ทุกอย่างส่งเข้ามาทาง deps (test/test_google.mjs) */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS = 'https://www.googleapis.com/auth/spreadsheets';
const ALIAS = { email: 'https://www.googleapis.com/auth/userinfo.email', profile: 'https://www.googleapis.com/auth/userinfo.profile' };

const b64url = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
const fail = (type, message) => Object.assign(new Error(message || type), { type });

export async function pkce(verifier = random(32)){
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(h)) };
}
const scopes = s => String(s || '').split(/\s+/).filter(Boolean).map(x => ALIAS[x] || x);
// สิทธิ์ที่มี (have) ครอบคลุมที่ขอ (want) ไหม — Google ตอบ email/profile กลับมาเป็นชื่อเต็ม
export function covers(have, want){ const h = new Set(scopes(have)); return scopes(want).every(x => h.has(x)); }

/* ที่อยู่ที่ Google ส่งกลับ
   iOS     : client ID กลับด้าน (com.googleusercontent.apps.<id>) — รูปแบบที่ Google กำหนดให้ client ชนิด iOS
             ASWebAuthenticationSession รับ scheme ตอนรันได้ ไม่ต้องจดใน Info.plist → เปลี่ยน Client ID ได้โดยไม่ต้อง build ใหม่
   Android : ชื่อแพ็กเกจของแอป (จดไว้ใน AndroidManifest) */
export function redirectUri(platform, clientId, appId){
  const id = String(clientId || '').replace(/\.apps\.googleusercontent\.com$/, '');
  return (platform === 'ios' ? 'com.googleusercontent.apps.' + id : appId) + ':/oauthredirect';
}

/* deps:
     platform 'ios' | 'android' · appId
     secrets  {get(k), set(k, v), remove(k)}      ที่เก็บลับของระบบ
     openSignIn({url, redirect, fresh}) → URL ที่ Google ส่งกลับ · ผู้ใช้ปิดหน้าต่าง → throw {type:'popup_closed'}
     locked()  แอปล็อกด้วยรหัสผ่านอยู่ไหม · confirmOwner() → true ยืนยันแล้ว | false ไม่ผ่าน | null เครื่องนี้ยืนยันไม่ได้
     revoke(token) · say(th, en) · fetch · ready (Promise: เริ่มใช้ที่เก็บลับได้) */
export function createGoogle(deps){
  const KEY = 'google';                 // {cid, rt, scope, at}
  let refreshing = null, asking = false;

  async function post(body){
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000);
    let r, j = {};
    try{
      r = await deps.fetch(TOKEN_URL, { method: 'POST', signal: ac.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
      j = await r.json().catch(() => ({}));
    }catch(e){ throw fail('network', e.message); }
    finally{ clearTimeout(t); }
    if(r.ok && j.access_token) return j;
    // 5xx / 429 / เน็ตล่ม = ลองใหม่ทีหลังได้ ห้ามทิ้ง refresh token · นอกนั้นคือ Google ปฏิเสธจริง
    throw fail(r.status >= 500 || r.status === 429 ? 'network' : (j.error || 'http_' + r.status), j.error_description);
  }

  // ขอ access token ใหม่ด้วย refresh token — เรียกซ้อนกันได้ (ใช้คำขอเดียวกัน)
  function refresh(saved){
    return refreshing || (refreshing = (async () => {
      try{
        const r = await post({ grant_type: 'refresh_token', client_id: saved.cid, refresh_token: saved.rt });
        if(!r.scope) r.scope = saved.scope;
        if(r.refresh_token && r.refresh_token !== saved.rt) await deps.secrets.set(KEY, { ...saved, rt: r.refresh_token });
        return r;
      }catch(e){
        // หมดอายุ/ถูกถอนสิทธิ์ → ของเดิมใช้ไม่ได้แล้วแน่นอน ลบทิ้งแล้วให้ล็อกอินใหม่
        if(e.type === 'invalid_grant') await deps.secrets.remove(KEY);
        throw e;
      }finally{ refreshing = null; }
    })());
  }

  async function signIn(cid, scope, o, fresh){
    const redirect = redirectUri(deps.platform, cid, deps.appId), { verifier, challenge } = await pkce(), state = random(16);
    const q = { client_id: cid, redirect_uri: redirect, response_type: 'code', scope, state, code_challenge: challenge, code_challenge_method: 'S256' };
    if(o.login_hint) q.login_hint = o.login_hint;
    if(o.prompt || fresh) q.prompt = o.prompt || 'select_account';
    const back = await deps.openSignIn({ url: AUTH_URL + '?' + new URLSearchParams(q), redirect, fresh });
    const p = new URLSearchParams(String(back).replace(/^[^?]*\??/, '').replace(/#.*$/, ''));
    if(p.get('state') !== state) throw fail('state_mismatch', 'คำตอบไม่ตรงกับคำขอล็อกอินครั้งนี้');   // คนอื่นยัดลิงก์กลับมา
    if(p.get('error')) return { error: p.get('error') };
    const r = await post({ grant_type: 'authorization_code', client_id: cid, code: p.get('code') || '', code_verifier: verifier, redirect_uri: redirect });
    // เก็บเฉพาะ token ของชีต — สิทธิ์ Drive (นำเข้าเอกสาร) ขอใหม่ทุกครั้งและอยู่ในหน่วยความจำเท่านั้น เหมือนบนเว็บ
    if(r.refresh_token && covers(r.scope, SHEETS)) await deps.secrets.set(KEY, { cid, rt: r.refresh_token, scope: r.scope, at: Date.now() });
    return r;
  }

  async function request(cfg, o){
    const cid = cfg.client_id, scope = o.scope || cfg.scope;
    /* "เงียบ" = เว็บต่ออายุเอง (gsSilentRefresh ไม่ส่ง scope มา) → ห้ามเปิดหน้าต่างใด ๆ
       "กดเอง" = gsConnect (ส่ง scope) หรือขอสิทธิ์ Drive ตอนนำเข้าเอกสาร */
    const silent = !o.scope && cfg.scope === SHEETS;
    const err = (type, message) => { if(cfg.error_callback) cfg.error_callback({ type, message }); };
    try{
      await deps.ready;
      let fresh = false;
      if(deps.locked()){
        /* แอปล็อกด้วยรหัสผ่านอยู่ แล้วเลือก "เข้าด้วย Google": ห้ามใช้ refresh token ที่เก็บไว้เฉย ๆ
           ไม่งั้นใครหยิบเครื่องที่ปลดล็อกอยู่ก็ข้ามรหัสผ่านได้ด้วยการแตะครั้งเดียว */
        if(silent) return err('interaction_required');
        const ok = await deps.confirmOwner();
        if(ok === false) return err('popup_closed');
        fresh = ok === null;
      }
      const saved = await deps.secrets.get(KEY);
      if(!fresh && o.prompt !== 'consent' && saved && saved.cid === cid && covers(saved.scope, scope)){
        try{ return cfg.callback(await refresh(saved)); }
        catch(e){
          if(e.type === 'network'){
            if(!silent) deps.say('ต่ออินเทอร์เน็ตไม่ได้ — ลองใหม่อีกครั้ง', 'No connection — please try again');
            return err(silent ? 'network' : 'popup_closed', e.message);
          }
        }
      }
      if(silent) return err('interaction_required');
      if(asking) return;                              // แตะซ้ำระหว่างหน้าต่างเปิดอยู่
      asking = true;
      try{ cfg.callback(await signIn(cid, scope, o, fresh)); }
      finally{ asking = false; }
    }catch(e){ err(e.type || 'unknown', e.message); }
  }

  return {
    api: {
      initTokenClient: cfg => ({ requestAccessToken: o => { request(cfg, o || {}); } }),
      hasGrantedAllScopes: (r, ...want) => covers(r && r.scope, want.join(' ')),
      revoke: (_token, cb) => { if(cb) cb(); },     // ออกจากระบบ → forget() ด้านล่างถอนสิทธิ์ให้
    },
    /* ถอนสิทธิ์ที่ Google + ลบออกจากเครื่อง · สองคำสั่งต้องส่งในจังหวะเดียวกัน (ไม่ await ตัวแรก) เพราะเว็บรีโหลดหน้าทันทีหลังออกจากระบบ:
       ส่งไปแล้วทั้งคู่ = ฝั่ง native ทำต่อจนจบเอง · ยังไม่ได้ส่งเลย = เปิดหน้าใหม่แล้วทำซ้ำ (shell.js) */
    async forget(){
      const s = await deps.secrets.get(KEY);
      if(s && s.rt) Promise.resolve(deps.revoke(s.rt)).catch(() => {});     // ออฟไลน์ = ถอนไม่ได้ แต่ในเครื่องต้องหายแน่
      await deps.secrets.remove(KEY);
    },
    signedIn: async () => !!(await deps.secrets.get(KEY)),
  };
}
