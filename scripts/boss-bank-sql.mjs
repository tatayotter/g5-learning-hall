#!/usr/bin/env node
// Prints SQL that adds boss-bank files to draft_questions as published rows.
// Safe to run twice: a row is skipped when the same grade/week/subject/question
// is already there. Check the files first with scripts/check-boss-bank.mjs.
//
//   node scripts/boss-bank-sql.mjs content/boss-bank/week-2027-01-03-g*.json > boss.sql
import fs from 'node:fs';

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const files = process.argv.slice(2).filter(f => f.endsWith('.json'));
if (!files.length) {
  console.error('usage: node scripts/boss-bank-sql.mjs <boss-bank files>');
  process.exit(2);
}
const rows = [];
for (const file of files) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [subject, v] of Object.entries(d.subjects)) {
    for (const q of v.questions) {
      rows.push(`(${lit(d.week_starting_date)}::date, ${d.grade}, ${lit(subject)}, ${q.tier}, ${lit(v.topic)}, ${lit(q.question)}, ${lit(JSON.stringify(q.options))}::jsonb, ${lit(q.correct_answer)}, ${d.term})`);
    }
  }
}
console.log(`BEGIN;
INSERT INTO draft_questions (week_starting_date, grade, subject, tier, topic, question, options, correct_answer, status, term)
SELECT v.w, v.g, v.s, v.t, v.topic, v.q, v.o, v.a, 'published', v.term
FROM (VALUES
${rows.join(',\n')}
) AS v(w, g, s, t, topic, q, o, a, term)
WHERE NOT EXISTS (
  SELECT 1 FROM draft_questions d
  WHERE d.week_starting_date = v.w AND d.grade = v.g AND d.subject = v.s AND d.question = v.q
);
COMMIT;`);
