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
| `icon-maskable-512.png` | For Android's shaped icons: navy to the edge, the mark inside the circle that covers the middle 80 per cent |
| `site.webmanifest` | Tells phones the name of the site, its icons and its colour |
| `README.md` | The lines to paste into the head of each web page |

The earlier icon files (`png/favicon-32.png`, `png/apple-touch-icon-180.png`, `png/icon-512.png`, `svg/icon.svg`) are still made, for anything that already uses them. For a new website use `logo/web`.

## Clear space and size

- Keep a space around the logo at least **half the height of the mark** on every side. Nothing else (text, edge of the page, other logos) goes inside it. For the wordmark alone, keep a space as high as the letters of BORDERLESS.
- Smallest sizes: horizontal logo **30 mm** wide in print or **180 px** on screen; stacked logo **20 mm** wide or **120 px**; mark alone **7 mm** high or **24 px**.
- The height of the mark is always the height of its square, which is also the height of the mark files. The drawing itself fills about 0.7 of that height, so a mark 7 mm high shows about 5 mm of ink.
- Smaller than that, use the small-size mark, down to **4 mm** high in print or **12 px** on screen. Smaller still, leave the mark out and write the name in words.

## On a book

Borderless Studio places the mark on every book by itself. A designer who makes a cover or a title page in another program should match these sizes and positions. A size is the height of the mark's square, which is the height of the mark files (see "Clear space and size").

| Where | What the program places | Where to switch it off |
| --- | --- | --- |
| Title page | The mark, 13 mm (0.5 in), in the colour of the text, centred above the name of the imprint at the foot of the page. It only uses empty space, so the page count of a book never changes because of it | Book screen, Details: "On the title page" |
| Spine | At the foot, its lowest point 10 mm (0.4 in) above the bottom edge. The usable width is the spine less the printer's margin on each side (1.6 mm at KDP). From 7.6 mm (0.3 in) of usable width: upright and centred, 0.85 of that width and at most 9 mm (0.36 in). From 5 mm (0.2 in) up to 7.6 mm: turned with the spine text, 0.8 of the width. Under 5 mm, or where the platform allows no spine text: no mark. The spine text stops 4 mm (0.15 in) short of the mark | Cover screen: "Publisher logo on the spine" |
| Back cover | The mark, 8 mm (0.32 in), at the foot beside the name of the imprint and the website, on the side away from the barcode and at least 3 mm (0.125 in) clear of the barcode area | Cover screen: "Publisher logo on the back cover" |
| Ebook | The mark in colour on a white ground, above the name of the imprint on the title page (a picture 600 px square) | Book screen, Details: "In the ebook" |

Under 7 mm (0.28 in) the program draws the small-size mark. On a cover the solid page of the mark takes the colour of the cover text, and the lines take the accent colour where it stands out clearly from the background (a contrast of 3 to 1 or more); otherwise the whole mark is one colour.

Which logo a book carries is chosen under "Publisher logo" on the Book screen, Details: Automatic (the mark for every book whose imprint is Borderless Publishing, and no logo for other imprints), Borderless Publishing mark, My own picture (a PNG or JPEG of your own, placed at the same sizes and never recoloured) or No logo.

For a designer who makes a cover or a title page outside the app:

| Where | Which file | Size and position |
| --- | --- | --- |
| Spine | `mark` on a light cover, `mark-reversed` on a dark one, `mark-black` or `mark-white` for one colour printing; under 7 mm, `mark-small` in the same colouring | As in the table above: upright on a wide spine, at most 9 mm; turned with the spine text on a narrow one; none under 5 mm of usable width. Its lowest point 10 mm above the foot |
| Title page | `mark-black`, or `logo-stacked-black` | Mark 13 mm high, or stacked logo 22 to 28 mm wide, centred above the name of the imprint at the foot of the page |
| Back cover | `mark` or `mark-reversed` | 8 mm high, beside the name of the imprint, on the side away from the barcode and never inside the barcode's clear area |
| Copyright page | The words "Borderless Publishing" in the text, no logo needed | |

## Colours

| Name | Screen (HEX) | Screen (RGB) | Print (CMYK, close match) | Use |
| --- | --- | --- | --- | --- |
| Delta navy | #14213D | 20, 33, 61 | 100, 82, 35, 45 | The mark, the wordmark, backgrounds |
| River gold | #C8963E | 200, 150, 62 | 18, 40, 85, 5 | The lines of the mark, "PUBLISHING", accents |
| Paper | #F7F3EA | 247, 243, 234 | 2, 3, 8, 0 | Backgrounds, reversed lettering |
| Ink | #1B1B1B | 27, 27, 27 | 0, 0, 0, 100 for text | Body text |

The print values are close equivalents for coated paper. Printers vary: ask for a printed proof before a large print run, and match the proof to the screen colour by eye. Gold is for the lines of the mark, rules and accents. It is too pale for small text on white or paper; on a light ground only a short label in spaced capitals (such as the role on the business card) may be gold.

## Typography

- **EB Garamond** (free, SIL Open Font Licence, bundled with Borderless Studio) for everything printed: the logo lettering, books, letters, the sell sheet, business cards. The logo uses EB Garamond Medium in capitals: "BORDERLESS" spaced at 0.11 em, and "PUBLISHING" at 46 per cent of its size, in gold, spaced at 0.62 em and centred under it.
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

Tell the printer that the card, the bookmark and the slip include 3 mm of bleed and have no crop marks.

**The trim box.** Each print file also carries a trim box: a short note inside the file that tells the printer's software where the finished edge of the sheet is. It changes nothing you can see, and most printers like to have it. It is a switch, so you can leave it out: in `source/brand-details.json`, change `"printer_trim_box"` from `"on"` to `"off"` and run the script again (the last section of this page). Change it back to `"on"` in the same way.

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

Everything is made by `source/make-brand.py`: the logo files, icons, stationery and social media images from `source/logo-lib.typ`, and the booklet `brand-guidelines.pdf` from `source/guidelines.typ`. Your name, role, city, email, phone, website, ABN, tagline and a few words about the press (for the back of the bookmark) are in `source/brand-details.json`. A detail you leave empty is left out wherever it would appear. The same file holds the switch for the trim box in the print files (`"printer_trim_box"`, `"on"` or `"off"`; see Stationery). After a change, run:

    python3 01-brand/source/make-brand.py
