/* สัญญาระหว่างเว็บกับแอป: แอปไม่แก้โค้ดเว็บ แต่ "แทนที่/เรียก" ฟังก์ชันของเว็บตามชื่อ
   เว็บเปลี่ยนชื่อฟังก์ชัน ย้าย id หรือต่อปลายทางใหม่เมื่อไร เทสต์นี้แดงพร้อมบอกว่าอะไร — ไม่ใช่ไปรู้ตอนแอปพังในมือถือ
   รายชื่อดึงจาก src/ เองทุกครั้ง (ไม่ใช่รายการที่พิมพ์ไว้) : node test/test_contract.mjs */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toApp, CONNECT } from '../html.mjs';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), WEB = path.join(APP, '..');
const read = (...p) => readFile(path.join(...p), 'utf8');
let bad = 0; const chk = (name, ok, extra) => { if(!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + name + (ok || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); };
const noComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

const html = await read(WEB, 'index.html'), jsFiles = (await readdir(path.join(WEB, 'js'))).filter(f => f.endsWith('.js'));
const js = Object.fromEntries(await Promise.all(jsFiles.map(async f => [f, await read(WEB, 'js', f)])));
const web = html + '\n' + Object.values(js).join('\n'), code = noComments(web);
const src = Object.fromEntries(await Promise.all((await readdir(path.join(APP, 'src'))).map(async f => [f, noComments(await read(APP, 'src', f))]))), all = Object.values(src).join('\n');

// 1) ฟังก์ชันของเว็บที่แอปเรียก/แทนที่ ผ่าน win.xxx (และชื่อในลิสต์ของ main.js)
const DOM = /^(document|localStorage|sessionStorage|navigator|location|fetch|open|alert|atob|btoa|URL|Blob|HTMLAnchorElement|MutationObserver|KeyboardEvent|Navigator|google|I18N|Vault)$/;
const used = new Set([...all.matchAll(/\bwin\.([A-Za-z_$][\w$]*)/g)].map(m => m[1]).filter(n => !DOM.test(n)));
for(const m of all.matchAll(/for\(const n of \[([^\]]+)\]\)\{ const f = win\[n\]/g)) for(const x of m[1].matchAll(/'(\w+)'/g)) used.add(x[1]);
const missing = [...used].filter(n => !new RegExp(`^(async )?function ${n.replace(/\$/g, '\\$')}\\(`, 'm').test(web));
chk(`ฟังก์ชันของเว็บที่แอปใช้มีครบ (${used.size} ตัว: ${[...used].join(' ')})`, used.size > 15 && !missing.length, missing);
// ฟังก์ชันที่แอปแทนที่ ต้องเป็น function ระดับบนสุดของหน้า (const/let แทนที่จากข้างนอกไม่ได้)
const consts = [...used].filter(n => new RegExp(`^(const|let)\\s+${n}\\b`, 'm').test(web)); chk('ทุกตัวแทนที่ได้ (ไม่ใช่ const/let)', !consts.length, consts);
// 2) ตัวแปรระดับสคริปต์ที่อ้างชื่อตรง ๆ
for(const [n, re] of [['curPage', /^let curPage\b/m], ['BACKUP_KEYS', /^const BACKUP_KEYS = \[/m]]) chk(`ตัวแปร ${n} ยังอยู่`, re.test(html) && all.includes(n));
chk("BACKUP_KEYS ยังมี 'gs_client_id' ให้แอปเอาออก", /const BACKUP_KEYS = \[[^\]]*'gs_client_id'/.test(html));
// 3) id / class ในหน้า
const ids = new Set([...all.matchAll(/getElementById\('([\w-]+)'\)/g)].map(m => m[1])); for(const m of all.matchAll(/#([a-z][\w-]*)/g)) ids.add(m[1]);
const own = /^(au-bio|acct-bio|bio-nudge|app-gs-hint|nsetup)$/, noId = [...ids].filter(i => !own.test(i) && !new RegExp(`id="${i}"|\\.id\\s*=\\s*'${i}'|_nudge\\('${i}'`).test(html));
chk(`id ในหน้าที่แอปใช้มีครบ (${[...ids].filter(i => !own.test(i)).join(' ')})`, !noId.length, noId);
for(const c of ['acct-kv', 'acct-sel', 'acct-p', 'auth-btn', 'lock-nudge', 'gs-modal-close', 'doc-drawer', 'acct-menu', 'sidebar']) chk(`class ${c} ยังอยู่`, new RegExp(`class="[^"]*\\b${c}\\b|className='[^']*\\b${c}\\b`).test(html));
// 4) Vault: กุญแจของรอบนี้อยู่ใน sessionStorage + เมธอดที่แอปห่อ
const v = js['vault.js'];
chk('vault.js เก็บกุญแจของรอบไว้ที่ finOS_vaultSession', /finOS_vaultSession/.test(v)); for(const m of ['create', 'changePassword', 'destroy', 'resume', 'exists', 'isUnlocked', 'lock']) if(!new RegExp(`\\b${m}\\b`).test(v)) chk('Vault.' + m, false);
// 5) ค่าใน localStorage ที่แอปสำรองไว้นอก WebView
const keys = [...src['shell.js'].match(/const DEVICE = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]), unknown = keys.filter(k => !web.includes(k));
chk('ชื่อค่าที่สำรองลง Keychain ตรงกับที่เว็บใช้', keys.length >= 5 && !unknown.length, unknown);
const all2 = [...new Set([...all.matchAll(/'(gs_\w+|finOS_\w+)'/g)].map(m => m[1]))].filter(k => !/^finOS_app/.test(k) && !web.includes(k)); chk('ชื่อ localStorage อื่นที่แอปอ้างถึงมีในเว็บ', !all2.length, all2);
// 6) ล็อกอิน: แอปแทน GIS ครบทุกคำสั่งที่เว็บเรียก
// initCodeClient (v95) = ล็อกอินครั้งเดียวของเว็บผ่าน Worker · แอปมี refresh token ของตัวเองแล้ว จึงตั้งใจไม่ให้มี — เว็บต้องถามก่อนเรียก
const WEB_ONLY = ['initCodeClient'], guarded = m => code.includes(`typeof google.accounts.oauth2.${m} === 'function'`);
chk(`คำสั่งที่แอปตั้งใจไม่มี เว็บเช็กก่อนเรียก (${WEB_ONLY.join(' ')})`, WEB_ONLY.every(m => guarded(m) && !new RegExp(`\\b${m}:`).test(src['google.js'])));
const gis = [...new Set([...code.matchAll(/google\.accounts\.oauth2\.(\w+)/g)].map(m => m[1]))].filter(m => !WEB_ONLY.includes(m)), miss = gis.filter(m => !new RegExp(`\\b${m}:`).test(src['google.js']));
chk(`เว็บเรียก Google Identity แค่คำสั่งที่แอปมีให้ (${gis.join(' ')})`, gis.length > 0 && !miss.length && !/google\.accounts\.id\b/.test(code), miss);
// 7) ปลายทางเน็ตของเว็บต้องอยู่ใน CSP ของแอป
// (liveport.js ใช้ร่วมกับ Worker — ที่อยู่ RPC ของบล็อกเชนในนั้น Worker เป็นคนเรียก หน้าเว็บไม่เคยเรียก)
const page = noComments(html + '\n' + Object.entries(js).filter(([f]) => f !== 'liveport.js').map(x => x[1]).join('\n'));
chk('หน้าเว็บไม่ได้เรียก RPC ของบล็อกเชนเอง', !/\brpcs\b/.test(page));
const hosts = new Set(); for(const m of page.matchAll(/(?:https|wss):\/\/([a-z0-9.-]+\.[a-z]{2,})/g)) hosts.add(m[1]);
const NOT_FETCHED = /^(fonts\.(googleapis|gstatic)\.com|drive\.google\.com|docs\.google\.com|accounts\.google\.com|lh3\.googleusercontent\.com|finance\.yahoo\.com|www\.w3\.org)$/;
const nets = [...hosts].filter(h => !NOT_FETCHED.test(h)), blocked = nets.filter(h => !CONNECT.some(c => { const x = c.replace(/^\w+:\/\//, ''); return x === h || (x.startsWith('*.') && h.endsWith(x.slice(1))); }));
chk(`ปลายทางที่เว็บต่อ (${nets.join(' ')}) อยู่ใน CSP ของแอปครบ`, nets.length >= 5 && !blocked.length, blocked);
// 8) แปลงหน้าเว็บเป็นหน้าแอปได้ และสคริปต์อยู่ถูกลำดับ
let app = ''; try{ app = toApp(html); }catch(e){ chk('แปลง index.html เป็นหน้าแอป', false, e.message); }
const order = [...app.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
chk('native.js โหลดหลัง vault.js/i18n.js และก่อนสคริปต์หลัก', order.indexOf('native.js') > order.indexOf('js/vault.js') && order.indexOf('native.js') > order.indexOf('js/i18n.js') && order.indexOf('native.js') < order.indexOf('js/shared.js'), order);
chk('ไม่มีสคริปต์จากภายนอกในแอป', !/<script[^>]+src="https?:/.test(app)); chk('ไม่มีสคริปต์ inline ที่รันก่อน native.js แล้วเรียก Google', app.indexOf('native.js') < app.indexOf('google.accounts'));
console.log(bad ? `\n✗ ไม่ผ่าน ${bad} ข้อ` : '\n✓ ผ่านทั้งหมด'); process.exit(bad ? 1 : 0);
