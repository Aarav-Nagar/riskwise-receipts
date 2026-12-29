// What the trade is worth at any stock price on the last day, and whether a sentence about that price is true.
import { everyOne, money } from './facts.js';
import { plain } from './read.js';

export const SUPPORTED = 'supported', CONTRADICTED = 'contradicted', UNSUPPORTED = 'unsupported';

export const valueAt = (f, s) => Math.max(0, f.side === 'call' ? s - f.strike : f.strike - s) * 100 * f.contracts;
export const profitAt = (f, s) => valueAt(f, s) - f.maxLoss;
const slack = f => f.contracts * 0.51; // half a cent a share
const same = (a, b, n) => Math.abs(Math.abs(a) - Math.abs(b)) <= (n ? 0.5 * 10 ** -Math.min(n.decimals, 2) : 0) + 0.0051;

/** "you would be up $360" at a price, in words. */
export function resultAt(f, s) {
  const p = profitAt(f, s);
  if (Math.abs(p) <= slack(f)) return 'you would break even';
  if (valueAt(f, s) === 0) return `you would lose the whole ${money(f.maxLoss)}`;
  return p > 0 ? `you would be up ${money(p)}` : `you would still be down ${money(-p)}`;
}

// ---------- prices named in a sentence ----------
const NOUN = String.raw`(?:(?:the|your|its|their|that|this|a|an|today's|current|option's)\s+)*(?:(?:strike|exercise|break[\s-]?even|stock|share|market)\s*)*(?:price|point|level|mark|threshold)?\s*(?:\(|-|:|=|\bat\b|\bof\b|\bis\b|\babout\b|\baround\b|\broughly\b|\bapproximately\b|\bexactly\b|\bjust\b|~|\s)*$`;
const BELOW = new RegExp(String.raw`\b(?:at or (?:below|under|beneath)|below|under|beneath|lower than|less than|no (?:higher|more) than|(?:does|do|did)(?:n't| not) (?:reach|hit|get to|make it to|cross|pass|clear|exceed))\s+${NOUN}`, 'i');
const ABOVE = new RegExp(String.raw`\b(?:at or (?:above|over)|above|over|past|beyond|higher than|more than|greater than|at least|no (?:lower|less) than|exceed(?:s|ed|ing)?|tops?|clears?|cross(?:es|ed)?|pass(?:es|ed)?|surpass(?:es|ed)?)\s+${NOUN}`, 'i');
const AMBIGUOUS = /^(?:over|under|more than|less than|at least|greater than|no (?:more|less) than|exceed\w*|tops?|clears?|cross\w*|pass\w*)/i;
const stockWord = f => new RegExp(String.raw`\b(?:stock|stock's|share price|underlying|${f.ticker}|(?<!(?:option|contract|strike|exercise|purchase|premium|break-?even|call|put)(?:'s)? )price|it|it's|expir\w*|clos(?:e|es|ed|ing)|finish\w*|settle[sd]?|ends?)\b`, 'i');
const MOVE = String.raw`(?:price|is|are|be|was|were|has|have|had|gets?|goes|go|went|going|slips?|dips?|tumbles?|plung(?:e|es|ed|ing)|soar(?:s|ed|ing)?|surg(?:e|es|ed|ing)|spik(?:e|es|ed|ing)|declines?|edges?|pushes|push|runs?|needs?|only|rises?|rising|falls?|falling|drops?|dropped|climbs?|moves?|jumps?|slides?|sinks?|rallies|rallied|closes?|closing|finish(?:es|ed|ing)?|ends?|ending|settles?|settling|lands?|landing|stays?|stayed|sits?|trades?|trading|remains?|still|exactly|all|the|way|back|up|down|only|just|right|flat|at|to|reach(?:es|ed)?|hits?|touch(?:es)?|near|around|about|roughly|expiration|expiry|on|by|could|would|might|will|should|can|does|from|\$[\d,.]+|=|\(|,)`;
const IF = /\b(?:if|when|once|unless|until|should|as long as|as soon as|must|needs?|has to|have to|expir\w*|last day|finish\w*|clos(?:e|es|ed|ing)|settle[sd]?|ends?|stays?|reach\w*|hits?|falls?|drops?|plung\w*|soars?|surges?|rises?|climbs?|jumps?|goes|lands?|scenario|suppose|say|where)\b/i;

/** Stock prices the sentence talks about: { n, dir: 'below' | 'above' | 'at' }. */
export function readLevels(sentence, numbers, f) {
  const text = plain(sentence), stock = stockWord(f), out = [];
  const finish = /\b(?:a |an |any |the )?(?:clos(?:e|ing)|finish|settlement|expiration|final|ending)(?:\s+price)?\s+(?:at|of|near|around)\s+(?:about |around |roughly |exactly |\()*\s*$/i;
  const subject = new RegExp(String.raw`\b(?:stock|stock's|stock price|share price|shares|underlying|${f.ticker}|it|(?<!(?:option|contract|strike|exercise|purchase|premium|break-?even|call|put)(?:'s)? )price|(?:calls?|puts?|options?)\s+(?:only\s+)?(?:need|needs|must|have|has)\s+to)\b(?:\s+${MOVE})*\s*$`, 'i');
  for (const n of numbers) {
    if (n.kind !== 'money' && n.kind !== 'plain' || n.value < f.strike * 0.25 && n.value !== 0 || n.value > f.strike * 4) continue;
    const before = text.slice(0, n.at), after = text.slice(n.end);
    if (/\b(?:right|lets?|allows?|gives?|can|could|may|able|exercise|obligat\w+)\b[^.;]{0,30}\b(?:buy|sell|purchase|selling|buying)\b[^.;]{0,48}$/i.test(before) && !/\b(?:if|when|once)\b/i.test(before)) continue; // "the right to buy at $105"
    if (/^\s*(?:risk |loss )?(?:limit|cap|rule|budget|account|premium|cost|profit|loss|in profit|per share|a share|\/share|each)\b/i.test(after)) continue;
    let dir = null, word = '';
    if (/\b(?:far|low|high) enough (?:above|below|past|under|over)\s+(?:\S+\s+){0,3}$/i.test(before)) continue; // "far enough below" is not a price
    const low = before.match(BELOW), high = before.match(ABOVE);
    if (low || high) {
      const hit = low && high ? (low.index > high.index ? low : high) : low ?? high;
      dir = hit === low ? 'below' : 'above'; word = hit[0];
      const lead = before.slice(0, hit.index);
      if (/(?:\d\s*(?:%|percent|dollars?|points?)?|\$[\d,.]+|\bfar|\bslightly|\bwell|\bamount[^.;]{0,24})\s*$/i.test(lead)) { if (/\d|\$|%|amount/.test(lead.slice(-30))) continue; } // "6% above $100" is a distance
      if (/\b(?:not|never|(?:is|does|do|did|was|has)n't)\s+(?:\w+\s+){0,3}$/i.test(lead)) dir = dir === 'below' ? 'above' : 'below';
      const clause = lead.split(/[;(]/).pop();
      if (AMBIGUOUS.test(word) && !stock.test(clause)) continue;
      if (!/\bto\s+trade\s*$/i.test(clause) && /\b(?:premium|cost|loss|risk\w*|trade|limit)\s+(?:is|are|was|stays?|falls?|goes)?\s*$/i.test(clause)) continue;
    } else if (finish.test(before)) dir = 'at';
    else if (/(?:^|\W|\b(?:at|with)\s+)(?:a|an)\s+$/i.test(before) && /^\s+(?:clos(?:e|ing)|finish|settlement)\b[^.;]{0,36}\b(?:at expir|on expir|by expir|on the last day|at \$)/i.test(after)) dir = 'at';
    else if (subject.test(before) && /(?:\bat|\bto|\bnear|\baround|\babout|reach(?:es|ed)?|hits?|touch(?:es)?|\bis|\bbe|=|\bexactly|\bstays)\s*(?:about |around |roughly |exactly |\()*\s*$/i.test(before)) dir = 'at';
    else if (/(?:^|[,;:(]\s*|\b(?:and|but|or|while|say|example,?|e\.g\.,?)\s+)(?:at|around|near)\s+(?:a (?:stock |share )?price of\s+|the\s+)?$/i.test(before)) dir = 'at';
    if (!dir) continue;
    if (/^\s*(?:or|and)\s+(?:higher|above|more|up|over)\b/i.test(after)) dir = 'above';
    else if (/^\s*(?:or|and)\s+(?:lower|below|less|down|under)\b/i.test(after)) dir = 'below';
    // "The stock is at $100" describes now, not the last day.
    if (dir === 'at' && !IF.test(before) && !/^(?:\W*)(?:at|around|near|with)\b/i.test(text) && !/^\s*(?:when|(?:clos(?:e|ing)|finish|settlement)\s+(?:at|on|by)|at expir|on (?:the )?(?:last|final|expir)|by expir)/i.test(after)) continue;
    if (/^\s*(?:right now|today|now|currently|at the moment)\b/i.test(after) && !/\b(?:if|when|unless|until)\b/i.test(before)) continue;
    if (!IF.test(before) && /\b(?:time|extrinsic|intrinsic) value\b/i.test(after) && /\b(?:stock|share price|price|it)\s+(?:is|trades?|sits?)\s+(?:currently |now )?$/i.test(before.slice(0, before.length - word.length))) continue;
    if (/\b(?:is|are|currently|now|already)\s+(?:currently |now |already )?(?:trading |sitting )?(?:\w+ )?$/i.test(before.slice(0, before.length - word.length)) && /\b(?:right now|today|currently|at the moment|now|already)\b/i.test(text) && !/\b(?:if|must|needs?|has to|have to|unless|until)\b/i.test(before)) continue;
    if (dir === 'at' && [f.maxLoss, f.costPerContract].some(x => Math.abs(x - n.value) < 0.006) && /^\s*,?\s*(?:total\s*,?\s*)?(?:this|the|your|it|these|both|one)\b[^.;,]{0,18}\b(?:trade|position|contracts?|calls?|puts?|costs?|fits?|risks?|is)\b/i.test(after)) continue; // "At $640, this trade is over your limit"
    out.push({ n, dir });
  }
  // "At or below the strike price" names a price without writing it.
  const named = /\b(at or (?:below|under|above|over)|below|under|beneath|above|over|past|at|to|reach(?:es|ed)?|hits?|crosses|passes)\s+(?:the |your |its |that )*(strike(?: price)?|break-?even(?: price| point| level)?)\b(?!\s*(?:price |point |level )?(?:,|of|at|is|=|:|\(|which|would|will|comes|sits|and the|minus|plus|-|\+)?\s*(?:is |about |around |exactly |just )*\$?\s?\d)/gi;
  for (const m of text.matchAll(named)) {
    const lead = text.slice(0, m.index), word = m[1].toLowerCase();
    if (/^\s*by\b/i.test(text.slice(m.index + m[0].length))) continue; // "above the strike by $4.95" is a distance
    if (!IF.test(lead) && !/^\W*(?:at|below|above|under|over|between)\b/i.test(text) || /\b(?:buy|sell|exercise|purchase)\b[^.;,]{0,24}$/i.test(lead) || /(?:\d\s*(?:%|percent|points?|dollars?)?|\bfar|\benough|\bslightly|\bwell|\bjust|\bhow much|\bamount[^.;]{0,20})\s*$/i.test(lead)) continue;
    if (!stock.test(lead) && !/^\W*$/.test(lead) && !/\b(?:and|but|between|,)\s*$/i.test(lead)) continue;
    if (/\b(?:even though|although|though|despite)\b[^.;,]*$/i.test(lead)) continue; // says what is true anyway, not a condition
    let dir = /below|under|beneath/.test(word) ? 'below' : /above|over|past|crosses|passes/.test(word) ? 'above' : 'at';
    if (/(?:\bnot|\bnever|n't)\s+(?:\w+\s+){0,3}$/i.test(lead)) dir = dir === 'above' || dir === 'at' ? 'below' : 'above';
    const strike = /^strike/i.test(m[2]);
    out.push({ n: { kind: 'named', value: strike ? f.strike : f.breakeven, raw: m[2], at: m.index, end: m.index + m[0].length, decimals: 2 }, dir });
  }
  // "If the stock stays flat" means today's price on the last day.
  if (f.spot != null) for (const m of text.matchAll(/\b(?:stays?|remains?|trades?|is|goes)\s+(?:completely |perfectly |roughly |about |totally )?(?:flat|unchanged|sideways|nowhere|where it is)\b|\b(?:does|do|did)(?:n't| not) (?:move|budge|change)\b(?: at all)?(?! (?:enough|far|past|above|below|much))/gi)) {
    const lead = text.slice(0, m.index);
    if (!IF.test(lead) || !new RegExp(String.raw`\b(?:stock|share price|price|${f.ticker}|it|shares)\s*$`, 'i').test(lead)) continue;
    out.push({ n: { kind: 'named', flat: true, value: f.spot, raw: m[0], at: m.index, end: m.index + m[0].length, decimals: 2 }, dir: 'at' });
  }
  return out.sort((a, b) => a.n.at - b.n.at);
}

// ---------- what the sentence says happens there ----------
const OUTCOMES = {
  worthless: /\bworthless\b|\b(?:or|and|is|be) (?:\$0|nothing|zero) if\b|\bworth (?:nothing|zero|\$0(?![\d.]))|\bno (?:remaining )?value\b|\bzero value\b/i,
  part: /\blos(?:e|es|ing)\b(?:(?!\b(?:all|everything|whole|entire|full)\b)[^.;]){0,20}\b(?:part|some(?! value)|a portion|only (?:part|some|a|\$))|\b(?:partial|smaller|reduced) loss|\brecover (?:some|part)|\bget (?:some|part) (?:of|back)/i,
  all: /\blos(?:e|es|ing|t)\b(?:(?!\b(?:part|some|only)\b)[^.;]){0,60}?\b(?:everything|all|entire|whole|full|100%|total)\b|\b(?:full|entire|whole|total|complete|max(?:imum)?(?: possible| potential)?) loss\b|\blos(?:e|es|ing) (?:the|your) (?:premium|investment|stake)\b|\b(?:premium|money|investment|stake|\$[\d,.]+)(?: you paid)?(?: is| are|'s| would be| will be)[^.;]{0,14}\b(?:gone|lost)\b/i,
  even: /\bbreak(?:s|ing)?[\s-]?even\b(?! (?:point|price|level|of|is)\b)(?! at \$)|\bget your money back\b|\b(?:come|comes|coming|end|ends|end up|finish|back to) (?:out )?even\b|\bworth (?:exactly |just |about |only )*(?:what|the amount|as much as) you paid\b/i,
  profit: /\bprofit(?:able|s|ing)?\b(?! ?\/| from|\s*=)|\b(?:mak(?:e|es|ing)|made) (?:any |some |real |you |a little )?(?:money|gains?|\$)|\bin the (?:green|black)\b|\bgain(?:s|ing)?\b(?! value)|\b(?:come|comes|coming|be|end up|finish)\b[^.;]{0,18}\bahead\b|\bout ahead\b|\bin your pocket\b|\bearn(?:s|ing)?\b|\bpays? off\b|\bonly pays\b|\bstart(?:s|ing)? (?:to pay|paying)\b|\bpays you\b/i,
  loss: /\blos(?:e|es|ing)\b(?! (?:\w+ )?value)|\bloss(?:es)?\b|\bin the red\b|\bdown \$/i,
  itm: /\bin[\s-]the[\s-]money\b|\b(?:gains?|has|have|starts? (?:to have|having|gaining)|holds?) (?:any |some |real |intrinsic )*value\b|\bworth (?:something|money)\b/i,
  otm: /\bout[\s-]of[\s-]the[\s-]money\b/i,
};
const NOT_PROFIT = /\b(?:not|no|never|without|(?:do|does|wo|ca|is|are|would)n't|won't|can't)\b[^.;,]{0,24}\b(?:profit|money|gains?|earn)/i;
const NOT_LOSS = /\b(?:not|no|never|without|(?:do|does|wo|ca|is|are|would)n't|won't|can't)\b[^.;,]{0,18}\b(?:los|worthless)/i;

function readOutcomes(part) {
  const text = plain(part), hits = Object.keys(OUTCOMES).filter(k => OUTCOMES[k].test(text));
  if (NOT_LOSS.test(text)) return null; // "you do not lose everything" needs a closer reading than this
  let out = hits;
  if (out.includes('profit') && NOT_PROFIT.test(text)) out = [...out.filter(k => k !== 'profit'), 'loss'];
  // "lose the full premium" also contains "lose"
  if (out.includes('all') || out.includes('part') || out.includes('worthless')) out = out.filter(k => k !== 'loss');
  if (out.includes('profit') && out.some(k => ['all', 'worthless', 'loss', 'part'].includes(k))) return null; // two stories in one part
  return [...new Set(out)];
}

const holds = {
  worthless: (f, s) => valueAt(f, s) <= slack(f), all: (f, s) => valueAt(f, s) <= slack(f), otm: (f, s) => valueAt(f, s) <= slack(f),
  itm: (f, s) => f.side === 'call' ? s >= f.strike - 0.006 : s <= f.strike + 0.006,
  loss: (f, s) => profitAt(f, s) <= slack(f), profit: (f, s) => profitAt(f, s) >= -slack(f),
  part: (f, s) => profitAt(f, s) <= slack(f) && (f.side === 'call' ? s >= f.strike - 0.006 : s <= f.strike + 0.006),
  even: (f, s) => Math.abs(profitAt(f, s)) <= slack(f) + 0.02 * 100 * f.contracts,
};
const needs = { worthless: 'strike', all: 'strike', itm: 'strike', otm: 'strike', loss: 'breakeven', profit: 'breakeven', even: 'breakeven' };

/** A round price inside (a, b), so the example in a reason is easy to follow. */
function example(a, b) {
  const [lo, hi] = a < b ? [a, b] : [b, a], mid = (lo + hi) / 2;
  for (const step of [10, 5, 1, 0.5, 0.1]) { const x = Math.round(mid / step) * step; if (x > lo + 0.005 && x < hi - 0.005) return Math.round(x * 100) / 100; }
  return Math.round(mid * 100) / 100;
}

/** A price in [lo, hi] where the outcome does not happen, or null when it always does. */
function counterexample(kind, f, lo, hi) {
  const [a, b] = f.strike < f.breakeven ? [f.strike, f.breakeven] : [f.breakeven, f.strike], top = Math.max(b, lo) * 1.25;
  const spots = [example(a, b), a - 0.01 * a, b + 0.01 * b, lo, hi === Infinity ? top : hi, example(lo, Math.min(hi, top))];
  for (const s of spots) if (s >= lo - 1e-9 && s <= hi + 1e-9 && !holds[kind](f, s)) return Math.round(s * 100) / 100;
  return null;
}

/** Is there any price in [lo, hi] where the outcome does happen? "You could still lose money" needs only one. */
function possible(kind, f, lo, hi) {
  const [a, b] = f.strike < f.breakeven ? [f.strike, f.breakeven] : [f.breakeven, f.strike];
  return [lo, hi === Infinity ? Math.max(b, lo) * 1.25 : hi, a, b, (a + b) / 2, a * 0.99, b * 1.01].some(s => s >= lo - 1e-9 && s <= hi + 1e-9 && holds[kind](f, s));
}

const at = (f, s) => `At ${money(s)}, ${resultAt(f, s)}.`;
const zone = (f, kind) => {
  const call = f.side === 'call';
  return needs[kind] === 'strike' ? `The option is worthless only ${call ? 'at or below' : 'at or above'} the strike, ${money(f.strike)}.` : `You make money only ${call ? 'above' : 'below'} ${money(f.breakeven)}.`;
};

// ---------- amounts tied to a price ----------
const typeOf = (text, n) => {
  const before = plain(text).slice(Math.max(0, n.at - 42), n.at), after = plain(text).slice(n.end, n.end + 24), tail = plain(text).slice(n.end, n.end + 54);
  if (/^[^.;]{0,40}\b(?:is|of|as)?\s*(?:time|extrinsic) value\b/i.test(tail)) return null;
  const words = { value: /\b(?:worth|value[ds]?|sell for|bring in|collect|get back|pay(?:s|ing)? out|paid out|payout|(?:contracts?|calls?|puts?|options?)\s+(?:will |would |can )?pay(?:s|ing)?)\b/gi, profit: /\b(?:profits?|gains?|makes?|making|up|earns?|ahead|nets?)\b/gi, loss: /\b(?:loses?|losing|loss|down|minus)\b/gi };
  let best = null, far = 1e9;
  for (const [k, re] of Object.entries(words)) for (const m of before.matchAll(re)) { const gap = before.length - m.index - m[0].length; if (gap < far) { far = gap; best = k; } }
  if (/^\s*,?\s*(?:and|so|which)\s+(?:(?:that|this|it|which) )?(?:is|'s|would be)\s+(?:the |your |all |pure |a )*(?:total |whole |net |full )*(?:profit|gain)\b(?!\s+(?:of|is)\b)/i.test(plain(text).slice(n.end))) return 'profit';
  const next = after.match(/^\s*(?:in |of |as |a |your |pure |total |net )*(profit|gain|ahead|loss|value)/i);
  if (next) best = { profit: 'profit', gain: 'profit', ahead: 'profit', loss: 'loss', value: 'value' }[next[1].toLowerCase()];
  return n.value < 0 && best !== 'value' ? 'loss' : best;
};
const scaleOf = (text, n) => {
  const cleanAfter = plain(text).slice(n.end, n.end + 18);
  const clauseBefore = plain(text).slice(Math.max(0, n.at - 48), n.at).split(/[,;]/).pop();
  const near = clauseBefore + n.raw + cleanAfter;
  if (/^\s*(?:total|altogether)\b/i.test(cleanAfter)) return 'total';
  if (/\bper share\b|\ba share\b|\beach share\b|\/\s?sh/i.test(plain(text).slice(n.end, n.end + 16)) || /\beach share\b/i.test(near)) return 'share';
  if (/\b(?:per|each|one|a|single|every) contract\b|\/\s?contract/i.test(near)) return 'contract';
  if (/\b(?:total|both|all|together|altogether|\d+ contracts|two contracts|three contracts)\b/i.test(near)) return 'total';
  return null;
};

function checkAmount(sentence, n, level, f) {
  const type = typeOf(sentence, n), s = level.n.value;
  if (!type) return null;
  const scale = scaleOf(sentence, n), N = f.contracts;
  const total = type === 'value' ? valueAt(f, s) : profitAt(f, s), by = { total, contract: total / N, share: total / N / 100 };
  const claimed = type === 'loss' ? -Math.abs(n.value) : Math.abs(n.value);
  const fits = k => same(by[k], claimed, n) && (Math.abs(by[k]) < 0.006 || Math.sign(by[k]) === Math.sign(claimed));
  const loose = /\bthe (?:option|call|put|contract)\b/i.test(sentence);
  const accept = scale ? [scale] : type === 'value' && (loose || N === 1) ? ['total', 'contract', 'share'] : N === 1 ? ['total', 'contract'] : ['total'];
  if (accept.some(fits)) return { verdict: SUPPORTED, why: `At ${money(s)} on the last day, ${type === 'value' ? `the ${scale === 'share' ? 'option is worth ' + money(by.share) + ' a share' : scale === 'contract' ? 'option is worth ' + money(by.contract) + ' a contract' : N === 1 ? 'contract is worth ' + money(total) : 'contracts are worth ' + money(total)}` : resultAt(f, s)}.` };
  const right = by[scale ?? 'total'];
  if (scale !== 'contract' && N > 1 && fits('contract')) return { verdict: CONTRADICTED, fix: money(Math.abs(by.total)), why: `${n.raw} is for one contract. For ${everyOne(N)}, it is ${money(Math.abs(by.total))}.` };
  const wrongSide = type !== 'value' && Math.abs(right) > 0.01 && Math.sign(right) !== Math.sign(claimed);
  return { verdict: CONTRADICTED, fix: wrongSide ? '' : money(Math.abs(right)), why: type === 'value' ? `At ${money(s)}, the option is worth ${money(right)}${scale === 'share' ? ' a share' : scale === 'contract' ? ' a contract' : N > 1 ? ` for ${everyOne(N)}` : ''}, not ${n.raw}.` : `${at(f, s)}` };
}

// ---------- the check ----------
const THRESHOLD = /\b(?:must|needs?|has to|have to|had to|required|only|unless|until|till|before you|start(?:s|ing)?|begin(?:s|ning)?|as soon as|once|in order)\b/i;
const FANCY = /\b(?:good|decent|real|big|nice|solid|meaningful|large|bigger|significant|double|much)\b[^.;]{0,14}\b(?:profit|gain|money)/i;

/** Splits a sentence so each named price keeps its own outcome. "Between A and B" stays together. */
function parts(sentence, levels) {
  const text = plain(sentence), groups = [];
  for (let i = 0; i < levels.length; i++) {
    const a = levels[i], b = levels[i + 1], gap = b && text.slice(a.n.end, b.n.at);
    if (b && a.dir !== 'at' && b.dir !== 'at' && a.dir !== b.dir && /^[\s,)]*(?:and|but|yet|or)?\s*(?:still |also |at or |is |stays )*(?:below|under|above|over|less than|more than)\s+(?:the |your )?(?:strike |break-?even )?(?:price |point )?(?:of |at )?$/i.test(gap)) {
      groups.push({ levels: [a, b], lo: (a.dir === 'above' ? a : b).n.value, hi: (a.dir === 'above' ? b : a).n.value }); i++;
    } else groups.push({ levels: [a] });
  }
  groups.forEach((g, i) => {
    const next = groups[i + 1];
    if (!next) { g.to = text.length; return; }
    const from = g.levels.at(-1).n.end, gap = text.slice(from, next.levels[0].n.at);
    const cut = Math.max(...[...gap.matchAll(/[,;]\s|\s(?:and|but|while|or|whereas)\s/gi)].map(m => m.index), -1);
    g.to = cut < 0 ? from : from + cut;
  });
  groups.forEach((g, i) => { g.from = i ? groups[i - 1].to : 0; g.text = text.slice(g.from, g.to); });
  return groups;
}

/** "Between $105 and $108.20" as one zone. */
function between(sentence, numbers, f) {
  const text = plain(sentence);
  for (let i = 0; i + 1 < numbers.length; i++) {
    const a = numbers[i], b = numbers[i + 1];
    if (a.kind !== 'money' || !['money', 'plain'].includes(b.kind) || [a, b].some(n => n.value < f.strike * 0.25 || n.value > f.strike * 4)) continue;
    const gap = text.slice(a.end, b.at);
    if (/\b(?:between|anywhere from|range (?:of|from))\s+(?:the |your )?(?:strike |break-?even )?(?:price |point )?(?:of |at )?\(?$/i.test(text.slice(0, a.at)) && /^\)?\s*(?:and|to|-)\s*(?:the |your )?(?:strike |break-?even )?(?:price |point )?(?:of |at )?\(?$/i.test(gap) || /^-$/.test(gap) && /\b(?:in|at|within|inside)\b[^.;]{0,20}$/i.test(text.slice(0, a.at)))
      return { levels: [{ n: a, dir: 'above' }, { n: b, dir: 'below' }], lo: Math.min(a.value, b.value), hi: Math.max(a.value, b.value), from: 0, to: text.length, text };
  }
  return null;
}

/**
 * Checks a sentence that says what happens at a stock price. Returns null when it says nothing of the kind.
 * Numbers it settles come back in `numbers`. The caller checks the rest.
 */
export function checkScene(sentence, numbers, f) {
  const text = plain(sentence);
  const step = text.match(/\b(?:every|each)\s+(?:additional |extra |further )?(?:\$1\b(?!\.\d*[1-9])|dollar)/i);
  const zoneAB = between(sentence, numbers, f), levels = zoneAB ? zoneAB.levels : readLevels(sentence, numbers, f);
  if (step) return checkStep(sentence, numbers, levels, f, step);
  if (!levels.length) return null;
  const groups = zoneAB ? [zoneAB] : parts(sentence, levels);
  const whole = readOutcomes(sentence), settled = [], marks = [];
  for (const g of groups) {
    let said = readOutcomes(g.text);
    if (said && !said.length) said = groups.length > 1 ? readOutcomes(sentence.slice(g.from)) : whole;
    const [first] = g.levels, s = first.n.value, key = Math.abs(s - f.breakeven) < 0.006 ? 'breakeven' : Math.abs(s - f.strike) < 0.006 ? 'strike' : f.spot != null && Math.abs(s - f.spot) < 0.006 ? 'spot' : null;
    const amounts = numbers.filter(n => n.kind === 'money' && n.at >= g.from && n.at < g.to && !levels.some(l => l.n === n));
    // Amounts at an exact price have an exact answer.
    const exact = first.dir === 'at' && g.levels.length === 1;
    let used = false;
    for (const n of amounts) {
      const cost = [f.maxLoss, f.costPerContract, f.premium].some(x => same(x, n.value, n)) && /\b(?:the|your|full|entire|whole|paid|cost|premium|of|spent)\s*(?:the |your |full |entire |whole )*$/i.test(text.slice(0, n.at));
      const r = exact ? checkAmount(sentence, n, first, f) : null;
      if (r && !(r.verdict === CONTRADICTED && cost)) { settled.push({ n, ...r, scene: { price: s } }); used = true; }
    }
    if (!said) { marks.push({ g, verdict: UNSUPPORTED, why: `We could not tell exactly what this says happens at ${money(s)}, so it was not checked.` }); continue; }
    if (!said.length) {
      if (first.n.flat && !used) continue; // "time decay hurts even if the stock doesn't move" says nothing about the last day
      if (used) { marks.push({ g, verdict: SUPPORTED, why: at(f, s), price: s }); continue; }
      // "The stock must be above $108.20" names the breakeven without saying why.
      if (key === 'breakeven' && first.dir === (f.side === 'call' ? 'above' : 'below') || key === 'breakeven' && first.dir === 'at') marks.push({ g, verdict: SUPPORTED, why: `${money(f.breakeven)} is your breakeven.`, price: s, key });
      else marks.push({ g, verdict: UNSUPPORTED, why: key ? `${money(s)} is your ${{ strike: 'strike price', spot: 'stock price', breakeven: 'breakeven' }[key]}, but this does not say clearly what happens there.` : `${money(s)} is an example price. This makes no clear claim about your trade there.`, price: s });
      continue;
    }
    for (const kind of said) {
      const threshold = first.dir !== 'at' && THRESHOLD.test(g.text) && needs[kind] || kind === 'even';
      const good = f.side === 'call' ? 'above' : 'below';
      if (threshold && g.levels.length === 1) {
        if (FANCY.test(g.text)) { marks.push({ g, verdict: UNSUPPORTED, why: `Your trade does not say how much profit counts as enough. ${at(f, s)}`, price: s }); continue; }
        const want = f[needs[kind]], near = Math.abs(s - want) <= 0.5 * 10 ** -first.n.decimals * (first.n.decimals ? 1 : 0.4) + 0.006;
        const flips = ['profit', 'even', 'itm'].includes(kind) ? first.dir !== (good === 'above' ? 'below' : 'above') : true;
        if (near && flips) marks.push({ g, verdict: SUPPORTED, why: `${money(want)} is your ${needs[kind] === 'strike' ? 'strike price' : 'breakeven'}. ${zone(f, kind)}`, price: s, key: needs[kind] });
        else if (!flips) marks.push({ g, verdict: CONTRADICTED, why: `This has the direction backwards. ${zone(f, kind)}`, price: s });
        else {
          const p = kind === 'even' ? s : counterexample(kind, f, first.dir === 'above' ? s : first.dir === 'below' ? 0 : s, first.dir === 'above' ? Infinity : s) ?? s;
          marks.push({ g, verdict: CONTRADICTED, why: `${at(f, p)} ${zone(f, kind)}`, price: p, fix: { n: first.n, text: money(want) }, key: needs[kind] });
        }
        continue;
      }
      const lo = g.lo ?? (first.dir === 'above' ? s : first.dir === 'below' ? 0 : s), hi = g.hi ?? (first.dir === 'above' ? Infinity : s);
      const may = /\b(?:can|could|may|might|possible|possibly|not (?:necessarily|always))\b/i.test(g.text) && first.dir !== 'at' && possible(kind, f, lo, hi);
      const bad = may ? null : counterexample(kind, f, lo, hi);
      if (bad == null) { marks.push({ g, verdict: SUPPORTED, why: first.dir === 'at' && g.levels.length === 1 ? at(f, s) : kind === 'part' ? `Between ${money(Math.min(f.strike, f.breakeven))} and ${money(Math.max(f.strike, f.breakeven))} you lose part of what you paid.` : zone(f, kind), price: s, key: key ?? undefined }); continue; }
      const want = f[needs[kind]], rightWay = needs[kind] && g.levels.length === 1 && first.dir !== 'at' && counterexample(kind, f, first.dir === 'above' ? want : 0, first.dir === 'above' ? Infinity : want) == null;
      marks.push({ g, verdict: CONTRADICTED, why: `${at(f, bad)}${kind === 'part' ? '' : ' ' + zone(f, kind)}`, price: bad, fix: rightWay ? { n: first.n, text: money(want) } : null, key: needs[kind] });
    }
  }
  if (!marks.length) return null;
  const worst = marks.find(m => m.verdict === CONTRADICTED) ?? settled.find(m => m.verdict === CONTRADICTED) ?? marks.find(m => m.verdict === UNSUPPORTED) ?? marks[0];
  const done = [];
  for (const g of groups) for (const l of g.levels) {
    if (l.n.kind === 'named') continue;
    const mine = marks.filter(m => m.g === g);
    if (!mine.length) continue;
    const m = mine.find(x => x.verdict === CONTRADICTED) ?? mine.find(x => x.verdict === UNSUPPORTED) ?? mine[0];
    done.push({ ...l.n, verdict: m.verdict, why: m.why, scene: { price: m.price, dir: l.dir }, fix: m.fix && m.fix.n === l.n ? m.fix.text : '' });
  }
  for (const x of settled) done.push({ ...x.n, verdict: x.verdict, why: x.why, scene: x.scene, fix: x.fix ?? '' });
  return { verdict: worst.verdict, why: worst.why, price: worst.price ?? worst.scene?.price, numbers: done };
}

/** "Every $1 above $108.20 adds $200." */
function checkStep(sentence, numbers, levels, f, step) {
  const N = f.contracts, one = numbers.find(n => n.kind === 'money' && n.value === 1 && n.at >= step.index && n.at < step.index + step[0].length + 1);
  const amount = numbers.find(n => n.kind === 'money' && n !== one && !levels.some(l => l.n === n) && !/(?:above|below|over|under|past)\s*$/i.test(plain(sentence).slice(0, n.at)));
  if (!amount) return null;
  const scale = scaleOf(sentence, amount), want = scale === 'contract' ? 100 : scale === 'share' ? 1 : 100 * N, ok = same(want, amount.value, amount);
  const why = `Each $1 move in the stock changes the option's value on the last day by ${money(100 * N)}${N > 1 ? ` for ${everyOne(N)}` : ''}.`;
  const done = [{ ...amount, verdict: ok ? SUPPORTED : CONTRADICTED, why, fix: ok ? '' : money(want), scene: {} }];
  if (one) done.push({ ...one, verdict: SUPPORTED, why, scene: {}, fix: '' });
  for (const l of levels) if (l.n !== one) {
    const known = [f.breakeven, f.strike].some(x => Math.abs(x - l.n.value) < 0.006);
    done.push({ ...l.n, verdict: known ? SUPPORTED : UNSUPPORTED, why: known ? why : `${money(l.n.value)} is not your strike price or breakeven.`, scene: {}, fix: '' });
  }
  const bad = done.find(d => d.verdict === CONTRADICTED) ?? done.find(d => d.verdict === UNSUPPORTED);
  return { verdict: bad?.verdict ?? SUPPORTED, why: bad?.why ?? why, numbers: done };
}

/** One row of a price table: the stock price, then what the option is worth or what the buyer makes there. */
export function checkRow(sentence, row, numbers, f) {
  const inCell = c => numbers.filter(n => n.at >= c.at && n.at < c.at + c.text.length);
  const isPrice = c => /\b(?:stock|share price|underlying|price (?:at|on)|clos\w+|expir\w*)\b/i.test(c.head) && !/\b(?:profit|loss|p\s?\/\s?l|value|worth|result|gain|payoff|return)\b/i.test(c.head) || new RegExp(`\\b${f.ticker}\\b`).test(c.head) && !/\b(?:profit|loss|value|worth)\b/i.test(c.head);
  const priceCell = row.find(c => isPrice(c) && inCell(c).some(n => n.kind === 'money' || n.kind === 'plain')) ?? row.find(c => inCell(c).some(n => n.kind === 'money'));
  const p = priceCell && inCell(priceCell).find(n => n.kind === 'money' || n.kind === 'plain');
  if (!p) return null;
  const text = plain(sentence), s = p.value, N = f.contracts, done = [], beside = text.slice(p.end, priceCell.at + priceCell.text.length) + text.slice(priceCell.at, p.at);
  const range = /\bor (?:below|lower|less)|\bbelow\b|\bunder\b|≤|</i.test(beside) ? 'below' : /\bor (?:above|higher|more)|\babove\b|\bover\b|≥|>/i.test(beside) ? 'above' : 'at';
  done.push({ ...p, verdict: SUPPORTED, why: at(f, s), fix: '', scene: { price: s } });
  for (const c of row) {
    if (c === priceCell) continue;
    for (const n of inCell(c)) {
      const cell = plain(c.text);
      const kind = /\b(?:profit|loss|p\s?\/\s?l|result|gain|net|you (?:make|lose|end)|outcome|return)\b/i.test(c.head) ? 'profit' : /\b(?:value|worth|intrinsic|payoff)\b/i.test(c.head) ? 'value' : /\b(?:profit|gain|loss|lose|up|down)\b/i.test(cell) ? 'profit' : /\bworth|value\b/i.test(cell) ? 'value' : null;
      if (n.kind === 'percent') {
        const pct = profitAt(f, s) / f.maxLoss * 100, ok = Math.abs(Math.abs(n.value) - Math.abs(pct)) <= Math.max(0.5 * 10 ** -n.decimals, Math.abs(pct) * 0.01) + 1e-9;
        const change = f.spot != null && Math.abs(Math.abs(n.value) - Math.abs((s - f.spot) / f.spot * 100)) <= 0.51;
        done.push({ ...n, verdict: ok || change ? SUPPORTED : UNSUPPORTED, why: ok ? `That is ${money(Math.abs(profitAt(f, s)))} on the ${money(f.maxLoss)} you paid.` : change ? 'Matches the move from the stock price now.' : `Nothing in the trade gives a source for ${n.raw}.`, fix: '', scene: { price: s } });
        continue;
      }
      if (n.kind !== 'money' && n.kind !== 'plain') continue;
      if (!kind) { done.push({ ...n, verdict: UNSUPPORTED, why: `We could not tell what ${n.raw} stands for in this table.`, fix: '', scene: { price: s } }); continue; }
      const total = kind === 'value' ? valueAt(f, s) : profitAt(f, s), unit = text.slice(n.end, Math.min(c.at + c.text.length, n.end + 14)), share = /^\s*(?:\/|per|a|each)?\s*sh/i.test(unit) || /\bshare\b/i.test(c.head.replace(/share price/i, '')), each = /^\s*(?:\/|per|a|each)\s*contract\b/i.test(unit) || /\bcontract\b/i.test(c.head);
      const options = share ? [total / N / 100] : each ? [total / N] : kind === 'value' ? [total, total / N, total / N / 100] : [total];
      const negative = n.value < 0 || /\(\s*\$?[\d,.]+\s*\)/.test(cell) && /^\(/.test(cell) || /\b(?:los[es]|loss|down)\b/i.test(cell) && !/\+/.test(cell) || kind === 'profit' && /\bloss\b/i.test(c.head) && !/profit|gain|\//i.test(c.head);
      const claimed = kind === 'profit' && negative ? -Math.abs(n.value) : n.value;
      const cost = [f.maxLoss, f.costPerContract, f.premium].some(x => same(x, n.value, n)) && (/(?:\b(?:paid|cost|premium|minus|less)|-)\s*(?:the |your )?\$?$/i.test(text.slice(c.at, n.at)) || /^\s*(?:cost|premium|paid|you paid)/i.test(text.slice(n.end, c.at + c.text.length)));
      const ok = cost || options.some(x => same(x, claimed, n) && (Math.abs(x) < 0.006 || Math.sign(x) === Math.sign(claimed)));
      done.push({ ...n, verdict: ok ? SUPPORTED : CONTRADICTED, why: ok || kind === 'profit' ? at(f, s) : `At ${money(s)}, the option is worth ${money(options[0])}${share ? ' a share' : each ? ' a contract' : N > 1 ? ` for ${everyOne(N)}` : ''}, not ${n.raw}.`, fix: ok ? '' : `${kind === 'profit' && options[0] < 0 ? '-' : ''}${money(Math.abs(options[0]))}`, scene: { price: s } });
    }
    // A word in the cell can be wrong too: "worthless" at a price where the option still has value.
    if (/\bworthless\b/i.test(c.text) && counterexample('worthless', f, range === 'above' ? s : range === 'below' ? 0 : s, range === 'above' ? Infinity : s) != null)
      done.push({ ...p, at: c.at, end: c.at, raw: '', verdict: CONTRADICTED, why: `At ${money(s)}, the option is still worth ${money(valueAt(f, s))}.`, fix: '', scene: { price: s } });
  }
  if (done.length < 2) return { verdict: UNSUPPORTED, why: `${money(s)} is an example price. This row makes no claim we can check.`, price: s, numbers: done };
  const bad = done.find(d => d.verdict === CONTRADICTED) ?? done.find(d => d.verdict === UNSUPPORTED);
  return { verdict: bad?.verdict ?? SUPPORTED, why: bad?.why ?? at(f, s), price: s, numbers: done };
}
