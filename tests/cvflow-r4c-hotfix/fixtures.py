"""Generate deterministic, non-personal images for the JPEG compatibility check."""
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys

from PIL import Image, ImageCms, ImageDraw

root = Path(sys.argv[1])
root.mkdir(parents=True, exist_ok=True)
cases = []


def pattern(size):
    image = Image.new("RGB", size)
    draw = ImageDraw.Draw(image)
    w, h = size
    for (x, y), color in zip(((0, 0), (1, 0), (0, 1), (1, 1)), ("red", "lime", "blue", "yellow")):
        draw.rectangle((x*w//2, y*h//2, (x+1)*w//2-1, (y+1)*h//2-1), fill=color)
    return image


def jpeg(image, **options):
    output = BytesIO()
    image.save(output, "JPEG", quality=90, **options)
    return output.getvalue()


def app(marker, payload):
    return bytes((255, marker)) + (len(payload) + 2).to_bytes(2, "big") + payload


def add(label, content, *, name=None, mime="image/jpeg", actual="image/jpeg",
        expected="saved", kept=True, corners=None, dimensions=None, canonical=None):
    filename = label + ".bin"
    (root / filename).write_bytes(content)
    cases.append(dict(label=label, path=filename, name=name or label + ".jpg", mime=mime,
                      actual=actual, expected=expected, kept=kept, corners=corners,
                      dimensions=dimensions, canonical=canonical))


small_image = pattern((354, 472))
small = jpeg(small_image)
add("baseline-420", jpeg(small_image, subsampling=2))
add("baseline-422", jpeg(small_image, subsampling=1))
add("baseline-444", jpeg(small_image, subsampling=0))
add("progressive-420", jpeg(small_image, progressive=True, subsampling=2))
add("progressive-444", jpeg(small_image, progressive=True, subsampling=0))
add("baseline-restart", jpeg(small_image, restart_marker_blocks=4))
add("rgb-components", jpeg(small_image, keep_rgb=True))
add("grayscale", jpeg(small_image.convert("L")))
add("adobe-cmyk", jpeg(small_image.convert("CMYK")))
add("phone-4032x3024", jpeg(pattern((4032, 3024)), progressive=True), kept=False, dimensions=[1200, 900])
add("portrait-354x472", small, dimensions=[354, 472])
add("extension-jpeg", small, name="portrait.jpeg")
add("extension-uppercase", small, name="portrait.JPG")
add("empty-mime", small, mime="")
add("octet-stream", small, mime="application/octet-stream")
add("image-jpg", small, mime="image/jpg")
add("image-pjpeg", small, mime="image/pjpeg")
add("wrong-mime", small, mime="image/png")
add("wrong-extension", small, name="portrait.png")
add("no-extension", small, name="portrait", mime="")
add("jpeg-padded", small + b"\x00" * 256, kept=False, canonical="portrait-354x472.bin")
add("jpeg-two-trailer-markers", small + b"synthetic footer\xff\xd9\x00", kept=False,
    canonical="portrait-354x472.bin")
add("progressive-padded", (root / "progressive-420.bin").read_bytes() + b"\x00 " * 128,
    kept=False, canonical="progressive-420.bin")

exif = Image.Exif()
exif[274] = 1
icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
xmp = b'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"/>'
metadata = jpeg(small_image, exif=exif, icc_profile=icc, xmp=xmp)
add("jfif-exif-icc-xmp", metadata)
jfif_end = 4 + int.from_bytes(small[4:6], "big")
add("app-reordered", small[:2] + app(0xE2, b"ICC_PROFILE\0\x01\x01" + icc)
    + app(0xE1, xmp) + app(0xED, b"synthetic payload\xff\xd9")
    + app(0xE1, exif.tobytes()) + small[jfif_end:])
add("jpeg-embedded-eoi-with-truncated-main",
    small[:2] + app(0xED, b"synthetic payload\xff\xd9") + small[2:-2],
    expected="structure", kept=False)
add("jpeg-bad-segment", small[:4] + b"\xff\xff" + small[6:], expected="structure", kept=False)
add("progressive-truncated", (root / "progressive-420.bin").read_bytes()[:-80],
    expected="structure", kept=False)

large = pattern((1600, 1000))
for orientation, colors in enumerate(("RGBY", "GRYB", "YBGR", "BYRG", "RBGY", "BRYG", "YGBR", "GYRB"), 1):
    exif[274] = orientation
    add(f"exif-{orientation}", jpeg(large, exif=exif), kept=False, corners=colors,
        dimensions=[1200, 750] if orientation < 5 else [750, 1200])

small_image.save(root / "encoder-source.png")
for label, command in (
    ("imagemagick", ["convert", "encoder-source.png", "-interlace", "Plane", "encoded.jpg"]),
    ("ffmpeg-mjpeg", ["ffmpeg", "-loglevel", "error", "-y", "-threads", "1", "-i", "encoder-source.png",
                     "-frames:v", "1", "-c:v", "mjpeg", "-threads", "1", "encoded.jpg"]),
):
    subprocess.run(command, cwd=root, check=True)
    add(label, (root / "encoded.jpg").read_bytes())

subprocess.run(
    ["ffmpeg", "-loglevel", "error", "-y", "-threads", "1", "-i", "encoder-source.png",
     "-frames:v", "1", "-c:v", "ljpeg", "-threads", "1", "encoded.jpg"],
    cwd=root, check=True,
)
add("ffmpeg-lossless-jpeg", (root / "encoded.jpg").read_bytes(), expected="decode", kept=False)

for label, filename, declared, actual, expected in (
    ("png-named-jpeg", "small.png", "image/jpeg", "image/png", "saved"),
    ("broken-png", "broken.png", "image/png", "image/png", "decode"),
    ("animated-png", "animated.png", "image/png", "image/png", "animation"),
    ("animated-webp", "animated.webp", "image/webp", "image/webp", "animation"),
    ("svg-named-jpeg", "unsupported.svg", "image/jpeg", "image/svg+xml", "format"),
    ("gif-named-jpeg", "animated.gif", "image/jpeg", "image/gif", "format"),
):
    name = None if label.endswith("named-jpeg") else filename
    add(label, (root / filename).read_bytes(), name=name, mime=declared, actual=actual, expected=expected)
(root / "jpeg-matrix.json").write_text(json.dumps(cases, indent=2) + "\n")
