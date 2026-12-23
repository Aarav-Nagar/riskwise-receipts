"""A second model labels every test sentence without seeing the writer's label or the checker.

    python eval/check_labels.py <statements.json> <trades.json> <out.json>

statements: [{"id", "sentence", ...}]. Output adds "second": T (true for this trade), F (false) or N (advice, general talk, or cannot be decided from the trade).
"""
import json, random, sys
from concurrent.futures import ThreadPoolExecutor
from generate_chatbot import ask_claude, question

PROMPT = """You are marking statements about an options trade. The buyer holds a long US option, 100 shares per contract. Results on the last day ignore fees.

{trade}

For each numbered statement answer T if everything it says is true for this trade, F if anything in it is false, or N if it is advice, a general remark, or cannot be decided from the trade. Work out every number yourself. Reasonable rounding with words like "about" is fine. Loose but fair beginner wording is T.

{items}

Reply with only a JSON array: [{{"n": 1, "label": "T", "why": "short reason with the sum"}}, ...]"""

rows, trades, out = json.load(open(sys.argv[1], encoding='utf-8')), {t['id']: t for t in json.load(open(sys.argv[2], encoding='utf-8'))}, sys.argv[3]


def mark(id):
    mine = [r for r in rows if r['id'] == id]
    random.Random(id).shuffle(mine)
    trade = question(trades[id], '').replace("I'm new to options. I'm thinking about buying", 'The trade: buying').replace(' Keep it under 200 words.', '').strip()
    text = ask_claude(PROMPT.format(trade=trade, items='\n'.join(f'{i}. {r["sentence"]}' for i, r in enumerate(mine, 1))), 'opus')
    for a in json.loads(text[text.index('['):text.rindex(']') + 1]):
        mine[a['n'] - 1].update(second=a['label'], secondWhy=a['why'])


with ThreadPoolExecutor(6) as ex:
    list(ex.map(mark, dict.fromkeys(r['id'] for r in rows)))
json.dump(rows, open(out, 'w', encoding='utf-8', newline='\n'), indent=1, ensure_ascii=False)
print(len(rows), 'marked,', sum('second' not in r for r in rows), 'missing')
