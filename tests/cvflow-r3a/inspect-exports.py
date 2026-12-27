"""Verify text in browser-generated PDF and editable PPTX, plus their rendered output."""
import json
import re
import subprocess
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
}
SAMPLES = ("zh-birth-on", "en-birth-on", "en-birth-off")


def normalize(text):
    text = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text)).strip()
    # Chromium and Impress can insert different word gaps at font boundaries.
    text = re.sub(r"(?<=[年月]) (?=\d)|(?<=\d) (?=[年月])", "", text)
    return re.sub(r" *([&:–]) *", r"\1", text)


def check_text(name, text, expected, excluded):
    normalized = normalize(text)
    for marker in expected:
        assert normalize(marker) in normalized, f"{name}: omitted {marker!r}"
    for marker in excluded:
        assert normalize(marker) not in normalized, f"{name}: exposed {marker!r}"


def pdf_text(file, mode):
    return subprocess.check_output(["pdftotext", mode, str(file), "-"], text=True)


def render_pages(file, output):
    subprocess.run(["pdftoppm", "-r", "90", "-png", str(file), str(output)], check=True)
    return sorted(path.name for path in output.parent.glob(output.name + "-*.png"))


def inspect_pptx(file):
    with zipfile.ZipFile(file) as package:
        assert package.testzip() is None
        presentation = ET.fromstring(package.read("ppt/presentation.xml"))
        slides = [
            ET.fromstring(package.read(part)) for part in package.namelist()
            if re.fullmatch(r"ppt/slides/slide\d+\.xml", part)
        ]
    assert len(slides) == 1
    shapes = slides[0].findall(".//p:sp", NS)
    assert not slides[0].findall(".//p:pic", NS), "Text verification must not depend on rasterized slides"
    # Editable text stays in independent paragraphs within native slide text boxes.
    text_boxes = []
    for shape in shapes:
        body = shape.find("p:txBody", NS)
        if body is not None:
            text_boxes.append([
                "".join(node.text or "" for node in paragraph.findall(".//a:t", NS))
                for paragraph in body.findall("a:p", NS)
            ])
    for first, last in (
        ("WorkBulletOne", "WorkBulletContinuation"),
        ("ProjectLineOne", "ProjectLineTwo"),
        ("SkillDetailOne", "SkillDetailTwo"),
        ("EvaluationOne", "EvaluationTwo"),
    ):
        assert any(
            len(box) > 1 and first in box[0] and last in box[-1]
            for box in text_boxes
        ), f"{file.name}: missing editable multiline content for {last}"
    assert any(box[-2:] == ["", "IntroParagraphTwo"] for box in text_boxes)
    assert ["EvaluationOne", "", "EvaluationTwo"] in text_boxes
    filled_rectangles = sum(shape.find("p:txBody", NS) is None for shape in shapes)
    size = presentation.find("p:sldSz", NS)
    return text_boxes, filled_rectangles, size.attrib


def main(directory):
    office = directory / "office"
    office.mkdir(exist_ok=True)
    pictures = directory / "rendered"
    pictures.mkdir(exist_ok=True)
    profile = (directory / "office-profile").as_uri()
    subprocess.run([
        "soffice", f"-env:UserInstallation={profile}", "--headless", "--convert-to", "pdf",
        "--outdir", str(office), *(str(directory / (name + ".pptx")) for name in SAMPLES),
    ], check=True)

    results = {}
    for name in SAMPLES:
        rules = json.loads((directory / (name + "-expected.json")).read_text())
        expected, excluded = rules["expected"], rules["excluded"]
        browser_pdf = directory / (name + ".pdf")
        office_pdf = office / (name + ".pdf")
        # Chromium emits browser text in reading order. Impress may emit runs
        # by font, so use their geometry to read its rendered paragraphs.
        browser_text = pdf_text(browser_pdf, "-raw")
        office_text = pdf_text(office_pdf, "-layout")
        check_text(name + " PDF", browser_text, expected, excluded)
        check_text(name + " PPTX rendered", office_text, expected, excluded)
        boxes, rectangles, size = inspect_pptx(directory / (name + ".pptx"))
        check_text(name + " PPTX editable XML", "\n".join(line for box in boxes for line in box), expected, excluded)
        # Six visible titles, each with a rule, plus the sidebar or the stacked header rule.
        assert rectangles == 7, f"{name}: unexpected title or header rules ({rectangles})"
        (directory / (name + "-pdf.txt")).write_text(browser_text)
        (office / (name + "-pptx-rendered.txt")).write_text(office_text)
        results[name] = {
            "pdf_pages": browser_text.count("\f"),
            "pptx_slide_size_emu": size,
            "pptx_title_and_header_shapes": rectangles,
            "pptx_editable_text_boxes": len(boxes),
            "pptx_paragraphs": boxes,
            "pdf_images": render_pages(browser_pdf, pictures / (name + "-pdf")),
            "pptx_images": render_pages(office_pdf, pictures / (name + "-pptx")),
        }
    (directory / "export-inspection.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    print(f"{len(results)} samples passed browser PDF, editable PPTX XML and LibreOffice rendered-text verification")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
