"""Real-browser check: python tests/browser.py <screenshot folder>. Starts its own server."""
import os, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parents[1]; shots = pathlib.Path(sys.argv[1]); port = '4187'
server = subprocess.Popen(['node', 'serve.mjs'], cwd=root, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL)
try:
    time.sleep(1)
    exe = pathlib.Path(os.environ['LOCALAPPDATA']) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=str(exe) if exe.exists() else None)
        page = b.new_page(viewport={'width': 1280, 'height': 900}); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.goto(f'http://127.0.0.1:{port}/'); page.click('#run'); t = time.time()
        page.wait_for_selector('.claims li'); print('numbers shown after', round(time.time() - t, 2), 's')
        page.wait_for_function("/finished|could not load/.test(document.getElementById('status').textContent)", timeout=180000)
        print(page.inner_text('#status'), round(time.time() - t, 1), 's'); print(page.inner_text('#out')[:1800])
        page.screenshot(path=str(shots / 'receipts-1280.png'), full_page=True)
        for w in (820, 390, 320):
            page.set_viewport_size({'width': w, 'height': 800})
            over = page.evaluate('document.documentElement.scrollWidth - innerWidth'); print(w, 'overflow', over); assert over <= 0
            if w == 390: page.screenshot(path=str(shots / 'receipts-390.png'), full_page=True)
        page.fill('[name=premium]', '0'); page.click('#run'); assert 'greater than zero' in page.inner_text('#error')
        page.fill('[name=premium]', '3'); page.fill('#text', ' '); page.click('#run'); assert 'Paste an explanation' in page.inner_text('#error')
        # model blocked: numbers must still work and wording must not be passed
        page = b.new_page(); page.route('**/cdn.jsdelivr.net/**', lambda r: r.abort()); page.goto(f'http://127.0.0.1:{port}/'); page.click('#run')
        page.wait_for_function("/could not load/.test(document.getElementById('status').textContent)"); assert page.locator('.reading').count() == 0
        print('offline path ok; page errors:', errors); assert not errors
        b.close()
finally: server.terminate()
