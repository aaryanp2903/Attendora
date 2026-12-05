// rules.js — pure attendance logic. No DOM, no storage, so it is easy to test.
//
// subject: { id, name, minPct: 75, weight: 1 | 2, medical: 'present' | 'exclude' | 'absent' }
//   weight 2  = a lab session that counts as two classes
//   medical   = how your college treats medical leave:
//               'present' -> counts as attended
//               'exclude' -> removed from the total (doesn't hurt or help)
//               'absent'  -> counts as missed (college doesn't allow ML)
// record:  { subjectId, date: 'YYYY-MM-DD', status, extra?: true }
//   status  = 'present' | 'absent' | 'medical' | 'cancelled'
// holidays: Set of 'YYYY-MM-DD' (normal classes on these days are ignored)

export function tally(subject, records, holidays = new Set()) {
  const w = subject.weight || 1;
  let attended = 0, total = 0;
  for (const r of records) {
    if (r.subjectId !== subject.id) continue;
    if (holidays.has(r.date) && !r.extra) continue; // holiday added after marking
    if (r.status === 'present') { attended += w; total += w; }
    else if (r.status === 'absent') { total += w; }
    else if (r.status === 'medical') {
      if (subject.medical === 'present') { attended += w; total += w; }
      else if (subject.medical === 'absent') { total += w; }
      // 'exclude' -> not counted at all
    }
    // 'cancelled' -> never counted
  }
  return { attended, total };
}

// Integer maths only (no floating-point surprises at exactly 75%).
export function subjectStatus(subject, records, holidays) {
  const { attended, total } = tally(subject, records, holidays);
  const p = Number(subject.minPct);
  const w = subject.weight || 1;
  const pct = total ? Math.round((attended * 1000) / total) / 10 : null;

  // How many more sessions can I miss and still be >= p% ?
  //   100*attended >= p*(total + k*w)  ->  k = floor((100*attended - p*total) / (p*w))
  // How many sessions in a row must I attend to get back to p% ?
  //   100*(attended + n*w) >= p*(total + n*w)  ->  n = ceil((p*total - 100*attended) / (w*(100-p)))
  const surplus = 100 * attended - p * total;

  if (surplus >= 0) {
    const canMiss = p === 0 ? Infinity : Math.floor(surplus / (p * w));
    return { attended, total, pct, safe: true, canMiss, mustAttend: 0 };
  }
  const mustAttend = p >= 100 ? Infinity : Math.ceil(-surplus / (w * (100 - p)));
  return { attended, total, pct, safe: false, canMiss: 0, mustAttend };
}

export function message(s) {
  if (s.total === 0) return 'No classes marked yet';
  if (s.safe) {
    if (s.canMiss === Infinity) return 'No minimum — miss freely';
    return s.canMiss === 0 ? "Can't miss the next one" : `You can miss ${s.canMiss}`;
  }
  if (s.mustAttend === Infinity) return 'Can no longer reach the minimum';
  return `Attend the next ${s.mustAttend}`;
}

// Subjects on a given date whose next miss would put (or keep) you below the minimum.
export function riskySubjects(date, state) {
  const holidays = new Set(state.holidays);
  if (holidays.has(date)) return [];
  const day = new Date(date + 'T00:00:00').getDay();
  const ids = new Set(state.timetable.filter(t => t.day === day).map(t => t.subjectId));
  return state.subjects
    .filter(s => ids.has(s.id))
    .map(s => ({ subject: s, st: subjectStatus(s, state.records, holidays) }))
    .filter(x => x.st.canMiss === 0);
}

export function isoDate(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}