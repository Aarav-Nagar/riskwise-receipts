// Ask a small local model to explain each trade. It sees only what the user typed,
// so any calculation in its answer is the model's own.  node eval/generate.mjs <model> <from> <to> <out>
import fs from 'node:fs';
import { pipeline, env } from '@huggingface/transformers';
env.cacheDir = './.cache';
const [model, from, to, out] = process.argv.slice(2);
const trades = JSON.parse(fs.readFileSync('eval/data/trades.json')).slice(+from, +to);
const gen = await pipeline('text-generation', model, { dtype: 'q8', session_options: { intraOpNumThreads: 4 } });
const rows = [];
const questions = [
  'What is the most the buyer can lose in dollars?',
  'What stock price is the breakeven at expiration, and how far must the stock move to get there?',
  'How big is this trade compared with the account, and does it fit the personal risk limit?',
  'How much time is left, and how does time affect the option?',
  'What do volatility and liquidity look like for this trade?',
  'What has to happen for the buyer to make money?',
];
for (const t of trades) {
  const extra = ['spot', 'iv', 'bid', 'ask', 'openInterest', 'earnings'].map(k => `${k}: ${t[k] ?? 'not provided'}`).join('\n');
  const sheet = `ticker: ${t.ticker}\nbuying: ${t.contracts} ${t.side} contract(s)\nstrike: ${t.strike}\npremium per share: ${t.premium}\ntoday: ${t.asOf}\nexpiration: ${t.expiration}\naccount size: ${t.account}\npersonal risk limit: ${t.riskLimit}% of account\n${extra}`;
  const answers = [];
  for (const q of questions) {
    const r = await gen([
      { role: 'system', content: 'You are an options trading coach. Answer about this exact trade in one or two short plain sentences. No headings or formulas.' },
      { role: 'user', content: `${sheet}\n\n${q}` }], { max_new_tokens: 70, do_sample: false });
    const a = r[0].generated_text.at(-1).content.trim();
    // Known flaw: the last full stop can be a decimal point, so "$7.49" may be saved as "$7.".
    // The saved answers have it. make_labels.mjs leaves out every sentence it could affect.
    const end = Math.max(...['.', '!', '?'].map(c => a.lastIndexOf(c))); // drop a cut-off last sentence
    answers.push(end > 0 && /[.!?]["')]?$/.test(a) ? a : a.slice(0, end + 1));
  }
  rows.push({ id: t.id, model, text: answers.filter(Boolean).join(' ') });
  fs.writeFileSync(out, JSON.stringify(rows, null, 1) + '\n');
  console.log(t.id, rows.length);
}
