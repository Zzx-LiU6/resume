"""Restore the approved font assets from the original local C2 prototype archive."""

from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

C2_PACKAGE = "9da7e41a0ab8d7f0951b9642f943da495d7a0a7d173f3f7f31c9506f5712ff70"
ASSET = re.compile(r"[a-zA-Z0-9-]+\.[a-f0-9]{16}\.(woff2?|part)")
LICENSES = ("DejaVu-LICENSE.txt", "Geist-OFL.txt", "NotoSansCJK-OFL.txt")
SOURCE = "cvflow-r3bc2/dist/fonts/"
ROOT = Path(__file__).resolve().parents[1] / "public" / "pdf-fonts"

if len(sys.argv) != 2:
    sys.exit("Usage: python scripts/restore-pdf-fonts.py PATH_TO_C2_PROTOTYPE.zip")

source = Path(sys.argv[1])
with source.open("rb") as stream:
    if sha256(stream.read()).hexdigest() != C2_PACKAGE:
        sys.exit("The C2 prototype archive SHA-256 does not match the approved release.")

with ZipFile(source) as archive:
    manifest = archive.read(SOURCE + "optimized.json")
    assets = {}
    for font in json.loads(manifest).values():
        parts = font["parts"] or [font["file"]]
        combined = sha256()
        num_bytes = 0
        for part in parts:
            if not ASSET.fullmatch(part):
                sys.exit(f"Invalid PDF font path: {part}")
            data = archive.read(SOURCE + part)
            if len(data) > 768 * 1024 or sha256(data).hexdigest()[:16] != part.split(".")[1]:
                sys.exit(f"Invalid PDF font part: {part}")
            assets[part] = data
            combined.update(data)
            num_bytes += len(data)
        if combined.hexdigest() != font["sha256"] or num_bytes != font["bytes"]:
            sys.exit(f"Invalid PDF font bytes: {font['file']}")
    (ROOT / "assets").mkdir(exist_ok=True, parents=True)
    for name, data in assets.items():
        (ROOT / "assets" / name).write_bytes(data)
    for name in LICENSES:
        license_text = re.sub(rb"[ \t]+(?=\r?\n|\Z)", b"", archive.read(SOURCE + name))
        (ROOT / name).write_bytes(license_text)
    (ROOT / "manifest.json").write_bytes(manifest)
