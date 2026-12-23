import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkText } from '../docs/checker.js';
import { buildReceipt, correction, talksOfLoss } from '../docs/receipt.js';
import { examples } from '../docs/data.js';

const starter = examples[0].trade;
const receipt = async (text, trade = starter) => {
  const r = await checkText(trade, text, null);
  return { ...buildReceipt(r.claims[0], r.facts, r.evidence, 'pending'), claim: r.claims[0], facts: r.facts };
};
const values = r => r.lines.map(l => l.value);

test('the share of the account shows every step', async () => {
  const r = await receipt('This trade is only 2% of your account.');
  assert.deepEqual(values(r), ['$3.20', '× 100', '× 2', '$640', '÷ $10,000', '6.4%', '2%']);
  assert.equal(r.verdict, 'contradicted');
  assert.equal(correction(r.claim.numbers[0], r.facts), '6.4%');
});

// One sentence for each kind of figure and rule: its receipt must show the figure that decides it.
for (const [sentence, expected] of [
  ['The most you can lose is $3.20.', '$640'],
  ['One contract costs $320.', '$320'],
  ['Your breakeven is $108.20.', '$108.20'],
  ['The premium is $3.20 per share.', '$3.20'],
  ['The strike price is $110.', '$105'],
  ['Your account is $20,000.', '$10,000'],
  ['Your risk limit is 5%.', '5%'],
  ['The stock must rise 8.2% to reach breakeven.', '8.2%'],
  ['The stock is trading at $100.', '$100'],
  ['Implied volatility is 22%.', 'not entered'],
  ['Open interest is 500 contracts.', 'not entered'],
  ['The option expires in 25 days.', '25'],
  ['It expires on January 15, 2027.', 'January 15, 2027'],
  ['This covers 200 shares.', '200'],
  ['You are buying 3 contracts.', '2'],
  ['You could make $5,000 in profit.', 'none'],
  ['The trade fits within your risk limit.', '$140'],
  ['This put is cheap.', 'put'],
  ['This is guaranteed money.', '$640'],
  ['The stock needs to fall for this to work.', '$108.20'],
  ['Open interest was not provided.', 'not entered'],
]) test(`receipt: ${sentence}`, async () => {
  const r = await receipt(sentence);
  assert.ok(values(r).includes(expected), JSON.stringify(values(r)));
  assert.ok(r.reason);
});

test('wording waiting for the model has no figures and no verdict', async () => {
  const r = await receipt('The company has great management.');
  assert.equal(r.verdict, 'reading');
  assert.equal(r.lines.length, 0);
  assert.ok(r.notes.length);
});

test('every sentence in every example has a receipt that says something', async () => {
  for (const e of examples) {
    const r = await checkText(e.trade, e.text, null);
    for (const c of r.claims) {
      const slip = buildReceipt(c, r.facts, r.evidence, 'failed');
      assert.ok(slip.lines.length || slip.notes.length, c.sentence);
      assert.ok(!JSON.stringify(slip).includes('undefined'), c.sentence);
    }
  }
});

test('a wrong earnings date is corrected with the earnings date, not the expiration', async () => {
  const r = await receipt('Earnings are on February 1, 2027.', { ...starter, earnings: '2027-01-09' });
  assert.equal(correction(r.claim.numbers[0], r.facts), 'January 9, 2027');
  assert.ok(values(r).includes('January 9, 2027'));
});

test('a price paid is not read as a claimed loss', async () => {
  const r = await receipt('You pay $5 per share.');
  assert.equal(talksOfLoss(r.claim.sentence), false);
  for (const n of r.claim.numbers) assert.notEqual(correction(n, r.facts), '$640');
});

test('a sentence the model backs quotes the fact once', async () => {
  const r = await checkText(starter, 'The company has great management.', async () => ({ entailment: 1, neutral: 0, contradiction: 0 }));
  const slip = buildReceipt(r.claims[0], r.facts, r.evidence);
  assert.equal(slip.verdict, 'supported');
  assert.equal(JSON.stringify(slip).split(r.evidence[0].text).length, 2);
});

test('a sentence about a stock price shows the result at that price', async () => {
  const r = await receipt('If the stock ends at $110, you make $1,000.');
  assert.deepEqual(values(r), ['$110', '− $105', '$5', '× 200', '$1,000', '− $640', '$360', '$1,000']);
  assert.equal(correction(r.claim.numbers.find(n => n.verdict === 'contradicted'), r.facts), '$360');
});
test('a put at a stock price starts from the strike', async () => {
  const r = await receipt('If the stock ends at $90, you make $360.', { ...starter, side: 'put', strike: 95 });
  assert.equal(r.verdict, 'supported');
  assert.deepEqual(values(r).slice(0, 3), ['$95', '− $90', '$5']);
});
test('no receipt prints a missing value', async () => {
  const rows = JSON.parse(fs.readFileSync(new URL('./sentences.json', import.meta.url)));
  for (const [side, , text] of rows) {
    const r = await receipt(text, side === 'call' ? starter : { ...starter, side: 'put', strike: 95 });
    assert.ok(!/undefined|NaN|null/.test(JSON.stringify([r.lines, r.notes, r.reason])), text);
    assert.ok(r.lines.length || r.notes.length, text);
  }
});
