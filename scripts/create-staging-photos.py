"""Create unmistakably synthetic JPEGs for isolated Supabase Storage testing."""

from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
target = "ci-local" if sys.argv[1:] == ["--ci-local"] else "unlinked"
DEST = ROOT / ".staging-cli" / target / "fixtures"
DEST.mkdir(parents=True, exist_ok=True)

for filename, sky, wall in [
    ("staging-house-front.jpg", (119, 167, 198), (203, 180, 138)),
    ("staging-house-room.jpg", (151, 175, 177), (203, 197, 171)),
]:
    image = Image.new("RGB", (800, 600), sky)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 360, 800, 600), fill=(104, 132, 96))
    draw.polygon([(140, 300), (400, 145), (660, 300)], fill=(91, 79, 76))
    draw.rectangle((180, 295, 620, 505), fill=wall)
    draw.rectangle((230, 345, 320, 435), fill=(76, 111, 128))
    draw.rectangle((470, 345, 560, 435), fill=(76, 111, 128))
    draw.rectangle((370, 385, 430, 505), fill=(106, 82, 67))
    draw.rectangle((0, 0, 800, 56), fill=(38, 49, 58))
    draw.text((20, 17), "SYNTHETIC STAGING IMAGE - NO REAL PROPERTY", fill="white", font=ImageFont.load_default())
    image.save(DEST / filename, "JPEG", quality=85)
print(f"Created two synthetic JPEG fixtures in {DEST}")
