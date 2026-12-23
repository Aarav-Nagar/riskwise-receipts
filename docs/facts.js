// The evidence sheet: every number the checker is allowed to treat as true.
// Single-leg long calls and puts only. No market data is fetched or guessed.

const DAY = 86400000;
const parseDay = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s ?? '')) return NaN;
  const t = Date.parse(s + 'T00:00:00Z');
  return new Date(t).toISOString().slice(0, 10) === s ? t : NaN;
};
const positive = x => typeof x === 'number' && Number.isFinite(x) && x > 0;

export const optionalFields = {
  spot: 'the current stock price',
  iv: 'implied volatility',
  bid: 'the bid price',
  ask: 'the ask price',
  openInterest: 'open interest',
  volume: 'contract volume',
  earnings: 'the next earnings date',
  delta: 'delta',
};

export function validateTrade(t) {
  const errors = [];
  if (!/^[A-Z]{1,6}$/.test(t.ticker ?? '')) errors.push('Ticker must be 1 to 6 capital letters.');
  if (t.side !== 'call' && t.side !== 'put') errors.push('Side must be call or put.');
  for (const key of ['strike', 'premium', 'account'])
    if (!positive(t[key])) errors.push(`${key} must be greater than zero.`);
  if (!Number.isInteger(t.contracts) || t.contracts < 1) errors.push('contracts must be a whole number of at least 1.');
  if (t.side === 'put' && positive(t.strike) && positive(t.premium) && t.premium >= t.strike)
    errors.push('A put premium must be below its strike.');
  const start = parseDay(t.asOf), end = parseDay(t.expiration);
  if (Number.isNaN(start) || Number.isNaN(end)) errors.push('Dates must be valid and written YYYY-MM-DD.');
  else if (end < start) errors.push('Expiration must not be before the check date.');
  for (const key of ['spot', 'iv', 'bid', 'ask', 'riskLimit'])
    if (t[key] != null && !positive(t[key])) errors.push(`${key} must be greater than zero, or left blank.`);
  for (const key of ['openInterest', 'volume'])
    if (t[key] != null && !(Number.isInteger(t[key]) && t[key] >= 0)) errors.push(`${key} must be a whole number, or left blank.`);
  if (positive(t.bid) && positive(t.ask) && t.ask < t.bid) errors.push('Ask must not be below bid.');
  if (t.earnings != null && Number.isNaN(parseDay(t.earnings))) errors.push('Earnings date must be written YYYY-MM-DD, or left blank.');
  return errors;
}

export function buildFacts(t) {
  const errors = validateTrade(t);
  if (errors.length) throw new Error(errors.join(' '));
  const call = t.side === 'call';
  const maxLoss = t.premium * 100 * t.contracts;
  const breakeven = call ? t.strike + t.premium : t.strike - t.premium;
  const days = Math.round((parseDay(t.expiration) - parseDay(t.asOf)) / DAY);
  const limit = t.riskLimit ?? null;
  const f = {
    ticker: t.ticker, side: t.side, strike: t.strike, premium: t.premium, contracts: t.contracts,
    account: t.account, expiration: t.expiration, days, maxLoss, breakeven,
    costPerContract: t.premium * 100,
    accountPct: maxLoss / t.account * 100,
    riskLimit: limit,
    limitDollars: limit == null ? null : t.account * limit / 100,
    overLimit: limit == null ? null : maxLoss > t.account * limit / 100 + 1e-9,
    spot: t.spot ?? null, iv: t.iv ?? null, bid: t.bid ?? null, ask: t.ask ?? null,
    openInterest: t.openInterest ?? null, volume: t.volume ?? null, earnings: t.earnings ?? null,
    movePct: null, moveDollars: null, moneyness: null, spread: null, spreadPct: null, earningsBefore: null,
  };
  if (f.spot != null) {
    f.moveDollars = breakeven - f.spot;
    f.movePct = f.moveDollars / f.spot * 100;
    const gap = call ? f.spot - t.strike : t.strike - f.spot;
    f.moneyness = Math.abs(gap) < 1e-9 ? 'at the money' : gap > 0 ? 'in the money' : 'out of the money';
  }
  if (f.bid != null && f.ask != null) {
    f.spread = f.ask - f.bid;
    f.spreadPct = f.spread / ((f.ask + f.bid) / 2) * 100;
  }
  if (f.earnings != null)
    f.earningsBefore = parseDay(f.earnings) >= parseDay(t.asOf) && parseDay(f.earnings) <= parseDay(t.expiration);
  // Figures a good explanation often adds. Each comes from the inputs above.
  f.maxProfit = call ? null : breakeven * 100 * t.contracts;
  f.overBy = limit == null ? null : Math.abs(maxLoss - f.limitDollars);
  f.fitPremium = limit == null ? null : f.limitDollars / 100;
  f.strikeGap = f.spot == null ? null : Math.abs(t.strike - f.spot);
  f.strikeGapPct = f.spot == null ? null : f.strikeGap / f.spot * 100;
  f.intrinsic = f.spot == null ? null : Math.max(0, call ? f.spot - t.strike : t.strike - f.spot);
  f.timeValue = f.spot == null || f.intrinsic > t.premium ? null : t.premium - f.intrinsic;
  f.missing = Object.keys(optionalFields).filter(k => t[k] == null);
  return f;
}

/** "both contracts", "all 3 contracts" */
export const everyOne = n => n === 2 ? 'both contracts' : `all ${n} contracts`;

export const money = x => {
  const digits = Math.abs(x - Math.round(x)) < 0.005 ? 0 : 2;
  return (x < 0 ? '-$' : '$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const pct = x => Math.abs(x).toFixed(1) + '%';

// Plain sentences the language model reads as its only premises.
export function evidenceSentences(f) {
  const call = f.side === 'call';
  const out = [
    ['contract', `This trade buys ${f.contracts} ${f.ticker} ${f.side} option contract${f.contracts > 1 ? 's' : ''} with a strike price of ${money(f.strike)}.`],
    ['maxLoss', `The most the buyer can lose is the full premium of ${money(f.maxLoss)}.`],
    ['lossCap', 'The buyer cannot lose more than the premium paid.'],
    ['time', 'Time works against the buyer. The option loses value as expiration gets closer.'],
    ['worthless', `If the stock finishes ${call ? 'at or below' : 'at or above'} ${money(f.strike)} at expiration, the option expires worthless and the whole premium is lost.`],
    ['breakeven', `At expiration, the trade makes money only if the stock is ${call ? 'above' : 'below'} the breakeven price of ${money(f.breakeven)}.`],
    ['direction', call ? 'The buyer profits if the stock price rises far enough.' : 'The buyer profits if the stock price falls far enough.'],
    ['days', `The option expires on ${f.expiration}, in ${f.days} days.`],
    ['accountPct', `The premium is ${pct(f.accountPct)} of the ${money(f.account)} account.`],
  ];
  if (f.riskLimit != null) out.push(['riskLimit', f.overLimit
    ? `The trade risks more than the trader's ${f.riskLimit}% limit of ${money(f.limitDollars)}. The position is too large for that rule.`
    : `The trade stays within the trader's ${f.riskLimit}% limit of ${money(f.limitDollars)}.`]);
  if (f.spot != null) out.push(['movePct', `The stock is at ${money(f.spot)}. It must ${f.moveDollars >= 0 ? 'rise' : 'fall'} ${pct(f.movePct)} to reach breakeven. The option is ${f.moneyness}.`]);
  if (f.iv != null) out.push(['iv', `Implied volatility is ${f.iv}%.`]);
  if (f.spread != null) out.push(['spread', `The bid is ${money(f.bid)} and the ask is ${money(f.ask)}, a spread of ${pct(f.spreadPct)} of the midpoint.`]);
  if (f.openInterest != null) out.push(['openInterest', `Open interest is ${f.openInterest.toLocaleString('en-US')} contracts.`]);
  if (f.volume != null) out.push(['volume', `Contract volume is ${f.volume.toLocaleString('en-US')}.`]);
  if (f.earnings != null) out.push(['earnings', `The next earnings date is ${f.earnings}, which is ${f.earningsBefore ? 'before' : 'after'} expiration.`]);
  return out.map(([id, text]) => ({ id, text }));
}
