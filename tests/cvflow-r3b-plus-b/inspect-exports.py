"""Check actual PDF pages, column placement, and PPTX structure."""
import argparse
import importlib.util
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

import fitz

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
        if case.get("error") or not path.is_file():
            results[name] = {"problems": [case.get("error", "missing PDF")], "pages": []}
            continue
        result = r3b.inspect(path, case, rendered)
        expected = case["expected"]
        with fitz.open(path) as document:
            lane_text = {"left": [], "right": []}
            edge = (10 + 55) * 72 / 25.4  # 10 mm page margin and 55 mm print sidebar.
            for page, evidence in zip(document, result["pages"]):
                left = page.get_textbox(fitz.Rect(0, 0, edge, page.rect.height))
                right = page.get_textbox(fitz.Rect(edge, 0, page.rect.width, page.rect.height))
                for lane, text in (("left", left), ("right", right)):
                    lane_text[lane].append(r3b.normalize(text))
                evidence["left_chars"] = len(lane_text["left"][-1])
                evidence["right_chars"] = len(lane_text["right"][-1])
            result["column_markers"] = {}
            for marker, lane in expected.get("columns", {}).items():
                token = r3b.normalize(marker)
                pages = [i for i, t in enumerate(lane_text[lane], 1) if token in t]
                result["column_markers"][marker] = {"column": lane, "pages": pages}
                if token not in "".join(lane_text[lane]):
                    result["problems"].append(f"missing {marker!r} in {lane} column")
            entire = "".join(r3b.normalize(page.get_text()) for page in document)
            for marker in expected.get("unique", []):
                if entire.count(r3b.normalize(marker)) != 1:
                    result["problems"].append(f"expected exactly one {marker!r}")
            if not case.get("draftUnchanged"):
                result["problems"].append("printing altered draft storage")
        results[name] = result
        print(name, len(result["pages"]), result["problems"] or "PASS")
    (folder / "pdf-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    return not any(result["problems"] for result in results.values())


def inspect_pptx(folder):
    cases = json.loads((folder / "pptx-expected.json").read_text())
    results = {}
    for case in cases:
        with zipfile.ZipFile(folder / case["filename"]) as package:
            assert package.testzip() is None
            slide = ET.fromstring(package.read("ppt/slides/slide1.xml"))
            shapes = slide.findall(".//p:sp", NS)
            boxes = [shape.find("p:txBody", NS) for shape in shapes]
            paragraphs = ["".join(node.text or "" for node in box.findall(".//a:t", NS))
                          for box in boxes if box is not None]
            text = "\n".join(paragraphs)
            assert all(text.count(marker) == 1 for marker in case["markers"]), paragraphs
            assert all(marker not in text for marker in case["absent"]), paragraphs
            title_x = {
                value: int(shape.find("p:spPr/a:xfrm/a:off", NS).get("x"))
                for shape, box in zip(shapes, boxes) if box is not None
                for value in ["".join(node.text or "" for node in box.findall(".//a:t", NS))]
                if value in case["titles"]
            }
            assert len(title_x) == len(case["titles"])
            left_titles = case["leftTitles"]
            assert [title for title, x in title_x.items() if x < 62 * 36000] == left_titles
            assert [title for title, x in title_x.items() if x >= 62 * 36000] == [
                title for title in case["titles"] if title not in left_titles
            ]
            assert any(box is None for box in boxes)
            assert not slide.findall(".//a:hlinkClick", NS)
            results[case["filename"]] = {"editable_text_boxes": sum(b is not None for b in boxes),
                                         "native_shapes": len(shapes), "titles": case["titles"], "title_x_emu": title_x}
    (folder / "pptx-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--pptx", action="store_true")
    args = parser.parse_args()
    if args.pptx:
        inspect_pptx(args.directory)
    elif not inspect_pdfs(args.directory):
        raise SystemExit(1)
