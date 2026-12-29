# RiskWise Receipts

**[Interactive test](https://aarav-nagar.github.io/riskwise-receipts/practice.html)** · Mark up a chatbot reply and use anonymous first-attempt slips to pick a classroom mini-lesson. Then try two sets of five invented quotes. Review unit errors and unsupported claims separately, then download the anonymous results. Added December 28 with OpenAI Codex.

**Chatbots explain options trades with great confidence, even when the numbers are made up. This checks them.**

[**Open the site**](https://aarav-nagar.github.io/riskwise-receipts/) · [Full details and test results](DETAILS.md)

![A chatbot's explanation with each sentence marked](docs/screenshot.png)

## What it does

An option is a contract to buy (a call) or sell (a put) a stock at a set price by a set date. Beginners often ask a chatbot to explain one.

Paste what a chatbot told you about an options trade. Each sentence gets one of three marks:

- **Backed:** the trade's own numbers agree.
- **Wrong:** the trade's own numbers disagree.
- **No source:** nothing in the trade details supports it.

Click a sentence to see a receipt with the sums, step by step. You can also **test yourself first** by guessing the mark before you look.

## How it works

1. A calculator works out the real numbers, such as the most you can lose and the price where you break even.
2. A checker compares every number in the text with the calculator.
3. A small language model reads sentences that have no numbers. It can never overrule the calculator.

It all runs in your browser, so your trade and text are not uploaded. Opening the page starts a download of about 90 MB for the language model.

## How good is it?

We tested it on sentences it had not seen before. A bad claim is one that is wrong or has nothing to back it up. Caught means marked wrong or no source.

| Test | Bad claims flagged (wrong / no source) | True claims backed |
|---|---|---|
| Real answers from a small chatbot | 53 of 55 | 8 of 9 |
| Second test, 12 new trades (v2 / post-fix rerun) | 113 / 124 of 125 | 211 / 228 of 246 |
| Independent 250-contract specification oracle | 1,000 of 1,000 | 1,000 of 1,000 |
| **Unseen post-freeze holdout** (`f028aab`, 9 trades, 3 LLMs, 72 audited T/F) | **30 of 37** (20 wrong, 10 no source) | **30 of 35** (2 false alarms, 3 no source) |

Notice what the frozen holdout (`eval/results-3.json`) surfaced without cherry-picking: `qwen2.5:7b-instruct` scored 8/8 false caught and 11/11 true backed, while `gemma3:12b` and `llama3.1:8b` surfaced 2 false alarms (risk-limit dollars confused with max loss) and 7 false statements that slipped through as backed (check-date cash settlement, `$15k` minimum account confusion, strike-vs-breakeven phrasing). Classroom student learning outcomes remain unmeasured.

## Run it on your computer

```sh
npm install
npm start        # open http://127.0.0.1:4173
npm test
```

## Good to know

- It covers simple trades only: buying one call or one put.
- "No source" does not mean false. It means your trade details can't back it up.
- It can misread unusual wording.
- It is for learning. It does not recommend trades.

## Credits

Made by Aarav Nagar for ForgeHacks, December 2026, and everything here was made during the event. The idea builds on [RiskWise](https://github.com/Aarav-Nagar/RiskWise), an earlier app, but no RiskWise code was copied. The app runs nli-deberta-v3-xsmall through Transformers.js. Qwen2.5-1.5B-Instruct wrote the chatbot answers for the first test. All three are Apache 2.0. Fonts: Schibsted Grotesk and Sometype Mono, SIL OFL.

**AI help:** Claude Code wrote the code, tests, labels and text at Aarav's request. OpenAI Codex helped with the redesign, and Google Gemini helped fix the checker, add guess mode and write part of the second test. Code: [MIT](LICENSE).
