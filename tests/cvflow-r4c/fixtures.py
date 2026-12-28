"""Generate synthetic local image fixtures for R4C."""
from io import BytesIO
from pathlib import Path
import struct
import sys
import zlib

from PIL import Image, ImageDraw

root = Path(sys.argv[1])
root.mkdir(parents=True, exist_ok=True)

def chunk(kind, payload):
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))

base = Image.new("RGB", (72, 48), "red")
for name, fmt in (("small.jpg", "JPEG"), ("small.png", "PNG"), ("small.webp", "WEBP")):
    base.save(root / name, fmt)
jpeg = (root / "small.jpg").read_bytes()
(root / "over-10mib-padded.jpg").write_bytes(jpeg + bytes(10 * 1024 * 1024 - len(jpeg) + 1))

alpha = Image.new("RGBA", (1600, 1000), (0, 0, 0, 0))
ImageDraw.Draw(alpha).rectangle((250, 120, 1320, 780), fill=(20, 200, 80, 190))
alpha.save(root / "transparent.png")

pattern = Image.new("RGB", (1600, 800))
draw = ImageDraw.Draw(pattern)
draw.rectangle((0, 0, 799, 799), fill=(225, 28, 35))
draw.rectangle((800, 0, 1599, 799), fill=(25, 55, 215))
for orientation in (2, 6):
    exif = Image.Exif()
    exif[274] = orientation
    pattern.save(root / f"oriented-{orientation}.jpg", quality=96, exif=exif)

for width, name in ((8000, "40mp.png"), (8001, "over-40mp.png")):
    Image.new("RGB", (width, 5000), "blue").save(root / name)

small = (root / "small.png").read_bytes()
length = 10 * 1024 * 1024 - len(small) - 12
padding = chunk(b"tEXt", b"Note\0" + b"x" * (length - 5))
exact = small[:33] + padding + small[33:]
(root / "10mib.png").write_bytes(exact)
(root / "over-10mib.png").write_bytes(exact + b"x")
broken = small[:33] + chunk(b"IDAT", b"bad compressed pixels") + chunk(b"IEND", b"")
(root / "broken.png").write_bytes(broken)
(root / "fake.jpg").write_bytes(small)
(root / "unsupported.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')
second = Image.new("RGB", base.size, "blue")
base.save(root / "animated.png", save_all=True, append_images=[second], duration=100, loop=0)
base.save(root / "animated.webp", save_all=True, append_images=[second], duration=100, loop=0)
base.save(root / "animated.gif", save_all=True, append_images=[second], duration=100, loop=0)
