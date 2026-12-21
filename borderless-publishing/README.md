# Borderless Publishing: business kit

Everything needed to run Borderless Publishing as a small, honest, independent publisher in Sydney, alongside Borderless Studio (the program that makes the books).

Each document is written in Markdown (plain text you can read anywhere and keep in version control) and is also built as a Word file on the Borderless letterhead, ready to fill in, print or send.

## What is here

| Folder | Contents |
| --- | --- |
| `01-brand` | The chosen logo ("Open Pages") in every version (SVG, PNG, print PDF), with a small-size mark and ready website icons; the brand guidelines as a booklet to hand to designers and printers (`brand-guidelines.pdf`) and as notes; print-ready stationery (business card, bookmark, compliments slip, letterhead, email signature); social media images (avatar, banners, covers, link preview); and the other logo options, kept for reference (`01-brand/options`) |
| `02-agreements` | Author publishing agreement, translation, freelance services (editor, cover designer, illustrator), audiobook narration, bookshop consignment, permission request, rights reversion letters |
| `03-business` | Setup checklist for New South Wales, one page business plan, Reach First pricing policy, yearly calendar, money tracker (royalties, costs, yearly summary), invoice |
| `04-authors` | Submission guidelines, guide for authors, house style, author information form |
| `05-marketing` | Website text, email templates, press release, launch checklist, and a detailed prompt for an AI model to build the website |
| `tools` | The script that builds the Word files |

## Where to start

1. **Read `03-business/01-setup-checklist-australia.md`** and work through sections 1 and 2: the name, ABN, business name, bank account, and the questions for your accountant about tax.
2. **Fill in the rest of your details** (email, phone, ABN; the website is already in) in `01-brand/source/brand-details.json` and rebuild the brand files. Then order business cards (`01-brand/stationery/business-card-print.pdf`) and install the email signature (`01-brand/stationery/email-signature-how-to-install.txt`).
3. **The logo is chosen**: option 1, "Open Pages". Send `01-brand/brand-guidelines.pdf` to every cover designer, printer and web designer you work with, together with the files they ask for from `01-brand/logo`.
4. **Have the agreements reviewed by an Australian lawyer** before the first time you use each one. The Arts Law Centre of Australia and the Australian Society of Authors are good, affordable places to start. The drafts are a careful starting point, not legal advice.
5. **Set up the yearly calendar** (`03-business/04-yearly-calendar.md`) in your phone.

## Things only you can decide

- The royalty rate (the drafts offer authors 50 per cent of net receipts) and the length of the licence (five years, then year to year).
- Whether to stay a sole trader or form a company later.
- Your email address and phone number (the website, www.borderlesspublishing.com.au, is already in).

## Rebuilding the files

    python3 01-brand/source/make-brand.py     # logos, website icons, stationery, social images, brand guidelines booklet
    python3 tools/make-documents.py            # Word files from the Markdown

Run both from this folder (`borderless-publishing`). Both need Python 3; the first also uses the Typst program and the fonts that come with Borderless Studio, and the second needs the `python-docx` package (`pip install python-docx`). Run the first before the second after a change to the logo or your details, because the Word files carry the letterhead logo.

The print files of the stationery carry a trim box, a note inside the file that shows the printer where the finished edge is. It is a switch: `"printer_trim_box"` in `01-brand/source/brand-details.json`, `"on"` or `"off"`. Change it, then run the first line above.
