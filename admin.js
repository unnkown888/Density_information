/* =====================================================================
 * หน้าผู้วิจัย: ผู้เข้าร่วม / รายละเอียดรายคน / วิเคราะห์ผล / ส่งออกข้อมูล
 * ===================================================================== */

// บัญชีเดียวใช้ร่วมกันทั้งทีม รหัสในไฟล์นี้เปิดดูได้เฉพาะผลในเครื่องที่ใช้อยู่
// ผลจากทุกเครื่องต้องใช้รหัส VIEW_KEY ที่เก็บใน Apps Script (ดู google-sheets/วิธีตั้งค่า.md)
// กันผู้เข้าร่วมเปิดดูหรือกดเปลี่ยนค่าได้ แต่กันคนที่เปิดดูโค้ดไม่ได้
const RESEARCHER = { user: 'user888', pass: '1234' };
const adminState = { loggedIn: false, analysisId: '', exportLevel: '', cut: false };
const DEVICE_LABELS = { computer: 'คอมพิวเตอร์', tablet: 'แท็บเล็ต', phone: 'มือถือ' };
const bySessionNo = (a, b) => a.participantNo - b.participantNo;
const orderText = (s) => s.order.map((lv) => `${DENSITY_LEVELS[lv].label} (${esc(s.setMap[lv])})`).join(' → ');
const allRows = (s) => s.order.flatMap((lv) => sectionTrials(s, lv));
const findSession = (id) => viewSessions().find((s) => s.sessionId === id);
const secText = (x) => fmtNum(x, 2);

function sessionTags(s) {
  const rows = allRows(s);
  const errors = rows.filter((t) => t.status === 'error').length;
  const small = s.trials.some((t) => !t.fullyVisible);
  return `${s.completed ? '<span class="tag ok">ครบ</span>' : `<span class="tag warn">ไม่ครบ ${s.trials.length}/${rows.length}</span>`}
    ${errors ? `<span class="tag warn" title="ข้อที่ออกนอกหน้าหรือระบบมีปัญหา ไม่นำเวลามาคิด">ผิดพลาด ${errors} ข้อ</span>` : ''}
    ${small ? '<span class="tag warn" title="มีข้อที่บทความหรือตัวเลือกแสดงไม่ครบจอโดยไม่ต้องเลื่อน">จอเล็กเกินไป</span>' : ''}`;
}

// วาดหน้าปัจจุบันใหม่เมื่อมีผลเข้ามา โดยคงคำค้นและตำแหน่งที่เลื่อนไว้ คืน false ถ้ายังไม่ควรวาดตอนนี้
function refreshAdmin() {
  const draw = { admin: renderAdmin, analysis: renderAnalysis, export: renderExport, detail: () => renderDetail(adminState.detailId) }[adminState.view];
  if (!adminState.loggedIn || !draw) return true;
  if (document.activeElement?.tagName === 'SELECT') return false; // กำลังเลือกรายการอยู่
  const box = document.getElementById('search');
  const typed = box?.value ?? '';
  const focused = box && document.activeElement === box;
  const y = window.scrollY;
  const x = document.querySelector('.table-wrap')?.scrollLeft ?? 0;
  draw();
  const table = document.querySelector('.table-wrap');
  if (table) table.scrollLeft = x;
  const next = document.getElementById('search');
  if (next && (typed || focused)) {
    next.value = typed;
    next.dispatchEvent(new Event('input'));
    if (focused) next.focus();
  }
  window.scrollTo(0, y);
  return true;
}

function adminScreen(tab, body) {
  stopTrialGuards();
  adminState.view = tab;
  const tabs = [['admin', 'ผู้เข้าร่วม'], ['analysis', 'วิเคราะห์ผล'], ['export', 'ส่งออกข้อมูล'], ['settings', 'ตั้งค่าการทดลอง']];
  setScreen(`
  <section class="card wide">
    <div class="admin-head">
      <h1>ผลการทดลอง</h1>
      <button class="btn ghost" data-action="home">ออกจากระบบ</button>
    </div>
    <nav class="tabs">${tabs.map(([a, label]) => `<button data-action="${a}" ${a === tab ? 'aria-current="page"' : ''}>${label}</button>`).join('')}</nav>
    <p class="small" id="live-status" role="status">${liveText()}</p>
    ${body}
  </section>`);
}

/* ---------------- เข้าสู่ระบบ ---------------- */
function renderLogin() {
  setScreen(`
  <section class="card login">
    <h1>เข้าสู่ระบบทีมวิจัย</h1>
    <form id="login-form" class="form">
      <label><span>ชื่อผู้ใช้</span><input name="user" required autocomplete="username" autocapitalize="none" autofocus></label>
      <label><span>รหัสผ่าน</span><input name="pass" type="password" required autocomplete="current-password"></label>
      <p class="error" id="login-error" role="alert" hidden>ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</p>
      <div class="actions">
        <button type="submit" class="btn primary">เข้าสู่ระบบ</button>
        <button type="button" class="btn ghost" data-action="home">กลับหน้าแรก</button>
      </div>
    </form>
  </section>`);
  const form = document.getElementById('login-form');
  form.elements.user.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { user, pass } = form.elements;
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    const error = document.getElementById('login-error');
    error.hidden = true;
    let problem = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';
    if (user.value.trim() === RESEARCHER.user) {
      if (pass.value === RESEARCHER.pass) problem = '';
      else if (ONLINE) {
        button.disabled = true;
        button.textContent = 'กำลังดึงผล…';
        problem = await startLive(pass.value);
        if (!form.isConnected) { stopLive(); return; } // กลับหน้าแรกไประหว่างรอ
        button.disabled = false;
        button.textContent = 'เข้าสู่ระบบ';
      }
    }
    if (!problem) {
      adminState.loggedIn = true;
      renderAdmin();
      return;
    }
    error.textContent = problem;
    error.hidden = false;
    pass.value = '';
    pass.focus();
  });
}

/* ---------------- ตั้งค่าการทดลอง ---------------- */
function renderSettings() {
  const s = loadSettings();
  const check = (name, label) => `<label class="check"><input type="checkbox" name="${name}" ${s[name] ? 'checked' : ''}> ${label}</label>`;
  adminScreen('settings', `
    <p class="muted">มีผลกับผู้เข้าร่วมคนถัดไปในเครื่องนี้ ควรใช้ค่าเดียวกันทุกคนและทุกเครื่อง</p>
    <form id="settings-form" class="form">
      <label class="search">การจัดลำดับระดับความหนาแน่น
        <select name="counterbalance">
          <option value="balanced" ${s.counterbalance === 'balanced' ? 'selected' : ''}>สมดุลตามเลขที่ (แนะนำ)</option>
          <option value="random" ${s.counterbalance === 'random' ? 'selected' : ''}>สุ่มลำดับระดับ</option>
        </select>
      </label>
      ${check('practice', 'มีข้อฝึกหัดก่อนเริ่ม (ไม่บันทึกผล)')}
      ${check('shuffleQuestions', 'สุ่มลำดับคำถามภายในแต่ละชุด')}
      ${check('showTimer', 'แสดงนาฬิกาจับเวลาให้ผู้เข้าร่วมเห็น')}
      <p class="ok" id="settings-saved" role="status"></p>
    </form>`);
  const form = document.getElementById('settings-form');
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', () => {
    const f = new FormData(form);
    saveSettings({
      counterbalance: f.get('counterbalance'),
      practice: f.has('practice'),
      shuffleQuestions: f.has('shuffleQuestions'),
      showTimer: f.has('showTimer'),
    });
    document.getElementById('settings-saved').textContent = '✓ บันทึกการตั้งค่าแล้ว';
  });
}

/* ---------------- ผู้เข้าร่วม ---------------- */
function renderAdmin() {
  const sessions = viewSessions().slice().sort(bySessionNo);
  const done = sessions.filter((s) => s.completed).length;
  const legacy = LEGACY_DB_KEYS.some((k) => localStorage.getItem(k) !== null);
  adminScreen('admin', `
    <div class="stats left wrap">
      <div><span>${sessions.length}</span><small>ผู้เข้าร่วมทั้งหมด (แผน ${PLANNED_PARTICIPANTS} คน)</small></div>
      <div><span>${done}</span><small>ทดลองเสร็จแล้ว</small></div>
      <div><span>${sessions.length - done}</span><small>ยังไม่เสร็จ</small></div>
    </div>
    <label class="search">ค้นหาด้วยรหัส เลขที่ หรือชื่อ
      <input type="search" id="search" placeholder="เช่น P012">
    </label>
    <div class="table-wrap">
    <table class="num">
      <thead>
        <tr><th rowspan="2">รหัส</th><th rowspan="2">ชื่อจริง</th><th rowspan="2">ลำดับการทดลอง (ชุดบทความ)</th>
          ${LEVEL_KEYS.map((lv) => `<th colspan="2">${DENSITY_LEVELS[lv].label}</th>`).join('')}<th rowspan="2">สถานะ</th><th rowspan="2"></th></tr>
        <tr>${LEVEL_KEYS.map(() => '<th>ถูก</th><th>วินาที/ข้อ</th>').join('')}</tr>
      </thead>
      <tbody id="people">${sessions.map((s) => `
        <tr data-search="${esc(`${participantCode(s.participantNo)} ${s.participantNo} ${s.name}`.toLowerCase())}">
          <td><b>${participantCode(s.participantNo)}</b></td>
          <td>${esc(s.name)}</td>
          <td>${orderText(s)}</td>
          ${LEVEL_KEYS.map((lv) => { const st = sectionStats(sectionTrials(s, lv)); return `<td>${st.answered ? `${st.correct}/${st.n}` : '–'}</td><td>${secText(st.mean)}</td>`; }).join('')}
          <td>${sessionTags(s)}</td>
          <td><button class="link" data-action="detail" data-id="${esc(s.sessionId)}">รายละเอียด</button>
            <button class="link danger" data-action="delete" data-id="${esc(s.sessionId)}">ลบ</button></td>
        </tr>`).join('')}
        <tr id="no-people" ${sessions.length ? 'hidden' : ''}><td colspan="11" class="muted center">${sessions.length ? 'ไม่พบผู้เข้าร่วมที่ค้นหา' : 'ยังไม่มีข้อมูล'}</td></tr>
      </tbody>
    </table>
    </div>
    ${live.key ? '' : `<div class="actions wrap top">
      ${legacy ? '<button class="btn danger" data-action="legacy-clear">ลบผลชุดเดิม</button>' : ''}
      <button class="btn danger" data-action="clear">ลบข้อมูลทั้งหมด</button>
    </div>`}`);

  document.getElementById('search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll('#people tr[data-search]').forEach((tr) => {
      tr.hidden = !tr.dataset.search.includes(q);
      if (!tr.hidden) shown += 1;
    });
    document.getElementById('no-people').hidden = shown > 0;
  });
}

/* ---------------- รายละเอียดรายคน ---------------- */
function renderDetail(id) {
  const s = findSession(id);
  if (!s) return renderAdmin();
  const rests = s.rests ?? [];
  const events = s.events ?? [];
  const eventNames = { left_page: 'ออกนอกหน้า', page_closed: 'ปิดหรือรีเฟรชหน้า', script_error: 'ระบบเกิดข้อผิดพลาด' };
  adminScreen('admin', `
    <p><button class="link" data-action="admin">← รายชื่อผู้เข้าร่วม</button></p>
    <h2>${participantCode(s.participantNo)} · ${esc(s.name)} ${sessionTags(s)}</h2>
    <dl class="facts">
      <div><dt>เลขที่ในห้อง / ลำดับในตารางถ่วงดุล</dt><dd>${esc(s.participantNo)} / ${planOrder(s.participantNo) || '–'}</dd></div>
      <div><dt>ลำดับการทดลอง (ชุดบทความ)</dt><dd>${orderText(s)}</dd></div>
      <div><dt>วิธีจัดลำดับ / การหมุนชุด</dt><dd>${s.counterbalance === 'random' ? 'สุ่ม' : 'สมดุลตามเลขที่'} / แบบที่ ${esc(s.rotation)}</dd></div>
      <div><dt>อายุ / เพศ</dt><dd>${esc(s.age ?? '–')} / ${esc(s.gender || '–')}</dd></div>
      <div><dt>เริ่ม / จบ</dt><dd>${fmtDate(s.startedAt)} / ${fmtDate(s.finishedAt)}</dd></div>
      <div><dt>เวลาพักจริง (ไม่รวมในเวลาตอบ)</dt><dd>${rests.length ? rests.map((x) => `หลังชุดที่ ${esc(x.afterBlock)}: ${fmtSec(x.durationMs)} วินาที${x.skipped ? ' (กดข้าม)' : ''}`).join(', ') : '–'}</dd></div>
      <div><dt>อุปกรณ์ / ขนาดหน้าจอตอนเริ่ม</dt><dd>${DEVICE_LABELS[s.device] ?? 'ไม่ทราบ'} / ${esc(s.screen.width)} × ${esc(s.screen.height)}</dd></div>
    </dl>
    <h2>สรุปรายชุด</h2>
    <div class="table-wrap"><table class="num">
      <thead><tr><th>ระดับ</th><th>ถูก</th><th>ผิด</th><th>ความแม่นยำ (%)</th><th>เวลารวม (วินาที)</th><th>เวลาเฉลี่ยต่อข้อ</th><th>เฉลี่ยข้อที่ถูก</th><th>เฉลี่ยข้อที่ผิด</th><th>ข้อที่เวลาสมบูรณ์</th></tr></thead>
      <tbody>${s.order.map((lv) => { const x = sectionStats(sectionTrials(s, lv)); return `<tr><td><b>${DENSITY_LEVELS[lv].label}</b></td><td>${x.correct}</td><td>${x.wrong}</td><td>${fmtNum(x.accuracy, 1)}</td><td>${secText(x.total)}</td><td>${secText(x.mean)}</td><td>${secText(x.meanCorrect)}</td><td>${secText(x.meanWrong)}</td><td>${x.nTime}/${x.n}</td></tr>`; }).join('')}</tbody>
    </table></div>
    ${s.order.map((lv, i) => `
    <h2>ชุดที่ ${i + 1} · ระดับ${DENSITY_LEVELS[lv].label} · ชุดบทความ ${esc(s.setMap[lv])}</h2>
    <div class="table-wrap"><table class="num">
      <thead><tr><th>ทำลำดับที่</th><th>ข้อ</th><th>คำถาม</th><th>คำตอบที่เลือก</th><th>คำตอบที่ถูก</th><th>ผล</th><th>เวลา (วินาที)</th><th>สถานะข้อมูล</th></tr></thead>
      <tbody>${sectionTrials(s, lv).map((t) => `<tr>
        <td>${esc(t.trialInBlock)}</td><td>${esc(t.itemId)}</td><td class="wraptext">${esc(t.question)}</td>
        <td>${t.chosen == null ? '–' : `${esc(t.chosenLabel)}. ${esc(t.chosen)}`}</td><td>${esc(t.correctLabel)}. ${esc(t.correctAnswer)}</td>
        <td>${t.isCorrect == null ? '–' : t.isCorrect ? '<span class="ok">✓ ถูก</span>' : '<span class="bad">✗ ผิด</span>'}</td>
        <td>${validTime(t.rtMs) ? fmtSec(t.rtMs) : '–'}</td>
        <td>${STATUS_LABELS[t.status]}${t.status === 'error' ? ` (${esc(REASON_LABELS[t.statusReason] ?? t.statusReason)})` : ''}</td></tr>`).join('')}</tbody>
    </table></div>`).join('')}
    ${events.length ? `<h2>เหตุการณ์ระหว่างทดลอง</h2><ul>${events.map((x) => `<li>${fmtDate(x.at)} · ข้อที่ ${esc(x.trial)} จาก 30 · ${esc(eventNames[x.type] ?? x.type)}${x.detail ? ` (${esc(x.detail)})` : ''}</li>`).join('')}</ul>` : ''}`);
  adminState.view = 'detail';
  adminState.detailId = id;
}

/* ---------------- วิเคราะห์ผล ---------------- */
function niceScale(max) {
  const raw = (max || 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((x) => x >= raw);
  return { step, top: step * Math.ceil((max || 1) / step - 1e-9) };
}

function barChart({ title, unit, rows, digits, max }) {
  const W = 480; const H = 300; const L = 52; const R = 12; const T = 26; const B = 34; const bw = 64;
  const ok = rows.filter((r) => Number.isFinite(r.value));
  const { step, top } = max ? { step: max / 4, top: max } : niceScale(Math.max(0, ...ok.map((r) => r.value + (r.sd || 0))));
  const y = (v) => T + (H - T - B) * (1 - Math.min(v, top) / top);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const slot = (W - L - R) / rows.length;
  return `<figure class="chart">
    <figcaption><b>${title}</b><br><span class="muted small">หน่วย: ${unit}</span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}: ${rows.map((r) => `${r.label} ${fmtNum(r.value, digits)}`).join(', ')}">
      ${ticks.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${Number(v.toFixed(3))}</text>`).join('')}
      ${rows.map((r, i) => {
    const cx = L + slot * (i + 0.5);
    const x = cx - bw / 2;
    const label = `<text class="axis cat" x="${cx}" y="${H - 10}" text-anchor="middle">${r.label}</text>`;
    if (!Number.isFinite(r.value)) return `${label}<text class="axis" x="${cx}" y="${H - B - 8}" text-anchor="middle">ไม่มีข้อมูล</text>`;
    const y0 = y(0); const y1 = y(r.value); const rad = Math.min(4, y0 - y1);
    const hasSd = Number.isFinite(r.sd);
    const hi = hasSd ? y(r.value + r.sd) : y1; const lo = hasSd ? y(Math.max(0, r.value - r.sd)) : y1;
    const tip = `${r.label}: ${fmtNum(r.value, digits)} ${unit}${hasSd ? ` · SD ${fmtNum(r.sd, digits)}` : ''} · n = ${r.n}`;
    return `<g class="mark" data-tip="${tip}">
        <rect class="hit" x="${cx - slot / 2}" y="${T}" width="${slot}" height="${H - T - B}"/>
        <path class="barfill" d="M${x},${y0}V${y1 + rad}Q${x},${y1} ${x + rad},${y1}H${x + bw - rad}Q${x + bw},${y1} ${x + bw},${y1 + rad}V${y0}Z"/>
        ${hasSd ? `<path class="whisker" d="M${cx},${hi}V${lo}M${cx - 7},${hi}H${cx + 7}M${cx - 7},${lo}H${cx + 7}"/>` : ''}
        <text class="value" x="${cx}" y="${hi - 8}" text-anchor="middle">${fmtNum(r.value, digits)}</text>
      </g>${label}`;
  }).join('')}
    </svg>
    <div class="tip" hidden></div>
  </figure>`;
}

function attachTips() {
  document.querySelectorAll('.chart').forEach((fig) => {
    const tip = fig.querySelector('.tip');
    fig.addEventListener('pointermove', (e) => {
      const m = e.target.closest('.mark');
      tip.hidden = !m;
      if (!m) return;
      tip.textContent = m.dataset.tip;
      const box = fig.getBoundingClientRect();
      tip.style.left = `${Math.min(Math.max(e.clientX - box.left, tip.offsetWidth / 2), box.width - tip.offsetWidth / 2)}px`;
      tip.style.top = `${e.clientY - box.top - 14}px`;
    });
    fig.addEventListener('pointerleave', () => { tip.hidden = true; });
  });
}

/* เกณฑ์ตัดข้อมูล ใช้เหมือนกันทุกคน มีผลเฉพาะตัวเลขในหน้าวิเคราะห์ ไม่ลบหรือแก้ข้อมูลที่เก็บไว้ */
const GUESS_MS = 1000; // เร็วกว่านี้ถือว่าอ่านข้อความไม่ทัน
const GUESS_SHARE = 0.5; // เร็วเกินไปตั้งแต่ครึ่งหนึ่งของชุดใดชุดหนึ่ง = ตัดทั้งเวลาและความแม่นยำ
const MIN_TIMED = 5; // มีเวลาที่ใช้ได้น้อยกว่านี้ในระดับใดระดับหนึ่ง = ตัดเฉพาะเวลา
function applyCut(sessions) {
  const anyLevel = (s, test) => LEVEL_KEYS.some((lv) => test(sectionTrials(s, lv)));
  const guessed = sessions.filter((s) => anyLevel(s, (rows) => rows.filter((t) => validTime(t.rtMs) && t.rtMs < GUESS_MS).length >= rows.length * GUESS_SHARE));
  const forAccuracy = sessions.filter((s) => !guessed.includes(s));
  const fewTimes = forAccuracy.filter((s) => anyLevel(s, (rows) => sectionStats(rows).nTime < MIN_TIMED));
  return { guessed, fewTimes, forAccuracy, forTime: forAccuracy.filter((s) => !fewTimes.includes(s)) };
}

// ภาพรวม: หาค่าของแต่ละคนก่อน แล้วจึงหา Mean และ SD ระหว่างคน
function overallStats(forTime, forAccuracy, lv) {
  const stats = (sessions) => sessions.map((s) => sectionStats(sectionTrials(s, lv)));
  const timed = stats(forTime);
  const ms = (each, k) => { const xs = each.map((x) => x[k]).filter(Number.isFinite); return { mean: mean(xs), sd: sd(xs), n: xs.length }; };
  return { time: ms(timed, 'mean'), accuracy: ms(stats(forAccuracy), 'accuracy'), total: ms(timed, 'total'), correct: ms(timed, 'meanCorrect'), wrong: ms(timed, 'meanWrong'),
    nTime: timed.reduce((a, x) => a + x.nTime, 0) };
}

function renderAnalysis() {
  const sessions = viewSessions().slice().sort(bySessionNo);
  const done = sessions.filter((s) => s.completed);
  const one = sessions.find((s) => s.sessionId === adminState.analysisId);
  const ms = (x, d = 2) => `${fmtNum(x.mean, d)} <span class="muted">(${fmtNum(x.sd, d)})</span>`;
  let charts; let table; let note; let cutInfo = '';
  if (one) {
    const st = LEVEL_KEYS.map((lv) => ({ label: DENSITY_LEVELS[lv].label, ...sectionStats(sectionTrials(one, lv)) }));
    charts = barChart({ title: 'เวลาเฉลี่ยต่อข้อ', unit: 'วินาทีต่อข้อ', digits: 2, rows: st.map((x) => ({ label: x.label, value: x.mean, sd: x.sd, n: `${x.nTime} ข้อ` })) })
      + barChart({ title: 'ความแม่นยำ', unit: '% ของข้อที่ตอบ', digits: 0, max: 100, rows: st.map((x) => ({ label: x.label, value: x.accuracy, n: `${x.answered} ข้อ` })) });
    table = `<thead><tr><th>ระดับ</th><th>เวลาเฉลี่ยต่อข้อ<br>Mean (SD) วินาที</th><th>เฉลี่ยข้อที่ถูก<br>วินาที</th><th>เฉลี่ยข้อที่ผิด<br>วินาที</th><th>เวลารวมของชุด<br>วินาที</th><th>ความแม่นยำ<br>%</th><th>ข้อที่ใช้คิดเวลา</th></tr></thead>
      <tbody>${st.map((x) => `<tr><td><b>${x.label}</b></td><td>${ms({ mean: x.mean, sd: x.sd })}</td><td>${secText(x.meanCorrect)}</td><td>${secText(x.meanWrong)}</td><td>${secText(x.total)}</td><td>${fmtNum(x.accuracy, 1)}</td><td>${x.nTime}/${x.n}</td></tr>`).join('')}</tbody>`;
    note = 'SD ของรายบุคคลคือการกระจายของเวลาระหว่างข้อในชุดเดียวกัน';
  } else {
    const cut = applyCut(done);
    const forTime = adminState.cut ? cut.forTime : done;
    const forAccuracy = adminState.cut ? cut.forAccuracy : done;
    const codes = (list) => (list.length ? list.map((s) => participantCode(s.participantNo)).join(', ') : 'ไม่มี');
    cutInfo = `<label class="search">การตัดข้อมูล
      <select id="cut"><option value="">ก่อนตัด (ทุกคนที่ทำครบ)</option><option value="1" ${adminState.cut ? 'selected' : ''}>หลังตัดตามเกณฑ์</option></select>
    </label>
    <ul class="small">
      <li>ตอบเร็วกว่า ${GUESS_MS / 1000} วินาทีตั้งแต่ครึ่งหนึ่งของชุดใดชุดหนึ่ง (ตัดทั้งเวลาและความแม่นยำ): <b>${codes(cut.guessed)}</b></li>
      <li>มีเวลาที่ใช้ได้ไม่ถึง ${MIN_TIMED} ข้อในระดับใดระดับหนึ่ง (ตัดเฉพาะเวลา): <b>${codes(cut.fewTimes)}</b></li>
      <li class="muted">${adminState.cut ? 'กำลังแสดงผลหลังตัดคนข้างบนออก' : 'กำลังแสดงผลก่อนตัด คนข้างบนยังถูกนับรวม'} · ข้อมูลที่เก็บไว้ไม่ถูกลบ</li>
    </ul>`;
    const st = LEVEL_KEYS.map((lv) => ({ label: DENSITY_LEVELS[lv].label, ...overallStats(forTime, forAccuracy, lv) }));
    charts = barChart({ title: 'เวลาเฉลี่ยต่อข้อ', unit: 'วินาทีต่อข้อ', digits: 2, rows: st.map((x) => ({ label: x.label, value: x.time.mean, sd: x.time.sd, n: `${x.time.n} คน` })) })
      + barChart({ title: 'ความแม่นยำเฉลี่ย', unit: '%', digits: 1, max: 100, rows: st.map((x) => ({ label: x.label, value: x.accuracy.mean, sd: x.accuracy.sd, n: `${x.accuracy.n} คน` })) });
    table = `<thead><tr><th>ระดับ</th><th>เวลาเฉลี่ยต่อข้อ<br>Mean (SD) วินาที</th><th>เฉลี่ยข้อที่ถูก<br>Mean (SD) วินาที</th><th>เฉลี่ยข้อที่ผิด<br>Mean (SD) วินาที</th><th>เวลารวมของชุด<br>Mean (SD) วินาที</th><th>ความแม่นยำ<br>Mean (SD) %</th><th>จำนวนคน<br>เวลา / ความแม่นยำ</th><th>ข้อที่ใช้คิดเวลา</th></tr></thead>
      <tbody>${st.map((x) => `<tr><td><b>${x.label}</b></td><td>${ms(x.time)}</td><td>${ms(x.correct)}</td><td>${ms(x.wrong)}</td><td>${ms(x.total)}</td><td>${ms(x.accuracy, 1)}</td><td>${x.time.n} / ${x.accuracy.n}</td><td>${x.nTime}/${forTime.length * 10}</td></tr>`).join('')}</tbody>`;
    note = `${adminState.cut ? `หลังตัดตามเกณฑ์: คิดเวลาจาก ${forTime.length} คน และความแม่นยำจาก ${forAccuracy.length} คน จากผู้ที่ทำครบ ${done.length} คน` : `ใช้เฉพาะผู้ที่ทำครบ ${done.length} คน`} โดยหาค่าของแต่ละคนจาก 10 ข้อก่อน แล้วจึงหา Mean และ SD ระหว่างคน (SD แบบ n − 1)`;
  }
  adminScreen('analysis', `
    <label class="search">ข้อมูลที่แสดง
      <select id="who"><option value="">ภาพรวมทุกคนที่ทำครบ</option>${sessions.map((s) => `<option value="${esc(s.sessionId)}" ${s === one ? 'selected' : ''}>${participantCode(s.participantNo)} · ${esc(s.name)}${s.completed ? '' : ' (ไม่ครบ)'}</option>`).join('')}</select>
    </label>
    ${cutInfo}
    <div class="charts">${charts}</div>
    <p class="muted small">เส้นตั้งบนแท่งคือ ±1 SD</p>
    <div class="table-wrap"><table class="num">${table}</table></div>
    <h2>วิธีคำนวณ</h2>
    <ul class="small">
      <li>${note}</li>
      <li>เวลา: ใช้เฉพาะข้อที่สถานะ “สมบูรณ์” ไม่นับข้อที่ขาดหาย ออกนอกหน้า หรือระบบมีปัญหา และไม่รวมเวลาพัก</li>
      <li>เวลารวมของชุด: ผลบวกของเวลารายข้อที่สมบูรณ์ ถ้ามีไม่ครบ 10 ข้อ เวลารวมจะน้อยกว่าความจริง ให้ดูจำนวนข้อประกอบ</li>
      <li>ความแม่นยำ: จำนวนข้อที่ถูก ÷ จำนวนข้อที่ตอบ × 100</li>
    </ul>`);
  document.getElementById('who').addEventListener('change', (e) => { adminState.analysisId = e.target.value; renderAnalysis(); });
  document.getElementById('cut')?.addEventListener('change', (e) => { adminState.cut = e.target.value === '1'; renderAnalysis(); });
  attachTips();
}

/* ---------------- ส่งออกข้อมูล ---------------- */
function dataIssues(sessions) {
  const rows = sessions.flatMap(allRows);
  const count = (f) => rows.filter(f).length;
  const codes = sessions.map((s) => participantCode(s.participantNo));
  const dup = [...new Set(codes.filter((c, i) => codes.indexOf(c) !== i))];
  const partial = sessions.filter((s) => !s.completed).map((s) => participantCode(s.participantNo));
  const random = sessions.filter((s) => s.counterbalance === 'random').length;
  const small = sessions.filter((s) => s.trials.some((t) => !t.fullyVisible)).map((s) => participantCode(s.participantNo));
  const devices = [...new Set(sessions.map((s) => DEVICE_LABELS[s.device] ?? 'ไม่ทราบ'))];
  const missing = count((t) => t.status === 'missing'); const errors = count((t) => t.status === 'error');
  return [
    sessions.length < PLANNED_PARTICIPANTS && `มีผู้เข้าร่วม ${sessions.length} คน จากแผน ${PLANNED_PARTICIPANTS} คน`,
    dup.length && `รหัสซ้ำ: ${dup.join(', ')}`,
    partial.length && `ทำไม่ครบ: ${partial.join(', ')}`,
    missing && `ข้อที่ขาดหาย ${missing} ข้อ`,
    errors && `ข้อที่มีข้อผิดพลาด ${errors} ข้อ (ไม่นำเวลามาคิด)`,
    small.length && `บทความหรือตัวเลือกแสดงไม่ครบจอ: ${small.join(', ')}`,
    devices.length > 1 && `ใช้อุปกรณ์หลายแบบ (${devices.join(', ')}) เวลาจากต่างอุปกรณ์อาจเทียบกันโดยตรงไม่ได้`,
    random && `ใช้ลำดับแบบสุ่ม ${random} คน จึงไม่เป็นไปตามแผน Counterbalancing`,
  ].filter(Boolean);
}

function renderExport() {
  const sessions = viewSessions();
  const issues = dataIssues(sessions);
  adminScreen('export', `
    <h2>ตรวจความครบถ้วน</h2>
    ${issues.length ? `<ul class="issues">${issues.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="ok">✓ ข้อมูลครบถ้วน พร้อมส่งออก</p>'}
    <h2>ไฟล์สำหรับวิเคราะห์ (CSV)</h2>
    <p class="muted small">ใช้รหัสผู้เข้าร่วมแทนชื่อจริงทุกแถว ข้อที่ขาดหายจะเว้นเวลาว่างไว้ ไม่ใส่ศูนย์</p>
    <label class="search">ระดับความหนาแน่น (มีผลกับไฟล์รายข้อและรายชุด)
      <select id="export-level"><option value="">ทุกระดับ</option>${LEVEL_KEYS.map((lv) => `<option value="${lv}" ${adminState.exportLevel === lv ? 'selected' : ''}>${DENSITY_LEVELS[lv].label}</option>`).join('')}</select>
    </label>
    <div class="actions wrap">
      <button class="btn primary" data-action="csv-trials">ข้อมูลดิบรายข้อ</button>
      <button class="btn" data-action="csv-sections">สรุปรายชุด</button>
      <button class="btn" data-action="csv-summary">สรุปรายบุคคล (1 คน 1 แถว)</button>
    </div>
    <h2>สำรองและรวมข้อมูล (JSON)</h2>
    <p class="muted small">ไฟล์สำรอง<b>มีชื่อจริง</b> เก็บไว้เฉพาะทีมวิจัย ${live.key ? 'ไฟล์นี้รวมผลจากทุกเครื่อง' : 'ข้อมูลอยู่ในเบราว์เซอร์ของเครื่องนี้เท่านั้น ควรสำรองเป็นระยะ\n    หากทดลองหลายเครื่อง ให้สำรองจากแต่ละเครื่องแล้วนำเข้ารวมที่เครื่องเดียว'}</p>
    <div class="actions wrap">
      <button class="btn" data-action="json-export">สำรองข้อมูล (JSON)</button>
      ${live.key ? '' : '<label class="btn">นำเข้า JSON<input type="file" accept=".json,application/json" id="import-file" hidden></label>'}
    </div>`);
  document.getElementById('export-level').addEventListener('change', (e) => { adminState.exportLevel = e.target.value; });
  document.getElementById('import-file')?.addEventListener('change', importJSON);
}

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
    const s = v == null || Number.isNaN(v) ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`; // BOM ให้ Excel อ่านภาษาไทยได้
}
const stamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const num = (x, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : '');
const bit = (x) => (x == null ? '' : x ? 1 : 0);

function saveCSV(name, header, makeRows) {
  const sessions = viewSessions().slice().sort(bySessionNo);
  const issues = dataIssues(sessions);
  if (issues.length && !confirm(`ข้อมูลยังไม่ครบถ้วน:\n- ${issues.join('\n- ')}\n\nต้องการส่งออกต่อหรือไม่?`)) return;
  download(`density_${name}_${stamp()}.csv`, toCSV([header, ...sessions.flatMap(makeRows)]), 'text/csv;charset=utf-8');
}
const exportLevels = (s) => s.order.filter((lv) => !adminState.exportLevel || lv === adminState.exportLevel);
const levelSuffix = () => (adminState.exportLevel ? `_${adminState.exportLevel}` : '');
const DESIGN_COLS = ['participant_id', 'plan_order', 'participant_completed', 'level_order', 'level_order_method', 'set_rotation', 'questions_shuffled', 'device'];
const designCells = (s) => [participantCode(s.participantNo), planOrder(s.participantNo) || '', bit(s.completed), s.order.join('>'), s.counterbalance, s.rotation, bit(s.shuffleQuestions), s.device];

function exportTrialsCSV() {
  saveCSV(`trials${levelSuffix()}`, [...DESIGN_COLS, 'age', 'gender',
    'trial', 'block', 'trial_in_block', 'density', 'density_th', 'topic_set', 'item_id', 'item_no', 'item_type', 'question',
    'chosen_label', 'chosen', 'correct_label', 'correct_answer', 'is_correct', 'chose_lure', 'rt_sec', 'data_status', 'status_reason',
    'sentences_on_screen', 'chars_on_screen', 'answer_sentence', 'lure_sentence', 'left_page', 'fully_visible',
    'font_px', 'frame_width', 'frame_height', 'screen_width', 'screen_height', 'timestamp'],
  (s) => exportLevels(s).flatMap((lv) => sectionTrials(s, lv)).map((t) => [...designCells(s), s.age, s.gender,
    t.trialOverall, t.block, t.trialInBlock, t.level, t.levelLabel, t.topicSet, t.itemId, t.itemNo, t.itemType, t.question,
    t.chosenLabel, t.chosen, t.correctLabel, t.correctAnswer, bit(t.isCorrect), bit(t.choseLure), validTime(t.rtMs) ? num(t.rtMs / 1000) : '', t.status, t.statusReason,
    t.sentenceCount, t.charCount, t.answerSentence, t.lureSentence, bit(t.leftPage), bit(t.fullyVisible),
    t.fontPx, t.frameWidth, t.frameHeight, s.screen.width, s.screen.height, t.timestamp]));
}

const STAT_COLS = ['n_correct', 'n_wrong', 'n_missing', 'accuracy_pct', 'total_time_sec', 'mean_time_sec', 'sd_time_sec', 'mean_time_correct_sec', 'mean_time_wrong_sec', 'n_time_complete'];
const statCells = (x) => [x.correct, x.wrong, x.missing, num(x.accuracy, 1), num(x.total), num(x.mean), num(x.sd), num(x.meanCorrect), num(x.meanWrong), x.nTime];

function exportSectionsCSV() {
  saveCSV(`sections${levelSuffix()}`, [...DESIGN_COLS, 'block', 'density', 'topic_set', ...STAT_COLS, 'rest_before_sec', 'rest_skipped'],
    (s) => exportLevels(s).map((lv) => {
      const block = s.order.indexOf(lv) + 1;
      const rest = (s.rests ?? []).find((x) => x.afterBlock === block - 1); // พักก่อนเริ่มชุดนี้ ชุดแรกเว้นว่าง
      return [...designCells(s), block, lv, s.setMap[lv], ...statCells(sectionStats(sectionTrials(s, lv))), rest ? num(rest.durationMs / 1000) : '', bit(rest?.skipped)];
    }));
}

function exportSummaryCSV() {
  saveCSV('participants', [...DESIGN_COLS, 'age', 'gender', ...LEVEL_KEYS.flatMap((lv) => ['topic_set', 'item_order', ...STAT_COLS].map((c) => `${lv}_${c}`))],
    (s) => [[...designCells(s), s.age, s.gender, ...LEVEL_KEYS.flatMap((lv) => [s.setMap[lv], s.itemOrder[lv].join('>'), ...statCells(sectionStats(sectionTrials(s, lv)))])]]);
}

function importJSON(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const incoming = JSON.parse(reader.result);
      if (!Array.isArray(incoming.sessions)) throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
      if (incoming.sessions.some((s) => s.stimulusSet !== STIMULUS_SET)) throw new Error('ไฟล์นี้มีผลจากเนื้อหาคนละชุด จึงรวมกับผลชุดนี้ไม่ได้');
      const db = loadDB();
      let added = 0; let updated = 0;
      incoming.sessions.forEach((s) => {
        const i = db.sessions.findIndex((x) => x.sessionId === s.sessionId);
        if (i >= 0) { db.sessions[i] = s; updated++; } else { db.sessions.push(s); added++; }
      });
      saveDB(db);
      alert(`นำเข้าสำเร็จ: เพิ่มใหม่ ${added} คน, อัปเดต ${updated} คน`);
      renderExport();
    } catch (err) {
      alert(`นำเข้าไม่สำเร็จ: ${err.message}`);
    }
  };
  reader.readAsText(file);
}

/* ---------------- ปุ่มในหน้าผู้วิจัย ---------------- */
const adminActions = {
  admin: () => renderAdmin(),
  analysis: () => renderAnalysis(),
  export: () => renderExport(),
  settings: () => renderSettings(),
  detail: (el) => renderDetail(el.dataset.id),
  'csv-trials': () => exportTrialsCSV(),
  'csv-sections': () => exportSectionsCSV(),
  'csv-summary': () => exportSummaryCSV(),
  'json-export': () => download(`density_backup_${stamp()}.json`, JSON.stringify({ sessions: viewSessions() }, null, 2), 'application/json'),
  'legacy-clear': () => {
    if (confirm('ลบผลจากเนื้อหาชุดก่อนหน้าทั้งหมดในเครื่องนี้? ลบแล้วกู้คืนไม่ได้ ผลของชุดปัจจุบันจะไม่ถูกลบ')) {
      LEGACY_DB_KEYS.forEach((k) => localStorage.removeItem(k)); renderAdmin();
    }
  },
  delete: async (el) => {
    if (live.key) {
      const who = findSession(el.dataset.id);
      if (!who || !confirm(`ยืนยันลบผลของ "${who.name}" (${participantCode(who.participantNo)}) ?\n\nจะลบออกจากทั้งหน้าเว็บและ Google Sheets และกู้คืนจากหน้าเว็บไม่ได้${who.completed ? '' : '\n\nคนนี้ยังทำไม่เสร็จ ถ้าเขาทำต่อจนจบ ผลจะถูกส่งเข้ามาใหม่'}`)) return;
      el.disabled = true;
      el.textContent = 'กำลังลบ…';
      const problem = await removeResult(who.sessionId);
      if (problem) alert(`ลบไม่สำเร็จ: ${problem}`);
      refreshAdmin();
      return;
    }
    const db = loadDB();
    const s = db.sessions.find((x) => x.sessionId === el.dataset.id);
    if (s && confirm(`ลบผลของ "${s.name}" (${participantCode(s.participantNo)}) ? ลบแล้วกู้คืนไม่ได้`)) {
      db.sessions = db.sessions.filter((x) => x.sessionId !== s.sessionId);
      saveDB(db); renderAdmin();
    }
  },
  clear: () => {
    if (confirm('ลบข้อมูลผลการทดลองทั้งหมดในเครื่องนี้? (แนะนำให้สำรอง JSON ก่อน)') && confirm('ยืนยันอีกครั้ง: ข้อมูลจะหายถาวร')) {
      saveDB({ sessions: [] }); renderAdmin();
    }
  },
};
