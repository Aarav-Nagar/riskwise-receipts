"""Make a narrated 1080p walkthrough from the real app.
Requires Python with Playwright, Chromium, imageio-ffmpeg, and Piper TTS.
Set PIPER_PYTHON and PIPER_VOICE to a Piper interpreter and en_US-ljspeech-high.onnx.
The output is a video, timed captions and a plain text transcript.
"""
import functools, http.server, json, math, os, pathlib, re, socketserver, subprocess, sys
import tempfile, threading, wave
import imageio_ffmpeg
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
DOCS = ROOT / 'docs'
HERE = ROOT / 'video'
PIPER_PY = pathlib.Path(os.environ.get('PIPER_PYTHON', sys.executable))
PIPER_VOICE = pathlib.Path(os.environ.get('PIPER_VOICE', HERE / 'voices/en_US-ljspeech-high.onnx')).resolve()
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
FPS = 25


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=str(DOCS))
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{httpd.server_address[1]}/'


# Narration, short on-screen caption and app action.
SCENES = [
    ("The A.I. said you could lose three dollars and twenty cents. The real answer is six hundred and forty dollars.",
     "The AI said you could lose $3.20. The real answer is $640.", "start"),
    ("Three twenty is a real number from this trade. But it is the price of one share, and the trade covers two hundred. The receipt shows the working.",
     "$3.20 is the price per share. This trade covers 200 shares.", "receipt"),
    ("Beginners ask chatbots about trades like this one. The answer sounds sure, so there is no obvious reason to doubt it. RiskWise Receipts checks it, one sentence at a time.",
     "Chatbots sound sure even when they are wrong. This checks each sentence.", "problem"),
    ("Here is the gap between the loss it described and the loss you could really take.",
     "The real loss is 200 times the loss the AI described.", "payoff"),
    ("It also called this two percent of the account. It is six point four percent.",
     "It said 2% of the account. It is 6.4%.", "share"),
    ("How does it know? You type in the trade. A plain calculator, not an A.I., works out the loss, the breakeven and the days left. Then it compares every number in the answer.",
     "A calculator, not an AI, checks every number.", "calculator"),
    ("Some sentences have no number. A small language model reads those inside your browser, so nothing you paste is uploaded.",
     "A small language model reads the wording, inside your browser.", "words"),
    ("That model can never overrule the calculator, and it never writes advice. Asking a second chatbot would only give you one more answer to trust.",
     "The AI cannot overrule the calculator, and it never writes advice.", "rule"),
    ("Nobody entered the volatility, so this one says no source. That does not mean it is false. It means you should look it up.",
     "“No source” means your trade details don’t back it. Look it up.", "source"),
    ("You can also test yourself. Hide the marks, read the answer, and make your own guess before you open the receipt.",
     "Test yourself first: guess before you see the marks.", "guess"),
    ("This is a real answer from a small A.I. model, about another made-up trade. It said you could lose five thousand dollars. The real figure is one thousand, three hundred and seventy seven.",
     "A real AI answer: it said $5,000. The real maximum loss is $1,377.", "real"),
    ("That was not rare. Of sixty four claims we could score from this small model, twenty eight contradicted the trade. Twenty seven had no source, and only nine were backed.",
     "First test, 64 AI claims: 28 contradicted the trade, 27 had no source, 9 were backed.", "rare"),
    ("Enter your own call or put, paste what your chatbot told you, and check every sentence.",
     "Check your own trade and your own chatbot’s answer.", "own"),
    ("We froze the checker, then tested it on twelve new trades. It caught one hundred and thirteen of one hundred and twenty five false statements.",
     "New trades, frozen checker: 113 of 125 false statements caught.", "results"),
    ("It backed two hundred and eleven of two hundred and forty six true ones, but wrongly crossed out eighteen. An A.I. assistant wrote the labels, and no person has checked them yet.",
     "211 of 246 true statements backed. 18 wrongly crossed out. Labels were written by AI.", "limits"),
    ("One wrong number can cost a beginner hundreds of dollars. This check is free, needs no account, and shows its working, so you learn to catch the next mistake yourself.",
     "Free, no account, and it shows its working.", "impact"),
    ("RiskWise Receipts. Before you trust the answer, ask for the receipt.",
     "RiskWise Receipts   •   Aarav Nagar   •   Built with Claude Code, Codex and Gemini, synthetic voice", "finish"),
]
DONE = "document.getElementById('status').textContent === 'Check finished.'"


def glide(p, selector, margin=40, steps=14):
    start, end = p.evaluate("""([s,m]) => [scrollY, Math.max(0, Math.min(document.body.scrollHeight - innerHeight,
        scrollY + document.querySelector(s).getBoundingClientRect().top - m))]""", [selector, margin])
    for i in range(1, steps + 1):
        p.evaluate("y => scrollTo({top: y, behavior: 'instant'})", start + (end - start) * (1 - math.cos(math.pi * i / steps)) / 2)
        yield 1


def choose(p, words):
    p.locator('.claim', has_text=words).first.evaluate('e => e.click()')
    p.wait_for_timeout(400)


def scene(p, key):
    if key == 'start':
        p.wait_for_function(DONE, timeout=180000)
        p.evaluate("scrollTo({top: 0, behavior: 'instant'})")
    elif key == 'receipt':
        choose(p, 'which is $3.20')
    elif key == 'problem':
        yield 70
        for words in ('Your breakeven', 'This trade is only', 'The trade fits'):
            choose(p, words)
            yield 45
        choose(p, 'which is $3.20')
    elif key == 'payoff':
        yield from glide(p, '#payoffArea')
    elif key == 'share':
        yield from glide(p, 'body', 0)
        choose(p, 'This trade is only')
    elif key == 'calculator':
        yield 30
        yield from glide(p, '#editor', 20)
        yield 130
        yield from glide(p, 'body', 0)
        choose(p, 'Your breakeven')
    elif key == 'words':
        choose(p, 'Time is on')
    elif key == 'source':
        choose(p, 'Implied volatility')
    elif key == 'guess':
        p.locator('#guessToggle').evaluate('e => e.click()')
        p.wait_for_timeout(400)
        yield 105
        p.locator('.guess-choices button', has_text='Wrong').click()
        p.wait_for_timeout(400)
    elif key == 'real':
        p.locator('#guessToggle').evaluate('e => e.click()')
        p.select_option('#example', '1')
        p.wait_for_function(DONE, timeout=60000)
        choose(p, 'can lose in dollars')
        p.evaluate("scrollTo({top: 0, behavior: 'instant'})")
    elif key == 'impact':
        p.select_option('#example', '0')
        p.wait_for_function(DONE, timeout=60000)
        p.evaluate("scrollTo({top: 0, behavior: 'instant'})")
        choose(p, 'which is $3.20')
    elif key == 'own':
        yield from glide(p, '#editor', 20)
    elif key == 'results':
        yield from glide(p, '#results', 20)
    elif key == 'limits':
        yield from glide(p, '#results .limits', 300)
    yield 1


def synth_audio(tmp: pathlib.Path):
    script = tmp / 'run_piper.py'
    lines_json = tmp / 'lines.json'
    dur_json = tmp / 'durations.json'
    lines_json.write_text(json.dumps([c for c, _, _ in SCENES]), encoding='utf-8')
    script.write_text(
        "import json, pathlib, wave\n"
        "from piper import PiperVoice\n"
        f"voice = PiperVoice.load(r'{PIPER_VOICE}')\n"
        f"lines = json.loads(pathlib.Path(r'{lines_json}').read_text(encoding='utf-8'))\n"
        "out = []\n"
        "for i, text in enumerate(lines):\n"
        f"    p = pathlib.Path(r'{tmp}') / f'line_{{i}}.wav'\n"
        "    with wave.open(str(p), 'wb') as f:\n"
        "        voice.synthesize_wav(text, f)\n"
        "    with wave.open(str(p), 'rb') as f:\n"
        "        out.append({'file': str(p), 'seconds': f.getnframes() / f.getframerate()})\n"
        f"pathlib.Path(r'{dur_json}').write_text(json.dumps(out), encoding='utf-8')\n",
        encoding='utf-8',
    )
    subprocess.run([str(PIPER_PY), str(script)], check=True, env={**os.environ, "PYTHONUTF8": "1"})
    return json.loads(dur_json.read_text(encoding='utf-8'))


def stamp(sec: float) -> str:
    ms = max(0, round(sec * 1000))
    return f'{ms // 3600000:02}:{(ms // 60000) % 60:02}:{(ms // 1000) % 60:02},{ms % 1000:03}'


def prepare_sound(tmp):
    spoken = synth_audio(tmp)
    lengths, captions, words, t = [], [], [], 0
    with wave.open(str(tmp / 'track.wav'), 'wb') as out:
        for i, (said, label, _) in enumerate(SCENES):
            with wave.open(spoken[i]['file'], 'rb') as line:
                sr = line.getframerate()
                assert line.getsampwidth() == 2 and line.getnchannels() == 1
                if i == 0:
                    out.setparams(line.getparams())
                n = math.ceil((spoken[i]['seconds'] + (1.35 if i == len(SCENES)-1 else 0.6)) * FPS)
                before = int(sr * 0.16)
                after = int(sr * n / FPS) - line.getnframes() - before
                out.writeframes(b'\0\0' * before + line.readframes(line.getnframes()) + b'\0\0' * after)
                lengths.append(n)
                captions.append(f'{i+1}\n{stamp(t)} --> {stamp(t+n/FPS-.04)}\n{label}\n')
                # The captions file holds the spoken words, a sentence at a time.
                at, each = t + 0.16, spoken[i]['seconds'] / len(said)
                for part in re.findall(r'.+?[.?!](?=\s+[A-Z][a-z]|$)', said):
                    words.append(f'{len(words)+1}\n{stamp(at)} --> {stamp(at + len(part)*each)}\n{part.strip()}\n')
                    at += len(part) * each
                t += n / FPS
    (tmp / 'labels.srt').write_text('\n'.join(captions), encoding='utf-8')
    (tmp / 'spoken.srt').write_text('\n'.join(words), encoding='utf-8')
    return lengths


def capture(tmp, lengths):
    httpd, url = serve()
    frames = []
    try:
        with sync_playwright() as p:
            exe = pathlib.Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'
            browser = p.chromium.launch(executable_path=str(exe) if exe.exists() else None, args=[])
            page = browser.new_page(viewport={'width': 1440, 'height': 720}, device_scale_factor=4/3)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url, timeout=90000)
            page.evaluate('document.fonts.ready')
            for i, ((_, _, key), n) in enumerate(zip(SCENES, lengths)):
                print(f'[{i+1}/{len(SCENES)}] {key} {n/FPS:.2f}s', flush=True)
                remaining = n
                for hold in scene(page, key):
                    name = f'view-{len(frames):04}.png'
                    page.screenshot(path=str(tmp / name), animations='disabled', timeout=60000)
                    frames.append([name, hold])
                    remaining -= hold
                assert remaining >= 0, f'{key} exceeds narration by {-remaining/FPS:.2f}s'
                frames[-1][1] += remaining
            assert not errors, errors
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
    lines = ['ffconcat version 1.0']
    for name, ticks in frames:
        lines += [f"file '{name}'", f'duration {ticks/FPS:.3f}']
    lines.append(f"file '{frames[-1][0]}'")
    (tmp / 'shots.ffconcat').write_text('\n'.join(lines)+'\n', encoding='ascii')


def main():
    assert PIPER_VOICE.is_file(), 'Set PIPER_VOICE to a Piper model'
    with tempfile.TemporaryDirectory(prefix='walkthrough_') as directory:
        tmp = pathlib.Path(directory)
        lengths = prepare_sound(tmp)
        capture(tmp, lengths)
        style = ('FontName=Segoe UI,Fontsize=11.4,PrimaryColour=&H00FFFFFF,Bold=1,'
                 'Outline=0,Shadow=0,Alignment=2,MarginV=10,MarginL=8,MarginR=8')
        vf = (f"fps={FPS},scale=1920:960:flags=lanczos,pad=1920:1080:0:0:color=0x1c1b4b,"
              f"subtitles=labels.srt:force_style='{style}',format=yuv420p")
        subprocess.run([FFMPEG, '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'shots.ffconcat',
                        '-i', 'track.wav', '-vf', vf, '-af', 'loudnorm=I=-16:TP=-1.8:LRA=9', '-ar', '48000',
                        '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-threads', '5', '-c:a', 'aac',
                        '-b:a', '160k', '-movflags', '+faststart', '-t', f'{sum(lengths)/FPS:.3f}',
                        str(HERE / 'receipts-demo.mp4')], cwd=tmp, check=True)
        (HERE / 'captions.srt').write_bytes((tmp / 'spoken.srt').read_bytes())
        (HERE / 'transcript.txt').write_text('\n\n'.join(s[0] for s in SCENES)+'\n', encoding='utf-8')
        print(f'Created {HERE / "receipts-demo.mp4"} ({sum(lengths)/FPS:.2f} seconds).')


if __name__ == '__main__':
    main()
