# Borderless Publishing: brand guidelines

Give this page to anyone who designs for Borderless Publishing: cover designers, printers, web designers. The same rules, with diagrams, are in the booklet `brand-guidelines.pdf` in this folder: that is the file to send when a designer or a printer asks for the brand guidelines.

## The idea

An open book. The left page is solid; the right page has no edge, only its lines of text, which run on past where the page would end. Words that cross borders.

![Horizontal logo](logo/png/logo-horizontal.png)

This is the chosen logo of Borderless Publishing (option 1, "Open Pages", of the options in `options/`). Use it as it is drawn.

## Logo versions

All files are in `logo/`: `svg` for screens and the web, `png` (transparent, high resolution) for documents and social media, `pdf-print` for printers (ink colours, vector), and `web` for the icons of a website.

| Version | Use it for | File name |
| --- | --- | --- |
| Horizontal | Letterhead, website header, email signature | `logo-horizontal` |
| Stacked | Title pages, sell sheets, posters, square spaces | `logo-stacked` |
| Mark | Book spines, social media avatars, small spaces | `mark` |
| Small-size mark | In place of the mark wherever it is under 24 px high on screen or under 7 mm high in print: browser tab icons, narrow book spines | `mark-small` |
| Wordmark | Where the mark is already shown nearby | `wordmark` |
| Reversed | On navy or dark photographs (cream lettering, gold lines) | `-reversed` |
| White | On any dark or coloured background where gold would not show | `-white` |
| Black | One colour printing: inside books, spines of black and white books, newspapers | `-black` |

Every shape (horizontal, stacked, mark, small-size mark, wordmark) comes in all four colourings: colour (no ending to the file name), `-reversed`, `-white` and `-black`.

### The small-size mark

The standard mark has four lines of text. When it is very small they close up, so there is a second drawing for small sizes: the same left page with three heavier lines. Switch to `mark-small` wherever the mark is **under 24 px high on screen or under 7 mm high in print**. From 24 px or 7 mm upwards, use the standard mark.

### Icons for websites and apps

The folder `logo/web` is ready to copy into the top folder of a website. Every icon is the paper and gold mark on a navy tile; sizes of 32 px and under use the small-size mark.

| File | What it is for |
| --- | --- |
| `favicon.ico` | Browser tab icon for older browsers: 16, 32 and 48 px in one file |
| `favicon.svg` | Browser tab icon for current browsers |
| `favicon-16.png`, `favicon-32.png` | The tab icon as a PNG, for services that ask for one |
| `apple-touch-icon.png` | 180 px, for the home screen of an iPhone or iPad (square to the edge: the phone rounds the corners) |
| `icon-192.png`, `icon-512.png` | For Android home screens and app lists |
| `icon-maskable-512.png` | For Android's shaped icons: navy to the edge, the mark inside the middle 80 percent circle |
| `site.webmanifest` | Tells phones the name of the site, its icons and its colour |
| `README.md` | The lines to paste into the head of each web page |

The earlier icon files (`png/favicon-32.png`, `png/apple-touch-icon-180.png`, `png/icon-512.png`, `svg/icon.svg`) are still made, for anything that already uses them. For a new website use `logo/web`.

## Clear space and size

- Keep a space around the logo at least **half the height of the mark** on every side. Nothing else (text, edge of the page, other logos) goes inside it. For the wordmark alone, keep a space as high as the letters of BORDERLESS.
- Smallest sizes: horizontal logo **30 mm** wide in print or **180 px** on screen; stacked logo **20 mm** wide or **120 px**; mark alone **7 mm** high or **24 px**.
- Smaller than that, use the small-size mark, down to **4 mm** high in print or **12 px** on screen. Smaller still, leave the mark out and write the name in words.

## On a book

Borderless Studio places the mark on every book by itself:

| Where | What the program places |
| --- | --- |
| Title page | The mark in black, about 12 mm high, above the imprint name |
| Spine | The mark at the foot of the spine. On a narrow spine it uses the small-size mark, and it leaves the mark off when the usable width of the spine is under about 5 mm |
| Back cover | The mark beside the imprint name |
| Ebook | The mark on the title page |

You can switch each of these off, or use another picture in place of the mark, for each book: on the book's Details screen under "Publisher logo", and on the Cover screen with "Publisher logo on the spine" and "Publisher logo on the back cover".

For a designer who makes a cover or a title page outside the app, these are the sizes:

| Where | What | Size and position |
| --- | --- | --- |
| Spine | `mark` on a light cover, `mark-reversed` on a dark one, `mark-black` or `mark-white` for one colour printing | 6 to 8 mm high, centred across the spine, 10 mm above the foot. Where it must be under 7 mm, use `mark-small` in the same colouring. Leave it off when the usable width of the spine is under about 5 mm. |
| Title page | `mark-black` above the imprint name, or `logo-stacked-black` | Mark about 12 mm high, or stacked logo 22 to 28 mm wide, centred at the foot of the page |
| Back cover | `mark` or `mark-reversed` | 8 to 10 mm high, beside the imprint name near the barcode, never inside the barcode's clear area |
| Copyright page | The words "Borderless Publishing" in the text, no logo needed | |

## Colours

| Name | Screen (HEX) | Screen (RGB) | Print (CMYK, close match) | Use |
| --- | --- | --- | --- | --- |
| Delta navy | #14213D | 20, 33, 61 | 100, 82, 35, 45 | The mark, the wordmark, backgrounds |
| River gold | #C8963E | 200, 150, 62 | 18, 40, 85, 5 | The lines of the mark, "PUBLISHING", accents |
| Paper | #F7F3EA | 247, 243, 234 | 2, 3, 8, 0 | Backgrounds, reversed lettering |
| Ink | #1B1B1B | 27, 27, 27 | 0, 0, 0, 100 for text | Body text |

The print values are close equivalents for coated paper. Printers vary: ask for a printed proof before a large print run, and match the proof to the screen colour by eye. Gold is for the lines of the mark, rules and accents; it is too pale for small text on white or paper.

## Typography

- **EB Garamond** (free, SIL Open Font Licence, bundled with Borderless Studio) for everything printed: the logo lettering, books, letters, the sell sheet, business cards. The logo uses EB Garamond Medium in capitals: "BORDERLESS" spaced at 0.11 em, "PUBLISHING" smaller, in gold, spaced at 0.62 em.
- **Source Sans 3** (free, Open Font Licence) where a plain sans serif is needed: website menus, forms, small labels.
- For Bangla: Noto Serif Bengali or Tiro Bangla.

## Tagline

*Books priced for readers.*

Use it under the logo on banners and cards, in EB Garamond italic.

## Stationery

All in `stationery/`. The print files use the ink colours; each has a preview picture (`-preview`) in screen colours.

| File | What it is |
| --- | --- |
| `business-card-print.pdf` | Business card, front and back: 90 x 55 mm with 3 mm bleed on each side (96 x 61 mm) |
| `bookmark-print.pdf` | Promotional bookmark, front and back: 50 x 180 mm with 3 mm bleed on each side (56 x 186 mm) |
| `compliments-slip-print.pdf` | Compliments slip: 210 x 99 mm with 3 mm bleed on each side (216 x 105 mm) |
| `letterhead-a4.pdf` | Blank A4 letterhead (no bleed): the logo at the top, your details in a quiet line at the foot |
| `letterhead-logo.png` | The logo at the top of the Word files of this kit |
| `email-signature.html` | Email signature for Gmail, Outlook and Apple Mail, with its logo picture `email-signature-logo.png` and a plain text version `email-signature.txt`. How to install it: `email-signature-how-to-install.txt` |

Tell the printer that a print file includes bleed and has no crop marks.

## Social media

All in `social/`, on navy, with the logo in the middle so that nothing important is cropped.

| File | Use it for |
| --- | --- |
| `avatar-1080.png` | Profile picture |
| `instagram-square-1080.png` | Instagram post |
| `facebook-cover-1640x624.png` | Facebook cover |
| `banner-1500x500.png` | Header for X and similar profiles |
| `linkedin-banner-1584x396.png` | LinkedIn banner |
| `link-preview-1200x630.png` | The picture shown when a link to the website is shared |

## Please do not

- Change the colours, except to the black, white and reversed versions provided.
- Stretch, squash, rotate or add effects (shadows, outlines, glows) to the logo.
- Rearrange the mark and the wordmark, or set the wordmark in another typeface.
- Put the colour logo on a busy photograph; use the white version on a dark, calm area instead.
- Recreate the logo by hand: use the files.

## Changing the logo or your details

Everything is made by `source/make-brand.py`: the logo files, icons, stationery and social media images from `source/logo-lib.typ`, and the booklet `brand-guidelines.pdf` from `source/guidelines.typ`. Your name, email, phone, website, ABN, tagline and a sentence about the press are in `source/brand-details.json`. A detail you leave empty is left out wherever it would appear. After a change, run:

    python3 01-brand/source/make-brand.py
