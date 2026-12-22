import { buildFacts, validateTrade, showMissing } from './view-data.js';
import { checkText, showFact } from './checker.js';
import { loadModel } from './model.js';
import { examples, results } from './data.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const $ = id => document.getElementById(id), form = $('form');
const numeric = ['strike', 'premium', 'contracts', 'account', 'riskLimit', 'spot', 'iv', 'openInterest', 'bid', 'ask'];
const labels = { supported: 'Backed', contradicted: 'Wrong', unsupported: 'No source', reading: 'Reading' };
const icons = { supported: 'm4 9 4 4 7-8', contradicted: 'M4 4l10 10M14 4 4 14', unsupported: 'M4 9h10', reading: 'M9 4v5l3 3' };
let model, job = 0;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = kind => { const t = document.createElement('template'); t.innerHTML = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="${icons[kind]}"/></svg>`; return t.content; };

function fill(i) {
  const e = examples[i];
  for (const input of form.elements) if (input.name) input.value = e.trade[input.name] ?? '';
  $('text').value = e.text; $('source').textContent = e.source; $('error').textContent = '';
  job++; $('run').disabled = false; $('status').textContent = '';
  $('out').replaceChildren(el('p', { className: 'empty', textContent: 'Your checked claims will print here.' }));
}
function readTrade() {
  const t = {};
  for (const input of form.elements) if (input.name && input.value.trim()) t[input.name] = numeric.includes(input.name) ? Number(input.value) : input.value.trim();
  t.ticker = t.ticker?.toUpperCase();
  return t;
}
let selected = 0;
function row(c, pending, index) {
  const kind = pending ? 'reading' : c.verdict;
  const mark = el('span', { className: 'mark' }); mark.append(icon(kind), labels[kind]);
  const pick = el('button', { type: 'button', className: `claim-pick${index === selected ? ' active' : ''}`, 'aria-pressed': String(index === selected), onclick: () => { selected = index; print(window.lastReceipt, window.receiptPending); } });
  pick.append(mark, el('span', { className: 'said', textContent: c.sentence }), el('span', { className: 'open-cue', textContent: index === selected ? 'Receipt open' : 'Open receipt'}));
  return el('li', { className: kind }, pick);
}
function receipt(c, f, pending) {
  const kind = pending ? 'reading' : c.verdict, wrap = el('aside', { className: `claim-receipt ${kind}`, 'aria-live': 'polite' });
  wrap.append(el('p', { className: 'eyebrow', textContent: 'Claim receipt' }), el('h3', { textContent: c.sentence }), el('p', { className: 'receipt-verdict', textContent: `${labels[kind]} · ${pending ? 'Wording check in progress' : c.why}` }));
  const lines = [];
  lines.push(`Premium: ${showFact('premium', f)} per share`);
  lines.push(`Contracts: ${f.contracts} × 100 shares`);
  lines.push(`Maximum loss: ${showFact('premium', f)} × 100 × ${f.contracts} = ${showFact('maxLoss', f)}`);
  lines.push(`Break-even: ${showFact('strike', f)} ${f.side === 'call' ? '+' : '−'} ${showFact('premium', f)} = ${showFact('breakeven', f)} at expiration`);
  if (f.spot != null) lines.push(`Stock price entered: ${showFact('spot', f)} · move to break-even: ${showFact('movePct', f)}`);
  const details = el('div', { className: 'receipt-working' }, el('h4', { textContent: 'Trade figures and working' }), el('ul', {}, ...lines.map(x => el('li', { textContent: x }))));
  if (c.source && window.lastReceipt?.evidence) {
    const source = window.lastReceipt.evidence.find(e => e.id === c.source);
    if (source) details.append(el('h4', { textContent: 'Language model compared this with' }), el('p', { className: 'evidence-quote', textContent: source.text }));
  }
  if (!c.numbers?.length && c.by === 'none') details.append(el('p', { className: 'receipt-limit', textContent: 'The language model is still loading, so this wording has no verdict yet.' }));
  wrap.append(details);
  return wrap;
}
function print(r, pending) {
  window.lastReceipt = r; window.receiptPending = pending;
  if (selected >= r.claims.length) selected = 0;
  const waiting = c => pending && c.by === 'none';
  const n = r.counts, left = r.claims.filter(waiting).length;
  const tally = `${n.supported} backed, ${n.contradicted} wrong, ${n.unsupported - left} with no source${left ? `, ${left} still reading` : ''}`;
  const f = r.facts, sums = el('dl');
  for (const [name, key] of [['Most you can lose', 'maxLoss'], ['Breakeven at expiration', 'breakeven'], ['Move needed', 'movePct'], ['Share of account', 'accountPct'], ['Days left', 'days']])
    sums.append(el('dt', { textContent: name }), el('dd', { textContent: f[key] == null ? 'Needs stock price' : showFact(key, f) }));
  const selectedClaim = r.claims[selected];
  const out = [el('p', { className: 'tally', textContent: tally }), el('ul', { className: 'claims', 'aria-label': 'AI sentences, each with a verdict' }, ...r.claims.map((c, i) => row(c, waiting(c), i))), receipt(selectedClaim, f, waiting(selectedClaim)), el('div', { className: 'sums' }, el('h3', { textContent: 'The calculator says' }), sums)];
  const missing = showMissing(f);
  if (missing.length) out.push(el('div', { className: 'ask' }, el('h3', { textContent: 'Look these up before you decide' }), el('ul', {}, ...missing.map(m => el('li', { textContent: m })))));
  if (!pending) {
    const copy = el('button', { type: 'button', className: 'secondary', textContent: 'Copy checked receipt' });
    copy.onclick = async () => {
      const text = [`${f.ticker} ${f.side}: ${tally}`, ...r.claims.map(c => `[${labels[c.verdict]}] ${c.sentence} (${c.why})`)].join('\n');
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Receipt copied'; } catch { copy.textContent = 'Copy is blocked in this browser'; }
    };
    out.push(copy);
  }
  $('out').replaceChildren(...out);
}
async function getModel() {
  model ??= import(LIB).then(transformers => loadModel({ transformers, onProgress: p => {
    if (p.status === 'progress' && p.file?.endsWith('.onnx') && p.total) $('status').textContent = `Downloading the language model: ${Math.round(p.loaded / p.total * 100)}%`;
  } })).catch(e => { model = null; throw e; });
  return model;
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const id = ++job, trade = readTrade(), text = $('text').value, problems = validateTrade(trade);
  if (!text.trim()) problems.push('Paste an explanation to check.');
  $('error').textContent = problems.join(' ');
  if (problems.length) return;
  $('run').disabled = true;
  try {
    const first = await checkText(trade, text, null);
    if (!first.claims.length) { $('error').textContent = 'No sentences found in that text.'; return; }
    print(first, true); $('status').textContent = 'Numbers checked. Loading the language model.';
    try {
      const nli = await getModel();
      if (id !== job) return;
      $('status').textContent = 'Reading the wording.';
      const full = await checkText(trade, text, nli);
      if (id !== job) return;
      print(full); $('status').textContent = 'Check finished.';
    } catch (e) {
      console.error(e);
      if (id !== job) return;
      print(first); $('status').textContent = 'The language model could not load, so only numbers and fixed rules were checked. Check your connection and try again.';
    }
  } finally { if (id === job) $('run').disabled = false; }
});
examples.forEach((e, i) => $('example').append(new Option(e.name, i)));
$('example').onchange = () => fill(+$('example').value);
$('source').textContent = '';
$('text').addEventListener('input', () => { $('source').textContent = ''; });
fill(0);
// Make the actual checker results visible before the visitor has to enter anything.
form.requestSubmit();

if (results) {
  const p = x => (100 * x).toFixed(0) + '%';
  const head = el('tr', {}, ...['Method', 'Unbacked claims flagged', 'Flags that were right', 'Backed claims kept'].map(t => el('th', { scope: 'col', textContent: t })));
  const body = results.rows.map(r => el('tr', {}, el('th', { scope: 'row', textContent: r.name }), ...[r.recall, r.precision, r.kept].map(x => el('td', { textContent: p(x) }))));
  $('resultsBody').append(...results.notes.map(t => el('p', { textContent: t })), el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...body))));
}
