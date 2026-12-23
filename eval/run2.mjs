// The second test: sentences about 12 new trades, written and labelled after the checker was frozen.
// Both checkers read the same sentences. Results go to eval/results-2.json.
import fs from 'node:fs';
import * as transformers from '@huggingface/transformers';
import { loadModel } from '../docs/model.js';
import * as second from '../docs/checker.js';
import * as first from './v1/checker.js';
transformers.env.cacheDir = './.cache';
const nli = await loadModel({ transformers, threads: 8 });
const data = JSON.parse(fs.readFileSync('eval/data/test-2.json')), trades = Object.fromEntries(data.trades.map(t => [t.id, t]));
const short = { supported: 'backed', contradicted: 'wrong', unsupported: 'noSource' }, blank = () => ({ backed: 0, noSource: 0, wrong: 0 });
const report = { frozen: data.frozen, versions: {}, errors: [] };
for (const [name, { checkText }] of Object.entries({ first, second })) {
  const sets = report.versions[name] = {};
  for (const x of data.statements) {
    if (!'TF'.includes(x.label)) continue;
    const { claims } = await checkText(trades[x.id], x.sentence, nli), all = claims.map(c => c.verdict);
    const v = all.includes('contradicted') ? 'contradicted' : all.includes('unsupported') || !all.length ? 'unsupported' : 'supported';
    const set = sets[x.set] ??= { true: blank(), false: blank() };
    set[x.label === 'T' ? 'true' : 'false'][short[v]]++;
    if (name === 'second' && v === (x.label === 'T' ? 'contradicted' : 'supported')) report.errors.push({ set: x.set, id: x.id, label: x.label, sentence: x.sentence, verdict: short[v], why: claims.find(c => c.verdict === v)?.why });
  }
  console.log(name, JSON.stringify(sets));
}
fs.writeFileSync('eval/results-2.json', JSON.stringify(report, null, 1) + '\n');
for (const e of report.errors) console.log(e.label, e.verdict, '|', e.sentence, '|', e.why);
