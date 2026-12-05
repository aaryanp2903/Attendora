// app.js — UI. Plain JavaScript, no framework.
import { load, save, persist } from './db.js';
import { subjectStatus, message, riskySubjects, isoDate } from './rules.js';

// ⚠️ Put your push server URL here after deploying /server (leave '' to skip push).
const PUSH_SERVER = '';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const $ = sel => document.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let state = { subjects: [], timetable: [], records: [], holidays: [], settings: { reminderHour: 20 } };
let tab = 'today';
let viewDate = isoDate();

async function commit() {
  await save(state);
  render();
  syncReminders().catch(() => {}); // keep the server's reminder list fresh
}

const subjectById = id => state.subjects.find(s => s.id === id);

/* ---------------- TODAY ---------------- */
function renderToday() {
  const isHoliday = state.holidays.includes(viewDate);
  const day = new Date(viewDate + 'T00:00:00').getDay();
  const slots = state.timetable
    .filter(t => t.day === day && subjectById(t.subjectId))
    .sort((a, b) => a.time.localeCompare(b.time));
  const extras = state.records.filter(r => r.date === viewDate && r.extra);

  const row = (subjectId, time, rec, key) => {
    const s = subjectById(subjectId);
    const btn = (status, label) =>
      `<button class="mark ${rec?.status === status ? 'on ' + status : ''}" data-key="${key}" data-subject="${subjectId}" data-status="${status}">${label}</button>`;
    return `<li class="class-row">
      <div><b>${esc(s.name)}</b><small>${esc(time || 'Extra class')}${s.weight === 2 ? ' · lab ×2' : ''}</small></div>
      <div class="marks">${btn('present', '✓')}${btn('absent', '✗')}${s.medical !== 'absent' ? btn('medical', 'ML') : ''}${btn('cancelled', '⊘')}</div>
    </li>`;
  };

  let list = '';
  if (isHoliday) list = `<p class="muted">Holiday — regular classes don't count.</p>`;
  else list = slots.map(t => row(t.subjectId, t.time, state.records.find(r => r.slotId === t.id && r.date === viewDate), 'slot:' + t.id)).join('');
  list += extras.map(r => row(r.subjectId, '', r, 'rec:' + r.id)).join('');
  if (!list) list = `<p class="muted">No classes on ${DAYS[day]}. Add them in Timetable.</p>`;

  const holidays = new Set(state.holidays);
  const cards = state.subjects.map(s => {
    const st = subjectStatus(s, state.records, holidays);
    return `<div class="card ${st.total && !st.safe ? 'bad' : st.total && st.canMiss === 0 ? 'warn' : 'ok'}">
      <div class="card-top"><b>${esc(s.name)}</b><span>${st.pct ?? '–'}%</span></div>
      <div class="big">${message(st)}</div>
      <small>${st.attended}/${st.total} · needs ${s.minPct}%</small>
    </div>`;
  }).join('');

  return `
    <div class="date-bar">
      <button id="prev">‹</button>
      <input type="date" id="date" value="${viewDate}">
      <button id="next">›</button>
    </div>
    <ul class="classes">${list}</ul>
    <div class="row">
      <select id="extra-subject">${state.subjects.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <button id="add-extra" ${state.subjects.length ? '' : 'disabled'}>+ Extra class</button>
    </div>
    <label class="check"><input type="checkbox" id="holiday" ${isHoliday ? 'checked' : ''}> This day is a holiday</label>
    <h2>Subjects</h2>
    <div class="cards">${cards || '<p class="muted">Add your subjects first.</p>'}</div>`;
}

function markClass(key, subjectId, status) {
  let rec;
  if (key.startsWith('slot:')) {
    const slotId = key.slice(5);
    rec = state.records.find(r => r.slotId === slotId && r.date === viewDate);
    if (!rec) {
      state.records.push({ id: uid(), slotId, subjectId, date: viewDate, status });
      return commit();
    }
  } else {
    rec = state.records.find(r => r.id === key.slice(4));
  }
  if (rec.status === status) {
    // tap the same button again = undo (extra classes get removed completely)
    state.records = state.records.filter(r => r !== rec);
  } else rec.status = status;
  commit();
}

/* ---------------- SUBJECTS ---------------- */
function renderSubjects() {
  return `
    <form id="subject-form" class="form">
      <input name="name" placeholder="Subject name (e.g. DBMS Lab)" required>
      <label>Minimum % <input name="minPct" type="number" min="0" max="100" value="75" required></label>
      <label>Each session counts as
        <select name="weight"><option value="1">1 class</option><option value="2">2 classes (lab)</option></select></label>
      <label>Medical leave
        <select name="medical">
          <option value="exclude">Not counted (removed from total)</option>
          <option value="present">Counts as present</option>
          <option value="absent">Not allowed (counts as absent)</option>
        </select></label>
      <button>Add subject</button>
    </form>
    <ul class="list">${state.subjects.map(s => `
      <li><div><b>${esc(s.name)}</b><small>${s.minPct}% · ${s.weight === 2 ? 'lab ×2' : 'theory'} · ML: ${s.medical}</small></div>
      <button class="danger" data-del-subject="${s.id}">Delete</button></li>`).join('')}</ul>
    <p class="muted">Tip: add labs as their own subject if your college counts them separately.</p>`;
}

/* ---------------- TIMETABLE ---------------- */
function renderTimetable() {
  const opts = state.subjects.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  return `
    <form id="slot-form" class="form">
      <select name="day">${DAYS.map((d, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${d}</option>`).join('')}</select>
      <input name="time" type="time" value="09:00" required>
      <select name="subjectId" required>${opts}</select>
      <button ${opts ? '' : 'disabled'}>Add class</button>
    </form>
    ${[1, 2, 3, 4, 5, 6, 0].map(d => {
      const slots = state.timetable.filter(t => t.day === d).sort((a, b) => a.time.localeCompare(b.time));
      if (!slots.length) return '';
      return `<h2>${DAYS[d]}</h2><ul class="list">${slots.map(t => `
        <li><div><b>${esc(subjectById(t.subjectId)?.name ?? '?')}</b><small>${t.time}</small></div>
        <button class="danger" data-del-slot="${t.id}">✕</button></li>`).join('')}</ul>`;
    }).join('')}`;
}

/* ---------------- SETTINGS ---------------- */
function renderSettings() {
  return `
    <h2>Night-before reminder</h2>
    <label>Remind me at <input type="number" id="hour" min="17" max="23" value="${state.settings.reminderHour}">:00</label>
    <button id="enable-push">Enable reminders</button>
    <p class="muted" id="push-status"></p>
    <h2>Holidays</h2>
    <div class="row"><input type="date" id="holiday-date"><button id="add-holiday">Add</button></div>
    <ul class="list">${[...state.holidays].sort().map(h => `<li>${h}<button class="danger" data-del-holiday="${h}">✕</button></li>`).join('')}</ul>
    <h2>Backup</h2>
    <p class="muted">Data lives only on this phone. Export a backup now and then.</p>
    <div class="row"><button id="export">Export</button><label class="button">Import<input type="file" id="import" accept=".json" hidden></label></div>
    <p class="muted" id="persist-status"></p>`;
}

/* ---------------- RENDER + EVENTS ---------------- */
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#view').innerHTML = { today: renderToday, subjects: renderSubjects, timetable: renderTimetable, settings: renderSettings }[tab]();
  if (tab === 'settings') {
    persist().then(ok => $('#persist-status') && ($('#persist-status').textContent = ok ? '✓ Storage is protected from automatic clearing.' : '⚠ Browser may clear data under storage pressure — install the app and keep backups.'));
  }
}

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; return render(); }
  if (t.dataset.status) return markClass(t.dataset.key, t.dataset.subject, t.dataset.status);
  if (t.dataset.delSubject) {
    if (!confirm('Delete subject and all its attendance?')) return;
    const id = t.dataset.delSubject;
    state.subjects = state.subjects.filter(s => s.id !== id);
    state.timetable = state.timetable.filter(x => x.subjectId !== id);
    state.records = state.records.filter(x => x.subjectId !== id);
    return commit();
  }
  if (t.dataset.delSlot) { state.timetable = state.timetable.filter(x => x.id !== t.dataset.delSlot); return commit(); }
  if (t.dataset.delHoliday) { state.holidays = state.holidays.filter(h => h !== t.dataset.delHoliday); return commit(); }

  const shift = n => { const d = new Date(viewDate + 'T00:00:00'); d.setDate(d.getDate() + n); viewDate = isoDate(d); render(); };
  switch (t.id) {
    case 'prev': return shift(-1);
    case 'next': return shift(1);
    case 'add-extra':
      state.records.push({ id: uid(), subjectId: $('#extra-subject').value, date: viewDate, status: 'present', extra: true });
      return commit();
    case 'add-holiday': {
      const d = $('#holiday-date').value;
      if (d && !state.holidays.includes(d)) state.holidays.push(d);
      return commit();
    }
    case 'export': {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `attendance-${isoDate()}.json` });
      return a.click();
    }
    case 'enable-push': return enablePush();
  }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'date') { viewDate = t.value || isoDate(); render(); }
  if (t.id === 'holiday') {
    state.holidays = t.checked ? [...state.holidays, viewDate] : state.holidays.filter(h => h !== viewDate);
    commit();
  }
  if (t.id === 'hour') { state.settings.reminderHour = Number(t.value); commit(); }
  if (t.id === 'import' && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      if (!Array.isArray(data.subjects) || !Array.isArray(data.records)) throw 0;
      state = data; commit(); alert('Backup restored');
    } catch { alert('Not a valid backup file'); }
  }
});

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'subject-form') {
    state.subjects.push({ id: uid(), name: f.name.trim(), minPct: Number(f.minPct), weight: Number(f.weight), medical: f.medical });
  }
  if (e.target.id === 'slot-form') {
    state.timetable.push({ id: uid(), day: Number(f.day), time: f.time, subjectId: f.subjectId });
  }
  commit();
});

/* ---------------- REMINDERS (web push) ---------------- */
function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

// Reminders for the next 7 nights, based on today's numbers.
// Re-sent every time you mark attendance, so they stay up to date.
function buildReminders() {
  const out = [];
  for (let i = 1; i <= 7; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    const risky = riskySubjects(isoDate(d), state);
    if (!risky.length) continue;
    const at = new Date(d); at.setDate(at.getDate() - 1); at.setHours(state.settings.reminderHour, 0, 0, 0);
    if (at < new Date()) continue;
    out.push({
      at: at.toISOString(),
      title: `Don't skip tomorrow (${DAYS[d.getDay()]})`,
      body: risky.map(r => `${r.subject.name}: ${message(r.st)}`).join('\n'),
    });
  }
  return out;
}

async function syncReminders() {
  if (!PUSH_SERVER || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  await fetch(PUSH_SERVER + '/reminders', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub, reminders: buildReminders() }),
  });
}

async function enablePush() {
  const out = $('#push-status');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    out.textContent = 'Push not supported here. On iPhone: Share → Add to Home Screen, then open the app from the icon.';
    return;
  }
  if (!PUSH_SERVER) { out.textContent = 'Set PUSH_SERVER in app.js to your deployed server URL first.'; return; }
  if (await Notification.requestPermission() !== 'granted') { out.textContent = 'Permission denied.'; return; }
  try {
    const { key } = await (await fetch(PUSH_SERVER + '/vapid')).json();
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ||
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    await syncReminders();
    out.textContent = '✓ Reminders on.';
  } catch (err) { out.textContent = 'Could not reach push server: ' + err.message; }
}

/* ---------------- START ---------------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
state = { ...state, ...(await load()) };
render();