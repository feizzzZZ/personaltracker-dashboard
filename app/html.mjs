/* แปลง index.html ของเว็บเป็นหน้าของแอป — แก้เท่าที่จำเป็นตอนประกอบเท่านั้น ไฟล์ของเว็บไม่ถูกแตะ
   ทุกจุดนับจำนวนที่เจอ: เว็บเปลี่ยนโครงเมื่อไร build ล้มพร้อมบอกว่าจุดไหน ดีกว่าได้แอปที่พังเงียบ ๆ */

/* ปลายทางที่หน้าในแอปต่อเน็ตได้ (Content-Security-Policy) — ถ้ามีสคริปต์แปลกปลอมหลุดเข้ามาในหน้า
   (เช่นข้อความในชีตที่ลืม escape) ก็ส่งข้อมูลการเงินออกไปที่อื่นไม่ได้ · test_contract.mjs เทียบกับโค้ดเว็บให้ */
export const CONNECT = [
  'https://sheets.googleapis.com', 'https://www.googleapis.com', 'https://oauth2.googleapis.com',      // ชีต · Drive/โปรไฟล์ · token
  'https://feizzzzz.github.io', 'https://raw.githubusercontent.com',                                   // data/*.json
  'https://data-api.binance.vision', 'wss://data-stream.binance.vision',                               // ราคาพอร์ตสด
  'https://api.coingecko.com', 'https://api.alternative.me',                                           // ราคา/Fear & Greed
  'https://*.workers.dev',                                                                             // Worker ของบอท/พอร์ตสด
];
export const CSP = [
  "default-src 'none'", "script-src 'self' 'unsafe-inline'",                                           // เว็บใช้ onclick="…" ทั้งแอป จึงต้องมี unsafe-inline
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:", 'frame-src https://drive.google.com https://docs.google.com',   // ตัวอย่างเอกสาร
  "connect-src 'self' " + CONNECT.join(' '), "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join('; ');

export function toApp(html, { selftest } = {}){
  const swap = (what, re, to, min, max = min) => {
    const n = (html.match(re) || []).length;
    if(n < min || n > max) throw new Error(`index.html เปลี่ยนโครง — "${what}" เจอ ${n} จุด (ควรเป็น ${min === max ? min : min + '–' + max}) · แก้ที่ app/html.mjs`);
    html = html.replace(re, to);
  };
  // ล็อกอินของ Google บนเว็บ → ชั้น native (ต้องอยู่ใน <head> ก่อนสคริปต์หลัก)
  swap('สคริปต์ Google Identity', /<script src="https:\/\/accounts\.google\.com\/gsi\/client"[^>]*><\/script>/g, '<script src="native.js"></script>', 1);
  swap('manifest', /<link rel="manifest"[^>]*>\n?/g, '', 1);
  swap('ภาพเปิดแอปของ PWA', /<link rel="apple-touch-startup-image"[^>]*>\n?/g, '', 1, 60);
  swap('charset', /^(<!DOCTYPE html>\s*<html[^>]*>\s*<head>\s*<meta charset="[^"]+">)/g, `$1\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`, 1);
  // Android WebView รุ่นเก่ากว่า 140 บอกขนาดแถบสถานะผ่าน env() ผิด — Capacitor ส่งค่าที่ถูกมาในตัวแปร --safe-area-inset-*
  swap('ระยะขอบจอ', /env\(safe-area-inset-(top|bottom|left|right)\s*(,[^)]*)?\)/g, (_, side, def) => `var(--safe-area-inset-${side}, env(safe-area-inset-${side}${def || ''}))`, 10, 200);
  if(selftest){ const i = html.lastIndexOf('</body>'); html = html.slice(0, i) + '<script src="selftest.js"></script>\n' + html.slice(i); }
  return html;
}
