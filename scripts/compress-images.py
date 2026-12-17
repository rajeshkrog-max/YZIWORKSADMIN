"""Smaller versions of the large pictures, so pages and popups load quickly on slower laptops.

The banners and slides are imported as .webp files made from the .png next to them, so run this again
after changing a slide png (and then scripts/build-phone-slides.py):  python scripts/compress-images.py
The four application form pictures keep their .png names and are made smaller in place; one that was
already made smaller is left alone.   (needs Pillow)
"""
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parent.parent / 'src' / 'assets'

# (file, widest it is ever shown at 2x, WebP quality)
BANNERS = [('aboutus/aboutushero.png', 1920, 85), ('aboutus/once.png', 1200, 85),
           ('Applytop.png', 1915, 90), ('Applybottom.png', 1915, 90)]
BANNERS += [(f'{folder}slide{i}.png', 1916, 90) for folder in ('', 'slides-light/') for i in range(1, 5)]
BANNERS += [(f'sera_hero/slide{i}{theme}.png', 1916, 90) for theme in ('dark', 'light') for i in range(1, 5)]
FORMS = [('youth.png', 1080), ('partner.png', 1080), ('slides-light/youth.png', 941),
         ('slides-light/partner.png', 1080)]


def resized(image, width):
    image = image.convert('RGB')
    if image.width <= width:
        return image
    return image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)


for name, width, quality in BANNERS:
    source = ASSETS / name
    if source.exists():  # some originals are no longer kept; their .webp is the file now
        resized(Image.open(source), width).save(source.with_suffix('.webp'), 'WEBP', quality=quality, method=6)
for name, width in FORMS:
    source = ASSETS / name
    image = Image.open(source)
    if image.mode != 'P':
        small = resized(image, width).quantize(256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG)
        small.save(source, optimize=True)
