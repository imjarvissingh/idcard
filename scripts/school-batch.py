"""Offline Chromium benchmark using only synthetic fixtures.

Run from the project root after npm run build:standalone. The test host needs
Chromium, Playwright for Python, Pillow and psutil. No server or network access.
"""
import argparse
import csv
import hashlib
import io
from pathlib import Path
import shutil
import statistics
import tempfile
import threading
import time
import zipfile

from PIL import Image, ImageDraw, ImageStat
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


def mark(photo, i):
    # Manchester-coded serial with synchronisation marks on the shirt.
    draw = ImageDraw.Draw(photo)
    bits = "000111" + "".join("01" if b == "0" else "10" for b in f"{i:011b}") + "111000"
    for n, b in enumerate(bits):
        x = 888 + 36 * n
        draw.rectangle((x, 2070, x+35, 2200), fill="white" if b == "1" else "black")


def wall_files(root):
    root.mkdir()
    face = Image.open("tests/fixtures/portrait-2.jpg").resize((2100, 2100))
    files = []
    for i in range(2000):
        wall = [(190, 185, 179), (210, 210, 210), (230, 230, 230)][i % 3]
        path = root / f"Room {i % 3} photo {i:04}.JPG"
        photo = Image.new("RGB", (3000, 4000), wall)
        photo.paste(face, (450, 650))
        # Cover the actual wall sampling patches, keeping subject exposure constant.
        draw = ImageDraw.Draw(photo)
        draw.rectangle((450, 650, 1020, 1630), fill=wall)
        draw.rectangle((2100, 650, 2550, 1630), fill=wall)
        mark(photo, i)
        photo.save(path, quality=86)
        files.append(path)
    return files


def verify_walls(out, files):
    levels = [[], [], []]
    with zipfile.ZipFile(out) as archive:
        assert sorted(archive.namelist()) == sorted(f.name for f in files)
        for i, raw in enumerate(files):
            with Image.open(io.BytesIO(archive.read(raw.name))) as card:
                assert card.size == (413, 531) and serial(card, 1) == i, raw
                levels[i % 3].append(ImageStat.Stat(card.crop((160, 170, 250, 280))).mean)
    means = [[round(statistics.mean(channel), 2) for channel in zip(*room)] for room in levels]
    print("Mean central RGB per wall", means)


def large_files(root):
    fixtures = Path("tests/fixtures")
    faces = [Image.open(fixtures / f"portrait-{i}.jpg").resize((2100, 2100)) for i in (1, 2, 3)]
    files = {}
    for i in range(2000):
        folder = root / f"Class {i // 40:02}"
        folder.mkdir(parents=True, exist_ok=True)
        name = ["Twin.JPG", "Twin.jpeg"][i] if i < 2 else f"फोटो {i:04}.JPG"
        path = folder / name
        files[path] = i
        room = (i // 40) % 3
        photo = Image.new("RGB", (3000, 4000), [(190, 180, 170), (222, 222, 222), (244, 246, 250)][room])
        photo.paste(faces[i % 3], (450, 650))
        mark(photo, i)
        photo.save(path, quality=86)
    for name in ("iphone.heic", "phone-sideways.jpg", "sideways-no-tag.heic"):
        path = folder / name
        shutil.copyfile(fixtures / name, path)
        files[path] = name
    for name in ("broken.jpg", "empty.jpg"):
        path = folder / name
        if name == "empty.jpg":
            Image.new("RGB", (900, 900), "gray").save(path)
        else:
            path.write_bytes(b"broken")
        files[path] = name
    return files


def large_run(p, root, files, out, loose, rate, same_room=False):
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.route("**/*", lambda r: r.fulfill(path="dist-standalone/index.html", content_type="text/html")
               if r.request.url == "https://school.test/" else r.abort())
    page.goto("https://school.test/")
    page.wait_for_selector(".drop", timeout=90000)
    page.context.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": rate})
    print(browser.version, out, len(page.workers))
    only = page.get_by_label("Photos only", exact=True)
    if only.count():
        only.check()
    else:
        page.get_by_text("Add A4 print sheets").click()
    page.evaluate("""() => {
        let last = performance.now();
        window.gap = 0;
        setInterval(() => {
            const now = performance.now();
            gap = Math.max(gap, now-last);
            last = now;
        }, 100);
    }""")
    samples, done = [], threading.Event()
    thread = threading.Thread(target=monitor, args=(samples, done))
    thread.start()
    start = time.monotonic()
    try:
        if loose:
            page.get_by_label("Choose photos").set_input_files(list(files), timeout=120000)
        else:
            page.get_by_label("Choose folder").set_input_files(root, timeout=120000)
        page.wait_for_selector("li.card", timeout=120000)
        if same_room and page.get_by_label("Same room", exact=True).count():
            page.get_by_label("Same room", exact=True).check()
        while page.locator(".progress").count():
            print(round(time.monotonic()-start), page.locator(".progress").all_text_contents(), round(samples[-1]))
            try:
                page.locator(".progress").wait_for(state="detached", timeout=15000)
            except BrowserTimeout:
                if time.monotonic()-start > 5400:
                    raise
        ready = time.monotonic()
        print("Mounted cards", page.locator("li.card").count())
        with page.expect_download(timeout=240000) as download:
            page.locator(".bar .main").click()
            notice = page.locator(".ask")
            print("Before saving", notice.all_text_contents())
            if notice.count():
                notice.locator(".main").click()
        download.value.save_as(out)
        print("crop,total,gap", ready-start, time.monotonic()-start, page.evaluate("gap"))
    finally:
        done.set()
        thread.join()
        browser.close()
        print("peak, medians by quarter", max(samples), [statistics.median(samples[i*len(samples)//4:(i+1)*len(samples)//4]) for i in range(4)])


def serial(image, expected):
    # Sample each Manchester pair along the tilted strip. Positions calibrated
    # on the three fixture frames at the default 413 x 531 output size.
    x, y, width = [(53, 501, 12.72), (82, 405, 8.97), (106, 370, 8.74)][expected % 3]
    value = 0
    for n in range(11):
        pair = [sum(image.getpixel((round(x + (2*n + k)*width), y))) for k in (.5, 1.5)]
        assert abs(pair[0]-pair[1]) > 300, (expected, n, pair)
        value = value * 2 + int(pair[0] > pair[1])
    return value


def verify_large(path, files, loose, references, legacy=False):
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        assert len(names) == len(set(names))
        rows = list(csv.reader(io.StringIO(archive.read("Photos to check.csv").decode("utf-8-sig"))))
        assert rows[0] == ["Folder", "Photo", "Reason", "In this ZIP"]
        checks = {(folder, name): (reason, included) for folder, name, reason, included in rows[1:]}
        assert len(checks) == len(rows)-1
        results = {}
        members = set()
        for raw, expected in files.items():
            folder = "" if loose else "School/" + raw.parent.name
            key = folder, raw.name
            reason, included = checks.pop(key, (None, "Yes"))
            assert reason is None or reason.strip()
            if expected in ("broken.jpg", "empty.jpg"):
                assert included == "No" and reason, key
                continue
            assert included == "Yes", key
            name = raw.name if raw.suffix.lower() in (".jpg", ".jpeg") else raw.stem + ".jpg"
            if legacy:
                # f5213ae sorted Twin.jpeg first and rewrote both endings.
                name = "Twin (2).jpg" if expected == 0 else raw.stem + ".jpg"
            member = str(Path(folder) / name)
            members.add(member)
            data = archive.read(member)
            with Image.open(io.BytesIO(data)) as image:
                assert image.size == (413, 531) and image.info["dpi"] == (300, 300)
                if isinstance(expected, int):
                    assert serial(image, expected) == expected, key
                else:
                    assert data == references[expected], key
            results[key] = hashlib.sha256(data).hexdigest()
        assert not checks and set(names) == members | {"Photos to check.csv"}
        assert len(results) == len(set(results.values())) == 2003
        print("Verified", path, len(results), "unique pictures,", rows[1:3])
        results["Photos to check.csv"] = hashlib.sha256(archive.read("Photos to check.csv")).hexdigest()
        return results


def large_batch(dest, baseline, legacy):
    # Never reuse files that may be open in another browser run.
    dest.mkdir(parents=True, exist_ok=False)
    root = dest / "School"
    files = large_files(root)
    with sync_playwright() as p:
        references = {}
        for raw, expected in files.items():
            if expected in ("iphone.heic", "phone-sideways.jpg", "sideways-no-tag.heic"):
                out = dest / (raw.stem + ".zip")
                large_run(p, root, [raw], out, True, 1)
                with zipfile.ZipFile(out) as solo:
                    assert solo.namelist() == [raw.stem + ".jpg"]
                    references[expected] = solo.read(raw.stem + ".jpg")
        if not legacy:
            # A converted PNG must give way to the original JPEG in a real clash.
            first, second, third = list(files)[:3]
            png, other = dest / "Twin.png", dest / "रवि 1.png"
            for source, target in [(second, png), (third, other)]:
                with Image.open(source) as image:
                    image.save(target)
            clash = dest / "clash.zip"
            large_run(p, root, [png, first, other], clash, True, 1)
            with zipfile.ZipFile(clash) as archive:
                assert len(archive.namelist()) == 3
                for n, name in enumerate(["Twin.JPG", "Twin (2).jpg", "रवि 1.jpg"]):
                    with Image.open(io.BytesIO(archive.read(name))) as image:
                        assert serial(image, n) == n
        for loose, rate in [(False, 1), (True, 1), (False, 4)]:
            out = dest / ("loose.zip" if loose else f"folders-{rate}.zip")
            large_run(p, root, files, out, loose, rate, same_room=loose and bool(baseline))
            actual = verify_large(out, files, loose, references, legacy)
            if baseline:
                original = verify_large(baseline / out.name, files, loose, references, legacy=True)
                assert actual == original, f"Changed crops or CSV in {out.name}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rooms", type=Path, help="new directory for 2,000 loose portraits on three walls")
    parser.add_argument("--large", type=Path, help="new directory for 2,005 inputs and exports")
    parser.add_argument("--compare", type=Path, help="previous --large directory")
    parser.add_argument("--legacy", action="store_true", help="verify f5213ae exports using its old .jpg naming")
    args = parser.parse_args()
    if args.rooms:
        root = args.rooms.resolve()
        files = wall_files(root)
        out = root / "rooms.zip"
        with sync_playwright() as p:
            large_run(p, root, files, out, True, 1)
        verify_walls(out, files)
        raise SystemExit
    if args.large:
        large_batch(args.large.resolve(), args.compare, args.legacy)
        raise SystemExit
    if args.compare:
        parser.error("--compare requires --large")
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        folder = Path(temp) / "Class-7"
        generate(folder)
        for rate in (1, 4):
            run(playwright, folder, rate)
