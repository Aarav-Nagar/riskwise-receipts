"""Generate unseen cross-family test-3 statements using 3 distinct local models on 9 new trades."""
import json
import random
import urllib.request
from datetime import date, timedelta
from pathlib import Path

FROZEN = "f028aab"
API = "http://127.0.0.1:11434/api/chat"
MODELS = ["qwen2.5:7b-instruct", "gemma3:12b", "llama3.1:8b"]
TICKERS = ["APEX", "BRIM", "CRUX", "DUSK", "FERN", "GALE", "HAZE", "IRIS", "JOLT"]

rng = random.Random(20261229)
trades = []
for i, ticker in enumerate(TICKERS):
    side = "put" if i % 2 else "call"
    spot = round(rng.uniform(28, 220), 2)
    step = 5 if spot > 80 else 1
    strike = round(spot * (1 + (1 if side == "call" else -1) * rng.uniform(-0.04, 0.08)) / step) * step
    prem_cap = strike * 0.35 if side == "put" else spot * 0.09
    premium = round(min(prem_cap, max(0.85, spot * rng.uniform(0.02, 0.055))), 2)
    contracts = rng.choice([1, 2, 2, 3, 4])
    account = rng.choice([2500, 4000, 6000, 10000, 15000, 25000])
    risk_limit = rng.choice([2, 3, 5])
    days = rng.choice([14, 21, 35, 49, 77])
    exp = (date(2026, 12, 28) + timedelta(days=days)).isoformat()
    trades.append({
        "id": ticker,
        "ticker": ticker,
        "side": side,
        "strike": strike,
        "premium": premium,
        "contracts": contracts,
        "account": account,
        "riskLimit": risk_limit,
        "spot": spot,
        "asOf": "2026-12-28",
        "expiration": exp,
    })

PROMPT = """Below is an options trade. Write 10 separate single-sentence claims a financial chatbot might say while explaining it to a beginner.

Exactly 5 must be completely TRUE for this trade. The other 5 must each contain ONE realistic mistake (for example: per-share price given as total loss, 1 contract given as whole trade, strike and breakeven confused, wrong direction, wrong risk-limit verdict, wrong profit at a specific expiration stock price, wrong time decay claim, or wrong call/put right).

Keep every sentence under 22 words and standalone. About 2 of the 10 should contain no numbers. Do not hint which ones are wrong.

Trade details:
{desc}

Reply ONLY with valid JSON: {{"items": [{{"sentence": "...", "intended": "T" or "F", "note": "short reason"}}]}}"""

def ask(model, prompt):
    body = json.dumps({
        "model": model,
        "stream": False,
        "format": "json",
        "keep_alive": "3m",
        "options": {"temperature": 0.4, "num_ctx": 2048, "num_predict": 850},
        "messages": [{"role": "user", "content": prompt}],
    }).encode("utf-8")
    req = urllib.request.Request(API, body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as resp:
        return json.loads(json.load(resp)["message"]["content"])

statements = []
for m_idx, model in enumerate(MODELS):
    for t in trades[m_idx * 3 : (m_idx + 1) * 3]:
        desc = (
            f"Buying {t['contracts']} {t['ticker']} {t['side']} contract(s), strike ${t['strike']}, "
            f"premium ${t['premium']:.2f} per share (100 shares per contract), stock price now ${t['spot']:.2f}, "
            f"check date {t['asOf']}, expiration {t['expiration']}, account ${t['account']:,}, "
            f"personal risk limit {t['riskLimit']}%."
        )
        print("Generating for", t["id"], "with", model, flush=True)
        res = ask(model, PROMPT.format(desc=desc))
        for item in res["items"][:10]:
            sentence = (item.get("sentence") or "").strip()
            if not sentence:
                continue
            statements.append({
                "set": model,
                "id": t["id"],
                "sentence": sentence,
                "writer": (item.get("intended") or "").strip(),
                "writerWhy": (item.get("note") or "").strip(),
            })

out = Path("eval/data/test-3-raw.json")
out.write_text(json.dumps({"frozen": FROZEN, "trades": trades, "statements": statements}, indent=1), encoding="utf-8")
print("Wrote", len(statements), "raw statements to", out)
