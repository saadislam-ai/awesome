# ManuscriptForge

An offline book improvement and editing studio for publishers, for Windows and macOS. By Dr. Saad Islam.

**Status: all six milestones are built.** You can import manuscripts, manage a library, edit, keep a full version history, and have an AI model analyse a book, proofread it, line edit it, carry out a developmental edit and lengthen it. Every change is a tracked suggestion that you approve. Manuscripts from new authors are assessed, decided on and answered with a letter, all on record. The AI runs on your own computer. A cloud AI can be used instead, but only if you switch it on.

Read [Known limits](#known-limits) before relying on it: it says plainly what has been tested and what has not.

## What works today

- **Import** Word (.docx), plain text, Markdown, RTF, EPUB and text-based PDF. Headings, bold, italic, underline, scene breaks, lists and quotes are kept.
- **Chapter detection** from headings, "Chapter 1" style lines (in many languages) or page breaks, with a review screen where you can split, join and rename chapters before the book is added.
- **Library** with two shelves (My Books, New Author Submissions), search across titles and the full text of every book, filters, tags and sorting.
- **Editor** with autosave, undo and redo, live word counts, chapter management and a distraction-free mode.
- **Version history.** The original import is locked and always kept. Named snapshots, automatic snapshots, preview, compare any two versions, and one-click restore that can itself be undone.
- **Local AI editing.** A language model runs on your own computer through llama.cpp. Four kinds of edit: proofread, line and copy edit, developmental edit, and expand and lengthen, each at light, medium or heavy strength, for a whole book, chosen chapters or one chapter (and selected paragraphs for the first two).
- **Plan first.** A developmental edit and an expansion never start by writing. The AI first draws up a plan: a list of steps, each tied to a chapter and a place, with a length and a reason. You reword steps, change lengths, skip some, add your own and answer the AI's questions. Only the steps you approve are carried out.
- **Developmental edit.** Planned from the full analysis of the book: restructure, pacing, plot and continuity fixes, character and arc, openings and endings, cuts, missing material, and moving a chapter. Chapters without an approved step are not touched. In the chapters that are, the AI may reword paragraphs, cut them and add new ones, and each of those is a separate suggestion.
- **Expand and lengthen.** Set a target ("grow the book to 90,000 words" or "add 20% to each chosen chapter"). The plan says where to add what: new scenes, deeper description, thoughts and feelings, dialogue (fiction), examples, stories, fuller explanations, sub-sections (non-fiction), and whole new chapters where the book has a gap. The plan is told that length must come from substance, and tells you when it found less worth adding than the target needs, rather than padding. New text is written in the author's voice from the Voice Profile and Book Bible, long pieces in consecutive parts.
- **Checks on new text.** Every piece the AI writes is checked for names that are not in the book, wording lifted from the chapter (padding), sentence rhythm unlike the author's, a change of point of view or tense, length far from what was planned, and contradictions with the Book Bible. Anything found is shown as a warning on the suggestion. If the AI was unsure about something, its question is shown too.
- **Non-fiction: no invented facts.** The AI is told never to invent facts, statistics, quotations or sources. On top of that, the app itself marks every sentence of AI-written text that states a figure, a date, a quotation or a source with a visible **[VERIFY]**. The **Fact check** tab lists them all. A mark is removed only when you say you have checked the claim. Export warns you while any are left.
- **Children's books.** An expansion is held to the usual length of the book's format (a picture book stays a picture book) unless you choose "Extend to chapter-book length". New sentences that run longer than the book's own are flagged.
- **Review.** Nothing in the book changes until you accept it. Every proposed change is shown as a tracked change, inline or side by side, by word, sentence or paragraph. New paragraphs and cut paragraphs are shown as such and accepted or rejected whole. Accept, reject, undo, edit the proposal, or have the AI redo it with a note. Accept or reject in bulk by kind of change (spelling, punctuation, wording and so on).
- **Safety checks.** Each proposal is checked for changed names, changed numbers, lost italics, changed quotation marks and suspicious length changes, and flagged for you. Replies that cannot be trusted are discarded and the author's text is kept.
- **Model manager.** Detects memory and graphics card, recommends models that fit, downloads them (with pause and resume), loads them and measures their speed.
- **Analysis, quick check.** Runs by itself when a book is imported and takes about a second even for a 300,000-word book, with no AI: word, sentence and chapter counts, reading level (school grade and reading ease for English, LIX for every language), share of dialogue, a pace estimate per chapter, and language findings such as repeated words and phrases, overlong sentences, filler, adverb and passive overuse, clichés, doubled words and tense slips. Children's books also get reading age, fit to the usual length of the format, rhyme and refrains.
- **Analysis, full.** The AI model reads the book passage by passage, keeping a running summary so that it knows what came before, and then assesses the whole. Fiction: structure, plot holes, continuity, point of view, pacing and tension by chapter, character arcs, showing versus telling, openings and endings. Non-fiction: order and flow of the argument, gaps, repetition between chapters, claims that need support, missing examples. Children's books: fit for the age group, read-aloud rhythm. It can be paused, resumed and stopped, and survives closing the app.
- **Dashboard.** Scores, charts by chapter (tension, length, pace, reading level, dialogue), strengths and a ranked list of what to fix first. Every finding has an importance, an explanation, a suggestion and a **Show in text** button that opens the chapter with the words selected. Findings can be filtered and dismissed.
- **Book Bible.** Characters (with other names, descriptions and arcs), relationships, places, timeline, special terms, themes, point of view, tense, tone and a Voice Profile of how the author writes. It is filled in by the full analysis, can be edited by hand (your corrections are kept when the analysis runs again), is shown beside the editor, and is given to the AI with every later editing request so that names, facts and voice stay consistent.
- **Reports.** The whole analysis as a PDF or Word document, with the charts, ready to file or send to an author.
- **Submissions pipeline.** The New Author Submissions shelf counts manuscripts by decision (Under Review, Needs Work, Accept, Decline), shows how long each has waited and its assessment score, and sorts by either. An accepted manuscript moves to My Books with one click, and its record goes with it.
- **Submission assessment.** At the end of the full analysis of a submission the AI writes an assessment: an overall score out of 100, a verdict, strengths, weaknesses, notes on genre, readership and fit with what you publish, the editing effort (light, medium or heavy) and a recommendation. Beside it stand facts the app counted itself: the length against what is usual for the genre, and the editing effort the findings point to. Every field can be changed by hand, and the decision is always yours.
- **Letters to authors.** Three kinds (ask for a revision, accept, decline) in three tones (encouraging, direct, kind, which with "decline" is a kind rejection). A letter can start from a plain template, which needs no AI, or be written by the AI, and then be rewritten with a note ("shorter") or edited by hand. Letters use only what the assessment says. Each is checked for blanks left unfilled, for a message that contradicts your decision, and for mentions of money or contract terms. Copy it, or save it as Word, PDF or text: the app never sends anything.
- **Record.** Each submission keeps a dated history: received, assessed, each decision, each letter drafted, each letter you mark as sent.
- **Publisher settings.** Your name and publishing house sign the letters, and a description of what you publish is what submissions are judged against.
- **Cloud AI, if you want it.** One switch in Settings changes from the local model to a cloud model, with your own API key: Claude (Anthropic), or any service that speaks the OpenAI API. The sidebar always shows which mode is on and where text would go. The app asks before a book is sent to a provider for the first time, and a book can be locked so that it never is. The key is kept in the keychain of your operating system. See [Cloud mode](#cloud-mode).
- **Overnight run.** Choose several books and what to do with each (full analysis, proofread, line edit, or analysis then line edit), press start and leave. The run uses the largest model you have, works through the books one after another, keeps the computer awake, and carries on by itself if the app or the computer is restarted. Everything it produces waits for your review.
- **Other languages.** The language of a book is detected at import. Every edit stays in the language of the passage, including a chapter or a long quotation in another language than the rest of the book. The app warns you before an edit when the model in use is weak in the language of the book, and says what to use instead.
- **Translation helper.** A rough working translation of a chapter, for reading a submission in a language you read more easily or as a first draft for a translator. It is saved as a separate book marked "machine draft". The manuscript is never changed.
- **Project files.** "Save as a project file" writes one book with all its versions, notes, Book Bible and (for a submission) its assessment, letters and record into a single `.mfbook` file. Import that file on another computer to carry on there.
- **Help** inside the app, opened from the sidebar or with F1: one short page per part of the app.
- **Export** to Word (clean, or with real tracked changes against any earlier version), EPUB, PDF, Markdown and plain text.
- **Per-book instructions and a reusable style guide** that the AI follows.
- **Themes** (light, sepia, dark), adjustable manuscript font, size and line width.
- **Safety.** Daily automatic backups, the original file stored untouched, and no network use except when you choose to download a model or switch on cloud mode.

## Run it on Windows 11

Install these once:

1. **Node.js 22 LTS**: `winget install OpenJS.NodeJS.LTS`
2. **Rust**: `winget install Rustlang.Rustup`, then open a new terminal and run `rustup default stable`
3. **Visual Studio C++ Build Tools**: `winget install Microsoft.VisualStudio.2022.BuildTools`, then in the installer tick **Desktop development with C++**
4. **WebView2** is already part of Windows 11. On Windows 10, install the "Evergreen" runtime from Microsoft.

Then, in the `manuscriptforge` folder:

```
npm install
npm run engine:fetch # download the AI engine (llama.cpp) for this computer, once
npm run app:dev      # run the app with live reload
npm run app:build    # build the installers
```

The first build compiles the Rust shell and takes several minutes. Installers land in `src-tauri/target/release/bundle/` (`nsis/*.exe` and `msi/*.msi`).

If something does not work:

- `npx tauri info` lists what Tauri found on the computer and marks what is missing.
- "link.exe not found" or errors mentioning MSVC mean step 3 was skipped or the C++ workload was not ticked.
- Run the commands in a terminal opened *after* installing Rust, so that `cargo` is found.
- `npm run engine:fetch` needs the internet once. Without it the app still builds and runs, and you can point it to a llama.cpp folder of your own in Settings.

## Run it on macOS

```
xcode-select --install
brew install node rustup-init && rustup-init -y
npm install
npm run engine:fetch
npm run app:dev
npm run app:build    # creates a .dmg in src-tauri/target/release/bundle/dmg/
```

## Setting up the AI

1. **Engine.** `npm run engine:fetch` downloads llama.cpp into `src-tauri/resources/llama/`. On Windows it fetches the **Vulkan** build, which uses AMD, NVIDIA and Intel graphics cards alike (nothing here depends on NVIDIA's CUDA), plus a processor-only build as a fallback. On macOS it fetches the Metal build. Installers built afterwards include the engine.
2. **Model.** Open the app. The first-run screen (also under **Settings, AI editor**) shows your memory and graphics card and lists models with a note on how each would run. Press **Download** on the recommended one, or **Add a model file** if you already have a `.gguf` file.
3. **Load and try.** Press **Load**, wait for "ready", then **Run a sample edit**.

For a 24 GB graphics card, good choices are Gemma 3 27B or Qwen2.5 32B for everyday editing, Qwen2.5 14B or Gemma 3 12B for fast proofreading, and Llama 3.3 70B for slow overnight work (it runs partly on the processor). Any other chat model in GGUF format works too.

**Using your own llama.cpp build** (for example the ROCm/HIP build for AMD cards): download it from the llama.cpp releases page, then choose its folder under **Settings, AI editor, Use llama.cpp from another folder**.

**How it stays private.** The engine is a separate program on your computer. It listens only on the loopback address, on a random port, with a random key that only the app knows, and it is started with networking switched off. The app talks to it through its Rust shell, never over the internet.

## Using the app

The same guide is inside the app under **Help** (F1).

1. **Import.** In the Library press **Import manuscript**, or drop a file on the window. Check the chapters on the review screen, then add the book. Choose the New Author Submissions shelf for a manuscript you are considering.
2. **Understand the book.** Open it and go to **Analysis**. The quick check is already there. **Run the full analysis** to have the AI read the whole book and fill in the Book Bible. Correct the Bible where it is wrong: every later edit follows it.
3. **Improve it.** In the editor press **Improve with AI** and choose the kind of edit and its strength. A proofread or line edit starts at once. A developmental edit or an expansion first shows you a plan under **Review, Plans**: change it, then approve.
4. **Review.** Under **Review** every proposal is a tracked change. Accept, reject, edit by hand or have it redone with a note. For non-fiction, clear the **Fact check** tab before you export.
5. **Submissions.** After the full analysis of a submission, the **Assessment** tab has the score and recommendation. Set your decision there, and write to the author from the **Letter** tab.
6. **Overnight.** In the Library press **Overnight run**, tick the books, choose the task, start, and go home.
7. **Export** from the **Export** screen, clean or with tracked changes.
8. **Keep it safe.** Name a version (Ctrl+Shift+S) before big changes. Use **Save as a project file** on a book's menu in the Library to move one book to another computer.

Rules for one book go under **Rules** in the editor's side panel. Rules for all your books go in the style guide under **Settings**.

## Cloud mode

Cloud mode is optional. The app is complete without it.

**Setting it up.** Open **Settings, AI editor** and choose **Cloud AI**. Then:

- **Claude (Anthropic):** create an API key at console.anthropic.com, paste it and press **Save the key**, then **Test the connection**. The model is `claude-opus-5-5` unless you change it (`claude-sonnet-5-5` is faster and cheaper, `claude-haiku-5-5` cheaper still). Usage is billed to your Anthropic account.
- **Another service:** choose "Another service (OpenAI-compatible)", and enter the address the service gives for its API (it must start with `https://`), the model name and the key.

**What is sent, and when.** Only the passages of the task you start, together with the instructions for it (the rules, the Book Bible digest, the summary of the story so far). Nothing is sent while you read, edit by hand, import, export or use the quick check. The sidebar shows "Cloud mode" and the address for as long as it is on.

**The three safeguards.**

1. The app starts in local mode, and goes back to it with one switch.
2. The first time a book would be sent to a provider, the app asks, naming the book and the address. Changing provider asks again.
3. Under **Rules** in the editor, "Never send this book to a cloud AI" locks a book. A locked book is refused even if a job for it is already waiting. Use this for every manuscript whose author has not agreed.

**The key** goes into the keychain of your operating system (Windows Credential Manager, macOS Keychain). It is not written to the library folder, the backups, the logs or project files, and the app never shows it again. Remove it with **Remove the key**.

**Things to know.**

- What a provider does with text it receives is governed by its terms, not by this app. Read them before sending an author's unpublished work.
- For Claude, the app enables Anthropic's server-side fallback: if a safety check declines a passage, Anthropic may pass it to another Claude model instead of failing the request.
- The app does not estimate cost. As a rough guide, a line edit sends the book once and receives it back once: an 80,000-word novel is roughly 110,000 tokens each way, plus the instructions with each passage. Check your provider's price list, and try one chapter first.
- A wrong key, an empty account or a rate limit puts the job on hold with a plain message. Fix the cause and press **Resume**.

## Installers without a Mac

`.github/workflows/manuscriptforge.yml` builds the Windows installer and the macOS `.dmg` (Apple Silicon and Intel) on GitHub's machines whenever the app changes. It first runs every test, then builds, then starts each built app and has it check itself.

- **After any run:** open the run in the repository's **Actions** tab and download the installers from its **Artifacts** section.
- **For a release:** push a tag such as `manuscriptforge-v0.1.0`. The run then also creates a draft release with the three installers attached. Look it over and publish it.

If the Actions tab shows no runs, workflows are switched off for the repository (the default for a fork). Open the Actions tab once and press the button that enables them.

### Installing an unsigned app

Unless you set up signing (below), the installers are not code-signed, so both systems warn the first time. The app is the same either way. The warning only means that no company has vouched for it.

- **Windows:** SmartScreen shows "Windows protected your PC". Choose **More info**, then **Run anyway**.
- **macOS:** the app is ad-hoc signed only. Open it once, then go to **System Settings, Privacy & Security** and press **Open Anyway**. On older versions of macOS, right-click the app and choose **Open**. If macOS says the app is damaged, run `xattr -cr /Applications/ManuscriptForge.app` once in Terminal.

### Signing (optional)

Signing removes the warnings. It costs money and needs accounts in your own name, so it is off until you add the secrets. The workflow skips the signing steps when they are missing.

**macOS** needs an Apple Developer account (USD 99 per year).

1. In Xcode or on developer.apple.com create a **Developer ID Application** certificate, and export it from Keychain Access as a `.p12` file with a password.
2. Add these repository secrets (Settings, Secrets and variables, Actions):
   - `APPLE_CERTIFICATE`: the `.p12` file as base64 (`base64 -i certificate.p12 | pbcopy`)
   - `APPLE_CERTIFICATE_PASSWORD`: its password
   - `APPLE_SIGNING_IDENTITY`: the certificate's name, for example `Developer ID Application: Your Name (TEAMID)`
   - For notarisation, which is what removes the warning completely: `APPLE_ID` (your Apple account email), `APPLE_PASSWORD` (an app-specific password from account.apple.com) and `APPLE_TEAM_ID`.

**Windows** needs a code-signing certificate from a certificate authority.

1. If you have the certificate as a `.pfx` file, add the secrets `WINDOWS_CERTIFICATE` (the file as base64: `certutil -encode certificate.pfx out.txt`, then the text between the two marker lines) and `WINDOWS_CERTIFICATE_PASSWORD`.
2. Many certificates issued today live on a hardware key or in a cloud signing service and cannot be exported as a file. For those, use the provider's own signing tool through Tauri's `bundle.windows.signCommand` setting (see the Tauri guide "Windows Code Signing"). That is not set up in the workflow.

A new certificate does not silence SmartScreen at once: Windows builds up trust as more people install the app.

These signing steps are written from the Tauri documentation and have not been run with real certificates. Expect to adjust them the first time.

## Where your books live

Everything is in one folder: `Documents/ManuscriptForge/`.

```
library.db                         every book, chapter, version, suggestion and setting
books/<id>/original/<your file>    the untouched file each book was imported from
backups/library-<date>.db          daily automatic backups (newest 14 kept)
models/<name>.gguf                 AI models you downloaded
```

Close the app and copy this folder to back up or move your whole library. To store it elsewhere, set the environment variable `MANUSCRIPTFORGE_DATA_DIR` to a folder before starting the app.

A cloud API key is not in this folder. It is in the keychain of the computer, so it does not travel with a copy of the library. To move a single book rather than everything, use a project file.

## Tests

```
npm test                 # unit tests: importers, tracked changes, editing pipeline, exports, library
npm run test:rust        # the Rust shell: storage, model files, downloads, engine
npm run build && npm run test:e2e                              # the interface, in a real browser engine (library, AI editing, analysis, plans, submissions, cloud mode and the overnight run)
npx tauri build --debug --no-bundle && npm run test:desktop    # launches the real app and runs its self-check
```

Some tests use a real engine and model when you point to them, and are skipped otherwise:

```
# Rust: start a real engine, stream a reply, cancel one, read a real model header
MF_TEST_LLAMA_SERVER=/path/to/llama-server MF_TEST_MODEL=/path/to/model.gguf npm run test:rust
# Analysis: have a real model (any OpenAI-compatible server, such as llama-server) read the sample novel, and print what it found
MF_TEST_AI_URL=http://127.0.0.1:8080 npm test -- analysis-deep
# Plans: have a real model plan and write an expansion, and carry out a developmental step, and print the result
MF_TEST_AI_URL=http://127.0.0.1:8080 npm test -- plans
# Submissions: have a real model assess the sample novel and write to its author, and print both
MF_TEST_AI_URL=http://127.0.0.1:8080 npm test -- submissions
# Desktop app: load a real model, run a real edit and a real analysis inside the app
MANUSCRIPTFORGE_LLAMA_SERVER=/path/to/llama-server MF_SELFTEST_MODEL=/path/to/model.gguf npm run test:desktop
# Desktop app: store and remove a test entry in the real keychain of this computer (a stand-in is used otherwise)
MF_SMOKE_REAL_KEYCHAIN=1 npm run test:desktop
```

The browser tests fail if the app contacts any address other than itself and the stand-in AI server, so "nothing leaves the computer in local mode" is checked on every run.

The app also has a self-check you can run yourself under **Settings, Self-check**.

## Known limits

**What has and has not been tested.** Everything was built and tested on Linux: unit tests, the Rust tests, the interface in a real browser engine, and the real desktop app checking itself, with a small real model (3B) for the AI paths. What that leaves open:

- **Windows and macOS builds have not been run by me.** The Rust code compiles for Windows in a cross-check, and the workflow is written to build, launch and self-check the app on both systems, but I have not seen it pass there. The first run of the workflow is the real test. Treat the first installers as a trial.
- **Cloud mode has not been run against the real Anthropic API**, because no key was available while building. It is written from Anthropic's API reference and tested against a stand-in that speaks the same format, including errors and refusals. Use **Test the connection** first, and try one chapter before a whole book.
- **The keychain is tested through a stand-in.** The real Windows Credential Manager and macOS Keychain are exercised by a step of the workflow that does not block the build. If saving a key fails on your computer, the app says so and cloud mode stays off. Local AI is not affected.
- **Keeping the computer awake** is written for Windows and macOS and has not been observed on either. If the computer does sleep during a local overnight run, the run carries on when it wakes. Setting the computer not to sleep for the night is the sure way.
- **The signing steps** have not been run with real certificates.
- **Language strength is an estimate** from the family and size of the model, not a measurement. The warning tells you when to be careful. It does not replace reading the first suggestions in a language yourself.
- **Translations are rough drafts.** A model can miss idiom, humour and tone, and can mistranslate terms. Never publish one unrevised.
- **The overnight run uses one model for everything** and works on one book at a time. Passages the model fails on are counted in the morning report and the run moves on. A book whose job is put on hold (for example because the connection to a cloud provider was lost) stays "On hold" in the list until you resume it or stop the run.
- **A project file leaves out AI jobs and undecided suggestions.** Decide them first, or run the job again after opening the file.
- **Large models were not available here.** The 24B to 70B models the app recommends for a 24 GB graphics card were chosen from their published sizes and could not be loaded on the build machine. Speed and fit on your card are measured by the app when you load one.

- **AI quality depends on the model.** Small models (under about 12B) catch typos but are timid or unreliable at rewording, and sometimes drop italics (the app puts those back). Use a 24B or larger model for line editing. Quality in languages other than English varies by model.
- **The analysis is one reader's opinion.** Ratings, tension scores and AI findings come from the model you loaded, and a small model over-reports problems and misses subtle ones. The app guards against the worst of it (a finding must quote words that really are in the passage, or it is dropped), but treat the result as a well-read assistant's notes, not a verdict. Use a 24B or larger model for analysis you intend to act on.
- **Continuity checking has limits.** The model reads each passage with a summary of the story so far and the list of known characters, not the full earlier text. It catches contradictions with what the summary recorded, and can miss ones that hinge on a small detail many chapters back.
- **Word-list checks are English only** (adverbs, passive voice, filler, clichés, reading grade). Counts, LIX readability, repetition, sentence length and the whole AI analysis work in other languages.
- **PDF files use one font family that covers Latin, Greek and Cyrillic alphabets.** For Chinese, Japanese, Korean, Arabic, Hebrew, Thai and Indic scripts the app warns you and you should export to Word or EPUB.
- **New text is only as good as the model.** A small model writes flat, generic prose and follows a plan loosely. For developmental edits and expansions use a 24B or larger model, and expect to edit what it writes. The checks catch strangers, padding and a change of voice. They cannot tell good writing from dull writing: that is your call on every suggestion.
- **A developmental edit needs the full analysis first**, and works from its findings. It reshapes chapters paragraph by paragraph and can move whole chapters. It does not move a scene from one chapter into another: plan that as a cut in one place and an addition in the other.
- **The [VERIFY] safety net recognises claims by their signs**: numbers, percentages, years, long quotations and, in English, phrases such as "according to" or "a study". It works on numbers and quotations in any language, but the phrase cues are English. It cannot recognise a false statement that carries none of these signs, so non-fiction the AI wrote still needs a careful read.
- **Additions you write into a plan yourself go at the end of the chapter you choose.** Move the text afterwards in the editor.
- **An assessment is advice from one reader.** The score and the recommendation come from the model you loaded, working from the analysis it made. It does not know today's market, sales or your competitors, and is told to say so rather than invent comparable titles. The app holds it to its own logic (a recommendation that contradicts its score is shown as "ask for a revision", and a manuscript far from the usual length is never recommended for acceptance) but cannot make a weak model a good judge.
- **The usual lengths for genres** that the app compares a manuscript with are common ranges for English-language trade publishing, matched to the genre you typed by keywords. They are a guide, not a rule, and a genre the app does not recognise is compared with a general novel or non-fiction book.
- **Letters are drafts.** The checks catch a blank, a missing title, a rejection that reads like an offer, and talk of money. They do not judge tact or accuracy. Read every letter before it goes out under your name. If the AI cannot write a rejection that clearly says no, the app refuses its letter and points you to the template instead.
- **Nothing is sent for you.** There is no email in the app, by design. "I have sent this letter" is a note you make in the record.
- **Reasons are per paragraph.** Each paragraph shows the model's one-line reason, and each change shows its kind. The model is not asked to justify every single word.
- **If the app is force-closed** while a model is loaded, the engine program (llama-server) can stay running and hold memory until you end it in Task Manager. Closing the app normally always stops it.
- Images are not imported. The app works on the text of a book.
- Word footnotes become numbered notes in a "Notes" chapter. RTF footnotes are skipped, with a warning.
- Tables are flattened to lines of text.
- PDF import rebuilds paragraphs from the page layout, so check the result. Scanned PDFs (no text layer) and multi-column layouts are not supported.
- Old `.doc`, `.odt`, Pages and Kindle files must be saved as `.docx` first.

## Roadmap

1. **Done:** project setup, import, library, editor, version history.
2. **Done:** local AI engine (llama.cpp, Vulkan), model manager, proofread and line edit with tracked changes, exports.
3. **Done:** analysis engine, Book Bible, Voice Profile, dashboard, reports, PDF export.
4. **Done:** developmental editing, the Expand and lengthen workflow, the fact check for non-fiction.
5. **Done:** New Author Submissions workflow, assessments, editorial letters.
6. **Done:** cloud mode, the overnight run, other languages and the translation helper, project files, help, build workflow with optional signing.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the app is put together.
