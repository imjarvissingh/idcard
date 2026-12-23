"""Offline Chromium benchmark using only the three generated CC0 fixtures.

Run from the project root after npm run build:standalone. The test host needs
Chromium, Playwright for Python, Pillow and psutil. No server or network access.
"""
import csv
import io
from pathlib import Path
import shutil
import statistics
import tempfile
import threading
import time
import zipfile

from PIL import Image
from playwright.sync_api import sync_playwright, TimeoutError as BrowserTimeout
import psutil


COUNT = 500


def generate(folder):
    folder.mkdir()
    for i in range(1, COUNT + 1):
        with Image.open(f"tests/fixtures/portrait-{(i - 1) % 3 + 1}.jpg") as source:
            image = Image.new("RGB", (3000, 4000), (220, 215, 211))
            size = 2100 + i % 30 * 10
            image.paste(source.resize((size, size)), ((3000 - size) // 2 + i % 53 - 26, 650 + i % 121))
            image.save(folder / f"IMG_{i:04d}.jpg", quality=86)


def monitor(samples, done):
    # Sum RSS for just this test's Chromium tree. Shared mappings can count twice.
    while not done.is_set():
        rss = 0
        for process in psutil.Process().children(recursive=True):
            try:
                if "chrom" in process.name():
                    rss += process.memory_info().rss
            except psutil.Error:
                pass
        samples.append(rss / 2**20)
        done.wait(0.25)


def verify(path):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        names = archive.namelist()
        assert len(names) == COUNT + 25 + 1
        assert sum(name.startswith("A4 sheets/") for name in names) == 25
        rows = list(csv.reader(io.StringIO(archive.read("Student files.csv").decode("utf-8-sig"))))
        assert len(rows) == COUNT + 1
        for i in range(1, COUNT + 1):
            name = f"Class-7/A{i:04d}.jpg"
            assert rows[i][0] == name and rows[i][-1] == f"IMG_{i:04d}.jpg"
            with Image.open(io.BytesIO(archive.read(name))) as image:
                assert image.size == (413, 531) and image.info["dpi"] == (300, 300)
    print("Verified", len(names), "files including", COUNT, "cards")


def exercise(page, folder, path):
    page.evaluate("""() => {
        window.gaps = [];
        let last = performance.now();
        setInterval(() => {
            const now = performance.now();
            gaps.push(now - last);
            last = now;
        }, 100);
    }""")
    start = time.monotonic()
    page.locator('input[aria-label="Choose folder"]').set_input_files(folder)
    page.wait_for_selector(".card")
    clicks = []
    while page.locator(".progress").count():
        if time.monotonic() - start > 1800:
            raise TimeoutError("Crops did not finish")
        print(page.locator(".progress").all_text_contents(), flush=True)
        click = time.monotonic()
        page.locator(".bar .tick input").click()
        page.wait_for_function("""document.querySelector('.app').classList.contains('guides-on')
            === document.querySelector('.bar .tick input').checked""")
        clicks.append(round((time.monotonic() - click) * 1000))
        try:
            page.locator(".progress").wait_for(state="detached", timeout=10000)
        except BrowserTimeout:
            pass
    ready = time.monotonic()
    page.locator(".list-open").click()
    # Use an isolated clipboard event. Playwright fill() simulates many individual edits.
    block = "\n".join(f"{i}\tA{i:04d}\tDemo {i}" for i in range(1, COUNT + 1))
    page.locator("textarea").focus()
    page.locator("textarea").evaluate("""(el, text) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
    }""", block)
    page.get_by_text("Preview list", exact=True).click()
    page.locator(".roster aside select").last.select_option("admission")
    page.get_by_text("Apply matches").click()
    page.wait_for_selector(".student")
    before = time.monotonic()
    with page.expect_download(timeout=240000) as download:
        page.locator(".bar .main").click()
        if page.locator(".ask .main").count():
            page.locator(".ask .main").click()
    download.value.save_as(path)
    end = time.monotonic()
    print("Seconds for crop, list, ZIP and total", ready-start, before-ready, end-before, end-start)
    print("Guide check median and maximum ms", statistics.median(clicks), max(clicks))
    print("Maximum 100 ms timer gap", page.evaluate("Math.max(...gaps)"))


def run(playwright, folder, rate):
    path = folder.parent / f"cards-{rate}.zip"
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
    page = browser.new_page(viewport={"width": 1366, "height": 768}, accept_downloads=True)
    page.set_default_timeout(60000)
    page.route("**/*", lambda route: route.fulfill(path="dist-standalone/index.html", content_type="text/html")
               if route.request.url == "https://school.test/" else route.abort())
    page.goto("https://school.test/")
    page.wait_for_selector(".drop")
    page.context.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": rate})
    print("Chromium", browser.version, "rate", rate, "workers", len(page.workers))
    done = threading.Event()
    samples = []
    thread = threading.Thread(target=monitor, args=(samples, done))
    thread.start()
    try:
        exercise(page, folder, path)
    finally:
        done.set()
        thread.join()
        browser.close()
    print("Peak sampled Chromium RSS in MiB", max(samples))
    verify(path)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        folder = Path(temp) / "Class-7"
        generate(folder)
        for rate in (1, 4):
            run(playwright, folder, rate)
