/* =====================================================================
 * รับผลการทดลองจากหน้าเว็บมาเก็บใน Google Sheets ไฟล์นี้
 * วิธีตั้งค่าอยู่ใน google-sheets/วิธีตั้งค่า.md
 *
 * หน้าเว็บส่งมา 5 แบบ
 *  - reserve : จองเลขที่ตอนกดเริ่ม กันเลขซ้ำข้ามเครื่อง
 *  - progress: ส่งผลเท่าที่ทำแล้วช่วงพักระหว่างชุด
 *  - finish  : ส่งผลทั้งหมดเมื่อทำครบ 30 ข้อ
 *  - results : หน้าผู้วิจัยขอดูผลทุกคน ต้องมีรหัสตรงกับ VIEW_KEY
 *  - remove  : หน้าผู้วิจัยสั่งลบผลของหนึ่งคน ต้องมีรหัสตรงกับ VIEW_KEY
 *
 * ตั้ง VIEW_KEY ที่ การตั้งค่าโปรเจ็กต์ → คุณสมบัติของสคริปต์ (อย่าพิมพ์รหัสลงในไฟล์นี้)
 * ===================================================================== */

const MAX_NO = 40; // เลขที่ในห้อง (คนที่ไม่ได้เข้าร่วมกันไว้ที่หน้าเว็บ ใน app.js)
const TRIALS = 30;
const PEOPLE_SHEET = 'สรุปรายคน';
const TRIAL_SHEET = 'รายข้อ';
const WEB_SHEET = 'ข้อมูลหน้าเว็บ'; // ผลฉบับเต็มสำหรับหน้าผู้วิจัย ไม่ต้องแก้ไขเอง
const WEB_HEAD = ['session_id', 'เลขที่', 'อัปเดต', 'ส่วนที่ 1', 'ส่วนที่ 2', 'ส่วนที่ 3'];
const CHUNK = 45000; // หนึ่งช่องของชีตเก็บได้ไม่เกิน 50,000 ตัวอักษร
const MIN_KEY = 8;
const MAX_WRONG = 20; // ใส่รหัสผิดเกินนี้ใน 10 นาที จะพักการตรวจรหัส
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
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.action === 'results') return reply(results(data)); // อ่านอย่างเดียว ไม่ต้องต่อคิวกับผู้เข้าร่วม
    return write(data);
  } catch (err) {
    console.error(err);
    return reply({ ok: false, error: 'server_error' });
  }
}

function write(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000); // คนส่งพร้อมกันให้เข้าทีละคน
    if (data.action === 'reserve') return reply(reserve(data));
    if (data.action === 'progress') return reply(progress(data));
    if (data.action === 'finish') return reply(finish(data));
    if (data.action === 'remove') return reply(remove(data));
    return reply({ ok: false, error: 'bad_request' });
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
    saveWeb(row, data.session);
    return { ok: true };
  }
  // เครื่องเดิมรีเฟรชหน้าก่อนตอบข้อแรก ให้ใช้เลขเดิมต่อได้
  const replaces = Array.isArray(data.replaces) ? data.replaces : [];
  if (rows[at][COL_STATUS - 1] === DOING && replaces.indexOf(rows[at][0]) >= 0) {
    writeRows(sheet, at + 2, [withStatus(row, DOING)]);
    saveWeb(row, data.session);
    return { ok: true };
  }
  return { ok: false, error: 'taken' };
}

function progress(data) {
  const row = data.person;
  if (!validPerson(row)) return { ok: false, error: 'bad_request' };
  const mine = readRows(getSheet(PEOPLE_SHEET, PEOPLE_HEAD)).find((r) => r[0] === row[0]);
  if (mine && mine[COL_STATUS - 1] === DOING) saveWeb(row, data.session);
  return { ok: true };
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
  saveWeb(row, data.session);
  // แถวที่จองไว้ถูกลบไปแล้ว: เก็บผลไว้ก่อนเสมอ และเตือนถ้าเลขซ้ำกับคนอื่น
  const clash = at < 0 && rows.some((r) => Number(r[COL_NO - 1]) === row[COL_NO - 1]);
  writeRows(people, at >= 0 ? at + 2 : people.getLastRow() + 1, [withStatus(row, clash ? 'ครบ (เลขที่ซ้ำ โปรดตรวจ)' : DONE)]);
  return { ok: true };
}

/* ---------- ผลสำหรับหน้าผู้วิจัย ---------- */
function saveWeb(row, session) {
  if (!session || session.sessionId !== row[0]) return;
  const text = JSON.stringify(session);
  if (text.length > CHUNK * 3) return;
  const sheet = getSheet(WEB_SHEET, WEB_HEAD);
  const at = webIndex(sheet).findIndex((r) => r[0] === row[0]);
  // เติม ~ นำหน้า กันชีตอ่านข้อความเป็นสูตรหรือตัวเลข
  const parts = [0, 1, 2].map((i) => `~${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  const to = at < 0 ? sheet.getLastRow() + 1 : at + 2;
  needRows(sheet, to);
  sheet.getRange(to, 1, 1, WEB_HEAD.length).setValues([[row[0], row[COL_NO - 1], Date.now(), ...parts]]);
  SpreadsheetApp.flush();
}
function webIndex(sheet) {
  const n = sheet.getLastRow() - 1;
  return n > 0 ? sheet.getRange(2, 1, n, 3).getValues() : [];
}

// คืนคำตอบผิดพลาดถ้ารหัสไม่ผ่าน คืน null ถ้าผ่าน
function denied(data) {
  const key = PropertiesService.getScriptProperties().getProperty('VIEW_KEY') || '';
  if (key.length < MIN_KEY) return { ok: false, error: 'no_key' };
  const cache = CacheService.getScriptCache();
  const wrong = Number(cache.get('wrong') || 0);
  if (wrong >= MAX_WRONG) return { ok: false, error: 'locked' };
  if (data.key !== key) {
    cache.put('wrong', String(wrong + 1), 600);
    return { ok: false, error: 'wrong_key' };
  }
  return null;
}

// ลบผลของหนึ่งคนออกจากทุกแผ่น สั่งซ้ำได้ แผ่นสรุปรายคนลบท้ายสุด ถ้าสะดุดกลางทางหน้าเว็บจะยังแสดงให้กดลบใหม่
function remove(data) {
  const no = denied(data);
  if (no) return no;
  if (typeof data.id !== 'string' || !/^[a-z0-9-]{6,40}$/.test(data.id)) return { ok: false, error: 'bad_request' };
  removeRows(getSheet(TRIAL_SHEET, TRIAL_HEAD), data.id);
  removeRows(getSheet(WEB_SHEET, WEB_HEAD), data.id);
  removeRows(getSheet(PEOPLE_SHEET, PEOPLE_HEAD), data.id);
  SpreadsheetApp.flush();
  return { ok: true };
}
function removeRows(sheet, id) {
  const n = sheet.getLastRow() - 1;
  if (n < 1) return;
  const ids = sheet.getRange(2, 1, n, 1).getValues().map((r) => r[0]);
  const count = ids.filter((x) => x === id).length;
  if (!count) return;
  sheet.insertRowsAfter(sheet.getMaxRows(), count); // เติมแถวว่างท้ายแผ่น ให้จำนวนแถวเท่าเดิม
  // ลบจากล่างขึ้นบนทีละช่วงที่ติดกัน เลขแถวที่เหลือจึงไม่เลื่อน
  for (let i = n - 1; i >= 0; i--) {
    if (ids[i] !== id) continue;
    const end = i;
    while (i > 0 && ids[i - 1] === id) i--;
    sheet.deleteRows(i + 2, end - i + 1);
  }
}

function results(data) {
  const no = denied(data);
  if (no) return no;
  // แสดงเฉพาะคนที่ยังมีแถวในแผ่นสรุปรายคน ลบแถวนั้นแล้วหน้าเว็บจะไม่แสดง
  const people = {};
  readRows(getSheet(PEOPLE_SHEET, PEOPLE_HEAD)).forEach((r) => { people[r[0]] = true; });
  const have = data.have || {};
  const sheet = getSheet(WEB_SHEET, WEB_HEAD);
  const versions = {};
  const changed = [];
  webIndex(sheet).forEach((r, i) => {
    if (!people[r[0]]) return;
    versions[r[0]] = r[2];
    if (have[r[0]] === r[2]) return; // หน้าเว็บมีฉบับล่าสุดแล้ว ไม่ต้องส่งซ้ำ
    changed.push(sheet.getRange(i + 2, 4, 1, 3).getValues()[0].map((x) => String(x).slice(1)).join(''));
  });
  return { ok: true, versions, changed };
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
// แผ่นใหม่มี 1,000 แถว แต่ผล 36 คนต้องใช้ 1,081 แถว
function needRows(sheet, last) {
  const more = last - sheet.getMaxRows();
  if (more > 0) sheet.insertRowsAfter(sheet.getMaxRows(), more);
}
function writeRows(sheet, at, rows) {
  needRows(sheet, at + rows.length - 1);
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
