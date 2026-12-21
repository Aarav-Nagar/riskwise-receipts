import fs from 'node:fs';
import * as transformers from '@huggingface/transformers';
import { loadModel } from '../docs/model.js';
import { buildFacts, evidenceSentences } from '../docs/facts.js';
import { checkSentence } from '../docs/checker.js';
import { makePairs } from './pairs.mjs';
transformers.env.cacheDir = './.cache';
const nli = await loadModel({ transformers, threads: 4 });
const trades = Object.fromEntries(JSON.parse(fs.readFileSync('eval/data/trades.json')).map(t => [t.id, t]));
const sets = { generated: JSON.parse(fs.readFileSync('eval/data/labels-test.json')), pairs: makePairs() };
const modes = { full: 'Calculator, rules and model', numbers: 'Number matching only', model: 'Language model only' };
const report = { date: '2026-12-21', sets: {} }; const misses = [];
for (const [set, all] of Object.entries(sets)) {
  const rows = all.filter(x => 'SCU'.includes(x.label));
  report.sets[set] = { claims: all.length, scored: rows.length, excluded: all.reduce((n, x) => 'SCU'.includes(x.label) ? n : { ...n, [x.label]: (n[x.label] ?? 0) + 1 }, {}), wrong: rows.filter(x => x.label === 'C').length, unbacked: rows.filter(x => x.label === 'U').length, good: rows.filter(x => x.label === 'S').length, methods: {} };
  for (const mode of Object.keys(modes)) {
    const n = { caught: 0, missed: 0, falseAlarm: 0, kept: 0 }, by = {};
    for (const x of rows) {
      const f = { ...buildFacts(trades[x.id]), asOf: trades[x.id].asOf };
      const c = await checkSentence(x.claim, f, evidenceSentences(f), nli, mode);
      const flagged = c.verdict !== 'supported', bad = x.label !== 'S';
      const k = bad ? (flagged ? 'caught' : 'missed') : flagged ? 'falseAlarm' : 'kept';
      n[k]++; if (x.kind) { by[x.kind] ??= { caught: 0, missed: 0, falseAlarm: 0, kept: 0 }; by[x.kind][k]++; }
      if (mode === 'full' && (k === 'missed' || k === 'falseAlarm')) misses.push({ set, k, id: x.id, claim: x.claim, label: x.label, verdict: c.verdict, why: c.why });
    }
    const rate = m => ({ ...m, recall: m.caught / (m.caught + m.missed), precision: m.caught / (m.caught + m.falseAlarm || 1), kept_rate: m.kept / (m.kept + m.falseAlarm) });
    report.sets[set].methods[mode] = { name: modes[mode], ...rate(n), ...(Object.keys(by).length ? { by: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, rate(v)])) } : {}) };
  }
}
report.errors = misses;
fs.writeFileSync('eval/results.json', JSON.stringify(report, null, 1) + '\n');
for (const [s, r] of Object.entries(report.sets)) { console.log(s, r.claims, 'claims', r.scored, 'scored', r.good, 'good');
  for (const m of Object.values(r.methods)) { const p = x => (100 * x).toFixed(1); console.log(' ', m.name.padEnd(30), `caught ${m.caught}/${m.caught + m.missed} ${p(m.recall)}% | precision ${p(m.precision)}% | good kept ${m.kept}/${m.kept + m.falseAlarm} ${p(m.kept_rate)}%`);
    if (m.by) for (const [k, b] of Object.entries(m.by)) console.log('      ', k.padEnd(8), `caught ${b.caught}/${b.caught + b.missed} kept ${b.kept}/${b.kept + b.falseAlarm}`); } }
const seen = new Set(); for (const m of misses) { const key = m.claim.replace(/[\d.,]+/g, '#'); if (seen.has(m.k + key)) continue; seen.add(m.k + key); console.log(m.k, m.id, '|', m.claim.slice(0, 170), '|', m.why.slice(0, 110)); }
