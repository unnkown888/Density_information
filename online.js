/* =====================================================================
 * ส่งผลเข้า Google Sheets ของทีมวิจัย
 * วาง URL ที่ได้จาก Apps Script (ลงท้ายด้วย /exec) ระหว่างเครื่องหมายคำพูดข้างล่าง
 * ถ้าเว้นว่างไว้ เว็บจะเก็บผลในเครื่องอย่างเดียวเหมือนเดิม
 * วิธีตั้งค่าอยู่ใน google-sheets/วิธีตั้งค่า.md
 * ===================================================================== */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbyKTOSwkq-ATNL-CmqcwatVwtlmUjHOFYjpj5HihNhfQI9X4jMheS4gSqVvqkrLaaMD/exec';

const ONLINE = SHEET_URL !== '';
const SEND_TIMEOUT_MS = 30000;
const SEND_TRIES = 3;
const RESERVED_KEY = 'density_reserved_v1';
const sending = new Map(); // sessionId ที่กำลังส่ง → ผลลัพธ์ที่รออยู่

// ใช้ text/plain เพราะ Apps Script ไม่รองรับการถามสิทธิ์ล่วงหน้า (CORS preflight)
async function postSheet(body) {
  for (let i = 1; ; i++) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), SEND_TIMEOUT_MS);
    try {
      const res = await fetch(SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: stop.signal });
      const out = await res.json();
      if (out.ok || out.error !== 'server_error' || i >= SEND_TRIES) return out;
    } catch {
      if (i >= SEND_TRIES) return { ok: false, error: 'network' };
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 1500 * i));
  }
}

/* ลำดับคอลัมน์ต้องตรงกับ PEOPLE_HEAD และ TRIAL_HEAD ใน google-sheets/Code.gs */
const sec = (ms) => (Number.isFinite(ms) ? Math.round(ms) / 1000 : '');
function personRow(s) {
  const stats = LEVEL_KEYS.map((lv) => sectionStats(sectionTrials(s, lv)));
  return [s.sessionId, s.participantNo, s.name, s.age ?? '', s.gender, '', s.startedAt, s.finishedAt ?? '', DEVICE_LABELS[s.device], `${s.screen.width}×${s.screen.height}`,
    s.order.map((lv) => DENSITY_LEVELS[lv].label).join(' > '), s.rotation,
    ...stats.flatMap((x) => (s.completed ? [x.correct, sec(x.mean * 1000)] : ['', ''])),
    s.completed ? s.trials.filter((t) => t.status === 'error').length : '', s.stimulusSet];
}
const trialRows = (s) => s.trials.map((t) => [s.sessionId, s.participantNo, t.trialOverall, t.block, t.trialInBlock, t.levelLabel, t.topicSet, t.itemId, t.itemType, t.question,
  t.chosen, t.correctAnswer, t.isCorrect ? 1 : 0, t.choseLure ? 1 : 0, sec(t.rtMs), STATUS_LABELS[t.status], REASON_LABELS[t.statusReason] ?? '', t.fullyVisible ? 1 : 0, t.fontPx, t.timestamp]);

// จำรหัสที่เครื่องนี้เคยใช้จอง ถ้ารีเฟรชหรือเน็ตหลุดหลังจองสำเร็จ จะได้จองเลขเดิมต่อได้
function reserveNumber(session) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(RESERVED_KEY)) || {}; } catch { /* เริ่มใหม่ */ }
  const replaces = all[session.participantNo] ?? [];
  all[session.participantNo] = [...replaces, session.sessionId];
  localStorage.setItem(RESERVED_KEY, JSON.stringify(all));
  return postSheet({ action: 'reserve', person: personRow(session), replaces });
}

// ผลที่ทำครบแล้วแต่ยังไม่ถึงชีต (เช่น เน็ตหลุด)
const unsentSessions = () => (ONLINE ? loadDB().sessions.filter((s) => s.online && s.completed && !s.sentAt) : []);

function sendResult(sessionId) {
  if (!sending.has(sessionId)) sending.set(sessionId, sendOnce(sessionId).finally(() => sending.delete(sessionId)));
  return sending.get(sessionId);
}
async function sendOnce(sessionId) {
  const s = loadDB().sessions.find((x) => x.sessionId === sessionId);
  if (!s || s.sentAt) return true;
  try {
    const out = await postSheet({ action: 'finish', person: personRow(s), trials: trialRows(s) });
    if (!out.ok) return false;
    // อ่านใหม่ก่อนเขียน เพราะระหว่างรออาจมีคนอื่นเริ่มทำในเครื่องเดียวกัน
    const db = loadDB();
    const saved = db.sessions.find((x) => x.sessionId === sessionId);
    if (saved) { saved.sentAt = new Date().toISOString(); saveDB(db); }
    return true;
  } catch {
    return false;
  }
}

// แสดงสถานะการส่งใน #send-status ของหน้าปัจจุบัน
async function sendAndShow(ids) {
  const show = (cls, html) => { const box = document.getElementById('send-status'); if (box) { box.className = `send ${cls}`; box.innerHTML = html; } };
  show('', 'กำลังส่งผลให้ทีมวิจัย… กรุณาอย่าเพิ่งปิดหน้านี้');
  let ok = true;
  for (const id of ids) ok = (await sendResult(id)) && ok;
  if (ok) show('ok', '✓ ส่งผลให้ทีมวิจัยเรียบร้อยแล้ว ปิดหน้านี้ได้เลย');
  else show('bad', 'ยังส่งผลไม่สำเร็จ ผลยังอยู่ในเครื่องนี้ กรุณาเช็กอินเทอร์เน็ตแล้วกดส่งอีกครั้ง<br><button class="btn primary" data-action="resend">ส่งผลอีกครั้ง</button>');
}
window.addEventListener('beforeunload', (e) => { if (sending.size) { e.preventDefault(); e.returnValue = ''; } });
