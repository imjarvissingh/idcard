"""Offline Playwright export audit. Run after npm run build:standalone."""

import argparse
import base64
import io
import json
import os
from pathlib import Path
import shutil
import struct
import tempfile
import threading
import time
import zipfile

import psutil
from PIL import Image, ImageDraw, ImageChops, ImageStat
from playwright.sync_api import sync_playwright


def generate(root, count):
    # Same exposure in every class. Only the shirt serial varies.
    face = Image.open("tests/fixtures/portrait-2.jpg").resize((630, 630))
    base = Image.new("RGB", (900, 1200), (210, 210, 210))
    base.paste(face, (135, 195))
    files = []
    for i in range(count):
        folder = root / f"Class {i // 40:02}"
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / (f"{i:04} फोटो" + [".JPG", ".jpeg", ".jpg", ".JPEG"][i % 4])
        photo = base.copy()
        bits = "000111" + "".join("01" if b == "0" else "10" for b in f"{i:011b}") + "111000"
        draw = ImageDraw.Draw(photo)
        for n, b in enumerate(bits):
            x = round((888 + n * 36) * 0.3)
            draw.rectangle((x, 615, x + 11, 666), fill="white" if b == "1" else "black")
        if count <= 100 and i == count - 1:
            path = path.with_suffix(".png")
        photo.save(path, quality=90)
        files.append(path)
    return files


def monitor(samples, done):
    while not done.is_set():
        rss = 0
        for proc in psutil.Process().children(recursive=True):
            try:
                rss += proc.memory_info().rss
            except psutil.Error:
                pass
        samples.append(rss / 2**20)
        done.wait(0.1)


def image_of(data):
    return Image.open(io.BytesIO(data)).convert("RGB")


def serial(image):
    value = 0
    for n in range(11):
        a, b = [sum(image.getpixel((round(82 + (2 * n + k) * 8.97), 405))) for k in (0.5, 1.5)]
        assert abs(a - b) > 140, (n, a, b)
        value = value * 2 + int(a > b)
    return value


def settled(page):
    page.locator(".bar .main:enabled").wait_for(timeout=1800000)


def set_range(locator, value):
    locator.evaluate(
        """(el,v) => {
      el.value = v;
      for (const event of ['input','change']) el.dispatchEvent(new Event(event,{bubbles:true}));
    }""",
        value,
    )
    assert int(locator.input_value()) == value


def show(page, files, index, loose):
    name = files[index].name
    if loose and len(files) > 40:
        page.locator(".pages select").select_option(str(index // 40))
    elif not loose:
        page.locator(".folder").nth(index // 40).evaluate("el=>el.scrollIntoView({block:'start'})")
    card = page.locator(f'li.card[aria-label="{name}"]')
    card.wait_for(state="attached")
    return card


def adjust(page, card, value):
    card.get_by_text("Adjust", exact=True).click()
    editor = page.locator("dialog.editor")
    editor.locator(".main:enabled").wait_for()
    slider = editor.locator("input[type=range]").last
    if value is None:
        assert int(slider.input_value()) != 0
        editor.get_by_text("Reset brightness", exact=True).click()
        assert slider.input_value() == "0"
    else:
        assert slider.input_value() == "0"
        set_range(slider, value)
    editor.locator(".main").click()
    editor.wait_for(state="detached")
    settled(page)


def previews(page, files, loose):
    result = {}
    for i in range(0, len(files), 40):
        card = show(page, files, i, loose)
        rows = card.evaluate("""async el => Promise.all(Array.from(el.parentNode.children, async c => {
          const img = c.querySelector('img');
          const blob = window.cards.get(img.src);
          const url = await new Promise(resolve=>{
            const r=new FileReader(); r.onload=()=>resolve(r.result); r.readAsDataURL(blob);
          });
          return [c.getAttribute('aria-label'),url.split(',')[1]];
        }))""")
        result.update((k, base64.b64decode(v)) for k, v in rows)
    assert len(result) == len(files)
    return [result[f.name] for f in files]


def mean(im):
    return ImageStat.Stat(im.crop((160, 170, 250, 280))).mean[1]


def verify(path, files, loose, kind, preview, offsets):
    readings = {}
    worst = 0
    with zipfile.ZipFile(path) as z:
        names = []
        for i, f in enumerate(files):
            name = f.stem + ".jpg" if f.suffix == ".png" else f.name
            if kind == "bmp":
                name = f.stem + ".bmp"
            names.append(name if loose else "School/" + f.parent.name + "/" + name)
            data = z.read(names[-1])
            if kind == "bmp":
                assert data[:2] == b"BM" and struct.unpack_from("<iiHHI", data, 18) == (413, 531, 1, 24, 0)
                assert len(data) == 54 + 1240 * 531
            else:
                assert data == preview[i], name
            im = image_of(data)
            assert im.size == (413, 531)
            assert serial(im) == i, (name, serial(im))
            if kind == "bmp":
                diff = ImageChops.difference(im, image_of(preview[i]))
                worst = max(worst, max(ImageStat.Stat(diff).mean))
            readings.setdefault(offsets.get(i, 0), []).append(mean(im))
        assert sorted(z.namelist()) == sorted(names)
    print(
        "verified",
        len(files),
        "max mean channel error",
        round(worst, 4),
        "green by offset",
        {k: (round(min(v), 2), round(max(v), 2)) for k, v in readings.items()},
        flush=True,
    )
    assert worst < 2
    assert max(readings[-20]) < min(readings[0]) and max(readings[0]) < min(readings[20])
    assert all(max(v) - min(v) < 3 for v in readings.values())
    return sum(readings[0]) / len(readings[0])


def editor_check(page, files, loose, preview, offsets):
    # Compare the centre of Adjust's higher-resolution canvas to the same
    # normalized patch of the JPEG. Allow resampling and lossy compression.
    errors = []
    for i in (0, 1, len(offsets)):
        card = show(page, files, i, loose)
        card.get_by_text("Adjust", exact=True).click()
        editor = page.locator("dialog.editor")
        editor.locator(".main:enabled").wait_for()
        assert int(editor.locator("input[type=range]").last.input_value()) == offsets.get(i, 0)
        rgb = editor.evaluate("""async el=>{
          const c=el.querySelector('canvas'), rect=el.querySelector('.edge');
          const ctx=c.getContext('2d');
          for(let n=0;n<120 && !ctx.getImageData(280,300,1,1).data[3];n++)
            await new Promise(r=>requestAnimationFrame(r));
          const x=+rect.getAttribute('x'), y=+rect.getAttribute('y');
          const scale=+rect.getAttribute('height')/531;
          const d=ctx.getImageData(Math.round(x+160*scale),Math.round(y+170*scale),
              Math.round(90*scale),Math.round(110*scale)).data;
          const sums=[0,0,0];
          for(let i=0;i<d.length;i+=4) for(let k=0;k<3;k++) sums[k]+=d[i+k];
          return sums.map(v=>v*4/d.length);
        }""")
        expected = ImageStat.Stat(image_of(preview[i]).crop((160, 170, 250, 280))).mean
        errors.append(max(abs(a - b) for a, b in zip(rgb, expected)))
        editor.get_by_text("Cancel", exact=True).click()
        editor.wait_for(state="detached")
    print("Adjust max channel mean difference", round(max(errors), 3), flush=True)
    assert max(errors) < 4, errors


def run(p, root, files, engine, loose, rate):
    launcher = getattr(p, "chromium" if engine == "edge" else engine)
    options = {"executable_path": shutil.which("chromium")} if engine == "chromium" else {}
    if engine == "webkit":
        options = {"executable_path": launcher.executable_path}
    if engine == "edge":
        options = (
            {"executable_path": os.environ["EDGE_BIN"]} if "EDGE_BIN" in os.environ else {"channel": "msedge"}
        )
    browser = launcher.launch(**options)
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.on("crash", lambda *_: print("CRASH", flush=True))
    page.on("pageerror", lambda e: print("error", e, flush=True))
    page.set_default_timeout(90000)
    page.route(
        "**/*",
        lambda r: (
            r.fulfill(path="dist-standalone/index.html", content_type="text/html")
            if r.request.url == "https://school.test/"
            else r.continue_() if r.request.url.startswith("blob:") else r.abort()
        ),
    )
    # Read the actual card blobs without enabling network requests under the app's CSP.
    page.add_init_script("""window.cards=new Map();
      const create=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL);
      URL.createObjectURL=b=>{const u=create(b);if(b.type==='image/jpeg') cards.set(u,b);return u};
      URL.revokeObjectURL=u=>{cards.delete(u);revoke(u)};""")
    page.goto("https://school.test/")
    page.get_by_label("Photos only", exact=True).check()
    if rate != 1:
        page.context.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": rate})
    page.evaluate("""() => {
      let last=performance.now(); window.gap=0;
      setInterval(()=>{const now=performance.now();gap=Math.max(gap,now-last);last=now},100);
    }""")
    print(engine, browser.version, "loose", loose, "rate", rate, flush=True)
    done = threading.Event()
    samples = []
    thread = threading.Thread(target=monitor, args=(samples, done))
    thread.start()

    def start():
        samples[:] = samples[-1:]
        page.evaluate("gap=0")
        return time.monotonic()

    def report(label, t, **extra):
        print(
            json.dumps(
                dict(
                    step=label,
                    seconds=round(time.monotonic() - t, 2),
                    rss=round(max(samples or [0])),
                    gap=round(page.evaluate("gap")),
                    **extra,
                )
            ),
            flush=True,
        )

    try:
        t = start()
        page.get_by_label("Choose photos" if loose else "Choose folder").set_input_files(
            files if loose else root
        )
        settled(page)
        report("crop", t)
        before = previews(page, files, loose)
        t = start()
        offsets = {i: (20 if i % 2 else -20) for i in range(min(50, len(files) // 2))}
        for i, value in offsets.items():
            adjust(page, show(page, files, i, loose), value)
        report("adjust", t)
        means = {}
        for level in (0, -50, 50):
            if level:
                t = start()
                set_range(page.locator(".settings input[type=range]").last, level)
                settled(page)
                report("slider", t, level=level)
            preview = previews(page, files, loose)
            if len(files) <= 100:
                editor_check(page, files, loose, preview, offsets)
            if not level:
                assert {i for i, v in enumerate(preview) if v != before[i]} == set(offsets)
            for kind in ("raw", "bmp"):
                t = start()
                page.locator(".bar .main").click()
                page.locator(".ask input[name=file-type]").nth(int(kind == "bmp")).check()
                with page.expect_download(timeout=1200000) as event:
                    page.locator(".ask .main").click()
                download = event.value
                path = download.path()
                report(kind, t, level=level, bytes=path.stat().st_size)
                means[level] = verify(path, files, loose, kind, preview, offsets)
                download.delete()
        assert means[-50] < means[0] < means[50]
        # Restore the per-photo offset while retaining the overall +50.
        adjust(page, show(page, files, 0, loose), None)
        card = show(page, files, 1, loose)
        card.locator("input[type=file]").set_input_files(files[-1])
        settled(page)
        for index in [0, 1]:
            card = page.locator("li.card").nth(index)
            assert "Brightness" not in card.inner_text()
            # Check the restored picture and lighting, not just the control.
            data = card.locator("img").evaluate("""img => new Promise(resolve=>{
              const r=new FileReader(); r.onload=()=>resolve(r.result.split(',')[1]);
              r.readAsDataURL(window.cards.get(img.src));
            })""")
            restored = image_of(base64.b64decode(data))
            assert serial(restored) == (0 if index == 0 else len(files) - 1)
            assert abs(mean(restored) - means[50]) < 2
            card.get_by_text("Adjust", exact=True).click()
            page.locator("dialog.editor .main:enabled").wait_for()
            assert page.locator("dialog.editor input[type=range]").last.input_value() == "0"
            page.keyboard.press("Escape")
            page.locator("dialog.editor").wait_for(state="detached")
        print("PASS", flush=True)
    finally:
        done.set()
        thread.join()
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=2000)
    parser.add_argument("--engine", choices=["chromium", "firefox", "webkit", "edge"], default="chromium")
    parser.add_argument("--loose", action="store_true")
    parser.add_argument("--rate", type=int, default=1)
    args = parser.parse_args()
    if not 4 <= args.count <= 2048:
        parser.error("Use 4 to 2048 photos for the 11-bit identity check")
    if args.rate != 1 and args.engine not in ("edge", "chromium"):
        parser.error("CPU throttling requires a Chromium browser")
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        folder = Path(temp) / "School"
        run(pw, folder, generate(folder, args.count), args.engine, args.loose, args.rate)
