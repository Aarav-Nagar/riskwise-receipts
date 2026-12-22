"""Record the narrated demo from the local app. Usage: python video/make_demo.py <output.mp4>"""
import os, pathlib, re, subprocess, sys, tempfile, time, wave
import imageio_ffmpeg
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parents[1]; out = pathlib.Path(sys.argv[1]).resolve(); tmp = pathlib.Path(tempfile.mkdtemp()); ff = imageio_ffmpeg.get_ffmpeg_exe()
LINES = [
 "New options traders often ask a chatbot to explain a trade. The answer sounds confident, even when the numbers are made up. RiskWise Receipts checks each sentence before you believe it.",
 "You enter the trade, then paste what the AI said. This starter example buys two call contracts from a ten thousand dollar account. Press check.",
 "The AI said the most you can lose is three dollars and twenty cents. That is the price per share. The real maximum loss is six hundred and forty dollars. It also said this is two percent of the account. It is six point four percent.",
 "Some sentences have no number, so a language model reads them. It runs in the browser, and nothing you typed is uploaded. It backs the claim that the stock must rise, and rejects the claim that time is on your side. Volatility was never entered, so that claim is marked no source.",
 "Choose any sentence and its receipt shows the working. The picture underneath shows the real loss next to the loss the AI claimed.",
 "Here is a real answer from a small AI model about another made-up trade. It said the most you could lose is five thousand dollars. The real figure is one thousand, three hundred and seventy seven. It also got the strike price wrong.",
 "We tested sixty four claims that the checker had not been tuned on. Fifty five had no backing in the trade details, and it flagged fifty three of them. It kept eight of the nine backed ones. Matching numbers alone flagged only twenty nine. The language model alone kept only four backed ones.",
 "It still makes mistakes. In a second test, it wrongly flagged sixteen of one hundred and fifty true sentences. The AI assistant that wrote the checker also wrote the labels, and they still need a human check. It covers single calls and puts, and it does not give trading advice.",
 "Claude Code wrote the software at Aarav Nagar's request, OpenAI Codex models helped with the redesign, and this narration is computer generated. RiskWise Receipts. Check the claim before you take the trade.",
]
ps = ['Add-Type -AssemblyName System.Speech', '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer']
for i, t in enumerate(LINES): ps += [f"$s.SetOutputToWaveFile('{tmp / f'{i}.wav'}')", "$s.Speak('%s')" % t.replace("'", "''")]
(tmp / 'say.ps1').write_text('\n'.join(ps + ['$s.Dispose()']), encoding='utf-8-sig')
subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(tmp / 'say.ps1')], check=True)
def length(p):
    with wave.open(str(p)) as w: return w.getnframes() / w.getframerate()
dur = [length(tmp / f'{i}.wav') + 0.6 for i in range(len(LINES))]; print('narration', round(sum(dur), 1), 's'); assert sum(dur) < 175
port = '4188'; server = subprocess.Popen(['node', 'serve.mjs'], cwd=root, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL); time.sleep(1)
def see(page, what):
    claim = what not in ('#form', '#payoffArea', '#results')
    e = page.locator('.claim', has_text=what).first if claim else page.locator(what)
    if claim: e.evaluate("e => e.click()")  # choose it first, so the click does not interrupt the scroll
    e.evaluate("e => scrollTo({ top: scrollY + e.getBoundingClientRect().top - 110, behavior: 'smooth' })")
try:
    with sync_playwright() as p:
        exe = pathlib.Path(os.environ['LOCALAPPDATA']) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
        ctx = p.chromium.launch_persistent_context(str(tmp / 'profile'), executable_path=str(exe) if exe.exists() else None, viewport={'width': 1280, 'height': 720}, record_video_dir=str(tmp / 'v'), record_video_size={'width': 1280, 'height': 720})
        done = "document.getElementById('status').textContent === 'Check finished.'"
        warm = ctx.new_page(); warm.goto(f'http://127.0.0.1:{port}/'); warm.click('#run'); warm.wait_for_function(done, timeout=180000); warm.close()  # cache the model download
        page = ctx.new_page(); page.goto(f'http://127.0.0.1:{port}/'); start = time.monotonic(); at = 0.0
        def end(i):
            global at
            at += dur[i]; late = time.monotonic() - start - at
            if late > 0.3: print('late in', i, round(late, 1))
            time.sleep(max(0, -late))
        page.mouse.move(640, 400); end(0)
        see(page, '#form'); time.sleep(dur[1] - 2.2); page.click('#run'); end(1)
        page.wait_for_function(done, timeout=60000); see(page, 'which is $3.20'); end(2)
        see(page, 'has to go up'); end(3)
        see(page, 'Your breakeven'); time.sleep(dur[4] / 2); see(page, '#payoffArea'); end(4)
        page.select_option('#example', '1'); page.wait_for_function(done, timeout=60000); see(page, 'can lose in dollars'); time.sleep(8); see(page, '$20.50'); end(5)
        see(page, '#results'); end(6); end(7)
        page.evaluate("scrollTo({top:0,behavior:'smooth'})"); end(8); time.sleep(0.5)
        raw = page.video.path(); total = time.monotonic() - start; ctx.close()
finally: server.terminate()
args = []
for i in range(len(LINES)): args += ['-i', str(tmp / f'{i}.wav')]
mix = ''.join(f'[{i}]apad=pad_dur=0.6[a{i}];' for i in range(len(LINES))) + ''.join(f'[a{i}]' for i in range(len(LINES))) + f'concat=n={len(LINES)}:v=0:a=1[a]'
subprocess.run([ff, '-y', '-loglevel', 'error', *args, '-filter_complex', mix, '-map', '[a]', '-ar', '44100', str(tmp / 'all.wav')], check=True)
info = subprocess.run([ff, '-i', raw], capture_output=True, text=True).stderr; h, m, s = re.search(r'Duration: (\d+):(\d+):([\d.]+)', info).groups()
skip = max(0, int(h) * 3600 + int(m) * 60 + float(s) - total)  # recording starts before the page is ready
subprocess.run([ff, '-y', '-loglevel', 'error', '-ss', f'{skip:.2f}', '-i', raw, '-i', str(tmp / 'all.wav'), '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', str(out)], check=True)
print('saved', out, out.stat().st_size)
