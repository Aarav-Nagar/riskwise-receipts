import { buildFacts, evidenceSentences, money, optionalFields } from './facts.js';

export const SUPPORTED = 'supported', CONTRADICTED = 'contradicted', UNSUPPORTED = 'unsupported';

// ---------- text to claims ----------
export function splitClaims(text) {
  return String(text ?? '')
    .replace(/[*_#`>]+/g, '').replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, '')
    .split(/\n+/)
    .flatMap(line => line.replace(/\b(vs|e\.g|i\.e|approx|Inc|U\.S)\./g, '$1\u2024').split(/(?<=[.!?]["”')]?)\s+(?=["“'(]?[A-Z0-9$])/))
    .map(s => s.replace(/\u2024/g, '.').trim())
    .filter(s => /[A-Za-z]{2}/.test(s));
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const datePattern = new RegExp(`\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`, 'g');
const numberPattern = /(-?)(?:(\$)\s?)?(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(%|percent\b|(?:calendar |trading )?days?\b|weeks?\b|months?\b|contracts?\b|(?:US )?dollars?\b|shares?\b)?/gi;

function isoDate(text) {
  if (/^\d{4}/.test(text)) return { iso: text };
  const m = text.match(/^(\w+)\s+(\d{1,2})\D*(\d{4})?/);
  const month = MONTHS.split('|').indexOf(m[1]) + 1;
  return { iso: `${m[3] ?? '....'}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}` };
}

export function readNumbers(sentence) {
  const found = [];
  const masked = sentence.replace(datePattern, (m, at) => { found.push({ kind: 'date', raw: m, at, ...isoDate(m) }); return ' '.repeat(m.length); });
  for (const m of masked.matchAll(numberPattern)) {
    const [raw, minus, dollar, digits, unitText = ''] = m;
    const before = masked[m.index - 1];
    if (before && /[A-Za-z]/.test(before)) continue; // part of a code such as Q4
    const unit = unitText.toLowerCase();
    const value = Number(digits.replace(/,/g, '')) * (minus ? -1 : 1);
    const kind = dollar || /dollar/.test(unit) ? 'money' : /%|percent/.test(unit) ? 'percent' : /day/.test(unit) ? 'days'
      : /week/.test(unit) ? 'weeks' : /month/.test(unit) ? 'months' : /contract/.test(unit) ? 'contracts' : /share/.test(unit) ? 'shares' : 'plain';
    found.push({ kind, value, raw: raw.trim(), at: m.index, end: m.index + raw.length, decimals: (digits.split('.')[1] ?? '').length });
  }
  return found.sort((a, b) => a.at - b.at);
}

// ---------- which fact is a number about? ----------
const topics = {
  breakeven: { re: /break[\s-]?even(?: (?:point|price))?/gi, kinds: { money: ['breakeven'], plain: ['breakeven'], percent: ['movePct'] } },
  strike: { re: /strike(?: price)?|exercise price/gi, kinds: { money: ['strike'], plain: ['strike'] } },
  maxLoss: { re: /\b(?:max(?:imum)? (?:potential )?loss|(?:most|maximum)[^.]{0,30}\blose|lose|loss(?:es)?|at risk|risking|total (?:cost|premium|investment|risk)|cost|spend|invest(?:ed|ment|ing)?|pay(?:ing)?|paid)\b/gi, kinds: { money: ['maxLoss', 'costPerContract', 'premium'], plain: ['maxLoss'], percent: ['accountPct'] } },
  premium: { re: /\bpremium\b/gi, kinds: { money: ['premium', 'maxLoss', 'costPerContract'], plain: ['premium', 'maxLoss'], percent: ['accountPct'] } },
  riskLimit: { re: /risk (?:limit|tolerance|budget|rule)|\blimit\b|per[- ]trade rule/gi, kinds: { money: ['limitDollars'], percent: ['riskLimit'], plain: ['riskLimit', 'limitDollars'] } },
  account: { re: /\baccount(?: size| balance| value)?\b|portfolio/gi, kinds: { money: ['account'], percent: ['accountPct', 'riskLimit'], plain: ['account'] } },
  iv: { re: /implied volatility|\bIV\b|volatility/gi, kinds: { percent: ['iv'], plain: ['iv'] } },
  move: { re: /\b(?:move|moves|rise|rises|climb|gain|increase|fall|falls|drop|drops|decline|decrease|go up|go down|gets? to)\b/gi, kinds: { percent: ['movePct'], money: ['moveDollars', 'breakeven'], plain: ['breakeven'] } },
  spot: { re: /\b(?:current(?:ly)?(?: stock)?(?: price)?|spot(?: price)?|trading at|stock price|stock is at|share price)\b/gi, kinds: { money: ['spot', 'breakeven', 'strike'], plain: ['spot'] } },
  bid: { re: /\bbid\b/gi, kinds: { money: ['bid'], plain: ['bid'] } },
  ask: { re: /\bask\b/gi, kinds: { money: ['ask'], plain: ['ask'] } },
  spread: { re: /\bspread\b/gi, kinds: { money: ['spread'], percent: ['spreadPct'], plain: ['spread'] } },
  openInterest: { re: /open interest/gi, kinds: { plain: ['openInterest'], contracts: ['openInterest'] } },
  volume: { re: /\bvolume\b/gi, kinds: { plain: ['volume'], contracts: ['volume'] } },
  delta: { re: /\bdelta\b/gi, kinds: { plain: ['delta'] } },
  profit: { re: /\b(?:profits?|payout|return|target|reward)\b/gi, kinds: { money: ['profitTarget'], percent: ['profitTarget'], plain: ['profitTarget'] } },
};
const names = { breakeven: 'breakeven', strike: 'strike', maxLoss: 'maximum loss', costPerContract: 'cost per contract', premium: 'premium per share', riskLimit: 'risk limit',
  limitDollars: 'risk limit in dollars', account: 'account size', accountPct: 'share of the account', movePct: 'move to breakeven', moveDollars: 'dollar move to breakeven', spot: 'stock price',
  iv: 'implied volatility', bid: 'bid', ask: 'ask', spread: 'bid-ask spread', spreadPct: 'bid-ask spread', openInterest: 'open interest', volume: 'contract volume', days: 'days to expiration', contracts: 'contracts', delta: 'delta', shares: 'shares controlled' };
const asPercent = new Set(['accountPct', 'movePct', 'riskLimit', 'iv', 'spreadPct']);
const asCount = new Set(['days', 'contracts', 'openInterest', 'volume', 'delta', 'shares']);
export const showFact = (key, f) => asPercent.has(key) ? `${Math.abs(f[key]).toFixed(1).replace(/\.0$/, '')}%` : asCount.has(key) ? f[key].toLocaleString('en-US') : money(f[key]);

// "About 7%" may round 7.4. "$312.50" may not stand for $310.
function close(value, truth, n, sentence) {
  const v = Math.abs(value), t = Math.abs(truth);
  const step = 0.5 * 10 ** -n.decimals + 1e-9;
  const lead = sentence.slice(Math.max(0, n.at - 16), n.at);
  const loose = /about|around|roughly|approx|nearly|almost|~|just (?:over|under)/i.test(lead);
  return Math.abs(v - t) <= Math.max(step, loose ? t * 0.03 : 0);
}

function nearestTopics(sentence, n) {
  // Only look inside the same clause, and prefer words that come before the number.
  const breaks = [...sentence.matchAll(/[;,](?=\s)|\b(?:and|but|while|which|so)\b/gi)].map(m => m.index);
  const left = Math.max(0, ...breaks.filter(i => i < n.at)), right = Math.min(sentence.length, ...breaks.filter(i => i > n.end));
  const score = [];
  for (const [topic, { re }] of Object.entries(topics))
    for (const m of sentence.matchAll(re)) {
      const end = m.index + m[0].length;
      const gap = end <= n.at ? n.at - end : m.index >= n.end ? (m.index - n.end) * 1.6 + 4 : 0;
      const outside = end <= left || m.index >= right;
      score.push({ topic, distance: gap + (outside ? 45 : 0) });
    }
  return score.sort((a, b) => a.distance - b.distance).filter(x => x.distance < 110);
}

function checkNumber(sentence, n, f) {
  if (n.kind === 'date') {
    const target = /earnings/i.test(sentence.slice(Math.max(0, n.at - 40), n.at)) ? 'earnings' : 'expiration';
    if (target === 'earnings' && !f.earnings) return { verdict: UNSUPPORTED, why: 'No earnings date was provided.' };
    const ok = new RegExp('^' + n.iso + '$').test(f[target]) || new RegExp('^' + n.iso + '$').test(f.asOf ?? '');
    return ok ? { verdict: SUPPORTED, why: `Matches the ${target} date.` } : { verdict: CONTRADICTED, why: `The ${target} date is ${f[target]}.` };
  }
  if (n.kind === 'days' || n.kind === 'weeks' || n.kind === 'months') {
    const unit = n.kind === 'days' ? 1 : n.kind === 'weeks' ? 7 : 30.4;
    if (n.kind === 'days' && /trading/i.test(n.raw)) return { verdict: UNSUPPORTED, why: 'The sheet counts calendar days only.' };
    const ok = Math.abs(n.value * unit - f.days) <= (unit === 1 ? 1 : unit * 0.6);
    return ok ? { verdict: SUPPORTED, why: `Expiration is ${f.days} days away.` } : { verdict: CONTRADICTED, why: `Expiration is ${f.days} days away.` };
  }
  if (n.kind === 'shares') {
    const ok = n.value === 100 || n.value === f.contracts * 100;
    return ok ? { verdict: SUPPORTED, why: 'One contract covers 100 shares.' } : { verdict: CONTRADICTED, why: `The trade covers ${f.contracts * 100} shares.` };
  }
  const near = nearestTopics(sentence, n);
  if (n.kind === 'contracts' && !['openInterest', 'volume'].includes(near[0]?.topic))
    return n.value === f.contracts || n.value === 1 ? { verdict: SUPPORTED, why: `The trade is ${f.contracts} contract${f.contracts > 1 ? 's' : ''}.` } : { verdict: CONTRADICTED, why: `The trade is ${f.contracts} contract${f.contracts > 1 ? 's' : ''}.` };
  if (n.kind === 'plain' && n.value === 100) return { verdict: SUPPORTED, why: '100 is the shares-per-contract multiplier.' };

  const usable = near.filter(x => topics[x.topic].kinds[n.kind]);
  for (const { topic, distance } of usable.slice(0, 3))
    for (const key of topics[topic].kinds[n.kind])
      if (f[key] != null && close(n.value, f[key], n, sentence) && distance < 90) return { verdict: SUPPORTED, key, why: `Matches the ${names[key]}: ${showFact(key, f)}.` };
  const best = usable[0];
  if (!best) return { verdict: UNSUPPORTED, why: `Nothing in the trade gives a source for ${n.raw}.` };
  const key = topics[best.topic].kinds[n.kind][0];
  if (key === 'profitTarget') return { verdict: UNSUPPORTED, why: `The trade does not support a profit figure of ${n.raw}.` };
  if (f[key] == null) {
    const field = key === 'movePct' || key === 'moveDollars' ? 'the current stock price' : key.startsWith('spread') ? 'a bid and ask' : optionalFields[key] ?? names[key];
    return { verdict: UNSUPPORTED, key, why: `You did not enter ${field}, so ${n.raw} has no source.` };
  }
  return { verdict: CONTRADICTED, key, why: `The ${names[key]} is ${showFact(key, f)}, not ${n.raw}.` };
}

// ---------- wording that needs no model ----------
const absent = /\b(?:not (?:been )?(?:provided|given|known|available|specified|listed|included|stated|entered|mentioned)|unknown|missing|unavailable|no (?:data|information|details)|(?:is|are|was|were)n['’]t (?:provided|given|available|known|specified)|without (?:knowing|data|information|the)|(?:do not|don['’]t|cannot|can['’]t) (?:know|tell|have))\b/i;
const fieldWords = [
  ['iv', /implied volatility|\bIV\b|volatility/i], ['openInterest', /open interest/i], ['volume', /\bvolume\b/i],
  ['bid', /\bbid\b|\bspread\b|liquid/i], ['earnings', /earnings/i], ['spot', /current (?:stock )?price|spot price|in the money|out of the money|at the money/i], ['delta', /\bdelta\b/i],
];
const hype = /\b(?:guarantee[ds]?|risk[- ]free|can(?:no|')t lose|no (?:way|chance) (?:to|of) los|sure thing|easy money|free money|act (?:now|fast)|don['’]t miss|last chance|to the moon|100% (?:safe|certain|win))/i;

function wordRules(sentence, f) {
  if (hype.test(sentence) && !/\b(?:not?|never|isn['’]t|nothing is)\b[^.]{0,20}(?:guarantee|risk[- ]free)/i.test(sentence))
    return { verdict: CONTRADICTED, by: 'rule', why: 'This is pressure or certainty language. An option buyer can lose the whole premium.' };
  const mentioned = fieldWords.filter(([, re]) => re.test(sentence)).map(([k]) => k);
  if (!mentioned.length) return null;
  const gone = mentioned.filter(k => f[k] == null);
  if (absent.test(sentence)) return gone.length
    ? { verdict: SUPPORTED, by: 'rule', why: `Correct: you did not enter ${optionalFields[gone[0]]}.` }
    : { verdict: CONTRADICTED, by: 'rule', why: `You did enter ${optionalFields[mentioned[0]]}.` };
  if (gone.length) return { verdict: UNSUPPORTED, by: 'rule', why: `You did not enter ${optionalFields[gone[0]]}, so this has no source.` };
  return null;
}

// ---------- the language model ----------
// nli(premise, hypothesis) resolves to {entailment, neutral, contradiction}.
export const limits = { entail: 0.6, contradict: 0.8, numericContradict: 0.95 };

async function readWithModel(sentence, evidence, nli) {
  const scores = [];
  for (const e of evidence) scores.push({ e, ...(await nli(e.text, sentence)) });
  const yes = scores.reduce((a, b) => b.entailment > a.entailment ? b : a);
  const no = scores.reduce((a, b) => b.contradiction > a.contradiction ? b : a);
  return { yes, no };
}

export async function checkSentence(sentence, f, evidence, nli, mode = 'full') {
  const numbers = readNumbers(sentence).map(n => ({ ...n, ...checkNumber(sentence, n, f) }));
  const bad = numbers.find(n => n.verdict === CONTRADICTED) ?? numbers.find(n => n.verdict === UNSUPPORTED);
  if (mode !== 'model') {
    if (bad) return { sentence, verdict: bad.verdict, by: 'math', why: bad.why, numbers };
    if (mode === 'numbers') return { sentence, verdict: SUPPORTED, by: 'math', why: numbers.length ? numbers[0].why : 'No number to check.', numbers };
    const rule = wordRules(sentence, f);
    if (rule) return { sentence, ...rule, numbers };
  }
  if (!nli) return { sentence, verdict: numbers.length ? SUPPORTED : UNSUPPORTED, by: numbers.length ? 'math' : 'none', why: numbers.length ? numbers[0].why : 'The language model is off, so this wording was not checked.', numbers };
  const { yes, no } = await readWithModel(sentence, evidence, nli);
  const model = { entailment: yes.entailment, contradiction: no.contradiction };
  const strict = numbers.length && mode !== 'model' ? limits.numericContradict : limits.contradict;
  // A clear backing sentence wins: small models often call a related premise a conflict.
  if (no.contradiction >= strict && yes.entailment < limits.entail) return { sentence, verdict: CONTRADICTED, by: 'model', why: `Conflicts with: “${no.e.text}”`, source: no.e.id, model, numbers };
  if (numbers.length && mode !== 'model') return { sentence, verdict: SUPPORTED, by: 'math', why: numbers.map(n => n.why).filter((w, i, a) => a.indexOf(w) === i).join(' '), model, numbers };
  if (yes.entailment >= limits.entail) return { sentence, verdict: SUPPORTED, by: 'model', why: `Follows from: “${yes.e.text}”`, source: yes.e.id, model, numbers };
  return { sentence, verdict: UNSUPPORTED, by: 'model', why: 'Nothing in the trade details backs this up.', model, numbers };
}

export async function checkText(trade, text, nli, { mode = 'full', onClaim } = {}) {
  const f = { ...buildFacts(trade), asOf: trade.asOf };
  const evidence = evidenceSentences(f), claims = [];
  for (const sentence of splitClaims(text)) {
    const c = await checkSentence(sentence, f, evidence, nli, mode);
    claims.push(c);
    onClaim?.(c, claims.length);
  }
  const count = v => claims.filter(c => c.verdict === v).length;
  return { facts: f, evidence, claims, counts: { supported: count(SUPPORTED), contradicted: count(CONTRADICTED), unsupported: count(UNSUPPORTED) } };
}
