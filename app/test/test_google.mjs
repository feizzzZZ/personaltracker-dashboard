/* ล็อกอิน Google ในแอป (src/google.js) — รันด้วย Node ล้วน ไม่ต่อเน็ต: node test/test_google.mjs */
import { createGoogle, pkce, covers, redirectUri } from '../src/google.js';

let bad = 0;
const chk = (name, ok, extra) => { if(!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + name + (ok || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); };
const CID = '1234567890-abcdefghijklmnop.apps.googleusercontent.com', APP = 'io.github.feizzzzz.financeos';
const SHEETS = 'https://www.googleapis.com/auth/spreadsheets', EMAIL = 'https://www.googleapis.com/auth/userinfo.email', PROFILE = 'https://www.googleapis.com/auth/userinfo.profile';
const DRIVE = 'https://www.googleapis.com/auth/drive.metadata.readonly', FULL = `${SHEETS} ${EMAIL} ${PROFILE} openid`;

/* Google จำลอง: จำ challenge ของแต่ละ code ไว้ตรวจกับ verifier จริง (ผิด = invalid_grant เหมือนของจริง) */
function world({ platform = 'ios', locked = false, owner = true, saved, answer, token } = {}){
  const w = { store: new Map(saved ? [['google', saved]] : []), opened: [], posts: [], said: 0, revoked: [], codes: new Map(), fail: null, locked, owner, confirms: 0, delay: 0 };
  let n = 0;
  const g = createGoogle({
    platform, appId: APP, ready: Promise.resolve(), say: () => w.said++, revoke: async t => { w.revoked.push(t); },
    secrets: { get: async k => w.store.get(k) || null, set: async (k, v) => { w.store.set(k, v); }, remove: async k => w.store.delete(k) },
    locked: () => w.locked, confirmOwner: async () => { w.confirms++; return w.owner; },
    openSignIn: async ({ url, redirect, fresh }) => {
      const q = new URL(url).searchParams; w.opened.push({ url, redirect, fresh, q });
      if(answer) return answer(q, redirect, w);
      const code = 'code' + (++n); w.codes.set(code, q); return `${redirect}?state=${encodeURIComponent(q.get('state'))}&code=${code}&scope=x`;
    },
    fetch: async (url, o) => {
      const b = Object.fromEntries(new URLSearchParams(o.body)); w.posts.push(b);
      if(w.delay) await new Promise(r => setTimeout(r, w.delay));
      if(w.fail === 'offline') throw new TypeError('Failed to fetch');
      const res = (status, body) => ({ ok: status < 300, status, json: async () => body });
      if(w.fail) return res(w.fail.status, w.fail.body || {});
      if(b.grant_type === 'authorization_code'){
        const q = w.codes.get(b.code); w.codes.delete(b.code);
        if(!q || (await pkce(b.code_verifier)).challenge !== q.get('code_challenge') || b.redirect_uri !== q.get('redirect_uri') || 'client_secret' in b) return res(400, { error: 'invalid_grant' });
        const scope = q.get('scope').split(' ').map(s => s === 'email' ? EMAIL : s === 'profile' ? PROFILE : s).concat('openid').join(' ');
        return res(200, { access_token: 'at' + (++n), expires_in: 3599, scope, token_type: 'Bearer', refresh_token: 'rt' + n, ...token });
      }
      return res(200, { access_token: 'at' + (++n), expires_in: 3599, scope: FULL, token_type: 'Bearer' });
    },
  });
  // เรียกแบบเดียวกับ index.html: initTokenClient → requestAccessToken แล้วรอผลทาง callback / error_callback
  w.ask = (o, cfgScope = SHEETS, cid = CID, ms = 200) => new Promise(done => {
    const t = setTimeout(() => done({ nothing: true }), ms), end = r => { clearTimeout(t); done(r); };
    g.api.initTokenClient({ client_id: cid, scope: cfgScope, callback: r => end({ ok: r }), error_callback: e => end({ err: e }) }).requestAccessToken(o);
  });
  w.g = g; return w;
}
const CONNECT = { prompt: '', login_hint: 'me@example.com', scope: `${SHEETS} email profile` };      // gsConnect
const SILENT = { prompt: '', login_hint: 'me@example.com' };                                          // gsSilentRefresh
const saved = { cid: CID, rt: 'rt-old', scope: FULL, at: 1 };

// ── ชิ้นเล็ก ──
{
  const p = await pkce('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');                                // ตัวอย่างจาก RFC 7636 ภาคผนวก B
  chk('PKCE ตรงกับตัวอย่างใน RFC 7636', p.challenge === 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', p.challenge);
  const a = await pkce(), b = await pkce(); chk('verifier สุ่มใหม่ทุกครั้ง ยาว ≥ 43 ตัว', a.verifier !== b.verifier && a.verifier.length >= 43);
  chk('redirect iOS = client ID กลับด้าน', redirectUri('ios', CID, APP) === 'com.googleusercontent.apps.1234567890-abcdefghijklmnop:/oauthredirect', redirectUri('ios', CID, APP));
  chk('redirect Android = ชื่อแพ็กเกจ', redirectUri('android', CID, APP) === APP + ':/oauthredirect');
  chk('email/profile เทียบกับชื่อเต็มได้ · สิทธิ์ที่ไม่มีต้องไม่ผ่าน', covers(FULL, `${SHEETS} email profile`) && !covers(FULL, DRIVE) && !covers('', SHEETS));
}
// ── ล็อกอินครั้งแรก ──
{
  const w = world(), r = await w.ask(CONNECT), q = w.opened[0].q, s = w.store.get('google');
  chk('ล็อกอินครั้งแรก: เปิดหน้าต่างครั้งเดียว ได้ token', w.opened.length === 1 && r.ok && r.ok.access_token && r.ok.expires_in === 3599, r);
  chk('ส่ง PKCE S256 + state + login_hint', q.get('code_challenge_method') === 'S256' && q.get('state').length >= 20 && q.get('login_hint') === 'me@example.com' && q.get('response_type') === 'code');
  chk('ไม่ส่ง client secret · เก็บ refresh token ไว้ในที่เก็บลับ', !w.posts.some(p => 'client_secret' in p) && s && s.rt === 'rt2' && s.cid === CID, s);
  chk('เว็บตรวจสิทธิ์ผ่าน (hasGrantedAllScopes)', w.g.api.hasGrantedAllScopes(r.ok, SHEETS) && !w.g.api.hasGrantedAllScopes(r.ok, DRIVE));
  const again = await w.ask(SILENT); chk('ต่ออายุเงียบ: ไม่เปิดหน้าต่าง', again.ok && w.opened.length === 1 && w.posts.at(-1).grant_type === 'refresh_token', again);
  const tap = await w.ask(CONNECT); chk('แตะ "เข้าด้วย Google" อีกครั้ง: ใช้ของที่เก็บไว้ ไม่เปิดหน้าต่าง', tap.ok && w.opened.length === 1);
  await w.ask({ ...CONNECT, prompt: 'consent' }); chk('prompt=consent (ขอสิทธิ์ใหม่): เปิดหน้าต่างเสมอ', w.opened.length === 2 && w.opened[1].q.get('prompt') === 'consent');
}
// ── ต่ออายุเงียบ ──
{
  const w = world(), r = await w.ask(SILENT); chk('ยังไม่เคยล็อกอิน: ต่ออายุเงียบต้องไม่เด้งหน้าต่าง', r.err && r.err.type === 'interaction_required' && w.opened.length === 0, r);
}
{
  const w = world({ saved }); w.delay = 20;
  const [a, b] = await Promise.all([w.ask(SILENT), w.ask(SILENT)]);
  chk('ขอพร้อมกันสองทาง: ยิง Google ครั้งเดียว ได้ทั้งคู่', a.ok && b.ok && w.posts.length === 1, w.posts.length);
}
for(const [name, fail] of [['เน็ตหลุด', 'offline'], ['Google ล่ม (503)', { status: 503 }], ['ถูกจำกัดความถี่ (429)', { status: 429 }]]){
  const w = world({ saved }); w.fail = fail;
  const r = await w.ask(SILENT); chk(name + ': ไม่ทิ้งการล็อกอิน ไม่เด้งหน้าต่าง', r.err && r.err.type === 'network' && w.store.get('google') === saved && w.opened.length === 0, r);
  const t = await w.ask(CONNECT); chk(name + ' ตอนแตะเอง: บอกผู้ใช้ ไม่เปิดหน้าล็อกอินเปล่า ๆ', t.err && w.said === 1 && w.opened.length === 0 && w.store.has('google'));
}
{
  const w = world({ saved }); w.fail = { status: 400, body: { error: 'invalid_grant' } };
  const r = await w.ask(SILENT); chk('สิทธิ์หมดอายุ/ถูกถอน: ลบของเก่า รอให้ผู้ใช้แตะ', r.err && r.err.type === 'interaction_required' && !w.store.has('google') && w.opened.length === 0, r);
  w.fail = null; const t = await w.ask(CONNECT); chk('…แตะแล้วล็อกอินใหม่ได้เลย', t.ok && w.opened.length === 1);
}
{
  const w = world({ saved: { ...saved, cid: '999999-zzzzzzzzzzzz.apps.googleusercontent.com' } });
  const r = await w.ask(CONNECT); chk('เปลี่ยน Client ID: ไม่ใช้ของเก่า', r.ok && w.opened.length === 1 && w.store.get('google').cid === CID);
}
{
  const w = world({ saved }); await w.ask(SILENT); chk('ต่ออายุแล้วไม่ได้ refresh token ใหม่: ของเดิมยังอยู่', w.store.get('google').rt === 'rt-old');
}
// ── ปิดหน้าต่าง / คำตอบผิด ──
{
  const w = world({ answer: () => { throw Object.assign(new Error('x'), { type: 'popup_closed' }); } });
  const r = await w.ask(CONNECT); chk('ปิดหน้าต่างเอง → popup_closed (เว็บรู้จัก ไม่ขึ้นหน้าช่วยเหลือ)', r.err && r.err.type === 'popup_closed', r);
  const again = await w.ask(CONNECT); chk('…แล้วแตะใหม่ได้', again.err && w.opened.length === 2);
}
{
  const w = world({ answer: (q, redirect) => `${redirect}?state=attacker&code=stolen` });
  const r = await w.ask(CONNECT); chk('state ไม่ตรง (ลิงก์ปลอม): ไม่แลก token', r.err && r.err.type === 'state_mismatch' && w.posts.length === 0 && !w.store.has('google'), r);
}
{
  const w = world({ answer: (q, redirect) => `${redirect}?state=${q.get('state')}&error=access_denied` });
  const r = await w.ask(CONNECT); chk('กดไม่อนุญาต: ส่ง error ให้เว็บจัดการ', r.ok && r.ok.error === 'access_denied' && w.posts.length === 0, r);
}
{
  const w = world({ answer: (q, redirect, w) => { w.codes.set('c', new URLSearchParams([...q].map(([k, v]) => [k, k === 'code_challenge' ? 'other' : v]))); return `${redirect}?state=${q.get('state')}&code=c`; } });
  const r = await w.ask(CONNECT); chk('code ของคนอื่น (verifier ไม่ตรง): Google ปฏิเสธ ไม่เก็บอะไร', r.err && r.err.type === 'invalid_grant' && !w.store.has('google'), r);
}
{
  let open; const w = world({ answer: () => new Promise(r => { open = r; }) });
  const first = w.ask(CONNECT, SHEETS, CID, 60); await new Promise(r => setTimeout(r, 10)); const second = await w.ask(CONNECT, SHEETS, CID, 30); await first;
  chk('แตะรัว: เปิดหน้าต่างเดียว', w.opened.length === 1 && second.nothing); open('x:/y');
}
// ── สิทธิ์ Drive (นำเข้าเอกสาร) ──
{
  const w = world({ saved }), r = await w.ask({ prompt: '', login_hint: 'me@example.com' }, DRIVE);
  chk('ขอสิทธิ์ Drive: เปิดหน้าต่าง และไม่เก็บ/ไม่ทับการล็อกอินหลัก', r.ok && w.opened.length === 1 && w.store.get('google') === saved, r);
  chk('…คำขอ Drive ไม่พ่วงสิทธิ์อื่น', w.opened[0].q.get('scope') === DRIVE);
}
// ── แอปล็อกด้วยรหัสผ่านอยู่ ──
{
  const w = world({ saved, locked: true });
  const s = await w.ask(SILENT); chk('ล็อกอยู่: ต่ออายุเงียบไม่ได้', s.err && s.err.type === 'interaction_required' && w.posts.length === 0);
  const r = await w.ask(CONNECT); chk('ล็อกอยู่ + ยืนยันเจ้าของเครื่องผ่าน: ใช้ของที่เก็บไว้ได้', r.ok && w.confirms === 1 && w.opened.length === 0);
}
{
  const w = world({ saved, locked: true, owner: false }), r = await w.ask(CONNECT);
  chk('ล็อกอยู่ + ยืนยันไม่ผ่าน: ไม่ได้ token และไม่เปิดหน้าล็อกอิน', r.err && r.err.type === 'popup_closed' && w.posts.length === 0 && w.opened.length === 0, r);
}
{
  const w = world({ saved, locked: true, owner: null }), r = await w.ask(CONNECT);
  chk('ล็อกอยู่ + เครื่องไม่มีรหัสล็อก: ต้องพิสูจน์ตัวกับ Google ใหม่เต็มขั้น', r.ok && w.opened.length === 1 && w.opened[0].fresh === true && w.opened[0].q.get('prompt') === 'select_account', w.opened[0]);
}
// ── ออกจากระบบ ──
{
  const w = world({ saved }); await w.g.forget();
  chk('ออกจากระบบ: ลบออกจากเครื่อง + ถอนสิทธิ์ที่ Google', !w.store.has('google') && w.revoked.join() === 'rt-old');
  await w.g.forget(); chk('ออกซ้ำ: ไม่พัง', w.revoked.length === 1);
}
console.log(bad ? `\n✗ ไม่ผ่าน ${bad} ข้อ` : '\n✓ ผ่านทั้งหมด'); process.exit(bad ? 1 : 0);
