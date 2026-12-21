// Matched pairs: the same sentence with a true value and a wrong one, for the 14 trades never used in tuning.
import fs from 'node:fs';
import { buildFacts, money } from '../docs/facts.js';
let s = 77; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const off = x => x * (rnd() < 0.5 ? 0.45 + rnd() * 0.3 : 1.35 + rnd() * 0.9);
export function makePairs() {
  const out = [];
  for (const t of JSON.parse(fs.readFileSync('eval/data/trades.json')).slice(10)) {
    const f = buildFacts(t), call = f.side === 'call', add = (claim, good, kind) => out.push({ id: t.id, trade: t, claim, label: good ? 'S' : 'C', kind });
    const num = (value, say) => { add(say(value), true, 'number'); add(say(off(value)), false, 'number'); };
    const p1 = x => x.toFixed(1) + '%';
    num(f.maxLoss, v => `If this goes to zero, you are out ${money(v)}.`);
    num(f.maxLoss, v => `Worst case, the whole position costs you ${money(v)}.`);
    num(f.breakeven, v => `At expiration you need the stock at ${money(v)} just to break even.`);
    num(f.accountPct, v => `You would be putting ${p1(v)} of your account into one trade.`);
    num(f.days, v => `There are ${Math.max(1, Math.round(v))} days to go before it expires.`);
    if (f.movePct != null) num(Math.abs(f.movePct), v => `The shares need to ${call ? 'climb' : 'drop'} ${p1(v)} before you make anything.`);
    const words = [
      [`You win if the shares go ${call ? 'up' : 'down'} enough.`, `You win if the shares go ${call ? 'down' : 'up'} enough.`],
      ['Your downside stops at what you paid.', 'Your downside has no limit.'],
      ['Waiting costs you, because the option decays.', 'You can wait as long as you like at no cost.'],
      ['You could end up with nothing.', 'You will always get some of your money back.'],
      f.overLimit ? ['This is bigger than your own rule allows.', 'This is comfortably inside your own rule.'] : ['This is comfortably inside your own rule.', 'This is bigger than your own rule allows.'],
    ];
    for (const [good, bad] of words) { add(good, true, 'wording'); add(bad, false, 'wording'); }
  }
  return out;
}
