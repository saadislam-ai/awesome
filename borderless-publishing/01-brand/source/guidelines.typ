// Borderless Publishing: the brand guidelines booklet (01-brand/brand-guidelines.pdf).
//
// Built by make-brand.py, after the stationery and social media pictures it shows.
// Every logo on these pages is drawn by logo-lib.typ, the same drawing that makes
// the logo files, so the booklet can never show a logo that differs from the files.

#import "logo-lib.typ": *

#let details = json("brand-details.json")
#let detail(key) = {
  let value = details.at(key, default: "")
  if type(value) == str { value.trim() } else { "" }
}
#let tagline = detail("tagline")
// The switch for the printer's trim box in the print files (make-brand.py reads it the same way).
#let trim-box = {
  let value = details.at("printer_trim_box", default: "on")
  if type(value) == bool { value } else { not ("off", "no", "false", "0").contains(lower(str(value)).trim()) }
}

// Colours used only by this booklet, beside the three brand colours of logo-lib.typ.
#let ink = rgb("#1b1b1b")
#let soft = rgb("#5d6270") // captions and labels
#let hair = rgb("#d9d3c5") // hairlines and grids
#let guide = rgb("#b5412f") // measurements, and the strokes through the "please do not" examples
#let serif = "EB Garamond"
#let sans = "Source Sans 3"

// The page: A4, a text area of 170 mm, set on twelve columns with 5 mm between them.
#let W = 170mm
#let gut = 5mm
#let col(n) = (W - 11 * gut) / 12 * n + gut * (n - 1)

#let label(body, fill: soft, size: 7pt) = text(font: sans, size: size, weight: "semibold", tracking: 0.11em, fill: fill, upper(body))
#let note(body, fill: soft, size: 8pt) = text(font: sans, size: size, fill: fill, body)
#let file(body) = text(font: sans, size: 8pt, weight: "semibold", fill: navy, body)

#set document(title: "Borderless Publishing: brand guidelines", author: "Borderless Publishing")
#set text(font: serif, size: 11pt, fill: ink, lang: "en", region: "AU", hyphenate: false)
#set par(leading: 0.6em, spacing: 0.85em, justify: false)
// File and folder names: never broken across two lines.
#show raw: it => box(text(font: sans, size: 1.12em, weight: "semibold", fill: navy, it.text))
#set page(
  paper: "a4",
  margin: (x: 20mm, top: 20mm, bottom: 25mm),
  footer-descent: 9mm,
  footer: context {
    let n = counter(page).get().first()
    if n > 1 {
      line(length: 100%, stroke: 0.4pt + hair)
      v(2.2mm, weak: true)
      grid(columns: (1fr, auto), label[Borderless Publishing #h(1.2em) Brand guidelines], label(str(n)))
    }
  },
)

// The heading of a page: its number, its title, and a short introduction.
#let opening(number, title, intro) = block(width: 100%, below: 8mm, {
  label(number, fill: gold, size: 8.5pt)
  v(5mm, weak: true)
  text(size: 30pt, fill: navy, title)
  v(5.5mm, weak: true)
  block(width: col(10), text(size: 12.5pt, intro))
})

// The gap between two parts of a page: at least 7 mm, and a share of whatever height is left over.
#let gap = {
  v(7mm)
  v(1fr)
}

// A smaller heading inside a page.
#let minor(body) = block(above: 0mm, below: 3.5mm, {
  label(body, fill: navy, size: 7.5pt)
  v(1.6mm, weak: true)
  line(length: 100%, stroke: 0.4pt + hair)
})

// A coloured area with something centred in it.
#let panel(w, h, fill: paper, stroke: none, body) = box(width: w, height: h, fill: fill, stroke: stroke, align(center + horizon, body))

// The words under a panel: a name in capitals, then one or two plain lines.
#let caption(w, title, ..lines) = box(width: w, {
  set par(leading: 0.48em, spacing: 0.48em)
  label(title, fill: navy)
  for l in lines.pos() {
    parbreak()
    note(l)
  }
})

// A panel with its caption underneath.
#let shown(w, h, title, ..lines, fill: paper, stroke: none, body) = stack(dir: ttb, spacing: 2.6mm,
  panel(w, h, fill: fill, stroke: stroke, body),
  caption(w, title, ..lines),
)

// A logo made to an exact total width (the drawing functions take the height of the mark or a nominal width).
#let to-width(draw, width) = context {
  let probe = measure(draw(100pt)).width
  draw(100pt * (width / probe))
}

// Measurement lines.
#let hdim(w, body, above: false) = box(width: w, height: 5.2mm, {
  let y = if above { 4.2mm } else { 1mm }
  place(top + left, dy: y, line(length: w, stroke: 0.45pt + guide))
  place(top + left, dy: y - 1mm, line(angle: 90deg, length: 2mm, stroke: 0.45pt + guide))
  place(top + left, dx: w, dy: y - 1mm, line(angle: 90deg, length: 2mm, stroke: 0.45pt + guide))
  place(if above { top + center } else { bottom + center }, note(body, fill: guide, size: 6.5pt))
})
#let vdim(h, body, flip: false, colour: guide) = box(width: 2mm, height: h, {
  place(top + center, line(angle: 90deg, length: h, stroke: 0.45pt + colour))
  place(top + center, line(length: 2mm, stroke: 0.45pt + colour))
  place(bottom + center, line(length: 2mm, stroke: 0.45pt + colour))
  if flip {
    place(horizon + right, dx: -3mm, box(width: 30mm, align(right, note(body, fill: colour, size: 6.5pt))))
  } else {
    place(horizon + left, dx: 3mm, box(width: 30mm, note(body, fill: colour, size: 6.5pt)))
  }
})

// ---------------------------------------------------------------------------------------------
// 1. Cover
// ---------------------------------------------------------------------------------------------
#let dim-paper = color.mix((paper, 68%), (navy, 32%))
#page(margin: 0mm, fill: navy, footer: none, {
  place(top + left, dx: 20mm, dy: 20mm, label(fill: dim-paper, size: 8pt)[Brand guidelines])
  place(top + right, dx: -20mm, dy: 20mm, label(fill: dim-paper, size: 8pt, datetime.today().display("[month repr:long] [year]")))
  place(center + horizon, dy: -16mm, box(stacked(96mm, ink: paper, page: paper, lines: gold, accent: gold)))
  place(bottom + left, dx: 20mm, dy: -22mm, box(width: W, {
    line(length: 100%, stroke: 0.5pt + gold)
    v(7mm, weak: true)
    grid(columns: (1fr, auto), align: (left + bottom, right + bottom),
      stack(dir: ttb, spacing: 4.5mm,
        text(size: 27pt, fill: paper, "Brand guidelines"),
        text(size: 12.5pt, fill: dim-paper, "For cover designers, printers, web designers and everyone who makes something that carries our name."),
      ),
      if tagline != "" { text(size: 13pt, style: "italic", fill: paper, tagline) },
    )
  }))
})

// ---------------------------------------------------------------------------------------------
// 2. The idea
// ---------------------------------------------------------------------------------------------
#opening("01", "The idea")[
  An open book. The left page is solid; the right page has no edge, only its lines of text, which run on past where the page would end. Words that cross borders.
]

#let construction(s) = {
  let u = s / 100
  let dot(x, y) = place(top + left, dx: x * u - 0.9mm, dy: y * u - 0.9mm, circle(radius: 0.9mm, fill: white, stroke: 0.6pt + guide))
  box(width: s + 7mm, height: s + 6mm, {
    // The numbers along the top and down the left side.
    for i in range(0, 11) {
      place(top + left, dx: 7mm + i * 10 * u - 5mm, box(width: 10mm, align(center, note(str(i * 10), size: 6pt))))
      place(top + left, dy: 6mm + i * 10 * u - 1.2mm, box(width: 5mm, align(right, note(str(i * 10), size: 6pt))))
    }
    place(top + left, dx: 7mm, dy: 6mm, box(width: s, height: s, fill: white, {
      for i in range(0, 11) {
        place(top + left, dx: i * 10 * u, line(angle: 90deg, length: s, stroke: 0.4pt + hair))
        place(top + left, dy: i * 10 * u, line(length: s, stroke: 0.4pt + hair))
      }
      place(top + left, mark(s))
      // Where the left page ends and the lines begin.
      for x in (46, 54) {
        place(top + left, dx: x * u, line(angle: 90deg, length: s, stroke: (paint: guide, thickness: 0.5pt, dash: "dashed")))
      }
      // The points the drawing is made from.
      for (x, y) in ((46, 28), (3, 18), (3, 78), (46, 88)) { dot(x, y) }
      for (y, len) in ((32, 30), (46, 36), (60, 42), (74, 48)) {
        dot(54, y)
        dot(54 + len - 6, y - 10)
      }
    }))
  })
}

#grid(columns: (col(8), col(4)), column-gutter: gut,
  construction(col(8) - 7mm),
  box(width: col(4), height: col(8) - 1mm, {
    v(6mm)
    minor[How it is drawn]
    set text(size: 10.5pt)
    set par(spacing: 1.1em)
    [The mark sits in a square of 100 by 100 units.]
    parbreak()
    [*The left page* is solid. Its corners sit 3 and 46 units across. The top and bottom edges rise from the spine to the outer corner, as an open page does, and the spine edge bows a little towards the lines.]
    parbreak()
    [*The right page* is not drawn at all. Four lines of text begin 54 units across, 14 units apart. Each is 7 units thick with round ends, rises 10 units, and reaches 6 units further than the line above it.]
    parbreak()
    [*Nothing closes the right side.* The lines run on, and that is the whole idea.]
    v(1fr)
    note(size: 7.5pt)[Red points and dashed lines are construction marks only. Never redraw the mark from this page: use the files.]
  }),
)

#gap
#minor[The logo]
#grid(columns: (col(6), col(6)), column-gutter: gut,
  shown(col(6), 58mm, "The mark and the name", [The name is set in EB Garamond Medium capitals: BORDERLESS in navy, PUBLISHING smaller and widely spaced in gold.], horizontal(18mm)),
  shown(col(6), 58mm, "On navy", [The page and the name turn to paper; the lines stay gold. #if tagline != "" [The tagline, where there is room for it: #emph(tagline)]], fill: navy,
    horizontal(18mm, ink: paper, page: paper, lines: gold, accent: gold)),
)

// ---------------------------------------------------------------------------------------------
// 3. Logo versions
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("02", "Logo versions")[
  Five shapes, each in four colourings. Choose the shape for the space and the colouring for the background. Every version is in the folder `logo` as SVG, PNG and print PDF, under the file names shown here.
]

#grid(columns: (col(7), col(5)), column-gutter: gut,
  shown(col(7), 40mm, "Horizontal", [Letterhead, website header, email signature.], file[logo-horizontal], horizontal(16mm)),
  shown(col(5), 40mm, "Stacked", [Title pages, sell sheets, posters, square spaces.], file[logo-stacked], box(stacked(36mm))),
)
#v(5mm)
#grid(columns: (col(4),) * 3, column-gutter: gut,
  shown(col(4), 33mm, "Mark", [Book spines, avatars, small spaces.], file[mark], mark(21mm)),
  shown(col(4), 33mm, "Small-size mark", [The mark for very small sizes (see below).], file[mark-small], mark-small(21mm)),
  shown(col(4), 33mm, "Wordmark", [Where the mark is already shown nearby.], file[wordmark], box(wordmark(5.2mm))),
)
#gap
#minor[Colourings]
#grid(columns: (col(3),) * 4, column-gutter: gut,
  shown(col(3), 24mm, "Colour", [On white, paper and other light, calm backgrounds.], file[no ending to the name], horizontal(7.4mm)),
  shown(col(3), 24mm, "Reversed", [On navy or dark photographs: paper lettering, gold lines.], file[-reversed], fill: navy, horizontal(7.4mm, ink: paper, page: paper, lines: gold, accent: gold)),
  shown(col(3), 24mm, "White", [On a dark or coloured background where gold would not show.], file[-white], fill: rgb("#2f6f6a"), horizontal(7.4mm, ink: white, page: white, lines: white, accent: white)),
  shown(col(3), 24mm, "Black", [One colour printing: inside books, black and white spines, newspapers.], file[-black], fill: white, stroke: 0.4pt + hair, horizontal(7.4mm, ink: black, page: black, lines: black, accent: black)),
)
#gap
#box(width: 100%, fill: paper, inset: (x: 6mm, y: 5mm), grid(columns: (1fr, auto), column-gutter: 8mm, align: horizon,
  {
    label(fill: navy, size: 7.5pt)[When to switch to the small-size mark]
    v(2.4mm, weak: true)
    set text(size: 10.5pt)
    [Use the small-size mark wherever the mark is *under 24 px high on screen* or *under 7 mm high in print*: browser tab icons, narrow book spines, the corner of a small advertisement. Its three heavier lines stay apart where four would close up. From 24~px or 7~mm upwards, use the standard mark.]
  },
  grid(columns: 2, column-gutter: 7mm, row-gutter: 2mm, align: center + bottom,
    mark(4.5mm), mark-small(4.5mm),
    note(size: 6.5pt)[Mark\ at 4.5 mm], note(size: 6.5pt)[Small-size mark\ at 4.5 mm],
  ),
))

// ---------------------------------------------------------------------------------------------
// 4. Clear space and smallest sizes
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("03", "Clear space and smallest sizes")[
  The logo needs room around it and enough size to stay sharp. Both rules apply to every version.
]

// A logo with its clear space drawn around it. `x` is half the height of the mark.
#let cleared(logo, x) = context {
  let m = measure(logo)
  box(width: m.width + 2 * x, height: m.height + 2 * x, {
    place(top + left, rect(width: 100%, height: 100%, stroke: (paint: guide, thickness: 0.5pt, dash: "dashed")))
    for (ax, ay) in ((0, 0), (1, 0), (0, 1), (1, 1)) {
      place(top + left, dx: ax * (m.width + x), dy: ay * (m.height + x), box(width: x, height: x, fill: color.mix((gold, 28%), (paper, 72%)), align(center + horizon, note(fill: guide, size: 7pt)[x])))
    }
    place(top + left, dx: x, dy: x, rect(width: m.width, height: m.height, stroke: 0.4pt + hair))
    place(top + left, dx: x, dy: x, logo)
  })
}

#minor[Clear space]
#grid(columns: (col(8), col(4)), column-gutter: gut,
  panel(col(8), 66mm, fill: white, stroke: 0.4pt + hair, cleared(horizontal(20mm), 10mm)),
  panel(col(4), 66mm, fill: white, stroke: 0.4pt + hair, cleared(box(stacked(27mm)), 27mm * 0.21)),
)
#v(3mm)
#grid(columns: (col(8), col(4)), column-gutter: gut,
  text(size: 10.5pt)[Keep a space around the logo of at least *half the height of the mark* on every side, marked x here. Nothing else goes inside it: no text, no other logo, no edge of the page or the picture.],
  note[The same rule for the stacked logo, the mark alone and the wordmark (for the wordmark, x is the height of the letters of BORDERLESS).],
)

#gap
#minor[Smallest sizes]
// The mark with its square dotted around it: sizes of the mark are the height of this square.
#let squared(s, body) = box(width: s, height: s, {
  place(top + left, rect(width: s, height: s, stroke: (paint: guide, thickness: 0.3pt, dash: "densely-dotted")))
  place(top + left, body)
})
#let smallest(w, title, print, screen, body) = stack(dir: ttb, spacing: 2.6mm,
  box(width: w, height: 34mm, fill: paper, align(center + horizon, body)),
  box(width: w, {
    set par(leading: 0.48em, spacing: 0.48em)
    label(title, fill: navy)
    parbreak()
    note[Print: #print]
    parbreak()
    note[Screen: #screen]
  }),
)
#grid(columns: (col(3),) * 4, column-gutter: gut,
  smallest(col(3), "Horizontal", [30 mm wide], [180 px wide],
    stack(dir: ttb, spacing: 1.4mm, to-width(h => horizontal(h), 30mm), hdim(30mm)[30 mm])),
  smallest(col(3), "Stacked", [20 mm wide], [120 px wide],
    stack(dir: ttb, spacing: 1.4mm, to-width(w => box(stacked(w)), 20mm), hdim(20mm)[20 mm])),
  smallest(col(3), "Mark", [7 mm high], [24 px high],
    stack(dir: ltr, spacing: 1.5mm, squared(7mm, mark(7mm)), vdim(7mm)[7 mm])),
  smallest(col(3), "Small-size mark", [4 mm to under 7 mm high], [12 px to under 24 px high],
    stack(dir: ltr, spacing: 1.5mm, squared(4mm, mark-small(4mm)), vdim(4mm)[4 mm])),
)
#v(4mm)
#note[The logos in this row are at their smallest print size when the page is printed at 100 per cent. The height of the mark is always the height of its square (dotted), which is also the height of the mark files; the drawing itself fills about 0.7 of it. Below 4 mm or 12 px, leave the mark out and set the name in words.]

#gap
#box(width: 100%, fill: paper, inset: (x: 6mm, y: 5mm), {
  label(fill: navy, size: 7.5pt)[On a photograph or a colour]
  v(2.4mm, weak: true)
  set text(size: 10.5pt)
  [Place the logo on a calm, even part of the picture. Use the colour logo on light areas, the reversed logo on navy and dark areas, and the white logo where gold would be lost. If no part of the picture is calm, put the logo on a plain band of navy or paper instead.]
})

// ---------------------------------------------------------------------------------------------
// 5. Colours
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("04", "Colours")[
  Three brand colours and a near black for text. Navy carries the name, gold is the accent, paper is the ground they sit on.
]

#let swatch(w, h, colour, name, hex, rgb-values, cmyk-values, use, on: paper, stroke: none) = box(width: w, height: h, fill: colour, stroke: stroke, inset: 5mm, {
  place(top + left, text(size: 17pt, fill: on, name))
  place(bottom + left, box(width: 100%, {
    set par(leading: 0.5em, spacing: 0.5em)
    grid(columns: (11mm, 1fr), row-gutter: 1.5mm,
      label(fill: on, size: 6.5pt)[Hex], note(fill: on, hex),
      label(fill: on, size: 6.5pt)[RGB], note(fill: on, rgb-values),
      label(fill: on, size: 6.5pt)[CMYK], note(fill: on, cmyk-values),
    )
    v(2.5mm, weak: true)
    note(fill: on, size: 7.5pt, use)
  }))
})

#grid(columns: (col(7), col(5)), column-gutter: gut, row-gutter: gut,
  swatch(col(7), 66mm, navy, "Delta navy", "#14213D", "20, 33, 61", "100, 82, 35, 45", "The left page of the mark, the name, backgrounds."),
  swatch(col(5), 66mm, gold, "River gold", "#C8963E", "200, 150, 62", "18, 40, 85, 5", "The lines of the mark, PUBLISHING, rules and accents.", on: navy),
  swatch(col(7), 52mm, paper, "Paper", "#F7F3EA", "247, 243, 234", "2, 3, 8, 0", "Backgrounds, and the lettering of the reversed logo.", on: navy, stroke: 0.4pt + hair),
  swatch(col(5), 52mm, ink, "Ink", "#1B1B1B", "27, 27, 27", "0, 0, 0, 100", "Body text. In print, text is black ink only.", on: white),
)

#gap
#minor[Colours together]
#let pair(fill, stroke, body, title, line) = stack(dir: ttb, spacing: 2.6mm,
  box(width: col(3), height: 22mm, fill: fill, stroke: stroke, align(center + horizon, body)),
  caption(col(3), title, line),
)
#grid(columns: (col(3),) * 4, column-gutter: gut,
  pair(paper, none, text(size: 15pt, fill: navy, "Navy on paper"), "Yes", [Headings, the name, text on covers and cards.]),
  pair(navy, none, text(size: 15pt, fill: paper, "Paper on navy"), "Yes", [The reversed logo, banners, the front of the card.]),
  pair(navy, none, text(size: 15pt, fill: gold, "Gold on navy"), "Yes, for accents", [Short lines, rules and the lines of the mark.]),
  pair(white, 0.4pt + hair, box(width: col(3) - 10mm, text(size: 8.5pt, fill: gold, "Gold for small text on a light background")), "No", [Too pale to read on white or paper. Only a short label in spaced capitals may be gold there.]),
)

#gap
#box(width: 100%, fill: paper, inset: (x: 6mm, y: 5mm), {
  label(fill: navy, size: 7.5pt)[For printers]
  v(2.4mm, weak: true)
  set text(size: 10.5pt)
  [The CMYK values are close equivalents for coated paper, and the files in `logo/pdf-print` and the print files in `stationery` already use them. Presses and papers vary: ask for a printed proof before a large print run, and match the proof to the screen colour by eye. Black versions of the logo print in black ink only (0, 0, 0, 100).]
})

// ---------------------------------------------------------------------------------------------
// 6. Typography
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("05", "Typography")[
  One typeface family for everything printed, and a plain sans serif for small labels and screens. Both are free to use and come with Borderless Studio.
]

#let specimen(face, title, use, styles) = grid(columns: (col(3), col(9)), column-gutter: gut,
  box(width: col(3), height: 46mm, fill: paper, align(center + horizon, text(font: face, size: 66pt, fill: navy, "Aa"))),
  box(width: col(9), height: 46mm, {
    block(below: 3.4mm, text(font: face, size: 21pt, fill: navy, title))
    block(width: col(8), text(size: 10.5pt, use))
    v(1fr)
    block(below: 2.8mm, text(font: face, size: 12.5pt, tracking: 0.03em, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"))
    block(below: 3.6mm, text(font: face, size: 12.5pt, "abcdefghijklmnopqrstuvwxyz 0123456789"))
    block(styles.join(h(5mm)))
  }),
)

#specimen(serif, "EB Garamond",
  [Everything printed: the lettering of the logo, books, letters, sell sheets and cards. Free under the SIL Open Font Licence.],
  (text(size: 11pt, "Regular"), text(size: 11pt, style: "italic", "Italic"), text(size: 11pt, weight: "medium", "Medium"),
    text(size: 11pt, weight: "semibold", "SemiBold"), text(size: 11pt, weight: "bold", "Bold")),
)
#v(6mm)
#specimen(sans, "Source Sans 3",
  [Where a plain sans serif is needed: website menus, forms, captions and small labels. Free under the SIL Open Font Licence.],
  (text(font: sans, size: 10pt, "Regular"), text(font: sans, size: 10pt, style: "italic", "Italic"),
    text(font: sans, size: 10pt, weight: "semibold", "Semibold"), text(font: sans, size: 10pt, weight: "bold", "Bold")),
)

#gap
#minor[The lettering of the logo]
#grid(columns: (col(7), col(5)), column-gutter: gut,
  panel(col(7), 46mm, box(wordmark(9.2mm))),
  box(width: col(5), height: 46mm, align(horizon, {
    set text(size: 10.5pt)
    set par(spacing: 1em)
    [*BORDERLESS*: EB Garamond Medium, capitals, navy, the letters spaced by 0.11 of the type size.]
    parbreak()
    [*PUBLISHING*: the same face at 46 per cent of the size, gold, the letters spaced by 0.62 of its size, centred under the name.]
    parbreak()
    [Never set the name in another typeface in place of the wordmark.]
  })),
)

#gap
#grid(columns: (col(7), col(5)), column-gutter: gut,
  box(width: col(7), {
    minor[Tagline]
    if tagline != "" {
      block(below: 3.6mm, text(size: 22pt, style: "italic", fill: navy, tagline))
      text(size: 10.5pt)[EB Garamond Italic. Use it under the logo on banners and cards.]
    } else {
      text(size: 10.5pt)[No tagline is set at present. When there is one, set it in EB Garamond Italic under the logo on banners and cards.]
    }
  }),
  box(width: col(5), {
    minor[Bangla]
    block(below: 3.6mm, text(font: "Noto Serif Bengali", size: 17pt, fill: navy, "বাংলা বই"))
    text(size: 10.5pt)[Noto Serif Bengali (shown here) or Tiro Bangla.]
  }),
)

// ---------------------------------------------------------------------------------------------
// 7. On a book
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("06", "On a book")[
  Borderless Studio places the mark on every book by itself. A designer who makes a cover in another program should match these sizes and positions.
]

// A page of 5.5 by 8.5 inches drawn one column wide, for the title page and the back cover.
#let k = col(4) / 139.7mm
#let ph = 215.9mm * k
#let guide-light = rgb("#f3a08f")

// The mark cut to its visible drawing, so that it is placed by what the eye sees, as the program
// places it on a spine. In its square of 100 units the drawing runs from 3 to 99.5 across (100.5
// for the small-size mark) and from 17.44 to 88.85 down.
#let ink-only(size, small: false, page: navy, lines: gold) = {
  let u = size / 100
  let right = if small { 100.5 } else { 99.5 }
  box(width: (right - 3) * u, height: (88.854 - 17.4375) * u,
    place(top + left, dx: -3 * u, dy: -17.4375 * u,
      if small { mark-small(size, page: page, lines: lines) } else { mark(size, page: page, lines: lines) }))
}

// The foot of a spine at real size, `w` wide. `logo` is none, or (size, small, turned): what the
// program draws for that width with KDP's margin of 1.6 mm (0.0625 in) on each side of the spine.
#let spine(w, logo) = box(width: w, height: 60mm, {
  place(top + left, rect(width: w, height: 60mm, fill: gradient.linear(paper, navy, navy, navy, angle: 90deg), stroke: none))
  place(top + center, dy: 15mm, rotate(90deg, reflow: true, text(size: calc.min(w.mm() * 1.1, 8.5) * 1pt, tracking: 0.1em, fill: paper, "AUTHOR")))
  if logo != none {
    let (size, small, turned) = logo
    let art = ink-only(size, small: small, page: paper, lines: gold)
    // The lowest point of the drawing 0.4 in above the foot of the spine.
    place(bottom + center, dy: -10.16mm, if turned { rotate(90deg, reflow: true, art) } else { art })
  }
})

#grid(columns: (col(4),) * 3, column-gutter: gut, row-gutter: 2.6mm,
  // Spines. 13 mm: usable 9.8 mm, upright, 0.85 x 9.8 = 8.35 mm, the standard mark.
  // 8.5 mm: usable 5.3 mm, turned with the text, 0.8 x 5.3 = 4.26 mm, the small-size mark. 5 mm: none.
  box(width: col(4), height: ph, fill: paper, {
    place(bottom + center, dy: -6mm, dx: -3mm, grid(columns: 4, column-gutter: (1.2mm, 6mm, 6mm), row-gutter: 1.8mm, align: bottom + center,
      box(width: 11mm, height: 60mm, place(bottom + right, vdim(10.16mm, flip: true)[10 mm])),
      spine(13mm, (8.351mm, false, false)), spine(8.5mm, (4.26mm, true, true)), spine(5mm, none),
      [], note(size: 6.5pt)[13 mm\ upright], note(size: 6.5pt)[8.5 mm\ turned], note(size: 6.5pt)[5 mm\ none],
    ))
  }),
  // Title page
  box(width: col(4), height: ph, fill: white, stroke: 0.4pt + hair, {
    place(top + center, dy: 17mm, stack(dir: ttb, spacing: 3mm,
      align(center, text(size: 15pt, fill: ink, "The Title")),
      align(center, text(size: 7.5pt, style: "italic", fill: ink, "A novel")),
      v(5mm),
      align(center, text(size: 8pt, tracking: 0.08em, fill: ink, "AUTHOR NAME")),
    ))
    place(bottom + center, dy: -8mm, stack(dir: ttb, spacing: 1.8mm,
      align(center, mark(12.7mm * k, page: black, lines: black)),
      align(center, text(size: 4.6pt, tracking: 0.1em, fill: ink, "BORDERLESS PUBLISHING")),
    ))
    place(bottom + center, dy: -11.4mm, dx: 5.2mm, vdim(12.7mm * k)[13 mm])
  }),
  // Back cover
  box(width: col(4), height: ph, fill: navy, {
    // The blurb, as lines.
    for i in range(0, 9) {
      place(top + left, dx: 6mm, dy: 11mm + i * 3.3mm, rect(width: if i == 8 { 20mm } else { col(4) - 12mm }, height: 1mm, fill: color.mix((paper, 42%), (navy, 58%)), stroke: none))
    }
    // The barcode, in its white box.
    place(bottom + right, dx: -4.5mm, dy: -4.5mm, box(width: 50.8mm * k, height: 30.5mm * k, fill: white, inset: 1.2mm, {
      for i in range(0, 21) {
        place(top + left, dx: i * 0.8mm, rect(width: if calc.rem(i, 3) == 0 { 0.5mm } else { 0.25mm }, height: 100%, fill: black, stroke: none))
      }
    }))
    // The mark beside the name of the imprint, on the side away from the barcode.
    place(bottom + left, dx: 8.5mm, dy: -6mm, stack(dir: ltr, spacing: 1.5mm,
      mark(8.13mm * k, page: paper, lines: gold),
      box(height: 8.13mm * k, align(horizon, text(size: 4.4pt, fill: paper, "Borderless Publishing"))),
    ))
    place(bottom + left, dx: 5mm, dy: -6mm, vdim(8.13mm * k, colour: guide-light)[])
    place(bottom + left, dx: 4mm, dy: -10.8mm, note(fill: guide-light, size: 6.5pt)[8 mm])
  }),
  caption(col(4), "Spine, shown at real size", [Spines of 13, 8.5 and 5 mm: the mark upright, turned with the spine text, and left off. Its lowest point is 10 mm (0.4 in) above the foot.]),
  caption(col(4), "Title page", [`mark-black`, 13 mm (0.5 in) high, centred above the imprint name at the foot. Or `logo-stacked-black`, 22 to 28 mm wide, in the same place.]),
  caption(col(4), "Back cover", [`mark`, or `mark-reversed` on a dark cover, 8 mm (0.32 in) high, beside the imprint name, away from the barcode and never inside its white box.]),
)

#v(5mm)
#v(1fr)
#minor[Which version of the mark]
#let chip(fill, stroke, title, name, body) = grid(columns: (col(1) + 1mm, 1fr), column-gutter: 3mm, align: horizon,
  box(width: col(1) + 1mm, height: col(1) + 1mm, fill: fill, stroke: stroke, align(center + horizon, body)),
  {
    set par(leading: 0.48em, spacing: 0.48em)
    label(title, fill: navy)
    parbreak()
    file(name)
  },
)
#grid(columns: (col(3),) * 4, column-gutter: gut,
  chip(paper, none, "Light cover", "mark", mark(8mm)),
  chip(navy, none, "Dark cover", "mark-reversed", mark(8mm, page: paper, lines: gold)),
  chip(white, 0.4pt + hair, "One colour, light", "mark-black", mark(8mm, page: black, lines: black)),
  chip(rgb("#2b2b2b"), none, "One colour, dark", "mark-white", mark(8mm, page: white, lines: white)),
)

#v(5mm)
#v(1fr)
#minor[In Borderless Studio]
#set table(stroke: (x, y) => (bottom: 0.4pt + hair), inset: (left: 0mm, right: 5mm, y: 2.2mm))
#{
  set table(inset: (left: 0mm, right: 5mm, y: 1.9mm))
  set text(size: 9.5pt)
  set par(leading: 0.5em)
  table(columns: (col(2) + gut, col(6) + gut, col(4)), column-gutter: 0mm,
    table.header(label[Where], label[What the program places], label[Where to switch it off]),
    [Title page], [The mark, 13 mm (0.5 in), in the colour of the text, above the imprint name; only in empty space, so the page count never changes.], [Book screen, Details: "On the title page"],
    [Spine], [Usable width (the spine less the printer's margins) from 7.6 mm (0.3 in): upright, 0.85 of it, at most 9 mm (0.36 in). From 5 mm (0.2 in): turned with the spine text, 0.8 of it. Narrower, or no spine text allowed: none. The spine text stops 4 mm (0.15 in) short of it.], [Cover screen: "Publisher logo on the spine"],
    [Back cover], [The mark, 8 mm (0.32 in), at the foot beside the imprint name and website, 3 mm (0.125 in) or more from the barcode area.], [Cover screen: "Publisher logo on the back cover"],
    [Ebook], [The mark in colour on white, above the imprint name on the title page.], [Book screen, Details: "In the ebook"],
  )
}
#v(2.5mm)
#note[Sizes are the height of the mark's square (page 4); under 7 mm (0.28 in) the program uses the small-size mark. On a cover the mark takes the colour of the cover text, and its lines the accent colour where that stands out clearly. "Publisher logo" (Book screen, Details) chooses each book's logo: Automatic (the mark when the imprint is Borderless Publishing), Borderless Publishing mark, My own picture or No logo.]

// ---------------------------------------------------------------------------------------------
// 8. Stationery, social media and website icons
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("07", "Stationery and social media")[
  Ready made files, shown as they are. The print files carry the ink colours#if trim-box [, a trim box] and 3~mm of bleed; the pictures are sized for each platform.
]

#let st = "../stationery/"
#let so = "../social/"
#let web = "../logo/web/"
#let named(w, name, line, body) = stack(dir: ttb, spacing: 2.4mm, body, box(width: w, {
  set par(leading: 0.48em, spacing: 0.48em)
  file(name)
  parbreak()
  note(size: 7.5pt, line)
}))

// One row, every group the same height: letterhead, slip and signature, bookmark, business card.
#let H = 46mm
#let inner = 2mm
#let lh-w = H * 210 / 297
#let bm-w = H * 56 / 186
#let card-w = (H - inner) / 2 * 96 / 61
#let slip-w = W - 3 * gut - lh-w - 2 * bm-w - inner - card-w
#let slip-h = slip-w * 105 / 216

#minor[Stationery (folder stationery)]
#grid(columns: (lh-w, slip-w, 2 * bm-w + inner, card-w), column-gutter: gut, align: top,
  named(lh-w, "letterhead-a4.pdf", [A4, no bleed],
    box(stroke: 0.4pt + hair, image(st + "letterhead-a4-preview.png", width: lh-w, height: H))),
  named(slip-w, "compliments-slip-print.pdf", [210 by 99 mm. Under it: `email-signature.html`],
    stack(dir: ttb, spacing: inner,
      box(stroke: 0.4pt + hair, image(st + "compliments-slip-preview.png", width: slip-w, height: slip-h)),
      box(width: slip-w, height: H - inner - slip-h, stroke: 0.4pt + hair, inset: 1mm, image(st + "email-signature-preview.png", width: 100%, height: 100%, fit: "contain")),
    )),
  named(2 * bm-w + inner, "bookmark-print.pdf", [50 by 180 mm],
    stack(dir: ltr, spacing: inner, image(st + "bookmark-preview-1.png", height: H), image(st + "bookmark-preview-2.png", height: H))),
  named(card-w, "business-card-print.pdf", [90 by 55 mm],
    stack(dir: ttb, spacing: inner, image(st + "business-card-preview-1.png", width: card-w), image(st + "business-card-preview-2.png", width: card-w))),
)

#gap
#minor[Social media (folder social)]
// Two rows, each filled from edge to edge: the widths follow the shape of each picture.
#let row(height-of, ..pictures) = {
  let shapes = pictures.pos()
  let total = shapes.map(p => p.at(1)).sum()
  let h = (W - gut * (shapes.len() - 1)) / total
  grid(columns: shapes.map(p => h * p.at(1)), column-gutter: gut, align: top,
    ..shapes.map(p => named(h * p.at(1), p.at(0), p.at(2), image(so + p.at(0) + ".png", width: h * p.at(1)))))
}
#row(none,
  ("avatar-1080", 1.0, [Profile picture]),
  ("instagram-square-1080", 1.0, [Instagram post]),
  ("link-preview-1200x630", 1200 / 630, [The picture shown when a link is shared]),
  ("facebook-cover-1640x624", 1640 / 624, [Facebook cover]),
)
#v(4mm)
#row(none,
  ("banner-1500x500", 3.0, [Header for X and similar profiles]),
  ("linkedin-banner-1584x396", 4.0, [LinkedIn banner]),
)

#gap
#minor[Website icons (folder logo/web)]
#grid(columns: (auto, 1fr), column-gutter: 8mm, align: horizon,
  stack(dir: ltr, spacing: 4.5mm,
    align(bottom, image(web + "favicon.svg", width: 12pt)),
    align(bottom, image(web + "favicon.svg", width: 24pt)),
    align(bottom, image(web + "apple-touch-icon.png", width: 17mm)),
    align(bottom, image(web + "icon-512.png", width: 17mm)),
    align(bottom, box(width: 17mm, height: 17mm, {
      place(top + left, image(web + "icon-maskable-512.png", width: 17mm))
      place(center + horizon, circle(radius: 17mm * 0.4, stroke: (paint: paper, thickness: 0.5pt, dash: "dashed")))
    })),
  ),
  note[From the left: the browser tab icon at 16 and 32 px, which uses the small-size mark; the icon for iPhone and iPad; the icon for Android; and the maskable icon with the circle that Android may cut it down to. `logo/web/README.md` lists every file and gives the lines to paste into a web page.],
)

// ---------------------------------------------------------------------------------------------
// 9. Please do not
// ---------------------------------------------------------------------------------------------
#pagebreak()
#opening("08", "Please do not")[
  The logo was chosen as it is drawn. These are the changes people make most often, each with good intentions, and each one weakens it.
]

#let no-h = 44mm
#let struck(fill: paper, body) = box(width: col(4), height: no-h, fill: fill, clip: true, {
  place(center + horizon, body)
  place(top + left, line(start: (0mm, no-h), end: (col(4), 0mm), stroke: 1.1pt + guide))
})
#let shade = rgb("#a9a9a9")
#let busy = box(width: col(4), height: no-h, fill: rgb("#9fc3d6"), clip: true, {
  let shapes = ((6, 5, 16, "#c0563f"), (30, 23, 20, "#3f8f6b"), (46, 3, 13, "#e0b04a"), (14, 28, 12, "#3d6fb0"),
    (40, 31, 9, "#7a4a8f"), (-4, 21, 14, "#e58a4f"), (24, -4, 12, "#2d2d2d"), (52, 19, 10, "#c0563f"))
  for (x, y, d, c) in shapes {
    place(top + left, dx: x * 1mm, dy: y * 1mm, circle(radius: d * 0.5mm, fill: rgb(c)))
  }
  for i in range(0, 14) {
    place(top + left, dx: i * 5mm - 6mm, line(start: (0mm, no-h), end: (12mm, 0mm), stroke: 0.8pt + white))
  }
  place(center + horizon, horizontal(11mm))
})

#grid(columns: (col(4),) * 3, column-gutter: gut, row-gutter: 2.6mm,
  struck(scale(x: 138%, y: 70%, horizontal(8.6mm))),
  struck(horizontal(11mm, ink: rgb("#7a2d6e"), page: rgb("#2a9d8f"), lines: rgb("#e4572e"), accent: rgb("#2a9d8f"))),
  struck(rotate(-14deg, horizontal(11mm))),
  caption(col(4), "Stretch or squash it", [Always scale the width and the height together.]),
  caption(col(4), "Change the colours", [Only navy and gold, or the black, white and reversed versions provided.]),
  caption(col(4), "Rotate or tilt it", [The logo always sits level.]),
)
#v(6mm)
#grid(columns: (col(4),) * 3, column-gutter: gut, row-gutter: 2.6mm,
  struck({
    place(center + horizon, dx: 0.8mm, dy: 0.8mm, horizontal(11mm, ink: shade, page: shade, lines: shade, accent: shade))
    place(center + horizon, horizontal(11mm))
  }),
  struck(busy),
  struck(stack(dir: ltr, spacing: 3.2mm, align(horizon, box(wordmark(3.6mm))), mark(13mm))),
  caption(col(4), "Add a shadow or an outline", [No shadows, glows, outlines or other effects.]),
  caption(col(4), "Put it on a busy background", [Use the white logo on a dark, calm area, or a plain band of navy or paper.]),
  caption(col(4), "Rearrange it", [Do not move the mark, reset the name in another typeface or change the spacing.]),
)

#gap
#minor[Use the files]
#text(size: 10.5pt)[Never recreate the logo by hand, and never trace it from a picture. Everything is in the folder `01-brand` of the business kit:]
#v(1mm)
#table(columns: (col(2) + gut, col(5) + gut, col(5)), column-gutter: 0mm,
  table.header(label[Folder], label[What is in it], label[Use it for]),
  file[logo/svg], [Vector files, screen colours], [Websites, apps, anything on a screen],
  file[logo/png], [Transparent pictures, 600 dots per inch], [Word and slide documents, social media],
  file[logo/pdf-print], [Vector files, ink colours (CMYK)], [Printers and cover designers],
  file[logo/web], [Browser tab and phone icons], [The website],
  file[stationery, social], [Ready made stationery and banners], [Printing, email, social media profiles],
)
#v(3mm)
#note[
  All of these are made from one drawing, `source/logo-lib.typ`, by `source/make-brand.py`. To change a detail such as the email address or the website, or to switch the trim box of the print files on or off, edit `source/brand-details.json` and run the script again.
  #let site = detail("website").trim(regex("^https?://"), at: start).trim("/", at: end)
  #let reach = (detail("email"), site).filter(t => t != "")
  #if reach.len() > 0 [#linebreak() Questions about the brand: #reach.map(t => box(t)).join(", ").]
]
