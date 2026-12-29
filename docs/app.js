import { money, validateTrade } from './facts.js';
import { checkText } from './checker.js';
import { loadModel } from './model.js';
import { buildReceipt, correction, talksOfLoss, written } from './receipt.js';
import { examples, results } from './data.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const $ = id => document.getElementById(id), form = $('form'), receipt = $('receipt'), slot = $('receiptSlot');
const fields = [...form.elements].filter(x => x.name);
const numeric = ['strike', 'premium', 'contracts', 'account', 'riskLimit', 'spot', 'iv', 'openInterest', 'volume', 'bid', 'ask'];
const labels = { supported: 'Backed', contradicted: 'Wrong', unsupported: 'No source', advice: 'Advice', reading: 'Reading', unchecked: 'Not checked' };
const phone = matchMedia('(max-width: 699px)');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let model, job = 0, selected = 0, chosen = false, edited = false, shown, guessMode = false, guesses = new Map(), skipModel = false, auditNotes = new Map(), auditUrl = ''; // shown: { result, state, trade, text }

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids); return n;
};
// The hand-checked marks: a tick, a cross, a question, a dash for advice, a waiting ring.
const strokes = { supported: 'M2 9l4 4 8-10', contradicted: 'M3 3l10 10M13 3L3 13', unsupported: 'M5 5.5a3 3 0 1 1 4 2.8c-.8.3-1 .9-1 1.900M8 13.500v.010', advice: 'M3 8h10', reading: 'M8 2.500a5.500 5.500 0 1 1-5.500 5.500', unchecked: 'M3 8h10' };
const mark = kind => svg('svg', { class: 'mark', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, svg('path', { d: strokes[kind] }));
const kindOf = c => c.topic === 'advice' ? 'advice' : c.by === 'none' ? (shown.state === 'pending' ? 'reading' : 'unchecked') : c.verdict;

// ---------- the form ----------
function setForm(trade, text) {
  edited = false;
  for (const input of fields) { input.value = trade[input.name] ?? ''; input.removeAttribute('aria-invalid'); }
  $('text').value = text;
  $('error').textContent = '';
}

function readTrade() {
  const t = {};
  for (const input of fields) if (input.value.trim()) t[input.name] = numeric.includes(input.name) ? Number(input.value) : input.value.trim();
  t.ticker = t.ticker?.toUpperCase();
  return t;
}

const names = { ticker: 'Ticker', strike: 'Strike price', premium: 'Premium per share', account: 'Account size', contracts: 'Contracts', riskLimit: 'Risk limit', spot: 'Stock price',
  iv: 'Implied volatility', bid: 'Bid', ask: 'Ask', openInterest: 'Open interest', volume: 'Volume' };
function explain(problem) {
  const key = problem.match(/^(\w+) must/)?.[1];
  if (key && names[key]) return { key, message: problem.replace(key, names[key]) };
  const field = /^Ticker/.test(problem) ? 'ticker' : /^Ask/.test(problem) ? 'ask' : /^A put/.test(problem) ? 'premium' : /^Expiration|^Dates/.test(problem) ? 'expiration' : /^Earnings/.test(problem) ? 'earnings' : null;
  return { key: field, message: problem };
}

// ---------- the answer ----------
function sentence(c, index, f) {
  const kind = kindOf(c), hidden = guessMode && !guesses.has(index);
  const review = auditNotes.get(index);
  const span = el('span', { className: `claim ${hidden ? 'masked' : kind}${c.row ? ' row' : ''}${review?.status && review.status !== 'ok' ? ' flagged' : ''}`, tabIndex: 0 });
  span.setAttribute('role', 'button');
  span.dataset.index = index;
  const body = el('span', { className: 'said' });
  let at = 0;
  if (!hidden) for (const n of [...c.numbers ?? []].sort((a, b) => a.at - b.at)) {
    const fix = correction(n, f);
    if (!fix || n.at < at) continue;
    const text = written(n), start = c.sentence.indexOf(text, n.at);
    if (start < 0) continue;
    const del = el('del', { textContent: text }), ins = el('ins', { textContent: fix });
    body.append(c.sentence.slice(at, start), el('span', { className: 'fix' }, del, ' ', ins));
    at = start + text.length;
  }
  body.append(c.sentence.slice(at));
  // The mark stays on the same line as the first word.
  const head = body.firstChild, word = head.nodeType === 3 ? head.data.match(/^\S+/)?.[0] ?? '' : '';
  if (word) head.data = head.data.slice(word.length);
  if (hidden) span.append(el('span', { className: 'said', textContent: word }), body);
  else span.append(el('span', { className: 'sr', textContent: `${labels[kind]}: ` }), el('span', { className: 'keep' }, mark(kind), el('span', { className: 'said', textContent: word })), body);
  const pick = () => {
    // On phones the receipt moves, so hold the chosen sentence still.
    const top = span.getBoundingClientRect().top;
    selected = index; chosen = true; select(true);
    const moved = span.getBoundingClientRect().top - top;
    if (moved) scrollBy({ top: moved, behavior: 'instant' });
  };
  span.onclick = pick;
  span.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
  return span;
}

// Figures the AI gave as a loss, and got wrong.
const lossFigures = c => talksOfLoss(c.sentence) ? (c.numbers ?? []).filter(n => n.key === 'maxLoss' && n.verdict === 'contradicted') : [];

function costliest(claims, f) {
  const gap = c => Math.max(-1, ...lossFigures(c).map(n => Math.abs(f.maxLoss - n.value)));
  const score = c => gap(c) >= 0 ? 1e12 + gap(c) : c.verdict === 'contradicted' ? 2 : kindOf(c) === 'unsupported' ? 1 : 0;
  return claims.reduce((best, c, i) => score(c) > score(claims[best]) ? i : best, 0);
}

function lossClaim(claims, f) {
  const all = claims.filter(c => c.verdict === 'contradicted').flatMap(lossFigures);
  return all.sort((a, b) => Math.abs(f.maxLoss - b.value) - Math.abs(f.maxLoss - a.value))[0];
}

function headline({ claims, facts: f, counts }) {
  const n = lossClaim(claims, f);
  if (n) return [`The AI said you could lose ${money(Math.abs(n.value))}.`, `The real answer is ${money(f.maxLoss)}.`];
  if (counts.contradicted) return [`The AI got ${counts.contradicted} ${counts.contradicted === 1 ? 'sentence' : 'sentences'} wrong about this trade.`, `The most you can lose is ${money(f.maxLoss)}.`];
  return [`Nothing here was marked wrong.`, `The most you can lose is ${money(f.maxLoss)}.`];
}

// ---------- the receipt ----------
function paper(c, f, evidence) {
  if (guessMode && !guesses.has(selected)) {
    const node = el('div', { className: 'paper guess' });
    node.append(el('p', { className: 'quote', textContent: `“${c.sentence}”` }));
    node.append(el('p', { className: 'guess-note', textContent: 'Before opening the receipt, what do you think of this claim?' }));
    const actual = kindOf(c) === 'advice' ? 'unsupported' : kindOf(c);
    const row = el('div', { className: 'guess-choices' }, ...['supported', 'contradicted', 'unsupported'].map(choice => {
      const b = el('button', { type: 'button', className: 'secondary', textContent: labels[choice] });
      b.onclick = () => {
        if (shown.state === 'pending' && c.by === 'none') return;
        guesses.set(selected, { choice, ok: choice === actual });
        show(shown.result, shown.state, shown.trade, shown.text);
      };
      return b;
    }));
    node.append(row);
    if (shown.state === 'pending' && c.by === 'none') node.append(el('p', { className: 'term', textContent: 'Wait a moment for the language model to finish reading this sentence.' }));
    return el('div', { className: 'shadow' }, node);
  }
  const r = buildReceipt(c, f, evidence, shown.state);
  const node = el('div', { className: `paper ${r.verdict}` });
  node.append(el('p', { className: 'quote', textContent: `“${c.sentence}”` }));
  const g = guessMode && guesses.get(selected);
  if (g) node.append(el('p', { className: 'guess-hit', textContent: g.ok ? `Your guess (${labels[g.choice]}) matched.` : `You guessed ${labels[g.choice]}.` }));
  if (r.lines.length) node.append(el('dl', {}, ...r.lines.map(l => el('div', { className: `line ${l.kind}` }, el('dt', { textContent: l.label }), el('dd', { textContent: l.value })))));
  for (const t of r.notes) node.append(el('p', { className: 'why', textContent: t }));
  for (const t of r.defs) node.append(el('p', { className: 'term', textContent: t }));
  const last = el('div', { className: `verdict ${r.verdict}` }, el('p', { className: 'stamp' }, mark(r.verdict), el('strong', { textContent: labels[r.verdict] })));
  if (r.reason) last.append(el('p', { textContent: r.reason }));
  node.append(last);
  if (!guessMode) {
    const rev = auditNotes.get(selected) ?? { status: 'ok', note: '' };
    const box = el('details', { className: 'audit-box', open: rev.status !== 'ok' || Boolean(rev.note) });
    const sel = el('select', {},
      el('option', { value: 'ok', textContent: 'Accept checker mark', selected: rev.status === 'ok' }),
      el('option', { value: 'flag', textContent: 'Flag for class discussion', selected: rev.status === 'flag' }),
      el('option', { value: 'override', textContent: 'Teacher override / edge case', selected: rev.status === 'override' }));
    const note = el('input', { type: 'text', maxlength: 140, placeholder: 'Optional teacher note…', value: rev.note });
    const syncAudit = () => {
      if (sel.value === 'ok' && !note.value.trim()) auditNotes.delete(selected);
      else auditNotes.set(selected, { status: sel.value, note: note.value.trim() });
      const span = $('out').querySelector(`[data-index="${selected}"]`);
      if (span) span.classList.toggle('flagged', sel.value !== 'ok');
      refreshAuditExport();
    };
    sel.onchange = syncAudit;
    note.oninput = syncAudit;
    box.append(el('summary', { textContent: rev.status === 'ok' ? 'Teacher audit / flag claim' : `Teacher audit (${rev.status === 'flag' ? 'flagged' : 'override'})` }),
      el('label', {}, 'Status', sel), el('label', {}, 'Note', note));
    node.append(box);
  }
  return el('div', { className: 'shadow' }, node);
}

function refreshAuditExport() {
  const btn = $('auditExport');
  if (!shown || !auditNotes.size) { btn.hidden = true; return; }
  const rows = [['Index', 'Sentence', 'CheckerVerdict', 'TeacherStatus', 'TeacherNote']];
  shown.result.claims.forEach((c, i) => {
    const rev = auditNotes.get(i);
    if (!rev) return;
    rows.push([i + 1, c.sentence, labels[kindOf(c)], rev.status, rev.note]);
  });
  const csv = rows.map(r => r.map(x => `"${String(x).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  if (auditUrl) URL.revokeObjectURL(auditUrl);
  auditUrl = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  btn.href = auditUrl;
  btn.hidden = false;
}

function place() {
  const span = $('out').querySelector(`[data-index="${selected}"]`);
  if (phone.matches && span) span.after(receipt); else slot.append(receipt);
}

function select(feed) {
  for (const span of $('out').querySelectorAll('.claim')) span.setAttribute('aria-pressed', String(+span.dataset.index === selected));
  const { claims, facts, evidence } = shown.result;
  receipt.replaceChildren(paper(claims[selected], facts, evidence));
  place();
  receipt.classList.remove('feed');
  if (feed && !still.matches) { void receipt.offsetWidth; receipt.classList.add('feed'); }
}

// ---------- the payoff picture ----------
function payoff() {
  const area = $('payoffArea');
  if (!shown) return;
  const { claims, facts: f } = shown.result;
  const n = lossClaim(claims, f), said = n ? Math.abs(n.value) : null;
  const call = f.side === 'call';
  const W = Math.max(280, Math.round(area.clientWidth || 640)), H = W < 440 ? 320 : 300, L = 8, R = W - 8, T = 44, B = H - (W < 440 ? 72 : 52);
  const x0 = call ? f.strike - f.premium * 1.6 : Math.max(0, f.breakeven - f.premium), x1 = call ? f.breakeven + f.premium : f.strike + f.premium * 1.6;
  const low = Math.max(f.maxLoss, said ?? 0), high = f.maxLoss;
  const x = s => L + (s - x0) / (x1 - x0) * (R - L), y = p => T + (high - p) / (high + low) * (B - T);
  const gain = s => Math.max(0, call ? s - f.strike : f.strike - s) * 100 * f.contracts - f.maxLoss;
  const line = (cls, a, b, c, d) => svg('line', { class: cls, x1: a, y1: b, x2: c, y2: d });
  const text = (cls, a, b, s, anchor = 'start') => svg('text', { class: cls, x: a, y: b, 'text-anchor': anchor }, s);
  const points = [x0, f.strike, x1].map(s => `${x(s).toFixed(1)},${y(Math.min(gain(s), high)).toFixed(1)}`).join(' ');
  const floor = y(-f.maxLoss), zero = y(0), bx = x(f.breakeven);
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img',
    'aria-label': `Profit or loss at expiration. The most you can lose is ${money(f.maxLoss)}. Breakeven is a stock price of ${money(f.breakeven)}.${said != null ? ` The AI said the loss was ${money(said)}.` : ''}` });
  chart.append(line('zero', L, zero, R, zero), svg('polyline', { class: 'curve', points }),
    svg('circle', { class: 'dot', cx: bx, cy: zero, r: 5 }),
    text('', call ? bx - 10 : bx + 10, zero - 10, `Breakeven ${money(f.breakeven)}`, call ? 'end' : 'start'),
    text('faint', W / 2, H - 6, 'Stock price on the last day, low to high', 'middle'),
    text('faint', x(f.strike) + (call ? 8 : -8), floor + (W < 440 ? 40 : 20), `Strike ${money(f.strike)}`, call ? 'start' : 'end'),
    text('faint', call ? L : R, zero - 8, '$0', call ? 'start' : 'end'));
  // Labels for the real loss sit on the flat side of the line, which is left for a call and right for a put.
  const side = call ? L : R, anchor = call ? 'start' : 'end';
  if (said != null) {
    const claimY = y(-said), gx = call ? x(f.strike) - 24 : x(f.strike) + 24;
    chart.append(line('said', L, claimY, R, claimY));
    chart.append(text('red', call ? R : L, claimY + (claimY >= floor ? -8 : 20), `The AI said ${money(said)}`, call ? 'end' : 'start'));
    if (Math.abs(claimY - floor) > 24) {
      chart.append(line('gap', gx, claimY, gx, floor), line('gap', gx - 8, claimY, gx + 8, claimY), line('gap', gx - 8, floor, gx + 8, floor),
        ...[money(Math.abs(f.maxLoss - said)), f.maxLoss > said ? 'missing' : 'too much'].map((s, i) =>
          text('red', gx + (call ? -14 : 14), (claimY + floor) / 2 - 3 + i * 18, s, call ? 'end' : 'start')));
    }
  }
  // Drawn last, so its outline keeps the gap line from crossing the words.
  chart.append(text('strong', side, floor + 20, `You can lose ${money(f.maxLoss)}`, anchor));
  area.replaceChildren(el('figure', { className: 'payoff' }, el('figcaption', { textContent: 'What you make or lose on the last day' }), chart));
}

// ---------- showing a result ----------
function show(result, state, trade, text) {
  shown = { result, state, trade, text };
  const { claims, facts: f, counts } = result;
  if (!chosen || selected >= claims.length) selected = costliest(claims, f);
  const passage = el('div', { className: 'passage' });
  claims.forEach((c, i) => passage.append(sentence(c, i, f), ' '));
  const focused = document.activeElement?.closest?.('.claim')?.dataset.index;
  slot.append(receipt); // keep the receipt while the passage is rebuilt
  $('out').replaceChildren(passage);
  select(false);
  if (focused != null) $('out').querySelector(`[data-index="${focused}"]`)?.focus({ preventScroll: true });

  const [a, b] = guessMode ? ['Read the AI answer first.', 'Spot any mistake before checking the receipt.'] : headline(result);
  $('headline').replaceChildren(el('span', { textContent: a }), ' ', el('span', { textContent: b }));
  $('tradeLine').textContent = `The trade: the right to ${f.side === 'call' ? 'buy' : 'sell'} ${f.contracts * 100} ${f.ticker} shares at ${money(f.strike)}, bought for ${money(f.premium)} a share. Choose a sentence to ${guessMode ? 'guess and see the working' : 'see the working'}.`;

  const left = claims.filter(c => c.by === 'none').length, tips = claims.filter(c => c.topic === 'advice').length;
  if (guessMode) {
    const doneCount = guesses.size, rightCount = [...guesses.values()].filter(g => g.ok).length;
    $('tally').replaceChildren(el('span', { textContent: `${doneCount} of ${claims.length} sentences checked` + (doneCount ? ` · ${rightCount} guessed right` : '') }));
  } else {
    const tally = [['supported', counts.supported, 'backed'], ['contradicted', counts.contradicted, 'wrong'], ['unsupported', counts.unsupported - left - tips, 'with no source'],
      ['advice', tips, tips === 1 ? 'is advice' : 'are advice'],
      [state === 'pending' ? 'reading' : 'unchecked', left, state === 'pending' ? 'still reading' : 'not checked']];
    $('tally').replaceChildren(...tally.filter((t, i) => i < 3 || t[1]).map(([kind, number, word]) => el('span', { className: kind }, mark(kind), `${number} ${word}`)));
  }
  payoff();
  $('copyCorrected').disabled = false;
  $('shareLink').disabled = false;
  $('quizLink').disabled = false;
  $('guessToggle').disabled = false;
  $('guessToggle').setAttribute('aria-pressed', String(guessMode));
  $('guessToggle').textContent = guessMode ? 'Reveal all marks' : 'Test yourself first';
  refreshAuditExport();
}

function corrected(f) {
  const call = f.side === 'call';
  const parts = [`This trade buys ${f.contracts} ${f.ticker} ${f.side} contract${f.contracts === 1 ? '' : 's'}, which covers ${f.contracts * 100} shares, at a premium of ${money(f.premium)} per share.`,
    `The most you can lose is ${money(f.maxLoss)} (${money(f.premium)} × 100 shares × ${f.contracts}).`,
    `Breakeven at expiration is ${money(f.breakeven)} (${money(f.strike)} ${call ? '+' : '−'} ${money(f.premium)}). The stock must finish ${call ? 'above' : 'below'} that price for the trade to make money.`];
  if (f.spot != null) parts.push(f.moveDollars * (call ? 1 : -1) > 0
    ? `With the stock at ${money(f.spot)}, it must ${call ? 'rise' : 'fall'} ${money(Math.abs(f.moveDollars))} (${Math.abs(f.movePct).toFixed(1)}%) to reach breakeven.`
    : `The stock is at ${money(f.spot)}, already past breakeven.`);
  parts.push(`The premium paid is ${f.accountPct.toFixed(1)}% of the ${money(f.account)} account.`);
  if (f.riskLimit != null) parts.push(`That ${f.overLimit ? 'is over' : 'is within'} the ${f.riskLimit}% risk limit of ${money(f.limitDollars)}.`);
  return parts.join(' ');
}

async function copy(text, button) {
  const label = button.dataset.label ??= button.textContent;
  $('manualCopy').hidden = true;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
  catch {
    $('manualCopy').hidden = false; $('manualCopy').value = text; $('manualCopy').select();
    button.textContent = 'Copy it from the box below';
  }
  setTimeout(() => { button.textContent = label; }, 2500);
}

// ---------- share links: the data stays after the # sign ----------
function encodeShare(data) {
  let binary = ''; for (const byte of new TextEncoder().encode(JSON.stringify(data))) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function decodeShare(fragment) {
  const value = fragment.match(/^#r=([A-Za-z0-9_-]+)/)?.[1];
  if (!value) return null;
  try {
    const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
    return data?.trade && typeof data.text === 'string' ? { ...data, guess: /&guess=1\b/.test(fragment) } : null;
  } catch { return null; }
}

// ---------- checking ----------
function getModel() {
  model ??= import(LIB).then(transformers => loadModel({ transformers, onProgress: p => {
    if (p.status === 'progress' && p.file?.endsWith('.onnx') && p.total && shown?.state === 'pending')
      $('status').textContent = `Numbers are checked. Downloading the language model: ${Math.round(p.loaded / p.total * 100)}%`;
  } })).catch(e => { model = null; throw e; });
  return model;
}

async function check() {
  const id = ++job, trade = readTrade(), text = $('text').value;
  const problems = validateTrade(trade).map(explain);
  if (!text.trim()) problems.push({ key: null, message: 'Paste an explanation to check.' });
  for (const input of fields) {
    if (problems.some(p => p.key === input.name)) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
  $('error').textContent = problems.map(p => p.message).join(' ');
  if (problems.length) {
    const first = fields.find(i => i.hasAttribute('aria-invalid')) ?? $('text');
    first.closest('details')?.setAttribute('open', '');
    first.focus();
    return false;
  }
  chosen = false;
  guesses.clear();
  auditNotes.clear();
  $('status').textContent = 'Checking the numbers…';
  const first = await checkText(trade, text, null);
  if (id !== job) return false;
  if (!first.claims.length) { $('error').textContent = 'No sentences were found in that text. Paste full sentences.'; return false; }
  const needsModel = first.claims.some(c => c.by === 'none');
  if (!needsModel) {
    show(first, 'done', trade, text);
    $('status').textContent = 'Check finished locally (numbers and rules settled every sentence; 0 MB downloaded).';
    return true;
  }
  if (skipModel) {
    show(first, 'failed', trade, text);
    $('status').textContent = 'Math & rules checked locally (90 MB wording download skipped).';
    return true;
  }
  show(first, 'pending', trade, text);
  $('status').textContent = 'Numbers are checked. Loading the language model…';
  getModel().then(async nli => {
    if (id !== job || skipModel) return;
    $('status').textContent = 'Numbers are checked. Reading the wording…';
    const full = await checkText(trade, text, nli);
    if (id !== job || skipModel) return;
    show(full, 'done', trade, text);
    $('status').textContent = 'Check finished.';
  }).catch(e => {
    console.warn(e);
    if (id !== job) return;
    show(first, 'failed', trade, text);
    $('status').textContent = 'The language model could not load. Numbers and fixed rules were checked. Other wording was not. Check your connection and reload the page.';
  });
  return true;
}

function loadExample(i) {
  const e = examples[i];
  if (!e) return;
  setForm(e.trade, e.text);
  $('answerSource').textContent = e.source;
  if (location.hash.startsWith('#r=')) history.replaceState(null, '', location.pathname);
  check();
}

function loadShared() {
  const data = decodeShare(location.hash);
  if (!data) return false;
  guessMode = Boolean(data.guess);
  setForm(data.trade, data.text);
  if (!$('example').querySelector('[value=shared]')) $('example').add(new Option('From a share link', 'shared'));
  $('example').value = 'shared';
  $('answerSource').textContent = data.guess ? 'Loaded as a student quiz (marks hidden).' : 'Loaded from a share link.';
  check();
  return true;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  if (!await check()) return;
  if (edited) {
    if (!$('example').querySelector('[value=own]')) $('example').add(new Option('Your own trade', 'own'));
    $('example').value = 'own';
    $('answerSource').textContent = 'Your own trade and text.';
  }
  document.querySelector('.stage').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth', block: 'start' });
});
form.addEventListener('input', () => { edited = true; });
examples.forEach((e, i) => $('example').append(new Option(e.name, i)));
$('example').onchange = () => { if (/^\d+$/.test($('example').value)) loadExample(+$('example').value); };
$('copyCorrected').onclick = () => shown && copy(corrected(shown.result.facts), $('copyCorrected'));
$('guessToggle').onclick = () => {
  if (!shown) return;
  guessMode = !guessMode;
  if (guessMode) { guesses.clear(); selected = 0; chosen = true; }
  show(shown.result, shown.state, shown.trade, shown.text);
};
$('skipModel').onclick = () => {
  skipModel = !skipModel;
  $('skipModel').textContent = skipModel ? 'Enable wording model (~90 MB)' : 'Math & rules only (skip 90 MB download)';
  if (shown) check();
};
$('shareLink').onclick = () => {
  if (!shown) return;
  const fragment = `#r=${encodeShare({ trade: shown.trade, text: shown.text })}`;
  history.replaceState(null, '', fragment);
  copy(location.origin + location.pathname + fragment, $('shareLink'));
};
$('quizLink').onclick = () => {
  if (!shown) return;
  const fragment = `#r=${encodeShare({ trade: shown.trade, text: shown.text })}&guess=1`;
  copy(location.origin + location.pathname + fragment, $('quizLink'));
};
addEventListener('hashchange', loadShared);
phone.addEventListener('change', () => shown && place());
new ResizeObserver(() => { const w = $('payoffArea').clientWidth; if (shown && w !== +$('payoffArea').dataset.width) { $('payoffArea').dataset.width = w; payoff(); } }).observe($('payoffArea'));

if (results) {
  const p = x => `${(100 * x).toFixed(0)}%`;
  const head = el('tr', {}, ...['Method', 'Unbacked claims flagged', 'Flags that were right', 'Backed claims kept'].map(t => el('th', { scope: 'col', textContent: t })));
  const body = results.rows.map(r => el('tr', {}, el('th', { scope: 'row', textContent: r.name }), ...[r.recall, r.precision, r.kept].map((x, i) => { const td = el('td', { textContent: p(x) }); td.dataset.label = head.cells[i + 1].textContent; return td; })));
  $('resultsBody').append(...results.notes.map(t => el('p', { textContent: t })), el('div', { className: 'scroll', tabIndex: 0 }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...body))));
}

if (!loadShared()) loadExample(0);
