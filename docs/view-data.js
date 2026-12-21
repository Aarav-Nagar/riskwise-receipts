export { buildFacts, validateTrade } from './facts.js';
import { optionalFields } from './facts.js';
const wanted = ['spot', 'iv', 'bid', 'ask', 'openInterest', 'earnings'];
export const showMissing = f => wanted.filter(k => f[k] == null).map(k => optionalFields[k].replace(/^./, c => c.toUpperCase()));
