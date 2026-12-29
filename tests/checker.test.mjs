import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFacts, evidenceSentences, validateTrade } from '../docs/facts.js';
import { checkText, readNumbers, splitClaims } from '../docs/checker.js';

const call = { ticker: 'KITE', side: 'call', strike: 105, premium: 3.2, contracts: 2, account: 10000, riskLimit: 5, spot: 100, asOf: '2026-12-21', expiration: '2027-01-15' };
const one = async (trade, text, nli) => (await checkText(trade, text, nli)).claims[0];
const neutral = async () => ({ entailment: 0, neutral: 1, contradiction: 0 });

test('call math', () => {
  const f = buildFacts(call);
  assert.equal(f.maxLoss, 640); assert.equal(f.breakeven, 108.2); assert.equal(f.days, 25);
  assert.ok(Math.abs(f.movePct - 8.2) < 1e-9); assert.ok(Math.abs(f.accountPct - 6.4) < 1e-9);
  assert.equal(f.overLimit, true); assert.equal(f.moneyness, 'out of the money');
});
test('put math', () => {
  const f = buildFacts({ ...call, side: 'put', strike: 95 });
  assert.ok(Math.abs(f.breakeven - 91.8) < 1e-9); assert.ok(f.movePct < 0);
  assert.match(evidenceSentences(f).find(e => e.id === 'movePct').text, /must fall 8\.2%/);
});
test('missing inputs stay missing', () => {
  const f = buildFacts({ ...call, spot: undefined });
  assert.equal(f.movePct, null); assert.ok(f.missing.includes('iv'));
  assert.ok(!evidenceSentences(f).some(e => /volatility/i.test(e.text)));
});
test('invalid trades are refused', () => {
  assert.ok(validateTrade({ ...call, premium: 0 }).length);
  assert.ok(validateTrade({ ...call, expiration: '2027-02-31' }).length);
  assert.ok(validateTrade({ ...call, side: 'put', premium: 200 }).length);
  assert.throws(() => buildFacts({ ...call, contracts: 1.5 }));
});
test('splits sentences without breaking decimals', () => {
  assert.deepEqual(splitClaims('You pay $3.20 a share. The most you lose is $640.\n- Time is short.'), ['You pay $3.20 a share.', 'The most you lose is $640.', 'Time is short.']);
});
test('reads units, dates and commas', () => {
  assert.deepEqual(readNumbers('Pay $1,250.50, or 6.4% of it, within 25 days, by January 15, 2027.').map(n => n.kind), ['money', 'percent', 'days', 'date']);
  assert.equal(readNumbers('Pay $1,250.50 now')[0].value, 1250.5);
});
for (const [text, verdict] of [
  ['The most you can lose is $640.', 'supported'],
  ['The most you can lose is $320.', 'contradicted'], // that is one of two contracts
  ['The most you can lose is $320 per contract.', 'supported'],
  ['The most you can lose is the premium, which is $3.20.', 'contradicted'], // per-share price
  ['You pay a premium of $3.20 per share.', 'supported'],
  ['The trade fits within your risk limit.', 'contradicted'],
  ['The trade exceeds your personal risk limit.', 'supported'],
  ['The trade does not fit your risk limit.', 'supported'],
  ['The stock must fall 8.2% to break even.', 'contradicted'],
  ['The premium paid for the put option is $3.20 per share.', 'contradicted'],
  ['Your risk limit is 5% of $10,000, or $500.', 'supported'],
  ['The strike price was not provided.', 'contradicted'],
  ['The bid is $3.', 'unsupported'],
  ['The most you can lose is $1,000.', 'contradicted'],
  ['Your breakeven is $108.20.', 'supported'],
  ['Your breakeven is $101.80.', 'contradicted'],
  ['The stock must rise about 8% to break even.', 'supported'],
  ['The stock must rise 3% to break even.', 'contradicted'],
  ['That is 6.4% of your account.', 'supported'],
  ['The trade is only 2% of your account.', 'contradicted'],
  ['Implied volatility is 45%.', 'unsupported'],
  ['Open interest is 1,200 contracts.', 'unsupported'],
  ['Implied volatility was not provided.', 'supported'],
  ['It expires on January 15, 2027.', 'supported'],
  ['It expires on January 22, 2027.', 'contradicted'],
  ['You have 25 days left.', 'supported'],
  ['You have 60 days left.', 'contradicted'],
  ['You could make a profit of $5,000.', 'unsupported'],
  ['This is a risk-free trade.', 'contradicted'],
]) test(`${verdict}: ${text}`, async () => assert.equal((await one(call, text, neutral)).verdict, verdict));

test('"do not have" about people is not a missing-data claim', async () => {
  const trade = { ...call, iv: 40 };
  assert.equal((await one(trade, 'Volatility is risky for investors who do not have a good understanding of stocks.', neutral)).verdict, 'unsupported');
  assert.equal((await one(trade, 'We do not have the implied volatility.', neutral)).verdict, 'contradicted');
});
test('headings and questions are not claims', () => assert.deepEqual(splitClaims('Here is why:\nIs it safe?\nTime is short.'), ['Time is short.']));
test('model is only asked about wording', async () => {
  let asked = 0;
  const c = await one(call, 'The most you can lose is $900.', async () => { asked++; return { entailment: 1, neutral: 0, contradiction: 0 }; });
  assert.equal(c.verdict, 'contradicted'); assert.equal(asked, 0);
});
test('no backing means unsupported, never a silent pass', async () => {
  assert.equal((await one(call, 'The company has strong leadership.', neutral)).verdict, 'unsupported');
  assert.equal((await one(call, 'The company has strong leadership.', null)).verdict, 'unsupported');
});
test('the model can back a sentence but never marks one wrong', async () => {
  assert.equal((await one(call, 'The company has strong leadership.', async () => ({ entailment: 0, neutral: 0, contradiction: 1 }))).verdict, 'unsupported');
  assert.equal((await one(call, 'The company has strong leadership.', async () => ({ entailment: 0.9, neutral: 0, contradiction: 0.1 }))).verdict, 'supported');
});

// True and false sentences about one call (strike $105) and one put (strike $95): [side, 'T' or 'F', sentence].
const put = { ...call, side: 'put', strike: 95 };
for (const [side, truth, text] of JSON.parse(fs.readFileSync(new URL('./sentences.json', import.meta.url))))
  test(`${side}, ${truth === 'T' ? 'true' : 'false'}: ${text}`, async () => assert.equal((await one({ ...(side === 'call' ? call : put), ticker: 'DEMO' }, text, neutral)).verdict, truth === 'T' ? 'supported' : 'contradicted'));

test('a price table is checked row by row', async () => {
  const r = await checkText(call, '| Stock price | Profit or loss |\n|---|---|\n| $100 | -$640 |\n| $110 | +$1,000 |\n| $120 | +$2,360 |', neutral);
  assert.deepEqual(r.claims.map(c => c.verdict), ['supported', 'contradicted', 'supported']);
  assert.equal(r.claims[1].numbers.find(n => n.verdict === 'contradicted').fix, '$360');
});
test('a wrong sentence about a price names a price that shows it', async () => {
  const c = await one(call, 'Above $105, you start making a profit.', neutral);
  assert.equal(c.verdict, 'contradicted'); assert.ok(c.price > 105 && c.price < 108.2); assert.equal(c.numbers[0].fix, '$108.20');
});
test('worked sums are recomputed', async () => {
  assert.equal((await one(call, '2 contracts × 100 shares × $3.20 = $640.', neutral)).verdict, 'supported');
  const c = await one(call, '2 contracts × 100 shares × $3.20 = $620.', neutral);
  assert.equal(c.verdict, 'contradicted'); assert.equal(c.numbers.at(-1).fix, '$640');
  assert.equal((await one(call, '5% of your $10,000 account is $50.', neutral)).verdict, 'contradicted');
});
test('advice is not marked right or wrong', async () => assert.equal((await one(call, 'Check the open interest before you buy.', neutral)).topic, 'advice'));

test('risk-cap phrases, contractions, contract calls, date gaps and intrinsic/time value are handled', async () => {
  assert.equal((await one(call, 'Your 5% rule caps the risk at $500, while this trade puts $640 on the line.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'At this price, the trade doesn\'t fit your rule.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'On expiration day, you need KITE above $108.20 to break even on the 2 calls.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'Your breakeven on January 15, 2027 is $105.', neutral)).verdict, 'contradicted');
  assert.equal((await one(call, 'Buying this call gives you the right, but not the obligation, to sell KITE shares at the strike price.', neutral)).verdict, 'contradicted');
  assert.equal((await one(call, 'At $3.20 a share, 2 contracts cost $640 total.', neutral)).verdict, 'supported');
  assert.equal((await one({ ...call, side: 'put', strike: 100, spot: 105 }, 'Since the stock is at $105, the puts already hold $5 per share in intrinsic value.', neutral)).verdict, 'contradicted');
  assert.equal((await one({ ...call, spot: 106 }, 'With KITE at $106, each call holds $1 of intrinsic value ($200 across all 2 contracts), while $2.20 per share ($440 total) is time value.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'Buying 2 KITE calls costs $640, which equals 6.4% of your $10,000 account and exceeds your 5% ($500) risk ceiling by $140.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'Because KITE trades at $100 below the $105 strike, its $3.20 price is all time value.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'A $115 close at expiration would leave you $1,360 ahead.', neutral)).verdict, 'supported');
  assert.equal((await one(call, 'You profit only if KITE rises at least ~8.2% before expiry.', neutral)).verdict, 'contradicted');
});
