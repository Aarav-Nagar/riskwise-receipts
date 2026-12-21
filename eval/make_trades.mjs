// Deterministic made-up trades. Tickers, prices and accounts are fictional inputs.
import fs from 'node:fs';
let s = 20261221; // fixed seed
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = a => a[Math.floor(rnd() * a.length)];
const r2 = x => Math.round(x * 100) / 100;
const names = ['ALDR','BRKT','CNVY','DRFT','EMBR','FLNT','GRVE','HLYN','IRIS','JNPR','KITE','LUMN','MRSH','NIMB','ORCH','PLUM','QUIL','RVEN','SLTE','TIDE','UMBR','VALE','WREN','YARW'];
const trades = names.map((ticker, i) => {
  const spot = r2(20 + rnd() * 230), side = i % 3 === 2 ? 'put' : 'call';
  const step = spot > 100 ? 5 : 1;
  const strike = Math.round(spot * (1 + (side === 'call' ? 1 : -1) * (rnd() * 0.12 - 0.02)) / step) * step;
  const premium = r2(spot * (0.015 + rnd() * 0.05));
  const days = pick([4, 9, 18, 25, 39, 60, 88]);
  const t = { id: ticker, ticker, side, strike, premium, contracts: pick([1, 1, 2, 3, 5]), account: pick([1000, 2500, 5000, 10000, 25000]), riskLimit: pick([1, 2, 5]),
    asOf: '2026-12-21', expiration: new Date(Date.parse('2026-12-21T00:00:00Z') + days * 864e5).toISOString().slice(0, 10) };
  if (rnd() < 0.75) t.spot = spot;
  if (rnd() < 0.35) t.iv = Math.round(25 + rnd() * 70);
  if (rnd() < 0.4) { const half = premium * (0.01 + rnd() * 0.08); t.bid = r2(premium - half); t.ask = r2(premium + half); }
  if (rnd() < 0.3) t.openInterest = Math.floor(rnd() * 4000);
  if (rnd() < 0.3) t.earnings = new Date(Date.parse('2026-12-21T00:00:00Z') + Math.floor(rnd() * 80 + 3) * 864e5).toISOString().slice(0, 10);
  return t;
});
fs.writeFileSync('eval/data/trades.json', JSON.stringify(trades, null, 1) + '\n');
console.log(trades.length, 'trades');
