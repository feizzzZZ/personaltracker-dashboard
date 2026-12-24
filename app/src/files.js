/* ส่งไฟล์ออกจากแอป — WebView ดาวน์โหลดไฟล์/เปิดหน้าต่างพิมพ์แบบเบราว์เซอร์ไม่ได้
   โค้ดเว็บใช้สองท่านี้อยู่แล้ว จึงดักที่ท่าเดิม ไม่ต้องแก้ฟังก์ชันของเว็บ:
     1) <a download href="blob:…">.click()      → Backup · CSV ปรับสมดุล  → แผ่นแชร์ของระบบ (บันทึกลง Files · LINE · อีเมล)
     2) window.open('') แล้ว document.write(…)  → Export PDF              → iOS สร้าง PDF แล้วแชร์ · Android หน้าพิมพ์ (บันทึกเป็น PDF ได้) */
const toB64 = async blob => {
  const u = new Uint8Array(await blob.arrayBuffer()); let s = '';
  for(let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
};

export function installFiles(win, { Filesystem, Share, Native, say }){
  const cancelled = e => /cancel/i.test(String(e && e.message));       // ผู้ใช้ปิดแผ่นแชร์เอง ไม่ใช่ข้อผิดพลาด
  const share = async (title, uri) => { try{ await Share.share({ title, files: [uri] }); }catch(e){ if(!cancelled(e)) throw e; } };
  const guard = p => p.catch(e => { console.warn('[app] ส่งไฟล์ออก:', e.message); say('ส่งไฟล์ออกไม่สำเร็จ: ' + e.message, 'Could not export the file: ' + e.message); });

  async function shareBlob(name, blob){
    // CACHE = ระบบล้างให้เองได้ ไฟล์สำรอง (มีเลขการเงิน) ไม่ค้างอยู่ใน Documents
    const { uri } = await Filesystem.writeFile({ path: name, data: await toB64(blob), directory: 'CACHE' });
    await share(name, uri);
  }
  async function exportPdf(html){
    const name = ((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || 'Report').replace(/[\\/:*?"<>|]+/g, '-').trim();
    // ตัดสคริปต์สั่งพิมพ์ท้ายหน้าออก — ฝั่ง native เป็นคนพิมพ์
    const r = await Native.exportPdf({ html: html.replace(/<script[\s\S]*?<\/script>/gi, ''), name });
    if(r && r.uri) await share(name + '.pdf', r.uri);
  }

  // blob ที่เว็บสร้าง — จำไว้เอง เพราะเว็บเรียก revokeObjectURL ทันทีหลัง click()
  const blobs = new Map(), mk = win.URL.createObjectURL.bind(win.URL), rv = win.URL.revokeObjectURL.bind(win.URL);
  win.URL.createObjectURL = o => { const u = mk(o); if(o instanceof win.Blob) blobs.set(u, o); return u; };
  win.URL.revokeObjectURL = u => { blobs.delete(u); rv(u); };
  const click = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function(){
    const b = this.hasAttribute('download') && blobs.get(this.href);
    if(!b) return click.call(this);
    guard(shareBlob(this.download || 'file', b));
  };

  const open = win.open.bind(win);
  win.open = (url, ...rest) => {
    if(url && url !== 'about:blank') return open(url, ...rest);
    let html = '';
    return { document: { write: s => { html += s; }, close: () => { guard(exportPdf(html)); } }, close(){}, focus(){}, print(){} };
  };
  return { shareBlob, exportPdf };
}
