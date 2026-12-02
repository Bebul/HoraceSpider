"""Extract native-size bit masks, a labelled contact sheet and display references.

Run with SkoolKit 10.0 and Pillow (13.0 used for the checked-in sheets).
"""
import base64
import json
from pathlib import Path
import argparse

from PIL import Image, ImageDraw, ImageFont
from skoolkit.snapshot import get_snapshot
from reference import capture

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets'
RAM = bytes(get_snapshot(str(ROOT / 'ZX/HSPIDER.Z80')))


def word(address):
    return int.from_bytes(RAM[address:address + 2], 'little')


def tile_mask(address, width, height, source=RAM):
    mask = Image.new('1', (width * 8, height * 8))
    for row in reversed(range(height)):
        for col in range(width):
            tile = Image.frombytes('1', (8, 8), source[address:address + 8])
            mask.paste(tile, (col * 8, row * 8))
            address += 8
    return mask


def title_mask(address):
    # $6FDF expands each nibble to one ULA cell in 2-by-2 quadrants.
    mask = Image.new('1', (256, 40))
    draw = ImageDraw.Draw(mask)
    for i, bits in enumerate(RAM[address:address + 80]):
        for n in range(8):
            if bits & (128 >> n):
                x = (i % 16) * 16 + (n // 4) * 8 + (n % 2) * 4
                y = (i // 16) * 8 + ((n % 4) // 2) * 4
                draw.rectangle((x, y, x + 3, y + 3), fill=1)
    return mask


def groups():
    # One Spectrum attribute per strip for the reference contact sheet.
    for direction, label in enumerate(('nahoru', 'vpravo', 'dolů', 'vlevo')):
        yield ('Horace', label, 0x04, [
            (word(table + direction * 2), 2, 2) for table in (0x5D36, 0x5DBE)])
    yield 'Horace', 'Na vlákně', 0x31, [(a, 2, 2) for a in (0x5B00, 0x5B20, 0x5D7E, 0x5E06)]
    yield 'Horace', 'Ve vzduchu a při dupání', 0x04, [(0x5E46, 2, 2), (0x5E66, 2, 2)]
    yield 'Horace', 'Zásah a smrt', 0x04, [(a, 2, 2) for a in (0x5D5E, 0x5E86, 0x5EA6)]
    yield 'Pavouci', 'Chůze', 0x02, [(0x65A6, 2, 2), (0x65C6, 2, 2)]
    yield 'Pavouci', 'V pasti a na žebříku', 0x02, [(0x65E6, 2, 2), (0x6606, 2, 2)]
    yield 'Pavouci', 'Dopad', 0x02, [(word(a), 2, 2) for a in range(0x662C, 0x6625, -2)]
    yield 'Prostředí', 'Články sítě', 0x38, [(word(a), 2, 1) for a in range(0x654C, 0x6556, 2)]
    yield 'Prostředí', 'Pruh pavučiny¹', 0x38, [(0x5BCD, 4, 1)]
    yield 'Prostředí', 'Základna', 0x38, [(0x5CE6, 4, 1)]
    yield 'Prostředí', 'Žebřík', 0x07, [(0x5D06, 2, 3)]
    yield 'Prostředí', 'Skalní hrana', 0x05, [(0x5B40, 1, 2)]
    yield 'Prostředí', 'Skalní svah', 0x30, [(0x5B60, 1, 2)]
    yield 'Prostředí', 'Srpek', 0x2E, [(0x5B50, 1, 1)]
    yield 'Prostředí', 'Generovaný povrch', 0x28, [(0x5FB2, 1, 1)] * 4
    yield 'Prostředí', 'Generované vlákno', 0x31, [(0x5FD1, 2, 1)] * 4
    yield 'Titulek', 'HORACE / & THE / SPIDERS', 0x3E, [
        (a, 32, 5) for a in (0x66BE, 0x670E, 0x675E)]


def color(code):
    return tuple(205 if code & bit else 0 for bit in (2, 4, 1))


def painted(mask, attrs):
    image = Image.new('RGB', mask.size)
    for col, attr in enumerate(attrs):
        region = (col * 8, 0, col * 8 + 8, mask.height)
        image.paste(color(attr >> 3), region)
        image.paste(color(attr & 7), region, mask.crop(region))
    return image


def export(font):
    references, samples = capture()
    ASSETS.mkdir(exist_ok=True)
    records = list(groups())
    sheet = Image.new('RGBA', (max(sum(w * 8 for _, w, _ in frames) for *_, frames in records),
                                sum(max(h * 8 for _, _, h in frames) for *_, frames in records)))
    board = Image.new('RGB', (930, 120 + 78 * (len(records) - 1) + 188), '#111514')
    draw = ImageDraw.Draw(board)
    heading, label, small = [ImageFont.truetype(font, s) for s in (29, 17, 14)]
    draw.text((24, 15), 'Horace & the Spiders', font=heading, fill='#f0ecdd')
    draw.text((25, 55), 'Grafický atlas  /  ZX Spectrum', font=label, fill='#f6d278')
    meta = []
    sy, by = 0, 94
    for category, name, attr, frames in records:
        sx = 0
        row = dict(category=category, name=name.rstrip('¹'), frames=[])
        meta.append(row)
        draw.line((24, by, 906, by), fill='#394039')
        draw.text((24, by + 9), category, font=small, fill='#afb6a9')
        draw.text((24, by + 31), name, font=label, fill='#f0ecdd')
        for index, (address, w, h) in enumerate(frames):
            if address in (0x5FB2, 0x5FD1):
                scene = 'hory' if address == 0x5FB2 else 'propast'
                mask = tile_mask(0, w, h, samples[scene][index])
            elif category == 'Titulek':
                mask = title_mask(address)
            else:
                mask = tile_mask(address, w, h)
            attrs = [attr] * w
            if address == 0x5BCD:
                attrs = list(RAM[0x5BC0:0x5BC4])
            sheet.paste((255, 255, 255, 255), (sx, sy, sx + mask.width, sy + mask.height), mask)
            row['frames'].append(dict(address=address, x=sx, y=sy, w=mask.width, h=mask.height, attrs=attrs))
            sx += mask.width
            if category == 'Titulek':
                x, y, scale = 270, by + 9 + index * 54, 1
            else:
                x, y, scale = 270 + index * 108, by + 8, 2
            image = painted(mask, attrs)
            board.paste(image.resize((mask.width * scale, mask.height * scale), Image.Resampling.NEAREST), (x, y))
            tx, ty = (x + 270, y + 10) if category == 'Titulek' else (x, by + 55)
            draw.text((tx, ty), f'${address:04X}', font=small, fill='#afb6a9')
        sy += max(h * 8 for _, _, h in frames)
        by += 176 if category == 'Titulek' else 78
    draw.text((24, by + 4), '¹ Složený pás v okamžiku snapshotu. Adresy označují první bajt zdrojové kresby.',
              font=small, fill='#afb6a9')
    sheet.save(ASSETS / 'sprites.png', optimize=True)
    board.save(ROOT / 'analysis' / 'atlas.png', optimize=True)
    (ASSETS / 'atlas.js').write_text('const atlas = ' + json.dumps(meta, ensure_ascii=False, indent=2) + ';\n',
                                     encoding='utf-8')
    screens = {'titulek': RAM[0x4000:0x5B00], **references}
    encoded = {name: base64.b64encode(data).decode('ascii') for name, data in screens.items()}
    (ASSETS / 'screens.js').write_text('const screens = ' + json.dumps(encoded, indent=2) + ';\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font', default='arial.ttf', help='TrueType font with Czech glyphs')
    export(parser.parse_args().font)
