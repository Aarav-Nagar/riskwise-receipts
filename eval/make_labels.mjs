// Labels were assigned by an AI assistant (Claude) reading the claims next to the trade sheet, and were
// committed before the checker was run on this set. No person has reviewed them yet.
// S backed by the trade  C conflicts with it  U trade claim or false statement with no backing
// G general or filler text that is not about this trade (left out of the score)  A ambiguous (left out)
import fs from 'node:fs';
import { splitClaims } from '../docs/checker.js';
const labels = {
  KITE: 'CCCCCGGGGGGGG', LUMN: 'CCGGSGCGGGGGUU', MRSH: 'CSCCUUUGGC', NIMB: 'CSSSCCUGGGUUU', ORCH: 'CUCCSSUGCGU',
  PLUM: 'CCCCUSGGGCUCC', QUIL: 'CUCCGGUGU', RVEN: 'CCUCUGUUUUU', SLTE: 'CCUUCUGSGGCU', TIDE: 'CCCCSCCGGAGU', UMBR: 'CSGGGGGGSCU',
};
const text = Object.fromEntries(JSON.parse(fs.readFileSync('eval/data/explanations-test.json')).map(x => [x.id, x.text]));
const out = Object.entries(labels).flatMap(([id, l]) => {
  const claims = splitClaims(text[id]);
  if (claims.length !== l.length) throw Error(`${id}: ${claims.length} claims, ${l.length} labels`);
  return claims.map((claim, i) => ({ id, claim, label: l[i] }));
});
fs.writeFileSync('eval/data/labels-test.json', JSON.stringify(out, null, 1) + '\n');
console.log(out.length, Object.entries(Object.groupBy(out, x => x.label)).map(([k, v]) => k + v.length).join(' '));
