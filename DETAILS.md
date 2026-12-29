# RiskWise Receipts: the full details

This is the long version, with the method, test results, sources and limits. The short version is in [README.md](README.md).

Paste what a chatbot told you about an options trade. RiskWise Receipts checks each sentence against the trade's own numbers and marks it **backed**, **wrong** or **no source**. Choose a sentence and a receipt shows the working for that claim, step by step.

![A checked explanation](docs/screenshot.png)

## The problem

New traders ask chatbots to explain options. The answers sound sure of themselves even when the numbers are invented. In our test, a small model answered questions about 11 made-up trades. Of its 64 scored claims, the trade details backed only 9. They conflicted with 28 and said nothing about the other 27.

## How it works

1. **Calculator.** `docs/facts.js` works out the maximum loss, breakeven, move needed, days left and share of the account. It never guesses a missing input.
2. **Number check.** `docs/checker.js` finds each number in the text, decides what it describes and compares it with the calculator. A few fixed rules catch call/put mix-ups, risk-limit claims and promises of certainty.
3. **Language model.** Sentences without numbers go to [nli-deberta-v3-xsmall](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall). For every fact on the sheet, it scores whether that fact backs the sentence or conflicts with it.
4. **Receipt.** `docs/receipt.js` lays out the figures behind each verdict. It never changes a verdict.

The model cannot overrule the calculator, and it never writes claims. It runs in your browser, so your trade and text are not uploaded. Opening the page starts a download of about 90 MB from Hugging Face, plus the Transformers.js library from jsDelivr. Numbers are checked without waiting for it.

The page opens on a worked example. It also draws the profit or loss at expiration, copies a corrected explanation built only from calculated figures, and makes a share link. The link keeps the trade and text after the `#` sign, which is not sent to the site. Anyone who has the link can read them.

## Run it

```bash
npm install
npm start        # http://127.0.0.1:4173
npm test
python tests/browser.py <screenshot folder>   # needs Playwright
npm run eval     # repeats the measurements below
```

The app itself needs no build step or API key.

## Results

**Real AI answers**, 64 scored claims. The trade details back 9 of them, conflict with 28 and say nothing about 27. A claim counts as flagged if it is marked wrong or no source.

| Method | Unbacked claims flagged | Flags that were right | Backed claims kept |
|---|---|---|---|
| **Calculator, rules and model** | 53 of 55 (96%) | 98% | 8 of 9 |
| Number matching only | 29 of 55 (53%) | 100% | 9 of 9 |
| Language model only | 55 of 55 (100%) | 92% | 4 of 9 |

**Matched true and false sentences**, 150 of each: all 150 false sentences were flagged, and so were 16 of 150 true ones. All 16 were wording claims.

**Second unseen test (`eval/data/test-2.json`, 12 new trades, 371 scored T/F statements):** After rebuilding the payoff engine (`docs/payoff.js`), table parser (`docs/read.js`), and worked-sum checks and freezing commit `6e88e96` before `test-2.json` was written:

| Statement set | v1 true backed / wrong | v2 (`6e88e96`) true backed / wrong | v2 false caught (wrong or no source) |
|---|---|---|---|
| Claude Sonnet 5.6 (60 T, 60 F) | 21 / 18 | 54 / 1 | 58 of 60 |
| Gemini 4 (60 T, 60 F) | 10 / 31 | 43 / 11 | 51 of 60 |
| Claude Haiku 5.5 answers (126 T, 5 F) | 66 / 37 | 114 / 6 | 4 of 5 |

- After `eval/results-2.json` ran on `6e88e96`, we fixed the bugs surfaced by `test-2` (risk-cap precedence, contractions like `doesn't`, `calls`/`puts` counts, `pay out` payoffs, date spans inside phrases, `to trade above`, `profit =` formulas, and intrinsic/time-value wording). On `test-2` after those fixes, true claims marked wrong fell from 18 to 0 (228 of 246 backed, 0 wrong, and 124 of 125 false claims caught).
- **Independent contract oracle (`eval/oracle.mjs`, 250 synthetic contracts, 2,000 specification statements):** Backed `1,000/1,000` true claims (`0` wrong) and caught `1,000/1,000` false claims.
- **Unseen post-freeze holdout (`eval/data/test-3.json` -> `eval/results-3.json`, frozen `f028aab`):** 82 statements were generated on 9 fresh trades (`APEX..JOLT`) across three open-weight models (`qwen2.5:7b-instruct`, `gemma3:12b`, `llama3.1:8b`) and independently audited against trade math (`35 T`, `37 F`, `10 N` subjective skipped): `30/35` true claims backed (`2` risk-limit false alarms on `HAZE`/`IRIS`, `3` no source) and `30/37` false claims caught/flagged (`20` wrong, `10` no source; `7` attribution/settlement/date phrasings backed). `docs/checker.js`, `docs/payoff.js`, and `docs/facts.js` remain frozen at `f028aab` so `test-3` stays strictly unseen.
- We also added **Test yourself first** quiz assignment links (`#quizLink`), math-only no-90MB mode (`#skipModel`), per-claim teacher overrides & CSV audit (`#auditExport`), and randomized numbers + interactive 3-question drills on `docs/practice.html`. No classroom study with real students has been conducted yet.

How the first test was run:

- The checker was tuned on 10 trades, then frozen in commit `fc7f0e4`. Labels were committed before the first scored run.
- Fourteen test answers were generated. The 11 that were ready when labelling began were used.
- 65 of the 129 sentences were left out: 42 general or filler statements, 1 ambiguous one, and 22 that may have been cut short.
- **Correction after the first run:** our script trimmed answers at the last full stop, which could be a decimal point, so "$7.49" could be saved as "$7." We now leave out every sentence ending in a whole number, whatever its label or result. Before this, the main result was 72 of 74 flagged and 11 of 12 kept.
- One checker bug was also fixed after the first run. It had shown up in an unscored sentence, and the fix changed no score.
- The AI assistant that wrote the checker also wrote the labels and the matched sentences. No person has reviewed them yet.

## Known limits

- Single-leg long calls and puts only.
- The first test has only 9 backed claims, so its "kept" rate is rough.
- It can misread odd wording. "You pay $5" is treated as a maximum-loss claim, so the verdict is right but the reason it gives is not.
- The mistakes we found in the first test (rejecting "You could end up with nothing", accepting the premium as the strike price, and backing a false "unlimited gain") are fixed. We fixed them after seeing them, so the first test no longer counts as unseen, and neither does the second.
- "No source" means your inputs don't back the claim. The claim may still be true.
- The test answers came from a small model. Stronger chatbots make fewer and subtler mistakes.
- This is an educational tool. It does not recommend trades.

## Built during ForgeHacks

Everything in this repository was made during the December 2026 event. The idea builds on [RiskWise](https://github.com/Aarav-Nagar/RiskWise), an existing options-review app that also keeps risk math separate from AI text. No RiskWise code was copied.

**AI use.** Claude Code (Claude Opus 5.6, and Claude Sonnet 5.6 for the redesign) wrote the code, tests, labels and this README at Aarav Nagar's request. OpenAI Codex models helped with the redesign. Google Gemini models helped fix the rebuilt checker, add guess mode and write part of the second test. The labels still need a human check. Qwen2.5-1.5B-Instruct wrote the test answers. DeBERTa runs inside the app.

**Credits.** [Transformers.js](https://github.com/huggingface/transformers.js), [nli-deberta-v3-xsmall](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall) with [Xenova's ONNX version](https://huggingface.co/Xenova/nli-deberta-v3-xsmall), and [Qwen2.5-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct), all Apache 2.0. The fonts are [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) and [Sometype Mono](https://github.com/googlefonts/sometype-mono), under the SIL Open Font License, with copies in `docs/fonts/`. This project is MIT licensed.
