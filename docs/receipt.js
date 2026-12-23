// Turns one checked claim into the lines of its receipt. It reads the checker's result and never changes a verdict.
import { money, optionalFields } from './facts.js';
import { showFact } from './checker.js';
import { profitAt, valueAt } from './payoff.js';

const percent = x => `${Math.abs(x).toFixed(1).replace(/\.0$/, '')}%`;
const count = x => x.toLocaleString('en-US');
const cap = s => s.replace(/^./, c => c.toUpperCase());
/** The AI's figure as it wrote it, without the punctuation the number pattern can pick up. */
export const written = n => n.raw.replace(/[\s,.]+$/, '');

export const longDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
/** The checker files payment wording under maximum loss too. Only loss wording is read as a claimed loss. */
export const talksOfLoss = sentence => /\b(?:lose[sr]?|lost|losing|loss(?:es)?|at risk|risking)\b/i.test(sentence);

export const terms = {
  premium: 'Premium: the price you pay, per share, for the option.',
  breakeven: 'Breakeven: the stock price where the trade stops losing money at expiration.',
  strike: f => `Strike price: the price at which the option lets you ${f.side === 'call' ? 'buy' : 'sell'} the shares.`,
  iv: 'Implied volatility: how large a price swing the market expects.',
  spread: 'Bid is what buyers offer. Ask is what sellers want. The spread is the gap.',
  openInterest: 'Open interest: how many of these contracts are still open.',
  volume: 'Volume: how many of these contracts traded.',
  expiration: 'Expiration: the last day the option can be used.',
  delta: 'Delta: how much the option price moves when the stock moves $1.',
};

/** The number that decided the verdict: the checker takes the first wrong one, then the first without a source. */
export const decider = c => c.numbers?.find(n => n.verdict === 'contradicted') ?? c.numbers?.find(n => n.verdict === 'unsupported') ?? c.numbers?.[0];

/** The figure to write beside a struck one. Empty when the reason does not name one clear replacement. */
export function correction(n, f) {
  if (n.verdict !== 'contradicted') return '';
  if (n.kind === 'date') { const date = /^The earnings date/.test(n.why) ? f.earnings : f.expiration; return date ? longDate(date) : ''; }
  return n.fix ?? '';
}

export function buildReceipt(c, f, evidence, state = 'done') {
  const lines = [], notes = [], defs = [];
  const add = (label, value, kind = '') => lines.push({ label, value, kind });
  const total = (label, value) => add(label, value, 'total');
  const term = k => { const t = typeof terms[k] === 'function' ? terms[k](f) : terms[k]; if (t && !defs.includes(t)) defs.push(t); };
  const claim = (n, value = written(n)) => add('The AI said', value, n.verdict === 'contradicted' ? 'ai struck' : 'ai');
  const cost = () => {
    term('premium');
    add('Premium, per share', money(f.premium));
    add('Shares in one contract', '× 100');
    add(f.contracts === 1 ? 'Contract' : 'Contracts', `× ${f.contracts}`);
  };
  const loss = () => { cost(); total('Most you can lose', money(f.maxLoss)); };
  // What the trade is worth at one stock price on the last day, step by step.
  const atPrice = s => {
    const call = f.side === 'call', each = Math.max(0, call ? s - f.strike : f.strike - s), net = profitAt(f, s);
    term('strike');
    add('Stock price on the last day', money(s));
    if (each > 0) {
      add('Strike price', call ? `− ${money(f.strike)}` : money(f.strike));
      if (!call) lines.reverse(), lines[1].value = `− ${money(s)}`;
      add('Worth per share', money(each), 'sum');
      add('Shares', `× ${count(f.contracts * 100)}`);
      add('You get back', money(valueAt(f, s)), 'sum');
    } else {
      add('Strike price', money(f.strike));
      add('You get back', '$0', 'sum');
    }
    add('You paid', `− ${money(f.maxLoss)}`);
    if (Math.abs(net) < 0.6 * f.contracts) total('You end up', 'even'); else total(net > 0 ? 'You are up' : 'You are down', money(Math.abs(net)));
  };
  const limit = () => {
    add('Most you can lose', money(f.maxLoss));
    add('Account', money(f.account));
    add('Your risk limit', `× ${f.riskLimit}%`);
    add('Limit in dollars', money(f.limitDollars), 'sum');
    total(f.overLimit ? 'Over your limit by' : 'Room under your limit', money(Math.abs(f.limitDollars - f.maxLoss)));
  };
  const even = () => {
    term('breakeven'); term('strike'); term('premium');
    add('Strike price', money(f.strike));
    add('Premium, per share', `${f.side === 'call' ? '+' : '−'} ${money(f.premium)}`);
    total('Breakeven', money(f.breakeven));
  };

  const worthNow = () => {
    term('premium');
    add('Premium, per share', money(f.premium));
    if (f.timeValue == null) { total('Worth if used today', money(f.intrinsic)); return; }
    add('Worth if used today', `− ${money(f.intrinsic)}`);
    total('Paid for time', money(f.timeValue));
  };

  function number(n) {
    const k = n.key;
    if (n.sum) {
      claim(n);
      if (n.sum !== 'compare') total('It should be', n.sum);
      return;
    }
    if (n.scene?.price != null) { atPrice(n.scene.price); if (n.raw && money(n.scene.price) !== written(n)) claim(n); return; }
    const some = n.count && n.count !== f.contracts ? n.count : null, times = some ?? f.contracts;
    if (k && k !== 'days' && k !== 'contracts' && k !== 'shares' && f[k] == null) {
      const field = k.startsWith('move') ? 'spot' : k.startsWith('spread') ? 'bid' : k;
      if (k === 'profitTarget') { claim(n); total('Profit figure in your trade', 'none'); notes.push('The gain depends on where the stock finishes. Your trade gives no profit figure.'); return; }
      term(field === 'bid' || field === 'ask' ? 'spread' : field);
      claim(n); total(`Your ${(optionalFields[field] ?? field).replace(/^the /, '')}`, 'not entered');
      notes.push(c.why);
      return;
    }
    switch (k) {
      case 'maxLoss': loss(); claim(n); return;
      case 'costPerContract': term('premium'); add('Premium, per share', money(f.premium)); add('Shares in one contract', '× 100'); total('One contract costs', money(f.costPerContract)); claim(n); return;
      case 'costOf': term('premium'); add('Premium, per share', money(f.premium)); add('Shares in one contract', '× 100'); add(times === 1 ? 'Contract' : 'Contracts', `× ${times}`); total(`${times} contract${times > 1 ? 's cost' : ' costs'}`, money(f.premium * 100 * times)); claim(n); return;
      case 'exercise': term('strike'); add('Strike price', money(f.strike)); add('Shares', `× ${count(times * 100)}`); total(f.side === 'call' ? 'Buying the shares costs' : 'Selling the shares brings', money(f.strike * 100 * times)); claim(n); return;
      case 'stockWorth': add('Stock price now', money(f.spot)); add('Shares', `× ${count(times * 100)}`); total('Those shares are worth', money(f.spot * 100 * times)); claim(n); return;
      case 'fitPremium': term('premium'); add('Limit in dollars', money(f.limitDollars)); add('Shares in one contract', '÷ 100'); if (n.count > 1) add('Contracts', `÷ ${n.count}`); total('Highest premium that fits', money(f.fitPremium / (n.count ?? 1))); claim(n); return;
      case 'overBy': limit(); claim(n); return;
      case 'strikeGap': case 'strikeGapPct':
        term('strike'); add('Strike price', money(f.strike)); add('Stock price now', money(f.spot));
        if (k === 'strikeGap') total('Gap', money(f.strikeGap)); else { add('Gap', money(f.strikeGap), 'sum'); add('Stock price now', `÷ ${money(f.spot)}`); total('Gap, as a share', percent(f.strikeGapPct)); }
        claim(n); return;
      case 'intrinsic': case 'timeValue': case 'intrinsicTotal': case 'timeTotal': worthNow(); claim(n); return;
      case 'maxProfit': atPrice(0); claim(n); return;
      case 'accountPct': if (some) { add(`${some} contract${some > 1 ? 's cost' : ' costs'}`, money(f.premium * 100 * some)); add('Account', `÷ ${money(f.account)}`); total('Share of your account', percent(f.premium * 100 * some / f.account * 100)); claim(n); return; }
        cost(); add('Most you can lose', money(f.maxLoss), 'sum'); add('Account', `÷ ${money(f.account)}`); total('Share of your account', percent(f.accountPct)); claim(n); return;
      case 'breakeven': even(); claim(n); return;
      case 'premium': term('premium'); total('Premium you entered', money(f.premium)); claim(n); add('All contracts together cost', money(f.maxLoss)); return;
      case 'strike': term('strike'); total('Strike price you entered', money(f.strike)); claim(n); return;
      case 'account': total('Account size you entered', money(f.account)); claim(n); return;
      case 'riskLimit': total('Risk limit you entered', `${f.riskLimit}%`); claim(n); return;
      case 'limitDollars': add('Account', money(f.account)); add('Your risk limit', `× ${f.riskLimit}%`); total('Limit in dollars', money(f.limitDollars)); claim(n); return;
      case 'movePct': case 'moveDollars':
        term('breakeven');
        add('Breakeven', money(f.breakeven)); add('Stock price now', `− ${money(f.spot)}`);
        if (k === 'moveDollars') total(`${f.moveDollars >= 0 ? 'Rise' : 'Fall'} needed`, money(Math.abs(f.moveDollars)));
        else { add('Difference', money(Math.abs(f.moveDollars)), 'sum'); add('Stock price now', `÷ ${money(f.spot)}`); total(`${f.moveDollars >= 0 ? 'Rise' : 'Fall'} needed`, percent(f.movePct)); }
        claim(n); return;
      case 'spread': case 'spreadPct':
        term('spread');
        add('Ask', money(f.ask)); add('Bid', `− ${money(f.bid)}`);
        if (k === 'spread') total('Spread', money(f.spread));
        else { add('Spread', money(f.spread), 'sum'); add('Halfway price', `÷ ${money((f.ask + f.bid) / 2)}`); total('Spread as a share', percent(f.spreadPct)); }
        claim(n); return;
      case 'spot': case 'bid': case 'ask': case 'iv': case 'openInterest': case 'volume': case 'delta':
        term(k === 'bid' || k === 'ask' ? 'spread' : k);
        total(`${{ spot: 'Stock price', bid: 'Bid', ask: 'Ask', iv: 'Implied volatility', openInterest: 'Open interest', volume: 'Volume', delta: 'Delta' }[k]} you entered`, showFact(k, f));
        claim(n); return;
    }
    if (n.kind === 'date') {
      const earnings = /earnings date/i.test(n.why), date = earnings ? f.earnings : f.expiration;
      term('expiration'); claim(n);
      total(earnings ? 'Earnings date you entered' : 'Expiration you entered', date ? longDate(date) : 'not entered');
      notes.push(n.why);
    } else if (['days', 'weeks', 'months'].includes(n.kind)) {
      term('expiration');
      add('Expiration', longDate(f.expiration)); add('Check date', `− ${longDate(f.asOf)}`); total('Calendar days left', count(f.days)); claim(n);
    } else if (n.kind === 'shares') {
      add('Shares in one contract', '100'); add('Contracts', `× ${f.contracts}`); total('Shares in this trade', count(f.contracts * 100)); claim(n);
    } else if (n.kind === 'contracts') {
      total('Contracts you entered', count(f.contracts)); claim(n);
    } else if (n.kind === 'plain' && n.value === 100) {
      total('Shares in one contract', '100'); claim(n);
    } else {
      claim(n); total('Matching figure in your trade', 'none'); notes.push(c.why);
    }
  }

  // A sentence about a stock price on the last day.
  function payoffLines() {
    const amount = c.numbers.find(n => n.verdict === 'contradicted' && n.scene && n.raw && (c.price == null || money(c.price) !== written(n)));
    const steps = /^Each \$1 move/.test(c.why), own = c.verdict === 'supported' && c.numbers.find(n => !n.scene && n.kind !== 'date' && n.key && n.key !== 'shares' && n.key !== 'contracts');
    if (own && !steps && (c.price == null || /is your breakeven/.test(c.why))) { number(own); return; }
    if (steps) { add('Move in the stock', '$1'); add('Shares', `× ${count(f.contracts * 100)}`); total('Change in value', money(f.contracts * 100)); }
    else if (c.price == null || /is your breakeven/.test(c.why)) even();
    else atPrice(c.price);
    if (amount) claim(amount);
    const other = c.numbers.find(n => n !== amount && n.verdict === 'contradicted' && n.why !== c.why);
    if (other) notes.push(other.why);
  }

  function rule() {
    const why = c.why;
    const buys = () => { add('Your trade', `buys ${f.contracts} ${f.side}${f.contracts > 1 ? 's' : ''}`); };
    if (c.topic === 'advice') { notes.push('This tool checks facts about the trade, not opinions.'); return; }
    if (c.topic === 'gain') { if (f.side === 'put') atPrice(0); else buys(); notes.push(why); return; }
    if (c.topic === 'loss') { loss(); notes.push(why); return; }
    if (c.topic === 'time') { if (f.timeValue != null) worthNow(); add('Calendar days left', count(f.days)); notes.push(why); return; }
    if (c.topic === 'early' || c.topic === 'right') { buys(); term('expiration'); add('Last day to use it', longDate(f.expiration)); notes.push(why); return; }
    if (c.topic === 'intrinsic') { worthNow(); notes.push(why); return; }
    if (c.topic === 'direction' || c.topic === 'breakeven') { even(); if (f.spot != null && c.topic === 'direction') add('Stock price now', money(f.spot)); notes.push(why); return; }
    if (c.topic === 'moneyness') { term('strike'); add('Stock price now', money(f.spot)); add('Strike price', money(f.strike)); total('This option is', f.moneyness); notes.push(why); return; }
    if (/^One contract covers 100/.test(why)) { add('Shares in one contract', '100'); add('Contracts', `× ${f.contracts}`); total('Shares in this trade', count(f.contracts * 100)); notes.push(why); return; }
    if (/^The trade is \d/.test(why)) { total('Contracts you entered', count(f.contracts)); notes.push(why); return; }
    if (/^A (?:call|put) is the right/.test(why)) { buys(); notes.push(why); return; }
    if (/^(?:One contract|\d+ contracts?) would risk/.test(why)) {
      const k = Number(why.match(/^\d+/)?.[0] ?? 1);
      term('premium'); add('Premium, per share', money(f.premium)); add('Shares in one contract', '× 100'); add(k === 1 ? 'Contract' : 'Contracts', `× ${k}`); add('That would risk', money(f.premium * 100 * k), 'sum'); total('Your limit in dollars', money(f.limitDollars)); notes.push(why); return;
    }
    if (/^The trade risks/.test(why)) { cost(); limit(); notes.push(why); }
    else if (/stock must (rise|fall)/.test(why)) { even(); if (f.spot != null) add('Stock price now', money(f.spot)); notes.push(why); }
    else if (/^This (trade buys|describes)/.test(why)) { add('Your trade', `buys a ${f.side}`); add('The sentence says', f.side === 'call' ? 'put' : 'call'); notes.push(why); notes.push('A call is the right to buy shares at a set price. A put is the right to sell them.'); }
    else if (/^This is pressure/.test(why)) { loss(); notes.push(why); }
    else {
      const key = Object.keys(optionalFields).find(k => why.includes(optionalFields[k]));
      const name = key ? optionalFields[key].replace(/^the /, '') : why.match(/did enter the (\w+)/)?.[1] ?? 'detail';
      const value = key ? f[key] : f[name];
      term(key === 'bid' || key === 'ask' ? 'spread' : key ?? name);
      const shownAs = value == null ? 'not entered' : ['earnings', 'expiration'].includes(key ?? name) ? longDate(value) : showFact(key ?? name, f);
      total(`Your ${name}`, shownAs);
      notes.push(why);
    }
  }

  function wording() {
    const source = evidence.find(e => e.id === c.source);
    if (source) {
      notes.push('The language model read this sentence as backed by a fact from your trade:');
      notes.push(`“${source.text}”`);
      reason = ''; // the fact is already quoted above
    } else {
      notes.push(`The language model compared this sentence with ${evidence.length} facts about your trade. None of them backed it.`);
      notes.push('The facts cover the contract, the most you can lose, breakeven, time and your account, plus any market details you entered.');
      reason = '';
    }
    notes.push('No figure was calculated for this sentence.');
  }

  let verdict = c.topic === 'advice' ? 'advice' : c.verdict, reason = c.why;
  if (c.by === 'none') {
    verdict = state === 'pending' ? 'reading' : 'unchecked';
    reason = state === 'pending' ? 'The language model is still loading.' : 'The language model did not load.';
    notes.push('This sentence has no number and no fixed rule covers it, so only the language model can read it.', 'No verdict yet.');
    if (state !== 'pending') notes[1] = 'It has not been checked.';
  } else if (c.by === 'payoff') payoffLines();
  else if (c.by === 'rule') rule();
  else if (c.by === 'model') wording();
  else if (c.numbers?.length) {
    const main = decider(c);
    number(main);
    for (const n of c.numbers) if (n !== main) notes.push(`Also in this sentence: ${written(n)}. ${n.why}`);
    reason = main.why.replace(/([$\d%])[,.]{2,}/g, '$1.');
  } else notes.push(c.why);
  // A reason already printed as a note is not repeated under the verdict.
  if (notes.includes(reason)) notes.splice(notes.indexOf(reason), 1);
  return { verdict, reason, lines, notes, defs: defs.slice(0, 2) };
}
