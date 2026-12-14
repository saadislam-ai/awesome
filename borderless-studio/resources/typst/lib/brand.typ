// Borderless Studio: the publisher's mark ("Open Pages"), drawn with curves.
//
// The mark is an open book. The left page is solid; the right page has no
// edge, only its lines of text, which run on past where the page would end.
// The drawing is the one in the Borderless Publishing brand files and must
// not be redrawn or restyled here: only its size and its two colours change.
//
// The mark is designed on a square of 100 by 100 units. `size` is the side of
// that square, which is the size the brand guidelines speak of ("7 mm", "24
// px"). The drawing does not fill the square, so the function returns a box
// that fits the visible ink exactly: the mark can then be centred and aligned
// by what the eye sees.
//
//   standard form (four lines):  ink 96.5 wide and 71.416 high per 100 of size
//   small form (three lines):    ink 97.5 wide and 71.416 high per 100 of size
//
// Use the small form where the size is under 7 mm (0.28 in) in print.

// The visible ink inside the 100 unit square: left, top, right and bottom edge.
// Left edge 3: the outer edge of the page. Top 17.4375: the highest point of
// the page's upper curve. Right: the end of the longest line plus half its
// thickness. Bottom 88.854: the lowest point of the curved fold edge (see the
// note at the closing segment below).
#let brand-mark-ink(small: false) = (
  x0: 3, y0: 17.4375, x1: if small { 100.5 } else { 99.5 }, y1: 88.854,
)

// Width and height of the visible mark for a given size.
#let brand-mark-size(size, small: false) = {
  let b = brand-mark-ink(small: small)
  (width: (b.x1 - b.x0) * size / 100, height: (b.y1 - b.y0) * size / 100)
}

// The mark. `page` is the colour of the solid left page, `lines` the colour
// of the lines of text. Nothing here uses transparency.
#let brand-mark(size, page: black, lines: black, small: false) = {
  let u = size / 100
  let b = brand-mark-ink(small: small)
  let p(x, y) = ((x - b.x0) * u, (y - b.y0) * u)
  let rows = if small { ((35, 30), (54, 38), (73, 46)) } else { ((32, 30), (46, 36), (60, 42), (74, 48)) }
  let x-start = if small { 55 } else { 54 }
  let thick = if small { 11 } else { 7 }
  box(width: (b.x1 - b.x0) * u, height: (b.y1 - b.y0) * u, {
    // Left page: from the fold it rises to the outer corner, as an open page does.
    // The outline is closed with a smooth segment, exactly as in the brand
    // files: the fold edge is a gentle curve that swells to x = 56 and dips
    // to y = 88.854, not a straight line from (46, 88) to (46, 28).
    place(top + left, curve(
      fill: page, stroke: none,
      curve.move(p(46, 28)),
      curve.quad(p(26, 15), p(3, 18)),
      curve.line(p(3, 78)),
      curve.quad(p(26, 75), p(46, 88)),
      curve.close(mode: "smooth"),
    ))
    // Right page: only its lines of text, rising from the fold the same way.
    for (y, len) in rows {
      place(top + left, curve(
        fill: none,
        stroke: (paint: lines, thickness: thick * u, cap: "round"),
        curve.move(p(x-start, y)),
        curve.quad(p(x-start + len * 0.35, y - 9), p(x-start + len - 6, y - 10)),
      ))
    }
  })
}
