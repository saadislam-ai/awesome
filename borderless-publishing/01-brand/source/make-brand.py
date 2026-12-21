#!/usr/bin/env python3
"""
Builds every brand file of Borderless Publishing from logo-lib.typ:
logo versions (SVG, PNG, print PDF), website icons, social media images,
stationery (business card, bookmark, compliments slip, letterhead, email
signature) and the brand guidelines booklet (from guidelines.typ).

    python3 make-brand.py

Needs the Typst program that comes with Borderless Studio (or any Typst 0.13+
on the PATH) and the font files that come with it (EB Garamond, Source Sans 3,
and Noto Serif Bengali for one line of the booklet). Your details come from
brand-details.json; an empty detail is left out wherever it would appear.
The same file holds one switch, "printer_trim_box" (on or off): see trim_box below.
"""
import html
import json
import os
import re
import shutil
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BRAND = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(BRAND))
TYPST = os.path.join(ROOT, 'borderless-studio', 'tools', 'typst', 'typst')
if not os.path.exists(TYPST):
    TYPST = shutil.which('typst') or sys.exit('Typst was not found. Run "npm run fetch-tools" in borderless-studio, or install Typst.')
FONTS = os.path.join(ROOT, 'borderless-studio', 'resources', 'fonts')
DETAILS = json.load(open(os.path.join(HERE, 'brand-details.json'), encoding='utf-8'))

# Print colours. Screen colours are in logo-lib.typ. The ink mixes are close
# equivalents for coated paper; ask your printer for a proof before a large run.
PRINT = {'navy': 'cmyk(100%, 82%, 35%, 45%)', 'gold': 'cmyk(18%, 40%, 85%, 5%)', 'paper': 'cmyk(2%, 3%, 8%, 0%)'}


def typst(source, out, fmt, ppi=None, root=HERE, fonts=('EBGaramond', 'SourceSans3')):
    """Compiles one Typst file. With out set to '-' the result comes back as bytes instead of a file."""
    args = [TYPST, 'compile', '--ignore-system-fonts', '--root', root]
    for folder in fonts:
        args += ['--font-path', os.path.join(FONTS, folder)]
    args += ['--format', fmt]
    if ppi:
        args += ['--ppi', str(ppi)]
    if out == '-':
        return subprocess.run(args + [source, '-'], check=True, stdout=subprocess.PIPE).stdout
    os.makedirs(os.path.dirname(out), exist_ok=True)
    subprocess.run(args + [source, out], check=True)


def run(main, out, fmt, ppi=None):
    path = os.path.join(HERE, '_build.typ')
    with open(path, 'w', encoding='utf-8') as f:
        f.write(main)
    try:
        return typst(path, out, fmt, ppi)
    finally:
        os.remove(path)


def page(body, colours='screen', fill='none'):
    c = PRINT if colours == 'print' else {'navy': 'navy', 'gold': 'gold', 'paper': 'paper'}
    return (
        '#import "logo-lib.typ": *\n'
        f'#let NAVY = {c["navy"]}\n#let GOLD = {c["gold"]}\n#let PAPER = {c["paper"]}\n'
        f'#set page(width: auto, height: auto, margin: 1pt, fill: {fill})\n'
        # A plain call such as horizontal(...) must be marked as code with a hash.
        + (body if body.lstrip().startswith('#') else '#' + body) + '\n'
    )


# The printer's trim box: a short note inside a print file that says where the finished edge of the
# sheet is, so that the printer's software finds the bleed without being told. It changes nothing you
# can see. The switch is "printer_trim_box" in brand-details.json: "on" (the usual choice) or "off".
TRIM_BOX = str(DETAILS.get('printer_trim_box', 'on')).strip().lower() not in ('off', 'no', 'false', '0')


def trim_box(path, bleed_mm):
    """Writes the trim box into every page of a print PDF: the page less the bleed on each side.
    The artwork itself is not touched. A file that is not laid out the way Typst writes it is left as it is."""
    with open(path, 'rb') as f:
        data = f.read()
    bleed = bleed_mm * 72 / 25.4
    number = lambda value: ('%.5f' % value).rstrip('0').rstrip('.')
    try:
        # The list of objects at the end of the file: one row of 20 characters for each object.
        start = int(re.search(rb'startxref\s+(\d+)\s+%%EOF\s*$', data).group(1))
        head = re.match(rb'xref\r?\n0 (\d+)\r?\n', data[start:])
        first = start + head.end()
        rows = [data[first + 20 * i:first + 20 * i + 20] for i in range(int(head.group(1)))]
        tail = data[first + 20 * len(rows):]
        if not tail.startswith(b'trailer') or not all(re.match(rb'\d{10} \d{5} [nf]\s\s$', row) for row in rows):
            raise ValueError('an unexpected list of objects')
        # Each page object gets the trim box straight after its page size.
        used = sorted(int(row[:10]) for row in rows if row[17:18] == b'n')
        inserts = []
        for begin, end in zip(used, used[1:] + [start]):
            piece = data[begin:end]
            if not re.match(rb'\d+ \d+ obj\s*<<', piece) or b'stream' in piece or not re.search(rb'/Type\s*/Page(?![A-Za-z])', piece):
                continue
            size = re.search(rb'/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]', piece)
            if b'/TrimBox' in piece or not size:
                raise ValueError('a page without a plain page size')
            x0, y0, x1, y1 = (float(v) for v in size.groups())
            box = ' '.join(number(v) for v in (x0 + bleed, y0 + bleed, x1 - bleed, y1 - bleed))
            inserts.append((begin + size.end(), b'/TrimBox[' + box.encode('ascii') + b']'))
        if not inserts:
            raise ValueError('no pages found')
    except (AttributeError, ValueError) as problem:
        print('Note: no trim box was written into', os.path.basename(path), '(' + (str(problem) if isinstance(problem, ValueError) else 'an unexpected file layout') + '). The file is fine to print as it is.')
        return
    # Put the new words in, then move every later object along in the list by the room they take.
    moved = lambda offset: offset + sum(len(words) for at, words in inserts if at <= offset)
    body, last = b'', 0
    for at, words in inserts:
        body, last = body + data[last:at] + words, at
    body += data[last:start]
    table = data[start:first] + b''.join(b'%010d' % moved(int(row[:10])) + row[10:] if row[17:18] == b'n' else row for row in rows)
    tail = re.sub(rb'startxref\s+\d+', b'startxref\n%d' % moved(start), tail)
    with open(path, 'wb') as f:
        f.write(body + table + tail)


def print_pdf(body, out, bleed_mm=0):
    """A print file in the ink colours, with the printer's trim box when that is switched on."""
    run(page(body, colours='print'), out, 'pdf')
    if TRIM_BOX:
        trim_box(out, bleed_mm)


def detail(key):
    """One of your details as clean text; an empty string when it is missing or left blank."""
    value = DETAILS.get(key)
    return value.strip() if isinstance(value, str) else ''


def lit(text):
    """Text as a Typst string."""
    return json.dumps(text, ensure_ascii=False)


def items(texts):
    """Texts as a Typst array, leaving out the empty ones."""
    return '(' + ''.join(lit(t) + ', ' for t in texts if t) + ')'


def png_size(path):
    """Width and height of a PNG file in pixels."""
    with open(path, 'rb') as f:
        return struct.unpack('>II', f.read(24)[16:24])


# File name: the Typst that draws it.
LOGOS = {
    'logo-horizontal':          'horizontal(30mm, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD)',
    'logo-horizontal-black':    'horizontal(30mm, ink: black, page: black, lines: black, accent: black)',
    'logo-horizontal-white':    'horizontal(30mm, ink: white, page: white, lines: white, accent: white)',
    'logo-horizontal-reversed': 'horizontal(30mm, ink: PAPER, page: PAPER, lines: GOLD, accent: GOLD)',
    'logo-stacked':             'stacked(80mm, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD)',
    'logo-stacked-black':       'stacked(80mm, ink: black, page: black, lines: black, accent: black)',
    'logo-stacked-white':       'stacked(80mm, ink: white, page: white, lines: white, accent: white)',
    'logo-stacked-reversed':    'stacked(80mm, ink: PAPER, page: PAPER, lines: GOLD, accent: GOLD)',
    'mark':                     'mark(40mm, page: NAVY, lines: GOLD)',
    'mark-black':               'mark(40mm, page: black, lines: black)',
    'mark-white':               'mark(40mm, page: white, lines: white)',
    'mark-reversed':            'mark(40mm, page: PAPER, lines: GOLD)',
    'wordmark':                 'wordmark(12mm, ink: NAVY, accent: GOLD)',
    'wordmark-black':           'wordmark(12mm, ink: black, accent: black)',
    'wordmark-white':           'wordmark(12mm, ink: white, accent: white)',
    'wordmark-reversed':        'wordmark(12mm, ink: PAPER, accent: GOLD)',
    # The small-size mark: under 24 px high on screen or under 7 mm high in print.
    'mark-small':               'mark-small(40mm, page: NAVY, lines: GOLD)',
    'mark-small-black':         'mark-small(40mm, page: black, lines: black)',
    'mark-small-white':         'mark-small(40mm, page: white, lines: white)',
    'mark-small-reversed':      'mark-small(40mm, page: PAPER, lines: GOLD)',
}

logo_dir = os.path.join(BRAND, 'logo')
for name, body in LOGOS.items():
    run(page(body), os.path.join(logo_dir, 'svg', name + '.svg'), 'svg')
    run(page(body), os.path.join(logo_dir, 'png', name + '.png'), 'png', ppi=600)
    # Print PDFs: ink colours, black as pure black ink, and white as no ink at all (so a printer
    # sees only CMYK in every print file).
    print_body = body.replace('black', 'cmyk(0%, 0%, 0%, 100%)').replace('white', 'cmyk(0%, 0%, 0%, 0%)')
    run(page(print_body, colours='print'), os.path.join(logo_dir, 'pdf-print', name + '.pdf'), 'pdf')

# The drawing does not fill its square of 100 units: it runs from 3 to 99.5 across (100.5 for the
# small-size mark) and from 17.44 to 88.85 down. On a tile it is centred by what the eye sees,
# not by its square, or it would sit low and to the right.
INK = {'mark': (3, 17.4375, 99.5, 88.854), 'mark-small': (3, 17.4375, 100.5, 88.854)}


def centred(name, size, colours='page: PAPER, lines: GOLD'):
    """Typst that places the mark (or the small-size mark) of the given size in points in the middle of the page by its ink."""
    x0, y0, x1, y1 = INK[name]
    dx, dy = (50 - (x0 + x1) / 2) * size / 100, (50 - (y0 + y1) / 2) * size / 100
    return f'#place(center + horizon, dx: {dx:.3f}pt, dy: {dy:.3f}pt, {name}({size}pt, {colours}))'


# App icon and avatar: the mark on a navy square. At 32 px and under the small-size mark is used.
square = lambda px, pad: (f'#set page(width: {px}pt, height: {px}pt, margin: 0pt, fill: NAVY)\n'
                          + centred('mark-small' if px <= 32 else 'mark', px * (1 - 2 * pad)))
for px, name in ((32, 'favicon-32'), (180, 'apple-touch-icon-180'), (512, 'icon-512')):
    run(page(square(px, 0.14)), os.path.join(logo_dir, 'png', name + '.png'), 'png', ppi=72)
run(page(square(512, 0.14)), os.path.join(logo_dir, 'svg', 'icon.svg'), 'svg')

# Website icons, ready to copy into the top folder of a site: the paper and gold mark on a navy
# tile. Sizes of 32 px and under use the small-size mark, larger ones the standard mark. The
# browser tab icons have softly rounded corners; the phone icons are square to the edge,
# because phones cut their own shape out of them.
web = os.path.join(logo_dir, 'web')


def tile(px, small=False, pad=0.14, corner=0.0):
    return (f'#set page(width: {px}pt, height: {px}pt, margin: 0pt)\n'
            f'#place(top + left, rect(width: {px}pt, height: {px}pt, radius: {px * corner}pt, fill: NAVY, stroke: none))\n'
            + centred('mark-small' if small else 'mark', px * (1 - 2 * pad)))


tab = lambda px: tile(px, small=px <= 32, pad=0.08 if px <= 32 else 0.1, corner=0.18)
for px in (16, 32):
    run(page(tab(px)), os.path.join(web, f'favicon-{px}.png'), 'png', ppi=72)
run(page(tab(32)), os.path.join(web, 'favicon.svg'), 'svg')
# favicon.ico holds the 16, 32 and 48 px pictures as PNG data, which every current browser and Windows reads.
ico = [open(os.path.join(web, f'favicon-{px}.png'), 'rb').read() for px in (16, 32)] + [run(page(tab(48)), '-', 'png', ppi=72)]
with open(os.path.join(web, 'favicon.ico'), 'wb') as f:
    f.write(struct.pack('<HHH', 0, 1, len(ico)))
    offset = 6 + 16 * len(ico)
    for data in ico:
        w, h = struct.unpack('>II', data[16:24])
        f.write(struct.pack('<BBBBHHII', w, h, 0, 0, 1, 32, len(data), offset))
        offset += len(data)
    for data in ico:
        f.write(data)
for px, name in ((180, 'apple-touch-icon'), (192, 'icon-192'), (512, 'icon-512')):
    run(page(tile(px)), os.path.join(web, name + '.png'), 'png', ppi=72)
# Maskable icon: Android cuts a circle, a squircle or another shape out of it, so the navy runs
# to the edge and the mark stays inside the circle that covers the middle 80 per cent.
run(page(tile(512, pad=0.18)), os.path.join(web, 'icon-maskable-512.png'), 'png', ppi=72)
with open(os.path.join(web, 'site.webmanifest'), 'w', encoding='utf-8') as f:
    json.dump({
        'name': 'Borderless Publishing',
        'short_name': 'Borderless',
        'icons': [
            {'src': 'icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
            {'src': 'icon-512.png', 'sizes': '512x512', 'type': 'image/png'},
            {'src': 'icon-maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'},
        ],
        'theme_color': '#14213D',
        'background_color': '#14213D',
        'display': 'browser',
    }, f, indent=2)
    f.write('\n')
with open(os.path.join(web, 'README.md'), 'w', encoding='utf-8') as f:
    f.write('''# Website icons

Copy every file in this folder, except this one, into the top folder of the website (next to the home page). Then paste these lines into the `<head>` of every page:

    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png">
    <link rel="manifest" href="/site.webmanifest">
    <meta name="theme-color" content="#14213D">

| File | What it is for |
| --- | --- |
| `favicon.ico` | The browser tab icon for older browsers and for Windows shortcuts: 16, 32 and 48 px in one file |
| `favicon.svg` | The browser tab icon for current browsers, sharp at every size |
| `favicon-16.png`, `favicon-32.png` | The tab icon as a PNG, for services that ask for one (the lines above do not need them) |
| `apple-touch-icon.png` | 180 px, for the home screen of an iPhone or iPad. Square to the edge: the phone rounds the corners itself |
| `icon-192.png`, `icon-512.png` | For Android home screens and app lists, named in `site.webmanifest` |
| `icon-maskable-512.png` | For Android's shaped icons: navy to the edge, the mark inside the circle that covers the middle 80 per cent |
| `site.webmanifest` | Tells phones the name of the site, its icons and its colour (navy) |

Every icon is the paper and gold mark on a navy tile. Sizes of 32 px and under use the small-size mark (three heavier lines), which stays clear in a browser tab; larger sizes use the standard mark.

These files are made by `01-brand/source/make-brand.py`. Change the logo or the colours there, not here.
''')

# Social media images (sizes in pixels; one point is one pixel at 72 ppi).
tagline = detail('tagline')
tag = lit(tagline)
social = os.path.join(BRAND, 'social')
run(page('#set page(width: 1080pt, height: 1080pt, margin: 0pt, fill: NAVY)\n'
         + centred('mark', 600)), os.path.join(social, 'avatar-1080.png'), 'png', ppi=72)
# Everything sits in the middle, clear of the edges that each platform crops (a Facebook cover
# loses about a sixth of its width on each side on a phone).
for w, h, name in ((1500, 500, 'banner-1500x500'), (1200, 630, 'link-preview-1200x630'), (1584, 396, 'linkedin-banner-1584x396'),
                   (1640, 624, 'facebook-cover-1640x624')):
    run(page(f'#set page(width: {w}pt, height: {h}pt, margin: 0pt, fill: NAVY)\n'
             f'#place(center + horizon, stack(dir: ttb, spacing: {h * 0.09}pt,\n'
             f'  align(center, horizontal({h * 0.3}pt, ink: PAPER, page: PAPER, lines: GOLD, accent: GOLD)),\n'
             + (f'  align(center, text(font: "EB Garamond", style: "italic", size: {h * 0.075}pt, fill: PAPER, {tag})),\n' if tagline else '')
             + '))'),
        os.path.join(social, name + '.png'), 'png', ppi=72)
# Instagram square: the stacked logo and the tagline, inside the middle three quarters (the profile grid crops the sides).
run(page('#set page(width: 1080pt, height: 1080pt, margin: 0pt, fill: NAVY)\n'
         '#place(center + horizon, stack(dir: ttb, spacing: 76pt,\n'
         '  align(center, box(stacked(540pt, ink: PAPER, page: PAPER, lines: GOLD, accent: GOLD))),\n'
         + (f'  align(center, text(font: "EB Garamond", style: "italic", size: 50pt, fill: PAPER, {tag})),\n' if tagline else '')
         + '))'), os.path.join(social, 'instagram-square-1080.png'), 'png', ppi=72)

# Business card: Australian size 90 x 55 mm, with 3 mm bleed on every side (96 x 61 mm).
name, role, city, email, phone, website, abn = (detail(k) for k in ('name', 'role', 'city', 'email', 'phone', 'website', 'abn'))
site = re.sub(r'^https?://', '', website).rstrip('/')  # the website as people read it
contact = items([email, phone, site])
card = f'''
#set page(width: 96mm, height: 61mm, margin: 0pt)
#set text(font: "EB Garamond")
// Front: the stacked logo on navy, to the edge of the bleed.
#page(fill: NAVY, place(center + horizon, stacked(46mm, ink: PAPER, page: PAPER, lines: GOLD, accent: GOLD)))
// Back: who you are and how to reach you. Text keeps 5 mm inside the trim (8 mm from the file edge).
#page(fill: PAPER, {{
  place(top + left, dx: 9mm, dy: 9mm, mark(9mm, page: NAVY, lines: GOLD))
  place(bottom + left, dx: 9mm, dy: -9mm, stack(dir: ttb, spacing: 2.2mm,
    ..{items([name])}.map(l => text(size: 11.5pt, weight: "medium", fill: NAVY, l)),
    ..{items([role])}.map(l => text(size: 7.5pt, tracking: 0.18em, fill: GOLD, upper(l))),
    {'3.4mm,' if (name or role) and (email or phone or website or city) else ''}  // a little more room before the contact lines (a length here replaces the 2.2 mm)
    ..{contact}.map(l => text(size: 8.5pt, fill: NAVY, l)),
    ..{items([city])}.map(l => text(size: 8.5pt, fill: NAVY, l)),
  ))
  place(bottom + right, dx: -9mm, dy: -9mm, text(size: 7.5pt, style: "italic", fill: NAVY, {tag}))
}})
'''
stationery = os.path.join(BRAND, 'stationery')
print_pdf(card, os.path.join(stationery, 'business-card-print.pdf'), bleed_mm=3)
run(page(card), os.path.join(stationery, 'business-card-preview-{p}.png'), 'png', ppi=200)
# The letterhead picture used by the Word documents.
run(page('horizontal(16mm, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD)'), os.path.join(stationery, 'letterhead-logo.png'), 'png', ppi=600)

# The rest of the stationery. An empty detail is left out: no blank line and no stray separator.
about = detail('about')  # the few words on the back of the bookmark
# Two quiet lines for the foot of the letterhead and the compliments slip: who we are, then how to reach us.
foot_rows = [[t for t in row if t] for row in (('Borderless Publishing', city, 'ABN ' + abn if abn else ''), (email, phone, site))]
foot = ('stack(dir: ttb, spacing: 1.7mm, ..(' + ''.join(items(row) + ', ' for row in foot_rows if row) + ').map(row =>\n'
        '  text(font: "Source Sans 3", size: 7.5pt, tracking: 0.05em, fill: NAVY, row.join(h(0.7em) + sym.dot.c + h(0.7em)))))')

# Bookmark: trim 50 x 180 mm, with 3 mm bleed on every side (56 x 186 mm). Two pages: front and back.
# Lettering keeps 6 mm or more inside the trim.
bookmark = f'''
#set page(width: 56mm, height: 186mm, margin: 0pt)
#set text(font: "EB Garamond")
// Front: the reversed stacked logo on navy, the tagline at the foot.
#page(fill: NAVY, {{
  place(top + center, dy: 50mm, box(stacked(36mm, ink: PAPER, page: PAPER, lines: GOLD, accent: GOLD)))
  let tagline = {tag}
  if tagline != "" {{
    place(bottom + center, dy: -19mm, stack(dir: ttb, spacing: 5mm,
      align(center, line(length: 9mm, stroke: 0.6pt + GOLD)),
      align(center, text(size: 10.5pt, style: "italic", fill: PAPER, tagline)),
    ))
  }}
}})
// Back: the mark, a few words about the press, the name and the website.
#page(fill: PAPER, {{
  place(top + center, dy: 21mm, mark(14mm, page: NAVY, lines: GOLD))
  let about = {lit(about)}
  if about != "" {{
    place(top + center, dy: 50mm, block(width: 37mm, {{
      set par(leading: 0.6em, justify: false)
      set align(center)
      text(size: 10pt, fill: NAVY, about)
    }}))
  }}
  place(bottom + center, dy: -19mm, stack(dir: ttb, spacing: 4mm,
    align(center, box(wordmark(3.5mm, ink: NAVY, accent: GOLD))),
    ..{items([site])}.map(t => align(center, text(font: "Source Sans 3", size: 7.5pt, tracking: 0.05em, fill: NAVY, t))),
  ))
}})
'''
print_pdf(bookmark, os.path.join(stationery, 'bookmark-print.pdf'), bleed_mm=3)
run(page(bookmark), os.path.join(stationery, 'bookmark-preview-{p}.png'), 'png', ppi=200)

# Compliments slip: one third of an A4 sheet, 210 x 99 mm, with 3 mm bleed on every side (216 x 105 mm).
# The navy band at the foot runs off the edge; everything else keeps 10 mm or more inside the trim.
slip = f'''
#set page(width: 216mm, height: 105mm, margin: 0pt)
#set text(font: "EB Garamond")
#place(top + left, dx: 17mm, dy: 16mm, horizontal(13mm, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD))
#place(top + left, dx: 17mm, dy: 50mm, text(size: 21pt, style: "italic", fill: NAVY, "With compliments"))
#place(bottom + left, dx: 17mm, dy: -18mm, {foot})
#place(bottom + left, rect(width: 216mm, height: 8mm, fill: NAVY, stroke: none))
'''
print_pdf(slip, os.path.join(stationery, 'compliments-slip-print.pdf'), bleed_mm=3)
run(page(slip, fill='white'), os.path.join(stationery, 'compliments-slip-preview.png'), 'png', ppi=150)

# Letterhead: a blank A4 sheet (210 x 297 mm, no bleed) with the logo at the top and the details at the foot.
# The margins match the Word files of the kit: the letter itself starts 32 mm from the top, 25 mm from each side.
letterhead = f'''
#set page(width: 210mm, height: 297mm, margin: 0pt)
#place(top + left, dx: 25mm, dy: 12mm, horizontal(15.3mm, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD))
#place(bottom + left, dx: 25mm, dy: -19mm, line(length: 160mm, stroke: 0.5pt + GOLD))
#place(top + left, dx: 25mm, dy: 281mm, {foot})
'''
print_pdf(letterhead, os.path.join(stationery, 'letterhead-a4.pdf'), bleed_mm=0)
run(page(letterhead, fill='white'), os.path.join(stationery, 'letterhead-a4-preview.png'), 'png', ppi=100)

# Email signature: a small table (the layout that Gmail, Outlook and Apple Mail all keep), with the logo
# as a picture file next to it. The picture has a white background so that it also reads in dark mode.
sig_logo = os.path.join(stationery, 'email-signature-logo.png')
run(page('#set page(margin: 6pt)\n#horizontal(48pt, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD)', fill='white'), sig_logo, 'png', ppi=216)
logo_w, logo_h = (round(n / 3) for n in png_size(sig_logo))  # the picture is three times the size it is shown at
esc = html.escape
link = 'color:#14213D;text-decoration:none;'
sig_lines = [
    name and f'<span style="font-size:16px;font-weight:bold;">{esc(name)}</span>',
    role and f'<span style="font-size:11px;letter-spacing:1.5px;">{esc(role.upper())}</span>',
    email and f'<a href="mailto:{esc(email)}" style="{link}">{esc(email)}</a>',
    phone and esc(phone),
    site and f'<a href="{esc(website if re.match(r"https?://", website) else "https://" + website)}" style="{link}">{esc(site)}</a>',
    city and esc(city),
    tagline and f'<i>{esc(tagline)}</i>',
]
sig_font = "font-family:Georgia,'Times New Roman',Times,serif;font-size:13px;line-height:19px;color:#14213D;"
sig_words = '<br>'.join(l for l in sig_lines if l)
sig_cell = (f'<td valign="middle" style="border-left:1px solid #C8963E;padding:3px 0 3px 20px;vertical-align:middle;{sig_font}">{sig_words}</td>\n'
            if sig_words else '')  # with no details at all, the logo stands alone, without the gold rule
with open(os.path.join(stationery, 'email-signature.html'), 'w', encoding='utf-8') as f:
    f.write(f'''<!DOCTYPE html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<title>Email signature: Borderless Publishing</title>
<!-- Made by 01-brand/source/make-brand.py from brand-details.json. How to install it: email-signature-how-to-install.txt -->
</head>
<body style="margin:16px;background-color:#ffffff;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;{sig_font}">
<tr>
<td valign="middle" style="padding:0 14px 0 0;vertical-align:middle;"><img src="email-signature-logo.png" width="{logo_w}" height="{logo_h}" alt="Borderless Publishing" style="display:block;border:0;"></td>
{sig_cell}</tr>
</table>
</body>
</html>
''')
with open(os.path.join(stationery, 'email-signature.txt'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(t for t in (name, role, 'Borderless Publishing', email, phone, site, city, tagline) if t) + '\n')
with open(os.path.join(stationery, 'email-signature-how-to-install.txt'), 'w', encoding='utf-8') as f:
    f.write('''How to install the email signature

1. Open email-signature.html in a web browser (double click it). Select everything (Ctrl+A, or Cmd+A on a Mac) and copy it.
2. Gmail: Settings (the cog), See all settings, General, Signature, Create new. Paste, then press Save changes at the foot of the page.
3. Outlook: File, Options, Mail, Signatures (in the new Outlook and Outlook on the web: Settings, Accounts, Signatures). Choose New, paste, save.
4. If the logo does not arrive with the text, click where it belongs and add email-signature-logo.png with the picture button of the signature box. For plain text email, use email-signature.txt.

Mail programs show the words in Georgia, a typeface every computer has. To change the details, edit 01-brand/source/brand-details.json and run make-brand.py again.
''')
# A picture of the signature, drawn to the same layout.
sig_preview = [
    name and f'text(size: 17pt, weight: "bold", {lit(name)})',
    role and f'text(size: 10.5pt, tracking: 0.13em, upper({lit(role)}))',
    email and f'text({lit(email)})', phone and f'text({lit(phone)})', site and f'text({lit(site)})', city and f'text({lit(city)})',
    tagline and f'text(style: "italic", {lit(tagline)})',
]
sig_preview = ''.join(l + ', ' for l in sig_preview if l)
run(page('#set page(margin: 16pt)\n#set text(font: "EB Garamond", size: 14pt, fill: NAVY)\n'
         '#grid(columns: 2, align: horizon,\n'
         '  pad(right: 14pt, box(inset: 6pt, horizontal(48pt, ink: NAVY, page: NAVY, lines: GOLD, accent: GOLD))),\n'
         + ('  box(stroke: (left: 0.75pt + GOLD), inset: (left: 20pt, y: 4pt), stack(dir: ttb, spacing: 8pt,\n    ' + sig_preview + ')),\n'
            if sig_preview else '')
         + ')', fill='white'),
    os.path.join(stationery, 'email-signature-preview.png'), 'png', ppi=144)

# The brand guidelines booklet. It draws its logos with logo-lib.typ and shows the pictures made above,
# so it is built last, with the whole brand folder in reach.
typst(os.path.join(HERE, 'guidelines.typ'), os.path.join(BRAND, 'brand-guidelines.pdf'), 'pdf', root=BRAND,
      fonts=('EBGaramond', 'SourceSans3', 'NotoSerifBengali'))
print('Brand files written to', BRAND)
