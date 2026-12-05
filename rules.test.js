// rules.test.js — run with:  node --test
// Step 1 of the brief: put YOUR past attendance in here and check the
// numbers against your college portal before building any UI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectStatus, message, riskySubjects } from './rules.js';

const recs = (id, present, absent, extra = {}) => [
  ...Array.from({ length: present }, (_, i) => ({ subjectId: id, date: `2026-01-${String(i + 1).padStart(2, '0')}`, status: 'present', ...extra })),
  ...Array.from({ length: absent }, () => ({ subjectId: id, date: '2026-02-01', status: 'absent', ...extra })),
];
const theory = { id: 'm', minPct: 75, weight: 1, medical: 'exclude' };

test('exactly 75% -> safe, can miss 0', () => {
  const s = subjectStatus(theory, recs('m', 30, 10));
  assert.equal(s.pct, 75); assert.equal(s.canMiss, 0); assert.equal(s.safe, true);
});

test('can miss N', () => {
  // 30/36: miss 4 -> 30/40 = 75%, miss 5 -> 73%
  assert.equal(subjectStatus(theory, recs('m', 30, 6)).canMiss, 4);
});

test('attend the next N', () => {
  // 20/30 = 66.7%. Attend 10 -> 30/40 = 75%
  const s = subjectStatus(theory, recs('m', 20, 10));
  assert.equal(s.safe, false); assert.equal(s.mustAttend, 10);
  assert.equal(message(s), 'Attend the next 10');
});

test('lab counting double', () => {
  const lab = { id: 'l', minPct: 75, weight: 2, medical: 'exclude' };
  // 8 present, 2 absent sessions -> 16/20 = 80%. Miss 1 -> 16/22 = 72.7%
  const s = subjectStatus(lab, recs('l', 8, 2));
  assert.equal(s.attended, 16); assert.equal(s.total, 20); assert.equal(s.canMiss, 0);
});

test('medical leave modes', () => {
  const r = [...recs('m', 6, 2), { subjectId: 'm', date: '2026-03-01', status: 'medical' }];
  assert.equal(subjectStatus({ ...theory, medical: 'exclude' }, r).total, 8);
  assert.equal(subjectStatus({ ...theory, medical: 'present' }, r).attended, 7);
  assert.equal(subjectStatus({ ...theory, medical: 'absent' }, r).total, 9);
});

test('cancelled and holiday classes are ignored, extra classes on holidays count', () => {
  const r = [
    ...recs('m', 3, 1),
    { subjectId: 'm', date: '2026-04-14', status: 'absent' },               // holiday
    { subjectId: 'm', date: '2026-04-14', status: 'present', extra: true }, // extra class
    { subjectId: 'm', date: '2026-04-15', status: 'cancelled' },
  ];
  const s = subjectStatus(theory, r, new Set(['2026-04-14']));
  assert.equal(s.attended, 4); assert.equal(s.total, 5);
});

test('100% rule that is already broken is impossible', () => {
  const s = subjectStatus({ ...theory, minPct: 100 }, recs('m', 5, 1));
  assert.equal(s.mustAttend, Infinity);
});

test('risky day', () => {
  const state = {
    subjects: [theory, { id: 'p', minPct: 75, weight: 1, medical: 'exclude' }],
    timetable: [{ day: 1, subjectId: 'm' }, { day: 1, subjectId: 'p' }],
    records: [...recs('m', 30, 10), ...recs('p', 30, 2)],
    holidays: [],
  };
  const r = riskySubjects('2026-12-07', state); // a Monday
  assert.deepEqual(r.map(x => x.subject.id), ['m']);
  state.holidays.push('2026-12-07');
  assert.equal(riskySubjects('2026-12-07', state).length, 0);
});