"""Build before/after contact sheets and contrast data from Chromium captures."""
import argparse
import json
from pathlib import Path
import re

from PIL import Image, ImageDraw


THEMES = ("classic", "blue", "gray", "dark", "mint", "coffee", "sky", "minimal")
LAYOUTS = ("stacked", "split")


def hex_color(css):
    return "#" + "".join(f"{int(channel):02x}" for channel in re.findall(r"\d+", css)[:3])


def capture_sheet(items, output, columns, width, max_height):
    tiles = []
    for label, src in items:
        image = src.convert("RGB")
        image.thumbnail((width - 16, max_height - 25), Image.Resampling.LANCZOS)
        tiles.append((label, image))
    height = max(image.height for _, image in tiles) + 32
    image = Image.new("RGB", (columns * width, ((len(tiles) + columns - 1) // columns) * height), "#e8ecf1")
    draw = ImageDraw.Draw(image)
    for i, (label, tile) in enumerate(tiles):
        x, y = (i % columns) * width, (i // columns) * height
        image.paste(tile, (x + 8, y + 25))
        draw.text((x + 8, y + 6), label, fill="#192130")
    image.save(output, optimize=True)


def main(root):
    stages = ("before", "after")
    metrics = {stage: json.loads((root / stage / "visual-results.json").read_text()) for stage in stages}
    contrast = {}
    ordinary = []
    skills = []
    for layout in LAYOUTS:
        items = []
        for theme in THEMES:
            identifier = f"{theme}-{layout}"
            contrast[identifier] = {}
            for stage in stages:
                image = Image.open(root / stage / f"{identifier}.png")
                label = f"{theme.capitalize()} | {layout} | {stage}"
                items.append((label, image))
                actual = metrics[stage][identifier]
                contrast[identifier][stage] = {
                    role: {**values, "color": hex_color(values["color"]), "background": hex_color(values["background"])}
                    for role, values in actual["typography"].items()
                }
                if theme == "classic":
                    first = actual["skills"]["entries"][0]
                    last = actual["skills"]["entries"][-1]
                    bounds = actual["page"]
                    x0 = round(first["x"] - bounds["x"])
                    x1 = x0 + round(actual["skills"]["width"])
                    y0 = max(0, round(first["y"] - bounds["y"] - 36))
                    y1 = round(last["y"] + last["height"] - bounds["y"] + 3)
                    skills.append((label, image.crop((x0, y0, x1, y1))))
        capture_sheet(items, root / f"theme-comparison-{layout}.png", 4, 278, 435)
    for lang in ("zh", "en"):
        for layout in LAYOUTS:
            for stage in stages:
                file = root / stage / f"ordinary-{lang}-{layout}.png"
                ordinary.append((f"{lang.upper()} | {layout} | {stage}", Image.open(file)))
    capture_sheet(ordinary, root / "preview-comparison.png", 4, 318, 515)
    capture_sheet(skills, root / "skill-comparison.png", 2, 570, 335)
    (root / "contrast.json").write_text(json.dumps(contrast, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    main(parser.parse_args().directory)
