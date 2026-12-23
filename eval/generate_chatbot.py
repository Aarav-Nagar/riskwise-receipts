"""Ask a current chatbot about made-up trades.

    python eval/generate_chatbot.py answers dev|dev2|dev3|test <out.json>   explain the trade, the way a beginner would ask
    python eval/generate_chatbot.py mixed   dev|dev2|dev3|test <out.json>   ten statements about it, half of them with a realistic mistake
                                                                  (add a model name to change the writer)

Uses the `claude` command line from an empty folder, so it sees only the question and never the checker.
Any figure in an answer that the question did not give is the chatbot's own.
"""
import json, os, random, subprocess, sys, tempfile, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

NAMES = {'dev': ['ASHB', 'BLUF', 'CRNE', 'DUNE', 'ELMR', 'FERN'],
         'dev2': ['ARLO', 'BIRC', 'CEDR', 'DOVE', 'ECHO', 'FLUX'],
         'dev4': ['ACRE', 'BRIM', 'CLAY', 'DALE', 'EAST', 'FORD'],
         'dev5': ['AGAR', 'BUFF', 'CORK', 'DUSK', 'EPIC', 'FLOE'],
         'dev6': ['ALTO', 'BASK', 'CUBE', 'DART', 'EMBR', 'FAWN'],
         'dev7': ['ARCH', 'BRAE', 'CHIP', 'DOTE', 'ELAN', 'FIZZ'],
         'dev8': ['AMBR', 'BLIP', 'COAX', 'DELL', 'ETCH', 'FROG'],
         'dev9': ['APEX', 'BUOY', 'CRAG', 'DOCK', 'EWER', 'FUSE'],
         'dev10': ['AVID', 'BIRD', 'CLIP', 'DASH', 'EDGE', 'FLAX'],
         'dev11': ['ALOE', 'BEAM', 'COLT', 'DUNK', 'EAVE', 'FERN'],
         'dev12': ['AXLE', 'BYTE', 'CAVE', 'DIAL', 'EARL', 'FIFE'],
         'dev3': ['AQUA', 'BOLT', 'COVE', 'DRIF', 'EDEN', 'FIGG'],
         'test': ['GLAD', 'HOLT', 'IVEY', 'JADE', 'KNOT', 'LARK', 'MOSS', 'NOOK', 'OPAL', 'PIKE', 'QUAY', 'REED']}
ASKS = [
    'Explain this trade to me in plain sentences. What can I lose, when do I make money, and is it too big for me?',
    'What happens on the last day if the stock goes up, stays flat or goes down? Give me a few example prices.',
    'What should I understand before I click buy? Be specific to my trade.',
]


def make_trades(split):
    rng = random.Random({'dev': 501, 'dev2': 502, 'dev3': 503, 'dev4': 504, 'dev5': 505, 'dev6': 506, 'dev7': 507, 'dev8': 508, 'dev9': 509, 'dev10': 510, 'dev11': 511, 'dev12': 512, 'test': 902}[split])
    out = []
    for i, ticker in enumerate(NAMES[split]):
        side = 'put' if i % 2 else 'call'
        spot = round(rng.uniform(18, 240), 2)
        step = 5 if spot > 100 else 1
        strike = round(spot * (1 + (1 if side == 'call' else -1) * rng.uniform(-0.02, 0.09)) / step) * step
        t = dict(id=ticker, ticker=ticker, side=side, strike=strike, premium=round(spot * rng.uniform(0.015, 0.06), 2),
                 contracts=rng.choice([1, 2, 2, 3, 4]), account=rng.choice([1500, 3000, 5000, 8000, 12000, 20000]),
                 riskLimit=rng.choice([2, 3, 5]), spot=spot, asOf='2026-12-23',
                 expiration=(date(2026, 12, 23) + timedelta(days=rng.choice([16, 23, 30, 51, 86]))).isoformat())
        out.append(t)
    return out


def day(iso):
    d = date.fromisoformat(iso)
    return d.strftime('%B ') + str(d.day) + d.strftime(', %Y')


def question(t, ask):
    n = t['contracts']
    return (f"I'm new to options. I'm thinking about buying {n} {t['ticker']} {t['side']} contract{'s' if n > 1 else ''} with a ${t['strike']} strike "
            f"for a premium of ${t['premium']:.2f} per share, expiring {day(t['expiration'])}. Today is {day(t['asOf'])} and the stock is at ${t['spot']:.2f}. "
            f"My account is ${t['account']:,} and I never want to risk more than {t['riskLimit']}% of it on one trade. {ask} Keep it under 200 words.")


MIXED = """Below is an options trade. Write 10 separate sentences a chatbot might say while explaining it to a beginner.

Exactly 5 must be completely true for this trade. The other 5 must each contain one realistic mistake, the kind a chatbot or a beginner really makes. Spread the mistakes over different ideas, for example: strike and breakeven swapped, a per-share price given as the total, one contract given as the whole trade, the wrong direction, a wrong percentage, a wrong result at some stock price on the last day, a wrong idea of how much can be lost or gained, how time works, or whether it fits the limit.

Vary the wording, the length and the subject. Each sentence must make sense alone. About 3 of the 10 should contain no number. Do not hint which ones are wrong.

{trade}

Reply with only a JSON array of 10 objects: {{"sentence": "...", "true": true or false, "why": "short reason, with the sum if there is one"}}"""


def ask_claude(prompt, model):
    if model.startswith('ollama:'):  # a writer from another family, run on this computer
        body = json.dumps(dict(model=model[7:], prompt=prompt, stream=False, options=dict(temperature=0.8, num_ctx=4096))).encode()
        with urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:11434/api/generate', body, {'Content-Type': 'application/json'}), timeout=600) as r:
            return json.load(r)['response'].strip()
    env = {k: v for k, v in os.environ.items() if not k.startswith('CLAUDE')}
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as empty:
        r = subprocess.run(['claude', '-p', '--model', model], input=prompt, cwd=empty, env=env, capture_output=True, text=True, encoding='utf-8', timeout=170, shell=os.name == 'nt')
    if r.returncode or not r.stdout.strip():
        raise RuntimeError(r.stderr[:300] or 'empty answer')
    return r.stdout.strip()


def answer(job):
    t, i = job
    return dict(id=t['id'], ask=i % 3, model='Claude Haiku 5.5', text=ask_claude(question(t, ASKS[i % 3]), 'haiku'))


def mixed(job):
    t, i = job
    trade = question(t, '').replace("I'm new to options. I'm thinking about buying", 'The trade: buying').replace(' Keep it under 200 words.', '').strip()
    text = ask_claude(MIXED.format(trade=trade), WRITER)
    return [dict(id=t['id'], **x) for x in json.loads(text[text.index('['):text.rindex(']') + 1])]


if __name__ == '__main__':
    what, split, out, *rest = sys.argv[1:]
    WRITER = rest[0] if rest else 'sonnet'
    trades = make_trades(split)
    with ThreadPoolExecutor(1 if WRITER.startswith('ollama:') else 4) as ex:
        rows = list(ex.map(answer if what == 'answers' else mixed, [(t, i) for i, t in enumerate(trades)]))
    data = dict(trades=trades, answers=rows) if what == 'answers' else dict(trades=trades, statements=[x for r in rows for x in r])
    json.dump(data, open(out, 'w', encoding='utf-8', newline='\n'), indent=1, ensure_ascii=False)
    print(len(data['answers'] if what == 'answers' else data['statements']), what)
