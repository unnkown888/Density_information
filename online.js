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
async function postSheet(body, tries = SEND_TRIES) {
  for (let i = 1; ; i++) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), SEND_TIMEOUT_MS);
    try {
      const res = await fetch(SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: stop.signal });
      const out = await res.json();
      if (out.ok || out.error !== 'server_error' || i >= tries) return out;
    } catch {
      if (i >= tries) return { ok: false, error: 'network' };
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
  return postSheet({ action: 'reserve', person: personRow(session), replaces, session });
}

// ส่งผลเท่าที่ทำแล้วช่วงพัก ให้หน้าผู้วิจัยเห็นความคืบหน้า ถ้าส่งไม่ได้ก็ข้ามไป เพราะตอนจบจะส่งทั้งหมดอีกครั้ง
const sendProgress = (session) => { if (session.online) postSheet({ action: 'progress', person: personRow(session), session }, 1); };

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
    const out = await postSheet({ action: 'finish', person: personRow(s), trials: trialRows(s), session: s });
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

/* ---------------- หน้าผู้วิจัย: ดูผลจากทุกเครื่อง ---------------- */
const LIVE_EVERY_MS = 10000;
const live = { key: '', sessions: [], versions: {}, at: null, failed: false, dirty: false, timer: null, removals: 0 };
// ออนไลน์ = ผลทุกเครื่องจากชีต | ไม่ได้ใส่รหัสดูผลออนไลน์ = เฉพาะผลในเครื่องนี้
const viewSessions = () => (live.key ? live.sessions : loadDB().sessions);

async function pullResults(key) {
  const { removals } = live;
  const out = await postSheet({ action: 'results', key, have: live.versions }, 2);
  if (!out.ok || removals !== live.removals) return out; // มีการลบระหว่างรอ คำตอบนี้จึงเก่าแล้ว
  if (!out.versions || !Array.isArray(out.changed)) return { ok: false, error: 'bad_request' };
  const fresh = out.changed.map((text) => { try { return cleanSession(JSON.parse(text)); } catch { return null; } }).filter(Boolean);
  const kept = live.sessions.filter((s) => s.sessionId in out.versions && !fresh.some((x) => x.sessionId === s.sessionId));
  if (fresh.length || kept.length !== live.sessions.length) live.dirty = true;
  live.sessions = [...kept, ...fresh];
  live.versions = out.versions;
  live.at = new Date();
  return out;
}

// คืนข้อความผิดพลาด หรือค่าว่างถ้าเข้าได้
async function startLive(key) {
  stopLive();
  const out = await pullResults(key);
  if (!out.ok) {
    return { wrong_key: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', locked: 'ใส่รหัสผิดหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่',
      no_key: 'ยังไม่ได้ตั้งรหัสดูผล (VIEW_KEY อย่างน้อย 8 ตัว) ใน Apps Script', bad_request: 'Apps Script ยังเป็นโค้ดเก่า กรุณาอัปเดต Code.gs แล้วเผยแพร่เวอร์ชันใหม่' }[out.error]
      ?? 'เชื่อมต่อ Google Sheets ไม่ได้ กรุณาเช็กอินเทอร์เน็ตแล้วลองอีกครั้ง';
  }
  live.key = key;
  live.dirty = false;
  live.timer = setTimeout(liveTick, LIVE_EVERY_MS);
  return '';
}
function stopLive() {
  clearTimeout(live.timer);
  Object.assign(live, { key: '', sessions: [], versions: {}, at: null, failed: false, dirty: false, timer: null });
}
// ลบผลของหนึ่งคนออกจากชีตและจากเครื่องนี้ คืนข้อความผิดพลาด หรือค่าว่างถ้าลบได้
async function removeResult(id) {
  const { key } = live;
  const out = await postSheet({ action: 'remove', key, id });
  if (!out.ok) {
    return { bad_request: 'Apps Script ยังเป็นโค้ดเก่า กรุณาอัปเดต Code.gs แล้วเผยแพร่เวอร์ชันใหม่', wrong_key: 'รหัสดูผลถูกเปลี่ยนแล้ว กรุณาเข้าสู่ระบบใหม่',
      locked: 'มีการใส่รหัสผิดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่' }[out.error] ?? 'เชื่อมต่อ Google Sheets ไม่ได้ กรุณาเช็กอินเทอร์เน็ตแล้วลองอีกครั้ง';
  }
  const db = loadDB();
  if (db.sessions.some((s) => s.sessionId === id)) saveDB({ ...db, sessions: db.sessions.filter((s) => s.sessionId !== id) });
  if (live.key === key) {
    live.removals += 1;
    live.sessions = live.sessions.filter((s) => s.sessionId !== id);
    delete live.versions[id];
  }
  return '';
}
async function liveTick() {
  const { key } = live;
  if (!key) return;
  if (!document.hidden) {
    const out = await pullResults(key);
    if (live.key !== key) { if (!live.key) stopLive(); return; } // ออกจากระบบระหว่างรอ
    live.failed = !out.ok;
    if (live.dirty && refreshAdmin()) live.dirty = false;
    const el = document.getElementById('live-status');
    if (el) el.innerHTML = liveText();
  }
  live.timer = setTimeout(liveTick, LIVE_EVERY_MS);
}
function liveText() {
  if (!ONLINE) return '';
  if (!live.key) return '<span class="issues">แสดงเฉพาะผลในเครื่องนี้ ถ้าต้องการดูทุกเครื่อง ให้ออกจากระบบแล้วเข้าใหม่ด้วยรหัสดูผลออนไลน์</span>';
  const time = live.at.toLocaleTimeString('th-TH');
  return live.failed ? `<span class="issues">ดึงผลล่าสุดไม่ได้ กำลังลองใหม่ (ข้อมูลเมื่อ ${time})</span>` : `<span class="ok">● ผลจากทุกเครื่อง</span> · อัปเดตล่าสุด ${time} (อัปเดตเอง)`;
}

// ข้อมูลในชีตมาจากหน้าเว็บสาธารณะ จึงสร้างใหม่จากค่าที่ตรวจแล้วเท่านั้น รูปแบบผิดให้ทิ้งทั้งรายการ
function cleanSession(r) {
  const must = (ok) => { if (!ok) throw new Error('invalid session'); };
  const text = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
  const number = (v) => (Number.isFinite(v) ? v : null);
  const date = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
  const perm = (list, all) => Array.isArray(list) && list.length === all.length && all.every((x) => list.includes(x));
  const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const nums = Array.from({ length: 10 }, (_, i) => i + 1);
  must(r && /^[a-z0-9-]{6,40}$/.test(r.sessionId) && Number.isInteger(r.participantNo) && r.participantNo >= 1 && r.participantNo <= PLANNED_PARTICIPANTS);
  must(r.stimulusSet === STIMULUS_SET && perm(r.order, LEVEL_KEYS) && r.setMap && perm(LEVEL_KEYS.map((lv) => r.setMap[lv]), TOPIC_SETS));
  must(r.itemOrder && LEVEL_KEYS.every((lv) => perm(r.itemOrder[lv], nums)));
  const order = [...r.order];
  const setMap = Object.fromEntries(LEVEL_KEYS.map((lv) => [lv, r.setMap[lv]]));
  const itemOrder = Object.fromEntries(LEVEL_KEYS.map((lv) => [lv, [...r.itemOrder[lv]]]));
  const seen = new Set();
  const trials = list(r.trials, 30).map((t) => {
    must(t && LEVEL_KEYS.includes(t.level) && nums.includes(t.itemNo) && !seen.has(t.level + t.itemNo));
    seen.add(t.level + t.itemNo);
    const item = TOPICS.find((x) => x.set === setMap[t.level] && x.itemNo === t.itemNo);
    const pick = OPTION_LABELS.indexOf(t.chosenLabel);
    must(pick >= 0);
    const lv = LEVEL_KEYS.indexOf(t.level);
    const block = order.indexOf(t.level) + 1;
    const trialInBlock = itemOrder[t.level].indexOf(t.itemNo) + 1;
    const statusReason = Object.hasOwn(REASON_LABELS, t.statusReason) ? t.statusReason : '';
    return {
      trialOverall: (block - 1) * 10 + trialInBlock, block, trialInBlock, level: t.level, levelLabel: DENSITY_LEVELS[t.level].label,
      topicSet: item.set, itemId: item.id, itemNo: item.itemNo, itemType: item.type, question: item.question,
      chosenLabel: OPTION_LABELS[pick], chosen: item.options[pick], correctLabel: OPTION_LABELS[item.correctIndex], correctAnswer: item.options[item.correctIndex],
      isCorrect: pick === item.correctIndex, choseLure: pick === item.lureIndex, rtMs: validTime(t.rtMs) ? t.rtMs : null,
      status: statusReason ? 'error' : 'complete', statusReason, sentenceCount: DENSITY_LEVELS[t.level].sentences, charCount: item.passages[t.level].replace(/\s/g, '').length,
      answerSentence: SENTENCE_POSITIONS[item.itemNo].answer[lv], lureSentence: SENTENCE_POSITIONS[item.itemNo].lure[lv],
      fullyVisible: t.fullyVisible === true, fontPx: number(t.fontPx), frameWidth: number(t.frameWidth), frameHeight: number(t.frameHeight),
      leftPage: t.leftPage === true, timestamp: date(t.timestamp),
    };
  });
  return {
    sessionId: r.sessionId, participantNo: r.participantNo, name: text(r.name, 100), age: number(r.age), gender: text(r.gender, 20),
    startedAt: date(r.startedAt), finishedAt: date(r.finishedAt), completed: r.completed === true && trials.length === 30, stimulusSet: STIMULUS_SET,
    counterbalance: r.counterbalance === 'random' ? 'random' : 'balanced', shuffleQuestions: r.shuffleQuestions === true, order, rotation: number(r.rotation), setMap, itemOrder,
    screen: { width: number(r.screen?.width), height: number(r.screen?.height), dpr: number(r.screen?.dpr) }, device: Object.hasOwn(DEVICE_LABELS, r.device) ? r.device : '', trials,
    rests: list(r.rests, 2).map((x) => ({ afterBlock: number(x?.afterBlock), startedAt: date(x?.startedAt), durationMs: number(x?.durationMs), skipped: x?.skipped === true })),
    events: list(r.events, 200).map((x) => ({ type: text(x?.type, 40), detail: text(x?.detail), trial: number(x?.trial), at: date(x?.at) })),
  };
}
