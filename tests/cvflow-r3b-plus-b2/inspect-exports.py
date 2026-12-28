"""Inspect Chromium PDF glyph spans and editable PPTX output."""
import argparse
import importlib.util
import json
import re
from pathlib import Path
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

import fitz
from pypdf import PdfReader

sys.dont_write_bytecode = True
parent = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("r3b_pdf", parent / "cvflow-r3b/inspect-pdf.py")
r3b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r3b)
NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main",
      "p": "http://schemas.openxmlformats.org/presentationml/2006/main"}


def inspect_pdfs(folder):
    cases = json.loads((folder / "browser-results.json").read_text())
    rendered = folder / "rendered"
    rendered.mkdir(exist_ok=True)
    results = {}
    for name, case in cases.items():
        path = folder / f"{name}.pdf"
        if case.get("error"):
            results[name] = {"problems": [case["error"]], "pages": []}
            continue
        result = r3b.inspect(path, case, rendered)
        expected = case["expected"]
        # Chromium emits Geist as selectable Type 3 glyphs. MuPDF's generic
        # span flags cannot distinguish that font's weights; read its descriptor.
        styled = []
        def visit(text, _cm, _tm, font, size):
            if not font or not font.get("/FontDescriptor"):
                return
            descriptor = font["/FontDescriptor"]
            record = {"font": str(descriptor.get("/FontName")), "weight": int(descriptor.get("/FontWeight", 0)),
                      "stem": int(descriptor.get("/StemV", 0)), "size": size}
            styled.extend((char, record) for char in r3b.normalize(unicodedata.normalize("NFKC", text)))

        for page in PdfReader(path).pages:
            page.extract_text(visitor_text=visit)
        full = "".join(char for char, _ in styled)
        result["weights"] = {}
        for role, weight in (("bold", 700), ("regular", 400)):
            for marker in expected[role]:
                token = r3b.normalize(unicodedata.normalize("NFKC", marker))
                start = full.find(token)
                if start < 0:
                    result["problems"].append(f"no glyph span for {marker}")
                    continue
                styles = {json.dumps(record, sort_keys=True) for _, record in styled[start:start+len(token)]}
                result["weights"][marker] = [json.loads(style) for style in sorted(styles)]
                if not all(json.loads(style)["weight"] == weight for style in styles):
                    result["problems"].append(f"wrong weight for {marker}: {styles}")
                if full.count(token) != 1:
                    result["problems"].append(f"repeated marker {marker}")
        with fitz.open(path) as document:
            for marker, lane in expected.get("lanes", {}).items():
                edge = (10 + 55) * 72 / 25.4
                texts = [
                    r3b.normalize(page.get_textbox(fitz.Rect(
                        0 if lane == "left" else edge, 0,
                        edge if lane == "left" else page.rect.width, page.rect.height,
                    )))
                    for page in document
                ]
                if not any(r3b.normalize(marker) in text for text in texts):
                    result["problems"].append(f"missing {marker} in {lane} lane")
        if not case.get("draftUnchanged"):
            result["problems"].append("printing altered the saved draft")
        results[name] = result
        print(name, len(result["pages"]), result["problems"] or "PASS")
    (folder / "pdf-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    return not any(result["problems"] for result in results.values())


def inspect_pptx(folder):
    results = {}
    for case in json.loads((folder / "pptx-expected.json").read_text()):
        with zipfile.ZipFile(folder / case["filename"]) as pkg:
            assert pkg.testzip() is None
            slides = [ET.fromstring(pkg.read(name)) for name in pkg.namelist()
                      if re.fullmatch(r"ppt/slides/slide[0-9]+\.xml", name)]
            shapes = [shape for slide in slides for shape in slide.findall(".//p:sp", NS)]
            boxes = [shape.find("p:txBody", NS) for shape in shapes]
            text = "\n".join("".join(node.text or "" for node in box.findall(".//a:t", NS))
                             for box in boxes if box is not None)
            assert all(text.count(marker) == 1 for marker in case["markers"])
            assert not any(token in text for token in ("<strong>", "</strong>", "<b>", "</b>"))
            assert any(box is None for box in boxes)
            results[case["filename"]] = {"editable_text_boxes": sum(b is not None for b in boxes), "native_shapes": len(shapes)}
    (folder / "pptx-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    folder = parser.parse_args().folder
    inspect_pptx(folder)
    raise SystemExit(0 if inspect_pdfs(folder) else 1)
