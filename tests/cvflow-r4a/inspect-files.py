"""Compare actual A4 downloads and browser prints across workbench zoom modes."""

import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

import fitz


ROOT = Path(sys.argv[1])
NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
}
MODES = ("baseline", "fit", "zoom")
WORKBENCH_COPY = ("Made by LiU", "Your résumé will appear here", "你的简历将在这里呈现")
A4_PT = (210 * 72 / 25.4, 297 * 72 / 25.4)


def check_no_workbench_copy(text):
    for marker in WORKBENCH_COPY:
        assert marker not in text, (marker, "unexpected text in artifact")


def inspect_pdf(path, printed=False):
    pages, spans = [], []
    with fitz.open(path) as document:
        for page in document:
            dimensions = (page.rect.width, page.rect.height)
            assert all(abs(actual - expected) < (0.5 if printed else 0.02)
                       for actual, expected in zip(dimensions, A4_PT)), (path, dimensions)
            for block in page.get_text("dict", flags=fitz.TEXTFLAGS_TEXT)["blocks"]:
                for line in block.get("lines", []):
                    spans.extend({
                        "page": page.number + 1,
                        "text": span["text"],
                        "font": span["font"],
                        "pt": round(span["size"], 4),
                        "color": span["color"],
                        "bbox": [round(value, 3) for value in span["bbox"]],
                    } for span in line["spans"])
            pages.append({
                "pt": dimensions,
                "rasterSha256": hashlib.sha256(page.get_pixmap().samples).hexdigest(),
            })
    check_no_workbench_copy("".join(span["text"] for span in spans))
    return {"pages": pages, "spans": spans}


def inspect_pptx(path):
    with ZipFile(path) as package:
        assert package.testzip() is None, path
        presentation = ET.fromstring(package.read("ppt/presentation.xml"))
        size = presentation.find("p:sldSz", NS)
        dimensions = [int(size.get(axis)) for axis in ("cx", "cy")]
        assert dimensions == [7560000, 10692000], (path, dimensions)
        pages = []
        text = []
        for slide in sorted(name for name in package.namelist()
                            if re.fullmatch(r"ppt/slides/slide[0-9]+\.xml", name)):
            content = package.read(slide)
            root = ET.fromstring(content)
            shapes = root.findall(".//p:sp", NS)
            texts = root.findall(".//p:sp/p:txBody/a:p", NS)
            assert shapes and texts, (path, slide, "missing native objects")
            bold = []
            for run in root.findall(".//p:sp/p:txBody/a:p/a:r", NS):
                value = run.findtext("a:t", default="", namespaces=NS)
                text.append(value)
                properties = run.find("a:rPr", NS)
                assert properties is not None, (path, slide, value)
                if properties.get("b") == "1":
                    bold.append(value)
            pages.append({
                "xmlSha256": hashlib.sha256(content).hexdigest(),
                "nativeShapes": len(shapes),
                "nativeTextParagraphs": len(texts),
                "pictures": len(root.findall(".//p:pic", NS)),
                "bold": bold,
            })
        check_no_workbench_copy("".join(text))
        return {"emu": dimensions, "pages": pages, "text": "".join(text)}


summary = {}
for lang, marker in (("en", "English export marker."), ("zh", "ExportRow92")):
    pdfs = [inspect_pdf(ROOT / f"{lang}-{mode}.pdf") for mode in MODES]
    prints = [inspect_pdf(ROOT / f"{lang}-{mode}-print.pdf", printed=True) for mode in MODES]
    decks = [inspect_pptx(ROOT / f"{lang}-{mode}.pptx") for mode in MODES]
    for equivalent in (pdfs, prints, decks):
        assert equivalent[0] == equivalent[1] == equivalent[2], (lang, "artifact differs across zoom modes")
    expected_bold = "Native" if lang == "en" else "中文正文测试"
    for artifact in (pdfs[0], prints[0]):
        combined = "".join(span["text"] for span in artifact["spans"])
        assert marker in combined, (lang, marker)
    assert any(expected_bold in span["text"] and "bold" in span["font"].lower()
               for span in pdfs[0]["spans"]), (lang, expected_bold)
    assert marker in decks[0]["text"], (lang, marker)
    assert any(expected_bold in value for page in decks[0]["pages"] for value in page["bold"]), (lang, expected_bold)
    if lang == "zh":
        school = next(span for span in pdfs[0]["spans"] if "合成院校" in span["text"])
        intro = next(span for span in pdfs[0]["spans"] if "自我介绍" in span["text"])
        assert school["bbox"][0] < intro["bbox"][0], "education should be in the custom left column"
        assert all(len(artifact["pages"]) > 1 for artifact in (pdfs[0], prints[0], decks[0]))
    else:
        assert all(len(artifact["pages"]) == 1 for artifact in (pdfs[0], prints[0], decks[0]))
    summary[lang] = {
        "pdf": pdfs[0],
        "pptx": decks[0],
        "browserPrint": prints[0],
    }
    print(lang, "PASS", {kind: len(asset["pages"]) for kind, asset in summary[lang].items()})

for mode in ("baseline", "fit"):
    for suffix in (".pdf", "-print.pdf"):
        artifact = inspect_pdf(ROOT / f"hidden-{mode}{suffix}", printed=suffix.startswith("-"))
        assert not artifact["spans"], (mode, suffix, "hidden content in blank output")
summary["hidden"] = "No text in the baseline or workbench blank PDF and browser print"
(ROOT / "inspection.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2))
