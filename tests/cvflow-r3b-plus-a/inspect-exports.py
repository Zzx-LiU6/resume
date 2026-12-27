"""Verify the R3B+ A email PDFs and editable downloads."""
import argparse
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

import fitz


NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
}
EMAIL = "synthetic@example.test"


def inspect(directory):
    result = {}
    for language, filename, name in (
        ("zh", "CVFlow-张三.pptx", "张三"),
        ("en", "CVFlow-Jane Smith.pptx", "Jane Smith"),
    ):
        with fitz.open(directory / f"email-{language}.pdf") as pdf:
            text = "".join(page.get_text() for page in pdf)
            assert EMAIL in text and "mailto:" not in text
            links = [link for page in pdf for link in page.get_links()]
            assert not any(link.get("uri", "").lower().startswith("mailto:") for link in links), links
        with zipfile.ZipFile(directory / filename) as package:
            assert package.testzip() is None
            slides = [part for part in package.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", part)]
            assert len(slides) == 1
            slide = ET.fromstring(package.read(slides[0]))
            shapes = slide.findall(".//p:sp", NS)
            boxes = [shape.find("p:txBody", NS) for shape in shapes]
            paragraphs = [
                "".join(part.text or "" for part in paragraph.findall(".//a:t", NS))
                for box in boxes if box is not None
                for paragraph in box.findall("a:p", NS)
            ]
            assert name in paragraphs and any(EMAIL in p for p in paragraphs)
            assert not any("mailto:" in p for p in paragraphs)
            assert not slide.findall(".//a:hlinkClick", NS)
            relationships = [part for part in package.namelist() if part.endswith(".rels")]
            assert not any(b"mailto:" in package.read(part).lower() for part in relationships)
            assert len(boxes) > 10 and any(box is None for box in boxes)
            result[language] = {
                "filename": filename, "slides": len(slides), "native_shapes": len(shapes),
                "editable_text_boxes": sum(box is not None for box in boxes), "email": EMAIL,
                "pdf_link_count": len(links), "pptx_mailto_relationships": 0,
            }
    (directory / "export-inspection.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    inspect(parser.parse_args().directory)
