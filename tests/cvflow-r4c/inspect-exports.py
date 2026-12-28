"""Inspect native text, photo pixels and section placement in the actual R4C downloads."""
import io
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import fitz
from PIL import Image

root = Path(sys.argv[1])
left = ("Work Experience", "Project Experience", "Self Introduction")
ns = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
}

def check_order(coordinates):
    left_x = [coordinates[title][0] for title in left]
    left_y = [coordinates[title][1] for title in left]
    assert all(x < coordinates["Education"][0] for x in left_x)
    assert left_y == sorted(set(left_y)), left_y

def verify_pdf(name, has_photo):
    with fitz.open(root / name) as doc:
        page = doc[0]
        assert all(abs(n - expected) < .02 for n, expected in zip(page.rect[2:], (595.276, 841.890)))
        assert "Synthetic Name" in " ".join(page.get_text().split())
        assert "Made by LiU" not in page.get_text()
        items = {}
        for title in (*left, "Education"):
            box, = page.search_for(title)
            items[title] = tuple(box.tl)
        check_order(items)
        rendered = [item for item in page.get_images(full=True) if item[2] > 20 and item[3] > 20]
        assert len(rendered) == int(has_photo), rendered
        if has_photo:
            photo = rendered[0]
            assert photo[1], "PDF photo must retain an alpha mask"
            mask = fitz.Pixmap(doc, photo[1])
            assert min(mask.samples) == 0 and max(mask.samples) > 0
            assert .75 < photo[2] / photo[3] < .82, "Photo should retain the preview's portrait crop"
        page.get_pixmap().save(root / (name + ".png"))
        return {"pages":len(doc), "photos":len(rendered), "columns":items}

def verify_pptx(name, has_photo):
    with ZipFile(root / name) as archive:
        assert archive.testzip() is None
        presentation = ET.fromstring(archive.read("ppt/presentation.xml"))
        assert presentation.find("p:sldSz", ns).attrib == {"cx":"7560000","cy":"10692000"}
        slide = ET.fromstring(archive.read("ppt/slides/slide1.xml"))
        items = {}
        for shape in slide.findall(".//p:sp", ns):
            text = "".join(n.text or "" for n in shape.findall(".//a:t", ns))
            if text in (*left,"Education"):
                pos = shape.find(".//a:xfrm/a:off", ns)
                items[text] = (int(pos.get("x")),int(pos.get("y")))
        check_order(items)
        assert any("Synthetic" in (n.text or "") for n in slide.findall(".//p:sp//a:t", ns))
        assert not any("Made by LiU" in (n.text or "") for n in slide.findall(".//a:t", ns))
        images = [p for p in slide.findall(".//p:pic", ns) if p.find(".//p:cNvPr", ns).get("name")=="Photo"]
        assert len(images)==int(has_photo)
        if has_photo:
            photo, = images
            ref = photo.find(".//a:blip",ns).get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
            relations = ET.fromstring(archive.read("ppt/slides/_rels/slide1.xml.rels"))
            target = next(item.get("Target") for item in relations if item.get("Id")==ref)
            path = "ppt/" + target.removeprefix("../")
            image = Image.open(io.BytesIO(archive.read(path))).convert("RGB")
            assert .75 < image.width / image.height < .82
            top = image.getpixel((image.width//2,image.height//4))
            bottom = image.getpixel((image.width//2,3*image.height//4))
            assert top[0] > 180 and bottom[2] > 150, (top,bottom)
            image.save(root / "pptx-photo-crop.png")
        return {"pages":len(presentation.find("p:sldIdLst",ns)), "photos":len(images), "columns":items}

results = {
    "frozen-transparent.pdf":verify_pdf("frozen-transparent.pdf",True),
    "hidden.pdf":verify_pdf("hidden.pdf",False),
    "frozen-oriented.pptx":verify_pptx("frozen-oriented.pptx",True),
    "deleted.pptx":verify_pptx("deleted.pptx",False),
}
(root / "inspection.json").write_text(json.dumps(results,indent=2))
for name in results:
    print(name,"PASS")
