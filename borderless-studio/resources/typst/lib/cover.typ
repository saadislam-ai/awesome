// Borderless Studio: cover layout.
//
// A cover is one page holding back cover, spine and front cover (and the two
// flaps of a dust jacket). Everything arrives as data in cover.json: sizes in
// inches from the top left corner of the file, colours as ink percentages
// (print) or screen values (ebook cover and previews), and the texts.
//
// The reading direction (spec.dir) is decided by the app. For a book read
// from right to left the panels arrive mirrored (front cover on the left of
// the spine); this file only puts things on the side the data says, and
// never mirrors lettering, the barcode or the logo.
//
// Nothing here uses transparency, so the print file can become PDF/X-1a.

#import "brand.typ": brand-mark
#import "signs.typ": typed-signs

#let col(spec, v) = if spec.mode == "cmyk" {
  cmyk(v.at(0) * 1%, v.at(1) * 1%, v.at(2) * 1%, v.at(3) * 1%)
} else {
  rgb(int(v.at(0)), int(v.at(1)), int(v.at(2)))
}
#let black(spec) = if spec.mode == "cmyk" { cmyk(0%, 0%, 0%, 100%) } else { rgb(0, 0, 0) }
#let white(spec) = if spec.mode == "cmyk" { cmyk(0%, 0%, 0%, 0%) } else { rgb(255, 255, 255) }

// Place something with its top left corner at a position given in inches.
#let at(x, y, body) = place(top + left, dx: x * 1in, dy: y * 1in, body)
// Placed text is set flush left unless told otherwise. Text that follows the reading direction
// starts on this side: the left, or the right for a book read from right to left.
#let start-side(spec) = if spec.dir == "rtl" { right } else { left }
#let fill-rect(r, c) = at(r.x, r.y, rect(width: r.w * 1in, height: r.h * 1in, fill: c, stroke: none))
#let picture(r, path) = at(r.x, r.y, box(width: r.w * 1in, height: r.h * 1in, clip: true,
  image("/" + path, width: 100%, height: 100%, fit: "cover")))

// Inline formatting of the short texts on a cover.
#let inl(items) = {
  for n in items {
    if n.t == "text" { n.v }
    else if n.t == "em" { emph(inl(n.c)) }
    else if n.t == "strong" { strong(inl(n.c)) }
    else if n.t == "br" { linebreak() }
    else if n.at("c", default: none) != none { inl(n.c) }
  }
}
// The gap is measured from the last baseline to the next line's capitals, so it includes the normal line gap.
#let paragraphs(list, gap: 1.3em) = stack(dir: ttb, spacing: gap, ..list.map(p => block(width: 100%, inl(p))))

// The largest type size (between min and max) at which `make(size)` fits the box.
#let fit(width, height, max, min, make) = context {
  let size = max
  let n = 0
  while size > min and n < 80 {
    let m = measure(width: width, make(size))
    if m.height <= height and m.width <= width + 0.01pt { break }
    size = size * 0.96
    n += 1
  }
  make(size)
}

// The widest single word of a title must fit the line: titles are never hyphenated.
#let title-size(words, font, weight, width, max, min) = {
  let size = max
  let n = 0
  while size > min and n < 80 {
    let widest = calc.max(..words.map(w => measure(text(font: font, weight: weight, size: size, w)).width))
    if widest <= width { break }
    size = size * 0.96
    n += 1
  }
  size
}

// The top edge of a line of type: the font's own cap height, unless the font states one far below its
// real capitals. Special Elite states 0.35 em for capitals 0.69 em tall, which would set its lines on top
// of each other; its real height is measured instead, so the line spacing follows the face. Needs context.
#let line-top(font) = {
  let stated = measure(text(font: font, size: 100pt, top-edge: "cap-height", bottom-edge: "baseline", "H")).height
  let real = measure(text(font: font, size: 100pt, top-edge: "bounds", bottom-edge: "baseline", "H")).height
  if stated < real * 0.85 { real / 100pt * 1em } else { "cap-height" }
}

// Small capitals for a face that has none of its own: the lower case letters become smaller capitals,
// never smaller than 7 pt (the spine of a thin book is set close to that size).
#let scaled-caps(body) = {
  show regex("\p{Ll}+"): m => context text(size: calc.max(7pt, 0.8em.to-absolute()), upper(m))
  body
}

#let title-text(spec, s) = {
  let c = spec.fonts.titleCase
  if c == "upper" { text(tracking: 0.04em, upper(s)) }
  else if c == "small-caps" {
    if spec.fonts.at("titleSmallCaps", default: true) { text(tracking: 0.05em, smallcaps(s)) }
    else { text(tracking: 0.05em, scaled-caps(s)) }
  }
  else { s }
}

// ---- Front cover -------------------------------------------------------

#let front-title-block(spec, width, height, align-to, max-size) = {
  let f = spec.front
  let font = spec.fonts.title
  let weight = if spec.fonts.titleWeight == "bold" { "bold" } else { "regular" }
  let colour = col(spec, spec.colors.text)
  context {
    let cap = title-size(f.title.split(" "), font, weight, width, max-size, 14pt)
    fit(width, height, cap, 12pt, size => block(width: width, {
      set align(align-to)
      set par(leading: 0.28em, justify: false)
      set text(font: font, fill: colour, hyphenate: false, lang: spec.lang, top-edge: line-top(font))
      text(size: size, weight: weight, title-text(spec, f.title))
      if f.subtitle != "" {
        v(size * 0.42, weak: false)
        text(size: calc.max(9pt, size * 0.36), style: "italic", f.subtitle)
      }
    }))
  }
}

#let front-author(spec, width, size) = block(width: width, {
  set text(font: spec.fonts.title, fill: col(spec, spec.colors.text), size: size, hyphenate: false, tracking: 0.06em)
  upper(spec.front.author)
})

#let front-classic(spec) = {
  let p = spec.panels
  let s = p.safeFront
  let w = s.w * 1in
  let h = s.h * 1in
  let art = spec.art
  let top-art = art.front != none and art.frontMode == "top"
  if art.front != none {
    if top-art {
      // Picture in the upper part, running off the top and outer edges.
      let b = p.frontBleed
      picture((x: b.x, y: b.y, w: b.w, h: (s.y - b.y) + s.h * 0.52), art.front)
    } else {
      picture(p.frontBleed, art.front)
    }
  }
  let title-top = if top-art { 0.58 } else { 0.12 }
  let title-h = if top-art { 0.26 } else { 0.5 }
  at(s.x, s.y + s.h * title-top, box(width: w, height: h * title-h, {
    set align(center + (if top-art { top } else { horizon }))
    front-title-block(spec, w, h * title-h, center, w * 0.19)
  }))
  // A short rule between title and author.
  at(s.x + s.w * 0.4, s.y + s.h * 0.86, line(length: w * 0.2, stroke: 0.8pt + col(spec, spec.colors.accent)))
  at(s.x, s.y + s.h * 0.9, box(width: w, height: h * 0.1, align(center + horizon, front-author(spec, w, calc.max(10pt, w * 0.052)))))
  if spec.front.tagline != "" {
    at(s.x, s.y + s.h * 0.025, box(width: w, align(center, text(font: spec.fonts.title, style: "italic", size: calc.max(8.5pt, w * 0.036), fill: col(spec, spec.colors.text), spec.front.tagline))))
  }
}

#let front-band(spec) = {
  let p = spec.panels
  let s = p.safeFront
  let b = p.frontBleed
  let w = s.w * 1in
  if spec.art.front != none { picture(b, spec.art.front) }
  // The band runs from the spine fold to the outer edge of the file.
  let band-y = s.y + s.h * 0.56
  let band-h = s.h * 0.3
  let band = if spec.dir == "rtl" { (x: b.x, w: p.front.x + p.front.w - b.x) } else { (x: p.front.x, w: (b.x + b.w) - p.front.x) }
  fill-rect((x: band.x, y: band-y, w: band.w, h: band-h), col(spec, spec.colors.band))
  at(s.x, band-y, box(width: w, height: band-h * 1in, inset: (y: band-h * 0.1in), {
    set align(center + horizon)
    front-title-block(spec, w, band-h * 0.8in, center, w * 0.16)
  }))
  at(s.x, s.y + s.h * 0.9, box(width: w, height: s.h * 0.1in, align(center + horizon, front-author(spec, w, calc.max(10pt, w * 0.052)))))
  if spec.front.tagline != "" {
    at(s.x, s.y + s.h * 0.025, box(width: w, align(center, text(font: spec.fonts.title, style: "italic", size: calc.max(8.5pt, w * 0.036), fill: col(spec, spec.colors.text), spec.front.tagline))))
  }
}

#let front-minimal(spec) = {
  let p = spec.panels
  let s = p.safeFront
  let w = s.w * 1in
  let h = s.h * 1in
  if spec.art.front != none { picture(p.frontBleed, spec.art.front) }
  let inset-x = s.w * 0.06
  let tw = w * 0.88
  // Set to the side where a line starts: the left, or the right for a book read from right to left.
  let rtl = spec.dir == "rtl"
  at(s.x + inset-x, s.y + s.h * 0.1, box(width: tw, {
    set align(start-side(spec))
    set text(font: spec.fonts.title, fill: col(spec, spec.colors.accent), size: calc.max(10pt, w * 0.048), tracking: 0.08em, hyphenate: false)
    upper(spec.front.author)
  }))
  at(if rtl { s.x + s.w - inset-x - s.w * 0.14 } else { s.x + inset-x }, s.y + s.h * 0.22, line(length: w * 0.14, stroke: 1.2pt + col(spec, spec.colors.accent)))
  at(s.x + inset-x, s.y + s.h * 0.27, box(width: tw, height: h * 0.55, front-title-block(spec, tw, h * 0.55, start-side(spec), w * 0.22)))
  if spec.front.tagline != "" {
    at(s.x + inset-x, s.y + s.h * 0.92, box(width: tw, align(start-side(spec), text(font: spec.fonts.title, style: "italic", size: calc.max(8.5pt, w * 0.036), fill: col(spec, spec.colors.text), spec.front.tagline))))
  }
}

#let front(spec) = {
  if spec.layout == "band" { front-band(spec) }
  else if spec.layout == "minimal" { front-minimal(spec) }
  else { front-classic(spec) }
}

// ---- Publisher logo ------------------------------------------------------

// The publisher's logo at the place the app worked out (cover.json): the
// built-in mark, drawn in the colours of this cover, or the book's own
// picture, which is never recoloured. `l.box` is where the visible logo lies;
// a turned logo is rotated with the spine text, the same way (spec.spine.turn).
#let logo(spec, l) = {
  if l == none { return }
  // Before turning, the logo is as wide as its box is high.
  let w = (if l.turned { l.box.h } else { l.box.w }) * 1in
  let h = (if l.turned { l.box.w } else { l.box.h }) * 1in
  let body = if l.kind == "file" {
    image("/" + l.file, width: w, height: h, fit: "contain")
  } else {
    brand-mark(l.size * 1in, page: col(spec, l.page), lines: col(spec, l.lines), small: l.small)
  }
  at(l.box.x, l.box.y, if l.turned { rotate(spec.spine.turn * 1deg, reflow: true, body) } else { body })
}

// ---- Spine ---------------------------------------------------------------

#let spine(spec) = {
  let sp = spec.spine
  if not sp.textAllowed or spec.panels.safeSpine == none { return }
  let s = spec.panels.safeSpine
  let mark = sp.at("logo", default: none)
  // The row of text: the whole safe area, or the part above the logo when the logo takes the foot end.
  let r = sp.at("text", default: none)
  if r == none or mark == none { r = s }
  let long = r.h * 1in
  let across = s.w * 1in
  // Capital letters fill about two thirds of the type size; they are centred across the spine.
  // The app works the size out (geometry.ts, spineTypeSize) and gives the smallest size allowed: the
  // platform's minimum, or 7 pt. No part of the row is ever set smaller than that.
  let largest = sp.at("largest", default: 0) * 1pt
  if largest <= 0pt { largest = calc.min(15pt, across * 1.05) }
  let floor = sp.at("minSize", default: 7) * 1pt
  let author-share = sp.at("authorShare", default: 0.8)
  let imprint-share = sp.at("imprintShare", default: 0.7)
  if largest >= floor and long > 0pt {
    let colour = col(spec, spec.colors.backText)
    let cell(body, where) = align(where + horizon, body)
    // A little air at both ends of the row. At the foot end the gap before the logo already gives it.
    let head = calc.min(0.2in, s.h * 1in * 0.03)
    let foot = if mark != none { 0pt } else { head }
    // Each part of the row keeps the direction of the book's language.
    let dir = if spec.dir == "rtl" { rtl } else { ltr }
    let set-in(size, body) = text(font: spec.fonts.title, size: size, fill: colour, top-edge: line-top(spec.fonts.title), bottom-edge: "baseline", hyphenate: false, dir: dir, body)
    let author(size) = set-in(size * author-share, text(tracking: 0.05em, upper(sp.author)))
    let title(size) = set-in(size, title-text(spec, sp.title))
    let imprint(size) = set-in(size * imprint-share, text(tracking: 0.05em, upper(sp.imprint)))
    context {
      // The title stands in the middle, so each side has half of what the title leaves. When the
      // longer side does not fit, the whole row is set smaller until it does: text never wraps,
      // and never runs into the logo. A part that would become smaller than the floor is left off
      // instead (the imprint first, then the author); when the title alone does not fit at the
      // floor, the spine stays blank.
      let with-author = sp.author != "" and largest * author-share >= floor
      let with-imprint = sp.imprint != "" and largest * imprint-share >= floor
      let side(size, a, i) = calc.max(if a { measure(author(size)).width } else { 0pt }, if i { measure(imprint(size)).width } else { 0pt })
      let needed(size, a, i) = measure(title(size)).width + 2 * size + 2 * side(size, a, i)
      let room = long - head - foot
      let size = largest
      let n = 0
      let fits = needed(size, with-author, with-imprint) <= room
      while not fits and n < 200 {
        let next = size * 0.97
        if with-imprint and next * imprint-share < floor { with-imprint = false }
        else if with-author and next * author-share < floor { with-author = false }
        else if size > floor { size = calc.max(floor, next) }
        else { break }
        fits = needed(size, with-author, with-imprint) <= room
        n += 1
      }
      // The row is turned a quarter turn. Clockwise (90), the left end of the row goes to the head of
      // the spine and the text reads from the top of the book to the bottom (the convention for English
      // language books). Counter-clockwise (-90, books read from right to left), the right end goes to
      // the head. Either way the author stands at the head and the imprint at the foot, by the logo.
      let cw = spec.spine.turn > 0
      let a-part = if with-author { author(size) } else { [] }
      let i-part = if with-imprint { imprint(size) } else { [] }
      let (first, last) = if cw { (a-part, i-part) } else { (i-part, a-part) }
      if fits { at(r.x, r.y, rotate(spec.spine.turn * 1deg, reflow: true, box(width: long, height: across, inset: if cw { (left: head, right: foot) } else { (left: foot, right: head) }, {
        // The three parts are placed from left to right as listed, whatever the direction of the text.
        set text(dir: ltr)
        grid(columns: (1fr, auto, 1fr), column-gutter: size, rows: across,
          cell(first, left),
          cell(title(size), center),
          cell(last, right),
        )
      }))) }
    }
  }
  logo(spec, mark)
}

// ---- Back cover ------------------------------------------------------------

#let back(spec) = {
  let p = spec.panels
  let s = p.safeBack
  let b = spec.back
  let colour = col(spec, spec.colors.backText)
  let w = s.w * 1in
  // The text ends above the barcode area (or above the imprint line when there is no barcode).
  let floor = if spec.barcode != none { spec.barcode.box.y - 0.2 } else { s.y + s.h - 0.45 }
  let text-h = calc.max(0.5, floor - s.y) * 1in
  let inset-x = s.w * 0.04
  let tw = w - 2 * inset-x * 1in
  let body(size) = block(width: tw, {
    set text(font: spec.fonts.body, size: size, fill: colour, lang: spec.lang, hyphenate: b.align == "justify", top-edge: line-top(spec.fonts.body))
    set par(leading: 0.62em, justify: b.align == "justify")
    set align(start-side(spec))
    if b.headline != "" {
      block(spacing: 0pt, text(size: size * 1.45, style: "italic", hyphenate: false, b.headline))
      v(size * 1.1, weak: false)
    }
    paragraphs(b.blurb)
    if b.bio.len() > 0 {
      v(size * 1.5, weak: false)
      line(length: tw * 0.12, stroke: 0.6pt + col(spec, spec.colors.accent))
      v(size * 0.9, weak: false)
      set text(size: calc.max(7pt, size * 0.9))
      paragraphs(b.bio)
    }
  })
  if b.blurb.len() > 0 or b.headline != "" or b.bio.len() > 0 {
    at(s.x + inset-x, s.y + s.h * 0.03, box(width: tw, height: text-h, fit(tw, text-h * 0.96, 11.5pt, 7.5pt, body)))
  }
  // Publisher logo, imprint and website at the foot, level with the barcode, on the side away from it
  // (b.foot: the left, or the right on a right-to-left cover whose barcode is next to the spine).
  let lines = (b.imprint, b.website).filter(x => x != "")
  let mark = b.at("logo", default: none)
  let on-right = b.foot == "right"
  if lines.len() > 0 {
    let foot-w = if spec.barcode == none { tw }
      else if on-right { calc.max(0.6, (s.x + s.w - inset-x) - (spec.barcode.box.x + spec.barcode.box.w + 0.2)) * 1in }
      else { calc.max(0.6, spec.barcode.box.x - 0.2 - (s.x + inset-x)) * 1in }
    // The last line stands level with the bottom of the barcode.
    let foot-bottom = if spec.barcode != none { spec.barcode.box.y + spec.barcode.box.h } else { s.y + s.h - 0.1 }
    // With a logo the lines stand beside it, away from the edge.
    let shift = if mark != none { mark.box.w + mark.gap } else { 0 }
    let foot-text = {
      set text(font: spec.fonts.body, size: 8.5pt, fill: colour, hyphenate: false)
      set par(leading: 0.5em)
      text(tracking: 0.08em, size: 8pt, upper(b.imprint))
      if b.website != "" {
        if b.imprint != "" or mark == none { linebreak() }
        text(size: 7.5pt, b.website)
      }
    }
    context {
      let width = calc.max(0.2in, foot-w - shift * 1in)
      // Beside a logo, lines that are lower than the logo are centred on it; taller text keeps
      // its last line level with the foot of the logo.
      let lift = if mark != none { calc.max(0pt, (mark.box.h * 1in - measure(box(width: width, foot-text)).height) / 2) } else { 0pt }
      let x = if on-right { s.x + s.w - inset-x - shift - width / 1in } else { s.x + inset-x + shift }
      at(x, s.y, box(width: width, height: (foot-bottom - s.y) * 1in - lift, align(bottom + (if on-right { right } else { left }), foot-text)))
    }
  }
  logo(spec, mark)
}

// ---- Barcode ---------------------------------------------------------------

#let barcode(spec) = {
  let bc = spec.barcode
  if bc == none { return }
  if bc.placeholder {
    // The platform prints its own barcode here; the area only needs to be free of text and important art.
    return
  }
  fill-rect(bc.box, white(spec))
  for r in bc.bars {
    at(r.at(0), r.at(1), rect(width: r.at(2) * 1in, height: r.at(3) * 1in, fill: black(spec), stroke: none))
  }
  for t in bc.texts {
    let body = text(font: spec.fonts.sans, size: t.s * 1pt, fill: black(spec), top-edge: "cap-height", bottom-edge: "baseline", number-type: "lining", number-width: "tabular", t.t)
    context {
      let m = measure(body)
      let dx = if t.a == "middle" { t.x * 1in - m.width / 2 } else { t.x * 1in }
      place(top + left, dx: dx, dy: t.y * 1in - m.height, body)
    }
  }
}

// ---- Dust jacket flaps -------------------------------------------------------

#let flap(spec, r, paras) = {
  if r == none or paras.len() == 0 { return }
  let w = r.w * 1in
  let h = r.h * 1in
  at(r.x, r.y, box(width: w, height: h, inset: (x: w * 0.08, y: h * 0.04),
    fit(w * 0.84, h * 0.9, 10.5pt, 7.5pt, size => block(width: w * 0.84, {
      set text(font: spec.fonts.body, size: size, fill: col(spec, spec.colors.backText), lang: spec.lang, top-edge: line-top(spec.fonts.body))
      set par(leading: 0.62em, justify: true)
      set align(start-side(spec))
      paragraphs(paras)
    }))))
}

// ---- Guides (previews only, never in an exported file) -------------------------

#let guides(spec) = {
  let p = spec.panels
  let outline(r, stroke) = at(r.x, r.y, rect(width: r.w * 1in, height: r.h * 1in, fill: none, stroke: stroke))
  let shade(r, c) = at(r.x, r.y, rect(width: r.w * 1in, height: r.h * 1in, fill: c, stroke: none))
  let red = rgb(220, 40, 60)
  // An ebook cover is the front alone: nothing is cut off or folded, so only the area to keep text inside is shown.
  if spec.at("only", default: none) == "front" {
    return outline(p.safeFront, (paint: rgb(0, 150, 90), thickness: 0.6pt, dash: "dashed"))
  }
  // Bleed or wrap: everything outside the trim lines is cut off or folded away.
  let t = p.trim
  let a = spec.full
  let H = spec.page.h
  let veil = rgb(220, 40, 60, 38)
  shade((x: a.x, y: a.y, w: a.w, h: t.y - a.y), veil)
  shade((x: a.x, y: t.y + t.h, w: a.w, h: a.y + a.h - t.y - t.h), veil)
  shade((x: a.x, y: t.y, w: t.x - a.x, h: t.h), veil)
  shade((x: t.x + t.w, y: t.y, w: a.x + a.w - t.x - t.w, h: t.h), veil)
  outline(t, 0.7pt + red)
  // On a template sheet, show the edge of the sheet and of the cover area.
  if a.w < spec.page.w - 0.01 or a.h < spec.page.h - 0.01 {
    outline(a, (paint: rgb(120, 120, 120), thickness: 0.5pt, dash: "dotted"))
    outline((x: 0, y: 0, w: spec.page.w, h: spec.page.h), 0.5pt + rgb(170, 170, 170))
  }
  for h in p.hinges { shade(h, rgb(240, 150, 0, 60)) }
  for r in (p.safeBack, p.safeFront, p.safeSpine, p.safeBackFlap, p.safeFrontFlap) {
    if r != none { outline(r, (paint: rgb(0, 150, 90), thickness: 0.6pt, dash: "dashed")) }
  }
  // Fold lines at both sides of the spine, and at the flaps of a jacket (on either side of the strip between flap and panel).
  let fold(x) = at(x, a.y, line(start: (0pt, 0pt), end: (0pt, a.h * 1in), stroke: (paint: rgb(0, 120, 220), thickness: 0.6pt, dash: "dash-dotted")))
  fold(p.spine.x)
  fold(p.spine.x + p.spine.w)
  if p.backFlap != none {
    if p.backFlap.x < p.back.x { fold(p.backFlap.x + p.backFlap.w); fold(p.back.x) } else { fold(p.back.x + p.back.w); fold(p.backFlap.x) }
  }
  if p.frontFlap != none {
    if p.frontFlap.x > p.front.x { fold(p.frontFlap.x); fold(p.front.x + p.front.w) } else { fold(p.front.x); fold(p.frontFlap.x + p.frontFlap.w) }
  }
  if spec.barcode != none { outline(spec.barcode.box, 0.6pt + rgb(240, 120, 0)) }
}

// ---- The page ------------------------------------------------------------------

#let render-cover(spec) = {
  set document(title: spec.meta.title, author: spec.meta.author)
  set page(width: spec.page.w * 1in, height: spec.page.h * 1in, margin: 0pt, fill: none)
  set text(font: spec.fonts.body, lang: spec.lang, fill: col(spec, spec.colors.text))
  set par(spacing: 0pt)
  // A typewriter face without curly marks or long dashes types them as a typist would (signs.typ).
  show: body => typed-signs(spec, body)
  let p = spec.panels
  // The cover area: the whole page, or the middle of a platform's template sheet (the rest stays white).
  let full = spec.full
  fill-rect(full, col(spec, spec.colors.background))
  if spec.only == "front" {
    front(spec)
  } else {
    // Back cover, spine and flaps share the second background colour.
    if spec.dir == "rtl" {
      // Front flap | front | spine | back | back flap.
      fill-rect((x: p.spine.x, y: full.y, w: full.x + full.w - p.spine.x, h: full.h), col(spec, spec.colors.backBackground))
      if p.frontFlap != none {
        fill-rect((x: full.x, y: full.y, w: p.front.x - full.x, h: full.h), col(spec, spec.colors.backBackground))
      }
    } else {
      let spine-right = p.spine.x + p.spine.w
      fill-rect((x: full.x, y: full.y, w: spine-right - full.x, h: full.h), col(spec, spec.colors.backBackground))
      if p.frontFlap != none {
        let fx = p.front.x + p.front.w
        fill-rect((x: fx, y: full.y, w: full.x + full.w - fx, h: full.h), col(spec, spec.colors.backBackground))
      }
    }
    if spec.art.wrap != none {
      picture(full, spec.art.wrap)
    }
    if not spec.art.wrapOnly {
      front(spec)
      spine(spec)
      back(spec)
      flap(spec, p.safeFrontFlap, spec.flaps.front)
      flap(spec, p.safeBackFlap, spec.flaps.back)
    }
    barcode(spec)
  }
  if spec.guides { guides(spec) }
}
