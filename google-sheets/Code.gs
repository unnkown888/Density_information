/* =====================================================================
 * รับผลการทดลองจากหน้าเว็บมาเก็บใน Google Sheets ไฟล์นี้
 * วิธีตั้งค่าอยู่ใน google-sheets/วิธีตั้งค่า.md
 *
 * หน้าเว็บส่งมา 2 แบบ
 *  - reserve : จองเลขที่ตอนกดเริ่ม กันเลขซ้ำข้ามเครื่อง
 *  - finish  : ส่งผลทั้งหมดเมื่อทำครบ 30 ข้อ
 * สคริปต์นี้รับข้อมูลอย่างเดียว ไม่มีคำสั่งให้คนนอกอ่านผลในชีต
 * ===================================================================== */

const MAX_NO = 36;
const TRIALS = 30;
const PEOPLE_SHEET = 'สรุปรายคน';
const TRIAL_SHEET = 'รายข้อ';
const DOING = 'กำลังทำ';
const DONE = 'ครบ';

// ลำดับคอลัมน์ต้องตรงกับ personRow() และ trialRows() ใน online.js
const PEOPLE_HEAD = ['session_id', 'เลขที่', 'ชื่อจริง', 'อายุ', 'เพศ', 'สถานะ', 'เริ่มทำ', 'ทำเสร็จ', 'อุปกรณ์', 'ขนาดจอ', 'ลำดับระดับ', 'การหมุนชุด',
  'ต่ำ: ถูก', 'ต่ำ: วินาที/ข้อ', 'ปานกลาง: ถูก', 'ปานกลาง: วินาที/ข้อ', 'สูง: ถูก', 'สูง: วินาที/ข้อ', 'ข้อที่ไม่นำเวลามาคิด', 'ชุดโจทย์'];
const TRIAL_HEAD = ['session_id', 'เลขที่', 'ข้อที่ทำ', 'ชุดที่', 'ข้อในชุด', 'ระดับ', 'ชุดบทความ', 'รหัสเรื่อง', 'ชนิดคำถาม', 'คำถาม',
  'คำตอบที่เลือก', 'คำตอบที่ถูก', 'ถูก (1/0)', 'เลือกตัวลวง (1/0)', 'เวลา (วินาที)', 'สถานะข้อมูล', 'สาเหตุ', 'แสดงครบจอ (1/0)', 'ขนาดอักษร (px)', 'เวลาที่ตอบ'];
const COL_NO = 2;
const COL_STATUS = 6;

function doGet() { return reply({ ok: true, message: 'พร้อมรับผลการทดลอง' }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000); // คนส่งพร้อมกันให้เข้าทีละคน
    const data = JSON.parse(e.postData.contents);
    if (data.action === 'reserve') return reply(reserve(data));
    if (data.action === 'finish') return reply(finish(data));
    return reply({ ok: false, error: 'bad_request' });
  } catch (err) {
    console.error(err);
    return reply({ ok: false, error: 'server_error' });
  } finally {
    lock.releaseLock();
  }
}

function reserve(data) {
  const row = data.person;
  if (!validPerson(row)) return { ok: false, error: 'bad_request' };
  const sheet = getSheet(PEOPLE_SHEET, PEOPLE_HEAD);
  const rows = readRows(sheet);
  if (rows.some((r) => r[0] === row[0])) return { ok: true }; // ส่งซ้ำเพราะเน็ตช้า
  const at = rows.findIndex((r) => Number(r[COL_NO - 1]) === row[COL_NO - 1]);
  if (at < 0) {
    writeRows(sheet, sheet.getLastRow() + 1, [withStatus(row, DOING)]);
    return { ok: true };
  }
  // เครื่องเดิมรีเฟรชหน้าก่อนตอบข้อแรก ให้ใช้เลขเดิมต่อได้
  const replaces = Array.isArray(data.replaces) ? data.replaces : [];
  if (rows[at][COL_STATUS - 1] === DOING && replaces.indexOf(rows[at][0]) >= 0) {
    writeRows(sheet, at + 2, [withStatus(row, DOING)]);
    return { ok: true };
  }
  return { ok: false, error: 'taken' };
}

function finish(data) {
  const row = data.person;
  const trials = data.trials;
  if (!validPerson(row) || !Array.isArray(trials) || trials.length !== TRIALS
    || trials.some((t) => !Array.isArray(t) || t.length !== TRIAL_HEAD.length || t[0] !== row[0])) return { ok: false, error: 'bad_request' };
  const people = getSheet(PEOPLE_SHEET, PEOPLE_HEAD);
  const rows = readRows(people);
  const at = rows.findIndex((r) => r[0] === row[0]);
  if (at >= 0 && rows[at][COL_STATUS - 1] !== DOING) return { ok: true }; // รับไว้แล้ว ไม่บันทึกซ้ำ

  const sheet = getSheet(TRIAL_SHEET, TRIAL_HEAD);
  if (!readRows(sheet).some((r) => r[0] === row[0])) writeRows(sheet, sheet.getLastRow() + 1, trials);
  // แถวที่จองไว้ถูกลบไปแล้ว: เก็บผลไว้ก่อนเสมอ และเตือนถ้าเลขซ้ำกับคนอื่น
  const clash = at < 0 && rows.some((r) => Number(r[COL_NO - 1]) === row[COL_NO - 1]);
  writeRows(people, at >= 0 ? at + 2 : people.getLastRow() + 1, [withStatus(row, clash ? 'ครบ (เลขที่ซ้ำ โปรดตรวจ)' : DONE)]);
  return { ok: true };
}

function validPerson(row) {
  return Array.isArray(row) && row.length === PEOPLE_HEAD.length && typeof row[0] === 'string' && /^[a-z0-9-]{6,40}$/.test(row[0])
    && Number.isInteger(row[COL_NO - 1]) && row[COL_NO - 1] >= 1 && row[COL_NO - 1] <= MAX_NO;
}
function withStatus(row, status) { const r = row.slice(); r[COL_STATUS - 1] = status; return r; }

function getSheet(name, head) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}
function readRows(sheet) {
  const n = sheet.getLastRow() - 1;
  return n > 0 ? sheet.getRange(2, 1, n, COL_STATUS).getValues() : [];
}
function writeRows(sheet, at, rows) {
  sheet.getRange(at, 1, rows.length, rows[0].length).setValues(rows.map((r) => r.map(clean)));
  SpreadsheetApp.flush();
}
// วันเวลาให้เป็นวันเวลาจริง และกันข้อความที่ขึ้นต้นเหมือนสูตรไม่ให้ชีตคำนวณ
function clean(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v !== 'string') return '';
  if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v)) return new Date(v);
  const s = v.slice(0, 500);
  return /^[=+\-@']/.test(s) ? `'${s}` : s;
}
function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
