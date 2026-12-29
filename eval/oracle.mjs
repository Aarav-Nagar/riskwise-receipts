// Independent specification parity test across 250 randomized call/put contracts.
// Recomputes contract economics from first principles without importing facts.js formulas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildFacts } from '../docs/facts.js';
import { checkText } from '../docs/checker.js';

let seed = 20261228;
const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
const pick = arr => arr[Math.floor(rand() * arr.length)];
const fmt = x => Number.isInteger(x) ? x.toLocaleString('en-US') : x.toFixed(2);

const N = 250;
let passedStatements = 0, trueTotal = 0, trueBacked = 0, trueWrong = 0, falseTotal = 0, falseCaught = 0;

for (let i = 0; i < N; i++) {
  const side = i % 2 === 0 ? 'call' : 'put';
  const strike = Math.round(15 + rand() * 280);
  const maxPrem = side === 'put' ? Math.min(strike * 0.4, 24) : 24;
  const premium = Math.round((0.4 + rand() * maxPrem) * 100) / 100;
  const contracts = pick([1, 2, 3, 4, 5]);
  const account = pick([2000, 5000, 10000, 15000, 25000, 50000]);
  const riskLimit = pick([1, 2, 3, 5, 8]);
  const spot = Math.round((strike * (0.85 + rand() * 0.30)) * 100) / 100;
  const days = pick([10, 21, 30, 45, 60, 90]);
  const base = Date.UTC(2026, 11, 28);
  const expiration = new Date(base + days * 86400000).toISOString().slice(0, 10);
  const trade = { ticker: 'TEST', side, strike, premium, contracts, account, riskLimit, spot, asOf: '2026-12-28', expiration };

  // Independent specification formulas
  const maxLoss = Math.round(premium * 100 * contracts * 100) / 100;
  const breakeven = side === 'call' ? Math.round((strike + premium) * 100) / 100 : Math.round((strike - premium) * 100) / 100;
  const limitDollars = Math.round(account * (riskLimit / 100) * 100) / 100;
  const overLimit = maxLoss > limitDollars + 1e-9;

  const f = buildFacts(trade);
  assert.ok(Math.abs(f.maxLoss - maxLoss) < 1e-6);
  assert.ok(Math.abs(f.breakeven - breakeven) < 1e-6);
  assert.equal(f.days, days);
  assert.equal(f.overLimit, overLimit);

  // Test 4 true statements & 4 false statements per contract
  const goodPrice = side === 'call' ? Math.round(breakeven + 12) : Math.max(Math.ceil(strike * 0.35), Math.round(breakeven - 12));
  const goodProfit = Math.round(((side === 'call' ? Math.max(0, goodPrice - strike) : Math.max(0, strike - goodPrice)) * 100 * contracts - maxLoss) * 100) / 100;
  const worthOnly = Math.round((side === 'call' ? Math.max(0, goodPrice - strike) : Math.max(0, strike - goodPrice)) * 100 * contracts * 100) / 100;

  const trues = [
    `The most you can lose on this ${side} is $${fmt(maxLoss)}.`,
    `Your breakeven at expiration is $${breakeven.toFixed(2)}.`,
    overLimit ? `This trade exceeds your $${fmt(limitDollars)} risk limit.` : `This trade fits within your $${fmt(limitDollars)} risk limit.`,
    goodProfit > 0 && goodPrice >= strike * 0.3 ? `If TEST closes at $${goodPrice} on ${expiration}, you end up $${fmt(goodProfit)} ahead.` : `You have ${days} days left until expiration.`,
  ];
  const falses = [
    `The most you can lose on this trade is $${premium.toFixed(2)}.`,
    `Your breakeven at expiration is $${(side === 'call' ? strike - premium : strike + premium).toFixed(2)}.`,
    overLimit ? `This trade fits within your $${fmt(limitDollars)} risk limit.` : `This trade exceeds your $${fmt(limitDollars)} risk limit.`,
    worthOnly !== goodProfit && goodProfit > 0 && goodPrice >= strike * 0.3 ? `If TEST closes at $${goodPrice} on ${expiration}, you end up $${fmt(worthOnly)} ahead.` : `Buying this ${side} gives you the right to ${side === 'call' ? 'sell' : 'buy'} shares at $${strike}.`,
  ];

  for (const s of trues) {
    trueTotal++;
    const r = await checkText(trade, s, null);
    if (r.claims[0]?.verdict === 'supported') { trueBacked++; passedStatements++; }
    else if (r.claims[0]?.verdict === 'contradicted') {
      trueWrong++;
      throw new Error(`Oracle true statement contradicted on trade ${i}: "${s}" -> ${r.claims[0]?.why}`);
    }
  }
  for (const s of falses) {
    falseTotal++;
    const r = await checkText(trade, s, null);
    if (r.claims[0]?.verdict === 'contradicted') { falseCaught++; passedStatements++; }
    else throw new Error(`Oracle false statement missed on trade ${i}: "${s}" -> ${r.claims[0]?.verdict} (${r.claims[0]?.why})`);
  }
}

const out = { date: '2026-12-28', contracts: N, trueTotal, trueBacked, trueWrong, falseTotal, falseCaught, passedStatements };
fs.writeFileSync('eval/oracle-results.json', JSON.stringify(out, null, 2) + '\n');
console.log('ORACLE PASS:', out);
