"""Run from the repository with Python Playwright and Chromium installed."""
import csv
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / "docs"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=root)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 320, "height": 850})
    page.goto(f"http://127.0.0.1:{server.server_port}/practice.html")
    def mark(slip):
        for i, value in enumerate(slip):
            page.check(f"input[name=claim{i}][value={value}]", force=True)
        page.click("#review")
    page.click("#review")
    expect(page.locator("#diagnosis")).to_contain_text("each claim")
    expect(page.locator("#centTest")).to_be_hidden()
    mark("BWB")
    expect(page.locator(".miss")).to_have_count(1)
    mark("BWM")
    expect(page.locator("#diagnosis")).to_contain_text("All three marks correct")
    expect(page.locator("#diagnosis")).to_contain_text("BWB")
    for cents, verdict in [(116,"Fits with $2 left."),(117,"Over budget by $1."),(125,"Over budget by $25.")]:
        page.click(f"#centTest button[data-cents='{cents}']")
        expect(page.locator("#centTest [aria-pressed=true]")).to_have_count(1)
        for message in (verdict, "Earnings date still unknown", "claim holds" if cents==125 else "claim is now wrong"):
            expect(page.locator("#centResult")).to_contain_text(message)
        expect(page.locator("#diagnosis")).to_contain_text("BWB")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # Arrowing through the options must not submit a decision.
    page.click("#call button:not(#another)")
    expect(page.locator("#outcome")).to_contain_text("Pick a decision")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    expect(page.locator("input[value=ask]")).to_be_checked()
    expect(page.locator("#another")).to_be_hidden()
    page.keyboard.press("Enter")
    expect(page.locator("#outcome")).to_contain_text("1 of 1")
    for choice in ["ok", "fix"]:
        page.click("#another")
        page.check(f"input[name=call][value={choice}]", force=True)
        page.click("#call button:not(#another)")
    expect(page.locator("#outcome")).to_contain_text("3 of 3")
    page.click("#sample")
    expect(page.locator("#lesson")).to_contain_text("Missing evidence: 3")
    page.fill("#slips", "BWM XX")
    expect(page.locator("#lesson")).to_contain_text("No partial")
    def answer(loss, evidence):
        page.fill("#loss", str(loss))
        page.select_option("#evidence", index=evidence)
        page.click("#answer button")

    answer(3.20, 1)
    answer(640, 2)  # A correction cannot rewrite the first answer.
    for loss, evidence in [(414, 1), (1660, 3), (325, 2), (570, 3),
                           (225, 3), (1030, 2), (2, 1), (1236, 3), (116, 2)]:
        page.click("#next")
        answer(loss, evidence)
    expect(page.locator("#report")).to_contain_text("Units 4 → 5 of 5. Evidence 4 → 5")
    expect(page.locator("#report")).to_contain_text("3 \u2192 4 of 4 on matched maximum-loss questions.")
    expect(page.locator("#report")).to_contain_text("Budget transfer: correct on the first try.")
    with page.expect_download() as download:
        page.click("#report a")
    with download.value.path().open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert len(rows) == 10 and rows[0]["Answer"] == "3.2"
    assert rows[7]["Answer unit"] == "contracts" and rows[7]["Answer"] == "2"
    assert all(x["Calculation correct"] == x["Evidence correct"] == "true" for x in rows[5:])
    page.click("#next")
    expect(page.locator("#report")).to_be_hidden()
    expect(page.locator("#loss")).to_have_value("")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    browser.close()
    server.shutdown()
