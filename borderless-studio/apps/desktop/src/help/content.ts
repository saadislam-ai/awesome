/**
 * The words of the Help panel: getting started, the keyboard shortcuts and a
 * glossary of the publishing words the app uses. Plain data, so new entries
 * are added here and nowhere else. Every fact comes from the app itself: its
 * screens, the platform rule files in specs/ (publishing-checklist.json
 * included) and README.md.
 *
 * To link a word on a screen to its entry: <HelpLink topic="isbn" /> (from
 * help/HelpLink.tsx), or call openHelp('isbn') from help/open.ts.
 */
import type { View } from '../state/store';

export type HelpPart = 'start' | 'keys' | 'words';

export const HELP_PARTS: { id: HelpPart; label: string }[] = [
  { id: 'start', label: 'Getting started' },
  { id: 'keys', label: 'Keyboard shortcuts' },
  { id: 'words', label: 'Words used in this app' },
];

/** A button under an entry that opens the place in the app where the thing is set. */
export interface HelpGo {
  label: string;
  view: View;
  tab?: string;
  field?: string;
}

export interface HelpEntry {
  id: string;
  part: 'start' | 'words';
  title: string;
  /** Other names people may search for. */
  aka?: string[];
  /** Paragraphs. */
  text: string[];
  go?: HelpGo[];
}

export interface ShortcutEntry {
  id: string;
  part: 'keys';
  /** Where the shortcut works. */
  group: string;
  action: string;
  mac: string;
  win: string;
}

/* ------------------------------------------------------------------ */
/* Getting started                                                     */
/* ------------------------------------------------------------------ */

export const GETTING_STARTED: HelpEntry[] = [
  {
    id: 'steps',
    part: 'start',
    title: 'The five steps of a book',
    text: [
      'Open a book in the Library, then work down the buttons on the left: Write, Book, Cover, Export, Publish. Each step is explained below.',
      'You can go back to any step at any time. Everything you change is saved as you go: under the text on Write, and at the top right of Book, Cover and Publish, a small sign says "Saving..." and then "Saved". If it ever says "Not saved" in red, press it: on Write that tries again (a message says why it failed), and on Book, Cover and Publish it shows why and what to do, with "Try again".',
    ],
    go: [{ label: 'Open the Library', view: 'library' }],
  },
  {
    id: 'step-write',
    part: 'start',
    title: '1. Write',
    aka: ['editor', 'binder', 'chapters', 'scenes'],
    text: [
      'For the text of the book. The binder on the left lists the front matter, the chapters and scenes, and the back matter; the inspector on the right has the details of the open chapter, tracked changes, the spelling and style check, earlier versions and search.',
      'First thing to do: choose a chapter in the binder and start typing. The text saves itself after a short pause; the bottom right says "Saved". To add a chapter, press the + beside "Manuscript" in the binder.',
    ],
    go: [{ label: 'Go to Write', view: 'write' }],
  },
  {
    id: 'step-book',
    part: 'start',
    title: '2. Book',
    aka: ['details', 'formats', 'editions', 'interior design', 'website', 'web address', 'logo'],
    text: [
      'For everything about the book that is not the text: its details (title, author, language), its formats (paperback, hardcover, ebook, each with its page size, paper, ISBN and the platforms it goes to), the interior design with a live view of the real pages, the front and back matter, and backups.',
      'First thing to do: check the title and the author on Details, then on Formats tick the formats you want and the platforms for each.',
      'The publisher logo and the website (www.borderlesspublishing.com.au for a Borderless Publishing book) go into every book by themselves: the website is on the copyright page, at the foot of the back cover and on the last page of the ebook. To show another address in one book, type it in the "Website" box on Details.',
    ],
    go: [{ label: 'Go to Book, Details', view: 'book', tab: 'details' }, { label: 'Go to Book, Formats', view: 'book', tab: 'editions' }],
  },
  {
    id: 'step-cover',
    part: 'start',
    title: '3. Cover',
    text: [
      'For the cover of the paperback and the hardcover (back cover, spine and front cover in one piece), the ebook cover and a 3D picture of the book for websites.',
      'First thing to do: choose the format and the platform at the top, then add a front cover picture and the back cover text. "Build cover file" makes the file to upload.',
    ],
    go: [{ label: 'Go to Cover', view: 'cover' }],
  },
  {
    id: 'step-export',
    part: 'start',
    title: '4. Export',
    aka: ['build', 'files', 'checks'],
    text: [
      "For the files you upload: the interior PDF, the cover PDF and the ebook (EPUB) of every format and platform. Each finished file is checked against that platform's rules, and every problem says what to do.",
      'First thing to do: press "Build everything", then read the check results. Samples, advance reader copies, Word files and a manuscript for submission are made here too.',
    ],
    go: [{ label: 'Go to Export', view: 'export' }],
  },
  {
    id: 'step-publish',
    part: 'start',
    title: '5. Publish',
    aka: ['prices', 'listing', 'checklist'],
    text: [
      'For what you type into the platforms\' forms: prices for every marketplace, the description, keywords and categories, the ISBNs, a checklist of every step (Australian legal deposit included), a marketing kit and audiobook preparation.',
      'First thing to do: look at the Prices tab, then fill in the Listing. The listing sheet shows every field of each platform\'s form, ready to copy.',
    ],
    go: [{ label: 'Go to Publish', view: 'publish' }],
  },
  {
    id: 'import',
    part: 'start',
    title: 'Bringing in a Word file or a PDF',
    aka: ['import', 'docx', 'manuscript'],
    text: [
      'In the Library, press "Bring in a manuscript" and choose the file. This makes a new book. Word files keep their chapters (from the "Heading 1" style or lines such as "Chapter Seven"), italics, footnotes, pictures, and tracked changes and comments, which arrive as suggestions. A line in Word\'s "Title" style before the first chapter becomes the title of the book, and a "by" line under it the author.',
      'The import lists what it found before anything is made, so read that list: each part can become a chapter, front matter or back matter, or be left out, and very short parts are marked. Your original file is never changed. An old .doc file must first be saved as .docx in Word.',
      'To add the chapters of a file to a book you already have, open the book and use "Add to manuscript", then "Add chapters from a file..." in Write.',
      'A PDF works too, but a Word file is the more exact choice: a PDF only records where each letter sits on a page, so the app rebuilds the book from the look of the pages. Pictures are not brought in from a PDF, and a scan that is only pictures of pages has no text to import.',
    ],
    go: [{ label: 'Open the Library', view: 'library' }],
  },
  {
    id: 'hardcover',
    part: 'start',
    title: 'Making a hardcover',
    aka: ['hardback', 'hard cover', 'binding', 'case laminate', 'dust jacket'],
    text: [
      'On Book, Formats, find the Hardcover card and tick "Publish this format". Choose its platforms, page size and paper there, and give it its own ISBN: a hardcover needs a different ISBN from the paperback.',
      'Under Binding, choose "Printed case (case laminate)", where the cover is printed straight onto the boards, or "Case with dust jacket", a loose paper cover with flaps. KDP prints only the printed case; IngramSpark prints both.',
      'KDP prints hardcovers of 75 to 550 pages, so a short book may be too thin for a KDP hardcover. Then design its cover on the Cover screen (choose Hardcover at the top) and build its files on Export.',
    ],
    go: [{ label: 'Go to the Hardcover card', view: 'book', tab: 'editions', field: 'edition.hardcover.enabled' }, { label: 'Go to Cover', view: 'cover' }],
  },
  {
    id: 'files',
    part: 'start',
    title: "Where the book's files are kept",
    aka: ['folder', 'library folder', 'exports'],
    text: [
      'Every book is an ordinary folder. New books are made in the folder "books" inside the library folder (normally "Borderless Studio" in your Documents); a book added with "Add existing folder" stays where it is. Settings shows where the library is. The text is in the folder "manuscript", one file for each chapter or scene; your pictures are in "images".',
      'The files to upload are put in the folder "exports" of the book. Chapters, scenes and pages you move to the trash are listed under Trash at the foot of the binder on the Write screen, where you can put them back, or delete one for good when you are sure.',
      'While you type, a copy of the open document is also kept on this computer. If the app closes before your last words are saved, it offers to put them back the next time you open that document.',
    ],
    go: [{ label: 'Open Settings', view: 'settings' }],
  },
  {
    id: 'backups',
    part: 'start',
    title: 'Backups',
    aka: ['restore', 'zip', 'versions'],
    text: [
      'Under Book, Backups the whole book folder is packed into one zip file. The app also makes one backup a day by itself when the book has changed, and keeps the newest ten.',
      'Choose a backup folder on another drive or in a synced folder. Restoring always unpacks into a new folder and adds it to the library; it never writes over a book. The copy is called, for example, "The Salt Road (restored copy, 14 Dec 2026)" and has a "Restored copy" label on its card.',
      '"Restore from a backup..." is on the Library top bar, in the menu of each book card and under Book, Backups. If a book cannot open because its settings file is damaged, "Put back the settings" takes only that file from a backup and leaves the chapters as they are.',
    ],
    go: [{ label: 'Go to Book, Backups', view: 'book', tab: 'backup' }],
  },
  {
    id: 'help-links',
    part: 'start',
    title: 'Getting help on a screen',
    text: [
      'Next to some words on the screens there is a small "What is this?" link: it opens this panel at that word. Messages at the bottom right stay while the pointer is over them; "Show details" under a problem has the technical text, with "Copy details" to send it to whoever helps you with the app.',
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                  */
/* ------------------------------------------------------------------ */

const k = (group: string, id: string, action: string, mac: string, win: string): ShortcutEntry => ({ id: `key-${id}`, part: 'keys', group, action, mac, win });

export const SHORTCUTS: ShortcutEntry[] = [
  k('Everywhere', 'help', 'Open or close this Help panel', 'Cmd + /', 'Ctrl + /'),
  k('Everywhere', 'help-f1', 'Open this Help panel', 'F1', 'F1'),
  k('Everywhere', 'escape', 'Close a dialog, a menu or this panel', 'Escape', 'Escape'),
  k('Everywhere', 'tab', 'Move to the next button or field (Shift for the one before)', 'Tab', 'Tab'),
  k('Everywhere', 'menu', 'Open the menu of the item that has the focus, where it has one', 'Shift + F10', 'Shift + F10 or the Menu key'),
  k('Menus', 'menu-move', 'Move between the choices of a menu', 'Up and Down arrows', 'Up and Down arrows'),
  k('Menus', 'menu-choose', 'Choose', 'Enter', 'Enter'),

  k('Write', 'italic', 'Italic', 'Cmd + I', 'Ctrl + I'),
  k('Write', 'bold', 'Bold', 'Cmd + B', 'Ctrl + B'),
  k('Write', 'save', 'Save the document now (it also saves itself)', 'Cmd + S', 'Ctrl + S'),
  k('Write', 'undo', 'Undo', 'Cmd + Z', 'Ctrl + Z'),
  k('Write', 'redo', 'Redo', 'Cmd + Shift + Z', 'Ctrl + Y'),
  k('Write', 'select-all', 'Select the whole document', 'Cmd + A', 'Ctrl + A'),
  k('Write', 'new-paragraph', 'New paragraph', 'Enter', 'Enter'),
  k('Write', 'line-break', 'New line inside the paragraph, as in an address or a poem', 'Shift + Enter', 'Shift + Enter'),
  k('Write', 'find', 'Find and replace in this document (opens the Search tab with the selected words)', 'Cmd + F', 'Ctrl + F'),
  k('Write', 'find-next', 'Search tab: show the next match (Shift for the one before)', 'Enter', 'Enter'),
  k('Write', 'search-book', 'Search the whole book', 'Cmd + Shift + H', 'Ctrl + Shift + H'),
  k('Write', 'next-occurrence', 'Also select the next place with the selected words', 'Cmd + D', 'Ctrl + D'),
  k('Write', 'go-to-line', 'Go to a line', 'Cmd + Option + G', 'Ctrl + Alt + G'),
  k('Write', 'move-line', 'Move the paragraph up or down', 'Option + Up or Down', 'Alt + Up or Down'),
  k('Write', 'copy-line', 'Copy the paragraph above or below', 'Shift + Option + Up or Down', 'Shift + Alt + Up or Down'),
  k('Write', 'delete-line', 'Delete the paragraph', 'Cmd + Shift + K', 'Ctrl + Shift + K'),
  k('Write', 'blank-line', 'Start a new paragraph below, wherever the cursor is', 'Cmd + Enter', 'Ctrl + Enter'),
  k('Write', 'zen', 'Distraction free writing, on or off', 'F11 or Cmd + Shift + F', 'F11 or Ctrl + Shift + F'),
  k('Write', 'zen-leave', 'Leave distraction free writing', 'Escape', 'Escape'),
  k('Write', 'binder-move', 'Binder: move up and down the list', 'Up and Down arrows', 'Up and Down arrows'),
  k('Write', 'binder-fold', 'Binder: fold or unfold a part or chapter', 'Left and Right arrows', 'Left and Right arrows'),
  k('Write', 'binder-open', 'Binder: open the chosen document', 'Enter or Space', 'Enter or Space'),
  k('Write', 'binder-rename-start', 'Binder: rename the chosen item', 'F2', 'F2'),
  k('Write', 'binder-menu', 'Binder: the menu of the chosen item (rename, move up or down, leave out of exports, trash)', 'Shift + F10', 'Shift + F10 or the Menu key'),
  k('Write', 'rename', 'Binder: keep a new name (Escape keeps the old one)', 'Enter', 'Enter'),

  k('Book, Interior design', 'number-undo', 'Number field: put back the last good value', 'Escape', 'Escape'),
  k('Book, Interior design', 'number-step', 'Number field: one step up or down', 'Up or Down arrow', 'Up or Down arrow'),
  k('Book, Interior design', 'go-page', 'Page view: go to the page typed in "Go to"', 'Enter', 'Enter'),
];

/* ------------------------------------------------------------------ */
/* Words used in this app                                              */
/* ------------------------------------------------------------------ */

const w = (id: string, title: string, text: string[], extra: Partial<HelpEntry> = {}): HelpEntry => ({ id, part: 'words', title, text, ...extra });

export const GLOSSARY: HelpEntry[] = [
  w('isbn', 'ISBN', [
    'The 13 digit number that identifies a book in shops and libraries. Each format (paperback, hardcover, ebook) needs its own ISBN. A new price, a new cover or a corrected reprint keeps its number; a new format or a substantially revised edition needs a new one.',
    'In Australia ISBNs are bought from Thorpe-Bowker, on its MyIdentifiers website. After you use one, register the title details against it there, so the book appears in Books in Print.',
    'Free ISBNs: KDP can assign a free ISBN to a paperback or hardcover, but that number can then only be used at KDP. A Kindle ebook does not need an ISBN. Draft2Digital can assign a free one. IngramSpark needs your own ISBN.',
  ], { aka: ['Thorpe-Bowker', 'MyIdentifiers', 'free ISBN'], go: [{ label: 'Go to Publish, ISBNs', view: 'publish', tab: 'isbn' }, { label: 'Go to Book, Formats', view: 'book', tab: 'editions' }] }),
  w('trim-size', 'Trim size (page size)', [
    'The size of the printed page after the book is cut, for example 5 x 8, 5.5 x 8.5 or 6 x 9 inches. Each platform offers its own list of sizes, and the size sets how many pages the book has and what it costs to print.',
  ], { aka: ['page size', 'trim'], go: [{ label: 'Go to Book, Formats', view: 'book', tab: 'editions' }] }),
  w('bleed', 'Bleed', [
    'Extra picture beyond the edge of the page, cut off when the book is trimmed, so that a picture that runs to the edge has no white line. KDP and IngramSpark both use 0.125 in (3 mm) of bleed on the top, bottom and outer edge.',
    'Only switch bleed on for a format when pictures in the text run to the edge of the page: the file is then slightly larger than the trim size. Covers always have bleed.',
  ], { go: [{ label: 'Go to Book, Formats', view: 'book', tab: 'editions' }] }),
  w('spine', 'Spine', [
    'The narrow back of the book between the front and the back cover, which shows on a shelf. The app puts the title, the author, the imprint and the publisher logo on it when the book is thick enough: KDP allows text on the spine of a paperback from 80 pages, IngramSpark from 48 pages.',
  ]),
  w('spine-width', 'Spine width', [
    'How thick the book is, worked out from the page count and the paper. KDP publishes a formula (for example 0.0025 in a page on cream paper), so the app works it out.',
    "IngramSpark publishes no formula: ask its cover template generator for a template for your exact page count, size and paper, and type the spine width it gives on the Cover screen, in the \"IngramSpark spine width\" panel on the left (the same boxes are under Book, Formats). The app can also read the size from the template PDF.",
    'Until the width is typed, the Cover screen draws the spine at an estimate from the page count, so you can already see the design. The cover file is made once the real width is there.',
  ], { go: [{ label: 'Go to Cover', view: 'cover' }, { label: 'Go to Book, Formats', view: 'book', tab: 'editions' }] }),
  w('safe-area', 'Safe area', [
    'The part of a page or cover where text and important pictures must stay, so that nothing is cut off or lost in the fold. On the page view of Interior design, tick "Show the safe zone": pink shades the border where the printer allows no text or pictures, and blue dashes mark the edge of your text.',
    'Inside the book, KDP asks for at least 0.25 in at the top, the bottom and the outer edge (0.375 in with bleed), and a wider inside margin the more pages there are; IngramSpark asks for 0.5 in on every side. On a cover the safe area is 0.125 in inside the cut edge (0.25 in on an IngramSpark or Draft2Digital paperback); the Cover screen shows it as green dashes.',
  ], { aka: ['safe zone', 'margins', 'gutter', 'inside margin'] }),
  w('barcode', 'Barcode', [
    'The bars on the back cover that shops scan, made from the ISBN (an EAN-13 barcode). KDP prints its own barcode in a 2 x 1.2 in box at the lower right of the back cover when the file has none. IngramSpark requires one.',
    'The five digit add-on after the barcode carries a price in US or Canadian dollars only. Australian books use 90000, which means no price, or no add-on. Never put an Australian dollar price in the barcode.',
  ], { aka: ['EAN-13', '90000', 'price add-on'] }),
  w('interior', 'Interior', [
    'The inside pages of the printed book, as one PDF file for each format and platform. The Export screen makes it from your text and the interior design.',
  ], { go: [{ label: 'Go to Book, Interior design', view: 'book', tab: 'design' }] }),
  w('cover-wrap', 'Cover wrap', [
    'The cover of a printed book as one piece: back cover, spine and front cover side by side, with bleed around it (and, for a hardcover, the part that folds round the boards). Its width depends on the spine width.',
    'A "finished wrap picture" on the Cover screen is a complete cover from a designer, made for this exact size.',
  ], { aka: ['wrap', 'full cover'] }),
  w('case-laminate', 'Case laminate (printed case)', [
    'A hardcover whose cover is printed straight onto the boards, with a glossy or matt finish and no paper jacket. At IngramSpark the printed cover folds 0.625 in round each edge of the boards.',
  ], { aka: ['printed case', 'hardcover'] }),
  w('dust-jacket', 'Dust jacket', [
    'A loose paper cover wrapped round a hardcover, with flaps folded inside the front and back cover. At IngramSpark each flap is 3.25 in wide. The Cover screen has a text for each flap.',
  ], { aka: ['jacket', 'flaps'] }),
  w('epub', 'EPUB', [
    'The file format of ebooks. The app makes the EPUB of each ebook and checks it with EPUBCheck, the standard ebook checker. KDP, Draft2Digital and IngramSpark accept EPUB files.',
  ], { aka: ['ebook', 'EPUBCheck'] }),
  w('pdf-x', 'PDF/X (print-ready PDF)', [
    'A strict form of PDF made for printing presses: every font is inside the file and the colours are those of printing ink. IngramSpark asks for PDF/X-1a, and the app writes its files that way. KDP takes an ordinary PDF.',
  ], { aka: ['PDF/X-1a', 'print-ready'] }),
  w('front-matter', 'Front matter', [
    'The pages before the story begins: half title, title page, copyright page, dedication, epigraph, contents, foreword, preface, introduction and prologue. Choose them under Book, Front and back matter, or with the + beside "Front matter" in the binder.',
  ], { go: [{ label: 'Go to Book, Front and back matter', view: 'book', tab: 'matter' }] }),
  w('back-matter', 'Back matter', [
    'The pages after the story: epilogue, afterword, acknowledgements, about the author, also by the author, a note to readers, reading group questions.',
  ], { go: [{ label: 'Go to Book, Front and back matter', view: 'book', tab: 'matter' }] }),
  w('half-title', 'Half title', [
    "The first page of a printed book, with only the book's title on it, before the full title page. The app makes it from the book details.",
  ]),
  w('running-head', 'Running head', [
    "The line at the top of the pages inside a chapter, often the author's name on even pages and the book title on odd pages. Set it under Interior design, Running heads and page numbers.",
    'A running head always stays on one line. A title too long for that is cut at a whole word and ends with "...". To choose the words yourself, type a "Short title for the tops of pages" under Book, Details.',
  ], { aka: ['header', 'running heads'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.runningHeads' }] }),
  w('drop-capital', 'Drop capital', [
    'A large first letter at the start of a chapter that sinks 2, 3 or 4 lines into the paragraph, as in many novels. Switch it on under Interior design, Chapter openings.',
  ], { aka: ['drop cap'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.dropCap' }] }),
  w('small-capitals', 'Small capitals', [
    'Capital letters drawn at the height of small letters, LIKE THIS but smaller. Books use them for the first words of a chapter, for running heads and for chapter numbers. In the text, :sc[Words] prints words in small capitals.',
  ], { aka: ['small caps'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.chapter.leadIn' }] }),
  w('old-style-figures', 'Old style figures', [
    'Book style numbers: numbers that sit like small letters, some reaching below the line, as in older books. Ordinary numbers are all as tall as capitals. Typewriter faces have no old style figures.',
  ], { aka: ['oldstyle', 'numbers'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.oldstyleFigures' }] }),
  w('own-fonts', 'Fonts of your own', [
    'A book can be set in any font installed on this computer, as well as in the fonts that come with the app. In every typeface list (Book, Interior design; Cover) your fonts are under "On this computer".',
    'When you choose one, the app copies it into the folder "fonts" of the book. From then on the book uses that copy, so it prints the same on any computer, and a backup of the book holds its fonts. The font is then listed under "In this book". To stop using a font, choose another one; you may then delete its files from the "fonts" folder.',
    'A font you have as a file but have not installed: press "Add a font from a file..." under Interior design, Type. The app reads TrueType and OpenType fonts (.ttf, .otf, .ttc).',
    'Fonts belong to their makers. Fonts that came with your computer or that you bought may normally be used to print books, but check the licence of a font before you publish a book set in it. If the maker has marked a font "no embedding", the app tells you, and leaves it out of the ebook.',
    'A typewriter font that has no curly quotation marks, no long dash or no three dots types straight marks, two hyphens or three full stops in their place, as a typist would.',
  ], { aka: ['installed fonts', 'typeface', 'typewriter', 'my fonts', 'ttf', 'otf'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.fonts' }, { label: 'Go to Cover', view: 'cover' }] }),
  w('widows-orphans', 'Widows and orphans', [
    'A single line of a paragraph left alone at the top of a page (a widow) or at the bottom of a page (an orphan). "Avoid widows and orphans" on Interior design moves lines so that this does not happen.',
  ], { aka: ['widow', 'orphan'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.widowsOrphans' }] }),
  w('scene-break', 'Scene break', [
    'A pause inside a chapter, where the story jumps in time or place. Type *** on a line of its own, or press the scene break button on Write. Interior design chooses how it prints: a blank space, three asterisks, an ornament or a short rule.',
  ], { aka: ['***', 'fleuron', 'asterism'], go: [{ label: 'Go to Interior design', view: 'book', tab: 'design', field: 'design.sceneBreak' }] }),
  w('bisac', 'BISAC subject', [
    'The subject categories American shops use to shelve a book, each with a code such as FIC019000 (FICTION / Literary). IngramSpark and Draft2Digital ask for them. The full list is licensed and cannot come with the app: look the code up at bisg.org and type it on Publish, Listing.',
  ], { aka: ['subject', 'category', 'categories'], go: [{ label: 'Go to Publish, Listing', view: 'publish', tab: 'listing', field: 'listing.bisac' }] }),
  w('thema', 'Thema subject', [
    'The international subject categories, used by shops outside the United States and in the ONIX file. The full Thema list comes with the app: search it on Publish, Listing.',
  ], { go: [{ label: 'Go to Publish, Listing', view: 'publish', tab: 'listing', field: 'listing.thema' }] }),
  w('onix', 'ONIX', [
    'The standard data file that tells distributors and shops about a book: title, author, ISBN, prices, subjects and description. "Write all sheets and ONIX" on Publish, Listing makes one.',
  ]),
  w('keywords', 'Keywords', [
    'Words and phrases readers type into the store search, which help them find the book. KDP has 7 keyword fields. Use phrases readers type, and do not repeat words from the title.',
  ], { go: [{ label: 'Go to Publish, Listing', view: 'publish', tab: 'listing', field: 'listing.keywords' }] }),
  w('list-price', 'List price', [
    'The price you set for the book in each marketplace. In some marketplaces the reader pays tax on top of it; the Prices tab shows what the reader pays.',
  ], { aka: ['price'], go: [{ label: 'Go to Publish, Prices', view: 'publish', tab: 'prices' }] }),
  w('royalty', 'Royalty', [
    "The share of the list price the platform pays you for each copy sold. For a KDP paperback in the United States it is 50% of the list price below USD 9.99 and 60% from USD 9.99, less the printing cost. KDP ebooks earn 35% or 70%, depending on the price and the marketplace.",
    'IngramSpark pays no royalty: your share of a copy is the list price, less the wholesale discount, the printing cost and a small fee. Draft2Digital pays a royalty, as KDP does.',
    'The Prices tab works out what each copy earns. The rates are read from the platform rule files: compare one price with the platform\'s own calculator before you publish.',
  ], { aka: ['earned per copy', 'earnings', 'your share'], go: [{ label: 'Go to Publish, Prices', view: 'publish', tab: 'prices' }] }),
  w('printing-cost', 'Printing cost', [
    'What the platform charges to print one copy, taken out of the price before you are paid. It grows with the page count and is higher for colour ink and large page sizes.',
  ], { go: [{ label: 'Go to Publish, Prices', view: 'publish', tab: 'prices' }] }),
  w('expanded-distribution', 'Expanded Distribution', [
    'A KDP choice that offers your paperback to other shops and libraries, for a royalty of 40%. If the same book with the same ISBN is also at IngramSpark, keep Expanded Distribution switched off: using both platforms for one ISBN is only possible that way, because IngramSpark already supplies the other shops.',
  ], { aka: ['KDP'], go: [{ label: 'Go to Publish, Checklist', view: 'publish', tab: 'checklist' }] }),
  w('wholesale-discount', 'Wholesale discount (IngramSpark)', [
    'The share of the list price IngramSpark gives to the shops that buy your book. The published lowest discounts are 40% for the United States and Canada and 35% for the United Kingdom, the European Union and Australia; the title setup page shows what your account allows. A lower discount keeps the price lower.',
    'While the box on Publish, Prices is empty, each market uses its published lowest discount. Type a number only if your account uses a different one.',
    'What you earn from a copy is the list price, less the discount, less the printing cost and a small distribution fee.',
  ], { aka: ['discount'], go: [{ label: 'Go to Publish, Prices', view: 'publish', tab: 'prices', field: 'pricing.ingramDiscount' }] }),
  w('returns', 'Returns (IngramSpark)', [
    'Whether shops may send unsold copies back for a refund. Accepting returns can cost you the printing of every returned copy, so the listing sheet suggests "No".',
  ]),
  w('arc', 'Advance reader copy', [
    'The whole book given to reviewers before it is published, marked "Advance reader copy. Not for sale." It is made on the Export screen and is not a file for a store.',
  ], { aka: ['ARC', 'review copy'], go: [{ label: 'Go to Export', view: 'export' }] }),
  w('reach-first', 'Reach First pricing', [
    "The app's way of pricing: every price starts at the lowest amount each platform accepts, so the book costs readers as little as possible. The publisher and the author each choose what they want from a copy, and either can choose nothing.",
  ], { go: [{ label: 'Go to Publish, Prices', view: 'publish', tab: 'prices' }] }),
  w('platform-rules', 'Platform rules (rule files)', [
    "Every platform number the app uses (page sizes, margins, spine formulas, printing costs, royalty rates) is kept in a rule file for each platform, with the date it was last checked and the official pages it came from. The app warns when a file is more than six months old.",
    'Settings, Platform rules opens each file. After you compare it with its sources and correct what changed, press "I checked the sources today" and "Save as my copy". The file that came with the app is never changed.',
  ], { aka: ['spec files', 'rules'], go: [{ label: 'Open Settings, Platform rules', view: 'settings', field: 'settings.platformRules' }] }),
  w('check-results', 'Check results', [
    "The Export screen checks every finished file against the platform's rules. \"Ready to upload: all 7 checks passed\" (or another number) means every check passed. \"Ready to upload. 2 optional things to look at\" (on a single file: \"You can upload this file. 2 optional things to look at\") means it can be uploaded but something deserves a look. \"Not ready\" counts the problems that must be fixed first.",
    'Each problem says what to do. "Show in manuscript" opens the place in the text.',
  ], { aka: ['preflight', 'checks', 'not ready'], go: [{ label: 'Go to Export', view: 'export' }] }),
];

/** Every entry, for looking one up by id. */
export const ALL_ENTRIES: (HelpEntry | ShortcutEntry)[] = [...GETTING_STARTED, ...SHORTCUTS, ...GLOSSARY];

export function helpEntry(id: string): HelpEntry | ShortcutEntry | undefined {
  return ALL_ENTRIES.find((e) => e.id === id);
}
