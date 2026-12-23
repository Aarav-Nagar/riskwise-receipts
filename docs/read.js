// Turns pasted text into claims, and finds the numbers in each one.

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const SHORT = 'Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec';
const datePattern = new RegExp(`\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b(?:${MONTHS}|(?:${SHORT})\\.?)\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\s*%)(?:,?\\s+\\d{4}\\b)?`, 'g');
const numberPattern = /(-?)(?:(\$)\s?)?(\d[\d,]*(?:\.\d+)?|\.\d+)(?:\s*-?\s*(%|percent\b|(?:calendar |trading )?days?\b|weeks?\b|months?\b|contracts?\b|(?:US )?dollars?\b|shares?\b))?/gi;

/** Same length as the input, so positions still line up: only odd minus signs and dashes change. */
export const plain = s => s.replace(/[\u2212\u2013]/g, '-').replace(/\u2019/g, "'").replace(/\u00a0/g, ' ');

function isoDate(text) {
  if (/^\d{4}/.test(text)) return { iso: text };
  const m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2})\D*(\d{4})?/);
  const month = MONTHS.split('|').findIndex(x => x.startsWith(m[1].slice(0, 3))) + 1;
  return { iso: `${m[3] ?? '....'}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}` };
}

export function readNumbers(sentence) {
  const found = [];
  const masked = plain(sentence).replace(/S&P 500/g, 'S&P    ')
    .replace(datePattern, (m, at) => { found.push({ kind: 'date', raw: sentence.slice(at, at + m.length), at, end: at + m.length, ...isoDate(m) }); return ' '.repeat(m.length); });
  for (const m of masked.matchAll(numberPattern)) {
    const [whole, sign, dollar, digits, unitText = ''] = m;
    const before = masked[m.index - 1];
    if (before && /[A-Za-z]/.test(before)) continue; // part of a code such as Q4
    const minus = sign && !/[\d%)]\s*$/.test(masked.slice(0, m.index)); // "$105-$108.20" is a range, not a negative
    const unit = unitText.toLowerCase();
    // A comma or full stop after the figure belongs to the sentence.
    const text = whole.replace(/[\s,.]+$/, ''), skip = sign && !minus ? 1 : 0;
    const value = Number(digits.replace(/,/g, '')) * (minus ? -1 : 1);
    const kind = dollar || /dollar/.test(unit) ? 'money' : /%|percent/.test(unit) ? 'percent' : /day/.test(unit) ? 'days'
      : /week/.test(unit) ? 'weeks' : /month/.test(unit) ? 'months' : /contract/.test(unit) ? 'contracts' : /share/.test(unit) ? 'shares' : 'plain';
    const at = m.index + skip, end = m.index + text.length;
    found.push({ kind, value, raw: sentence.slice(at, end), at, end, decimals: (digits.replace(/,/g, '').split('.')[1] ?? '').length });
  }
  // "three weeks" counts too.
  for (const m of masked.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(days?|weeks?|months?)\b/gi)) {
    const value = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'].indexOf(m[1].toLowerCase()) + 1;
    found.push({ kind: /day/i.test(m[2]) ? 'days' : /week/i.test(m[2]) ? 'weeks' : 'months', value, raw: m[0], at: m.index, end: m.index + m[0].length, decimals: 0 });
  }
  return found.sort((a, b) => a.at - b.at);
}

const clean = s => s.replace(/[*_#`>]+/g, '').trim();
const cellsOf = line => line.trim().replace(/^\||\|$/g, '').split('|').map(clean);
const isRule = line => /^\s*\|?\s*:?-{2,}/.test(line) && !/[A-Za-z0-9]/.test(line);

function sentences(text) {
  return text.replace(/\b(vs|e\.g|i\.e|approx|Inc|U\.S|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\./g, '$1\u2024')
    .split(/(?<=[.!?]["”')]?)\s+(?=["“'(]?[A-Z0-9$])/)
    .map(s => s.replace(/\u2024/g, '.').trim())
    .filter(s => /[A-Za-z]{2}/.test(s) && !/[:?]$/.test(s)); // headings and questions make no claim
}

/** Every claim in the text. A row of a price table becomes one claim that keeps its cells. */
export function readClaims(text) {
  const lines = String(text ?? '').split(/\n/), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('|') && lines[i + 1] && isRule(lines[i + 1])) {
      const heads = cellsOf(lines[i]);
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) {
        const cells = cellsOf(lines[i]);
        if (cells.filter(Boolean).length < 2) continue;
        const parts = cells.map((c, k) => ({ head: heads[k] ?? '', text: c })).filter(c => c.text);
        const sentence = parts.map(c => c.head ? `${c.head}: ${c.text}` : c.text).join('; ');
        let at = 0;
        for (const p of parts) { p.at = sentence.indexOf(p.text, at + (p.head ? p.head.length : 0)); at = p.at + p.text.length; }
        out.push({ sentence, row: parts });
      }
      i--;
      continue;
    }
    // A heading makes no claim: "## The risks", or a line that is only bold words.
    if (/^\s*#/.test(lines[i]) || /^\s*(?:[-•]\s*|\d+[.)]\s*)?\*\*[^*]+\*\*:?\s*$/.test(lines[i]) && !/[\d.!]/.test(lines[i].replace(/^\s*\d+[.)]/, ''))) continue;
    const line = lines[i].replace(/[*_#`>]+/g, '').replace(/^\s*(?:[-•]|\d+[.)])\s+/, '');
    for (const sentence of sentences(line)) out.push({ sentence });
  }
  return out;
}
export const splitClaims = text => readClaims(text).map(c => c.sentence);
