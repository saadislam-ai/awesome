// The app icon of Borderless Studio: the Open Pages mark of Borderless Publishing on a navy tile.
// Compile at 72 ppi for a picture of `px` by `px` pixels:
//   typst compile --format png --ppi 72 --input px=1024 icon-source.typ icon.png
// Sizes of 48 px and under use the small-size mark (three thicker lines), which stays clear when tiny.
#let px = int(sys.inputs.at("px", default: "1024"))
#let small = sys.inputs.at("small", default: if px <= 48 { "yes" } else { "no" }) == "yes"
#let k = px / 1024
#let paper = rgb("#f7f3ea")
#let gold = rgb("#c8963e")
#set page(width: px * 1pt, height: px * 1pt, margin: 0pt, fill: none)
#place(center + horizon, rect(width: 824pt * k, height: 824pt * k, radius: 184pt * k, fill: gradient.linear(rgb("#1d3157"), rgb("#14213d"), angle: 90deg)))
// The mark in a square of 100 units; its ink runs from x 3 to 102 and y 15 to 88, so it is
// placed by the middle of the ink, not of the square.
#let s = (if small { 600pt } else { 560pt }) * k
#let u = s / 100
#let p(x, y) = (x * u, y * u)
#place(top + left, dx: px * 0.5pt - 52.5 * u, dy: px * 0.5pt - 51.5 * u, box(width: s, height: s, {
  place(top + left, curve(fill: paper, stroke: none,
    curve.move(p(46, 28)), curve.quad(p(26, 15), p(3, 18)), curve.line(p(3, 78)), curve.quad(p(26, 75), p(46, 88)), curve.close()))
  let rows = if small { ((35, 30), (54, 38), (73, 46)) } else { ((32, 30), (46, 36), (60, 42), (74, 48)) }
  let x0 = if small { 55 } else { 54 }
  for (y, len) in rows {
    place(top + left, curve(stroke: (paint: gold, thickness: (if small { 11 } else { 7 }) * u, cap: "round"),
      curve.move(p(x0, y)), curve.quad(p(x0 + len * 0.35, y - 9), p(x0 + len - 6, y - 10))))
  }
}))
