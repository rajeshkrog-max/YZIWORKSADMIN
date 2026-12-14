"""Tall versions of the hero slides, which phones show in the slider and on tap (HeroSlider).

The desktop slides are wide posters that cannot be read on a phone, so this cuts the headline,
the picture and the feature text out of each one and stacks them for a narrow screen. Run it again
after a desktop slide changes:  python scripts/build-phone-slides.py   (needs Pillow)
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ASSETS = Path(__file__).resolve().parent.parent / 'src' / 'assets'
OUT = ASSETS / 'phone'
WIDTH = 900
HINT_BAND = 80  # empty margin at the bottom

# Boxes are (left, top, right, bottom) in desktop slide pixels. The light slides sit a little lower
# than the dark ones, so Home has its own boxes per theme.
HOME_DARK = [  # headline, picture, features
    ((30, 30, 838, 352), (862, 140, 1780, 672), (28, 412, 808, 652)),
    ((44, 62, 890, 372), (905, 126, 1548, 662), (55, 414, 862, 634)),
    ((30, 58, 915, 362), (924, 128, 1535, 672), (38, 404, 842, 650)),
    ((55, 72, 838, 420), (880, 122, 1500, 668), (40, 430, 832, 644)),
]
HOME_LIGHT = [
    ((35, 76, 838, 388), (848, 136, 1785, 680), (30, 424, 790, 668)),
    ((45, 120, 888, 398), (905, 126, 1548, 662), (55, 430, 862, 636)),
    ((30, 102, 895, 388), (924, 128, 1535, 672), (38, 420, 850, 640)),
    ((50, 88, 850, 420), (880, 122, 1500, 668), (40, 438, 832, 642)),
]
SERA = [  # headline, picture, how far below the headline the picture stays blank
    ((215, 95, 1095, 292), (650, 92, 1645, 700), 14),
    ((165, 36, 972, 286), (200, 290, 1645, 821), 22),
    ((440, 28, 1475, 232), (220, 232, 1700, 735), 22),
    ((428, 28, 1536, 238), (330, 300, 1800, 821), 70),
]


def piece(slide, box, max_w, max_h, pad=0, hole=None):
    """Cut `box` (plus `pad` of surroundings) and fit it in max_w x max_h.

    Returns the image and a mask that fades it out over the padding only, so letters at the edge of
    the box stay solid. `hole` is a slide area to leave out (another piece already shows it).
    """
    left, top, right, bottom = box
    outer = (max(left - pad, 0), max(top - pad, 0), min(right + pad, slide.width), min(bottom + pad, slide.height))
    part = slide.crop(outer)
    scale = min(max_w / part.width, max_h / part.height)
    size = (round(part.width * scale), round(part.height * scale))
    mask = Image.new('L', part.size, 0)
    inset = pad // 2
    ImageDraw.Draw(mask).rectangle((inset, inset, part.width - inset, part.height - inset), fill=255)
    if hole:
        ImageDraw.Draw(mask).rectangle(
            (hole[0] - outer[0], hole[1] - outer[1], hole[2] - outer[0], hole[3] - outer[1]), fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(pad / 5))
    return part.resize(size, Image.LANCZOS), mask.resize(size, Image.LANCZOS)


def scene(slide, box, max_w, max_h, fade):
    """A picture crop that fades inwards, so nothing outside the box can show."""
    part = slide.crop(box)
    scale = min(max_w / part.width, max_h / part.height)
    part = part.resize((round(part.width * scale), round(part.height * scale)), Image.LANCZOS)
    mask = Image.new('L', part.size, 0)
    ImageDraw.Draw(mask).rectangle((fade, fade, part.width - fade, part.height - fade), fill=255)
    return part, mask.filter(ImageFilter.GaussianBlur(fade / 2))


def paste(canvas, cut, top):
    img, mask = cut
    canvas.paste(img, ((canvas.width - img.width) // 2, top), mask)


def home(slide, boxes, light):
    head_box, picture_box, feature_box = boxes
    height = 1180
    background = (255, 255, 255) if light else slide.getpixel((6, slide.height // 2))
    canvas = Image.new('RGB', (WIDTH, height), background)
    head = piece(slide, head_box, 884, 390, pad=14)
    features = piece(slide, feature_box, 884, 280, pad=14)
    top, gap = 24, 10
    room = height - HINT_BAND - top - head[0].height - features[0].height - 2 * gap
    picture = scene(slide, picture_box, WIDTH, room, 14)
    paste(canvas, picture, top + head[0].height + gap + (room - picture[0].height) // 2)
    paste(canvas, head, top)
    paste(canvas, features, height - HINT_BAND - features[0].height)
    return canvas


def sera(slide, boxes, light):
    head_box, picture_box, blank = boxes
    height = 900
    # A plain background: the headline and the picture fade into it.
    canvas = Image.new('RGB', (WIDTH, height), (248, 249, 255) if light else (9, 8, 22))
    head = piece(slide, head_box, WIDTH, 300, pad=44)
    top, gap = 10, 0
    room = height - HINT_BAND + 24 - top - head[0].height - gap
    hole = (0, 0, head_box[2] + 46, head_box[3] + blank)
    picture = piece(slide, picture_box, WIDTH, room, pad=90, hole=hole)
    paste(canvas, picture, top + head[0].height + gap + (room - picture[0].height) // 2)
    paste(canvas, head, top)
    return canvas


def main():
    OUT.mkdir(exist_ok=True)
    jobs = [
        ('home', 'dark', home, HOME_DARK, lambda n: ASSETS / f'slide{n}.png'),
        ('home', 'light', home, HOME_LIGHT, lambda n: ASSETS / 'slides-light' / f'slide{n}.png'),
        ('sera', 'dark', sera, SERA, lambda n: ASSETS / 'sera_hero' / f'slide{n}dark.png'),
        ('sera', 'light', sera, SERA, lambda n: ASSETS / 'sera_hero' / f'slide{n}light.png'),
    ]
    for page, theme, compose, layouts, source in jobs:
        for n, boxes in enumerate(layouts, start=1):
            slide = Image.open(source(n)).convert('RGB')
            target = OUT / f'{page}-{theme}-{n}.webp'
            compose(slide, boxes, theme == 'light').save(target, 'WEBP', quality=84, method=6)
            print(f'{target.name}  {target.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
