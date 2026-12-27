"""Check rendered Chromium PDFs and keep page-level evidence."""
import argparse
import json
from pathlib import Path
import re
import unicodedata

import fitz
from PIL import Image, ImageDraw


def normalize(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", text))


def contrast_on_white(rgb):
    ratios = [(rgb >> shift & 255) / 255 for shift in (16, 8, 0)]
    linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in ratios]
    return 1.05 / (.05 + sum(v * w for v, w in zip(linear, (.2126, .7152, .0722))))


def extract(page):
    # Chromium writes mixed CJK/Latin runs in reading order in the PDF stream.
    return page.get_text(sort=False)


def contact_sheet(images, path):
    thumb_width, thumb_height = 248, 355
    preview = Image.new("RGB", (4 * thumb_width, ((len(images) + 3) // 4) * thumb_height), "#e8ecf1")
    draw = ImageDraw.Draw(preview)
    for i, image in enumerate(images):
        x, y = (i % 4) * thumb_width, (i // 4) * thumb_height
        picture = Image.open(image)
        picture.thumbnail((thumb_width - 12, thumb_height - 22))
        preview.paste(picture, (x + 6, y + 18))
        draw.text((x + 6, y + 2), f"Page {i + 1}", fill="#1e293b")
    preview.save(path)


def inspect(path, browser_case, rendered):
    expected = browser_case["expected"]
    data = {"pages": [], "markers": {}, "problems": []}
    problems = data["problems"]
    text_pages = []

    document = fitz.open(path)
    for index, page in enumerate(document, 1):
        content = extract(page)
        text_pages.append(normalize(content))
        pix = page.get_pixmap(dpi=96, alpha=False)
        image = rendered / f"{path.stem}-{index:02}.png"
        pix.save(image)
        sidebar_sample = pix.pixel(round(33 * 96 / 72), round(65 * 96 / 72))
        text_rects, inks, line_rects = [], [], []
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                inks.extend(span["color"] for span in line["spans"] if fitz.Rect(span["bbox"]).width > 1)
                parts = [span for span in line["spans"] if span["text"].strip()]
                if parts:
                    line_rects.append(fitz.Rect(line["bbox"]))
                for span in parts:
                    text_rects.append(fitz.Rect(span["bbox"]))
        photos = [fitz.Rect(info["bbox"]) for info in page.get_image_info()]
        # Allow small font-metric differences from the nominal 10 mm A4 margin.
        area = page.rect + (25, 25, -25, -25)
        # Chromium may emit vector icons as separate drawing runs.
        clipped = [rect for rect in text_rects + photos if not area.contains(rect)]
        overlap = sum(
            (a & b).get_area() > min(a.get_area(), b.get_area()) * .56
            for i, a in enumerate(line_rects)
            for b in line_rects[i + 1:]
            if min(a.get_area(), b.get_area()) > 0
        )
        photo_overlap = sum(
            (a & b).get_area() > min(a.get_area(), b.get_area()) * .15
            for a in text_rects for b in photos
            if min(a.get_area(), b.get_area()) > 0
        )
        if page.rect.width and (abs(page.rect.width - 595.28) > .6 or abs(page.rect.height - 841.89) > .6):
            problems.append(f"page {index} is not A4 portrait")
        if not content.strip():
            problems.append(f"page {index} has no text")
        if clipped:
            problems.append(f"page {index} has {len(clipped)} text or image bounds outside print area")
        if overlap or photo_overlap:
            problems.append(f"page {index} has {overlap} overlapping text lines and {photo_overlap} photo/text overlaps")
        minimum = min(map(contrast_on_white, inks), default=0)
        if minimum < 4.5 and content.strip():
            problems.append(f"page {index} text contrast on white reaches only {minimum:.2f}:1")
        if index == 1 and expected.get("dark") and expected.get("split"):
            if expected.get("background", True) and not (min(sidebar_sample) >= 220 and max(sidebar_sample) - min(sidebar_sample) >= 5):
                problems.append(f"dark theme sidebar should be light and tinted, sampled {sidebar_sample}")
            if not expected.get("background", True) and min(sidebar_sample) < 250:
                problems.append(f"dark theme sidebar should be unpainted with backgrounds disabled, sampled {sidebar_sample}")
        data["pages"].append({
            "number": index, "size_pt": [round(page.rect.width, 2), round(page.rect.height, 2)],
            "text_chars": len(content.strip()), "photos": len(photos), "bounds_outside_print_area": len(clipped),
            "overlaps": overlap + photo_overlap, "min_contrast_white": round(minimum, 2),
            "last_text_bottom_pt": round(max((rect.y1 for rect in text_rects), default=0), 2),
            "sidebar_sample_rgb": list(sidebar_sample),
            "image": image.name,
        })

    full_text = "".join(text_pages)
    (path.parent / (path.stem + ".txt")).write_text("\n\f\n".join(extract(p) for p in document), encoding="utf-8")
    n = len(data["pages"])
    for marker in expected.get("markers", []):
        token = normalize(marker)
        pages = [i for i, text in enumerate(text_pages, 1) if token in text]
        data["markers"][marker] = pages
        if token not in full_text:
            problems.append(f"missing marker {marker!r}")
    for marker in expected.get("absent", []):
        if normalize(marker) in full_text:
            problems.append(f"excluded marker present: {marker!r}")
    previous = -1
    for marker in expected.get("order", []):
        position = full_text.find(normalize(marker))
        if position <= previous:
            problems.append(f"reading order incorrect for {marker!r}")
        previous = position

    for rule in ("keepWith", "crossPage"):
        for first, last in expected.get(rule, []):
            first_page = next((i for i, text in enumerate(text_pages, 1) if normalize(first) in text), None)
            last_page = next((i for i, text in enumerate(text_pages, 1) if normalize(last) in text), None)
            if first_page is None or last_page is None or (rule == "keepWith" and first_page != last_page) or (
                rule == "crossPage" and first_page >= last_page
            ):
                problems.append(f"{rule} {first!r}, {last!r}: {first_page}, {last_page}")
    if expected.get("pages", n) != n or expected.get("multi") and n < 2:
        problems.append(f"unexpected page count {n}")
    photos = sum(page["photos"] for page in data["pages"])
    if expected.get("photos", photos) != photos:
        problems.append(f"unexpected photo count {photos}")
    if expected.get("split"):
        print_style = browser_case["printStyles"]
        if print_style["sideOverflow"] is None or print_style["sideOverflow"] > 1:
            problems.append("split layout has no sidebar or its text overflows")
    images = [rendered / page["image"] for page in data["pages"]]
    if n > 1:
        contact_sheet(images, rendered / f"{path.stem}-overview.png")
    document.close()
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--baseline", action="store_true", help="Record expected pre-fix failures")
    args = parser.parse_args()
    rendered = args.directory / "rendered"
    rendered.mkdir(exist_ok=True)
    results = {}
    browser_results = json.loads((args.directory / "browser-results.json").read_text())
    for name, browser_case in browser_results.items():
        path = args.directory / (name + ".pdf")
        if browser_case.get("error") or not path.is_file():
            results[name] = {"problems": [browser_case.get("error", "missing file")], "pages": []}
            continue
        results[name] = inspect(path, browser_case, rendered)
        result = results[name]
        print(name, f"{len(result['pages'])} pages", result["problems"] or "PASS")
    (args.directory / "pdf-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    if not args.baseline and any(result["problems"] for result in results.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
