# RiskWise Receipts

Paste what a chatbot told you about an options trade. RiskWise Receipts checks each sentence against the trade's own numbers and marks it **backed**, **wrong** or **no source**.

![A checked explanation](docs/screenshot.png)

## The problem

New traders ask chatbots to explain options. The answers sound sure of themselves even when the numbers are invented. In our test, a small model answered questions about 11 made-up trades. Only 12 of its 86 checkable claims were right.

## How it works

1. **Calculator.** `docs/facts.js` works out the maximum loss, breakeven, move needed, days left and share of the account. It never guesses a missing input.
2. **Number check.** `docs/checker.js` finds each number in the text, decides what it describes and compares it with the calculator. A few fixed rules catch call/put mix-ups, risk-limit claims and promises of certainty.
3. **Language model.** Sentences without numbers go to [nli-deberta-v3-xsmall](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall). For every fact on the sheet, it scores whether that fact backs the sentence or conflicts with it.

The model cannot overrule the calculator, and it never writes claims. It runs in your browser, so your trade and text are not uploaded. The first check downloads about 90 MB from Hugging Face, plus the Transformers.js library from jsDelivr.

## Run it

```bash
npm install
npm start        # http://127.0.0.1:4173
npm test
npm run eval     # repeats the measurements below
```

The app itself needs no build step or API key.

## Results

**Unedited AI answers**, 86 scored claims (74 bad, 12 good):

| Method | Bad claims caught | Flags that were right | Good claims kept |
|---|---|---|---|
| **Calculator, rules and model** | 72 of 74 (97%) | 99% | 11 of 12 |
| Number matching only | 47 of 74 (64%) | 100% | 12 of 12 |
| Language model only | 72 of 74 (97%) | 92% | 6 of 12 |

**Matched true and false sentences**, 150 of each: all 150 false sentences were caught, and 16 of 150 true ones were wrongly flagged. All 16 were wording claims.

How the test was run:

- The checker was tuned on 10 trades, then frozen in commit `f46a436`. Labels were committed before the scored run, and the scores come from that version. One bug was fixed later, after it showed up in an unscored sentence. Repeating the test gave the same scores.
- Fourteen test answers were generated. The 11 that were ready when labelling began were used.
- 43 sentences were left out of the score: 42 general or filler statements and 1 ambiguous one.
- An AI assistant wrote the labels and the matched sentences. No person has reviewed them yet.

## Known limits

- Single-leg long calls and puts only.
- With only 12 good claims in the first test, its "good claims kept" rate is rough.
- It wrongly rejects "You could end up with nothing", which is true. This accounts for most of the 16 false alarms.
- It can pass a sentence whose number matches the wrong fact. One test answer gave the premium as the strike price, and the checker missed it.
- "No source" means your inputs don't back the claim. The claim may still be true.
- The test answers came from a small model. Stronger chatbots make fewer and subtler mistakes.
- This is an educational tool. It does not recommend trades.

## Built during ForgeHacks

Everything in this repository was made during the December 2026 event. The idea builds on [RiskWise](https://github.com/Aarav-Nagar/RiskWise), an existing options-review app that also keeps risk math separate from AI text. No RiskWise code was copied.

**AI use.** Claude Code (Claude Opus 5.6) wrote the code, tests, labels and this README at Aarav Nagar's request. Qwen2.5-1.5B-Instruct wrote the test answers. DeBERTa runs inside the app.

**Credits.** [Transformers.js](https://github.com/huggingface/transformers.js), [nli-deberta-v3-xsmall](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall) with [Xenova's ONNX version](https://huggingface.co/Xenova/nli-deberta-v3-xsmall), and [Qwen2.5-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct), all Apache 2.0. This project is MIT licensed.
