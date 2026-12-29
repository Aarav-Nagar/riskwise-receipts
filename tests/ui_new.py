"""Verify new teacher/classroom and offline-first controls on index.html and practice.html."""
import csv
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / "docs"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=root)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1366, "height": 900})
    ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # Abort jsdelivr to confirm 0 MB mode and math-only path work cleanly with zero blocking
    page.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
    page.goto(url)
    page.wait_for_selector(".claim")
    assert page.locator('header nav a[href="practice.html"]').count() == 1

    # Paste a math-only explanation -> settles in 0 MB without touching wording model
    page.fill("#text", "The most you can lose is $640. Your breakeven is $108.20.")
    page.click("#run")
    expect(page.locator("#status")).to_contain_text("0 MB downloaded")
    expect(page.locator("#tally")).to_contain_text("2 backed")

    # Teacher audit flag + CSV export
    page.click(".claim >> nth=0")
    page.locator(".audit-box summary").click()
    page.locator(".audit-box select").select_option("flag")
    page.locator(".audit-box input").fill("Check $640 vs $3.20 with class")
    expect(page.locator("#auditExport")).to_be_visible()
    with page.expect_download() as dl:
        page.click("#auditExport")
    with dl.value.path().open(encoding="utf-8-sig", newline="") as f:
        audit_rows = list(csv.DictReader(f))
    assert len(audit_rows) == 1 and audit_rows[0]["TeacherStatus"] == "flag"

    # Quiz share link opens directly in Test yourself first mode
    page.click("#quizLink")
    qlink = page.evaluate("navigator.clipboard.readText()")
    assert "&guess=1" in qlink
    qpage = ctx.new_page()
    qpage.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
    qpage.goto(qlink)
    qpage.wait_for_selector(".claim.masked")
    assert qpage.locator("#receipt .guess-choices").count() == 1
    qpage.close()

    # Skip model button works on wording text
    page.goto(url)
    page.click("#skipModel")
    expect(page.locator("#status")).to_contain_text("skipped")

    # practice.html new controls: drill + fresh randomized set + printable worksheet
    page.goto(url + "practice.html")
    page.click("#sample")
    page.click("#openDrill")
    for _ in range(3):
        page.click("#drill .opts button >> nth=0")
        nxt = page.locator("#drillNext")
        if nxt.count():
            nxt.click()
    expect(page.locator("#drill")).to_contain_text("Score:")
    page.click("#freshQuiz")
    expect(page.locator("#quote")).to_contain_text("Set Fresh")
    page.evaluate("() => { window.print = () => window.printed = true; }")
    page.click("#printKey")
    assert page.evaluate("window.printed")
    expect(page.locator("#printSheet")).to_contain_text("Teacher Key")

    assert not errors, errors
    browser.close()
    server.shutdown()
print("UI_NEW PASS")
