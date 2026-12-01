#!/usr/bin/env node
/**
 * scripts/check-weekly-content.mjs
 *
 * Quality gate for weekly quest packages in content/generated-packages/.
 * No dependencies — plain Node 18+.
 *
 * Usage:
 *   node scripts/check-weekly-content.mjs content/generated-packages/week-2027-01-03-g5.json [...more files]
 *   node scripts/check-weekly-content.mjs --from=2027-01-03          # every package on/after this week
 *   node scripts/check-weekly-content.mjs --from=2027-01-03 --names=/path/outside/repo/names.txt
 *
 * Exit code 1 when any ERROR is found. WARNINGs are printed but do not fail.
 *
 * Why these checks exist (measured on the Term 2 packages, Dec 2026):
 *   - the correct choice was the LONGEST option in 56-69% of questions (fair is ~25%),
 *     so kids could guess by length;
 *   - 50-61% of Friday review questions were word-for-word copies of Mon-Thu questions;
 *   - kids averaged 89% correct, many questions were 95%+ correct.
 * The app already shuffles option ORDER (components/QuestModule.tsx), so position is not
 * checked — length and wording are what give an answer away.
 *
 * --names: optional newline-separated list of real names that must never appear in
 * content (kept OUTSIDE the repo; this repo is public).
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const PKG_DIR = path.join(ROOT, 'content', 'generated-packages');

// Mirrors lib/subjectSchedule.ts (Grades 4 and 6 reuse the Grade 5 schedule).
const SCHED_5 = {
  English: 'Monday', Mathematics: 'Monday', Filipino: 'Tuesday', Science: 'Tuesday',
  'Araling Panlipunan': 'Wednesday', 'EPP (ICT)': 'Wednesday',
  MAPEH: 'Thursday', 'EPP (AFA/FCS/IA)': 'Thursday', GMRC: 'Thursday',
};
const SCHED_2 = {
  English: 'Monday', Mathematics: 'Monday', Filipino: 'Tuesday', Science: 'Tuesday',
  Makabansa: 'Wednesday', Computer: 'Wednesday', GMRC: 'Thursday',
};
const SCHEDULES = { 2: SCHED_2, 3: SCHED_2, 4: SCHED_5, 5: SCHED_5, 6: SCHED_5 };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// Mirrors languageRule() in lib/promptBuilder.ts.
const ENGLISH_SUBJECTS = new Set(['English', 'Mathematics', 'Science', 'Computer', 'EPP (ICT)', 'MAPEH']);
const FILIPINO_SUBJECTS = new Set(['Filipino', 'GMRC', 'Makabansa', 'Araling Panlipunan', 'EPP (AFA/FCS/IA)']);

// Filipino function words that never appear in plain English sentences.
// ("at", "na", "si" are left out on purpose: they are also English words or parts of names.)
const FIL_MARKERS = ['ang', 'ng', 'mga', 'ay', 'sa', 'ito', 'iyan', 'iyon', 'hindi', 'kung', 'siya',
  'sila', 'natin', 'namin', 'tayo', 'kami', 'nang', 'ba', 'po', 'niya', 'nila', 'ano', 'sino',
  'saan', 'kailan', 'bakit', 'paano', 'dahil', 'upang', 'para', 'kanyang', 'kaniyang', 'ating'];
const FIL_RE = new RegExp(`\\b(${FIL_MARKERS.join('|')})\\b`, 'i');
const FIL_RE_G = new RegExp(`\\b(${FIL_MARKERS.join('|')})\\b`, 'gi');

const BANNED_OPTIONS = [/all of the above/i, /none of the above/i, /both a and b/i, /lahat ng nabanggit/i, /wala sa nabanggit/i];

const QUIZ_LEN = 12;
const MAX_KEY_LONGEST = 4;            // per 12-question quiz
const MAX_Q_CHARS = { 2: 140, 3: 170, 4: 220, 5: 260, 6: 260 };
const MAX_OPT_CHARS = { 2: 60, 3: 70, 4: 90, 5: 100, 6: 100 };

// ── args ──────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name) => (args.find(a => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=');
const fromWeek = flag('from');
const namesFile = flag('names');
let files = args.filter(a => !a.startsWith('--'));
if (fromWeek) {
  files = files.concat(
    fs.readdirSync(PKG_DIR)
      .filter(f => /^week-\d{4}-\d{2}-\d{2}-g\d\.json$/.test(f) && f.slice(5, 15) >= fromWeek)
      .map(f => path.join(PKG_DIR, f))
  );
}
if (files.length === 0) {
  console.error('No package files given. See the header of this script for usage.');
  process.exit(2);
}
const names = namesFile && fs.existsSync(namesFile)
  ? fs.readFileSync(namesFile, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  : [];

// ── helpers ───────────────────────────────────────────────────────────────────
const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
// Numbers count as words too, so "4 × ? = 20" and "5 × ? = 35" are different questions.
const words = (s) => new Set(norm(s).split(' ').filter(w => w.length > 2 || /\d/.test(w)));
// A question is "the same" only if its wording AND its choices match: a reused stem such as
// "Which number is even?" with new choices is a new question.
const qKey = (q) => `${norm(q.question)} || ${(q.options || []).map(norm).sort().join(' | ')}`;
const qBlob = (q) => `${q.question} ${(q.options || []).join(' ')}`;
function jaccard(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
const stripMd = (s) => String(s).replace(/[#*_`>|-]/g, ' ');

// Earlier questions of the same grade (all OTHER packages) for the repeat check.
const earlierByGrade = {};
function earlierQuestions(grade, selfFile) {
  if (!earlierByGrade[grade]) {
    earlierByGrade[grade] = new Map();
    for (const f of fs.readdirSync(PKG_DIR)) {
      if (!f.endsWith(`-g${grade}.json`)) continue;
      const full = path.join(PKG_DIR, f);
      let pkg;
      try { pkg = JSON.parse(fs.readFileSync(full, 'utf8')); } catch { continue; }
      for (const [day, subs] of Object.entries(pkg.days || {})) {
        for (const [subj, v] of Object.entries(subs || {})) {
          for (const q of v.quiz || []) {
            const k = qKey(q);
            if (!earlierByGrade[grade].has(k)) earlierByGrade[grade].set(k, []);
            earlierByGrade[grade].get(k).push({ file: full, where: `${f} ${day}/${subj}` });
          }
        }
      }
    }
  }
  const m = new Map();
  for (const [k, list] of earlierByGrade[grade]) {
    const others = list.filter(x => path.resolve(x.file) !== path.resolve(selfFile));
    if (others.length) m.set(k, others[0].where);
  }
  return m;
}

// Very small arithmetic re-check: "What is 12 × 4?" / "48 ÷ 6 = ?" style stems.
function arithmeticCheck(question, correct) {
  const m = String(question).replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)\s*([+\-−×x*÷/])\s*(-?\d+(?:\.\d+)?)\s*(?:=\s*\?|=\s*_+|\?)\s*$/);
  if (!m) return null;
  const a = parseFloat(m[1]), b = parseFloat(m[3]);
  const op = m[2];
  let v;
  if (op === '+') v = a + b;
  else if (op === '-' || op === '−') v = a - b;
  else if (op === '×' || op === 'x' || op === '*') v = a * b;
  else if (op === '÷' || op === '/') v = b === 0 ? NaN : a / b;
  // "7 R3" style answers: whole-number quotient with remainder.
  const rem = String(correct).match(/^\s*(\d+)\s*R\s*(\d+)\s*$/i);
  if (rem && (op === '÷' || op === '/')) {
    const q = Math.floor(a / b), r = a - q * b;
    return (q === +rem[1] && r === +rem[2]) ? null : `arithmetic: ${m[0].trim()} should be ${q} R${r}, key says "${correct}"`;
  }
  // Only plain-number keys are re-checked (not "(4 × 25) × 17" style answers).
  if (!/^\s*[₱$]?\s*-?[\d,]+(\.\d+)?\s*$/.test(String(correct))) return null;
  const got = parseFloat(String(correct).replace(/,/g, '').replace(/[^\d.\-]/g, ''));
  if (Number.isNaN(got) || Number.isNaN(v)) return null;
  return Math.abs(got - v) < 1e-9 ? null : `arithmetic: ${m[0].trim()} should be ${v}, key says "${correct}"`;
}

function checkVisualAid(aid) {
  if (aid == null) return null;
  if (aid.type === 'cycle') return Array.isArray(aid.nodes) && aid.nodes.length >= 3 && aid.nodes.length <= 6 ? null : 'cycle needs 3-6 nodes';
  if (aid.type === 'steps') return Array.isArray(aid.steps) && aid.steps.length >= 2 && aid.steps.length <= 6 ? null : 'steps needs 2-6 steps';
  if (aid.type === 'bar-compare') {
    if (!Array.isArray(aid.bars) || aid.bars.length < 2 || aid.bars.length > 3) return 'bar-compare needs 2-3 bars';
    for (const b of aid.bars) if (!(b.totalParts > 0 && b.filledParts >= 0 && b.filledParts <= b.totalParts)) return 'bar-compare bar parts out of range';
    return null;
  }
  return `unknown visual_aid type "${aid.type}"`;
}

// ── main ──────────────────────────────────────────────────────────────────────
let totalErrors = 0, totalWarnings = 0;
const summary = [];

for (const file of [...new Set(files.map(f => path.resolve(f)))]) {
  const errors = [], warns = [];
  const err = (w, m) => errors.push(`${w}: ${m}`);
  const warn = (w, m) => warns.push(`${w}: ${m}`);
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.log(`\n✖ ${path.basename(file)}\n  ERROR: not valid JSON (${e.message})`); totalErrors++; continue; }

  const grade = pkg.grade;
  const sched = SCHEDULES[grade];
  if (!sched) { err('package', `grade ${grade} is not 2-6`); }
  const wk = String(pkg.week_starting_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wk) || new Date(`${wk}T00:00:00Z`).getUTCDay() !== 0) err('package', `week_starting_date "${wk}" must be a Sunday (YYYY-MM-DD)`);
  if (!path.basename(file).includes(`${wk}-g${grade}`)) err('package', `file name does not match week ${wk} / grade ${grade}`);

  const days = pkg.days || {};
  for (const d of Object.keys(days)) if (!DAYS.includes(d)) err('package', `unknown day "${d}"`);

  const subjects = sched ? Object.keys(sched) : [];
  const monThu = [];   // { where, q }
  const friday = [];
  const seenInWeek = new Map();
  const earlier = sched ? earlierQuestions(grade, file) : new Map();
  let keyLongestTotal = 0, qTotal = 0;

  for (const subj of subjects) {
    const homeDay = sched[subj];
    for (const d of DAYS) {
      if (d !== homeDay && d !== 'Friday' && days[d] && days[d][subj]) err(`${d}/${subj}`, `${subj} belongs on ${homeDay}`);
    }
    for (const d of [homeDay, 'Friday']) {
      const entry = days[d] && days[d][subj];
      const where = `${d}/${subj}`;
      if (!entry) { err(where, 'missing'); continue; }
      const md = String(entry.summary_markdown || '');
      if (md.trim().length < (d === 'Friday' ? 40 : 300)) err(where, `lesson note too short (${md.trim().length} chars)`);
      if (/sneak peek/i.test(md)) err(where, 'lesson note has a "Sneak Peek" section');
      if (d !== 'Friday' && !/\*\*[^*]+\*\*/.test(md)) warn(where, 'lesson note has no bold key words');
      const vaErr = checkVisualAid(entry.visual_aid);
      if (vaErr) err(where, `visual_aid: ${vaErr}`);

      const quiz = entry.quiz;
      if (!Array.isArray(quiz)) { err(where, 'quiz is not a list'); continue; }
      if (quiz.length !== QUIZ_LEN) err(where, `quiz has ${quiz.length} questions (needs ${QUIZ_LEN})`);
      let keyLongest = 0;

      quiz.forEach((q, i) => {
        const w = `${where} Q${i + 1}`;
        const opts = Array.isArray(q.options) ? q.options.map(String) : [];
        const key = String(q.correct_answer ?? '');
        const text = String(q.question || '').trim();
        if (!text) err(w, 'empty question');
        const minOpts = grade === 2 ? 3 : 4;
        if (opts.length < minOpts || opts.length > 4) err(w, `has ${opts.length} choices (needs ${minOpts === 3 ? '3-4' : '4'})`);
        if (opts.filter(o => o === key).length !== 1) err(w, `answer key "${key}" is not exactly one of the choices`);
        if (new Set(opts.map(o => o.trim())).size !== opts.length) err(w, 'two choices are the same');
        if (opts.some(o => !o.trim())) err(w, 'blank choice');
        for (const re of BANNED_OPTIONS) if (opts.some(o => re.test(o))) err(w, `choice uses a banned pattern (${re.source})`);
        if (text.length > MAX_Q_CHARS[grade]) warn(w, `question is long for a phone (${text.length} chars)`);
        for (const o of opts) if (o.length > MAX_OPT_CHARS[grade]) warn(w, `choice is long for a phone (${o.length} chars): "${o.slice(0, 40)}…"`);

        // Length give-away
        const others = opts.filter(o => o !== key);
        if (others.length) {
          const maxOther = Math.max(...others.map(o => o.length));
          const avgOther = others.reduce((s, o) => s + o.length, 0) / others.length;
          if (key.length > maxOther) keyLongest++;
          if (key.length >= 12 && key.length > 1.6 * avgOther) warn(w, `answer is much longer than the other choices (${key.length} vs avg ${avgOther.toFixed(0)})`);
        }

        // Language
        if (ENGLISH_SUBJECTS.has(subj)) {
          const blob = [text, ...opts].join(' ');
          const hits = blob.match(FIL_RE_G) || [];
          if (hits.length >= 2) warn(w, `English subject but has Filipino words (${[...new Set(hits.map(h => h.toLowerCase()))].join(', ')})`);
        } else if (FILIPINO_SUBJECTS.has(subj)) {
          if (text.split(/\s+/).length > 5 && !FIL_RE.test(text)) warn(w, 'Filipino subject but the question reads like English');
        }

        // Arithmetic
        if (subj === 'Mathematics') { const a = arithmeticCheck(text, key); if (a) err(w, a); }

        // Names
        for (const n of names) {
          const re = new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
          if (re.test([text, ...opts, md].join(' '))) err(w, 'contains a real name from the --names list');
        }

        // Repeats
        const k = qKey(q);
        if (seenInWeek.has(k)) err(w, `same question as ${seenInWeek.get(k)}`);
        else seenInWeek.set(k, w);
        if (earlier.has(k)) err(w, `already used in ${earlier.get(k)}`);

        (d === 'Friday' ? friday : monThu).push({ w, subj, text: qBlob(q) });
        qTotal++;
      });

      keyLongestTotal += keyLongest;
      if (keyLongest > MAX_KEY_LONGEST) err(where, `answer is the longest choice in ${keyLongest} of ${quiz.length} questions (max ${MAX_KEY_LONGEST})`);
    }
  }
  for (const d of DAYS) for (const subj of Object.keys(days[d] || {})) if (!subjects.includes(subj)) err(`${d}/${subj}`, `"${subj}" is not a Grade ${grade} subject`);

  // Friday must re-test the skill, not copy the question.
  for (const f of friday) {
    let best = 0, bestW = '';
    for (const m of monThu) {
      if (m.subj !== f.subj) continue;
      const s = jaccard(f.text, m.text);
      if (s > best) { best = s; bestW = m.w; }
    }
    if (best >= 0.85) err(f.w, `Friday question is nearly a copy of ${bestW} (${Math.round(best * 100)}% same words)`);
    else if (best >= 0.65) warn(f.w, `Friday question is close to ${bestW} (${Math.round(best * 100)}% same words)`);
  }

  const pct = qTotal ? Math.round(100 * keyLongestTotal / qTotal) : 0;
  summary.push({ file: path.basename(file), qTotal, pct, errors: errors.length, warns: warns.length });
  console.log(`\n${errors.length ? '✖' : '✔'} ${path.basename(file)} — ${qTotal} questions, answer is longest choice in ${pct}% (aim ≤ 33%), ${errors.length} errors, ${warns.length} warnings`);
  for (const e of errors) console.log(`  ERROR ${e}`);
  for (const w of warns) console.log(`  warn  ${w}`);
  totalErrors += errors.length; totalWarnings += warns.length;
}

console.log(`\n${summary.length} file(s): ${totalErrors} errors, ${totalWarnings} warnings`);
process.exit(totalErrors ? 1 : 0);
