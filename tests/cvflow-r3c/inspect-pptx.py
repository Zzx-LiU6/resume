"""Check downloaded ZIP packages and separately inspect an Impress render of each slide."""
import argparse
from collections import Counter
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import unicodedata
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import fitz
from PIL import Image, ImageDraw

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}
WIDTH, HEIGHT = 7_560_000, 10_692_000
EMU_PER_PX = 9525
MARKERS = {"Continuation name", "Page number"}
FALLBACK_SAMPLES = {"unicode-c2", "rare-name-c2", "rules", "emoji-single", "emoji", "uncovered", "zero-width-format"}


def characters(text, normalize=False):
    if normalize:
        text = unicodedata.normalize("NFC", text)
    return Counter(c for c in text if not c.isspace())


def differences(expected, actual):
    return {"missing": dict(expected - actual), "extra": dict(actual - expected)}


def xml_of(package):
    assert package.testzip() is None, "ZIP CRC failure"
    assert len(set(package.namelist())) == len(package.namelist()), "duplicate ZIP parts"
    return {name: ET.fromstring(package.read(name)) for name in package.namelist()
            if name.endswith((".xml", ".rels"))}


def check_relationships(package, xml):
    for name, root in xml.items():
        if not name.endswith(".rels"):
            continue
        base = PurePosixPath(name).parent.parent
        source = str(base / (PurePosixPath(name).name[:-5]))
        ids = set()
        for relationship in root:
            assert relationship.attrib.get("TargetMode") != "External", (name, "external relationship")
            target = relationship.attrib["Target"]
            assert posixpath.normpath(str(base / target)).lstrip("/") in package.namelist(), (name, target)
            ids.add(relationship.attrib["Id"])
        if source in xml:
            for node in xml[source].iter():
                for key, value in node.attrib.items():
                    if key.startswith("{" + NS["r"] + "}"):
                        assert value in ids, (source, key, value)


def object_rect(node):
    transform = node.find("p:spPr/a:xfrm", NS)
    assert transform is not None
    off, ext = transform.find("a:off", NS), transform.find("a:ext", NS)
    return [int(off.get("x")), int(off.get("y")), int(ext.get("cx")), int(ext.get("cy"))]


def inspect_file(pptx, evidence):
    with ZipFile(pptx) as package:
        parts = xml_of(package)
        check_relationships(package, parts)
    presentation = parts["ppt/presentation.xml"]
    assert presentation.find("p:sldSz", NS).attrib == {"cx": str(WIDTH), "cy": str(HEIGHT)}
    count = len(presentation.findall("./p:sldIdLst/p:sldId", NS))
    record = json.loads((evidence / "plan" / (pptx.stem + ".json")).read_text())
    plan = record["plan"]
    assert count == len(plan["pages"]) > 0
    body = Counter()
    bold = Counter()
    body_bold = Counter()
    split = any(field["column"] != "single" for field in record["elements"])
    lane_text = {key: Counter() for key in ("left", "right", "single")}
    slides = []
    for index, planned in enumerate(plan["pages"], 1):
        slide = parts[f"ppt/slides/slide{index}.xml"]
        tree = slide.find("p:cSld/p:spTree", NS)
        background = slide.find("p:cSld/p:bg/p:bgPr/a:solidFill/a:srgbClr", NS).get("val").lower()
        assert background == plan["theme"]["paper"][1:]
        actual_text = []
        objects = []
        photos = 0
        sidebars = 0
        for node in tree:
            props = node.find("./*/p:cNvPr", NS)
            if props is None:
                continue
            label = props.get("name")
            coords = object_rect(node)
            x, y, w, h = coords
            assert -1 <= x and -1 <= y and w > 0 and h > 0 and x + w <= WIDTH + 1 and y + h <= HEIGHT + 1, (index, label, coords)
            text = node.find("p:txBody", NS)
            if text is not None and text.findall(".//a:t", NS):
                runs = [(run.find("a:t", NS).text or "", run.find("a:rPr", NS).get("b", "0") == "1")
                        for run in text.findall(".//a:r", NS)]
                actual_text.append((label, runs))
                if label not in MARKERS:
                    text_chars = characters("".join(value for value, _ in runs))
                    body.update(text_chars)
                    bold_chars = characters("".join(value for value, strong in runs if strong))
                    bold.update(bold_chars)
                    if label in ("Paragraph", "List item"):
                        body_bold.update(bold_chars)
                    lane = "left" if x < 2_232_000 and plan["sidebar"] else "right" if split else "single"
                    lane_text[lane].update(text_chars)
                body_pr = text.find("a:bodyPr", NS)
                assert body_pr.get("wrap") == "none"
                assert all(body_pr.get(k) == "0" for k in ("lIns", "rIns", "tIns", "bIns")), body_pr.attrib
                assert body_pr.find("a:normAutofit", NS) is None
            if node.tag.endswith("}pic"):
                assert label in {"Photo", "Contact icon"}
                photos += label == "Photo"
            if label == "Sidebar":
                sidebars += 1
                assert coords == [0, 0, 2_232_000, HEIGHT]
                color = node.find("p:spPr/a:solidFill/a:srgbClr", NS).get("val").lower()
                assert color == plan["theme"]["tagBg"][1:]
            objects.append((label, coords))
        expected_text = [(obj["label"], [(run["text"], run["bold"])
                          for row in obj["lines"] for run in row if run["text"]])
                         for obj in planned if obj["kind"] == "text"]
        assert actual_text == expected_text, (index, "native text or run differs")
        native = objects[int(plan["sidebar"]):]
        assert len(native) == len(planned), (index, "object parity")
        for (label, coords), item in zip(native, planned):
            assert all(abs(result - item[key] * EMU_PER_PX) <= 1
                       for result, key in zip(coords, ("x", "y", "width", "height"))), (index, label, coords)
        assert any(label not in MARKERS for label, _ in actual_text) or photos, (index, "blank slide")
        assert sidebars == int(plan["sidebar"])
        assert photos == sum(obj["kind"] == "photo" for obj in planned)
        assert index == 1 or photos == 0
        assert sum(label == "Page number" for label, _ in actual_text) == int(index > 1)
        if index > 1:
            assert next(runs[0][0] for label, runs in actual_text if label == "Page number") == f"{index}/{count}"
        slides.append({"page": index, "native_textboxes": len(actual_text), "objects": len(objects),
                       "photos": photos, "sidebar": sidebars, "background": background})
    if record["elements"]:
        expected = characters("".join(field["text"] for field in record["elements"]))
        assert body == expected, differences(expected, body)
        for lane, actual in lane_text.items():
            in_lane = characters("".join(field["text"] for field in record["elements"] if field["column"] == lane))
            assert actual == in_lane, (lane, differences(in_lane, actual))
        expected_bold = characters("".join(text for field in record["elements"] if field["bodyField"] for text in field["bold"]))
        assert body_bold == expected_bold, differences(expected_bold, body_bold)
    return {"structure": "PASS", "slides": slides, "body_chars": body.total(), "bold_chars": bold.total()}, plan


def inspect_render(name, plan, evidence, reference):
    with fitz.open(evidence / "render-pdf" / f"{name}.pdf") as presentation:
        assert len(presentation) == len(plan["pages"])
        images = evidence / "render" / name
        images.mkdir(parents=True, exist_ok=True)
        counters, all_bounds, fonts = [], [], set()
        for index, (page, objects) in enumerate(zip(presentation, plan["pages"]), 1):
            assert abs(page.rect.width - 595.276) < .02 and abs(page.rect.height - 841.89) < .02
            path = images / f"{index:02}.png"
            page.get_pixmap(matrix=fitz.Matrix(1.35, 1.35)).save(path)
            image = Image.open(path).convert("RGB")
            assert image.getpixel((image.width - 5, image.height - 5)) == tuple(bytes.fromhex(plan["theme"]["paper"][1:]))
            if plan["sidebar"]:
                assert image.getpixel((5, image.height - 5)) == tuple(bytes.fromhex(plan["theme"]["tagBg"][1:]))
            expected = characters("".join(run["text"] for obj in objects if obj["kind"] == "text"
                                          for row in obj["lines"] for run in row), normalize=True)
            actual = characters(page.get_text(), normalize=True)
            bounds = []
            for block in page.get_text("dict")["blocks"]:
                if block["type"] != 0:
                    continue
                for line in block["lines"]:
                    for span in line["spans"]:
                        fonts.add(span["font"])
                    x0, y0, x1, y1 = line["bbox"]
                    if x0 < -.15 or y0 < -.15 or x1 > page.rect.width + .15 or y1 > page.rect.height + .15:
                        bounds.append(line["bbox"])
            if bounds:
                all_bounds.append({"page": index, "out_of_bounds": bounds})
            if expected != actual:
                counters.append({"page": index, **differences(expected, actual)})
            if reference and (reference / f"{name}.pdf").is_file():
                with fitz.open(reference / f"{name}.pdf") as pdf:
                    if index <= len(pdf):
                        reference_pix = pdf[index - 1].get_pixmap(matrix=fitz.Matrix(1.35, 1.35))
                        pdf_image = Image.frombytes("RGB", (reference_pix.width, reference_pix.height), reference_pix.samples)
                        pair = Image.new("RGB", (image.width + pdf_image.width + 30, max(image.height, pdf_image.height) + 35), "white")
                        pair.paste(pdf_image, (0, 35))
                        pair.paste(image, (pdf_image.width + 30, 35))
                        draw = ImageDraw.Draw(pair)
                        draw.text((8, 8), f"CVFlow PDF  {index}/{len(pdf)}", fill="black")
                        draw.text((pdf_image.width + 38, 8), f"PPTX / Impress  {index}/{len(presentation)}", fill="black")
                        comparison = evidence / "comparison" / name
                        comparison.mkdir(parents=True, exist_ok=True)
                        pair.save(comparison / f"{index:02}.png")
        status = "FAIL" if all_bounds or (counters and name not in FALLBACK_SAMPLES) else "PARTIAL" if counters else "PASS"
        return {"status": status, "page_count": len(presentation), "fonts": sorted(fonts),
                "text_differences": counters, "bounds": all_bounds}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("evidence", type=Path)
    parser.add_argument("--pdf-reference", type=Path)
    args = parser.parse_args()
    evidence = args.evidence
    results = {}
    failed = False
    for pptx in sorted((evidence / "pptx").glob("*.pptx")):
        try:
            result, plan = inspect_file(pptx, evidence)
            result["render"] = inspect_render(pptx.stem, plan, evidence, args.pdf_reference)
            results[pptx.stem] = result
            print(pptx.stem, result["structure"], result["render"]["status"])
            failed |= result["render"]["status"] == "FAIL"
        except (AssertionError, KeyError, ValueError, OSError) as exc:
            results[pptx.stem] = {"structure": "FAIL", "error": str(exc)}
            print(pptx.stem, "FAIL", exc)
            failed = True
    assert results, "No downloaded PPTX to inspect"
    (evidence / "inspection.json").write_text(json.dumps(results, ensure_ascii=False, indent=2))
    raise SystemExit(int(failed))


if __name__ == "__main__":
    main()
