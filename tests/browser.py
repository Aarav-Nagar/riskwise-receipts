"""Real-browser check: python tests/browser.py <screenshot folder>. Starts its own server (PORT, default 4194)."""
import os, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parents[1]; shots = pathlib.Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True); port = os.environ.get('PORT', '4194')
url = f'http://127.0.0.1:{port}/'
server = subprocess.Popen(['node', 'serve.mjs'], cwd=root, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL)
done = "/finished|could not load/.test(document.getElementById('status').textContent)"
try:
    time.sleep(1)
    exe = pathlib.Path(os.environ['LOCALAPPDATA']) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=str(exe) if exe.exists() else None)
        page = b.new_context(viewport={'width': 1440, 'height': 900}).new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        t = time.time(); page.goto(url)
        page.wait_for_selector('.claim'); print('numbers shown after', round(time.time() - t, 2), 's')
        assert page.inner_text('#headline').split() == 'The AI said you could lose $3.20. The real answer is $640.'.split()
        assert page.inner_text('.claim >> nth=0 >> del') == '$3.20' and page.inner_text('.claim >> nth=0 >> ins') == '$640'
        assert page.locator('#receiptSlot .paper').bounding_box()['y'] + page.locator('#receiptSlot .paper').bounding_box()['height'] <= 900
        page.wait_for_function(done, timeout=180000)
        print(page.inner_text('#status'), round(time.time() - t, 1), 's'); print(page.inner_text('#tally').replace('\n', ', '))
        assert page.evaluate("[...document.fonts].filter(f => f.status === 'loaded').length") >= 2
        page.click('.claim >> nth=2'); assert '6.4%' in page.inner_text('#receipt') and page.get_attribute('.claim >> nth=2', 'aria-pressed') == 'true'
        page.focus('.claim >> nth=1'); page.keyboard.press('Enter'); assert '$108.20' in page.inner_text('#receipt')
        page.keyboard.press('Tab'); page.keyboard.press(' '); assert '6.4%' in page.inner_text('#receipt')
        chart = page.locator('.payoff svg'); assert chart.bounding_box()['width'] > 500 and '$636.80missing' in chart.text_content()
        page.evaluate('scrollTo(0, 0)'); page.click('.claim >> nth=0'); time.sleep(0.5)
        page.screenshot(path=str(shots / 'hero-1440.png'))
        page.screenshot(path=str(shots / 'page-1440.png'), full_page=True)
        # guess-first mode hides marks until the user picks a verdict for that sentence
        page.click('#guessToggle'); assert page.locator('.claim.masked').count() > 0 and page.locator('#receipt .guess-choices').count() == 1
        page.click('#receipt .guess-choices button >> nth=1'); assert page.locator('#receipt .verdict').count() == 1
        page.click('#guessToggle'); assert page.locator('.claim.masked').count() == 0
        # the share link keeps everything after the # sign and reopens the same check
        page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
        page.click('#copyCorrected'); copied = page.evaluate('navigator.clipboard.readText()'); assert '$640' in copied and '$3.20 per share' in copied
        page.click('#shareLink'); link = page.evaluate('navigator.clipboard.readText()'); assert link.startswith(url + '#r=') and '?' not in link
        other = page.context.new_page(); other.goto(link); other.wait_for_selector('.claim'); assert other.input_value('#example') == 'shared' and '$640' in other.inner_text('#headline'); other.close()
        for i in ('1', '2', '3'):
            page.select_option('#example', i); page.wait_for_function(done, timeout=60000)
            for claim in page.locator('.claim').all():
                claim.click(); assert page.locator('#receipt .verdict').count() == 1 and 'undefined' not in page.inner_text('#receipt')
            assert page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0
            page.click('.claim >> nth=0'); page.screenshot(path=str(shots / f'example-{i}.png'), full_page=True)
        page.select_option('#example', '0'); page.wait_for_function(done, timeout=60000)
        for w in (820, 390, 320):
            page.set_viewport_size({'width': w, 'height': 844}); time.sleep(0.3)
            over = page.evaluate('document.documentElement.scrollWidth - innerWidth'); print(w, 'overflow', over); assert over <= 0
            page.click('.claim >> nth=2')
            assert page.evaluate("!!document.querySelector('.passage #receipt')") == (w < 700)
            if w < 700: assert page.evaluate("document.querySelector('.claim[aria-pressed=true]').nextElementSibling.id") == 'receipt'
        # chart labels stay inside the picture and clear of each other, for calls and puts
        for w in (1440, 820, 390, 320):
            page.set_viewport_size({'width': w, 'height': 844})
            for i in ('1', '2', '3', '0'):
                page.select_option('#example', i); page.wait_for_function(done, timeout=60000); time.sleep(0.3)
                bad = page.evaluate("""() => { const s = document.querySelector('.payoff svg').getBoundingClientRect(), t = [...document.querySelectorAll('.payoff text')].map(e => [e.textContent, e.getBoundingClientRect()]);
                  const out = t.filter(([, r]) => r.left < s.left - 1 || r.right > s.right + 1).map(([n]) => 'outside: ' + n);
                  t.forEach(([a, p], i) => t.slice(i + 1).forEach(([b, q]) => { if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 4 && q.top < p.bottom - 4) out.push(a + ' / ' + b) })); return out }""")
                assert not bad, (w, i, bad)
                # the receipt stays on screen while scrolling, so the chart must never run under it
                if w >= 700: assert page.evaluate("document.querySelector('.payoff svg').getBoundingClientRect().right <= document.getElementById('receiptSlot').getBoundingClientRect().left"), (w, i)
                if w < 1440: page.locator('.payoff').screenshot(path=str(shots / f'chart-{w}-{i}.png'))
        page.select_option('#example', '0'); page.wait_for_function(done, timeout=60000)
        page.fill('[name=ticker]', 'KITE'); assert 'made up' in page.inner_text('#answerSource'); page.click('#run')
        page.wait_for_function("document.getElementById('example').value === 'own'")
        page.fill('[name=premium]', '0'); page.click('#run'); assert 'greater than zero' in page.inner_text('#error') and page.get_attribute('[name=premium]', 'aria-invalid') == 'true'
        page.fill('[name=premium]', '3'); page.fill('#text', ' '); page.click('#run'); assert 'Paste an explanation' in page.inner_text('#error')
        still = b.new_page(reduced_motion='reduce'); still.goto(url); still.wait_for_selector('.claim'); still.click('.claim >> nth=1')
        assert still.evaluate("document.getAnimations().length") == 0
        # model blocked: numbers must still work and wording must not be passed
        page = b.new_page(); page.route('**/cdn.jsdelivr.net/**', lambda r: r.abort()); page.goto(url)
        page.wait_for_function("/could not load/.test(document.getElementById('status').textContent)")
        assert page.locator('.claim.reading').count() == 0 and page.locator('.claim.unchecked').count() > 0 and '$640' in page.inner_text('#receipt')
        print('offline path ok; page errors:', errors); assert not errors
        b.close()
finally: server.terminate()
