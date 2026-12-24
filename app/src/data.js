/* ไฟล์ data/*.json (ราคา · สัญญาณ · งบบริษัท · แจ้งเตือน) — GitHub Actions เขียนวันละ 2 รอบ
   บนเว็บไฟล์อยู่ข้าง ๆ index.html ส่วนในแอปไม่มี → ขอจากเว็บ (GitHub Pages) แทน ตัวเลขจึงเป็นชุดเดียวกับเว็บเสมอ
   Pages ตอบไม่ได้ → ขอจาก repo ตรง ๆ · ออฟไลน์ → throw แล้วโค้ดเว็บใช้ชุดล่าสุดที่จำไว้ (เหมือนเดิม) */
import { SITE, RAW } from './env.js';

export function dataFetch(realFetch, bases = [SITE, RAW]){
  return async (path, opt = {}) => {
    let last = null;
    for(const base of bases){
      try{
        const r = await realFetch(base + path, opt);
        if(r.ok || r.status === 404) return r;
        last = r;
      }catch(e){
        if(opt.signal && opt.signal.aborted) throw e;      // หมดเวลา (fetchJson) — ไม่ต้องลองที่ถัดไป
        last = last || e;
      }
    }
    if(last instanceof Error) throw last;
    return last;
  };
}

export function installDataFetch(win){
  const real = win.fetch.bind(win), get = dataFetch(real);
  win.fetch = (input, opt) => typeof input === 'string' && /^(\.\/)?data\//.test(input) ? get(input.replace(/^\.\//, ''), opt) : real(input, opt);
}
