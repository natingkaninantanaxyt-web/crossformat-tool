/* CrossFormat · KPAY pre-send rules. A line-by-line port of check_text() in ops-copilot/backend/mid_register.py, so the same
   file is accepted or blocked the same way on both pages. Keep the two in step (see README.md → "ตรวจก่อนส่ง").
   KpayRules.check(text) → { problems: [{line, msg}], warnings: [{line, msg}] }  (line = 1-based line of the text, 0 = whole file)
   Messages name the store and the column, never a personal value (owner name, ID, phone, e-mail). */
'use strict';
(function (root) {
  const PARTNER = 'CRP0000417', LOGO = `${PARTNER}-cjx-logo.jpg`, KPAY_ANSWER_AT = '22:30';
  const N_HEAD = 6, N_COLS = 60;
  const COL = { type: 0, trans: 1, store: 2, taxId: 17, nameEn: 21, shopType: 24 };
  const MANDATORY = { 0: 'recordType', 1: 'transUniqeID', 2: 'sourceRefNum', 3: 'ownerName', 4: 'ownerSurname', 5: 'addressNo',
    15: 'zipCode', 17: 'ownerCitizenIDTaxID', 19: 'ownerEmail', 20: 'shopNameThai', 21: 'shopNameEng', 22: 'shopDisplayname',
    24: 'Shop_type', 26: 'settlementType', 30: 'shopImage', 32: 'CscanBFlag', 34: 'BscanCFlag' };
  const USUAL = { 22: ['shopDisplayname', 'CJx'], 23: ['shopCategories', 'EXT06'], 24: ['Shop_type', 'Corporate'], 25: ['Corporate_type', '110'],
    26: ['settlementType', 'S'], 29: ['settlementHQID', 'PPN00002146031'], 32: ['CscanBFlag', 'Y'], 33: ['CBSourceOfFund', 'cash'], 34: ['BscanCFlag', 'N'] };
  const SAME_HIDDEN = { 3: 'ownerName', 4: 'ownerSurname', 17: 'ownerCitizenIDTaxID', 18: 'ownerTelNum', 19: 'ownerEmail' };
  const EN_ADDRESS = [36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46];
  const ADDR_NO = [5, 36, 47], ADDR_ZIP = [15, 46, 57];
  const ADDR_TH = { 12: 'subDistrict', 13: 'district', 14: 'province' };
  const ADDR_TAX_TH = { 12: 54, 13: 55, 14: 56 };
  const ADDR_EN_SEEN = /^[A-Za-z0-9 ()/,.-]*$/;
  const TH_PREFIX = { 7: 'หมู่', 8: 'ชั้น', 10: 'ถนน', 11: 'ซอย', 12: 'แขวง|ตำบล', 13: 'เขต|อำเภอ', 14: 'จังหวัด' };
  const LATLNG = /^-?\d{1,2}\.\d+, ?-?\d{1,3}\.\d+$/, EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/, VAT_CODE = /^\d{5}$/;
  const MONTH_NAME = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[- ]\d{1,4}$/i;
  const CJX_STORE = /^CJX\d{5}$/, RECORD_TYPE = /^B\d{2}$/, TRANS_ID = /^REG\d{12}$/;
  const NAME_EN_SEEN = /^[A-Za-z0-9 (),_-]+$/, SMART_DASH = /[‐-―−]/;
  const ascii = (v) => /^[\x00-\x7F]*$/.test(v);
  const plain = (v) => v.toLowerCase().replace(/[^a-z]/g, '');
  const cut = (v, n) => String(v).slice(0, n);

  let geo = null;  // Map "sub|district|province" → [[subEN, districtEN, provinceEN, zip], …]; null until the table is read
  async function loadAddressTable() {
    if (geo || !root.TH_ADDRESS_GZ_B64 || typeof DecompressionStream === 'undefined') return geo;
    const bin = Uint8Array.from(atob(root.TH_ADDRESS_GZ_B64), (ch) => ch.charCodeAt(0));
    const text = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const m = new Map();
    text.split('\n').slice(1).forEach((ln) => {
      const a = ln.split('\t');
      if (a.length !== 7) return;
      const k = `${a[0]}|${a[1]}|${a[2]}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push([a[3], a[4], a[5], a[6]]);
    });
    geo = m;
    return geo;
  }

  function taxIdOk(v) {  // Thai 13-digit citizen / tax ID with its mod-11 check digit
    if (!/^\d{13}$/.test(v)) return false;
    let s = 0;
    for (let i = 0; i < 12; i++) s += Number(v[i]) * (13 - i);
    return (11 - (s % 11)) % 10 === Number(v[12]);
  }

  function bkkNow() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, dmy: `${p.day}/${p.month}/${p.year}` };
  }

  function check(text, opts = {}) {
    const problems = [], warnings = [];
    const P = (line, msg) => problems.push({ line, msg }), W = (line, msg) => warnings.push({ line, msg });
    const now = opts.now || bkkNow();
    const lines = text ? text.replace(/\n+$/, '').split('\n') : [];
    if (lines.length < 2) return { problems, warnings };
    if (/\r/.test(text)) P(0, 'มีตัวขึ้นบรรทัดแบบ Windows (\\r)');
    const head = lines[0].split('|');
    const day = head[2] || '';
    if (head.length !== N_HEAD) P(1, `บรรทัดหัวมี ${head.length} ช่อง (ต้องมี ${N_HEAD})`);
    else {
      if (head[0] !== 'H01' || head[1] !== 'recordPartnerBOpenAccount') P(1, `บรรทัดหัวต้องขึ้นต้นด้วย H01|recordPartnerBOpenAccount (เจอ ${cut(head.slice(0, 2).join('|'), 60)})`);
      if (!/^\d+$/.test(head[3])) P(1, 'fileNum ในบรรทัดหัวต้องเป็นตัวเลข');
      if (head[4] !== PARTNER) P(1, `partnerID ต้องเป็น ${PARTNER} (เจอ ${cut(head[4], 20)})`);
      if (head[5] !== String(lines.length - 1)) P(1, `totalRecordNum = ${cut(head[5], 10)} แต่มีร้าน ${lines.length - 1} บรรทัด`);
    }
    if (day !== now.date) P(1, `วันที่ของไฟล์ (${cut(day, 12)}) ต้องเป็นวันนี้ (${now.dmy}) KPAY เคยตอบ [H01] Wrong file date กับไฟล์ที่ไม่ได้ใช้วันที่ส่ง`);
    else if (now.hm >= '22:00') W(1, `ใกล้เวลาที่ KPAY ประมวลผล (${KPAY_ANSWER_AT}) ถ้าไฟล์ไปถึงหลังรอบนี้ อาจถูกตอบ Wrong file date พรุ่งนี้เช้าค่อยส่งด้วยวันที่ใหม่จะชัวร์กว่า`);

    const stores = [], trans = [], rows = [];
    lines.slice(1).forEach((line, idx) => {
      const ln = idx + 2, c = line.split('|');
      if (c.length !== N_COLS) { P(ln, `บรรทัด ${ln}: มี ${c.length} ช่อง (ต้องมี ${N_COLS})`); return; }
      const who = CJX_STORE.test(c[COL.store]) ? c[COL.store] : `บรรทัด ${ln}`;
      if (line.includes("'")) P(ln, `${who}: มีเครื่องหมาย '`);
      if (SMART_DASH.test(line)) P(ln, `${who}: มีขีดพิเศษ (– —) ที่ KPAY ไม่รับ`);
      const missing = Object.entries(MANDATORY).filter(([k]) => !c[k].trim()).map(([, n]) => n);
      if (missing.length) P(ln, `${who}: ช่องบังคับว่าง ${missing.join(', ')} (KPAY ตอบ Missing mandatory field)`);
      if (c[COL.type] && !RECORD_TYPE.test(c[COL.type])) P(ln, `${who}: recordType ต้องเป็น B ตามด้วยเลข 2 หลัก`);
      if (c[COL.trans] && !TRANS_ID.test(c[COL.trans])) P(ln, `${who}: transUniqeID ต้องเป็น REG ตามด้วยเลข 12 หลัก`);
      if (!CJX_STORE.test(c[COL.store])) P(ln, `${who}: sourceRefNum ต้องเป็นรหัสสาขา CJX ตามด้วยเลข 5 หลัก`);
      const tax = c[COL.taxId].trim();
      if (tax && !taxIdOk(tax)) P(ln, `${who}: ownerCitizenIDTaxID ไม่ใช่เลข 13 หลักที่ถูกต้อง (หลักตรวจสอบไม่ตรง) KPAY ตอบ CitizenID/TaxID invalid`);
      else if (tax.startsWith('1') && c[COL.shopType].trim().toLowerCase() === 'corporate') P(ln, `${who}: Shop_type เป็น Corporate แต่เลขผู้เสียภาษีขึ้นต้นด้วย 1 (เลขบุคคล)`);
      const nameEn = c[COL.nameEn];
      if (nameEn.trim() && !ascii(nameEn)) P(ln, `${who}: shopNameEng มีตัวอักษรที่ไม่ใช่ภาษาอังกฤษ (KPAY ตอบ ShopNameEng invalid)`);
      else if (nameEn.trim() && !NAME_EN_SEEN.test(nameEn)) W(ln, `${who}: shopNameEng มีเครื่องหมายที่ KPAY ยังไม่เคยรับ (${cut(nameEn, 60)}) ที่เคยผ่านมีแค่ a-z A-Z 0-9 เว้นวรรค , - _ ( )`);
      const thaiEn = EN_ADDRESS.filter((k) => c[k].trim() && !ascii(c[k]));
      if (thaiEn.length) P(ln, `${who}: ที่อยู่ภาษาอังกฤษมีตัวอักษรที่ไม่ใช่ English (คอลัมน์ ${thaiEn.map((k) => k + 1).join(', ')}) KPAY ตอบ Address (EN) requires English characters`);

      ADDR_ZIP.forEach((k) => { if (c[k].trim() && !/^\d{5}$/.test(c[k].trim())) P(ln, `${who}: รหัสไปรษณีย์ (คอลัมน์ ${k + 1}) ต้องเป็นเลข 5 หลัก (เจอ ${cut(c[k], 12)})`); });
      if (new Set(ADDR_ZIP.map((k) => c[k].trim())).size > 1) P(ln, `${who}: รหัสไปรษณีย์ 3 ช่องไม่ตรงกัน zipCode ${c[15]} · zipCodeEn ${c[46]} · taxZipCode ${c[57]} (ตัวเลขน่าจะสลับ/พิมพ์ผิด ลองเทียบกับที่อยู่จริงก่อน KPAY รับแล้วแก้ไม่ได้)`);
      if (geo && [12, 13, 14].every((k) => c[k].trim())) {
        const prov = c[14].trim() === 'กรุงเทพ' ? 'กรุงเทพมหานคร' : c[14].trim();
        const hit = geo.get(`${c[12].trim()}|${c[13].trim()}|${prov}`);
        if (!hit) P(ln, `${who}: ตำบล/อำเภอ/จังหวัด (${cut(c[12], 15)} · ${cut(c[13], 15)} · ${cut(c[14], 15)}) ไม่พบในตารางที่อยู่ไทย (สะกดผิดหรือจับคู่ผิดอำเภอ/จังหวัด)`);
        else {
          const zips = new Set(hit.map((h) => h[3]));
          ADDR_ZIP.forEach((k) => { if (/^\d{5}$/.test(c[k].trim()) && !zips.has(c[k].trim())) P(ln, `${who}: รหัสไปรษณีย์ ${c[k]} (คอลัมน์ ${k + 1}) ไม่ตรงกับตำบลนี้ ตารางที่อยู่ไทยให้ ${[...zips].sort().join('/')}`); });
          [[43, 0, 'subDistrictEn'], [44, 1, 'districtEn'], [45, 2, 'provinceEn']].forEach(([k, i, n]) => {
            if (c[k].trim() && !hit.some((h) => plain(h[i]) === plain(c[k]))) W(ln, `${who}: ${n} = ${cut(c[k], 25)} ไม่ตรงกับตารางที่อยู่ (${hit[0][i]}) KPAY ไม่เคยเช็กตัวสะกด แต่ควรเทียบกับของจริง`);
          });
        }
      }
      ADDR_NO.forEach((k) => { if (MONTH_NAME.test(c[k].trim())) P(ln, `${who}: เลขที่ (คอลัมน์ ${k + 1}) = ${cut(c[k], 12)} เหมือน Excel แปลงเลขที่เป็นวันที่ (เช่น 9/26 → Sep-26)`); });
      if (new Set(ADDR_NO.map((k) => c[k].trim())).size > 1) W(ln, `${who}: เลขที่ 3 ช่องไม่เหมือนกัน: addressNo = ${cut(c[5].trim(), 20) || 'ว่าง'} · addressNoEn = ${cut(c[36].trim(), 20) || 'ว่าง'} · taxAddressNo = ${cut(c[47].trim(), 20) || 'ว่าง'}`);
      Object.entries(ADDR_TAX_TH).forEach(([k, t]) => { if (c[k].trim() !== c[t].trim()) W(ln, `${who}: ${ADDR_TH[k]} ที่อยู่หลัก ≠ ที่อยู่ภาษี (${cut(c[k], 20)} / ${cut(c[t], 20)})`); });
      c.forEach((v, k) => { if (v !== v.trim()) W(ln, `${who}: คอลัมน์ ${k + 1} มีช่องว่างหน้า/หลังค่า (${cut(v.trim(), 20)}) KPAY เคยรับ แต่ควรลบออก`); });
      EN_ADDRESS.forEach((k) => { if (ascii(c[k]) && !ADDR_EN_SEEN.test(c[k])) W(ln, `${who}: ที่อยู่ EN คอลัมน์ ${k + 1} มีเครื่องหมายที่ KPAY ยังไม่เคยรับ (${cut(c[k], 30)}) ที่เคยผ่านมีแค่ a-z A-Z 0-9 เว้นวรรค ( ) / , . -`); });
      [43, 44, 45, 46].forEach((k) => { if (c[k < 46 ? k - 31 : 15].trim() && !c[k].trim()) W(ln, `${who}: ที่อยู่ภาษาไทยมี แต่ช่อง EN ว่าง (คอลัมน์ ${k + 1})`); });
      Object.entries(TH_PREFIX).forEach(([k, w]) => { if (new RegExp(`^(${w})`).test(c[k].trim())) W(ln, `${who}: ${ADDR_TH[k] || 'ที่อยู่'} (คอลัมน์ ${Number(k) + 1}) ขึ้นต้นด้วยคำว่า ${cut(c[k].trim(), 8)} ไฟล์ตัวอย่างของ KPAY บอกว่าไม่ต้องใส่`); });
      if (c[14].trim() === 'กรุงเทพ') W(ln, `${who}: province เป็น 'กรุงเทพ' (สาขาอื่นใช้ 'กรุงเทพมหานคร')`);
      if (c[16].trim() && !LATLNG.test(c[16].trim())) W(ln, `${who}: shopLocation ไม่ใช่รูปแบบ lat, long (${cut(c[16], 30)})`);
      if (!EMAIL.test(c[19].trim())) P(ln, `${who}: ownerEmail ไม่ใช่รูปแบบอีเมล`);
      if (c[58].trim() || !VAT_CODE.test(c[59].trim())) W(ln, `${who}: vatCode ต้องเป็นเลข 5 หลัก และ taxInvoiceType ปกติว่าง (เจอ vatCode ${cut(c[59], 8) || 'ว่าง'})`);
      if (c[30].trim() !== LOGO) W(ln, `${who}: shopImage = ${cut(c[30], 40)} (ปกติ ${LOGO})`);
      rows.push({ c, ln });
      const odd = Object.entries(USUAL).filter(([k, [, v]]) => c[k].trim() !== v).map(([k, [n, v]]) => `${n} = ${cut(c[k], 20) || 'ว่าง'} (ปกติ ${v})`);
      if (odd.length) W(ln, `${who}: ค่าไม่เหมือนสาขาที่ผ่านมา: ${odd.join(' · ')}`);
      stores.push(c[COL.store]); trans.push(c[COL.trans]);
    });
    if (rows.length > 2) {
      Object.entries(SAME_HIDDEN).forEach(([k, n]) => {
        const count = new Map();
        rows.forEach(({ c }) => count.set(c[k].trim(), (count.get(c[k].trim()) || 0) + 1));
        const [top, freq] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
        rows.forEach(({ c, ln }) => { if (c[k].trim() !== top && freq > rows.length / 2) W(ln, `${c[COL.store]}: ${n} ต่างจากสาขาอื่นในไฟล์ (ปกติทุกสาขาใช้ค่าเดียวกัน)`); });
      });
    }
    const dupOf = (a) => [...new Set(a.filter((x) => x && a.filter((y) => y === x).length > 1))].sort();
    if (dupOf(stores).length) P(0, `รหัสสาขาซ้ำในไฟล์: ${dupOf(stores).slice(0, 10).join(', ')}`);
    if (dupOf(trans).length) W(0, `transUniqeID ซ้ำในไฟล์: ${dupOf(trans).slice(0, 10).join(', ')} (KPAY เคยรับ แต่ควรไม่ซ้ำ)`);
    return { problems, warnings };
  }

  const api = { check, loadAddressTable, taxIdOk, addressReady: () => !!geo, _setGeo: (m) => { geo = m; } };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KpayRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
