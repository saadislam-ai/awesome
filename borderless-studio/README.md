# Borderless Studio

An offline desktop studio for writing, editing, typesetting and exporting
books. It produces print interiors, covers and ebooks that follow the upload
rules of Amazon KDP, IngramSpark and Draft2Digital, so that files pass the
platform checks the first time.

Built for Borderless Publishing, Sydney.

* Works fully offline. No account, no telemetry, no cloud. The optional
  online features are switched off until you turn them on.
* Every book is a plain folder of Markdown and JSON files plus your original
  images. You can read, edit, back up and version the folder without the app.
* No platform rule is hard coded. Trim sizes, margins, spine formulas,
  printing costs and royalty rates live in editable platform rule files,
  each with a "last verified" date and the official page it came from.
* Your writing is never destroyed: autosave, crash safe saves, automatic
  snapshots, a copy of the open document kept on the computer while you
  type (offered back if the app closes before the last words are saved,
  also after the book folder was moved or renamed), and a trash at the foot of the binder to put chapters and scenes back.

## Contents

1. [What works today](#what-works-today)
2. [Install on a Mac](#install-on-a-mac)
3. [Install on Windows](#install-on-windows)
4. [Run from the source code](#run-from-the-source-code)
5. [Build the installers](#build-the-installers)
6. [Signing the installers](#signing-the-installers)
7. [How a book is stored](#how-a-book-is-stored)
8. [The publisher logo](#the-publisher-logo) and [the publisher website](#the-publisher-website)
9. [Using your own PDF files](#using-your-own-pdf-files)
10. [Updating the platform rules](#updating-the-platform-rules)
11. [Platform rules you should verify yourself](#platform-rules-you-should-verify-yourself)
12. [The optional writing assistant](#the-optional-writing-assistant)
13. [Backups and versions](#backups-and-versions)
14. [Tests](#tests)
15. [Design decisions in plain English](#design-decisions-in-plain-english)
16. [Typefaces](#typefaces)
17. [Licences of bundled material](#licences-of-bundled-material)

## What works today

The app is built in phases. After each phase it builds, runs and is usable.

| Phase | Contents | State |
| --- | --- | --- |
| 1 | Library and new book wizard, writer, binder, tracked changes and comments, snapshots, search and replace, typography cleaner with dash policy, EPUB 3 export with EPUBCheck, print interior PDF for KDP and IngramSpark trim sizes | Done |
| 2 | Book screen (details, formats, interior design with the seven templates and a live preview of real pages, front and back matter), cover builder (paperback, hardcover case, dust jacket, barcode, ebook covers, 3D picture), PDF/X-1a for print files, preflight for interiors, covers and ebooks | Done |
| 3 | Publish screen: Reach First prices for every marketplace, listing editor with KDP preview and copy and paste sheets, Thema lookup, ONIX 3.0 export, ISBN register, publishing checklist with Australian legal deposit; Bangla books from typing to print | Done |
| 4 | Word export (manuscript format and a file for stores), a manuscript for submission as a typewriter style PDF, and import of Word, PDF, Markdown, text, EPUB and Scrivener manuscripts; spellcheck (en-AU, en-GB, en-US), grammar check, style analysis and consistency check; outline, corkboard, story bible and split screen; backups, restore and optional Git history; samples, advance reader copies, in-app ebook preview and Kindle Previewer button; series manager; platform rules editor; large print checks; marketing kit; audiobook preparation; optional writing assistant (off by default) | Done |
| 5 | Books in other languages: 39 languages in the language list (French, Spanish, Arabic, German, Portuguese, Italian, Dutch, Russian, Hindi, Persian, Urdu, Hebrew, Chinese, Japanese, Korean and more); each language's own quotation marks and French spacing; Chapter, Contents and the copyright page in English, French, Spanish, German, Italian, Portuguese, Dutch, Russian, Arabic, Persian, Urdu, Hebrew, Hindi and Bangla; right to left books (Arabic, Persian, Urdu, Hebrew) bound on the right with mirrored page furniture and right to left ebooks; native digits; bundled Arabic, Hebrew and Devanagari fonts; French, Spanish, Portuguese, Dutch and Russian spellcheck | Done |

The engine also runs without the interface, from a terminal:

```
npm run cli -- build sample-book --all      build interiors, covers and ebooks of every format, with preflight
npm run cli -- build sample-book --format paperback --platform kdp --preview
                                            one format for one platform, plus a cover picture with guides
npm run cli -- word  sample-book            Word files: manuscript format, and one for stores that convert Word
npm run cli -- import draft.docx ~/Books    start a book from a Word, PDF, Markdown, text, EPUB or Scrivener file
npm run cli -- marketing sample-book        marketing copy, sell sheet and quote cards
npm run cli -- audiobook sample-book --narrator "Name"
                                            narration scripts, recording plan and pronunciation guide
npm run cli -- info  sample-book            show the structure, word counts and formats
npm run cli -- specs                        show the platform rule files and their age
npm run cli -- tools                        show which helper tools were found
```

### Where things are in the app

| Screen | What you do there |
| --- | --- |
| Library | All books; new book, bring in a manuscript, restore from a backup, add an existing folder, series |
| Write | The text with binder and inspector (details, review of changes, spelling and style check, assistant, history, search). The switch at the top changes to the outline, the index cards or the story bible; the split screen button keeps a second document in view |
| Book | Details (with the publisher logo), formats (page size, paper, ISBN, large print), interior design with live pages, front and back matter, backups and versions |
| Cover | Cover design for every format, ebook cover (also for a book that is only an ebook), 3D picture, and the IngramSpark spine width |
| Export | Interiors, covers and ebooks with their checks; samples and advance copies; the manuscript for submission (typewriter style PDF); Word files; ebook preview and Kindle Previewer |
| Publish | Ready? (what is left before each upload), prices, listing, ISBNs, checklist, marketing kit, audiobook preparation |
| Settings | Appearance, publisher details, the optional assistant, the programs the app uses and where they are, platform rules |

### Help, messages and saving

* **The rail** on the left is the order of the work. Resting the pointer on
  a button says which step it is ("Step 2: details and page design"). For
  the open book, Publish shows the number of things left before the
  upload, the same count as its Ready? tab, worked out from what the app
  already knows (nothing is built for it). While files are built, Export
  shows a small turning ring, and its pointer text says "Building 3 of 7".
* **Help** is the button with the question mark at the bottom of the rail on
  the left, or Ctrl + / (Cmd + / on a Mac), or F1. It opens a panel beside
  the screen with three parts: getting started, keyboard shortcuts, and the
  words used in this app (trim size, bleed, ISBN, BISAC, royalty and more).
  One search box looks through all three. "What is this?" links next to the
  harder settings open the panel at the right entry, and the "Go to" buttons
  in it take you to the screen and the field it talks about. The help text
  is kept in `apps/desktop/src/help/content.ts`.
* **Messages** appear at the bottom right. Each one says what happened and
  what to do. A message about something that went wrong stays until you
  close it; the others go after a few seconds, and wait while the pointer or
  the keyboard is on them. Where there is more to know, "Show details" shows
  the technical text with a button to copy it for whoever helps you.
  While a dialog is open, the messages appear inside it, above its
  buttons, so they never cover them.
* **The saved sign** at the top right of Book, Cover and Publish shows
  "Saving..." and then "Saved". If a change could not be written it shows "Not saved"
  in red: press it to see why, what to do, and "Try again".
* **A missing library folder.** If the library folder was moved or renamed,
  or is on a drive that is not connected, the app does not make a new empty
  library in its place. It shows a screen with "Look again", "Show where it
  is now" and "Start a new empty library here". Only the very first start
  makes the default library (Documents, Borderless Studio). In Settings,
  "Change..." next to the library folder points the app at another library.
* **Each book remembers** the tab that was last open on Book and on Publish,
  the listing sheet that was last shown, the format, platform and kind
  of cover last shown on Cover, the format shown in the page view of
  Interior design and whether its safe zone is shown, and the card sizes
  and paper of the marketing kit. This is kept in the app
  settings, not in the book folder.

### The Library

* **An empty library** says "Start your first book" with two equal buttons,
  **Start a new book** and **Bring in a manuscript**, and one line that names
  the five steps a book goes through (Write, Book, Cover, Export, Publish).
* **New book** asks the title, the author, the language and the kind of
  book, then where it will be published and, for a paperback, its page size
  and paper. The page size list is grouped by who prints it: both Amazon KDP
  and IngramSpark, IngramSpark only, and Amazon KDP only. When a platform
  does not take books in the chosen language (Amazon KDP takes no Bangla
  books, and no Arabic paperbacks), its box is unticked for those formats
  and a sentence says so and where the book goes instead; the box can be
  ticked again. A book with no print platform is an ebook only book: it has
  no paperback until you add one under Book, Formats, and the dialog does
  not ask for a page size. These facts come from the platform rules in
  `specs/`, not from the app.
* **The cards.** Each book has one card, even after the library folder was
  copied or moved (the old place is tidied out of `library.json`). The word
  count and the time it was last edited are read again whenever the Library
  is shown, from the newest file in the manuscript. The book's folder shows
  when the pointer rests on the card, and "Show in folder" is in its menu.
  A card works from the keyboard: Enter opens the book, and the Menu key or
  Shift + F10 opens its menu. Once an ebook cover has been made (on Cover
  or Export), the card shows it as the book's picture; until then it shows
  a plain cover with the title and the author.
* **A damaged book.** When a book's settings file (`book.json`) cannot be
  read, its card says so, says that the chapters are safe in its folder,
  and offers "Show details", "Restore from a backup..." and "Show in folder".

### Bringing in a manuscript

**Bring in a manuscript** on the Library screen makes a new book from a
manuscript file: Word (.docx), PDF, Markdown, plain text, EPUB or a Scrivener
project. The import window shows what was found (chapters, words, footnotes,
and notes on anything to check), asks the kind of book, where it will be
published and the page size, as the New book dialog does, and makes the book
only when you press **Create the book**. The original file is only read.

* **Title and author.** A paragraph in Word's "Title" style before the first
  chapter becomes the title of the book, and a "by" line under it the author.
  These win over the file name and over the file's hidden details, which
  often hold the name of whoever made the file. The window says where the
  title and the author came from. A PDF follows the same rules with its
  title page.
* **What each part becomes.** Each part found can be made a chapter, front
  matter or back matter, or be left out. Parts under 20 words are marked, as
  they are often a stray line rather than a chapter.
* **Adding chapters to a book you already have.** In Write, "Add to
  manuscript" has **Add chapters from a file...**: the chapters of the file
  are added at the end of the manuscript. An empty starter chapter is moved
  to the trash.

A Word file is always the more exact choice: it records where every
paragraph and chapter begins. A PDF only records where each letter sits on a
page, so the app rebuilds the book from the look of the pages. Use a PDF when
it is all the author has. A long PDF is read page by page and the window
shows the page it is on; a 280 page novel takes a few seconds.

What works well with a PDF:

* manuscripts saved as PDF from Word, Pages or Google Docs, and typeset
  books, including the print files this app makes
* chapters (from their headings), paragraphs, scene breaks, block
  quotations, italics, bold and footnotes, which are put back at their place
  in the text
* running heads and page numbers are left out, words split over two lines
  are joined again, and real hyphens (weather-beaten) are kept
* the copyright page and the index of a typeset book are kept for reference
  but not printed, and its contents page is left out, because the app makes
  its own

What to check after a PDF import (the import window lists what applies to
each file):

* words joined after a hyphen at the end of a line where the app had to
  guess; the window names them
* pages set in two columns: the left column is read before the right one,
  and footnotes there are not recognised
* pictures are not brought in: add them again from the original files.
  Their captions arrive as ordinary text
* underlining, small capitals and coloured text are lost
* Bangla, Arabic, Hebrew, Hindi, Thai and Tamil often come out of a PDF
  with letters in the wrong order or broken apart: treat the result as a
  rough copy and check every line
* a scan (pictures of pages) has no text to import; it first needs a text
  recognition program (OCR). A PDF locked with a password cannot be read
  either: ask for a copy without the password

### The Cover screen

* **What is shown.** The choices at the top are the format (a paperback or
  hardcover with a print platform ticked, or "Ebook (front cover only)"),
  the platform, and for a hardcover the kind of cover. The preview always
  fits the space beside the settings, also while the results of a build,
  the 3D picture and the ebook covers are shown under it.
* **A book that is only an ebook** gets the front cover alone, at the ebook
  size of the chosen shop (Amazon KDP: 1,600 x 2,560 pixels), with the same
  layout, colours, fonts and pictures. "Build ebook cover" shows the
  pictures it made. There are no paperback settings.
* **IngramSpark spine width.** IngramSpark gives the spine width only in its
  cover template, so the panel "IngramSpark spine width" on the left of the
  Cover screen says how many pages to ask the template for and where that
  number came from (your own interior PDF, or the interior last built for
  IngramSpark), opens the template generator, reads the template size from
  the template PDF and takes the spine width printed on it. The same boxes
  are on the Book screen, under Formats. Until the width is typed, the
  preview draws the spine at an estimate from the page count and says so
  once, above the preview; "Build cover file" waits for the real width.
* **Picture sizes.** Under each picture the screen gives its size in pixels
  and says whether it is large enough, before anything is built: for print,
  300 dots per inch of the part of the cover it fills; for an ebook cover,
  the size of the shop's ebook cover. The size asked for keeps the
  picture's own shape. A page of a PDF counts with the size it was turned
  into.
* **Back cover text.** "Back cover and spine" is open from the start. An
  empty "Back cover text" is filled from the description on Publish,
  Listing, and an empty "About the author" from the About the Author page
  (or the author text of the listing, or else Settings, Publisher, About
  the author). A note above the preview says where
  the words came from, and "Show the texts" goes to them; words typed on the
  Cover screen are never replaced. With no text anywhere, a notice above
  the preview says where to add it. The legend explains the orange box on
  the back: that is where the barcode goes.
* **Pictures made before a change.** After a change to the design, the
  sizes or the cover PDF, the ebook covers and the 3D picture shown under
  the preview are marked "Built before your last change", with "Make it
  again" (or "Make them again"). A 3D picture of another format, platform
  or kind of cover is not shown.
* **A mistyped ISBN** never takes the cover away. The barcode box is left
  empty and a notice above the preview names the digit that is wrong, for
  example "The paperback ISBN has a typing mistake (the last digit should
  be 7), so the barcode is left out until it is corrected.", with a button
  that opens the ISBN. Only "Build cover file" refuses until it is
  corrected.
* **Typewriter faces** have no small capitals of their own, so a title set
  in small capitals uses slightly smaller capitals for the small letters.
  The lines of a title or subtitle that wraps are spaced by the real height
  of the letters, which matters for Special Elite.

### The Export screen

* **Before you upload.** After a build, one card at the top says what is
  left: "Before you upload: 3 things to do", or "Ready to upload: every file
  passed its checks." Each problem is listed once, with the files it
  touches ("In 2 files: Amazon KDP: inside pages (interior); IngramSpark:
  inside pages (interior).") and a button that opens the place to put it
  right, for example "Open Book, Formats" on the ISBN of that format,
  "Open Publish, ISBNs", "Open Book, Interior design" or "Open Cover". A
  remark made while building is left out when a named check says the same
  thing. Optional things to look at are folded under the list. "All exports
  are finished" is said only when every file was built and passed.
* **One row for each file.** The rows are named as the platforms name the
  upload: "Amazon KDP: inside pages (interior)", "Amazon KDP: cover",
  "IngramSpark: hardcover case", and "Ebook file (EPUB) for Amazon KDP,
  IngramSpark and Draft2Digital", with a note that one file serves all of
  them. Under each row is the verdict ("Ready to upload: all 18 checks
  passed.", "You can upload this file. 1 optional thing to look at." or
  "Not ready: 1 problem to fix before you upload.") and "Show the checks
  (18)" for the detail. A cover is not built while the page count of its
  inside pages is wrong, and its row says "Not built. Fix the page count of
  the inside pages first."
* **The results are kept.** The last results of every file are saved in
  `exports/.build-results.json`, so they are still there after the app is
  closed. Each row says "Built today at 2:22 pm", and "The book has changed
  since this file was built." when the text, the settings, the cover or the
  pictures changed after it was built.
* **Building.** While files are built a bar says "Building 3 of 7: Amazon
  KDP paperback cover", with "Stop after this file" and "You can keep
  writing. The results stay here until you build again." You can go to any
  screen; at the end a message says, for example, "Finished: 7 files built,
  2 need attention."
* **Earlier files.** A new build of the same format and platform replaces
  the file of the same name. When the title of the book changed, the files
  with the earlier title in their names are moved to `exports/older`, in a
  folder named with the date, and the screen says so once: "Earlier files
  were moved to exports/older so that you cannot upload them by mistake."
  The file names stay the ones the platforms accept (letters, numbers and
  hyphens, with underscores between the parts).
* **ISBNs.** Each platform is spoken of in its own terms: a Kindle ebook
  needs no ISBN; a KDP paperback or hardcover can take KDP's free ISBN,
  which works only at Amazon; Draft2Digital offers a free one too;
  IngramSpark needs your own. In Australia ISBNs are bought from
  Thorpe-Bowker (MyIdentifiers). A mistyped ISBN is named with the digit
  that is wrong.
* **Languages.** A format a platform does not print or sell in the book's
  language is named in words ("Amazon KDP does not accept paperbacks in
  Bangla."), with what to do: "Untick Amazon KDP for this format under
  Book, Formats, and sell it through IngramSpark."
* **Ebook cover pictures.** When the front picture had to be enlarged to
  fill the ebook cover, the ebook check gives a warning with the sizes, for
  example "The front picture "front.png" is 800 x 1280 pixels. To fill the
  1600 x 2560 pixel ebook cover it was enlarged 2 times, so it will look
  blurred on the shop page.", and the size of picture to use instead, as
  the print cover check does.
* **Helper programs.** When Typst, EPUBCheck, Java or Kindle Previewer is
  missing, the message says what the program does, where to get it when it
  is optional, and to press the button again afterwards.
* **The Word manuscript** numbers its pages from the first page of text, as
  the PDF manuscript does: the title page has no number.

### The Book screen

* **Details.** When the title and subtitle together are longer than a shop
  allows, a red line under Title says so, for example "Amazon KDP allows
  200 characters for the title and subtitle together; this has 246." When
  the title is too long for one line at the top of a page, a notice says
  where it will be cut, and the field "Short title for the tops of pages"
  lets you choose the words yourself (it can also be filled in for any
  book). Removing a person shows "Removed Ann Editor, the editor." with
  "Undo".
* **Formats** (the tab was called Editions). Each paperback, hardcover and
  ebook has its own ISBN; an empty ISBN field explains what an ISBN is and
  where Australian publishers buy one, and "Choose from your ISBNs" opens
  Publish, ISBNs at that format. "Page size" is grouped by who prints it.
  When a platform does not take books in the book's language, one notice
  names the language, gives that platform's note and has a button to untick
  it, for example "Untick Amazon KDP".
* **Interior design.** The running head choices say which pages they are
  for: "Even pages (left hand) show" and "Odd pages (right hand) show"; in
  a book read from right to left the sides are the other way round, and so
  is "On an odd page" for chapter openings. Above the page view a legend
  explains the marks ("Pink: the printer allows no text or pictures here.
  Blue dashes: the edge of your text."), "Show the safe zone" switches them
  off, and the line under the pages names the platforms in full ("Smallest
  margins allowed by Amazon KDP and IngramSpark: ..."). A format that
  prints your own interior PDF shows the pages of that PDF instead.
* **The printed pages.** A running head always stays on one line: a title
  too long for that is cut at a whole word and ends with an ellipsis, or the
  short title is used. A chapter that opens with speech and a drop capital
  keeps its opening quotation mark, set smaller just before the large
  letter and inside the text, so nothing reaches into the margin the
  printer needs (also in the ebook and the Word file). Bringing such a PDF
  back in as a manuscript reads the mark and the letter as one word again.
  Chapter numbers in capitals
  print as "CHAPTER ONE". Nothing in the book prints smaller than 7 pt:
  footnotes and their numbers, the copyright page and the group names of
  the "Also by" page keep at least that size even with a small body type.

### The Publish screen

* **Ready?** is the first tab. It has one block for each platform and
  format, for example "Amazon KDP paperback", with what is still left in a
  numbered list, each with a button to the place where it is done ("Open
  Export", "Open Book, Formats", "Open Publish, Listing"). It uses the
  checks the app already runs: files not built, or older than your last
  change, failed checks, a missing author or ISBN, listing problems and
  prices that cannot be worked out. A block with nothing left says "Ready
  to upload. Files built today at 10:42 am."
* **Prices** ("Earnings per copy"). Before the first build the printing
  costs are worked out from an estimate of the page count, made from the
  word count, the page size and the design, and one line says so: "Printing
  costs are estimated from 62,498 words (about 208 pages for the
  paperback). Build the interior on Export for exact figures." "Change the
  estimate" lets you type your own. A format a platform cannot print gets
  one sentence with the reason and what to do instead of a table. The
  column headings explain themselves when the pointer rests on them, and
  the royalty and tax are said in words ("50% royalty", "includes 7% tax
  added at the checkout"). IngramSpark pays no royalty, so its rows say
  "64% share", and a line under its tables explains: "Your share of a copy:
  the list price less the wholesale discount, IngramSpark's fee and the
  printing."
* **Listing.** Above the sheet buttons, "Fix these before you send
  anything out" lists what is wrong in the book (no author, an ISBN with a
  typing mistake, a price below a shop's lowest) with buttons to fix it,
  and the sheet marks each wrong value. The description check counts words
  for every shop ("The description has 40 words. Most product pages do
  better with 150 to 300 words."), and the counter keeps the characters for
  the limit ("272 of 4,000 characters (KDP counts its formatting codes)").
  An empty "About the author" is filled from the About the Author page,
  with the note "Taken from your About the Author page. Edit it here to use
  different words.", or, when that page is empty, from Settings, Publisher,
  About the author, with the note "Taken from Settings, Publisher, About
  the author. Edit it here to use different words for this book."
  Platforms that do not take the book's language are
  left out, with a line that says so.
* **ISBNs.** The register is called "Your ISBNs", with a short explanation
  of what an ISBN is and examples that are valid ISBNs
  (978-0-6480000-0-6 and 978-0-6480000-1-3).
* **Checklist** shows only the steps of platforms each format can use.
  Its first card, "Checked by the app", holds the steps the app ticks
  itself from the same checks as Ready?: the files built with nothing left
  from their checks, a price for every marketplace, and the description.
  Each says "checked by the app", and one that is not done says what is
  left, with a button to the place to put it right. "Assign a separate
  ISBN to this format" is ticked by the app when every format has a
  correct ISBN of its own.
* **Marketing** runs the same checks before making the kit, and asks
  "Make the kit anyway?" when the sell sheet would go out without an author
  name.

### Settings

* **Tools** lists each program the app uses with its "Location" and a
  "Choose..." button, for a program installed somewhere the app does not
  look. On a Mac you can choose the app in Applications; the program inside
  it is used. EPUBCheck is its .jar file. "Use the usual one" forgets the
  choice. The choice is kept in the app settings and used from then on.
* **Publisher** holds the imprint and, under "About the author", words
  about the author that are used for every book until that book's own
  About the Author page has words: on the back cover, in the listing and
  in the marketing kit.
* **Platform rules** are described under
  [Updating the platform rules](#updating-the-platform-rules).

### What is different from the original plan

* **Grammar is checked by Harper**, an open source checker that runs inside
  the app with no connection to anything (Apache licence). It knows
  English only, in the Australian, British, American, Canadian and Indian
  varieties, and follows the spelling variety of the book. Rules that do
  not fit are switched off: its own spelling check (the app has one with
  your dictionary and the names in the story bible), the serial comma
  outside American English, and every rule that asks for a dash unless the
  book allows dashes. It adds about 8 MB to the installer. No checker
  catches everything, and some remarks will be wrong; each one is yours to
  take or leave.
* **No Bangla spelling dictionary is bundled**, because no dictionary with a
  clear licence was found. Put your own `index.aff` and `index.dic` in
  `dictionaries/bn/` inside the library folder and it is used.
* **Word files are written and read by the app itself**, not by Pandoc. Old
  `.doc` files must first be saved as `.docx`.
* **PDF/X-1a, not X-3**, is written for IngramSpark, which is what its file
  guide asks for.

## Install on a Mac

For a MacBook with Apple Silicon (M1 or later), macOS 13.3 or later.

1. Get `Borderless Studio_x.y.z_aarch64.dmg`. It is produced by the GitHub
   workflow (repository page, **Actions** tab, newest "Borderless Studio" run,
   **Artifacts** at the bottom of the page), or build it yourself, see below.
2. Open the `.dmg` and drag **Borderless Studio** to **Applications**.
3. First start. Unless the installer was signed with an Apple Developer ID
   (see [Signing the installers](#signing-the-installers)), macOS will say it
   cannot verify the app. Open **System Settings, Privacy and Security**,
   scroll down, and press **Open Anyway** next to Borderless Studio. This is
   needed once. A copy you built on the same Mac starts without this step.

Everything the app needs is inside it: the typesetting engine (Typst), the
fonts, EPUBCheck and a small Java runtime. Nothing else has to be installed.

## Install on Windows

For Windows 10 or 11, 64 bit.

1. Get `Borderless Studio_x.y.z_x64_en-US.msi` or
   `Borderless Studio_x.y.z_x64-setup.exe` from the same place as above. Both
   install the same app; the `.exe` installs for the current user without
   administrator rights.
2. Run it. Unless the installer was signed, Windows SmartScreen shows "Windows
   protected your PC". Press **More info**, then **Run anyway**.
3. Windows 11 already contains the WebView2 component the app uses. On an old
   Windows 10 computer the installer downloads it if it is missing (this is
   the only time the installer needs the internet).

## Run from the source code

You need:

* [Node.js](https://nodejs.org) 22.13 or later
* [Rust](https://rustup.rs) (stable)
* Java 17 or later, for EPUBCheck while developing (the installers bundle
  their own runtime). [Temurin](https://adoptium.net) works well.
* macOS: the Xcode command line tools (`xcode-select --install`)
* Windows: "Desktop development with C++" from the Visual Studio Build Tools
* Linux: the WebKitGTK 4.1 development packages (see the Tauri prerequisites)

Then, inside the `borderless-studio` folder:

```
npm install
npm run fetch-tools     downloads Typst and EPUBCheck (pinned versions, checksums verified)
npm run dev             starts the app with live reload
```

Other useful commands:

```
npm test                all automated tests
npm run typecheck       type checks
npm run sample          builds every format of the sample book into sample-book/exports
npm run bridge          lets the interface run in a normal browser for development
```

`npm run fetch-tools` is the only step that uses the internet. After it, both
development and the finished app work offline.

## Build the installers

On the computer you are building for:

```
npm install
npm run fetch-tools
node scripts/build-jre.mjs      optional: packs a small Java runtime into the installer
npm run build
```

The results are written to `apps/desktop/src-tauri/target/release/bundle/`:

| System | Files |
| --- | --- |
| macOS | `dmg/Borderless Studio_x.y.z_aarch64.dmg` and `macos/Borderless Studio.app` |
| Windows | `msi/Borderless Studio_x.y.z_x64_en-US.msi` and `nsis/Borderless Studio_x.y.z_x64-setup.exe` |
| Linux | `deb/`, `rpm/` and `appimage/` |

A Mac installer has to be built on a Mac and a Windows installer on Windows.
If you do not want to set up both, let GitHub do it: the workflow in
`.github/workflows/borderless-studio.yml` builds the macOS `.dmg` and the
Windows `.msi` and `.exe` on every push, and attaches them to a draft release
when you push a tag such as `borderless-studio-v0.1.0`.

If the **Actions** tab of the repository shows a button asking you to enable
workflows (GitHub does this on some forks), press it once. After that, use
**Run workflow** on the "Borderless Studio" workflow, or push a commit. The
workflow has been run on this repository: it produced the macOS `.dmg`
(about 96 MB) and the Windows `.msi` and `.exe` (about 90 MB each).

If you skip `build-jre.mjs` the app still works, but exporting ebooks then
needs a Java installed on the computer (EPUBCheck is a Java program).

The app icon is the Open Pages mark of Borderless Publishing on a navy tile.
It is drawn by `apps/desktop/src-tauri/icons/icon-source.typ`; after a change
to that file, `node scripts/make-icons.mjs` draws every icon size again (the
small sizes use the three line form of the mark, which stays clear when tiny).

## Signing the installers

The installers are ready to be signed, and they also work unsigned.

**Without any setup**

* macOS: the app gets an "ad-hoc" signature, which Apple Silicon requires for
  any program to run. Gatekeeper asks for the one time **Open Anyway** step
  described above.
* Windows: the installers are unsigned and SmartScreen asks for
  **More info, Run anyway**.

For a tool you use yourself this is enough.

**With an Apple Developer ID** (Apple Developer Program membership)

Add these repository secrets (Settings, Secrets and variables, Actions) and
the workflow signs and notarises the `.dmg`:

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | your "Developer ID Application" certificate exported as `.p12`, base64 encoded |
| `APPLE_CERTIFICATE_PASSWORD` | the password of that `.p12` |
| `APPLE_SIGNING_IDENTITY` | for example `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Apple ID, an app specific password, and the team ID, for notarisation |

To sign a local build instead, set `APPLE_SIGNING_IDENTITY` in the terminal
before `npm run build`; it replaces the ad-hoc identity.

Not yet tested, please check on the first signed build: notarisation
inspects every program inside the app, including the bundled Java runtime.
The runtime comes signed by its vendor, which Apple normally accepts. If
notarisation complains about it, build without `build-jre.mjs` and install
Java on the Mac instead.

**With a Windows code signing certificate**

Add `WINDOWS_CERTIFICATE` (the `.pfx` file, base64 encoded) and
`WINDOWS_CERTIFICATE_PASSWORD`. Certificates issued since 2023 usually live
on a hardware key or in a cloud service and cannot be exported as `.pfx`. For
those, set `bundle.windows.signCommand` in
`apps/desktop/src-tauri/tauri.conf.json` to the signing command of your
provider (Tauri documents this under "Windows code signing").

## How a book is stored

A book is a folder. Nothing in it is in a private format.

```
my-book/
  book.json              title, author, language, style rules, formats (trim, paper, ISBN, platforms)
  manuscript/
    binder.json          the order and structure of the manuscript
    *.md                 one Markdown file per scene, chapter or section
    .trash/              documents moved to the trash (listed under Trash at the foot of the binder; erased only by "Delete for good")
  images/                your original images, untouched
  cover/                 cover design and artwork
  bible/                 story bible: characters, places, timeline
  metadata/              retail listing, pricing, publishing checklist
  stats/                 writing log (daily word counts)
  snapshots/             automatic and manual copies of earlier versions of each document
  exports/               the files to upload (safe to delete, rebuilt on demand)
  .borderless/           temporary build files (safe to delete)
  README.txt             explains the folder to a future reader
```

The manuscript is ordinary Markdown with a few additions:

| You type | Meaning |
| --- | --- |
| a line of text | a paragraph: Enter starts the next one, as in Word. A blank line between paragraphs is allowed and changes nothing |
| `\` at the end of a line (Shift + Enter in the app) | a new line inside the paragraph, as in an address; two spaces at the end of the line do the same |
| `***` on its own line | scene break |
| `[^1]` and `[^1]: text` | footnote |
| `{++added++}`, `{--deleted--}`, `{~~old~>new~~}` | tracked changes (CriticMarkup) |
| `{>>a comment<<}`, `{==highlight==}` | comments and highlights |
| `::image[Caption]{src="images/map.png" alt="A map of the river" width="75%"}` | picture with a caption printed under it and a description for readers who cannot see it. "Insert a picture" on the Write screen copies a PNG or JPEG into `images` and writes this line; the editor shows the picture under it, and a click on it changes the description, caption or width (full, three quarters, half). The line itself is hidden while the cursor is on another line, as the * marks are; move the cursor onto it (arrow keys) to see and change it |
| `:::verse` ... `:::` | poetry, line breaks kept |
| `:::callout` ... `:::` | boxed note (also `note`, `tip`, `warning`) |
| `:::typed` ... `:::` | typed passage: a letter, note or telegram printed in a typewriter face (Courier Prime unless Design says otherwise), line breaks kept. The "Typed passage" button on the Write screen wraps the selected paragraphs in one |
| `:index[Term]` | index entry |
| `:sc[Small Caps]` | small capitals |
| `::pagebreak` | forced page break |

Text pasted from Word or a web page keeps its paragraphs, italics and bold;
everything else (fonts, colours, sizes, links) is left behind. A page of the
front or back matter with nothing written on it (a dedication still empty,
Acknowledgements, About the Author) is left out of every file the app
builds, and the build says so once. A page set to be built automatically
(title page, copyright page, contents) is always built from the book's
details; the Write screen says so and offers "Write this page by hand
instead".

The folder is friendly to git: text files only, stable ordering, and the
`exports` folder and the app's working files are left out by a `.gitignore`.

The app also keeps a small search index (SQLite) in its own data folder. It
is only a cache and is rebuilt from the book folders whenever needed.

## The publisher logo

Every book carries the logo of its publisher without anyone placing it by
hand.

**Which logo.** Book, Details has a "Publisher logo" setting next to the
imprint:

| Choice | What the book gets |
| --- | --- |
| Automatic | The Borderless Publishing mark when the imprint is Borderless Publishing (capitals and extra spaces do not matter), and no logo for any other imprint. This is the default, also for books made before the setting existed |
| Borderless Publishing mark | The mark, whatever the imprint is called |
| My own picture | A PNG, JPEG or PDF of your own. It is copied into the `images` folder of the book; a page of a PDF becomes a PNG of 1200 pixels on its longest side, with its clear background kept |
| No logo | Nothing, anywhere |

**Where it appears.**

* Title page: above the imprint name. The mark is 0.5 in and takes the
  colour of the text. A picture of your own is 0.55 in high and never wider
  than 40% of the text block. The logo only uses empty space on the page,
  so the page count of a book never changes because of it. Untick "On the
  title page" to leave it off.
* Spine: at the foot, with its lower edge 0.4 in above the lower edge of the
  cover. With 0.3 in or more of usable width it stands upright, at 0.85 of
  that width and never more than 0.36 in. From 0.2 in up to 0.3 in it is
  turned with the text, at 0.8 of the width. On a narrower spine, or where
  the platform allows nothing on the spine, it is left off, and the Cover
  screen and the preflight of the cover say so. The row of spine text ends 0.15 in
  before the logo, and is set smaller when it would not fit.
* Back cover: 0.32 in, at the foot, to the left of the imprint name and the
  website. It stays there on its own when the imprint name is switched off.
* Ebook: above the imprint name on the title page, as an ordinary picture on
  a white ground (`images/publisher-logo.png` inside the EPUB), which every
  reading app can show. In a night mode the picture keeps its white ground.
  Untick "In the ebook" to leave it out.

The Cover screen has two switches of its own, "Publisher logo on the spine"
and "Publisher logo on the back cover". A finished wrap picture that already
contains all the text gets no logo, like the rest of the text.

**Sizes and colours.** A size is the side of the square the mark is drawn
in; the drawing itself is about 0.97 of that wide and 0.71 high. Below 0.28 in the
simpler small-size form of the mark is used (three thicker lines in place of
four). On a cover the solid page of the mark takes the colour of the spine
and back cover text, and the lines take the accent colour when the accent is
clear against the background (a contrast of 3 to 1 or more); otherwise the
whole mark is one colour. A picture of your own is placed at the same sizes
and is never recoloured.

The mark is drawn by `resources/typst/lib/brand.typ`, with the same shapes
as the brand kit. The ebook picture is `resources/brand/publisher-logo.png`;
`npx tsx scripts/make-brand-assets.ts` makes it again from the drawing.

## The publisher website

Every Borderless Publishing book carries the website
**www.borderlesspublishing.com.au** without anyone typing it.

**Which website.** The app takes the first of these that is filled in:

1. the "Website" box on Book, Details, for a book that should show a
   different address;
2. the "Website" box on Settings, Publisher;
3. www.borderlesspublishing.com.au, when the imprint of the book is
   Borderless Publishing (capitals and extra spaces do not matter).

So a new book, a manuscript you bring in from Word or a PDF, and a book made
with an earlier version of the app all get the website. A book under another
imprint with no website typed anywhere prints none.

**Where it appears.**

* Copyright page: on its own line under "Published by Borderless Publishing,
  Sydney, Australia", in print and in the ebook. In the ebook it is a link
  that opens the site.
* Back cover: at the foot, under the imprint name and next to the logo. The
  Cover screen has a switch for it, "Website on the back".
* Last page of the ebook: a closing page with the imprint name and the
  website as a link, after everything else, so a reader who has just
  finished the book can go straight to your other books. The Word file for
  stores that convert Word files gets the same page.
* The page a sample ends with, the marketing kit, the sell sheet and the
  trade listing (ONIX) use the same address.

**The last page in print.** Book, Details has a setting, "Publisher's page at
the end": "In the ebook only" (the default), "In the ebook and the printed
book", or "No last page". The printed page has no running head and no page
number. It adds a page to the printed book, which can add a sheet of paper
and a little printing cost, so it is off for print unless you choose it.
Manuscripts for editors, samples and the audiobook script never get this
page. A format that uses your own interior PDF is printed as it is; put the
website into that file yourself.

The address is printed as people read it, without "https://" in front.

## Using your own PDF files

Files made elsewhere, by a designer or a typesetter, can be used as they are.
Every PDF chosen is copied into the book folder, so the book stays complete.

**A page of a PDF as a picture.** The front cover picture and the finished
wrap picture (Cover screen, Pictures) and the publisher logo (Book, Details)
can be a PDF. When it has more than one page, a small picture of each page
asks which one. Typst turns that page into a PNG next to the copy of the PDF
(`cover/art` or `images`): at 300 dots per inch of the printed size (for a
front picture, the largest front cover among the print formats; for a wrap
picture, the whole cover), and 1200 pixels on the longest side for a logo,
which keeps its clear background. A PDF locked with a password, or one that
cannot be read, is refused with a message that says what to ask for. Compared
with `pdftoppm` at the same resolution, the pictures have the same size,
text and fine lines are as sharp, and CMYK colours are turned into RGB a
little differently (about 8 of 255 levels on average, more in deep cyan).

**My own cover PDF.** The Cover screen has "Cover file" with "Made here" and
"My own cover PDF", for the format, platform and kind of cover chosen at the
top. It is on the Cover screen, not under Formats, because a cover PDF is
made for one platform and one page count, and that screen already shows them
with the guides of the cover the platform needs; the PDF is shown under those
guides. It is checked at once: size with bleed and spine (half a millimetre,
0.02 in, either way is accepted), one page, fonts embedded, colours where the
platform has a rule (IngramSpark: CMYK), picture resolution and the barcode
area. A wrong size is named with its cause, for example "This PDF is 11.7 x
8.75 in. For 204 pages on cream paper the cover must be 11.76 x 8.75 in: the
spine is 0.06 in too narrow." and "Ask your designer for a new file for 204
pages." The ebook cover is still made from the design on the Cover screen.

**My own interior PDF.** Book, Formats has "Interior" for each paperback and
hardcover: "Typeset from the manuscript" or "My own interior PDF". The PDF is
checked for each platform of the format: page size against the trim size
(with or without bleed), page count against the platform's limits, fonts
embedded, margins and pictures. Its page count sets the spine width of the
cover. The ebook, samples and advance reader copies are still made from the
manuscript. The page view of Book, Interior design shows the pages of your PDF
for that format, with a note that the design is not used for it.

**On export.** The Export screen lists the files that come from your own PDFs
and marks each one "Your own PDF". "Check and copy" copies it into the
exports folder under the usual name, with the report (`_preflight.txt`) next
to it. A cover PDF is copied byte for byte. An interior PDF is too, unless
the printer needs blank pages at the end (an even page count; for
IngramSpark a blank last page) or asks for links and bookmarks to be removed
(KDP); the report says what was changed. Nothing printed on a page changes.
For a book read from right to left, IngramSpark wants the pages in reverse
order. The app cannot tell which order your PDF is in, so the IngramSpark
row gives a warning with "Put the pages in reverse order": the copy is then
made with the last page first (with a blank page added at the end of the
book first when the count is odd), the row says so next to the file, and
"Keep the order of my PDF instead" undoes it.

**No PDF/X conversion.** A PDF of your own is checked, never converted. The
PDF/X-1a step the app uses for its own files converts pictures to CMYK; on a
file made elsewhere it would leave RGB text and transparency as they are, so
the file would claim to be PDF/X-1a without being it, and it could change
colours the designer chose. IngramSpark takes ordinary PDFs; its check lists
what to ask the designer for when the file has RGB colours or transparency.

Switching back is one click ("Made here", "Typeset from the manuscript"); the
PDF stays in the book folder (`own-pdfs`) for later. In `book.json` each
format may have `ownInterior` and `ownCovers`; books made before have
neither and open unchanged.

## Updating the platform rules

The rules of each platform live in `specs/`:

| File | Contents |
| --- | --- |
| `kdp.json` | Amazon KDP: trim sizes, page limits, margins, bleed, spine formulas, cover rules, printing costs, royalty rules, ebook rules |
| `ingramspark.json` | IngramSpark: the same, plus PDF/X rules, wholesale discount limits and fees |
| `draft2digital.json` | Draft2Digital ebook and D2D Print rules and fees |
| `currencies.json` | exchange rates used by the pricing calculator, with their date |
| `tax.json` | GST and VAT rates by market |
| `publishing-checklist.json` | the steps of the publishing checklist, including Australian legal deposit |
| `large-print.json` | what a large print book is checked against: type size, line spacing, alignment (from UKAAF guidance G003) |
| `audiobook.json` | audio file requirements, wording of the credits, and the reading speed used for length estimates |

Each file starts with `lastVerified` and a list of `sources` (official pages).
Each section carries a `_meta` entry: `verified` says whether the values were
confirmed on an official page, `sources` points to that page, and `note`
explains anything uncertain. The app warns when a file is older than six
months.

To change a rule:

1. Open **Settings** in the app and find the file under "Platform rules".
   Press **Open**. You see the text of the file, its sources as links, and
   the parts that are not yet confirmed against an official page.
2. Change the value. The numbers that change most have a short form above
   the text: for Currency rates one row for each currency ("1 AUD = 0.666586
   USD"); for Amazon KDP, IngramSpark and Draft2Digital the printing cost per
   book and per page for each marketplace (choose the format, the ink and
   paper, and regular or large page sizes) and what you are paid (royalty
   rates, or IngramSpark's lowest wholesale discount and its fee). A number
   changed there replaces only that number in the text. Anything else is
   changed in the text itself; the Find box above it finds a word (Enter
   goes to the next place). The app checks the file as you type and says in
   plain words what is wrong, with the line, for example "Line 2: a
   quotation mark is missing before the name." and a button that shows that
   line; a file with a mistake cannot be saved.
3. After comparing the file with its sources, press **I checked the sources
   today**. That sets the date and clears the six month warning.
4. Press **Save as my copy**. Your copy is stored in the `specs` folder of
   your library and used from then on. The file that came with the app is
   never changed: **Go back to the file that came with the app** deletes your
   copy.

From the source code you can check all platform rule files with
`npx tsx scripts/validate-specs.ts`.

The research behind the current numbers (22 to 23 November 2026), with page
by page notes, is kept in `docs/spec-research-2026-11-23/`.

## Platform rules you should verify yourself

These points could not be fully confirmed from public official pages, could
not be tried on a real Mac or Windows computer, or differ from what you set.
Where they concern a platform rule they are marked in the rule files too.

1. **IngramSpark wholesale discount of 30 per cent.** Every published minimum
   is higher: 40 per cent for the US and Canada, 35 per cent for the UK, EU and
   Australia. Check on the title setup page what your account really allows.
   The pricing calculator now uses the published lowest discount of each
   market while the discount box on Publish, Prices is empty. If you type 30
   there, it uses your 30 per cent but warns about it.
2. **IngramSpark spine width and template size.** IngramSpark publishes no
   spine formula. Take the spine width from its cover template generator for
   the exact page count and paper, and enter it on the Cover screen, in the
   "IngramSpark spine width" panel (the same boxes are on the Book screen,
   under Formats). IngramSpark also asks that the cover file keeps the document
   size of its template. When you enter that size, or let the app read it
   from the template PDF, the cover is exported on a sheet of that size with
   the cover in the centre. A real template could not be examined while this
   was written, so lay the first export over your template once and confirm
   that the trim marks line up. Without a template size the file has the
   size of the cover with bleed.
3. **KDP hardcover spine and case sizes.** The help page figures contradict
   each other, so the rule file follows the official calculator. Check the
   calculator before ordering a hardcover proof.
4. **Languages other than English.** Each store accepts its own list of
   languages, and the lists differ for ebooks and print. KDP does not
   support Bengali at all and does not print Arabic or Hindi; D2D Print
   states Latin based languages only; IngramSpark prints any language whose
   fonts are embedded. The lists are in the platform rules, the new book dialog
   and the Details tab warn you, and preflight refuses a format a store
   will not take. Check the store's current list before you publish in a
   new language. The words the app prints for you (Chapter, Contents, the
   copyright page) were translated for this app; ask a native speaker to
   read the copyright page of your first book in each language. Fonts for
   Chinese, Japanese and Korean are too large to bundle: under Book,
   Interior design, choose a font for the language that is installed on
   your computer (see "Fonts of your own"); the app copies it into the
   book.

   Books read from right to left (Arabic, Hebrew, Persian, Urdu) get a
   mirrored print cover: the front lies to the left of the spine, and the
   back cover, flaps, safe areas and barcode area move with it, while the
   lettering, the barcode and the logo are never mirrored. The spine text
   starts at the head; a switch on the Cover screen turns it the other way.
   IngramSpark gets the interior in reverse page order with an even page
   count, as its File Creation Guide asks; KDP gets the normal order. An
   interior PDF of your own is put in reverse order only when you ask for
   it on the Export screen (see Using your own PDF files). KDP
   prints right to left paperbacks only in Hebrew and Yiddish (Arabic and
   Persian only as ebooks) and no right to left hardcovers. When you set up
   the title, choose Right to left as the reading direction at KDP, and tick
   Right-to-Left Content under Print Options at IngramSpark; the Export
   screen and the publishing checklist remind you. Order a printed proof of
   the first right to left book on each platform. On screen, file and
   folder names in these scripts are kept whole, so a path always reads
   left to right, folder by folder.
5. **Price barcodes.** The five digit price add-on exists for US and Canadian
   dollars only. There is no Australian dollar code, so Australian books
   use `90000` (no price) or no add-on. The barcodes the app draws are read
   back by a scanner library in the tests, but scan the barcode on your first
   printed proof with a phone as well.
6. **Colour on covers.** Pictures for IngramSpark are converted to CMYK by
   the app, inside the 240 per cent ink limit. Screen colours that no press
   can print (very bright blues and greens) become duller. For a colour
   critical cover, order a proof before you approve the title.
7. **KDP hardcovers are not sold on Amazon Australia.**
8. **IngramSpark ebook rules and cover pixel limits.** The help centre could
   not be read; a 1600 x 2560 pixel cover is used as a safe size.
9. **Draft2Digital Print** publishes no margin rules and no spine formula;
   the values in its rule file are cautious placeholders and its own template
   decides.
10. **KDP interior colour space.** KDP states CMYK for covers only. Black text
   is exported as pure black (K only), which is correct either way.
11. **Printing costs, royalty thresholds and fees change.** They are dated in
    the platform rule files. Compare one book with each platform's own
    calculator before you set prices.
12. **Audiobook file requirements.** `audiobook.json` holds the long
    standing ACX figures (loudness, peaks, noise floor, MP3 format, room
    tone, file length), but the official page needs a web browser and could
    not be read while the file was made. The file says so itself. Compare
    it with the ACX page before you record.
13. **Large print.** The thresholds follow one guideline (UKAAF G003, read
    on the date in the file). Library services and charities may follow
    another; ask them and change the numbers.
14. **Things that could only be tested on Linux.** The installers are built
    on GitHub for macOS and Windows, but nobody has clicked through them on
    a real Mac or Windows computer yet. Check in particular: saving the
    assistant's API key (macOS Keychain, Windows Credential Manager), the
    Kindle Previewer button, Git version history, and opening exported
    files from the app.
15. **The writing assistant was tested against stand-ins, not the live
    services.** The requests to Claude and to Ollama are checked in the
    tests by a function that plays the part of each service. Press "Test
    the connection" in Settings before you rely on it.
16. **Word import guesses.** Title pages, dedications, epigraphs and
    copyright pages are recognised by their shape, and chapter titles by
    the "Heading 1" style or lines such as "Chapter Seven". A "Title" style
    paragraph before the first chapter is the title of the book; a file that
    uses "Title" for every chapter and has no "Heading 1" is split at each of
    them instead. The import dialog lists what it found before anything is
    created; read that list.

## The optional writing assistant

The assistant is switched off when the app is installed, and while it is off
the app contacts no service of any kind. Switch it on under **Settings,
Writing assistant**. There are two ways to run it:

* **A model on this computer (Ollama).** Install the free Ollama program
  from ollama.com, download a model in a terminal (for example
  `ollama pull llama3.2`), then press "Find installed models" in Settings.
  The selected text goes to that program and nowhere else.
* **Claude (online).** Make an API key in the Anthropic Console and paste it
  into Settings. The key is kept in the keychain of your computer (macOS
  Keychain, Windows Credential Manager), never in a book or settings file.
  When you press an assistant button, the passage you selected, your
  instruction and the house style of the book are sent to Anthropic under
  your own account. Nothing else from the book is sent. You pay Anthropic
  for what you use. The model is Claude Opus 5.5 unless you choose another
  in Settings. If a model wrongly declines an ordinary request, the API may
  hand it to another Claude model so that you still get an answer.

In the Writer, open the **Assistant** tab of the inspector, select a passage
(or put the cursor in a paragraph) and press Proofread, Tighten or Smooth, or
type your own instruction. The answer is compared with your text word by
word and every difference is put into the text as a tracked change signed
`{>>@ai<<}`. Nothing is replaced silently: accept or reject each change in
the Review tab. "Just answer" replies beside the text and changes nothing.
The house style of the book, including your rule about dashes, goes with
every request.

## Backups and versions

Under **Book, Backups** you can pack the whole book folder into one zip file
(with a note such as "before the big edit"), and the app makes one such
backup a day by itself when the book has changed, keeping the newest ten.
Choose a backup folder on another drive or in a synced folder. While the
backups are on the same drive as the books, the Backups tab shows a yellow
line with a button to choose another folder, and once the first automatic
backup has been made, the Library asks once, with "Choose a folder" (never
at the moment a new book is first opened).

Restoring always unpacks into a new folder and adds it to the library; it
never writes over a book. The restored copy gets its own identity, a title
such as "The Salt Road (restored copy, 14 Dec 2026)", no number in its
series, and a "Restored copy" label on its card; the message after a restore
has "Open it". "Restore from a backup..." is on the Library top bar, in each
card's menu and on the Backups tab. For a book whose settings file is
damaged there is also "Put back the settings": only `book.json` is taken
from the backup, the chapters stay as they are, and the damaged file is kept
in the book's folder. If Git is installed you can also keep a version history in the
book folder; the app runs Git only in folders you switched it on for.

## Tests

`npm test` runs the automated tests:

* margin rules by page count, bleed and page size calculations
* ISBN check digits, conversion, register rules (an ISBN is never reused)
* the Markdown dialect, tracked changes, typography and the dash policy
* the platform rule files: structure, sources, dates, and spot checks
  against the official figures
* colour conversion: paper white stays free of ink, black stays inside the
  ink limit, printable colours are reproduced within 2 delta E
* cover geometry for KDP and IngramSpark paperbacks, hardcover cases and dust
  jackets, worked out by hand from the published formulas
* barcodes: bar patterns, sizes, quiet zones; where the zbar tool is
  installed the barcode on the finished cover is read back by it
* preflight: deliberately broken files (wrong page size, text in the gutter,
  a font that is not embedded, a coarse RGB picture) must each be reported
* the Export screen's rules: the ISBN and language texts for each platform,
  build remarks left out when a named check says the same, the verdicts,
  the warning for an enlarged ebook cover picture, earlier files moved to
  `exports/older`, the saved results and when the book has changed since,
  the Word manuscript page numbers, typewriter faces in large print, blank
  pages added to a right to left book with bleed, and an interior PDF of
  your own copied in reverse page order
* pricing: printing cost, royalty (for IngramSpark, your share) and
  minimum list price for KDP (including the 50 and 60 per cent price
  thresholds), IngramSpark and Draft2Digital,
  ebook plans, tax, price endings and currency conversion, all against
  figures worked out by hand
* listing tools: KDP description limits, keyword checks, listing sheets, and
  the ONIX 3.0 export. Set the environment variable `ONIX_XSD` to the
  official reference schema file from EDItEUR and the test also validates
  the ONIX file against it (it validates; the schema is not bundled)
* a Bangla book built from start to finish, with Bangla letters in its file
  names
* crash safe saving, snapshots and the trash folder
* Word export and the importers: both Word layouts are written and read
  back (chapters, parts, footnotes, italics, pictures), Word tracked
  changes become suggestions, hand typed manuscripts without styles are
  split correctly, and the app's own EPUB is read back
* the PDF import: small PDFs made for the tests (a Word manuscript saved as
  PDF, a typeset book, a scan, a locked file, two columns, pictures, Bangla)
  for chapters, paragraphs, italics, footnotes, scene breaks, running heads
  and page numbers, hyphens and the plain messages; and the sample book's
  own print PDF, read back and compared word by word with its manuscript
  (62,817 words with none lost, added or broken; 1,133 paragraphs with none
  merged or split; all 40 footnotes and 28 scene breaks in place)
* backups: what goes into the zip, restoring into a new folder, entries
  that try to write outside the folder, the daily backup and pruning; a
  restored copy's new identity, title, series number and history; putting
  back only the settings file of a damaged book; Git history, including that
  hooks stored in a folder are not run
* the Library: one card per book after the library folder was copied or
  moved, a book kept from outside the library, the word count and edit time
  after a change, and the card of a damaged book
* the New book choices: platforms that refuse a language (Bangla, Arabic),
  an ebook only book, the page size groups and a size a ticked platform
  does not print
* the import of a title and author: a "Title" style paragraph and its "by"
  line, a Subtitle, hidden details that name someone else, a PDF title page
  over the PDF's hidden author, Chinese, Japanese and Korean text in a PDF,
  the choice for each part, and adding chapters to an existing book
* samples, advance copies and the in-app ebook preview
* the story bible (mentions in any script, wrong spellings, timeline) and
  the series manager
* the grammar check with the real checker: mistakes are found at their
  exact place past Markdown and notes, Australian spelling is accepted,
  struck out text is not checked, and no dash is ever proposed
* the platform rules editor: every shipped file is valid, dated and names
  https sources; a broken file is refused with the reason
* large print checks on a real large print build
* typewriter faces: the catalogue facts and files of Courier Prime and
  Special Elite, the settings a typewriter body face brings (and that hand
  settings are kept), a typed letter in a Garamond book (only the letter is
  printed in Courier Prime, and the ebook embeds only the styles it uses),
  books set in Courier Prime and Special Elite through EPUBCheck with no
  type below 7 pt, and the manuscript for submission (Courier Prime 12 pt,
  24 pt from line to line, the header on every page after the first)
* the marketing kit (the finished sell sheet and quote cards are measured)
  and the audiobook plan
* the screens' shared parts: plain words for errors (with the technical
  text kept for "Show details"), how long a message stays and which ones
  stay until closed, number fields that keep the last good value and say
  the allowed range, the memory kept for each book, the help search, and a
  missing library folder (never made again by itself; the first start
  still makes the default library)
* the publisher logo: old book files, the title page, the spine of a thin,
  a narrow and a wide book, the back cover, a picture of the publisher's
  own, and one small book built from start to finish with and without the
  logo (same page count, EPUB through EPUBCheck)
* the writing assistant, without any network: word by word differences as
  tracked changes, the prompts, and both services played by a stand-in,
  including a wrong key, a busy service and a declined request
* end to end exports of the sample book with the real tools. The produced
  PDFs are opened again and measured: page size, the real margins on every
  page, embedded fonts, pure black text, no transparency, PDF/X-1a markers,
  greyscale or CMYK pictures. The EPUB is run through EPUBCheck.

The sample book (`sample-book/`, about 62,000 words of placeholder text with
footnotes, images and an index, about 200 pages) is built at 5.5 x 8.5 in and
at 6 x 9 in. `npx tsx scripts/make-sample-book.ts` regenerates it.

## Design decisions in plain English

The suggested stack was Tauri, TypeScript and React with Typst for print, and
that is what the app uses. Six things differ from the suggestion, each for a
reason:

1. **No Ghostscript.** Ghostscript is the usual way to make PDF/X files, but
   its licence (AGPL) and its size make it a poor thing to bundle. Typst
   already writes clean, fully embedded, K only text, and the app finishes
   the file itself (page boxes, document information, removal of links and
   transparency, output intent). Trade-off: colour images are converted to
   CMYK by the app's own converter instead of a colour management engine.
   For black and white interiors, which is nearly all books, this makes no
   difference.
2. **No Pandoc.** Word files are read and written by the app itself, which
   keeps the installer small and avoids a 150 MB dependency. Trade-off:
   the old `.doc` format and unusual formats are not read; save them as
   `.docx` first.
3. **The editor works directly on Markdown files** (CodeMirror), and tracked
   changes are stored as CriticMarkup inside the text. Trade-off: it is not a
   page-like word processor view. Gain: the manuscript is always a plain,
   readable file, changes survive outside the app, and nothing can corrupt a
   hidden document format.
4. **SQLite is only an index.** The files in the book folder are the truth.
   The database can be deleted at any time.
5. **Spelling and grammar are checked inside the app.** Spelling uses
   Hunspell dictionaries, grammar uses Harper. Both run in the background,
   so typing never waits for them, and neither sends a word anywhere.
6. **The assistant goes through one door.** Requests to Claude are made with
   Anthropic's official library, but they leave the app through the same
   small host function as every other outside contact, which only talks to
   https addresses and to this computer. The web view itself cannot reach
   the internet. The API key lives in the system keychain.

How the layout engine is driven: the manuscript is converted to a neutral
structure and handed to Typst as data. No manuscript text is ever pasted into
typesetting code, so odd characters in a book cannot break a build. Body text
sits on a baseline grid, so lines on facing pages align.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Typefaces

The app ships a set of typefaces, and a book can also be set in any font
installed on the computer (see "Fonts of your own" below). Either way a book
prints the same on any computer: the shipped fonts are part of the app, and
a font of your own is copied into the book's folder. The Book, Interior
design tab, the cover builder and the editor setting list the shipped
typefaces in three groups:

| Kind | Typefaces |
| --- | --- |
| Serif | EB Garamond, Crimson Pro, Libre Baskerville, Noto Serif Bengali, Tiro Bangla, Amiri, Noto Serif Hebrew, Noto Serif Devanagari |
| Sans serif | Source Sans 3, Noto Sans Bengali, Noto Naskh Arabic |
| Typewriter | Courier Prime, Special Elite, X Typewriter, Veteran Typewriter, Another Typewriter |

The typewriter faces:

* **Courier Prime**: a clean typewriter face in which every letter has the
  same width, with a real italic, bold and bold italic. It is the face of
  manuscripts and screenplays and the default for typed passages.
* **Special Elite**: an old, worn typewriter with inky, uneven letters, for
  titles, letters and short passages. It has no italic and no bold, so
  emphasis is underlined, as a typist would do it. Nothing is ever slanted
  or thickened by the software.
* **X Typewriter**: a crisp typewriter with a little ink in its letters,
  every letter the same width, in regular and bold. It has no italic, so
  words in italics are underlined. It also prints Russian and Ukrainian.
* **Veteran Typewriter**: an old portable, with warm, slightly uneven
  letters of different widths. One style, so emphasis is underlined.
* **Another Typewriter**: a heavy, rough typewriter for titles, labels and
  short typed notes. It has English letters and figures only.

Courier Prime and Special Elite cover the letters of English, French,
Spanish, Portuguese and German (except the rare capital sharp s). Apart
from X Typewriter, which has Cyrillic, none of the typewriter faces has
Cyrillic or Greek letters, and none has small capitals or old style
figures; letters a face lacks are taken from Courier Prime, DejaVu Sans
Mono or EB Garamond, so nothing is ever left out.

A typewriter had no keys for curly quotation marks, long dashes or the three
dots, and some typewriter faces have none either. In such a face the sign is
typed as a typist would type it, not borrowed from another font: Another
Typewriter types straight quotation marks and three full stops, and Veteran
Typewriter types two hyphens for a long dash, one for a short dash and
three full stops. This happens only in text set in that face (a heading in
EB Garamond in the same book keeps its curly marks), in print and, when the
face is inside the ebook, in the ebook. Your text is not changed.

When the body face of a book is a typewriter face, the book is set the way
typewriter faces need: 10 pt with a line height of 1.4 (Courier Prime, X
Typewriter, and any typewriter font of your own) or 1.45 (Special Elite,
Veteran Typewriter, Another Typewriter), ragged right, without hyphens,
drop capital or small capital opening words. These values come from setting real pages at 5.5 x
8.5 in and 6 x 9 in: about 48 and 55 characters a line, and notes no
smaller than 7 pt. Each of these settings changes only while it still holds
the template's value: one you set yourself on Book, Interior design is kept.
Book, Interior design shows the new values as soon as you choose the face, and moving
back to a book face puts the template's values back. The **Typewriter** template
sets a whole book this way, with chapter titles in Special Elite.

A **typed passage** (`:::typed` in the text, or the Typed passage button on
the Write screen) prints a letter, note or telegram inside the story in a
typewriter face, set in from the left with its lines kept. Choose the face
under "Typed passages" on Book, Interior design. In the ebook it is embedded when
"Embed the book's typeface" (Book, Formats) is on, in the styles the
passages use;
otherwise the reader's own Courier is named.

The **manuscript for submission (typewriter style)** on the Export screen is
the standard manuscript format agents and publishers ask for, as a PDF:
Courier Prime 12 pt, double spaced (24 pt from line to line), one inch
margins on US Letter or A4, ragged right, every paragraph indented half an
inch. The first page has your contact details, the word count rounded to
the nearest hundred or thousand, the title and your name; every other page
has "Surname / SHORT TITLE / page number" at the top. Each chapter starts
on a new page a third of the way down, scene breaks are a centred #, and
THE END follows the last chapter. Pictures become a note in square
brackets.

### Fonts of your own

Every typeface list (Book, Interior design; the cover builder) also holds
the fonts installed on the computer, under "On this computer". The app asks
Typst, the program that sets the pages, which fonts the computer has, so the
list is exactly what can be printed.

* **Choosing one copies it into the book.** The regular, italic, bold and
  bold italic of the family (and its semibold, when it has one) are copied
  into the folder `fonts` of the book, and the book uses that copy from then
  on. The book still prints the same on any computer, a backup holds its
  fonts, and nothing changes when the font is later removed from the
  computer. The font is then listed under "In this book". A font kept in a
  collection file (.ttc), as macOS and Windows keep many of theirs, is taken
  out as a file of its own.
* **A font you have as a file** but have not installed: "Add a font from a
  file..." under Interior design, Type. TrueType and OpenType fonts are read
  (.ttf, .otf, .ttc, .otc). "Look for new fonts" lists the computer's fonts
  again after you installed one while the app was open.
* **The app reads each font** to treat it properly: whether it is a serif,
  sans serif or typewriter face, which styles it has, which scripts it
  prints, its small capitals and old style figures, and the height of its
  letters. A typewriter font of your own gets the typewriter settings, and
  a font without an italic or bold is handled as the shipped ones are
  (nothing is slanted or thickened by the software).
* **The ebook** carries your font when "Embed the book's typeface" is on,
  and the editor shows typed passages in it.
* **The editor typeface** in Settings lists the computer's fonts too. The
  editor uses them straight from the computer; nothing is copied for that.
* **Licences.** Fonts belong to their makers. Fonts that came with your
  computer or that you bought may normally be used to print books, but
  check the licence of a font before you publish a book set in it. Each font
  file says what its maker allows; when a font is marked "no embedding" the
  app tells you when you choose it and with every print file, and leaves it
  out of the ebook.
* A font the book names but that is no longer in its `fonts` folder is
  reported when a file is built, and another font stands in for it until
  you choose the font again.

## Licences of bundled material

* Fonts (EB Garamond, Crimson Pro, Libre Baskerville, Source Sans 3, Noto
  Serif Bengali, Noto Sans Bengali, Tiro Bangla, Amiri, Noto Naskh Arabic,
  Noto Serif Hebrew, Noto Serif Devanagari, Courier Prime): SIL Open Font
  Licence. The licence texts are in `resources/fonts/`.
* Special Elite (Astigmatic): Apache License 2.0, text in
  `resources/fonts/SpecialElite/LICENSE.txt`.
* X Typewriter (GGBotNet): SIL Open Font Licence, text in
  `resources/fonts/XTypewriter/OFL.txt`.
* Another Typewriter (Johan Holmdahl, 1999): public domain ("No rights
  reserved"); the notes that come with it are in
  `resources/fonts/AnotherTypewriter/LICENSE.txt`.
* Veteran Typewriter (Koczman Bálint, 2012): free for personal and commercial
  work by its maker's note, which asks that the font itself is not sold.
  The note is in `resources/fonts/VeteranTypewriter/LICENSE.txt`. It is not
  an open source licence, so read the note before you pass the app or this
  repository on to others.
* Typst: Apache 2.0. EPUBCheck: BSD 3 clause. Both are downloaded by
  `npm run fetch-tools` at pinned versions and checked against known
  checksums.
* Colour profile for print output: CC0, see `resources/icc/`.
* Thema subject categories v1.7: EDItEUR, bundled unmodified under its
  licence, see `resources/lookups/`.
* Spelling dictionaries (Australian, British and American English):
  from the Hunspell dictionary collection, MIT and BSD licences. French
  (MPL 2.0), Spanish (GPL, LGPL or MPL, used under MPL), Brazilian
  Portuguese (LGPL or MPL, used under MPL), Dutch (BSD) and Russian (BSD)
  from the LibreOffice dictionaries. The licence texts are in each folder
  of `resources/dictionaries/`.
* Harper, the grammar checker: Apache 2.0.
* Anthropic's SDK for the optional assistant: MIT.
* BISAC subject codes are not bundled. The full list needs a licence from
  BISG and may not be redistributed. You can type or paste the codes you use.
