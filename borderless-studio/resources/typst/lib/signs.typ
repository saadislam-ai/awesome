// Borderless Studio: signs a typewriter face does not have.
//
// Some typewriter faces have no curly quotation marks, no long dash or no
// three dots, as the machines they were drawn from had no keys for them. A
// typist types a straight mark, two hyphens or three full stops instead, and
// so does a book set in such a face: the sign is not borrowed from another
// font, which would show as a stranger among the worn letters.
//
// `cfg.fontStyles` says for each font what is typed for which sign ("swaps",
// see fonts/catalog.ts), and `cfg.typedSigns` lists the signs any face of
// this book types differently. It is empty for almost every book, and then
// nothing here is used at all.

// What the catalogue says about the font in use here (italic, bold,
// typewriter, raised figures, swaps), or none for a font the app does not know.
#let font-facts(cfg) = {
  let fam = text.font
  let first = if type(fam) == array { fam.first() } else { fam }
  if type(first) == dictionary { first = first.name }
  cfg.at("fontStyles", default: (:)).at(lower(first), default: none)
}

// Type the signs the face in use lacks. Each word that holds one of the
// signs is looked at where it stands. In a face that has the sign the word
// is handed back whole and untouched, so the spacing between its letters
// stays exactly as it was (taking the sign alone out of the word would undo
// the kerning around it).
#let typed-signs(cfg, body) = {
  let signs = cfg.at("typedSigns", default: "")
  if signs == "" { body } else {
    show regex("[^\s" + signs + "]*[" + signs + "]\S*"): it => context {
      let f = font-facts(cfg)
      let swaps = if f == none { none } else { f.at("swaps", default: none) }
      if swaps == none { it } else { it.text.replace(regex("[" + signs + "]"), m => swaps.at(m.text, default: m.text)) }
    }
    body
  }
}
