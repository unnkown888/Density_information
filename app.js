/* =====================================================================
 * เว็บไซต์ทดลอง: ความหนาแน่นของข้อมูลบนหน้าจอ กับการค้นหาข้อมูล
 * ข้อมูลทั้งหมดเก็บใน localStorage ของเบราว์เซอร์เครื่องที่ใช้ทดลอง
 * ===================================================================== */

const DB_KEY = 'density_experiment_db_v1';
const SETTINGS_KEY = 'density_experiment_settings_v1';
const LEVEL_KEYS = ['low', 'medium', 'high'];
const PERMS = [
  ['low', 'medium', 'high'], ['low', 'high', 'medium'],
  ['medium', 'low', 'high'], ['medium', 'high', 'low'],
  ['high', 'low', 'medium'], ['high', 'medium', 'low'],
];

const DEFAULT_SETTINGS = {
  counterbalance: 'balanced', // 'balanced' = ใช้ลำดับผู้เข้าร่วม | 'random'
  showTimer: false,
  practice: true,
  shuffleQuestions: true,
};

const app = document.getElementById('app');
let run = null; // สถานะของการทดลองที่กำลังดำเนินอยู่

/* ---------------- ยูทิลิตี ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function seededRandom(seed) { // mulberry32
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const randInt = (n) => Math.floor(Math.random() * n);
const fmtSec = (ms) => (ms / 1000).toFixed(2);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
function sd(xs) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
function median(xs) {
  if (!xs.length) return NaN;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const fmtNum = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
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
function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) }; } catch { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

/* ---------------- สร้างสิ่งเร้า ---------------- */
function buildPassage(topic, levelKey) {
  const cfg = DENSITY_LEVELS[levelKey];
  const keys = topic.questions.map((q) => ({ text: q.sentence, qid: q.id }));
  const fillers = topic.fillers.slice(0, cfg.fillers).map((t) => ({ text: t, qid: null }));
  // สุ่มแบบกำหนด seed: ผู้เข้าร่วมทุกคนเห็นเลย์เอาต์เดียวกันสำหรับ หัวเรื่อง+ระดับ เดียวกัน
  const sentences = shuffle([...keys, ...fillers], seededRandom(hashString(`${topic.id}|${levelKey}`)));
  const keyPos = {};
  sentences.forEach((s, i) => { if (s.qid) keyPos[s.qid] = i + 1; });
  const paragraphs = [];
  for (let i = 0; i < sentences.length; i += cfg.perParagraph) {
    paragraphs.push(sentences.slice(i, i + cfg.perParagraph).map((s) => s.text).join(' '));
  }
  const charCount = sentences.reduce((n, s) => n + s.text.replace(/\s/g, '').length, 0);
  return { title: topic.title, paragraphs, sentenceCount: sentences.length, charCount, keyPos, cfg };
}

function makeTrial(topic, levelKey, q, passage, extra = {}) {
  const options = shuffle([q.correct, ...q.distractors]);
  return {
    topicId: topic.id, level: levelKey, question: q, options, passage,
    keyPosition: passage.keyPos[q.id] ?? null, ...extra,
  };
}

function buildPlan(participantNo, settings) {
  let rotation; let order;
  if (settings.counterbalance === 'balanced') {
    const n = Math.max(0, participantNo - 1);
    rotation = n % 3;
    order = PERMS[Math.floor(n / 3) % PERMS.length];
  } else {
    rotation = randInt(3);
    order = PERMS[randInt(PERMS.length)];
  }
  const topicMap = {};
  LEVEL_KEYS.forEach((lv, li) => { topicMap[lv] = TOPICS[(li + rotation) % TOPICS.length].id; });

  const trials = [];
  order.forEach((lv, bi) => {
    const topic = TOPICS.find((t) => t.id === topicMap[lv]);
    const passage = buildPassage(topic, lv);
    const qs = settings.shuffleQuestions ? shuffle(topic.questions) : topic.questions.slice();
    qs.forEach((q, qi) => trials.push(makeTrial(topic, lv, q, passage, { block: bi + 1, trialInBlock: qi + 1 })));
  });

  const practice = settings.practice
    ? PRACTICE.questions.map((q) => makeTrial(PRACTICE, PRACTICE.level, q, buildPassage(PRACTICE, PRACTICE.level), { practice: true }))
    : [];

  return { order, topicMap, rotation, trials, practice };
}

/* ---------------- หน้าจอ ---------------- */
function setScreen(html) {
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

function renderStart() {
  stopTrialGuards();
  const db = loadDB();
  const settings = loadSettings();
  const nextNo = db.sessions.reduce((m, s) => Math.max(m, Number(s.participantNo) || 0), 0) + 1;
  setScreen(`
  <section class="card narrow">
    <p class="eyebrow">โครงงานวิจัย</p>
    <h1>ความหนาแน่นของข้อมูลบนหน้าจอ<br>กับความสามารถในการค้นหาข้อมูล</h1>
    <p class="lead">การทดลองนี้จะแสดงข้อความบนหน้าจอ 3 ชุด ให้คุณค้นหาคำตอบของคำถามจากข้อความที่กำหนด
    ระบบจะบันทึกเวลาที่ใช้และความถูกต้องของคำตอบ ใช้เวลาประมาณ 5–10 นาที</p>

    <form id="start-form" class="form" autocomplete="off">
      <div class="grid2">
        <label><span>ชื่อเล่น หรือรหัสผู้เข้าร่วม <span class="req">*</span></span>
          <input name="name" required maxlength="60" placeholder="เช่น P01 หรือ ต้น">
        </label>
        <label><span>ลำดับผู้เข้าร่วม <span class="req">*</span></span>
          <input name="no" type="number" min="1" required value="${nextNo}">
          <small>ใช้จัดลำดับการแสดงผลให้สมดุล (ระบบเติมให้อัตโนมัติ)</small>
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
        ฉันยินยอมเข้าร่วมการทดลอง และยินยอมให้บันทึกผลเพื่อใช้ในการวิเคราะห์ของโครงงานนี้
      </label>

      <details class="settings">
        <summary>ตั้งค่าสำหรับผู้วิจัย</summary>
        <div class="settings-body">
          <label>การจัดลำดับระดับความหนาแน่น
            <select name="counterbalance">
              <option value="balanced" ${settings.counterbalance === 'balanced' ? 'selected' : ''}>สมดุลตามลำดับผู้เข้าร่วม (แนะนำ)</option>
              <option value="random" ${settings.counterbalance === 'random' ? 'selected' : ''}>สุ่ม</option>
            </select>
          </label>
          <label class="check"><input type="checkbox" name="practice" ${settings.practice ? 'checked' : ''}> มีข้อฝึกหัดก่อนเริ่ม (ไม่บันทึกผล)</label>
          <label class="check"><input type="checkbox" name="shuffleQuestions" ${settings.shuffleQuestions ? 'checked' : ''}> สุ่มลำดับคำถามภายในแต่ละชุด</label>
          <label class="check"><input type="checkbox" name="showTimer" ${settings.showTimer ? 'checked' : ''}> แสดงนาฬิกาจับเวลาให้ผู้เข้าร่วมเห็น</label>
        </div>
      </details>

      <div class="actions">
        <button type="submit" class="btn primary">เริ่มการทดลอง</button>
        <button type="button" class="btn ghost" data-action="admin">ดูผลการทดลอง (ผู้วิจัย)</button>
      </div>
    </form>
    <p class="muted small">ผลที่บันทึกแล้วในเครื่องนี้: ${db.sessions.length} คน</p>
  </section>`);

  document.getElementById('start-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const newSettings = {
      counterbalance: f.get('counterbalance'),
      practice: f.has('practice'),
      shuffleQuestions: f.has('shuffleQuestions'),
      showTimer: f.has('showTimer'),
    };
    saveSettings(newSettings);
    const no = parseInt(f.get('no'), 10);
    const existing = loadDB().sessions.find((s) => Number(s.participantNo) === no);
    if (existing && !confirm(`ลำดับผู้เข้าร่วม ${no} มีผลบันทึกแล้ว (${existing.name}) ต้องการใช้ลำดับนี้ซ้ำหรือไม่?`)) return;
    startRun({
      name: String(f.get('name')).trim(),
      participantNo: no,
      age: f.get('age') ? Number(f.get('age')) : null,
      gender: f.get('gender') || '',
    }, newSettings);
  });
}

function startRun(participant, settings) {
  const plan = buildPlan(participant.participantNo, settings);
  const session = {
    sessionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ...participant,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    completed: false,
    counterbalance: settings.counterbalance,
    order: plan.order,
    topicMap: plan.topicMap,
    screen: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
    trials: [],
  };
  run = { session, plan, settings, phase: 'practice', idx: 0 };
  renderInstructions();
}

function renderInstructions() {
  setScreen(`
  <section class="card narrow">
    <h2>คำชี้แจง</h2>
    <ol class="steps">
      <li>ในแต่ละข้อ ระบบจะแสดง <b>คำถาม</b> ให้อ่านก่อน</li>
      <li>เมื่อพร้อมให้กดปุ่ม <b>“เริ่มค้นหา”</b> ข้อความจะปรากฏและ<b>เริ่มจับเวลาทันที</b></li>
      <li>ค้นหาคำตอบจากข้อความบนหน้าจอ แล้วคลิกเลือกคำตอบที่ถูกต้อง <b>ให้เร็วและแม่นยำที่สุด</b></li>
      <li>ตอบโดยอาศัย<b>ข้อมูลในข้อความเท่านั้น</b> ไม่ใช้ความรู้เดิม</li>
      <li>ห้ามใช้ฟังก์ชันค้นหาของเบราว์เซอร์ (Ctrl+F) และห้ามสลับไปหน้าต่างอื่นระหว่างทำ</li>
    </ol>
    <p class="muted">แนะนำให้ใช้โหมดเต็มจอเพื่อลดสิ่งรบกวน</p>
    <div class="actions">
      <button class="btn ghost" data-action="fullscreen">เปิดโหมดเต็มจอ</button>
      <button class="btn primary" data-action="begin">${run.plan.practice.length ? 'เริ่มข้อฝึกหัด' : 'เริ่มการทดลอง'}</button>
    </div>
  </section>`);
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
  if (run.phase === 'main' && t.trialInBlock === 1) return renderBlockIntro(t);
  return renderReady();
}

function renderPracticeDone() {
  setScreen(`
  <section class="card narrow center">
    <h2>จบข้อฝึกหัด</h2>
    <p class="lead">ต่อไปจะเป็นการทดลองจริง มีทั้งหมด ${run.plan.order.length} ชุด รวม ${run.plan.trials.length} ข้อ<br>
    ระบบจะไม่แสดงว่าตอบถูกหรือผิดระหว่างทำ</p>
    <div class="actions center"><button class="btn primary" data-action="next">เริ่มการทดลองจริง</button></div>
  </section>`);
}

function renderBlockIntro(t) {
  const total = run.plan.order.length;
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">ชุดที่ ${t.block} จาก ${total}</p>
    <h2>${t.block === 1 ? 'พร้อมเริ่มชุดแรก' : 'พักสายตาได้สักครู่'}</h2>
    <p class="lead">ชุดนี้มี ${currentList().filter((x) => x.block === t.block).length} ข้อ ข้อความจะเป็นชุดใหม่ที่ไม่เกี่ยวกับชุดก่อนหน้า</p>
    <div class="actions center"><button class="btn primary" data-action="ready">ไปต่อ</button></div>
  </section>`);
}

function progressLabel() {
  const list = currentList();
  return run.phase === 'practice' ? `ข้อฝึกหัด ${run.idx + 1}/${list.length}` : `ข้อ ${run.idx + 1}/${list.length}`;
}

function renderReady() {
  const t = currentList()[run.idx];
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">${progressLabel()}</p>
    <p class="muted">คำถาม</p>
    <h2 class="question-big">${esc(t.question.text)}</h2>
    <p class="muted">เมื่อกดปุ่ม ข้อความจะปรากฏและเริ่มจับเวลาทันที</p>
    <div class="actions center"><button class="btn primary lg" data-action="go" autofocus>เริ่มค้นหา</button></div>
  </section>`);
}

function renderTrial() {
  const t = currentList()[run.idx];
  const p = t.passage;
  const c = p.cfg;
  setScreen(`
  <section class="trial">
    <div class="trial-head">
      <span class="pill">${progressLabel()}</span>
      ${run.settings.showTimer ? '<span class="timer" id="timer">0.00 วินาที</span>' : ''}
    </div>
    <div class="qbox">
      <p class="qtext">${esc(t.question.text)}</p>
      <div class="options">
        ${t.options.map((o, i) => `<button class="opt" data-action="answer" data-i="${i}">${esc(o)}</button>`).join('')}
      </div>
    </div>
    <article class="passage" style="--fs:${c.fontSize}px;--lh:${c.lineHeight};--cols:${c.columns};--pad:${c.padding}px">
      <h3>${esc(p.title)}</h3>
      <div class="passage-body">${p.paragraphs.map((x) => `<p>${esc(x)}</p>`).join('')}</div>
    </article>
  </section>`);

  run.answered = false;
  run.hidden = false;
  startTrialGuards();
  // เริ่มจับเวลาหลังจากเบราว์เซอร์วาดข้อความขึ้นจอแล้ว
  requestAnimationFrame(() => requestAnimationFrame(() => {
    run.t0 = performance.now();
    if (run.settings.showTimer) {
      const el = document.getElementById('timer');
      run.timerId = setInterval(() => { if (el) el.textContent = `${fmtSec(performance.now() - run.t0)} วินาที`; }, 50);
    }
  }));
}

function handleAnswer(i) {
  if (run.answered || run.t0 == null) return;
  run.answered = true;
  const rt = performance.now() - run.t0;
  run.t0 = null;
  clearInterval(run.timerId);
  stopTrialGuards();

  const t = currentList()[run.idx];
  const chosen = t.options[i];
  const isCorrect = chosen === t.question.correct;

  if (run.phase === 'practice') {
    return renderPracticeFeedback(isCorrect, t, rt);
  }

  const s = run.session;
  s.trials.push({
    trialOverall: run.idx + 1,
    block: t.block,
    trialInBlock: t.trialInBlock,
    level: t.level,
    levelLabel: DENSITY_LEVELS[t.level].label,
    topicId: t.topicId,
    questionId: t.question.id,
    question: t.question.text,
    chosen,
    correctAnswer: t.question.correct,
    isCorrect,
    rtMs: Math.round(rt),
    sentenceCount: t.passage.sentenceCount,
    charCount: t.passage.charCount,
    keyPosition: t.keyPosition,
    leftPage: run.hidden,
    timestamp: new Date().toISOString(),
  });
  upsertSession(s); // บันทึกทันทีทุกข้อ กันข้อมูลหายถ้าปิดหน้าต่าง
  run.idx += 1;
  nextStep();
}

function renderPracticeFeedback(ok, t, rt) {
  setScreen(`
  <section class="card narrow center">
    <p class="eyebrow">ข้อฝึกหัด</p>
    <h2 class="${ok ? 'ok' : 'bad'}">${ok ? 'ถูกต้อง' : 'ยังไม่ถูก'}</h2>
    <p class="lead">คำตอบที่ถูกคือ <b>${esc(t.question.correct)}</b><br>ใช้เวลา ${fmtSec(rt)} วินาที</p>
    <div class="actions center"><button class="btn primary" data-action="advance">ไปต่อ</button></div>
  </section>`);
}

function finishRun() {
  const s = run.session;
  s.completed = true;
  s.finishedAt = new Date().toISOString();
  upsertSession(s);
  exitFullscreen();
  const correct = s.trials.filter((t) => t.isCorrect).length;
  setScreen(`
  <section class="card narrow center">
    <h1>ขอบคุณที่เข้าร่วมการทดลอง</h1>
    <p class="lead">บันทึกผลเรียบร้อยแล้ว</p>
    <div class="stats">
      <div><span>${correct}/${s.trials.length}</span><small>ตอบถูก</small></div>
      <div><span>${fmtSec(mean(s.trials.map((t) => t.rtMs)))}</span><small>วินาทีต่อข้อ (เฉลี่ย)</small></div>
    </div>
    <div class="actions center">
      <button class="btn primary" data-action="home">กลับหน้าแรก (ผู้เข้าร่วมคนถัดไป)</button>
    </div>
  </section>`);
  run = null;
}

/* ---------------- กันการโกงระหว่างทำข้อ ---------------- */
function onKeydown(e) {
  const k = e.key.toLowerCase();
  if (((e.ctrlKey || e.metaKey) && (k === 'f' || k === 'g')) || k === 'f3') e.preventDefault();
}
function onVisibility() { if (document.hidden && run) run.hidden = true; }
function onBlur() { if (run) run.hidden = true; }
function startTrialGuards() {
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onBlur);
}
function stopTrialGuards() {
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('blur', onBlur);
}
function enterFullscreen() { document.documentElement.requestFullscreen?.().catch(() => {}); }
function exitFullscreen() { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }

/* ---------------- หน้าผู้วิจัย ---------------- */
function levelStats(trials) {
  const rts = trials.map((t) => t.rtMs);
  const rtsCorrect = trials.filter((t) => t.isCorrect).map((t) => t.rtMs);
  return {
    n: trials.length,
    acc: trials.length ? (100 * rtsCorrect.length) / trials.length : NaN,
    meanAll: mean(rts) / 1000,
    meanCorrect: mean(rtsCorrect) / 1000,
    sdCorrect: sd(rtsCorrect) / 1000,
    medianCorrect: median(rtsCorrect) / 1000,
  };
}

function renderAdmin() {
  stopTrialGuards();
  const db = loadDB();
  const done = db.sessions.filter((s) => s.completed);
  const allTrials = done.flatMap((s) => s.trials);
  const rows = LEVEL_KEYS.map((lv) => ({ lv, ...levelStats(allTrials.filter((t) => t.level === lv)) }));
  const maxRt = Math.max(...rows.map((r) => r.meanCorrect).filter(Number.isFinite), 0.001);

  setScreen(`
  <section class="card wide">
    <div class="admin-head">
      <h1>ผลการทดลอง</h1>
      <button class="btn ghost" data-action="home">← กลับหน้าแรก</button>
    </div>
    <p class="muted">ผู้เข้าร่วมที่ทำครบ ${done.length} คน · ทำไม่ครบ ${db.sessions.length - done.length} คน
    (สรุปด้านล่างคำนวณจากผู้ที่ทำครบเท่านั้น)</p>

    <h2>สรุปตามระดับความหนาแน่น</h2>
    <div class="table-wrap">
    <table>
      <thead><tr>
        <th>ระดับ</th><th>จำนวนข้อ</th><th>ความแม่นยำ (%)</th>
        <th>เวลาเฉลี่ย ทุกข้อ (วินาที)</th><th>เวลาเฉลี่ย ข้อที่ถูก (วินาที)</th><th>SD (ข้อที่ถูก)</th><th>มัธยฐาน (ข้อที่ถูก)</th>
        <th class="barcol">เวลาเฉลี่ยข้อที่ถูก</th>
      </tr></thead>
      <tbody>${rows.map((r) => `
        <tr>
          <td><b>${DENSITY_LEVELS[r.lv].label}</b></td>
          <td>${r.n}</td>
          <td>${fmtNum(r.acc, 1)}</td>
          <td>${fmtNum(r.meanAll)}</td>
          <td>${fmtNum(r.meanCorrect)}</td>
          <td>${fmtNum(r.sdCorrect)}</td>
          <td>${fmtNum(r.medianCorrect)}</td>
          <td class="barcol"><div class="bar"><i style="width:${Number.isFinite(r.meanCorrect) ? (100 * r.meanCorrect) / maxRt : 0}%"></i></div></td>
        </tr>`).join('')}
      </tbody>
    </table>
    </div>

    <h2>ส่งออก / นำเข้าข้อมูล</h2>
    <div class="actions wrap">
      <button class="btn primary" data-action="csv-trials">ดาวน์โหลด CSV รายข้อ</button>
      <button class="btn" data-action="csv-summary">ดาวน์โหลด CSV สรุปรายคน</button>
      <button class="btn" data-action="json-export">สำรองข้อมูล (JSON)</button>
      <label class="btn">นำเข้า JSON (รวมจากเครื่องอื่น)<input type="file" accept=".json,application/json" id="import-file" hidden></label>
      <button class="btn danger" data-action="clear">ลบข้อมูลทั้งหมด</button>
    </div>
    <p class="muted small">ข้อมูลเก็บอยู่ในเบราว์เซอร์ของเครื่องนี้เท่านั้น ควรดาวน์โหลดสำรองเป็นระยะ
    หากทดลองหลายเครื่อง ให้ส่งออก JSON จากแต่ละเครื่องแล้วนำเข้ารวมที่เครื่องเดียว</p>

    <h2>รายชื่อผู้เข้าร่วม</h2>
    <div class="table-wrap">
    <table>
      <thead><tr>
        <th>ลำดับ</th><th>ชื่อ/รหัส</th><th>อายุ</th><th>เพศ</th><th>วันที่</th><th>ลำดับระดับ</th>
        <th>ถูก</th><th>เวลาเฉลี่ย (วิ)</th><th>สถานะ</th><th></th>
      </tr></thead>
      <tbody>${db.sessions.length ? db.sessions.slice().sort((a, b) => a.participantNo - b.participantNo).map((s) => `
        <tr>
          <td>${esc(s.participantNo)}</td>
          <td>${esc(s.name)}</td>
          <td>${esc(s.age ?? '–')}</td>
          <td>${esc(s.gender || '–')}</td>
          <td>${fmtDate(s.startedAt)}</td>
          <td>${s.order.map((lv) => DENSITY_LEVELS[lv]?.label ?? lv).join(' → ')}</td>
          <td>${s.trials.filter((t) => t.isCorrect).length}/${s.trials.length}</td>
          <td>${fmtNum(mean(s.trials.map((t) => t.rtMs)) / 1000)}</td>
          <td>${s.completed ? '<span class="tag ok">ครบ</span>' : '<span class="tag warn">ไม่ครบ</span>'}${s.trials.some((t) => t.leftPage) ? ' <span class="tag warn" title="มีการสลับหน้าต่างระหว่างทำข้อ">ออกนอกหน้า</span>' : ''}</td>
          <td><button class="link danger" data-action="delete" data-id="${esc(s.sessionId)}">ลบ</button></td>
        </tr>`).join('') : '<tr><td colspan="10" class="muted center">ยังไม่มีข้อมูล</td></tr>'}
      </tbody>
    </table>
    </div>
  </section>`);

  document.getElementById('import-file').addEventListener('change', importJSON);
}

/* ---------------- ส่งออกไฟล์ ---------------- */
function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}
function toCSV(rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`; // BOM ให้ Excel อ่านภาษาไทยได้
}
const stamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function exportTrialsCSV() {
  const db = loadDB();
  const header = ['participant_no', 'name', 'age', 'gender', 'session_id', 'completed', 'order',
    'trial', 'block', 'trial_in_block', 'density', 'density_th', 'topic', 'question_id', 'question',
    'chosen', 'correct_answer', 'is_correct', 'rt_ms', 'rt_sec', 'sentences_on_screen', 'chars_on_screen',
    'answer_sentence_position', 'left_page', 'timestamp'];
  const rows = [header];
  db.sessions.forEach((s) => s.trials.forEach((t) => rows.push([
    s.participantNo, s.name, s.age, s.gender, s.sessionId, s.completed ? 1 : 0, s.order.join('>'),
    t.trialOverall, t.block, t.trialInBlock, t.level, t.levelLabel, t.topicId, t.questionId, t.question,
    t.chosen, t.correctAnswer, t.isCorrect ? 1 : 0, t.rtMs, fmtSec(t.rtMs), t.sentenceCount, t.charCount,
    t.keyPosition, t.leftPage ? 1 : 0, t.timestamp,
  ])));
  download(`density_trials_${stamp()}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
}

function exportSummaryCSV() {
  const db = loadDB();
  const header = ['participant_no', 'name', 'age', 'gender', 'completed', 'order'];
  LEVEL_KEYS.forEach((lv) => header.push(`acc_${lv}_pct`, `rt_${lv}_all_sec`, `rt_${lv}_correct_sec`));
  const rows = [header];
  db.sessions.forEach((s) => {
    const r = [s.participantNo, s.name, s.age, s.gender, s.completed ? 1 : 0, s.order.join('>')];
    LEVEL_KEYS.forEach((lv) => {
      const st = levelStats(s.trials.filter((t) => t.level === lv));
      r.push(fmtNum(st.acc, 1), fmtNum(st.meanAll, 3), fmtNum(st.meanCorrect, 3));
    });
    rows.push(r.map((v) => (v === '–' ? '' : v)));
  });
  download(`density_summary_${stamp()}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
}

function exportJSON() {
  download(`density_backup_${stamp()}.json`, JSON.stringify(loadDB(), null, 2), 'application/json');
}

function importJSON(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const incoming = JSON.parse(reader.result);
      if (!Array.isArray(incoming.sessions)) throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
      const db = loadDB();
      let added = 0; let updated = 0;
      incoming.sessions.forEach((s) => {
        const i = db.sessions.findIndex((x) => x.sessionId === s.sessionId);
        if (i >= 0) { db.sessions[i] = s; updated++; } else { db.sessions.push(s); added++; }
      });
      saveDB(db);
      alert(`นำเข้าสำเร็จ: เพิ่มใหม่ ${added} คน, อัปเดต ${updated} คน`);
      renderAdmin();
    } catch (err) {
      alert(`นำเข้าไม่สำเร็จ: ${err.message}`);
    }
  };
  reader.readAsText(file);
}

/* ---------------- จัดการคลิก ---------------- */
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  switch (action) {
    case 'admin': return renderAdmin();
    case 'home': exitFullscreen(); return renderStart();
    case 'fullscreen': return enterFullscreen();
    case 'begin': enterFullscreen(); run.phase = run.plan.practice.length ? 'practice' : 'main'; run.idx = 0; return nextStep();
    case 'next': return nextStep();
    case 'ready': return renderReady();
    case 'go': return renderTrial();
    case 'answer': return handleAnswer(Number(el.dataset.i));
    case 'advance': run.idx += 1; return nextStep();
    case 'csv-trials': return exportTrialsCSV();
    case 'csv-summary': return exportSummaryCSV();
    case 'json-export': return exportJSON();
    case 'delete': {
      const db = loadDB();
      const s = db.sessions.find((x) => x.sessionId === el.dataset.id);
      if (s && confirm(`ลบผลของ "${s.name}" (ลำดับ ${s.participantNo}) ?`)) {
        db.sessions = db.sessions.filter((x) => x.sessionId !== el.dataset.id);
        saveDB(db); renderAdmin();
      }
      return undefined;
    }
    case 'clear':
      if (confirm('ลบข้อมูลผลการทดลองทั้งหมดในเครื่องนี้? (แนะนำให้สำรอง JSON ก่อน)') && confirm('ยืนยันอีกครั้ง: ข้อมูลจะหายถาวร')) {
        saveDB({ sessions: [] }); renderAdmin();
      }
      return undefined;
    default: return undefined;
  }
});

// เตือนก่อนปิดหน้าระหว่างทดลอง
window.addEventListener('beforeunload', (e) => {
  if (run && !run.session.completed && run.session.trials.length) { e.preventDefault(); e.returnValue = ''; }
});

renderStart();
