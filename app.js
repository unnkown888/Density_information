/* =====================================================================
 * เว็บไซต์ทดลอง: ความหนาแน่นของข้อมูลบนหน้าจอ กับการค้นหาข้อมูล
 * ข้อมูลทั้งหมดเก็บใน localStorage ของเบราว์เซอร์เครื่องที่ใช้ทดลอง
 * ไฟล์นี้ = ฝั่งผู้เข้าร่วม การจับเวลา และการบันทึก | admin.js = ฝั่งผู้วิจัย
 * ===================================================================== */

const DB_KEY = 'density_experiment_db_v9';
// ผลจากเนื้อหาชุดก่อน ๆ (v1 = 9 ข้อ, v2 = 30 ข้อแบบไม่หมุนชุด, v3 = บทความก่อนปรับให้ 30 เรื่องต่างกัน, v4 = ข้อเวลาแบบใช้ข้อมูลจุดเดียว, v5 = ข้อเวลาแบบคำนวณ, v6 = ข้อเวลาแบบเชื่อมโยง, v7 = บทความที่ใช้ในรอบทดลองใช้, v8 = บทความที่มีข้อถามตัวเลข) ไม่ใช้แล้ว ลบได้จากหน้าผู้วิจัย
const LEGACY_DB_KEYS = ['density_experiment_db_v1', 'density_experiment_db_v2', 'density_experiment_db_v3', 'density_experiment_db_v4', 'density_experiment_db_v5', 'density_experiment_db_v6', 'density_experiment_db_v7', 'density_experiment_db_v8'];
const SETTINGS_KEY = 'density_experiment_settings_v1';
const LEVEL_KEYS = ['low', 'medium', 'high'];
const CLASS_SIZE = 40; // เลขที่ในห้อง 1–40
const NOT_JOINING = [1, 28, 34, 37]; // เลขที่ที่ไม่ได้ทำการทดลอง
// เลขที่ของผู้เข้าร่วมเรียงจากน้อยไปมาก ตำแหน่งในรายการนี้ = ลำดับผู้เข้าร่วม 1–36 ในตารางที่ 3.2 และ 3.3
const JOINING = Array.from({ length: CLASS_SIZE }, (_, i) => i + 1).filter((no) => !NOT_JOINING.includes(no));
const PLANNED_PARTICIPANTS = JOINING.length; // 36 = 6 ลำดับ × 6 คน
const planOrder = (no) => JOINING.indexOf(no) + 1; // เลขที่ 2 → ลำดับ 1, เลขที่ 40 → ลำดับ 36 (0 = ไม่ได้เข้าร่วม)
const REST_MS = 30000; // เวลาพักระหว่างชุด ไม่รวมในเวลาตอบ
const BUTTON_DELAY_MS = 3000; // ปุ่มเริ่มข้อฝึกหัดและปุ่มข้ามการพักกดได้หลังจากนี้
const CLICK_GUARD_MS = 300; // ไม่รับคลิกทันทีหลังเปลี่ยนหน้า กันดับเบิลคลิกข้ามหน้า
const TOPIC_SETS = ['A', 'B', 'C'];
const OPTION_LABELS = ['ก', 'ข', 'ค', 'ง'];
const PERMS = [
  ['low', 'medium', 'high'], ['low', 'high', 'medium'],
  ['medium', 'low', 'high'], ['medium', 'high', 'low'],
  ['high', 'low', 'medium'], ['high', 'medium', 'low'],
];

const DEFAULT_SETTINGS = {
  showTimer: false,
  practice: true,
  counterbalance: 'balanced', // 'balanced' = ตามเลขที่ | 'random' = สุ่ม
  shuffleQuestions: true,
};

const app = document.getElementById('app');
let screenAt = 0;
let run = null; // สถานะของการทดลองที่กำลังดำเนินอยู่

/* ---------------- ยูทิลิตี ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const fmtSec = (ms) => (ms / 1000).toFixed(2);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
function sd(xs) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
const fmtNum = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const participantCode = (no) => `P${String(no).padStart(3, '0')}`; // เลขที่ 12 → P012
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('th-TH') : '–');

/* ---------------- ที่เก็บข้อมูล ---------------- */
function loadDB() {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || { sessions: [] }; } catch { return { sessions: [] }; }
}
function saveDB(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
function upsertSession(session) {
  const db = loadDB();
  const i = db.sessions.findIndex((s) => s.sessionId === session.sessionId);
  if (i >= 0) db.sessions[i] = session; else db.sessions.push(session);
  saveDB(db);
}
// บันทึกให้สำเร็จก่อน จึงไปหน้าถัดไป
function persistThen(next) {
  try { upsertSession(run.session); } catch (err) {
    run.retry = next;
    return renderSaveError(err);
  }
  return next();
}
function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) }; } catch { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

/* ---------------- สถานะข้อมูลและสรุปรายชุด ---------------- */
const STATUS_LABELS = { complete: 'สมบูรณ์', missing: 'ขาดหาย', error: 'มีข้อผิดพลาด' };
const REASON_LABELS = { left_page: 'ออกนอกหน้าระหว่างทำ', script_error: 'ระบบเกิดข้อผิดพลาด', invalid_time: 'เวลาไม่ถูกต้อง', not_answered: 'ไม่ได้ตอบ' };
const validTime = (ms) => Number.isFinite(ms) && ms > 0;

// คืนครบ 10 ข้อเสมอ ข้อที่ไม่ได้ทำเป็น "ขาดหาย" และเวลาเป็นค่าว่าง (ไม่ใช่ศูนย์)
function sectionTrials(session, level) {
  const block = session.order.indexOf(level) + 1;
  return session.itemOrder[level].map((itemNo, i) => {
    const t = session.trials.find((x) => x.level === level && x.itemNo === itemNo);
    if (t) {
      const reason = t.statusReason || (t.leftPage ? 'left_page' : '') || (validTime(t.rtMs) ? '' : 'invalid_time');
      return { ...t, status: reason ? 'error' : 'complete', statusReason: reason };
    }
    const item = TOPICS.find((x) => x.set === session.setMap[level] && x.itemNo === itemNo);
    return {
      trialOverall: (block - 1) * 10 + i + 1, block, trialInBlock: i + 1, level, levelLabel: DENSITY_LEVELS[level].label,
      topicSet: item.set, itemId: item.id, itemNo, itemType: item.type, question: item.question,
      chosenLabel: null, chosen: null, correctLabel: OPTION_LABELS[item.correctIndex], correctAnswer: item.options[item.correctIndex],
      isCorrect: null, rtMs: null, status: 'missing', statusReason: 'not_answered',
    };
  });
}

// เวลาคิดจากข้อที่สถานะ "สมบูรณ์" เท่านั้น ความแม่นยำคิดจากทุกข้อที่ตอบ
function sectionStats(rows) {
  const answered = rows.filter((t) => t.status !== 'missing');
  const timed = rows.filter((t) => t.status === 'complete');
  const times = (list) => list.map((t) => t.rtMs / 1000);
  const correct = answered.filter((t) => t.isCorrect).length;
  return {
    n: rows.length, answered: answered.length, correct, wrong: answered.length - correct, missing: rows.length - answered.length,
    accuracy: answered.length ? (100 * correct) / answered.length : NaN,
    nTime: timed.length,
    total: timed.length ? times(timed).reduce((a, b) => a + b, 0) : NaN,
    mean: mean(times(timed)),
    sd: sd(times(timed)),
    meanCorrect: mean(times(timed.filter((t) => t.isCorrect))),
    meanWrong: mean(times(timed.filter((t) => !t.isCorrect))),
  };
}

/* ---------------- สร้างแผนการทดลอง ---------------- */
function makeTrial(item, passage, extra = {}) {
  return { item, passage, charCount: passage.replace(/\s/g, '').length, ...extra };
}

function buildPlan(seq, settings) { // seq = ลำดับผู้เข้าร่วม 1–36 จาก planOrder()
  // ตามตารางที่ 3.2: ลำดับที่ = ((seq − 1) หาร 6 เหลือเศษ) + 1
  const order = settings.counterbalance === 'random'
    ? PERMS[Math.floor(Math.random() * PERMS.length)]
    : PERMS[(seq - 1) % PERMS.length];
  // ตามตารางที่ 3.3 (จัตุรัสละติน): seq 1–6 = A B C, 7–12 = B C A, 13–18 = C A B แล้ววนซ้ำ
  const rotation = Math.floor((seq - 1) / PERMS.length) % TOPIC_SETS.length;
  const setMap = {};
  LEVEL_KEYS.forEach((lv, i) => { setMap[lv] = TOPIC_SETS[(i + rotation) % TOPIC_SETS.length]; });

  const itemOrder = {};
  const trials = [];
  order.forEach((lv, bi) => {
    const setItems = TOPICS.filter((x) => x.set === setMap[lv]);
    const items = settings.shuffleQuestions ? shuffle(setItems) : setItems;
    itemOrder[lv] = items.map((x) => x.itemNo);
    items.forEach((item, qi) => trials.push(makeTrial(item, item.passages[lv], { level: lv, block: bi + 1, trialInBlock: qi + 1, blockSize: items.length })));
  });
  const practice = settings.practice ? PRACTICE_ITEMS.map((item) => makeTrial(item, item.passage)) : [];
  return { order, rotation: rotation + 1, setMap, itemOrder, trials, practice };
}

/* ---------------- หน้าจอ ---------------- */
function setScreen(html) {
  app.innerHTML = html;
  screenAt = performance.now();
  window.scrollTo(0, 0);
}

function renderStart() {
  stopTrialGuards();
  run = null;
  stopLive();
  adminState.loggedIn = false; // กลับหน้าแรก = ออกจากระบบ ให้คนถัดไปใช้เครื่องได้
  const db = loadDB();
  const unsent = unsentSessions();
  setScreen(`
  <section class="card narrow">
    <p class="eyebrow">โครงงานวิจัย</p>
    <h1>ความหนาแน่นของข้อมูลบนหน้าจอ<br>กับความสามารถในการค้นหาข้อมูล</h1>
    <p class="lead">การทดลองนี้มี 3 ชุด ชุดละ 10 ข้อ พักระหว่างชุด 30 วินาที แต่ละข้อให้คุณค้นหาคำตอบของคำถามจากบทความสั้น 1 เรื่อง
    ระบบจะบันทึกเวลาที่ใช้และความถูกต้องของคำตอบ ใช้เวลาประมาณ 15–20 นาที</p>

    <form id="start-form" class="form" autocomplete="off">
      <div class="grid2">
        <label><span>ชื่อจริง <span class="req">*</span></span>
          <input name="name" required maxlength="100" pattern=".*\\S.*" title="กรุณากรอกชื่อจริง" placeholder="ชื่อและนามสกุล">
        </label>
        <label><span>เลขที่ <span class="req">*</span></span>
          <input name="no" type="number" inputmode="numeric" min="1" max="${CLASS_SIZE}" step="1" required placeholder="เลขที่ในห้อง">
        </label>
        <label>อายุ (ปี)
          <input name="age" type="number" min="5" max="100" placeholder="เช่น 16">
        </label>
        <label>เพศ
          <select name="gender">
            <option value="">ไม่ระบุ</option>
            <option>ชาย</option><option>หญิง</option><option>อื่น ๆ</option>
          </select>
        </label>
      </div>
      <label class="check">
        <input type="checkbox" name="consent" required>
        ฉันยินยอมเข้าร่วมการทดลอง และยินยอมให้บันทึกชื่อจริงและผลการทดลอง${ONLINE ? 'ทางออนไลน์ใน Google Sheets ของทีมวิจัย ' : ''}เพื่อใช้ในการวิเคราะห์ของโครงงานนี้
      </label>

      <p class="error" id="start-error" role="alert" hidden></p>
      <div class="actions">
        <button type="submit" class="btn primary">เริ่มการทดลอง</button>
        <button type="button" class="btn ghost" data-action="login">เข้าสู่ระบบทีมวิจัย</button>
      </div>
    </form>
    ${unsent.length ? '<div id="send-status" class="send" role="status"></div>' : ''}
    <p class="muted small">ผลที่บันทึกแล้วในเครื่องนี้: ${db.sessions.length} คน</p>
  </section>`);
  if (unsent.length) sendAndShow(unsent.map((s) => s.sessionId));

  const noInput = document.querySelector('#start-form [name=no]');
  noInput.addEventListener('input', () => {
    noInput.setCustomValidity('');
    if (!noInput.validity.valid) noInput.setCustomValidity(`เลขที่ต้องเป็นจำนวนเต็มตั้งแต่ 1 ถึง ${CLASS_SIZE}`);
    else if (!planOrder(Number(noInput.value))) noInput.setCustomValidity(`เลขที่ ${Number(noInput.value)} ไม่ได้อยู่ในรายชื่อผู้เข้าร่วม กรุณาตรวจเลขที่ หรือแจ้งผู้วิจัย`);
  });
  document.getElementById('start-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.target.querySelector('[type=submit]');
    if (button.disabled) return;
    const box = document.getElementById('start-error');
    const fail = (text) => { box.textContent = text; box.hidden = false; button.disabled = false; button.textContent = 'เริ่มการทดลอง'; };
    box.hidden = true;
    const f = new FormData(e.target);
    const no = Number(f.get('no'));
    // เลขที่ซ้ำไม่ได้ ยกเว้นครั้งก่อนเปิดค้างไว้โดยยังไม่ได้ตอบสักข้อ
    const db2 = loadDB();
    if (db2.sessions.some((x) => Number(x.participantNo) === no && x.trials.length)) {
      fail(`เลขที่ ${no} มีผลบันทึกในเครื่องนี้แล้ว กรุณาตรวจเลขที่ หรือแจ้งผู้วิจัย`);
      return;
    }
    const fresh = newSession({
      name: String(f.get('name')).trim(),
      participantNo: no,
      age: f.get('age') ? Number(f.get('age')) : null,
      gender: f.get('gender') || '',
    }, loadSettings());
    if (ONLINE) {
      button.disabled = true;
      button.textContent = 'กำลังตรวจเลขที่…';
      const out = await reserveNumber(fresh.session);
      if (!button.isConnected) return; // ออกจากหน้านี้ไปแล้วระหว่างรอ
      if (!out.ok) {
        fail(out.error === 'taken' ? `เลขที่ ${no} มีคนใช้แล้ว กรุณาตรวจเลขที่ หรือแจ้งผู้วิจัย` : 'เชื่อมต่อระบบเก็บผลไม่ได้ กรุณาเช็กอินเทอร์เน็ตแล้วกดเริ่มอีกครั้ง');
        return;
      }
    }
    const db3 = loadDB();
    db3.sessions = db3.sessions.filter((x) => Number(x.participantNo) !== no);
    saveDB(db3);
    startRun(fresh);
  });
}

// จอสัมผัสเป็นหลัก: ด้านสั้นของจอต่ำกว่า 600px = มือถือ นอกนั้น = แท็บเล็ต
function deviceType() {
  if (!window.matchMedia('(pointer: coarse)').matches) return 'computer';
  return Math.min(window.screen.width, window.screen.height) < 600 ? 'phone' : 'tablet';
}

function newSession(participant, settings) {
  const plan = buildPlan(planOrder(participant.participantNo), settings);
  const session = {
    sessionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ...participant,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    completed: false,
    stimulusSet: STIMULUS_SET,
    counterbalance: settings.counterbalance,
    shuffleQuestions: settings.shuffleQuestions,
    order: plan.order,
    rotation: plan.rotation, // การหมุนแบบที่ 1–3
    setMap: plan.setMap, // ชุดเรื่องที่ใช้ในแต่ละระดับ
    itemOrder: plan.itemOrder, // ลำดับข้อที่แสดงในแต่ละระดับ
    screen: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
    device: deviceType(),
    trials: [],
    rests: [], // เวลาพักจริงระหว่างชุด แยกจากเวลาตอบ
    events: [], // การออกจากหน้าและข้อผิดพลาด
    online: ONLINE, // ต้องส่งเข้า Google Sheets เมื่อทำครบ
  };
  return { session, plan, settings };
}

function startRun({ session, plan, settings }) {
  run = { session, plan, settings, phase: 'practice', idx: 0 };
  persistThen(renderInstructions);
}

function renderInstructions() {
  setScreen(`
  <section class="card narrow">
    <h2>คำชี้แจง</h2>
    <ol class="steps">
      <li>ในแต่ละข้อ ระบบจะแสดง <b>คำถาม</b> ให้อ่านก่อน</li>
      <li>เมื่อพร้อมให้กดปุ่ม <b>“เริ่มค้นหา”</b> ข้อความจะปรากฏและ<b>เริ่มจับเวลาทันที</b> โดยคำถามอยู่ด้านบน และตัวเลือกอยู่ใต้ข้อความ</li>
      <li>ค้นหาคำตอบจากข้อความบนหน้าจอ แล้วกดเลือกคำตอบที่ถูกต้อง <b>ให้เร็วและแม่นยำที่สุด</b></li>
      <li>เมื่อกดตัวเลือก ระบบจะ<b>ส่งคำตอบและหยุดเวลาทันที</b> กลับไปแก้ไม่ได้</li>
      <li>ตอบโดยอาศัย<b>ข้อมูลในข้อความเท่านั้น</b> ไม่ใช้ความรู้เดิม</li>
      <li>ห้ามใช้ฟังก์ชันค้นหาของเบราว์เซอร์ (Ctrl+F) และห้ามสลับไปหน้าต่างหรือแอปอื่นระหว่างทำ</li>
      <li>เมื่อจบแต่ละชุดจะมีเวลาพัก <b>30 วินาที</b> ซึ่งไม่นับรวมในเวลาตอบ และกดข้ามได้ถ้าพร้อมก่อน</li>
    </ol>
    <p class="muted">${deviceType() === 'phone' ? 'หน้าจอจะปรับให้พอดีเอง กรุณาถือโทรศัพท์แนวเดิมตลอดการทดลอง และปิดการแจ้งเตือนชั่วคราว' : 'เมื่อกดเริ่ม ระบบจะเปิดเต็มจอให้ กรุณาอย่าออกจากโหมดเต็มจอจนกว่าจะจบ'}</p>
    <div class="actions">
      <button class="btn primary charge" id="begin-btn" data-action="begin" style="--charge: ${BUTTON_DELAY_MS}ms" disabled></button>
    </div>
  </section>`);
  const btn = document.getElementById('begin-btn');
  const label = run.plan.practice.length ? 'เริ่มข้อฝึกหัด' : 'เริ่มการทดลอง';
  const t0 = performance.now();
  const tick = () => {
    const wait = Math.ceil((BUTTON_DELAY_MS - (performance.now() - t0)) / 1000);
    btn.disabled = wait > 0;
    btn.textContent = wait > 0 ? `${label} (${wait})` : label;
    if (wait <= 0) clearInterval(timer);
  };
  const timer = setInterval(tick, 100);
  tick();
}

function currentList() { return run.phase === 'practice' ? run.plan.practice : run.plan.trials; }

function nextStep() {
  const list = currentList();
  if (run.idx >= list.length) {
    if (run.phase === 'practice') {
      run.phase = 'main'; run.idx = 0;
      return renderPracticeDone();
    }
    return finishRun();
  }
  const t = list[run.idx];
  if (run.phase === 'main' && t.trialInBlock === 1) return t.block === 1 ? renderBlockIntro(t) : renderRest(t);
  return renderReady();
}

function renderPracticeDone() {
  setScreen(`
  <section class="card narrow center">
    <h2>จบข้อฝึกหัด</h2>
    <p class="lead">ต่อไปจะเป็นการทดลองจริง มีทั้งหมด ${run.plan.order.length} ชุด รวม ${run.plan.trials.length} ข้อ<br>
    ระหว่างทำจะไม่แสดงว่าตอบถูกหรือผิด ผลจะสรุปเมื่อจบแต่ละชุด</p>
    <div class="actions center"><button class="btn primary" data-action="next">เริ่มการทดลองจริง</button></div>
  </section>`);
}

function renderBlockIntro(t) {
  const total = run.plan.order.length;
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">ชุดที่ ${t.block} จาก ${total}</p>
    <h2>พร้อมเริ่มชุดแรก</h2>
    <p class="lead">ชุดนี้มี ${t.blockSize} ข้อ แต่ละข้อใช้บทความใหม่ที่ไม่เกี่ยวกับข้ออื่น</p>
    <div class="actions center"><button class="btn primary" data-action="ready">ไปต่อ</button></div>
  </section>`);
}

/* สรุปผลของชุดที่เพิ่งจบ + พัก 30 วินาที */
function renderRest(next) {
  sendProgress(run.session);
  const level = run.plan.order[next.block - 2];
  const st = sectionStats(sectionTrials(run.session, level));
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">จบชุดที่ ${next.block - 1} จาก ${run.plan.order.length} · ระดับ${DENSITY_LEVELS[level].label}</p>
    <h2>สรุปผลของชุดนี้</h2>
    <p class="ok">✓ บันทึกผลเรียบร้อยแล้ว</p>
    <div class="stats wrap">
      <div><span>${st.correct}/${st.n}</span><small>ตอบถูก</small></div>
      <div><span>${st.wrong}</span><small>ตอบผิด</small></div>
      <div><span>${fmtNum(st.accuracy, 0)}%</span><small>ความแม่นยำ</small></div>
      <div><span>${fmtNum(st.total)}</span><small>เวลารวม (วินาที)</small></div>
      <div><span>${fmtNum(st.mean)}</span><small>เวลาเฉลี่ยต่อข้อ (วินาที)</small></div>
    </div>
    ${timeNote(st)}
    <p class="lead rest" id="rest-text" role="timer"></p>
    <div class="actions center"><button class="btn primary charge" id="rest-btn" data-action="end-rest" style="--charge: ${BUTTON_DELAY_MS}ms" disabled></button></div>
  </section>`);

  run.rest = { afterBlock: next.block - 1, startedAt: new Date().toISOString(), t0: performance.now() };
  const tick = () => {
    const elapsed = performance.now() - run.rest.t0;
    const left = Math.ceil((REST_MS - elapsed) / 1000);
    const wait = Math.ceil((BUTTON_DELAY_MS - elapsed) / 1000);
    const btn = document.getElementById('rest-btn');
    btn.disabled = wait > 0;
    btn.textContent = left <= 0 ? `เริ่มชุดที่ ${next.block}` : wait > 0 ? `ข้ามการพัก (${wait})` : 'ข้ามการพัก';
    document.getElementById('rest-text').textContent = left > 0 ? `พักสายตา เหลืออีก ${left} วินาที` : 'ครบเวลาพักแล้ว กดปุ่มเมื่อพร้อม';
    if (left <= 0) clearInterval(run.restTimer);
  };
  run.restTimer = setInterval(tick, 100);
  tick();
}

function endRest() {
  const { t0, ...rest } = run.rest;
  clearInterval(run.restTimer);
  const durationMs = Math.round(performance.now() - t0);
  run.session.rests.push({ ...rest, durationMs, skipped: durationMs < REST_MS });
  run.rest = null;
  persistThen(renderReady);
}

const timeNote = (st) => (st.nTime < st.n
  ? `<p class="muted small">เวลาคำนวณจาก ${st.nTime} ข้อที่ข้อมูลเวลาสมบูรณ์ จากทั้งหมด ${st.n} ข้อ</p>` : '');

function renderSaveError(err) {
  setScreen(`
  <section class="card narrow center">
    <h2 class="bad">บันทึกผลไม่สำเร็จ</h2>
    <p class="lead">กรุณาแจ้งผู้วิจัย และอย่าปิดหน้านี้<br><span class="muted small">${esc(err.message)}</span></p>
    <div class="actions center">
      <button class="btn primary" data-action="retry-save">ลองบันทึกอีกครั้ง</button>
      <button class="btn" data-action="save-file">ดาวน์โหลดผลของคนนี้ (JSON)</button>
    </div>
  </section>`);
}

function progressLabel() {
  if (run.phase === 'practice') return `ข้อฝึกหัด ${run.idx + 1}/${currentList().length}`;
  const t = currentList()[run.idx];
  return `ชุดที่ ${t.block} · ข้อ ${t.trialInBlock}/${t.blockSize}`;
}

function renderReady() {
  const t = currentList()[run.idx];
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">${progressLabel()}</p>
    <p class="muted">คำถาม</p>
    <h2 class="question-big">${esc(t.item.question)}</h2>
    <p class="muted">เมื่อกดปุ่ม ข้อความจะปรากฏและเริ่มจับเวลาทันที</p>
    <div class="actions center"><button class="btn primary lg" data-action="go" autofocus>เริ่มค้นหา</button></div>
  </section>`);
}

const trialHtml = (item, passage, label, timer) => `
  <section class="trial">
    <div class="trial-head">
      <span class="pill">${label}</span>
      ${timer ? '<span class="timer" id="timer">0.00 วินาที</span>' : ''}
    </div>
    <div class="qbox"><p class="qtext">${esc(item.question)}</p></div>
    <article class="passage" id="passage"><p>${esc(passage)}</p></article>
    <div class="options">
      ${item.options.map((o, i) => `<button class="opt" data-action="answer" data-i="${i}">${OPTION_LABELS[i]}. ${esc(o)}</button>`).join('')}
    </div>
  </section>`;

/* จอเล็ก (มือถือ/แท็บเล็ต): หากรอบและขนาดตัวอักษรที่ใหญ่ที่สุดที่ทุกบทความแสดงครบ แล้วใช้ค่าเดียวกันทุกข้อทุกระดับ
   จอที่กว้างและสูงพอใช้กรอบ 1000×380 ตัวอักษร 20px ตาม style.css */
const COMPACT_BELOW = 1032;
const COMPACT_BELOW_HEIGHT = 640;
const FONT_MAX = 20;
const FONT_MAX_TABLET = 30; // จอใหญ่แต่ไม่ถึงขนาดคอมพิวเตอร์ ขยายตัวอักษรให้เต็มกรอบ
const FONT_MIN = 11;
const PASSAGE_MIN_H = 100;
function fitLayout() {
  const root = document.documentElement;
  const compact = window.innerWidth < COMPACT_BELOW || window.innerHeight < COMPACT_BELOW_HEIGHT;
  const fontMax = Math.min(window.innerWidth, window.innerHeight) >= 600 && window.innerWidth < COMPACT_BELOW ? FONT_MAX_TABLET : FONT_MAX;
  root.classList.toggle('compact', compact);
  ['--passage-h', '--passage-font', '--qbox-h', '--options-h'].forEach((k) => root.style.removeProperty(k));
  if (compact) {
    app.innerHTML = trialHtml(TOPICS[0], '', progressLabel(), run.settings.showTimer);
    const qbox = app.querySelector('.qbox');
    const options = app.querySelector('.options');
    const heightOf = (el) => Math.ceil(el.getBoundingClientRect().height);
    const box = document.getElementById('passage');
    const p = box.querySelector('p');
    const longest = TOPICS.map((x) => x.passages.high);
    // ลองจากตัวอักษรใหญ่ไปเล็ก คำถามใหญ่กว่าบทความ 1.2 เท่าเสมอ (style.css) จึงต้องวัดความสูงใหม่ทุกขนาด
    for (let font = fontMax; font >= FONT_MIN; font -= 0.5) {
      root.style.setProperty('--passage-font', `${font}px`);
      root.style.removeProperty('--qbox-h');
      root.style.removeProperty('--options-h');
      let qh = 0;
      let oh = 0;
      TOPICS.forEach((item) => {
        app.querySelector('.qtext').textContent = item.question;
        app.querySelectorAll('.opt').forEach((b, k) => { b.textContent = `${OPTION_LABELS[k]}. ${item.options[k]}`; });
        qh = Math.max(qh, heightOf(qbox));
        oh = Math.max(oh, heightOf(options));
      });
      // กันพื้นที่เท่ากันทุกข้อ บทความจึงเริ่มที่ตำแหน่งเดิมเสมอ
      root.style.setProperty('--qbox-h', `${qh}px`);
      root.style.setProperty('--options-h', `${oh}px`);
      const used = box.getBoundingClientRect().top + window.scrollY + parseFloat(getComputedStyle(box).marginBottom) + oh + 8;
      root.style.setProperty('--passage-h', `${Math.max(PASSAGE_MIN_H, Math.floor(window.innerHeight - used))}px`);
      if (longest.every((text) => { p.textContent = text; return box.scrollHeight <= box.clientHeight; })) break;
    }
  }
  run.layout = { width: window.innerWidth, height: window.innerHeight };
}

// คำนวณครั้งเดียวต่อคน คำนวณใหม่เฉพาะเมื่อความกว้างจอเปลี่ยนหรือจอเตี้ยลง
const layoutStale = () => !run.layout || run.layout.width !== window.innerWidth || window.innerHeight < run.layout.height;

function recordFrame() {
  const box = document.getElementById('passage');
  // บทความ คำถาม และตัวเลือกแสดงครบในหน้าจอโดยไม่ต้องเลื่อนหรือไม่
  const area = document.querySelector('.trial').getBoundingClientRect();
  run.fullyVisible = box.scrollHeight <= box.clientHeight && area.bottom <= window.innerHeight && area.right <= window.innerWidth;
  const frame = box.getBoundingClientRect();
  run.frame = { fontPx: parseFloat(getComputedStyle(box).fontSize), width: Math.round(frame.width), height: Math.round(frame.height) };
}

function renderTrial() {
  const t = currentList()[run.idx];
  if (layoutStale()) fitLayout();
  setScreen(trialHtml(t.item, t.passage, progressLabel(), run.settings.showTimer));

  run.answered = false;
  run.hidden = false;
  run.scriptError = false;
  recordFrame();
  startTrialGuards();
  // เริ่มจับเวลาหลังจากเบราว์เซอร์วาดข้อความขึ้นจอแล้ว
  const current = run;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (run !== current || run.answered) return;
    run.t0 = performance.now();
    if (run.settings.showTimer) {
      run.timerId = setInterval(() => { const el = document.getElementById('timer'); if (el) el.textContent = `${fmtSec(performance.now() - run.t0)} วินาที`; }, 50);
    }
  }));
}

function handleAnswer(i) {
  if (run.answered || run.t0 == null) return;
  run.answered = true;
  const rt = Math.round(performance.now() - run.t0);
  run.t0 = null;
  clearInterval(run.timerId);
  stopTrialGuards();

  const t = currentList()[run.idx];
  const { item } = t;
  const isCorrect = i === item.correctIndex;
  const levelIndex = LEVEL_KEYS.indexOf(t.level);

  if (run.phase === 'practice') {
    return renderPracticeFeedback(isCorrect, t, rt);
  }

  const reason = run.scriptError ? 'script_error' : run.hidden ? 'left_page' : validTime(rt) ? '' : 'invalid_time';
  const s = run.session;
  s.trials.push({
    trialOverall: run.idx + 1,
    block: t.block,
    trialInBlock: t.trialInBlock,
    level: t.level,
    levelLabel: DENSITY_LEVELS[t.level].label,
    topicSet: item.set,
    itemId: item.id,
    itemNo: item.itemNo,
    itemType: item.type,
    question: item.question,
    chosenLabel: OPTION_LABELS[i],
    chosen: item.options[i],
    correctLabel: OPTION_LABELS[item.correctIndex],
    correctAnswer: item.options[item.correctIndex],
    isCorrect,
    rtMs: validTime(rt) ? rt : null, // ไม่ใช้ศูนย์แทนข้อมูลที่หายไป
    status: reason ? 'error' : 'complete',
    statusReason: reason,
    choseLure: i === item.lureIndex, // เลือกตัวลวงที่ปรากฏในบทความ
    sentenceCount: DENSITY_LEVELS[t.level].sentences,
    charCount: t.charCount,
    answerSentence: SENTENCE_POSITIONS[item.itemNo].answer[levelIndex],
    lureSentence: SENTENCE_POSITIONS[item.itemNo].lure[levelIndex],
    fullyVisible: run.fullyVisible,
    fontPx: run.frame.fontPx,
    frameWidth: run.frame.width,
    frameHeight: run.frame.height,
    leftPage: run.hidden,
    timestamp: new Date().toISOString(),
  });
  // บันทึกทันทีทุกข้อก่อนไปข้อถัดไป กันข้อมูลหายถ้าปิดหน้าต่าง
  persistThen(() => { run.idx += 1; nextStep(); });
}

function renderPracticeFeedback(ok, t, rt) {
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">ข้อฝึกหัด</p>
    <h2 class="${ok ? 'ok' : 'bad'}">${ok ? 'ถูกต้อง' : 'ยังไม่ถูก'}</h2>
    <p class="lead">คำตอบที่ถูกคือ <b>${OPTION_LABELS[t.item.correctIndex]}. ${esc(t.item.options[t.item.correctIndex])}</b><br>ใช้เวลา ${fmtSec(rt)} วินาที</p>
    <div class="actions center"><button class="btn primary" data-action="advance">ไปต่อ</button></div>
  </section>`);
}

function finishRun() {
  const s = run.session;
  s.completed = true;
  s.finishedAt = new Date().toISOString();
  persistThen(renderFinal);
}

function renderFinal() {
  const s = run.session;
  exitFullscreen();
  const stats = LEVEL_KEYS.map((lv) => ({ lv, ...sectionStats(sectionTrials(s, lv)) }));
  const nTime = stats.reduce((a, x) => a + x.nTime, 0);
  setScreen(`
  <section class="card mid center">
    <h1>ขอบคุณที่เข้าร่วมการทดลอง</h1>
    ${s.online ? '<div id="send-status" class="send" role="status"></div>' : '<p class="lead ok">✓ บันทึกผลเรียบร้อยแล้ว</p>'}
    <div class="table-wrap"><table class="num">
      <thead><tr><th>ระดับความหนาแน่น</th><th>ตอบถูก</th><th>ตอบผิด</th><th>ความแม่นยำ</th><th>เวลารวม (วินาที)</th><th>เวลาเฉลี่ยต่อข้อ (วินาที)</th></tr></thead>
      <tbody>${stats.map((x) => `<tr><td><b>${DENSITY_LEVELS[x.lv].label}</b></td><td>${x.correct}/${x.n}</td><td>${x.wrong}</td>
        <td>${fmtNum(x.accuracy, 0)}%</td><td>${fmtNum(x.total)}</td><td>${fmtNum(x.mean)}</td></tr>`).join('')}</tbody>
    </table></div>
    ${timeNote({ nTime, n: s.trials.length })}
    <p class="muted small">เวลาข้างบนไม่รวมเวลาพักและเวลาอ่านคำถามก่อนกด “เริ่มค้นหา”</p>
    <div class="actions center">
      <button class="btn primary" data-action="home">กลับหน้าแรก (ผู้เข้าร่วมคนถัดไป)</button>
    </div>
  </section>`);
  run = null;
  if (s.online) sendAndShow([s.sessionId]);
}

/* ---------------- กันการโกงระหว่างทำข้อ ---------------- */
function onKeydown(e) {
  const k = e.key.toLowerCase();
  if (((e.ctrlKey || e.metaKey) && (k === 'f' || k === 'g')) || k === 'f3') e.preventDefault();
}
function logEvent(type, detail = '') {
  if (!run || run.phase !== 'main' || run.session.completed) return;
  run.session.events.push({ type, detail, trial: run.idx + 1, at: new Date().toISOString() });
}
function markLeft() {
  if (!run || run.hidden) return;
  run.hidden = true;
  logEvent('left_page');
}
function onVisibility() { if (document.hidden) markLeft(); }
function onBlur() { markLeft(); }
const touchLandscape = window.matchMedia('(pointer: coarse) and (orientation: landscape)');
function onRotate() { markLeft(); } // หมุนจอระหว่างตอบ = ตำแหน่งข้อความเปลี่ยน ไม่ใช้เวลาของข้อนี้
// ขนาดจอเปลี่ยนระหว่างตอบ: จัดหน้าใหม่ให้พอดีโดยไม่เริ่มจับเวลาใหม่
function onResize() {
  if (!run || run.answered || !document.querySelector('.trial') || !layoutStale()) return;
  const t = currentList()[run.idx];
  fitLayout();
  app.innerHTML = trialHtml(t.item, t.passage, progressLabel(), run.settings.showTimer);
  window.scrollTo(0, 0);
  recordFrame();
}
function startTrialGuards() {
  touchLandscape.addEventListener('change', onRotate);
  window.addEventListener('resize', onResize);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onBlur);
}
function stopTrialGuards() {
  touchLandscape.removeEventListener('change', onRotate);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('blur', onBlur);
}
function enterFullscreen() { document.documentElement.requestFullscreen?.().catch(() => {}); }
function exitFullscreen() { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }

/* ---------------- จัดการคลิก ---------------- */
const flowActions = {
  begin: () => { enterFullscreen(); run.phase = run.plan.practice.length ? 'practice' : 'main'; run.idx = 0; nextStep(); },
  next: () => nextStep(),
  ready: () => renderReady(),
  go: () => renderTrial(),
  answer: (el) => handleAnswer(Number(el.dataset.i)),
  advance: () => { run.idx += 1; nextStep(); },
  'end-rest': () => endRest(),
};
const pageActions = {
  home: () => { exitFullscreen(); renderStart(); },
  login: () => renderLogin(),
  resend: () => sendAndShow(unsentSessions().map((s) => s.sessionId)),
  'retry-save': () => persistThen(run.retry),
  'save-file': () => download(`density_${participantCode(run.session.participantNo)}.json`, JSON.stringify({ sessions: [run.session] }, null, 2), 'application/json'),
};

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action } = el.dataset;
  if (flowActions[action]) {
    if (run && performance.now() - screenAt >= CLICK_GUARD_MS) flowActions[action](el);
    return;
  }
  if (pageActions[action]) pageActions[action](el);
  else if (adminState.loggedIn) adminActions[action]?.(el);
  else if (adminActions[action]) renderLogin();
});

// เตือนก่อนปิดหน้าระหว่างทดลอง และบันทึกไว้ถ้าปิดจริง
const midRun = () => run && !run.session.completed && run.session.trials.length > 0;
window.addEventListener('beforeunload', (e) => {
  if (midRun()) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('pagehide', () => {
  if (!midRun()) return;
  logEvent('page_closed');
  try { upsertSession(run.session); } catch { /* ปิดหน้าอยู่ ทำอะไรต่อไม่ได้ */ }
});
window.addEventListener('error', (e) => {
  if (!run) return;
  run.scriptError = true;
  logEvent('script_error', e.message);
});

renderStart();
