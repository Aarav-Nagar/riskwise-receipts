// Unseen post-freeze evaluation on test-3.json (9 trades, 3 local open-weight models, audited ground truth).
import fs from 'node:fs';
import * as transformers from '@huggingface/transformers';
import { loadModel } from '../docs/model.js';
import * as frozen from '../docs/checker.js';

transformers.env.cacheDir = './.cache';
const nli = await loadModel({ transformers, threads: 8 });
const data = JSON.parse(fs.readFileSync('eval/data/test-3.json', 'utf8'));
const trades = Object.fromEntries(data.trades.map(t => [t.id, t]));
const short = { supported: 'backed', contradicted: 'wrong', unsupported: 'noSource' };
const blank = () => ({ backed: 0, noSource: 0, wrong: 0 });
const totals = { true: blank(), false: blank() };
const sets = {};
const errors = [];

for (const x of data.statements) {
  if (!'TF'.includes(x.label)) continue;
  const { claims } = await frozen.checkText(trades[x.id], x.sentence, nli);
  const all = claims.map(c => c.verdict);
  const v = all.includes('contradicted') ? 'contradicted' : all.includes('unsupported') || !all.length ? 'unsupported' : 'supported';
  const bucket = x.label === 'T' ? 'true' : 'false';
  totals[bucket][short[v]]++;
  sets[x.set] ??= { true: blank(), false: blank() };
  sets[x.set][bucket][short[v]]++;
  if (v === (x.label === 'T' ? 'contradicted' : 'supported')) {
    errors.push({ set: x.set, id: x.id, label: x.label, sentence: x.sentence, verdict: short[v], why: claims.find(c => c.verdict === v)?.why });
  }
}

const report = { frozen: data.frozen, scoredCount: totals.true.backed + totals.true.noSource + totals.true.wrong + totals.false.backed + totals.false.noSource + totals.false.wrong, totals, sets, errors };
fs.writeFileSync('eval/results-3.json', JSON.stringify(report, null, 1) + '\n');
console.log('TEST-3 TOTALS:', JSON.stringify(totals));
console.log('BY MODEL:', JSON.stringify(sets));
for (const e of errors) console.log('ERR:', e.label, '->', e.verdict, '|', e.id, '|', e.sentence, '|', e.why);
