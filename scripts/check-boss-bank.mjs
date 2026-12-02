#!/usr/bin/env node
// Checks Term boss-bank files (content/boss-bank/week-YYYY-MM-DD-gN.json)
// before they are imported into draft_questions.
//
//   node scripts/check-boss-bank.mjs content/boss-bank/week-2027-01-03-g*.json
//
// File shape: { grade, week_starting_date, term,
//   subjects: { <Subject>: { topic, questions: [{ tier, question, options, correct_answer }] } } }
// Rules: every subject taught that grade has exactly PER_TIER questions in
// each of tiers 1-3, one exact key, no duplicate/blank/"all of the above"
// choices, the key is the longest choice in at most MAX_KEY_LONGEST questions
// per subject, and no question repeats one from the same week's lesson quiz
// (content/generated-packages/...) or another boss file of the same grade.
import fs from 'node:fs';
import path from 'node:path';

const PER_TIER = 2;
const MAX_KEY_LONGEST = 2;
const SUBJECTS = {
  2: ['English', 'Mathematics', 'Filipino', 'Science', 'Makabansa', 'Computer', 'GMRC'],
  3: ['English', 'Mathematics', 'Filipino', 'Science', 'Makabansa', 'Computer', 'GMRC'],
};
for (const g of [4, 5, 6]) {
  SUBJECTS[g] = ['English', 'Mathematics', 'Filipino', 'Science', 'Araling Panlipunan', 'EPP (ICT)',
    'EPP (AFA/FCS/IA)', 'GMRC', 'MAPEH'];
}
const BANNED = /\b(all of the above|none of the above|both a and b|lahat ng nabanggit|wala sa nabanggit)\b/i;
const qKey = (q) => `${norm(q.question)} || ${(q.options || []).map(norm).sort().join(' | ')}`;
const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const files = process.argv.slice(2).filter(f => f.endsWith('.json'));
if (!files.length) {
  console.error('usage: node scripts/check-boss-bank.mjs <boss-bank files>');
  process.exit(2);
}

let failed = false;
for (const file of files) {
  const errors = [];
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const g = d.grade;
  const base = path.basename(file);
  if (base !== `week-${d.week_starting_date}-g${g}.json`) errors.push(`file name should be week-${d.week_starting_date}-g${g}.json`);
  if (new Date(`${d.week_starting_date}T00:00:00Z`).getUTCDay() !== 0) errors.push('week_starting_date is not a Sunday');
  if (![1, 2, 3].includes(d.term)) errors.push('term must be 1, 2 or 3');

  // Questions already used: this week's lesson quizzes + other boss files of the grade.
  const seen = new Map();
  const pkg = path.join('content/generated-packages', base);
  if (fs.existsSync(pkg)) {
    const p = JSON.parse(fs.readFileSync(pkg, 'utf8'));
    for (const [day, subs] of Object.entries(p.days || {})) {
      for (const [s, v] of Object.entries(subs)) {
        for (const q of v.quiz || []) seen.set(qKey(q), `${day}/${s} quiz`);
      }
    }
  }
  const dir = path.dirname(file);
  for (const other of fs.readdirSync(dir)) {
    if (other === base || !other.endsWith(`-g${g}.json`)) continue;
    const o = JSON.parse(fs.readFileSync(path.join(dir, other), 'utf8'));
    for (const v of Object.values(o.subjects || {})) {
      for (const q of v.questions || []) seen.set(qKey(q), other);
    }
  }

  const expected = SUBJECTS[g] || [];
  for (const s of expected) if (!d.subjects?.[s]) errors.push(`missing subject ${s}`);
  for (const [s, v] of Object.entries(d.subjects || {})) {
    if (!expected.includes(s)) errors.push(`${s}: not taught in Grade ${g}`);
    if (!v.topic || !String(v.topic).trim()) errors.push(`${s}: missing topic`);
    const qs = v.questions || [];
    for (const t of [1, 2, 3]) {
      const n = qs.filter(q => q.tier === t).length;
      if (n !== PER_TIER) errors.push(`${s}: tier ${t} has ${n} questions (want ${PER_TIER})`);
    }
    let longest = 0;
    const inSubject = new Set();
    qs.forEach((q, i) => {
      const at = `${s} Q${i + 1}`;
      const opts = q.options || [];
      const okCount = g === 2 ? opts.length >= 3 && opts.length <= 4 : opts.length === 4;
      if (!okCount) errors.push(`${at}: ${opts.length} choices`);
      if (opts.filter(o => o === q.correct_answer).length !== 1) errors.push(`${at}: key must match exactly one choice`);
      if (new Set(opts.map(o => String(o).trim())).size !== opts.length) errors.push(`${at}: duplicate choices`);
      if (opts.some(o => !String(o).trim())) errors.push(`${at}: blank choice`);
      if (opts.some(o => BANNED.test(o))) errors.push(`${at}: banned choice pattern`);
      const kl = String(q.correct_answer).length;
      if (opts.every(o => o === q.correct_answer || String(o).length < kl)) longest++;
      const k = qKey(q);
      if (inSubject.has(k)) errors.push(`${at}: same question twice`);
      inSubject.add(k);
      if (seen.has(k)) errors.push(`${at}: already used in ${seen.get(k)}`);
    });
    if (longest > MAX_KEY_LONGEST) errors.push(`${s}: answer is the longest choice in ${longest} of ${qs.length} (max ${MAX_KEY_LONGEST})`);
  }

  const total = Object.values(d.subjects || {}).reduce((n, v) => n + (v.questions || []).length, 0);
  console.log(`${errors.length ? '✖' : '✔'} ${base} — ${total} boss questions, ${errors.length} errors`);
  for (const e of errors) console.log(`  ERROR ${e}`);
  if (errors.length) failed = true;
}
process.exit(failed ? 1 : 0);
