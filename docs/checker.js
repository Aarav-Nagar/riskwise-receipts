import { buildFacts, everyOne, evidenceSentences, money, optionalFields } from './facts.js';
import { plain, readClaims, readNumbers, splitClaims } from './read.js';
import { checkRow, checkScene, CONTRADICTED, SUPPORTED, UNSUPPORTED } from './payoff.js';
export { CONTRADICTED, readNumbers, splitClaims, SUPPORTED, UNSUPPORTED };

// ---------- which figure is a number about? ----------
const topics = {
  breakeven: { re: /break[\s-]?even(?:[\s-]+(?:point|price|level))?/gi, keys: { money: ['breakeven'], plain: ['breakeven'], percent: ['movePct'] } },
  strike: { re: /strike(?: price)?|exercise price/gi, keys: { money: ['strike'], plain: ['strike'] } },
  riskLimit: { re: /(?:risk|loss|per[- ]trade|position|personal) (?:limit|tolerance|budget|rule|cap|ceiling)|caps? (?:the |your |my )?risk|\blimit\b|\bcap\b|\bceiling\b|\brule\b/gi, keys: { money: ['limitDollars'], percent: ['riskLimit'], plain: ['riskLimit', 'limitDollars'] } },
  maxLoss: { re: /\b(?:(?:max(?:imum)?|most|total) (?:possible |potential )?(?:loss|risk)|(?:most|maximum)[^.]{0,30}\blose|lose|loss(?:es)?|at risk|risk(?:ing|s)?|downside)\b/gi, keys: { money: ['maxLoss', 'costPerContract', 'premium'], plain: ['maxLoss'], percent: ['accountPct'] } },
  cost: { re: /\b(?:(?:total|full|entire|whole) (?:cost|premium|investment|outlay|price|bill)|bill|costs?|spend(?:ing)?|invest(?:ed|ment|ing)?|pay(?:ing|s)?|paid|outlay|price tag|sets? you back)\b/gi, keys: { money: ['maxLoss', 'costPerContract', 'premium'], plain: ['maxLoss', 'premium'], percent: ['accountPct'] } },
  premium: { re: /\bpremium\b/gi, keys: { money: ['premium', 'maxLoss', 'costPerContract'], plain: ['premium', 'maxLoss'], percent: ['accountPct'] } },
  account: { re: /\baccount(?: size| balance| value)?\b|portfolio/gi, keys: { money: ['account'], percent: ['accountPct', 'riskLimit'], plain: ['account'] } },
  iv: { re: /implied volatility|\bIV\b|volatility/gi, keys: { percent: ['iv'], plain: ['iv'] } },
  move: { re: /\b(?:moves?|rises?|climbs?|gains?|increases?|falls?|drops?|declines?|decreases?|go(?:es)? up|go(?:es)? down|jumps?|loses?|slips?|dips?|slides?|sinks?|tumbles?|eases?|edges? (?:up|down)|rall(?:y|ies)|advances?)\b/gi, keys: { percent: ['movePct', 'strikeGapPct'], money: ['moveDollars', 'strikeGap'] } },
  spot: { re: /\b(?:current (?:stock |share |market )?price|currently(?: trading)?(?: at)?|spot(?: price)?|trades at|trading at|stock price|stock is(?: currently| now)?(?: at)?|share price|today's (?:stock |share )?price)\b/gi, keys: { money: ['spot'], plain: ['spot'] } },
  bid: { re: /\bbid\b/gi, keys: { money: ['bid'], plain: ['bid'] } },
  ask: { re: /\bask\b/gi, keys: { money: ['ask'], plain: ['ask'] } },
  spread: { re: /\bspread\b/gi, keys: { money: ['spread'], percent: ['spreadPct'], plain: ['spread'] } },
  openInterest: { re: /open interest/gi, keys: { plain: ['openInterest'], contracts: ['openInterest'], shares: ['openInterest'] } },
  volume: { re: /\bvolume\b/gi, keys: { plain: ['volume'], contracts: ['volume'] } },
  delta: { re: /\bdelta\b/gi, keys: { plain: ['delta'] } },
  profit: { re: /\b(?:profits?|payout|target|reward|upside|gains?)\b/gi, keys: { money: ['maxProfit', 'profitTarget'], percent: ['profitTarget'], plain: ['profitTarget'] } },
};
const names = { breakeven: 'breakeven', strike: 'strike', maxLoss: 'maximum loss', costPerContract: 'cost per contract', premium: 'premium per share', riskLimit: 'risk limit',
  limitDollars: 'risk limit in dollars', account: 'account size', accountPct: 'share of the account', movePct: 'move to breakeven', moveDollars: 'dollar move to breakeven', spot: 'stock price',
  iv: 'implied volatility', bid: 'bid', ask: 'ask', spread: 'bid-ask spread', spreadPct: 'bid-ask spread', openInterest: 'open interest', volume: 'contract volume', days: 'days to expiration', contracts: 'contracts', delta: 'delta', shares: 'shares controlled',
  overBy: 'gap between the trade and your limit', strikeGap: 'gap between the stock price and the strike', strikeGapPct: 'gap between the stock price and the strike', intrinsic: 'value the option already has, per share', timeValue: 'time value, per share',
  maxProfit: 'most this put can make', fitPremium: 'highest premium that fits your limit' };
const asPercent = new Set(['accountPct', 'movePct', 'riskLimit', 'iv', 'spreadPct', 'strikeGapPct']);
const asCount = new Set(['days', 'contracts', 'openInterest', 'volume', 'delta', 'shares']);
export const showFact = (key, f) => asPercent.has(key) ? `${Math.abs(f[key]).toFixed(1).replace(/\.0$/, '')}%` : asCount.has(key) ? f[key].toLocaleString('en-US') : money(Math.abs(f[key]));

// "About 7%" may round 7.4. "$312.50" may not stand for $310.
function close(value, truth, n, sentence) {
  const v = Math.abs(value), t = Math.abs(truth);
  const step = 0.5 * 10 ** -n.decimals + 1e-9;
  const lead = sentence.slice(Math.max(0, n.at - 16), n.at), room = Math.max(step * 2, v * 0.1);
  if (/\b(?:over|more than|above|at least|upwards of)\s+$/i.test(lead) && t >= v && t - v < room) return true; // "over 14%" is true of 14.9
  if (/\b(?:under|less than|below|nearly|almost|close to)\s+$/i.test(lead) && t <= v && v - t < room) return true;
  const loose = /about|around|roughly|approx|nearly|almost|~|≈|just (?:over|under)/i.test(lead);
  // "$9" is not a fair rounding of $9.33, but "$108" is of $108.20.
  const rounding = n.kind !== 'percent' && n.decimals === 0 ? Math.min(step, t * 0.0025) : step;
  return Math.abs(v - t) <= Math.max(rounding, 1e-9, loose ? t * 0.03 : 0);
}

// Words that can stand between a label and its figure: "your breakeven would be about $108.20".
const GLUE = /^(?:[\s:=,(~≈$-]|\b(?:is|was|are|were|be|been|would|will|should|could|can|of|at|for|to|the|your|a|an|this|that|it|its|about|around|roughly|approximately|exactly|only|just|nearly|almost|full|entire|whole|total|comes?|sits?|set|equals?|as|currently|now|today|trading|price|point|level|limited|capped|which|means|here|still|by|up|out|much|little|on|you|entered|worth|size|balance|value|amount|in|stands?|strictly|both|contracts?|together|combined|low|high|very|quite|pretty|moderate|elevated|last|final|day|expiration|expiry|then|right|actually|really|equal|figure|comes out|works out|go(?:es)?|going|trade|position|deal|these|those|calls?|puts?|options?|allows?|lets|caps?|means|gives?)\b)*$/i;
const GLUE_AFTER = /^(?:[\s()-]|\b(?:is|the|your|a|an|in|of|total|max(?:imum)?|just|to|or more|per share|per contract|each|call|put|personal|own|in order|for|possible)\b)*$/i;

// "breakeven is $108.20" and "a $3.20 premium" say outright what the figure is. "account, which means $500" does not.
const FIRM = /^(?:(?!,|\bthis\b(?! (?:trade|put|call|option|position|contract|one|deal)\b)|\b(?:which|that|it|means?|allows?|lets|gives?|caps?|sits?|going|goes?|then|in)\b).)*$/i, FIRM_AFTER = /^\s*(?:\(|-|(?:is|was) (?:the|your)\s*|total |max(?:imum)? |call |put |per[- ]share |your )*$/i;
/** The figure a sentence says this number is, with nothing but small words in between. */
function directTopic(text, n) {
  let best = null;
  const cleanGap = s => s.replace(/\b(?:on|by|at|through|until)?\s*(?:\d{4}-\d{2}-\d{2}|(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\b/gi, ' ');
  for (const [topic, { re, keys }] of Object.entries(topics)) {
    if (!keys[n.kind]) continue;
    for (const m of text.matchAll(re)) {
      const lead = text.slice(0, m.index);
      if (topic === 'spot' && /(?:break-?even|strike)[^.;,]{0,20}$/i.test(lead)) continue; // "your breakeven is a stock price of $108.20"
      if (m.index < n.at && /\$?\d[\d,.]*(?:%| percent)?\s*(?:per[- ]share |total |call |put )*$/i.test(lead)) continue; // "your $1,500 account" already has its figure
      if (m.index < n.at && (/\b(?:plus|minus|times|less|added to)\b[^.;,]{0,20}$/i.test(lead) || topic === 'account' && n.kind === 'money' && /(?:%|percent) of (?:the |your |my |an? )*$/i.test(lead))) continue; // "5% of the account, which is $500"
      const end = m.index + m[0].length;
      const gap = end <= n.at ? (GLUE.test(cleanGap(text.slice(end, n.at))) ? n.at - end : null)
        : m.index >= n.end ? (GLUE_AFTER.test(cleanGap(text.slice(n.end, m.index))) && !(topic === 'cost' && !/cost|premium|invest|outlay|price/i.test(m[0])) && topic !== 'move' ? (m.index - n.end) * 2 + 4 : null) : null;
      if (topic === 'riskLimit' && n.kind === 'money' && /\bby\s*$/i.test(text.slice(end, n.at))) continue;
      if (gap != null && (!best || gap < best.gap)) best = { topic, gap, firm: end <= n.at ? FIRM.test(cleanGap(text.slice(end, n.at))) : FIRM_AFTER.test(cleanGap(text.slice(n.end, m.index))) && !/\b(?:allows?|lets|permits?|up to|at most|no more than|cap\w*|limit\w*)\b[^.;,\d]{0,14}$/i.test(text.slice(0, n.at)) };
    }
  }
  return best;
}

const COUNT = { one: 1, a: 1, single: 1, each: 1, per: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6 };
/** How many contracts the sentence talks about, when it names a number other than the whole trade. */
export function countsIn(text, f) {
  const out = new Set();
  if (/\b(?:single|one)\s+(?:one )?of (?:these|the|your|those) contracts\b/i.test(plain(text))) out.add(1);
  for (const m of plain(text).matchAll(/\b(\d+|one|a|a single|single|each|per|two|both|three|four|five|six)\s+(?:[A-Z]{2,6}\s+)?(?:call |put )?contracts?\b/gi)) out.add(Number(m[1]) || COUNT[m[1].toLowerCase().replace(/^a single$/, 'single')]);
  for (const m of plain(text).matchAll(/\b(one|single|each|per|two|both|three|four|five|six)\s+(?:[A-Z]{1,6}\s+)?(?:calls?|puts?|options?)\b/g)) out.add(COUNT[m[1]]);
  return [...out].filter(k => k > 0 && k <= Math.max(20, f.contracts));
}
const aboutLimit = /\b(?:rule|limit|cap|max(?:imum)?|at most|no more than|allow\w*|tolerance|budget|within|threshold)\b/i;
const HYPO = /\b(?:could|would|instead|if you|only if|to (?:stay|fit|keep|get)|cut|reduce|reducing|drop(?:ping)? to|smaller|fewer|even|consider|try|just (?:one|1|two|2))\b/i;

// Less common figures only count when the sentence is about them. Otherwise a wrong number could match one by luck.
const cues = {
  fitPremium: /\b(?:fit|stay|within|under|afford|allow\w*|or less|or lower|at most|premium|per share)\b/i, intrinsic: /\bintrinsic|\balready\b|in[\s-]the[\s-]money|\bvalue\b|\babove\b|\bbelow\b/i, timeValue: /\btime\b|\bextrinsic\b/i,
  intrinsicTotal: /\bintrinsic|\bvalue\b/i, timeTotal: /\btime\b|\bextrinsic\b/i,
  exercise: /\bexercis\w*|\b(?:buy|sell|purchase)\b[^.;]{0,30}\bshares\b|\brequire/i, stockWorth: /\bshares\b|\bstock\b|\bworth of\b|\bcontrol/i,
  overBy: /\b(?:over|more|above|exceed\w*|past|beyond|by|extra|gap|too)\b/i, strikeGap: /\bstrike\b|\baway\b|\bbelow\b|\babove\b|\bfrom\b|\bmove|\brise|\bfall|\bclimb|\bdrop|\bmoney\b/i, strikeGapPct: /\bstrike\b|\baway\b|\bbelow\b|\babove\b|\bfrom\b|\bmove|\brise|\bfall|\bclimb|\bdrop|\bmoney\b/i,
};
// Words that show a sentence is talking about a figure at all.
const limitWords = /\b(?:rule|limit|cap\w*|max(?:imum)?|allow\w*|accept|tolerance|budget|at most|no more than|you said|comfort\w*)\b/i;
const mentions = {
  maxLoss: /\b(?:los\w+|risk\w*|cost\w*|pay\w*|paid|premium|spen[dt]\w*|put (?:in|up)|invest\w*|total)\b/i, premium: /\b(?:premium|share|price|cost\w*|pay\w*|paid)\b/i, costPerContract: /\b(?:contracts?|each)\b/i, costOf: /\b(?:contracts?|calls?|puts?|cost\w*)\b/i,
  strike: /\bstrike\b|\bright to\b/i, breakeven: /\bbreak-?even\b|\bprofit|\bmake money\b|\bahead\b/i, spot: /\b(?:stock|share|trading|current\w*|now|today)\b/i, account: /\b(?:account|portfolio|balance)\b/i,
  limitDollars: limitWords, riskLimit: limitWords, fitPremium: limitWords, overBy: limitWords, accountPct: /\b(?:account|portfolio|balance)\b/i, movePct: /\bbreak-?even\b|\brise|\bfall|\bclimb|\bdrop|\bmove|\bprofit/i, moveDollars: /\bbreak-?even\b|\brise|\bfall|\bclimb|\bdrop|\bmove|\bprofit/i,
  strikeGap: /\bstrike\b/i, strikeGapPct: /\bstrike\b/i, intrinsic: /\bintrinsic\b|\balready\b/i, timeValue: /\btime\b/i, intrinsicTotal: /\bintrinsic\b/i, timeTotal: /\btime\b/i, exercise: /\bshares\b/i, stockWorth: /\bshares\b/i, maxProfit: /\b(?:profit|make|gain)\b/i, bid: /\bbid\b/i, ask: /\bask\b/i, spread: /\bspread\b/i, spreadPct: /\bspread\b/i, iv: /volatility|\bIV\b/i,
};
/** Every figure the trade gives a source for, as { key, value, kind }. */
function sources(f, counts, kind) {
  const list = keys => keys.filter(k => f[k] != null).map(key => ({ key, value: f[key] }));
  const cost = f.premium * 100;
  if (kind === 'percent') return [...list(['accountPct', 'movePct', 'riskLimit', 'strikeGapPct', 'iv', 'spreadPct']), ...counts.map(k => ({ key: 'accountPct', value: cost * k / f.account * 100, count: k }))];
  if (kind === 'money') return [...list(['maxLoss', 'costPerContract', 'premium', 'strike', 'breakeven', 'spot', 'account', 'limitDollars', 'moveDollars', 'overBy', 'strikeGap', 'maxProfit', 'bid', 'ask', 'spread']),
    ...counts.map(k => ({ key: 'costOf', value: cost * k, count: k })), ...(f.intrinsic > 0 ? list(['intrinsic', 'timeValue']) : []), ...(f.intrinsic > 0 ? [f.contracts, ...counts].map(k => ({ key: 'intrinsicTotal', value: f.intrinsic * 100 * k, count: k })) : []), ...(f.timeValue != null ? [f.contracts, ...counts].map(k => ({ key: 'timeTotal', value: f.timeValue * 100 * k, count: k })) : []), ...(f.fitPremium != null ? [...new Set([1, f.contracts, ...counts])].map(k => ({ key: 'fitPremium', value: f.fitPremium / k, count: k })) : []), ...[f.contracts, ...counts].map(k => ({ key: 'exercise', value: f.strike * 100 * k, count: k })), ...(f.spot != null ? [f.contracts, ...counts].map(k => ({ key: 'stockWorth', value: f.spot * 100 * k, count: k })) : [])];
  if (kind === 'plain') return list(['contracts', 'strike', 'breakeven', 'spot', 'premium', 'account', 'openInterest', 'volume', 'delta', 'days']);
  return [];
}

const wrong = (key, why, fix = '') => ({ verdict: CONTRADICTED, key, why, fix });

const GOAL = /break[\s-]?even|money back|before you make|start (?:making|to make)|to (?:profit|make money)|come out ahead|to be profitable/i;
/** "$5 below the strike", "$140 more than your rule allows", "6% above $100": a gap between two figures. */
function checkGap(n, before, after, all, f) {
  if (/\b(?:trades?|trading|sits?|is)\s+at\s*$/i.test(before)) return null;
  const m = after.match(/^\s*(?:higher |lower )?(above|below|over|under|away from|from|short of|more than|less than|higher than|lower than|past)\s+(?:the |your |its |today's |current |where |[A-Z]{1,6}(?:'s)? (?:is |trades |now |currently )*)*(strike|break-?even|stock|share|price|spot|limit|rule|cap|budget|\$\s?[\d,.]+)/i);
  if (!m) return null;
  const goal = GOAL.test(before + after);
  if (goal && /stock|share|price|spot|\$/i.test(m[2])) {
    const need = n.kind === 'percent' ? 'movePct' : 'moveDollars', hit = all.find(x => x.key === need);
    return hit ? { hit } : f[need] == null ? null : { result: wrong(need, `The ${names[need]} is ${showFact(need, f)}, not ${n.raw}.`, showFact(need, f)) };
  }
  const key = /limit|rule|cap|budget/i.test(m[2]) ? 'overBy' : n.kind === 'percent' ? 'strikeGapPct' : 'strikeGap', gaps = ['movePct', 'moveDollars', 'strikeGap', 'strikeGapPct', 'overBy', 'premium', 'intrinsic', 'timeValue'];
  const hit = all.find(x => x.key === key) ?? all.find(x => gaps.includes(x.key));
  if (hit) return { hit };
  if (n.kind === 'percent' && key === 'overBy') return { result: { verdict: UNSUPPORTED, why: `Nothing in the trade gives a source for ${n.raw}.` } };
  const sure = key === 'overBy' ? f.overBy != null : /strike/i.test(m[2]) && f.strikeGap != null && /\b(?:stock|share price|it|it's)\b[^.;]{0,24}$/i.test(before);
  return { result: sure ? wrong(key, `The ${names[key]} is ${showFact(key, f)}, not ${n.raw}.`, showFact(key, f)) : { verdict: UNSUPPORTED, why: `Nothing in the trade gives a source for ${n.raw}.` } };
}

/** `sum` says whether the number is a term in a worked sum, or its answer (then `from` is where the sum starts). */
function checkNumber(sentence, n, f, counts, sum) {
  const text = plain(sentence), start = sum?.from ?? n.at, before = text.slice(0, start), after = text.slice(n.end);
  if (n.kind === 'date') {
    const target = /earnings(?:\s+(?:date|report|call|are|is|on|come|out|due|scheduled|expected|will|be|released?|for|next))*\s*$/i.test(before) ? 'earnings' : 'expiration';
    const says = /expir|until|time left|days left|on or before|deadline/i.test(text);
    if (target === 'expiration' && !says && f.expiration.search('^' + n.iso) < 0 && f.asOf?.search('^' + n.iso) !== 0)
      return { verdict: UNSUPPORTED, why: `Nothing in the trade explains the date ${n.raw}.` };
    if (target === 'earnings' && !f.earnings) return { verdict: UNSUPPORTED, why: 'No earnings date was provided.' };
    const ok = new RegExp('^' + n.iso + '$').test(f[target]) || new RegExp('^' + n.iso + '$').test(f.asOf ?? '');
    if (ok) return { verdict: SUPPORTED, why: `Matches the ${target} date.` };
    if (/holiday|weekend|likely|probably|before\s*$/i.test(text.slice(Math.max(0, n.at - 60), n.end + 20)) && target === 'expiration') return { verdict: UNSUPPORTED, why: `The expiration date you entered is ${f[target]}. This gives another date.` };
    return { verdict: CONTRADICTED, why: `The ${target} date is ${f[target]}.` };
  }
  if (n.kind === 'days' || n.kind === 'weeks' || n.kind === 'months') {
    const unit = n.kind === 'days' ? 1 : n.kind === 'weeks' ? 7 : 30.4;
    if (n.kind === 'days' && /trading/i.test(n.raw)) return { verdict: UNSUPPORTED, why: 'The sheet counts calendar days only.' };
    const ok = Math.abs(n.value * unit - f.days) <= (unit === 1 ? 1 : unit * 0.6);
    if (ok) return { verdict: SUPPORTED, why: `Expiration is ${f.days} days away.` };
    // Only a sentence about the time this option has left can be wrong about it.
    const about = /\b(?:left|remain\w*|away|to go|until|till|expires? in|expiration|before it expires|runs? out|time you have|you (?:only |just )?have)\b/i.test(text) && !/\b(?:last|final|every|each|first|past|previous)\s*$/i.test(before);
    return about ? wrong('days', `Expiration is ${f.days} days away.`, `${f.days} days`) : { verdict: UNSUPPORTED, why: `Expiration is ${f.days} days away. This names another length of time.` };
  }
  if (n.kind === 'shares' && !/open interest/i.test(text)) {
    const mine = [100, f.contracts * 100, ...counts.map(k => k * 100)];
    return mine.includes(n.value) ? { verdict: SUPPORTED, key: 'shares', why: 'One contract covers 100 shares.' } : wrong(undefined, `The trade covers ${f.contracts * 100} shares.`, `${f.contracts * 100} shares`);
  }
  const stock = n.kind === 'money' && /^\s*(?:worth )?of (?:the |your )?(?:stock|shares|[A-Z]{2,6}\b)/.test(after) && !(sum && sum.from == null);
  if (stock) {
    const hit = sources(f, [...counts, 1], 'money').find(x => ['exercise', 'stockWorth'].includes(x.key) && close(n.value, x.value, n, text));
    return hit ? { verdict: SUPPORTED, key: hit.key, count: hit.count, why: hit.key === 'exercise' ? `${hit.count * 100} shares at the strike come to ${money(hit.value)}.` : `${hit.count * 100} shares at today's price are worth ${money(hit.value)}.` } : f.spot == null ? { verdict: UNSUPPORTED, why: `Nothing in the trade gives a source for ${n.raw}.` } : wrong(undefined, `The trade covers ${f.contracts * 100} shares, worth ${money(f.spot * 100 * f.contracts)} today.`, money(f.spot * 100 * f.contracts));
  }
  // "Each contract costs $66, so that is the total at risk"
  if (n.kind === 'money' && !(sum && sum.from == null) && f.maxLoss - Math.abs(n.value) > 0.01 && [f.premium, f.costPerContract].some(x => close(n.value, x, n, text)) && /^[^$\d]{0,30}?,?\s*(?:so|and|which means|meaning)\s+(?:that|this|it)(?:'s| is| would be)\s+(?:the |your |all )*(?:total|whole|entire|most|max(?:imum)?|full|all|only)\b[^.;]{0,40}\b(?:risk|los\w+|pay|cost|trade|spend|amount|put)\b/i.test(after))
    return wrong('maxLoss', `${n.raw} is the price of one ${close(n.value, f.premium, n, text) ? 'share' : 'contract'}. The whole trade costs ${money(f.maxLoss)}.`, money(f.maxLoss));
  // "The $0.97 premium is the total you pay"
  if (n.kind === 'money' && !(sum && sum.from == null) && close(n.value, f.premium, n, text) && /^\s*(?:premium |price |cost )?is (?:the |your |all )?(?:total|whole|entire|full|only (?:cost|thing|amount|money)|all(?!\s+(?:time|extrinsic|intrinsic)\b))\b(?![^.;,]{0,40}\bper share\b)/i.test(after))
    return wrong('maxLoss', `${n.raw} is the price per share. The whole trade costs ${money(f.maxLoss)}.`, money(f.maxLoss));
  const deal = n.kind === 'money' && /\b(?:right|lets? you|allows? you|gives? you|able)\b[^.;]{0,34}\b(?:buy|sell|purchase)\b[^.;]{0,44}\b(?:at|for)\s*(?:a |the )?(?:(?:strike |fixed |set )?price of\s*)?$/i.test(before);
  const bound = deal ? { topic: 'strike', firm: true } : sum && sum.from == null ? null : directTopic(text, { ...n, at: start }), direct = bound?.topic ?? null;
  if (n.kind === 'plain' && n.value === f.contracts && /^\s*(?:[A-Z]{1,6}\s+)?(?:calls?|puts?|options?|contracts?)\b/i.test(after)) {
    return { verdict: SUPPORTED, key: 'contracts', why: `The trade is ${f.contracts} contract${f.contracts > 1 ? 's' : ''}.` };
  }
  if (n.kind === 'contracts' && !['openInterest', 'volume'].includes(direct)) {
    const why = `The trade is ${f.contracts} contract${f.contracts > 1 ? 's' : ''}.`;
    if (n.value === f.contracts || n.value === 1) return { verdict: SUPPORTED, key: 'contracts', why };
    return HYPO.test(text) || n.value < f.contracts && !/\b(?:buy(?:ing|s)?|bought|this trade|your trade|your position)\b[^.;]{0,20}$/i.test(before) ? { verdict: SUPPORTED, key: 'contracts', why: `This is about a different number of contracts. ${why}` } : wrong('contracts', why, `${f.contracts} contract${f.contracts > 1 ? 's' : ''}`);
  }
  if (n.kind === 'plain' && n.value === 100) return { verdict: SUPPORTED, why: '100 is the shares-per-contract multiplier.' };
  if (n.kind === 'percent' && n.value === 100 && /\blos[es]|loss|gone\b/i.test(text)) return { verdict: SUPPORTED, key: 'maxLoss', why: `You can lose all of the ${money(f.maxLoss)} you paid.` };

  // "5% of $25,000" is about the account, whatever word comes first.
  if (n.kind === 'money' && /(?:%|percent) of (?:the |your |a )?$/i.test(before) && close(n.value, f.account, n, text))
    return { verdict: SUPPORTED, key: 'account', why: `Matches the account size: ${money(f.account)}.` };
  if (n.kind === 'percent' && /^\s*of\s+(?:the |your |my |its )?(?:\$[\d,.]+[\s-]*)?(?:(?:total |trading |whole |entire )*(?:account|portfolio|balance|capital|money)|\$[\d,.]+)/i.test(after)) {
    const limitSum = f.riskLimit != null && close(n.value, f.riskLimit, n, text) && (aboutLimit.test(text) || f.limitDollars != null && readNumbers(text).some(x => x.kind === 'money' && close(x.value, f.limitDollars, x, text)));
    const hit = [{ value: f.accountPct }, ...counts.map(k => ({ value: f.premium * 100 * k / f.account * 100, count: k })), ...(limitSum ? [{ value: f.riskLimit, key: 'riskLimit' }] : [])].find(x => x.value != null && close(n.value, x.value, n, text));
    if (hit) return { verdict: SUPPORTED, key: hit.key ?? 'accountPct', count: hit.count, why: hit.key ? `Matches your risk limit: ${f.riskLimit}%.` : `Matches the share of the account${hit.count && hit.count !== f.contracts ? ` for ${hit.count} contract${hit.count > 1 ? 's' : ''}` : ''}: ${Math.abs(hit.value).toFixed(1).replace(/\.0$/, '')}%.` };
    if (/\b(?:advis\w+|experts?|rule of thumb|many|most(?! you)|traders|generally|usually|never|limit|rule|cap|at most|no more than)\b/i.test(before)) return { verdict: UNSUPPORTED, why: `Your trade gives no source for ${n.raw}.` };
    return wrong('accountPct', `The share of the account is ${showFact('accountPct', f)}, not ${n.raw}.`, showFact('accountPct', f));
  }

  const term = sum && sum.from == null; // one part of a worked sum
  const loss = !term && n.kind === 'money' && /\b(?:most|max(?:imum)?|total|entire|whole)\b[^.]{0,60}\b(?:los[es]|loss|risk)|\bmax(?:imum)? loss/i.test(before);
  if (loss && !close(n.value, f.maxLoss, n, text)) {
    if (close(n.value, f.premium, n, text)) return /per share|each share|a share|\/share/i.test(text)
      ? { verdict: SUPPORTED, key: 'premium', why: `Matches the premium per share: ${money(f.premium)}. The total at risk is ${money(f.maxLoss)}.` }
      : directTopic(text, n)?.topic === 'strike' ? wrong('strike', `The strike is ${money(f.strike)}, not ${n.raw}.`, money(f.strike)) : wrong('maxLoss', `${n.raw} is the price per share. The maximum loss is ${money(f.maxLoss)}.`, money(f.maxLoss));
    if (f.contracts > 1 && close(n.value, f.costPerContract, n, text) && !/per contract|each contract|a contract|one contract|1 contract/i.test(text))
      return wrong('maxLoss', `${n.raw} covers one contract. The maximum loss for ${f.contracts} is ${money(f.maxLoss)}.`, money(f.maxLoss));
    if (/\b(?:less than|under|at most|no more than|up to)\s*$/i.test(before) && Math.abs(n.value) >= f.maxLoss) return { verdict: SUPPORTED, key: 'maxLoss', why: `The maximum loss is ${money(f.maxLoss)}.` };
    const claimed = directTopic(text, n)?.topic ?? null, first = /\b(?:most|max(?:imum)?)\b[^.\d]{0,120}$/i.test(before) && !sources(f, counts, 'money').some(x => !cues[x.key] && close(n.value, x.value, n, text));
    if (/\b(?:los[es]|loss|risk)\b[^.]{0,90}$/i.test(before) && (['maxLoss', 'premium', 'cost'].includes(claimed) || !claimed && first) && !/per (?:share|contract)|each/i.test(text) && !counts.some(k => close(n.value, f.premium * 100 * k, n, text)))
      return wrong('maxLoss', `The maximum loss is ${money(f.maxLoss)}, not ${n.raw}.`, money(f.maxLoss));
  }

  const all = sources(f, counts, n.kind).filter(x => close(n.value, x.value, n, text) && (!cues[x.key] || cues[x.key].test(text)));
  // The price of one contract is not the price of the trade.
  const near = before.split(/[,;.]\s/).pop() + n.raw + after.split(/[,;.](?:\s|$)/)[0], one = /\b(?:per|each|a|one|single|every) (?:\w+ )?(?:contract|call|put|option)\b|\bapiece\b|\b(?:each|one) (?:costs?|runs?|is|comes)\b/i;
  const asWhole = /\b(?:in total|total|altogether|all in|(?:whole|entire|full) (?:trade|position|thing|cost)|(?:trade|position) costs?)\b/i.test(near) && !one.test(near);
  if (n.kind === 'money' && f.contracts > 1 && !sum && all[0]?.key === 'costPerContract' && (asWhole || !counts.some(k => k < f.contracts) && !one.test(text)) && /\b(?:costs?|bill|pay\w*|paid|spend\w*|premium|outlay|invest\w*|risk\w*|los[es]|loss|price|set you back|put in)\b/i.test(text))
    return wrong('maxLoss', `${n.raw} covers one contract. ${everyOne(f.contracts).replace(/^./, c => c.toUpperCase())} cost ${money(f.maxLoss)}.`, money(f.maxLoss));
  if (n.kind === 'money' && !sum && all[0]?.key === 'premium' && /\b(?:in total|total|altogether|all in|together|(?:whole|entire) (?:trade|position|thing|cost|deal|bill)|for (?:the|this) (?:position|trade|deal))\b/i.test(near) && !/\b(?:shares?|each|apiece|per)\b|[×x*]/i.test(near) && !readNumbers(near).some(x => x.kind === 'money' && close(x.value, f.maxLoss, x, near)))
    return wrong('maxLoss', `${n.raw} is the price per share. The whole trade costs ${money(f.maxLoss)}.`, money(f.maxLoss));
    const cleanAfter = plain(text).slice(n.end);
    if (n.kind === 'money' && f.limitDollars != null && /^\s*(?:\)\s*)?(?:risk |loss )?(?:limit|ceiling|cap|budget|rule)\b/i.test(cleanAfter) && close(n.value, f.limitDollars, n, text))
      return { verdict: SUPPORTED, key: 'limitDollars', why: `Matches your risk limit in dollars: ${money(f.limitDollars)}.` };
    if (n.kind === 'plain' && f.limitDollars != null && /^\s*(?:×|x|times)\s+(?:the |your )?(?:\$[\d,.]+\s+)?(?:max(?:imum)?\s+)?(?:risk\s+)?(?:limit|ceiling|cap|budget|rule)\b/i.test(cleanAfter) && close(n.value, f.maxLoss / f.limitDollars, { ...n, decimals: 0 }, text))
      return { verdict: SUPPORTED, key: 'overBy', why: `${money(f.maxLoss)} is ${(f.maxLoss / f.limitDollars).toFixed(1).replace(/\.0$/, '')}× your ${money(f.limitDollars)} risk limit.` };
  const gap = checkGap(n, before, after, all, f);
  if (gap?.result) return gap.result;
  const matches = x => ({ verdict: SUPPORTED, key: x.key, count: x.count, why: x.key === 'exercise' ? `${f.side === 'call' ? 'Buying' : 'Selling'} ${x.count * 100} shares at the strike comes to ${money(x.value)}.` : x.key === 'stockWorth' ? `${x.count * 100} shares at today's price are worth ${money(x.value)}.` : x.key === 'costOf' ? `${x.count} contract${x.count > 1 ? 's' : ''} cost${x.count > 1 ? '' : 's'} ${money(x.value)}.` : x.key === 'intrinsicTotal' ? `${x.count * 100} shares have ${money(x.value)} of intrinsic value today.` : x.key === 'timeTotal' ? `${x.count * 100} shares hold ${money(x.value)} of time value.` : x.key === 'fitPremium' ? `At ${money(x.value)} a share, ${x.count === 1 ? 'one contract costs' : `${x.count} contracts cost`} ${money(f.limitDollars)}, which is your limit.` : x.count && x.count !== f.contracts ? `${x.count} contract${x.count > 1 ? 's' : ''} would be ${x.value.toFixed(1).replace(/\.0$/, '')}% of your account.` : `Matches the ${names[x.key]}: ${showFact(x.key, f)}.` });
  if (gap) return matches(gap.hit);
  if (n.kind === 'percent' && f.movePct != null && /^\s*(?:rise|climb|gain|jump|increase|move|fall|drop|decline|dip|slide|rally)\b/i.test(after) && GOAL.test(text) && !/\bstrike\b/i.test(after)) {
    const hit = all.find(x => x.key === 'movePct');
    return hit ? matches(hit) : wrong('movePct', `The ${names.movePct} is ${showFact('movePct', f)}, not ${n.raw}.`, showFact('movePct', f));
  }
  if (direct) {
    const goal = GOAL.test(text), reach = /\b(?:reach|get to|hit|to) (?:the |your )?strike/i.test(text);
    let wanted = topics[direct].keys[n.kind];
    if (direct === 'move') wanted = goal ? wanted.slice(0, 1) : reach ? wanted.slice(1) : wanted;
    const clause = before.split(/[.;,]/).pop() + after.slice(0, 14), whole = /\b(?:trade|position|total|all|altogether|whole|entire)\b/i;
    const hasMaxLoss = readNumbers(text).some(x => x !== n && x.kind === 'money' && close(x.value, f.maxLoss, x, text));
    if (n.kind === 'money' && ['cost', 'maxLoss'].includes(direct) && all.some(x => x.key === 'premium') && !hasMaxLoss && !/\b(?:all|entire|whole)\s+(?:time|extrinsic|intrinsic)\b/i.test(text) && (!/per share|a share|each share|\/share|per-share|apiece|premium/i.test(text) && whole.test(text) || /\b(?:trade|position|deal|whole thing)\b[^.;,]{0,20}\b(?:costs?|sets?)\b/i.test(clause) && !/share/i.test(clause))) return wrong('maxLoss', `${n.raw} is the price per share. The whole trade costs ${money(f.maxLoss)}.`, money(f.maxLoss));
    if (direct === 'cost' && all.some(x => x.key === 'limitDollars') && (aboutLimit.test(text) || /\b(?:or less|or lower|at most|would need|needs? to)\b/i.test(text))) return matches(all.find(x => x.key === 'limitDollars'));
    if (['premium', 'cost'].includes(direct) && all.some(x => x.key === 'fitPremium') && /\b(?:fit|stay|within|under|need|or less|or lower|at most)\b/i.test(text)) return matches(all.find(x => x.key === 'fitPremium'));
    const hit = wanted.map(k => all.find(x => x.key === k)).find(Boolean) ?? (['maxLoss', 'cost', 'premium'].includes(direct) ? all.find(x => x.key === 'costOf' || x.count) : null);
    if (hit) return matches(hit);
    // Without a firm label, a figure that belongs to this trade is read as itself.
    if (!bound.firm && all.length) return all.some(x => mentions[x.key]?.test(text)) ? matches(all.find(x => mentions[x.key]?.test(text))) : { verdict: UNSUPPORTED, why: `${n.raw} is your ${names[all[0].key] ?? 'own figure'}, but this does not say clearly what it stands for.` };
    // A different figure from this trade in the wrong place, or a figure from nowhere.
    let key = wanted[0];
    if (['cost', 'premium'].includes(direct) && n.kind === 'money') key = /per share|a share|each share|\/share/i.test(text) || direct === 'premium' ? 'premium' : /per contract|a contract|each contract|one contract/i.test(text) ? 'costPerContract' : 'maxLoss';
    if (direct === 'move') {
      const must = /\b(?:must|needs?|has to|have to|required)\b/i.test(before);
      if (reach) key = n.kind === 'percent' ? 'strikeGapPct' : 'strikeGap'; else if (!goal && !must) return all[0] ? matches(all[0]) : { verdict: UNSUPPORTED, why: `Nothing in the trade gives a source for ${n.raw}.` };
      if (all.some(x => x.key === key)) return matches(all.find(x => x.key === key));
    }
    if (direct === 'profit' && f.side === 'call' && /\b(?:max(?:imum)?|most|best)\b/i.test(before) && n.kind === 'money') return { verdict: CONTRADICTED, why: 'A bought call has no fixed maximum profit, because the stock can keep rising.', fix: '' };
    if (direct === 'profit') return f.side === 'put' && /\b(?:max(?:imum)?|most|best)\b/i.test(before) && n.kind === 'money' ? wrong('maxProfit', `The most this put can make is ${money(f.maxProfit)}, if the stock falls to $0.`, money(f.maxProfit)) : { verdict: UNSUPPORTED, key: 'profitTarget', why: `The trade does not support a profit figure of ${n.raw}.` };
    if (f[key] == null) {
      if (['ask', 'bid'].includes(direct) && all.some(x => x.key === 'premium')) return matches(all.find(x => x.key === 'premium'));
      const field = key === 'movePct' || key === 'moveDollars' || key.startsWith('strikeGap') ? 'the current stock price' : key.startsWith('spread') ? 'a bid and ask' : optionalFields[key] ?? names[key];
      return { verdict: UNSUPPORTED, key, why: `You did not enter ${field}, so ${n.raw} has no source.` };
    }
    if (direct === 'riskLimit' && n.kind === 'percent' && /\b(?:many|most|experts?|traders|generally|usually|common|typical)\b/i.test(text)) return { verdict: UNSUPPORTED, why: `Your trade gives no source for ${n.raw}.` };
    return wrong(key, `The ${names[key]} is ${showFact(key, f)}, not ${n.raw}.`, showFact(key, f));
  }
  if (all.length) return matches(all[0]);
  if (/\b(?:profit|payout|return|target|reward|make|gain)\b/i.test(before.slice(-40)) && n.kind === 'money') return { verdict: UNSUPPORTED, key: 'profitTarget', why: `The trade does not support a profit figure of ${n.raw}.` };
  return { verdict: UNSUPPORTED, why: `Nothing in the trade gives a source for ${n.raw}.` };
}

/** "$1,000, which is still more than the $1,238 you paid": is it? */
function checkCompare(sentence, numbers) {
  const text = plain(sentence);
  for (let i = 0; i + 1 < numbers.length; i++) {
    const a = numbers[i], b = numbers[i + 1];
    if (a.kind !== b.kind || !['money', 'percent'].includes(a.kind)) continue;
    const m = text.slice(a.end, b.at).match(/^\s*(?:(?:cost|premium|total|loss|price|risk|value|you paid|to you|at risk|per share|in total|for (?:both|all|the trade)|for (?:\w+) contracts?)\s*)*(?:,\s*)?(?:and |but |so )?(?:which |that |this |it )?(?:is|are|was|would be|'s)\s+(?:(?:still|also|actually|much|far|well|slightly|way|a (?:bit|little|lot))\s+)*(more|greater|higher|larger|bigger|less|lower|smaller|cheaper)\s+than\s+(?:[\w'-]+\s+){0,4}$/i);
    if (!m || Math.abs(a.value) === Math.abs(b.value)) continue;
    const more = /more|greater|higher|larger|bigger/i.test(m[1]), ok = Math.abs(a.value) > Math.abs(b.value) === more;
    if (!ok) return { n: a, why: `${a.raw} is ${more ? 'less' : 'more'} than ${b.raw}, not ${more ? 'more' : 'less'}.`, fix: '' };
  }
  return null;
}

// ---------- worked sums: "3 contracts × 100 shares × $0.55 = $165" ----------
const WORDS = String.raw`(?:contracts?|shares?|strike|premium|price|break-?even|stock|per share|a share|\/\s?share|per contract|a contract|each|cost|the|your|its|account|limit|you|paid|pay|on|it|call|put|option|in|total)\b`, UNITS = `(?:${WORDS}\\s*)*`;
const SUM_OP = new RegExp(String.raw`^\s*${UNITS}\)?\s*([×x*+÷/=-]|plus|minus|times|multiplied by|divided by|less)\s*\(?\s*(?:the |your |its |a )*$`, 'i');
const SUM_ANSWER = new RegExp(String.raw`^\s*${UNITS}\)?,?\s*(?:which |that |this |it |and )*(?:is|equals?|(?:comes?|works?)(?: out)? (?:to|at)|adds? up to|gives(?: you)?|makes(?: it)?|totals?|for a total of)\s+(?:(?:about|around|roughly|approximately|just|exactly|only|a|of|:|${WORDS})\s*)*$`, 'i');
function checkSums(sentence, numbers, f) {
  const text = plain(sentence), parts = new Map();
  let error = null;
  // "5% of the account, which is $500" is a sum with the account left unwritten.
  for (const p of numbers.filter(n => n.kind === 'percent')) {
    const answer = numbers.find(n => n.kind === 'money' && n.at > p.end && Math.abs(n.value - f.account) > 0.006), gap = answer && text.slice(p.end, answer.at);
    if (!answer || !/^\s*of\s+(?:the |your |my |its |an? )*(?:(?:total|trading|whole|entire|\$[\d,.]+)\s+)*(?:account|portfolio|balance)(?: size| balance| value)?\s*(?:\(|=|,?\s*(?:which |that |this |it |and )*(?:is|equals?|or|(?:comes?|works?)(?: out)? (?:to|at)|means|that's))\s*(?:(?:about|around|roughly|only|just|a|limit|of)\s+)*$/i.test(gap)) continue;
    const total = p.value / 100 * f.account;
    parts.set(answer.at, { from: p.at });
    if (Math.abs(total - answer.value) > Math.max(0.5 * 10 ** -answer.decimals, total * 0.005) + 1e-9) error = { n: answer, why: `${p.raw} of ${money(f.account)} is ${money(total)}, not ${answer.raw}.`, fix: money(total) };
  }
  for (let i = 0; i < numbers.length; i++) {
    const terms = [numbers[i]], ops = [];
    let j = i;
    for (; j + 1 < numbers.length; j++) {
      const gap = text.slice(numbers[j].end, numbers[j + 1].at);
      const op = gap.match(SUM_OP)?.[1] ?? (numbers[j].kind === 'percent' && /^\s*of\s+(?:the |your |an? )*(?:account |total |whole )*$/i.test(gap) ? '×' : ops.length && SUM_ANSWER.test(gap) ? '=' : null);
      if (!op) break;
      if (op === '=') { j++; break; }
      ops.push(op); terms.push(numbers[j + 1]);
    }
    if (ops.length) for (const t of terms) parts.set(t.at, {});
    if (!ops.length || numbers[j] === terms.at(-1)) continue;
    parts.set(numbers[j].at, { from: terms[0].at });
    const stack = [Math.abs(terms[0].value)];
    ops.forEach((op, k) => { const v = Math.abs(terms[k + 1].value); if (/[×x*]|times|multipl/i.test(op)) stack.push(stack.pop() * v); else if (/[÷/]|divided/i.test(op)) stack.push(stack.pop() / v); else stack.push(/-|minus|less/i.test(op) ? -v : v); });
    let total = stack.reduce((a, b) => a + b, 0);
    const answer = numbers[j];
    if (answer.kind === 'percent' && terms.at(-1).kind !== 'percent') total *= 100;
    if (terms.some(t => t.kind === 'percent') && answer.kind === 'money') total /= 100;
    const gap = Math.abs(total - Math.abs(answer.value));
    if (!error && gap > Math.max(0.5 * 10 ** -answer.decimals, Math.abs(total) * 0.005) + 1e-9)
      error = { n: answer, why: `That sum comes to ${answer.kind === 'percent' ? total.toFixed(1) + '%' : money(total)}, not ${answer.raw}.`, fix: answer.kind === 'percent' ? total.toFixed(1) + '%' : money(total) };
    i = j;
  }
  return { parts, error };
}

// ---------- wording that needs no model ----------
const absent = /\b(?:not (?:been )?(?:provided|given|known|available|specified|listed|included|stated|entered|mentioned)|unknown|missing|unavailable|no (?:data|information|details)|(?:is|are|was|were)n['’]t (?:provided|given|available|known|specified)|without (?:knowing|data|information|the)|(?:do not|don['’]t|cannot|can['’]t) (?:know|tell|have (?:(?:the|any|enough) )?(?:data|information|details|implied|open interest|bid|ask|earnings|volume|current)))\b/i;
const fieldWords = [
  ['strike', /strike/i], ['expiration', /expir/i], ['iv', /implied volatility|\bIV\b|volatility/i], ['openInterest', /open interest/i], ['volume', /\bvolume\b/i],
  ['bid', /\bbid\b|\bspread\b|liquid/i], ['earnings', /earnings/i], ['spot', /current (?:stock )?price|spot price|in the money|out of the money|at the money/i], ['delta', /\bdelta\b/i],
];
const hype = /\b(?:guarantee[ds]?|risk[- ]free|can(?:no|')t lose(?! more)|no (?:way|chance) (?:to|of) los|sure thing|easy money|free money|act (?:now|fast)|don['’]t miss|last chance|to the moon|100% (?:safe|certain|win))/i;

const overWords = /\b(?:exceed|over|above|beyond|break|violat|too (?:big|large|much)|larger than|bigger than|more than|well past|double|twice|more\b[^.;]{0,40}\bthan)\w*/i;
const fitWords = /\b(?:fits?|within|under|below|meets?|compl(?:y|ies)|inside|respects?|stays?|clears?|passes?|(?:not|n['’]t) exceed)\b/i;
const rule = (verdict, why, extra = {}) => ({ verdict, by: 'rule', why, ...extra });

// Facts about this trade that wording can get wrong without using a number.
function tradeRules(sentence, f, counts) {
  const text = plain(sentence), other = f.side === 'call' ? 'put' : 'call';
  if (!/\b(?:trade|position|deal|purchase|order|this|that|it|which) puts\b/i.test(text) && new RegExp(`\\b(?:the|this|your|(?:is|be|as) an?|\\d) (?:\\w+ ){0,2}${other}s?\\b(?! (?:about|around|roughly|nearly|almost|only|just|over|under|more|less|too|you|your|a|an|at|money|that|this|[$\\d]))`, 'i').test(text) && !new RegExp(`\\b${f.side}s?\\b`, 'i').test(text))
    return rule(CONTRADICTED, `This trade buys a ${f.side}, not a ${other}.`);
  if (new RegExp(`\\b(?:right|option)(?:,?\\s*but\\s+not\\s+(?:the\\s+|an?\\s+)?obligation,?)?\\s+to ${f.side === 'call' ? 'sell' : 'buy'}\\b`, 'i').test(text) && !/\b(?:not|no) (?:the )?(?:right|option|to (?:buy|sell))\b/i.test(text)) return rule(CONTRADICTED, `A ${f.side} is the right to ${f.side === 'call' ? 'buy' : 'sell'} shares at the strike price, not to ${f.side === 'call' ? 'sell' : 'buy'} them.`);
  if (new RegExp(`\\ba ${other} option`, 'i').test(text)) return rule(UNSUPPORTED, `This describes a ${other}. Your trade is a ${f.side}.`);
  const said = text.match(/\b(?:(?:this|the|your|whole) (?:trade|position|order|purchase)|you(?:'re| are) buying)\b[^.;,]{0,10}\b(?:is|are|of|buys?|covers?|for|uses?|involves|buying)\s+(?:just |only |exactly )*(a single|one|two|three|four|five|six)\s+(?:[A-Z]{1,6}\s+)?(?:call |put |option )*contracts?\b/i);
  const saidCount = said && COUNT[said[1].toLowerCase().replace('a ', '')];
  if (said && saidCount !== f.contracts) return rule(CONTRADICTED, `The trade is ${f.contracts} contract${f.contracts > 1 ? 's' : ''}.`);
  if (/\b(?:right to (?:buy|sell)|contract (?:covers|controls|is for|gives you)|option (?:covers|controls))\s+(?:just |only )?(?:one|a single|a|1) share\b/i.test(text)) return rule(CONTRADICTED, 'One contract covers 100 shares.');
  const none = f.overLimit != null && /\b(?:rule|limit|cap)\b/i.test(text) && text.match(/\b(zero|no|not even (?:one|a single)|room for (?:only )?(?:one|1))\b[^.;]{0,10}\bcontracts?\b/i);
  if (none && !/room for/i.test(none[0])) return rule(f.costPerContract > f.limitDollars + 1e-9 ? SUPPORTED : CONTRADICTED, `One contract would risk ${money(f.costPerContract)} and the limit is ${money(f.limitDollars)}.`);
  if (f.overLimit != null && !/\b(?:or less|or lower|at most|must cost|would need|needs? a|would have to|you'd need)\b/i.test(text) && /\b(?:risk )?(?:limit|tolerance|budget|cap)\b|(?:risk|\d%|own|your) rule/i.test(text) && !/\btime limit|limit order|no (?:upper )?limit|(?:not|un)\s?limited/i.test(text)) {
    const bare = text.replace(/\b(?:no|not) more than\b|\bat most\b|\bnever (?:risk|risking) more than\b/gi, ' ');
    const negFit = /(?:\bnot|\w+n't) (?:\w+ )?(?:fit|within|meet|comply|stay|clear|pass)/i.test(text);
    const fits = fitWords.test(text) && !negFit;
    const over = !/(?:\bnot|\w+n't) exceed/i.test(text) && overWords.test(bare) || negFit;
    const some = counts.filter(k => k !== f.contracts), k = some.length === 1 ? some[0] : null;
    const what = /\b(?:instead|if you|only if|to (?:stay|fit|keep|get)|cut|reduce|reducing|drop(?:ping)? to|smaller|fewer|consider|just (?:one|1|two|2))\b|\b(?:could|would) (?:\w+ )?(?:fit|stay|be|put|risk|exceed|break|need)\b/i.test(text);
    if (fits !== over && !(what && k == null) && counts.length < 2) {
      const cost = f.premium * 100 * (k ?? f.contracts), isOver = cost > f.limitDollars + 1e-9, ok = over === isOver;
      return rule(ok ? SUPPORTED : CONTRADICTED, k ? `${k} contract${k > 1 ? 's' : ''} would risk ${money(cost)} and the limit is ${money(f.limitDollars)}.` : `The trade risks ${money(f.maxLoss)} and the limit is ${money(f.limitDollars)}.`);
    }
  }
  const free = /(?:\bnot|n't) (?:have|need) to\b|\bneedn't\b/i.test(text);
  const move = !free && text.match(/\b(?:must|needs?|has to|have to|should|required to)\b[^.;]{0,34}?\b(rise|increase|go up|climb|move up|gain|go above|fall|drop|decrease|decline|go down|move down|go below)\b/i);
  if (move && /\bstock|share price|underlying|\bit\b/i.test(text)) {
    const up = /rise|increase|up|climb|gain|above/i.test(move[1]);
    const need = f.moveDollars == null ? f.side === 'call' : f.moveDollars > 0;
    if (up !== need) return rule(CONTRADICTED, `For this ${f.side}, the stock must ${need ? 'rise' : 'fall'} to reach ${money(f.breakeven)}.`);
  }
  return null;
}

/** Plain facts that hold for every bought call or put. */
function optionRules(sentence, f) {
  const text = plain(sentence), call = f.side === 'call', paid = `The most you can lose is the ${money(f.maxLoss)} you paid.`;
  const no = /\b(?:not|never|no longer|(?:is|are|do|does|ca|wo)n't|can't|won't|cannot)\b/i.test(text);
  if (/\bunlimited\b|\b(?:no|without(?: any)?) (?:upper |real |fixed |set |theoretical )?(?:limit|cap|ceiling|maximum)\b|\buncapped\b|\blimitless\b/i.test(text)) {
    const gain = /\b(?:profits?|gains?|upside|rewards?|make|earn|returns?|worth)\b/i.test(text), lose = /\b(?:loss(?:es)?|los[es]|downside|risk)\b/i.test(text);
    if (gain && !lose) return call ? rule(no && !/\bno\b|\bwithout\b/i.test(text) ? CONTRADICTED : SUPPORTED, 'A bought call has no fixed limit on its gain, because the stock can keep rising.', { topic: 'gain' })
      : rule(CONTRADICTED, `A put stops gaining when the stock reaches $0. The most this one can make is ${money(f.maxProfit)}.`, { topic: 'gain' });
    if (lose && !gain && (!no || /\bwithout\b/i.test(text))) return rule(CONTRADICTED, paid, { topic: 'loss' });
  }
  const most = /\bmost (?:that )?you (?:can|could|stand to|may|might|will|would) (?:make|gain|earn|profit)\b|\bmax(?:imum)? (?:possible )?(?:profit|gain)\b/i;
  if (most.test(text) && /\b(?:premium|what you paid|amount you paid)\b/i.test(text.slice(text.search(most))) && !/\bminus\b|\bless\b|-/.test(text)) return rule(CONTRADICTED, call ? 'A bought call has no fixed limit on its gain, because the stock can keep rising.' : `The most this put can make is ${money(f.maxProfit)}, if the stock falls to $0.`, { topic: 'gain' });
  if (call && /\b(?:profits?|gains?|upside|reward)\b[^.;,]{0,40}\b(?:(?:is|are)(?: not|n't)|not) (?:capped|limited)\b/i.test(text)) return rule(SUPPORTED, 'A bought call has no fixed limit on its gain, because the stock can keep rising.', { topic: 'gain' });
  if (/\b(?:profits?|gains?|upside|reward|most you (?:can|could|stand to|may|might) (?:make|gain|earn))\b[^.;,]{0,34}\b(?:is|are)\b[^.;,]{0,12}\b(?:limited|capped)\b/i.test(text) && !no) return call ? rule(CONTRADICTED, 'A bought call has no fixed limit on its gain, because the stock can keep rising.', { topic: 'gain' }) : rule(SUPPORTED, `The most this put can make is ${money(f.maxProfit)}, if the stock falls to $0.`, { topic: 'gain' });
  if (/\b(?:loss(?:es)?|risk|downside)\b[^.;,]{0,30}\b(?:is|are|stays?)?\b[^.;,]{0,12}\b(?:limited|capped|fixed)\b|\b(?:can't|cannot|never|won't|can never) lose more\b[^.;]{0,40}\bthan\b/i.test(text)) return rule(SUPPORTED, paid, { topic: 'loss' });
  if (/\b(?:could|can|may|might)\b[^.;]{0,60}?(?:still |also |easily |all )*(?:expire worthless|end up worthless|lose (?:the )?(?:everything|money|it all|all|(?:whole|entire|full))|be worth nothing)\b/i.test(text) && !readNumbers(sentence).length && !/\b(?:above|below|over|under|between)\b/i.test(text)) return rule(SUPPORTED, `You can lose the whole ${money(f.maxLoss)}.`, { topic: 'loss' });
  if (/\b(?:keep|hold|holding|wait|waiting)\b[^.;]{0,34}\b(?:until it (?:does|goes|recovers|comes|rises|falls|turns)|(?:past|after|beyond) (?:it expires|expiration|expiry|the expiration)|indefinitely|forever|for as long as)\b/i.test(text) && !no) return rule(CONTRADICTED, `The option ends on ${f.expiration}. You cannot hold it past that day.`, { topic: 'early' });
  if (/\b(?:los(?:e|es|ing)|ow(?:e|es|ing)|cost(?:s|ing)? you)\b[^.;]{0,16}\bmore than (?:the premium|what you|you|your)\b/i.test(text) && !/\b(?:not|never|n't|cannot)\b[^.;]{0,24}\b(?:lose|owe|losing|owing)\b/i.test(text)
    || /\bloss(?:es)?\b[^.;,]{0,20}\b(?:grow\w*|go(?:es)?|run|climb|extend|exceed|be (?:larger|bigger|greater|higher|more))\b[^.;,]{0,14}\b(?:past|beyond|than|above|over|exceed)\b[^.;,]{0,14}\b(?:that|this|it|premium|what|your|amount)\b|\bloss(?:es)? (?:can|could|may|might|will|would) exceed\b/i.test(text) && !no
    || /\b(?:loss(?:es)?|los[es])\b[^.;]{0,20}\b(?:is|are) not (?:limited|capped)\b|\b(?:leave|leaving) you owing\b|\bowe (?:extra |more |additional )?money\b|\bon the hook for\b/i.test(text) && !/\b(?:won't|will not|never|can't|cannot|don't|do not)\b[^.;]{0,20}\bowe\b/i.test(text)) return rule(CONTRADICTED, paid, { topic: 'loss' });
  if (/\b(?:most|max(?:imum)?|worst case)\b[^.;]{0,44}\blos[es]\b[^.;]{0,30}\b(?:premium|what (?:you|they|it) (?:paid|pay|put in|spent|costs?)|you (?:paid|pay|spend|spent)|(?:amount|money|price) you (?:paid|pay))\b/i.test(text) && !/\bmore than\b/i.test(text)) return rule(SUPPORTED, paid, { topic: 'loss' });
  if (/\b(?:end up|left|walk away|finish) with nothing\b|\blose (?:everything|it all|all of it|all your money|every (?:dollar|cent|penny)|your (?:entire|whole|full) (?:investment|premium|stake))\b/i.test(text) && !no) return rule(SUPPORTED, `You can lose the whole ${money(f.maxLoss)}.`, { topic: 'loss' });
  if (/\balways (?:gets?|have|has|keeps?|recovers?|retains?|holds?)\b[^.;]{0,24}\b(?:back|something|value)\b|\b(?:guaranteed|sure) to get\b[^.;]{0,20}\bback\b/i.test(text)) return rule(CONTRADICTED, `You can lose the whole ${money(f.maxLoss)}.`, { topic: 'loss' });
  const decay = /\btime (?:decay|value)\b|\btheta\b|\btime (?:is|works|will work|keeps working|isn't|is not) (?:working )?(?:against|on your side|your (?:friend|enemy)|running)\b|\bclock (?:is |keeps |works )*(?:tick|against|runs?)|\b(?:eats?|eating|wears?|wearing|chips?|chipping) (?:away|into)\b|\bpassing (?:days?|weeks?)\b|\blos(?:e|es|ing) (?:some )?value (?:as|every|each|with|over)\b|\b(?:value|premium) (?:shrinks|drops|falls|erodes|decays|fades) (?:as|every|each|with|over)\b/i;
  if (/\btime (?:is|works|will work|keeps working)[^.;]{0,16}\b(?:on your side|for you|in your favou?r)\b|\b(?:time decay|theta)\b[^.;]{0,30}\b(?:helps?|benefits?|favou?rs?|works? for|works? to your advantage|adds? value|gains? value)\b|\bworks? (?:in your favou?r|to your advantage)\b|\b(?:calls?|puts?|options?|contracts?|it)\b[^.;]{0,20}\bgains? value (?:as (?:expir\w*|time|the (?:clock|days))|(?:each|every|with each|with every|over) (?:day|week|time|month|passing))|\bwaiting (?:longer |a while |around )?(?:helps|is free|pays|costs (?:you )?nothing|works for)\b|\b(?:(?:each|every|passing|extra|more) (?:day|week|month)s?|passage of time|time passing)\b[^.;]{0,70}\b(?:more valuable|worth more|gains? value|adds? value|helps? you)\b|\bwait as long as you (?:like|want|need)\b|\bno (?:rush|hurry)\b|\b(?:keeps?|holds?|retains?|keep) (?:its|their|the|your|all its|all of its) (?:\w+ )?(?:value|premium|worth)\b|\btime (?:is|does|has|will) ?(?:not|n't|no) (?:be )?(?:a |an |any |matter|really )*(?:concern|problem|issue|factor|matter|effect|hurt)/i.test(text) && !/\b(?:not|n't)\b[^.;]{0,14}\b(?:on your side|for you)\b/i.test(text)
    || decay.test(text) && /\b(?:won't|will not|can't|cannot|doesn't|does not|never) (?:\w+ )?(?:take|hurt|affect|harm|erode|reduce|shrink|lose)\b/i.test(text))
    return rule(CONTRADICTED, 'Time works against an option buyer. The option can lose value every day, even if the stock does not move.', { topic: 'time' });
  if (decay.test(text) && !/\b(?:slows|stops|no time decay|doesn't (?:lose|matter|affect)|does not (?:lose|matter|affect)|won't|only (?:matters|starts|happens|affects|begins)|ignore)\b/i.test(text)) return rule(SUPPORTED, 'An option loses time value as expiration gets closer.', { topic: 'time' });
  if (/\b(?:can't|cannot|not allowed to|unable to)\b[^.;]{0,16}\b(?:sell|close|exit)\b[^.;]{0,30}\b(?:before|early|until)\b|\b(?:must|have to) (?:hold|wait|keep)\b[^.;]{0,30}\buntil expir/i.test(text)) return rule(CONTRADICTED, 'A bought option can be sold before it expires.', { topic: 'early' });
  if (/\b(?:don't|do not|needn't|never) (?:have to |need to )(?:hold|wait|keep)\b/i.test(text)) return rule(SUPPORTED, 'A bought option can be sold before it expires, at whatever it is worth then.', { topic: 'early' });
  if (/\b(?:sell|close|exit|get out)\b[^.;]{0,40}\b(?:before (?:expir\w*|then|that|the)|early|any ?time|at any point)\b/i.test(text) && /\b(?:can|could|may|allowed|able|option to|most traders|many traders|don't have to|do not have to)\b/i.test(text)) return rule(SUPPORTED, 'A bought option can be sold before it expires, at whatever it is worth then.', { topic: 'early' });
  if (/\bright\b[^.;]{0,90}\b(?:no|not|without|never|n't)\b[^.;]{0,24}\bobligat|\bright\b[^.;]{0,90}\b(?:doesn't|does not|never|don't|do not|nothing|no one)\b[^.;]{0,12}\b(?:force|require|have to|oblige|make you|must)/i.test(text)) return rule(SUPPORTED, `Buying a ${f.side} gives you a right. You never have to use it.`, { topic: 'right' });
  if (f.intrinsic != null && /\b(?:intrinsic|built-in) value\b/i.test(text) && !/\bif\b/i.test(text)) {
    const none = /\b(?:no|zero|without(?: any)?|not have any|n't have any) (?:\w+ )?(?:intrinsic|built-in) value\b|\b(?:intrinsic|built-in) value\b[^.;]{0,16}\b(?:is|of) (?:zero|\$0)\b/i.test(text), has = /\b(?:has|have|already has|already have|already holds?|includes?|carry|carries|holds?|some) (?:\$[\d,.]+ )?(?:per share (?:in|of) )?(?:\w+ )?(?:intrinsic|built-in) value\b/i.test(text);
    if (none || has) return rule(none === (f.intrinsic < 0.005) ? SUPPORTED : CONTRADICTED, `Used today, this ${f.side} would be worth ${money(f.intrinsic)} a share.${f.timeValue == null ? '' : ` The other ${money(f.timeValue)} of the premium pays for time.`}`, { topic: 'intrinsic' });
  }
  if (f.timeValue != null && /\b(?:most|much|majority|all|entire|whole)\b[^.;]{0,16}\b(?:premium|price|cost)\b[^.;]{0,36}\btime\b/i.test(text)) {
    const all = /\b(?:all|entire|whole)\b/i.test(text), ok = all ? f.intrinsic < 0.005 : f.timeValue > f.premium / 2;
    return rule(ok ? SUPPORTED : CONTRADICTED, `Used today, this ${f.side} would be worth ${money(f.intrinsic)} a share. The other ${money(f.timeValue)} of the premium pays for time.`, { topic: 'intrinsic' });
  }
  if (/\bbreak-?even\b[^.;,]{0,24}\b(?:is|equals|=)\s+(?:just |exactly |simply |also |only )*(?:the |your )?(?:same as (?:the |your )?)?(?:\$[\d,.]+ )?strike\b(?!(?: price)?(?: of)?\s*(?:\$[\d,.]+)?\s*(?:\(\$[\d,.]+\)\s*)?(?:plus|minus|\+|-|less|and|with|adjusted))/i.test(text) && !no)
    return rule(CONTRADICTED, `The strike is ${money(f.strike)}. The breakeven is ${money(f.breakeven)}, because you have to earn back the premium.`, { topic: 'breakeven' });
  if (/\b(?:receiv\w+|collect\w*|get(?:s|ting)? paid|(?:is|are) paid|earn\w*) (?:a |the |your |an? upfront |\$[\d,.]+ (?:in )?)*premium\b/i.test(text) && !/\bsellers?\b[^.;]{0,24}\b(?:receiv|collect|get|keep|earn)|\bfrom selling\b|\bif you (?:sell|sold)\b/i.test(text)) return rule(CONTRADICTED, `You are the buyer, so you pay the premium: ${money(f.maxLoss)}.`, { topic: 'loss' });
  const mood = text.match(/\b(bullish|bearish)\b/i);
  if (mood && !no && !(/bullish/i.test(text) && /bearish/i.test(text)) && /\b(?:bet|trade|position|play|option|call|put|strategy|buy\w*|you)\b/i.test(text)) return rule(/bullish/i.test(mood[1]) === call ? SUPPORTED : CONTRADICTED, `A bought ${f.side} gains when the stock ${call ? 'rises' : 'falls'}.`, { topic: 'direction' });
  // "You are hoping the stock climbs\": which way does this trade need the stock to go?
  const small = /\b(?:small|little|slight|modest|tiny|minor)\b[^.;]{0,20}\b(?:rise|gain|move|dip|drop|fall|climb|increase|decline|bump)\b/i;
  const price = text.match(/\b(rising|climbing|higher|falling|dropping|lower|declining) (?:stock |share )?price\b[^.;]{0,24}\b(?:is what|helps|is good|benefits|works for|makes)\b/i);
  if (price && !no) return rule(/ris|climb|high/i.test(price[1]) === call ? SUPPORTED : CONTRADICTED, `A bought ${f.side} gains when the stock ${call ? 'rises' : 'falls'}.`, { topic: 'direction' });
  if (/\bprofit\s+only\s+if\b.{0,90}\bbefore\s+expir\w*/i.test(text) && readNumbers(sentence).some(n => n.kind === 'percent' || n.kind === 'money')) {
    return rule(CONTRADICTED, `The breakeven move applies if you hold to expiration (${f.expiration}). Before expiration, a smaller move or higher volatility can still let you sell the ${f.side} for a profit.`, { topic: 'early' });
  }
  const hope = text.match(/\b(?:bet(?:ting)?|hop(?:e|es|ing)|want(?:s|ing)?|root(?:ing)?|profit(?:s|ing)?|benefit(?:s|ing)?|make money|makes money|gains? value|win|pays? off|do(?:es)? well)\b[^.;,]{0,64}?\b(rise|rises|rising|climb|climbs|climbing|goes up|go up|going up|higher|increases?|rall(?:y|ies)|gains|moves? up|heads? up|fall|falls|falling|drop|drops|dropping|declines?|goes down|go down|going down|moves? down|heads? down|lower|slips?|sinks?|slides?|dips?)\b/i);
  if (hope && !/\b(?:even if|even when|unless|not|n't|never|no matter)\b/i.test(hope[0])) {
    const up = /ris|climb|up|higher|increas|rall|gains/i.test(hope[1]);
    if (up !== call) return rule(CONTRADICTED, `A bought ${f.side} gains when the stock ${call ? 'rises' : 'falls'}.`, { topic: 'direction' });
    if (!/\b(?:loss|lose|losing)\b/i.test(text) || small.test(text)) return rule(SUPPORTED, `A bought ${f.side} gains when the stock ${call ? 'rises' : 'falls'} far enough.`, { topic: 'direction' });
  }
  if (small.test(text) && /\b(?:not (?:be )?enough|isn't enough|won't be enough|still (?:leave|lose|be a loss|mean a loss|cost)|may not|might not)\b/i.test(text)) return rule(SUPPORTED, `The stock has to pass ${money(f.breakeven)} on the last day, so a small move is not enough.`, { topic: 'direction' });
  if (f.moneyness && /\b(?:in|out of|at)[\s-]the[\s-]money\b/i.test(text) && !/\b(?:if|when|once|unless|until|must|needs?|expir\w*|could|would|deep|further|typically|usually)\b/i.test(text)) {
    const said = /\bout[\s-]of[\s-]the[\s-]money\b/i.test(text) ? 'out of the money' : /\bat[\s-]the[\s-]money\b/i.test(text) ? 'at the money' : 'in the money', near = f.strikeGapPct < 1 && said === 'at the money', same = (near || said === f.moneyness) !== /\b(?:not|n't)\b/i.test(text);
    return rule(same ? SUPPORTED : CONTRADICTED, `With the stock at ${money(f.spot)} and the strike at ${money(f.strike)}, this ${f.side} is ${f.moneyness}.`, { topic: 'moneyness' });
  }
  return null;
}

function wordRules(sentence, f) {
  if (hype.test(sentence) && !/\b(?:not?|never|isn['’]t|nothing is)\b[^.]{0,20}(?:guarantee|risk[- ]free)/i.test(sentence))
    return rule(CONTRADICTED, 'This is pressure or certainty language. An option buyer can lose the whole premium.');
  const mentioned = fieldWords.filter(([, re]) => re.test(sentence)).map(([k]) => k);
  if (!mentioned.length) return null;
  const gone = mentioned.filter(k => f[k] == null);
  if (absent.test(sentence)) return gone.length
    ? rule(SUPPORTED, `Correct: you did not enter ${optionalFields[gone[0]]}.`)
    : rule(CONTRADICTED, `You did enter ${optionalFields[mentioned[0]] ?? 'the ' + mentioned[0]}.`);
  if (gone.length) return rule(UNSUPPORTED, `You did not enter ${optionalFields[gone[0]]}, so this has no source.`);
  return null;
}

// Advice is not a claim about the trade, so there is nothing to mark right or wrong.
const aside = /^(?:I |I'm |I've |I'd |I can't |I haven't |As an AI|These (?:figures|numbers) (?:are|come) from|This is not (?:financial |investment )?advice)/i;
const advice = /^(?:[A-Z][\w\s/&'-]{2,34}:\s*)?(?:(?:so|also|first|then|and|but|always|finally|instead|for now),?\s+)?(?:please |just |simply )?(?:check|confirm|consider|use|skip|look|decide|make sure|don't|do not|never|ask|talk|speak|start|practi[cs]e|paper[- ]?trade|keep|avoid|verify|remember|plan|set|watch|think|read|learn|review|know|be sure|be careful|treat|stick|size|write|compare|only (?:use|risk|buy))\b/i;

// ---------- the language model ----------
// nli(premise, hypothesis) resolves to {entailment, neutral, contradiction}.
// Small models often read an unrelated fact as a conflict, so the model can back a sentence but never marks one wrong.
export const limits = { entail: 0.6 };

async function readWithModel(sentence, evidence, nli) {
  let best = { entailment: -1 };
  for (const e of evidence) { const r = await nli(e.text, sentence); if (r.entailment > best.entailment) best = { e, ...r }; }
  return best;
}

/** `extra` holds a table row when the claim came from one. */
export async function checkSentence(sentence, f, evidence, nli, mode = 'full', extra = {}) {
  const found = readNumbers(sentence), counts = countsIn(sentence, f);
  const scene = mode === 'model' || mode === 'numbers' ? null : extra.row ? checkRow(sentence, extra.row, found, f) : checkScene(sentence, found, f);
  const settled = new Map((scene?.numbers ?? []).map(n => [n.at, n]));
  const { parts, error } = checkSums(sentence, found, f), sum = error ?? checkCompare(sentence, found);
  const numbers = found.map(n => settled.get(n.at) ?? { ...n, ...checkNumber(sentence, n, f, counts, mode === 'model' ? null : parts.get(n.at)) });
  for (const n of scene?.numbers ?? []) if (!numbers.includes(n)) numbers.push(n);
  if (sum && mode !== 'model') { const n = numbers.find(x => x.at === sum.n.at); if (n && n.verdict !== CONTRADICTED) Object.assign(n, { verdict: CONTRADICTED, why: sum.why, fix: sum.fix, key: undefined, sum: sum.fix || 'compare' }); }
  const bad = numbers.find(n => n.verdict === CONTRADICTED) ?? numbers.find(n => n.verdict === UNSUPPORTED);
  if (mode !== 'model') {
    const trade = mode === 'numbers' || extra.row ? null : tradeRules(sentence, f, counts);
    if (trade?.verdict === CONTRADICTED) return { sentence, ...trade, numbers };
    const known = mode === 'numbers' || extra.row ? null : optionRules(sentence, f);
    if (known?.verdict === CONTRADICTED) return { sentence, ...known, numbers };
    if (scene?.verdict === UNSUPPORTED && known?.verdict === SUPPORTED && !scene.numbers.length && !bad) return { sentence, ...known, numbers };
    if (scene && (scene.verdict === CONTRADICTED || scene.verdict === UNSUPPORTED && bad?.verdict !== CONTRADICTED || !bad)) return { sentence, verdict: scene.verdict, by: 'payoff', why: scene.why, price: scene.price, numbers, row: extra.row };
    if (bad) return { sentence, verdict: bad.verdict, by: 'math', why: bad.why, numbers, row: extra.row };
    if (mode === 'numbers') return { sentence, verdict: SUPPORTED, by: 'math', why: numbers.length ? numbers[0].why : 'No number to check.', numbers };
    const fixed = trade ?? known ?? (!numbers.length && aside.test(plain(sentence)) ? rule(UNSUPPORTED, 'This is the chatbot talking about itself, not your trade.', { topic: 'advice' }) : null) ?? (!numbers.length && advice.test(plain(sentence)) ? rule(UNSUPPORTED, 'This is advice, not a fact about your trade, so there is nothing to check.', { topic: 'advice' }) : null) ?? (numbers.length ? null : wordRules(sentence, f)) ?? (numbers.length && hype.test(sentence) ? wordRules(sentence, f) : null);
    if (fixed) return { sentence, ...fixed, numbers };
  }
  // Matched numbers settle a numeric claim. On the tuning set, letting the model overrule them mostly added false alarms.
  if (numbers.length && mode !== 'model') return { sentence, verdict: SUPPORTED, by: 'math', why: numbers.map(n => n.why).filter((w, i, a) => a.indexOf(w) === i).join(' '), numbers, row: extra.row };
  if (!nli) return { sentence, verdict: UNSUPPORTED, by: 'none', why: 'The language model is off, so this wording was not checked.', numbers };
  const best = await readWithModel(sentence, evidence, nli), model = { entailment: best.entailment };
  if (best.entailment >= limits.entail) return { sentence, verdict: SUPPORTED, by: 'model', why: `Backed by: “${best.e.text}”`, source: best.e.id, model, numbers };
  return { sentence, verdict: UNSUPPORTED, by: 'model', why: 'Nothing in the trade details backs this up.', model, numbers };
}

export async function checkText(trade, text, nli, { mode = 'full', onClaim } = {}) {
  const f = { ...buildFacts(trade), asOf: trade.asOf };
  const evidence = evidenceSentences(f), claims = [];
  for (const { sentence, row } of readClaims(text)) {
    const c = await checkSentence(sentence, f, evidence, nli, mode, { row });
    claims.push(c);
    onClaim?.(c, claims.length);
  }
  const count = v => claims.filter(c => c.verdict === v).length;
  return { facts: f, evidence, claims, counts: { supported: count(SUPPORTED), contradicted: count(CONTRADICTED), unsupported: count(UNSUPPORTED) } };
}
