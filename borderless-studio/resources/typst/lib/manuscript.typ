// Standard manuscript format, the way a typed manuscript looks: the whole
// text in a typewriter face (Courier Prime) at 12 pt, double spaced (24 pt
// from one line to the next, three lines to the inch as on a typewriter),
// one inch margins, ragged right, no hyphens. The first page carries the
// author's name and contact details, the word count, the title and the
// author's name; every other page has a header with the author's surname,
// a short title and the page number. Each chapter starts on a new page
// about a third of the way down; scene breaks are a centred #.
//
// It stands alone: it uses nothing from the book library, because a
// manuscript deliberately ignores the book's design. The data comes from
// manuscript.json, written by packages/core/src/manuscript/pdf.ts.

#let line-gap = 12pt         // with a 12 pt line box this makes 24 pt from line to line
#let chapter-drop = 8 * 24pt // eight double spaced lines: a third of the way down a Letter or A4 page

#let flush(body) = {
  set par(first-line-indent: 0pt)
  body
}

#let ms-inlines(items) = {
  for n in items {
    let t = n.t
    if t == "text" or t == "code" { n.v }
    else if t == "em" { emph(ms-inlines(n.c)) }
    else if t == "strong" { strong(ms-inlines(n.c)) }
    else if t == "sup" { super(typographic: false, ms-inlines(n.c)) }
    else if t == "sub" { sub(typographic: false, ms-inlines(n.c)) }
    else if t == "br" { linebreak() }
    else if t == "fn" {
      footnote({
        for b in n.c {
          if b.t == "p" { par(ms-inlines(b.c)) }
        }
      })
    }
    else if t == "img" { "[" + (if n.alt != "" { n.alt } else { "picture" }) + "]" }
    // Small capitals, links and highlights are typed as plain words.
    else if "c" in n { ms-inlines(n.c) }
  }
}

#let ms-blocks(list) = {
  for b in list {
    let t = b.t
    if t == "p" { par(ms-inlines(b.c)) }
    else if t == "h" {
      let body = ms-inlines(b.c)
      block(sticky: true, above: line-gap + 24pt, flush(par(if b.level == 1 { strong(body) } else if b.level == 2 { emph(body) } else { body })))
    }
    else if t == "scenebreak" { flush(align(center, par("#"))) }
    // Quotations, typed letters and code are set in from the left by half an
    // inch. A typed letter keeps its lines and has a blank line between its
    // paragraphs and around it, as it would on the page it was typed on.
    else if t == "quote" { pad(left: 0.5in, ms-blocks(b.c)) }
    else if t == "typed" {
      block(width: 100%, above: line-gap + 24pt, below: line-gap + 24pt, pad(left: 0.5in, flush({
        set par(spacing: line-gap + 24pt)
        ms-blocks(b.c)
      })))
    }
    else if t == "code" { pad(left: 0.5in, flush(par(b.v.split("\n").join(linebreak())))) }
    else if t == "callout" {
      pad(left: 0.5in, flush({
        if "title" in b { par(strong(ms-inlines(b.title))) }
        ms-blocks(b.c)
      }))
    }
    else if t == "align" {
      flush(align(if b.align == "center" { center } else { end }, ms-blocks(b.c)))
    }
    else if t == "verse" {
      pad(left: 0.5in, flush({
        for stanza in b.stanzas { par(stanza.map(line => ms-inlines(line)).join(linebreak())) }
      }))
    }
    else if t == "list" {
      let items = b.items.map(item => flush(ms-blocks(item)))
      if b.ordered { enum(start: b.start, ..items) } else { list(..items) }
    }
    else if t == "figure" {
      flush(align(center, par("[Picture: " + (if b.alt != "" { b.alt } else { b.src }) + "]")))
      if "caption" in b { flush(align(center, par(ms-inlines(b.caption)))) }
    }
    else if t == "table" {
      let cols = b.head.len()
      flush(table(
        columns: cols, stroke: none, inset: (x: 0pt, y: 0pt), column-gutter: 2em, row-gutter: line-gap,
        ..b.head.map(c => strong(ms-inlines(c))),
        ..b.rows.map(r => r.map(c => ms-inlines(c))).flatten(),
      ))
      if "caption" in b { flush(align(center, par(ms-inlines(b.caption)))) }
    }
    else if t == "pagebreak" { pagebreak(weak: true) }
  }
}

#let centred-lines(lines) = flush(align(center, par(lines.filter(l => l != "").join(linebreak()))))

#let ms-section(s) = {
  pagebreak(weak: true)
  let heading = (s.label, s.title, s.subtitle).filter(l => l != "")
  if s.kind == "dedication" or s.kind == "epigraph" {
    v(chapter-drop)
    flush(align(center, {
      ms-blocks(s.blocks)
      if s.source != "" { par(s.source) }
    }))
  } else {
    if heading.len() > 0 {
      v(chapter-drop)
      block(width: 100%, sticky: true, below: line-gap + 24pt, centred-lines(heading))
    }
    ms-blocks(s.blocks)
  }
}

#let render-manuscript(d) = {
  set document(title: d.title, author: d.author)
  set text(
    font: d.fonts, size: 12pt, lang: d.lang, region: d.region, hyphenate: false,
    // A line box of exactly 12 pt, so the gap below gives 24 pt line to line.
    top-edge: 0.8em, bottom-edge: -0.2em,
  )
  set par(justify: false, leading: line-gap, spacing: line-gap, first-line-indent: (amount: 0.5in, all: true))
  set block(spacing: line-gap)
  set list(indent: 0.5in, body-indent: 0.5em)
  set enum(indent: 0.5in, body-indent: 0.5em)
  set footnote.entry(separator: line(length: 2in, stroke: 0.5pt))
  show footnote.entry: set par(leading: 0pt, spacing: 12pt, first-line-indent: 0pt)
  set page(
    paper: d.paper,
    margin: 1in,
    // The header line sits half an inch from the top edge.
    header-ascent: 33.6pt,
    header: context {
      if here().page() > 1 {
        align(end, d.surname + " / " + d.shortTitle + " / " + str(counter(page).get().first()))
      }
    },
  )

  // First page: contact details single spaced at the top left, the word
  // count at the top right, the title and the author's name in the middle.
  {
    set par(leading: 0pt, spacing: 0pt, first-line-indent: 0pt)
    grid(columns: (1fr, auto), column-gutter: 1em,
      d.contact.join(linebreak()),
      d.words,
    )
    place(top + center, dy: 3.5in, block(width: 100%, {
      set par(leading: line-gap, spacing: line-gap)
      align(center, {
        par(d.titleCaps)
        if d.subtitle != "" { par(d.subtitle) }
        v(24pt)
        par("by " + d.author)
      })
    }))
  }
  pagebreak()
  // The title page is not numbered: the first page of the text is page 1.
  counter(page).update(1)

  for (i, s) in d.sections.enumerate() {
    ms-section(s)
    if i == d.endAfter {
      v(24pt)
      flush(align(center, par("THE END")))
    }
  }
  if d.endAfter < 0 { flush(align(center, par("THE END"))) }
}
