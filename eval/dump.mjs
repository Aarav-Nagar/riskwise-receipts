// Print claims for labelling. "--with-verdicts" also shows the checker's answers; use it on dev only.
import fs from 'node:fs';
import { splitClaims, checkText } from '../docs/checker.js';
import { buildFacts } from '../docs/facts.js';
const set = process.argv[2], show = process.argv[3] === '--with-verdicts';
if (show && set !== 'dev') throw Error('Verdicts are hidden for the test set.');
const trades = Object.fromEntries(JSON.parse(fs.readFileSync('eval/data/trades.json')).map(t => [t.id, t]));
let nli;
if (show) { const transformers = await import('@huggingface/transformers'); transformers.env.cacheDir = './.cache'; nli = await (await import('../docs/model.js')).loadModel({ transformers, threads: 3 }); }
for (const x of JSON.parse(fs.readFileSync(`eval/data/explanations-${set}.json`))) {
  const t = trades[x.id], f = buildFacts(t);
  console.log(`\n## ${x.id} ${t.contracts} ${t.side} K${t.strike} prem${t.premium} acct${t.account} lim${t.riskLimit}% exp${t.expiration} | loss${f.maxLoss.toFixed(2)} be${f.breakeven.toFixed(2)} d${f.days} acct%${f.accountPct.toFixed(2)} spot${f.spot} move${f.movePct?.toFixed(2)} iv${f.iv} bid${f.bid} ask${f.ask} oi${f.openInterest} earn${f.earnings}`);
  const claims = show ? (await checkText(t, x.text, nli)).claims : splitClaims(x.text).map(sentence => ({ sentence }));
  claims.forEach((c, i) => console.log(`${i} ${show ? `[${c.verdict.slice(0, 5)}/${c.by}] ` : ''}${c.sentence}${show ? `  <<${c.why.slice(0, 90)}` : ''}`));
}
