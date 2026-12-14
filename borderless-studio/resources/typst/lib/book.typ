// Borderless Studio: entry point for book interiors.
//
// Usage (the app writes these two lines into main.typ):
//
//   #import "lib/book.typ": render-book
//   #render-book(json("build.json"))
//
// build.json has two keys: "cfg" (page geometry, design, fonts, strings) and
// "sections" (the whole book as data, in reading order).

#import "core.typ": *
#import "blocks.typ": *
#import "page.typ": *
#import "sections.typ": *

#let render-book(data) = {
  let cfg = data.cfg
  let d = cfg.design
  let pg = cfg.page
  let fs = d.fontSizePt * 1pt
  let lead = cfg.pitchPt * 1pt - fs

  set document(
    title: cfg.meta.title,
    author: cfg.meta.authors,
    keywords: cfg.meta.at("keywords", default: ()),
    description: cfg.meta.at("description", default: none),
  )

  let rtl-book = cfg.meta.at("dir", default: "ltr") == "rtl"
  let cursive = cfg.meta.at("cursive", default: false)

  set page(
    width: pg.widthPt * 1pt,
    // A right-to-left book is bound on the right, so "inside" is the right margin of a recto.
    binding: if rtl-book { right } else { left },
    height: pg.heightPt * 1pt,
    margin: (
      inside: pg.margins.insidePt * 1pt,
      outside: pg.margins.outsidePt * 1pt,
      top: pg.margins.topPt * 1pt,
      bottom: pg.margins.bottomPt * 1pt,
    ),
    bleed: if pg.bleedPt > 0 {
      (outside: pg.bleedPt * 1pt, top: pg.bleedPt * 1pt, bottom: pg.bleedPt * 1pt, inside: 0pt)
    } else { 0pt },
    header: running-head(cfg),
    footer: running-foot(cfg),
    header-ascent: pg.headerGapPt * 1pt,
    footer-descent: pg.footerGapPt * 1pt,
    foreground: if cfg.at("watermark", default: none) != none {
      // Advance reader copies carry a pale diagonal mark on every page.
      place(center + horizon, rotate(-52deg, text(size: 34pt, font: cfg.fonts.sans, weight: "bold",
        fill: tint(13%), tracking: 0.08em, upper(cfg.watermark))))
    } else { none },
  )

  set text(
    font: cfg.fonts.body,
    size: fs,
    lang: cfg.meta.lang,
    region: cfg.meta.at("region", default: none),
    dir: if rtl-book { rtl } else { ltr },
    fill: ink,
    hyphenate: d.hyphenate,
    number-type: if d.oldstyleFigures and cfg.fontCaps.body.onum { "old-style" } else { "lining" },
    // Fixed line box (1 em tall) so that every line has the same height
    // whatever glyphs it contains. This is what makes the baseline grid work.
    top-edge: 0.8em,
    bottom-edge: -0.2em,
    costs: (
      hyphenation: if d.hyphenAvoidance == "high" { 320% } else if d.hyphenAvoidance == "low" { 60% } else { 140% },
      runt: 160%,
      widow: if d.widowOrphanControl { 100% } else { 0% },
      orphan: if d.widowOrphanControl { 100% } else { 0% },
    ),
    fallback: true,
  )

  set par(
    justify: d.justify,
    linebreaks: "optimized",
    leading: lead,
    spacing: if d.paragraphStyle == "spaced" { lead + cfg.pitchPt * 1pt } else { lead },
    // Indents are applied explicitly by the block renderer (see blocks.typ).
    first-line-indent: 0pt,
    // Let the typesetter adjust letter spacing by a hair as well as word
    // spacing. This removes most "rivers" and loose lines in justified text.
    justification-limits: (
      spacing: (min: 78%, max: 140%),
      // No letter spacing at all in joined scripts.
      tracking: if cursive { (min: 0em, max: 0em) } else { (min: -0.012em, max: 0.018em) },
    ),
  )

  // Typewriter faces have superscript figures for 1 to 3 (Special Elite) or
  // 1 to 4 (Courier Prime) only, and Special Elite gives a wrong size for the
  // rest. In a book set in one, every note number is the ordinary figure
  // raised like a typist's half line, large enough never to fall below the
  // 7 pt print on demand presses ask for.
  let body-facts = cfg.at("fontStyles", default: (:)).at(lower(cfg.fonts.body.first()), default: (:))
  let typewriter-body = body-facts.at("typewriter", default: false)
  set super(typographic: false, size: 0.75em, baseline: -0.4em) if typewriter-body
  set sub(typographic: false, size: 0.75em, baseline: 0.15em) if typewriter-body
  // Footnotes are 0.85 x 0.82 of the body size, but never below 7.1 pt: a
  // small body (10 pt, or a typewriter face set small because it is wide)
  // would otherwise print notes under the 7 pt the printers ask for.
  let note-scale = calc.max(0.82, 7.1 / (0.85 * d.fontSizePt))

  set block(spacing: lead)
  set strong(delta: 300)
  set list(spacing: lead)
  set enum(spacing: lead)

  // Footnotes: a short hairline, smaller type, numbering restarts per chapter.
  set footnote.entry(
    separator: line(length: 18%, stroke: 0.4pt + ink),
    clearance: cfg.pitchPt * 1pt,
    gap: 0.45em,
    indent: 0pt,
  )
  show footnote.entry: it => {
    set text(size: note-scale * 1em, top-edge: 0.8em, bottom-edge: -0.2em)
    set super(size: 1em, baseline: -0.3em) if typewriter-body
    set par(leading: 0.38em, spacing: 0.38em, first-line-indent: 0pt, hanging-indent: 0pt)
    it
  }
  show raw: set text(font: cfg.fonts.mono)
  show link: it => it.body

  show: body => untracked(cfg, body)

  for sec in data.sections {
    render-section(cfg, sec)
  }
}
