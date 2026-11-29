# ManuscriptForge architecture

## Stack

| Layer | Choice | Why |
|---|---|---|
| Desktop shell | Tauri 2 (Rust) | Small installer and low memory use, which leaves RAM and VRAM for the local AI model. First-class support for running llama.cpp as a sidecar process. |
| Interface | React 19, TypeScript, Vite | The editor is built on TipTap (ProseMirror). |
| Domain logic | Plain TypeScript in `src/core` | No interface or desktop dependency, so it is fully unit-tested and identical on every platform. |
| Storage | SQLite (bundled, via rusqlite) plus plain files | One portable folder. WAL mode keeps the database consistent if the app is closed mid-write. |
| Local AI | llama.cpp `llama-server` sidecar | Vulkan on Windows (the development machine has an AMD GPU, so nothing depends on CUDA), Metal on macOS, CPU fallback. |
| Cloud AI (optional) | Claude (Anthropic) and any OpenAI-compatible service | Behind the same provider interface as the local engine. Requests are made by the Rust shell, with the key taken from the keychain of the operating system. |

Electron was the alternative. It was not chosen because it ships a whole browser (a much larger installer and several hundred megabytes more memory), and memory matters when a 20 GB model has to fit beside the app.

## Folder structure

```
manuscriptforge/
  src/
    core/              pure logic, no UI
      model/           blocks (the manuscript format) and book types
      import/          docx, txt, md, rtf, epub, pdf, chapter detection
      edit/            tracked-changes diff, passage chunking, prompts, reply parsing, safety checks,
                       plans, the developmental pass, writing new text, fact-check marks
      submission/      the assessment of a submission, and letters to authors
      analysis/        statistics, readability, rule-based checks, the AI reading, the Book Bible,
                       chart layout and the report
      export/          docx (clean and tracked changes), epub, pdf, markdown, text, the report as docx
      ai/              the provider interface, the model catalog, the cloud provider,
                       and what a model can be expected to do in a language
      text/            word counting, language detection (per book and per passage)
      util/            hashing, ids
    platform/          storage adapters: tauri (desktop), browser (tests and preview)
    data/              schema and migrations, the Library, editing jobs and suggestions,
                       analyses and findings, plans, submissions, the job runner,
                       the overnight run, project files
    features/          library, import review, editor, AI set-up (local and cloud), review, analysis,
                       submission, the overnight run, export, help, settings
    app/               app state, shell, self-check
    ui/                shared components and styles
  src-tauri/           Rust shell: data folder, SQLite, files, backups, close handling,
                       hardware detection, model files and downloads, the engine process,
                       cloud requests and the keychain, keeping the computer awake
  tests/
    unit/              Vitest tests
    fixtures/          sample manuscripts in every format (sources and generated files)
    e2e/               browser test of the interface, and the desktop smoke test
  docs/
```

## The manuscript format

Every importer produces **blocks**, and the editor, the version history and (later) the exporters and AI passes all consume blocks:

```ts
type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; runs: Run[]; align? }
  | { type: 'paragraph'; runs: Run[]; align? }
  | { type: 'quote'; runs: Run[] }
  | { type: 'list'; ordered: boolean; runs: Run[] }
  | { type: 'break' };                      // scene break
interface Run { text: string; b?: true; i?: true; u?: true; s?: true }
```

Keeping one small format in the middle means no part of the app depends on another part's file format. The editor converts blocks to and from its own document model (`features/editor/convert.ts`), and that round trip is tested to be lossless.

## Storage

- `books`, `chapters`: the current text. Each chapter stores its blocks as JSON, a content hash, and plain text for search.
- `versions`, `version_chapters`, `blobs`: version history. Chapter text is stored once per distinct content (keyed by SHA-256), so a snapshot of a 100-chapter book where one chapter changed stores one new chapter, not 100.
- The first version of every book is the untouched import. It cannot be renamed or deleted. The imported file itself is also kept on disk.
- Restoring a version first saves the current text as a safety copy, so a restore can be undone.
- Every multi-step change runs in one database transaction (`db.batch`), so a crash can never leave a book half-updated.

The interface talks to storage through a small `Db` and `FileStore` interface with two implementations: the Rust shell (real SQLite and files) and an in-browser SQLite used by automated tests. Both run the same SQL.

## The AI engine

```
 interface (TypeScript)                Rust shell                     llama.cpp
 AiProvider.chat() ──invoke──▶ ai_chat ──HTTP on 127.0.0.1──▶ llama-server ──▶ GPU (Vulkan / Metal) or CPU
        ▲                         │
        └──── streamed reply ◀────┘  (a Tauri channel, piece by piece)
```

- The engine is llama.cpp's own `llama-server`, run as a separate program. The Rust shell starts it on a random loopback port with a random key and with networking switched off, waits until the model has loaded, streams replies back to the interface, can cancel a reply part-way, and stops the engine when the app exits.
- Requests go through the Rust shell rather than straight from the webview. That keeps the content security policy closed (the interface cannot open network connections at all), avoids browser differences between Windows and macOS, and keeps cloud API keys out of the webview.
- Graphics card use is left to llama.cpp's own fitting logic unless the publisher sets a number of layers or chooses "processor only". If a model fails to load, the engine's log is turned into a plain explanation (not enough memory, damaged file, graphics driver).
- Everything that uses a model talks to one small interface, `AiProvider`. There are four implementations: the local engine, the cloud provider, a direct HTTP one (browser preview and tests), and scripted stand-ins in unit tests.

## Cloud mode

Cloud mode is the same pipeline with a different last hop. Nothing else in the app knows which of the two is in use.

```
 interface (TypeScript)                       Rust shell                          provider
 CloudProvider.chat() ──invoke──▶ cloud_chat ──https, key from keychain──▶ api.anthropic.com
        ▲                              │                                  or an OpenAI-compatible address
        └────── streamed reply ◀───────┘
```

- **The key never enters the interface after it is typed.** `cloud_key_set` hands it to the keychain of the operating system (Windows Credential Manager, macOS Keychain) through the `keyring` crate. From then on the interface can only ask whether a key exists. The Rust shell reads it at the moment of a request and adds the header itself. It is not in the database, the settings, the backups, the logs or a project file.
- **Where requests may go.** Claude requests go to `https://api.anthropic.com/v1/messages` and nowhere else. An OpenAI-compatible address must be https, or a server on this computer. The address is checked in Rust (`cloud::endpoint`), not only in the form.
- **Claude requests** (`core/ai/cloud.ts`, `anthropicBody`) carry the system prompt separately, `output_config.effort`, a JSON schema for the structured replies of the analysis (stripped of the constraints the API does not accept), streaming, and `fallbacks: "default"`, which lets Anthropic pass a passage declined by a safety check to another Claude model instead of failing it. No sampling temperature is sent. A reply that ends with `stop_reason: "refusal"` is reported as a refusal, not as an empty edit. Rust has no official Anthropic SDK, so this is plain HTTPS with the documented headers.
- **Three gates stand before any text is sent**, all in `app/ai.tsx`:
  1. *The mode.* Local is the default. Cloud is a switch in Settings, and the sidebar shows which is on, with the address text would go to.
  2. *The lock.* A book marked "never send to a cloud AI" is refused when a job is started, and again by the job runner each time it is about to send a passage, so a job queued before the lock was set does not get through.
  3. *The question.* The first time a book would be sent to a provider, the app asks, naming the book and the address. The answer is remembered per book and per address, so changing provider asks again.
- Errors from a provider (wrong key, no credit, rate limit, overload, model not found) are turned into plain sentences, and those that will pass put the job on hold instead of failing it.

## The overnight run

An overnight run (`data/batch.ts`) is a list of books with one task each: a full analysis, a proofread, a line edit, or the analysis followed by a line edit. It adds no second queue. It creates ordinary analyses and editing jobs and watches them, so everything said elsewhere about pause, resume and review holds.

- The run is one row in the settings table. `advance()` is called whenever the job queue changes: it marks finished books, and creates the next piece of work only when the one before is done. That is how an edit comes to be planned *after* its book's analysis, with the Book Bible that analysis produced.
- **Restart.** On start-up the app first puts interrupted jobs on hold, as always. Then, if a run was in progress, it loads the run's model again and resumes the run's own jobs. Work is repeated only for the one passage that was being generated when the app closed.
- **Sleep.** While a run is in progress the shell asks the system not to sleep (`SetThreadExecutionState` on Windows, `caffeinate` on macOS), and lets go when the run ends, is stopped, or the app closes.
- The run picks the largest installed model, on the reasoning that speed does not matter at night, and says so when that model will not fit the graphics card and will run partly on the processor.

## Languages

- The language of a book is detected at import (`franc`, offline) and can be corrected by hand.
- **Per passage.** Before each editing request the passage itself is checked (`passageLanguage`). If it is long enough to tell (sixty words) and is in another language than the book, the prompt says so and asks for the edit in *that* language. A letter in German inside an English novel is proofread as German. Short passages keep the language of the book: a guess from a few words would do more harm than good.
- The quick check reports the languages found, by share of the text, when a book has more than one.
- **What the model can do** (`core/ai/languages.ts`) is an estimate from the model's family and size, not a measurement: the languages its maker names, lowered a step for small models. It produces the warning shown before an edit, and names what to use instead. An unknown model gets "try a chapter first", not a made-up rating.
- Names and terms stay consistent across languages by the same means as everywhere else: the Book Bible digest goes with every request, and the name check compares the proposal with the original.
- **The translation helper** (`core/edit/translate.ts`) reuses the passage machinery of the proofread: numbered paragraphs in, numbered paragraphs out, formatting marks kept, names from the Book Bible protected, terms listed. A paragraph the model fails to return stays in the original and is counted. The result is written to a separate book marked as a machine draft, never into the manuscript.

## Project files

A project file (`data/project.ts`, extension `.mfbook`) is a zip of JSON: the book's details, its current chapters, every version with its date, the Book Bible, and for a submission the assessment, letters and record, plus the original imported file. Opening one always creates a new book. It is rebuilt the way it was made: created from the original text (so that its locked first version is the true one), then each later version is laid down in order with its own date, then the current text. If anything fails half-way the new book is removed again. AI jobs and undecided suggestions are deliberately not included: they refer to positions in a text that the other library may never have seen.

## How an edit works

1. **Plan.** `chunkChapter` cuts the chosen chapters into passages of whole paragraphs (about 450 words), each carrying the last lines before it for continuity. The passages are stored as tasks in the database, so a job can be paused, resumed, or continued after the app was closed.
2. **Ask.** Each paragraph is sent in a light Markdown form (`*italic*`, `**bold**`) inside numbered tags, with rules that depend on the kind of edit, its strength, the book's type and language, the book's own instructions and the house style guide.
3. **Read the reply.** The parser tolerates missing closing tags, code fences, visible "thinking" and commentary. Paragraphs that are missing, cut off by the token limit, wildly different in length, or in a different script are discarded: the author's text stays.
4. **Check.** Italics or bold that the model dropped are put back automatically. Then each proposal is checked for changed names, numbers, quotation marks, formatting and length, and flagged where a person should look.
5. **Suggest.** The result is stored as a suggestion: the original paragraph, the proposed one, a reason and flags. The book itself is untouched.
6. **Decide.** The word-level diff between original and proposal gives the tracked changes. Accepting or rejecting a change rewrites just that paragraph from the original plus the decisions so far, in the same database transaction that records the decision. A snapshot is saved before the first change, so a whole review can be undone. If a paragraph was edited by hand after the suggestion was made, the suggestion is marked out of date instead of being applied.

## Plans: developmental edits and expansions

Proofreading and line editing change wording, so they go straight to work. A developmental edit and an expansion change substance, so they are split in two, with the publisher in between.

1. **The AI plans** (`data/plans.ts`, `core/edit/expand.ts`). Planning is queued work like any other: steps in the database, pause and resume, one request at a time.
   - *Expansion.* The words to add are worked out from the target, then shared out over passages of about 1,200 words in proportion to their length (with three tenths kept back for new chapters, if those are allowed). For each passage the model sees the numbered paragraphs, a rolling summary of the book so far and a digest of the Book Bible, and returns JSON: where (after which paragraph), what kind, what exactly, how many words, and optionally a question. A last request sees only the list of chapters with their summaries and may propose new chapters.
   - *Developmental.* The model is given the analysis, not the book: chapter summaries with their tension scores, the assessment, the priorities and the open findings, twelve chapters per request. It returns steps, each for one chapter. If its reply cannot be used, the plan is drawn directly from the findings.
   - Replies are cleaned up before they become steps: places that do not exist are moved to real ones, unknown kinds replaced, lengths scaled to the budget, duplicate steps dropped, a "move" that goes nowhere turned into a restructure.
2. **The publisher edits and approves.** Steps can be reworded, resized, skipped, added and answered. Approval saves a version, makes chapter moves, creates new chapters empty, and queues an ordinary editing job.
3. **The job writes** (`data/edits.ts`).
   - *New text* (`writeAddition`). One request per step, with about 220 words before the place and 110 after it, the Voice Profile (a description, and the author's average sentence and paragraph length), the narration, and the Bible digest. A piece over 550 words is first broken into beats and then written beat by beat, each continuing from the end of the last, so no single request is asked for more than a model writes well. A new chapter takes its bearings from the end of the chapter before, the start of the one after, and the Bible's chapter summaries.
   - *Developmental pass* (`core/edit/develop.ts`). The chapters that have approved steps are worked through passage by passage, as in a line edit, but the reply format also allows `<cut id>` and `<new after>`. Paragraphs the plan does not concern must come back unchanged. A reply that cuts more than two fifths of a passage is taken as a misreading and its cuts are refused.
4. **Everything is a suggestion.** There are three kinds: an *edit* of one paragraph (word-level tracked changes, as before), an *insert* of new paragraphs, and a *cut* of one. Inserts and cuts are found again by the text of the paragraph above them, not by position, so they survive other changes to the chapter, including that paragraph being reworded by another suggestion. Each can be accepted, undone, and for inserts edited or written again with a note.

**Checks on new text** (`core/edit/newtext.ts`) compare it with the book around it, since there is no original to compare it with: capitalised names found nowhere in the chapter or the Bible, five-word sequences lifted from the chapter, average sentence length against the author's, person and tense against the Bible's, and length against the plan. A separate small request asks the model whether the new text contradicts the Bible's facts, and as with analysis findings a complaint is kept only if it quotes words that are really in the text.

**Fact-check marks** (`core/edit/verify.ts`). For non-fiction the prompts forbid invented facts and ask for `[VERIFY]` after anything that needs a source. Because a prompt is a request and not a guarantee, the app then marks every sentence of AI-written text that shows the signs of a checkable claim and is not yet marked. The marks live in the manuscript text itself, so they travel with it through editing, versions and export until the publisher removes them one by one.

## Submissions

A manuscript from a new author is a book like any other, on its own shelf, with three things more (`data/submissions.ts`, `core/submission/`).

**The assessment** is the last step of the full analysis of a submission, after the verdict on the whole book. One request gives the model the analysis (summary, ratings, strengths, priorities, findings), what the publisher says they publish, and two facts the app counted: how the length compares with what is usual for the genre, and what editing effort the findings point to. It returns a score, a verdict, strengths, weaknesses, notes on fit, an effort and a recommendation, as JSON. The manuscript itself is not sent again. The model is told that it does not know the market and must not invent comparable titles or sales. A recommendation that contradicts its own score (accept below 60, decline at 75 or above) is replaced by "ask for a revision", with a note saying why. A manuscript at less than half, or more than one and a half times, the usual length for its kind is not accepted either, and if the model never mentioned the length, the counted fact is put first among the weaknesses. That rule exists because a 3B model scored a 567-word "novel" at 75 and praised its pacing. The counted facts are shown beside the model's judgement, so that the publisher can see where the two differ.

**Letters** are built from the assessment and nothing else: the verdict, the strengths, the weaknesses, plus anything the publisher adds. There are two ways to a first draft. The template assembles a correct, plain letter with no AI. The model writes a fuller one, under rules that depend on the purpose (a revision letter makes no promise to publish, a rejection says no in its first half and does not invite the book back, an acceptance names no terms) and on the tone. Either way the result is a draft in a text box. `checkLetter` then looks for what must not go out: a blank such as `[Your name]`, a missing title, a message at odds with the purpose, money or contract terms. A rejection is held to a harder rule, because the same small model answered a request for a kind rejection with a warm invitation to revise: a letter meant to decline that does not say no in so many words is sent back to the model once with that objection, and if the second attempt fails too, no letter is produced and the publisher is pointed to the template, which always says no plainly. The app has no way to send anything.

**The record** is an append-only list of dated events per book: received, assessed, each decision, each letter drafted or marked as sent, moved to My Books.

## How an analysis works

There are two layers, and the first never needs a model.

1. **Quick check** (`core/analysis/stats.ts`, `rules.ts`). Plain code over the text: counts, readability (Flesch reading ease and Flesch-Kincaid grade for English, LIX for any language), dialogue share, a pace estimate, the numbers of the author's voice, and rule-based findings. It runs when a book is imported and whenever asked, in about a second for 300,000 words.
2. **Full analysis** (`core/analysis/deep.ts`, `data/analysis.ts`). Each chapter is cut into passages of about 1,200 words. For each passage the model is given the passage, a rolling summary of the book so far (the most recent 320 words of summaries) and the characters met so far, and returns structured notes as JSON: a summary, characters, relationships, places, events, terms, point of view, tense, a tension score, pace and issues. The request carries a JSON schema, which llama.cpp enforces while generating, so even small models return usable notes. A final step gives the model the per-chapter notes, the statistics and three excerpts, and asks for the assessment of the whole book: structure, ratings, strengths, priorities, arcs or takeaways, and the voice.

Notes are folded into the **Book Bible** as they arrive (`core/analysis/bible.ts`): a character called "Mara" in one passage and "Mara Ellison" in another becomes one entry with an alias, descriptions are merged, and roles follow from how much of the book a character appears in. Entries the publisher edited are locked and survive later analyses.

Model output is not trusted as it stands. A finding must quote words that are really in its passage (matched loosely for quotation marks and spacing) or it is dropped, except for kinds that concern a whole passage, such as pacing. "Weak opening" is only accepted at the start of a chapter and "weak ending" at its end. Only one finding per kind per passage is kept, and only a few kinds may be marked important. These rules came from watching a 3B model report a weak opening in every passage.

A digest of the Bible (`bibleBrief`: narration, tone, voice, names, places, terms, 200 words at most) is added to every later editing prompt, and its names are added to the "changed names" safety check.

Analyses and editing jobs share one queue (`data/runner.ts`): a local model serves one request at a time, so the runner takes the job already in progress, then the oldest waiting one, whichever kind it is. Every step is a row in the database, which is what makes pause, resume and "continue after the app was closed" work.

**Charts** are single-series by design: one measure per chart, one colour, no legend to decode, never two scales on one chart. The same layout code (`core/analysis/charts.ts`) draws the interactive charts on screen and the static ones in the PDF report. The series colour was checked for contrast against each theme's surface (a different step of the same blue is used on the dark theme). Every chart has hover and keyboard access to exact values, and the Chapters tab holds all the numbers as a table.

**PDF** files are made with pdfmake, loaded only when the first PDF is requested, with DejaVu Serif embedded (Latin, Greek and Cyrillic). The library rewrites the document definition it is given, so it is always handed copies, never data the screen still uses (there is a test for this).

## Long books

Nothing in the app loads or processes a whole book at once except import and snapshots, and both are fast: a 300,000-word, 100-chapter book imports in well under a second and snapshots in tens of milliseconds (see `tests/unit/large-book.test.ts`). The editor works on one chapter at a time.

The same chapter and paragraph structure is what the AI engine works on: a model is never given a whole book. Planning a line edit of a 300,000-word book (about 700 passages) takes a fraction of a second. The full analysis of such a book is about 260 passages plus one closing step, and planning an expansion of it is the same number of planning requests. The rolling summary and the Book Bible are what keep distant chapters consistent: no request ever grows with the length of the book.

## Privacy

The desktop shell exposes only its own commands, a content security policy blocks every external connection from the interface, and there is no telemetry.

Two things use the network, and both only when the publisher asks:

1. Downloading a model, when Download is pressed, over https, into the library's `models` folder.
2. Cloud mode, when it is switched on, a key is saved, and the question for the book has been answered with yes. Then the passages of the task in hand go to the chosen provider, and nothing else does: not the library, not other books, not the settings.

In local mode the app makes no connection of any kind. The browser tests assert this on every run: any request to an address other than the app itself and the stand-in AI server fails the test.

## Closing the window

When the user closes the window, the shell asks the interface to save first (pending keystrokes, an automatic snapshot), waits up to four seconds, then closes and folds the SQLite write-ahead log back into `library.db`. The data folder is therefore always safe to copy while the app is closed.
