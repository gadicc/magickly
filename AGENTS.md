<!-- loom-managed:agents:start -->
## Loom
This repo consumes `@gadicc/loom`.

For all work in this repo:
1. Use the `loom` skill first.
2. Read `loom.json` before making Loom-related changes.
3. Treat active Loom features and configured paths as the contract between the app and the shared package.
4. Read `project.tooling` in `loom.json`; do not assume tasks live in `package.json` or that pnpm is the runner.
5. If the task touches a specific active Loom feature, also use the matching feature skill such as `loom-jobs`.
6. Next commands load `.env*` themselves; non-Next commands that need env should use the authoritative project task or `loom env -- <command>`, not inline env-loader imports.
7. Keep project-specific rules outside this managed block; shared Loom policy lives in the `loom` skill.
8. For code and design reviews, use `loom-torvalds-review` before `linus-torvalds-skill`; its context profiles and precedence rules override literal kernel guidance.
<!-- loom-managed:agents:end -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Documentation screenshots

Help pages with screenshots (today `src/app/help/temples`) get their images
from `scripts/docs-screenshots`, never by hand. When you change a page that
shows them, or a screen they show (temples, the ritual list or creation form,
the ritual editor, the reader), regenerate the images and commit them with the
change. Read `scripts/docs-screenshots/README.md` first: it covers running the
seed and capture, adding a shot, and the rule that images contain only
synthetic data (no real temple, member or email; ritual titles are fine).
From a worktree, capture with
`/usr/local/bin/magickli-docs-capture <worktree> <shot>...` (the README's
"Capturing from a worktree"; it takes a few minutes, so use a long timeout);
if it is not installed, ask the owner rather than starting a dev server with
the main checkout's `.env.local`.

## Outside sources

Cite outside material by a stable reference rather than committing a copy:
an archive.org item ID with its page or leaf, a Wikimedia Commons file page,
a URL pinned to a commit, or a DOI, plus a SHA-256 when we depend on the
exact bytes (as `assets/fonts/README.md` does). Put the citation next to
what it supports: the plan, the data file or the preset. Commit a
public-domain file only when it is small and the app needs it, with the
basis for its status recorded; being on archive.org does not make a work
public domain. One exception (plan 072): data the app serves that is
generated from an openly licensed source (CC BY, such as
`src/geo/server/places.tsv` from GeoNames, or a permissive notice, such
as SCOWL's for the gap hints' `src/app/enochian/translate/hints/table.json`
in plan 081) may be committed when a committed script rebuilds it from a
hash-pinned copy of the source, and a README beside it gives the source,
the licence (with its notice in full where the licence asks for one) and
what we changed. The script checks the SHA-256 before it uses the copy,
and the README says where that exact file can be had: an archived copy
where one exists, otherwise the project's own versioned release URL.
Copyrighted sources (such
as the Llewellyn editions of Regardie's *The Golden Dawn*) never enter
the repository, not even as crops or extracted images; only facts taken
from them, such as a temple layout, drawn with our own art. Material from
private temples stays out of the repository altogether.

Israel Regardie's *The Golden Dawn* (Aries Press, Chicago, 1937–40),
which much of the site draws on: vol. 1 was renewed and is in US
copyright to the end of 2032; vols. 2–4 were never renewed and are public
domain in the US; all four are in copyright to the end of 2055 where
copyright runs for life plus 70 years (Regardie died in 1985). The site is
read worldwide, so treat every volume as in copyright: take facts, link
its archive.org pages, and quote, mirror or trace nothing. Plan 091 has
the records and what is still open.

## Reference work: show the evidence

magick.ly is a reference. A reader should be able to check any fact we
give against the original, see where sources disagree, and understand
why. So, for facts taken from books and manuscripts:

1. **Read more than one witness.** Prefer the earliest printing or
   manuscript you can reach, and use later editions, reprints, copies and
   the author's own sources as further witnesses. A reprint may be reset
   (the reissue of Lenain recorded as 1909 was, with new errors and silent
   corrections), so check before treating it as a facsimile.
2. **Say whose a discrepancy is.** Where witnesses differ, record what
   each one reads, with its page or leaf, and say whose slip or change it
   is when the evidence shows it (author, printer, a later edition, a
   copyist, our own reading); where it cannot be settled, say so and what
   would settle it. Check readings against independent derivations where
   they exist (the 72 names against Exodus 14:19–21; a table against the
   text it summarises), and record known exceptions explicitly, so a new
   one fails the build.
3. **Our own research counts as evidence, and is labelled.** Machine
   readings, hand readings and comparisons are recorded with who or what
   made them and how, and a reader not told the expected value is better
   than one who is. Keep the data that verdicts rest on in committed
   files, so the apparatus is rebuilt from the repository, not from a
   chat.
4. **Link the page, not just the book.** Every reading a note relies on
   links the exact page or leaf of a scan (archive.org `/page/n<leaf>`,
   Google Books `&pg=PA<n>`, Gallica `/f<n>`), and the pages listing an
   edition's sources describe each one: what it is, whose copy, and what
   it is used for. In the app, add the work to
   `src/sources/works.ts` and cite it with `<Cite work leaf|page>` (or
   `citeUrl` where only a URL will do), never a hand-built URL: one
   registry keeps every link to a book the same, records whether it may
   be shown, and opens the site's mirror wherever there is one.
5. **Mirror what readers most need, within budget.** Public-domain pages
   that a page leans on heavily (a plate, a table, a source's cited page)
   may be mirrored in `public/sources/` and opened in the lightbox
   (`src/sources/`, `pnpm sources:mirror`, with `--originals` for pages a
   script cannot fetch, such as Google Books'), with the region outlined
   and the basis for its public-domain status in `public/sources/README.md`.
   The mirror's total is pinned by `src/sources/mirroredPages.test.ts`;
   raise the cap only deliberately, say why in the plan, and when the
   mirror outgrows the repository move it to the app's file storage
   (plan 080) rather than raising it again. Everything else stays an
   outside link.

This sits beside "Outside sources" above, which governs what may enter the
repository at all.

## Layout: phones first, wide screens used well

Every page is built for a phone first and checked on a wide screen too.
Extra width is used for what helps the reader, never just for longer lines.

1. **Phones.** Every page works from 320 px: no sideways page scroll, a
   16 px side gutter, controls and links set apart as targets of their own
   (at least 44 px on a touch screen, `pointer: coarse`, and 24 px with a
   mouse, as the footer and the export buttons have them), and nothing that
   needs a hover to reach. A wide table or drawing scrolls or scales inside its
   own box, not the page.
2. **A reading column.** Running text (prose, prayers, rituals, quoted
   sources, a page's text below its tool) sits in a column of about 70
   characters a line: 32rem in the site's Roboto at 16 px, as the
   Oration's prayer has it (the owner's choice, 22 November 2026: reader
   comfort over width). Measured there, by counting the characters on
   rendered lines: 32rem holds about 69, 36rem about 78, 46rem about 101.
   A different font or size changes these, so measure a new column rather
   than assume it. The ritual reader's 46rem (plan 089, decision 2) was
   set before this was measured; plan 094 asks whether it narrows.
   Prose starts at the left (right in Hebrew). A set text read as a whole,
   such as a prayer, may be justified, with `hyphens: auto` (and
   `-webkit-hyphens` for Safari) and the page's `lang` set, so the browser
   can hyphenate instead of opening gaps on a phone.
3. **Extra width goes beside the column.** On a wide screen, put the
   things a reader looks at alongside the text there: the contents, the
   controls, notes, sources, a translation or other version, a drawing.
   Side rails start at about 1,200 px (15rem either side of the column, as
   the reader and the Oration have them); a tool or drawing may use the
   full width, while its explanation stays in the column.
4. **One page, arranged by CSS.** Each piece is rendered once and placed
   by the grid at each width. Never render it twice and hide one copy, or
   choose between copies in JavaScript, which breaks search, prerendering
   and screen readers. Use logical properties (`inline-start`), so Hebrew
   mirrors.
5. **Check it.** Before calling a page done, look at it in the browser at
   375, 768 and 1,440 px, in light and dark, and in Hebrew where the page
   has a Hebrew edition. Check for sideways scroll, line length, and where
   controls and notes land. A visual choice between options goes to the owner
   as a side-by-side mock-up at real sizes before it is built.

## 3D

For any 3D work (three.js, WebGL, the tablets' 3D view or a new one),
use the `magickli-3d` skill: its map, UX contract, size limits, reuse
rule and browser probes keep every 3D view on the site consistent.

## Hebrew fonts

Hebrew that stands alone (single letters, names, short or large words) is
set in Frank Ruhl Libre; longer running Hebrew in Noto Sans Hebrew; Noto
Serif Hebrew is not used. Plan 079, decision 6, has the rule and where each
font lives.

## Interface and site-copy translations

When adding or changing interface text or site-authored public prose:

Read `scripts/i18n/context.json` and the Loom Lingui translation guidance first.
Use site, section/page and message meaning for direct translation too; preserve
all usages of shared messages. `--preview` prints the scripted SDK inputs locally.

1. Mark complete messages for Lingui (`/*i18n*/` literals with `UiText`,
   `UiRichText`, or the scoped translator). Include labels, alt text and metadata.
   Keep whole sentences together and give interpolations meaningful names.
2. Run `pnpm i18n:extract`. Translate new/changed Hebrew entries and review
   existing fuzzy entries in `src/locales/he/messages.po`. The coding agent may
   translate the delta directly; `pnpm i18n:translate` previews the delta without
   calling a provider. `pnpm i18n:update` uses the explicitly configured
   `I18N_TRANSLATION_MODEL` through Vercel AI Gateway. Never invent credentials or
   send stored rituals, private content or outside source texts to this task.
3. Run `pnpm i18n:check` and relevant tests. Commit reviewable PO sources with
   the code. Generated catalogs remain ignored. Builds/CI never invoke AI.
4. Reuse public page components across languages. Keep external source titles,
   quotations, language-specific source data and stored rituals distinct from
   interface translation. Add each genuinely translated public route to the
   available-edition registry; do not create translated aliases for private/API
   routes. Preserve English search extraction through the explicit presentation
   adapter, without evaluating modules or following private imports.

Hebrew SEO launch is intentionally deferred. Keep `LOCALIZED_SEO_ENABLED` false:
localized routes stay usable but `noindex`, absent from sitemap/hreflang. Do not
flip this during routine copy work. The final launch checklist lives in
`src/i18n/README.md`.

After changing context or scoped source files, run `pnpm i18n:context`.
Inspect the reported diff before `pnpm exec loom i18n context snapshot`;
acknowledgment never updates descriptions or retranslates catalog entries.
The JSON is the editorial source; keep `context.mts` as a typed import only.

## Site search embeddings

Search reads a page's literal JSX children and never props
(`scripts/search/prose.ts`), so pass prose to a layout component as children,
not as a prop (`notes={…}`, `drawing={…}`): text in a prop drops out of the
index without a failing test. `ToolLayout`'s slots and the Oration's notes
are children for this reason.

A commit that adds or changes indexed public text (a new public page, prose on
an indexed page, a component entry) re-keys the records it touches. Until its
embeddings are published those records are found by text only, and
`pnpm search:build` reports less than full coverage (warning below 90%); no
test fails (plan 087). Publishing is a paid call to the AI Gateway; resolving
two branches' publishes is not (`pnpm search:assemble
gemini-embedding-2-768-search-v1` prunes and checks from the committed rows
alone).

To publish from a worktree (gate worktrees have no `.env*`; `../magickli` is
the main checkout from a worktree beside it, elsewhere use its full path):

1. Use the repository's Node (`nvm use 24`).
2. Optionally, seed the cache from the main checkout, which is keyed by exact
   text and model recipe and so is safe to share:
   `mkdir -p .private && cp -rn ../magickli/.private/site-search .private/`
   A publish takes every committed row first, so even a fresh worktree pays
   only for records with no committed row. The cache saves something only
   when another checkout has already embedded that exact text (an edit
   published on a branch not yet merged here, say); usually it saves nothing.
3. Pass only the gateway key, never the rest of `.env.local`:

   ```bash
   AI_GATEWAY_API_KEY="$(grep -m1 '^AI_GATEWAY_API_KEY=' ../magickli/.env.local | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')" pnpm search:publish gemini-embedding-2-768-search-v1
   ```

   Never print, log or commit the key.
4. Copy the new cache entries back for the next worktree:
   `cp -rn .private/site-search/. ../magickli/.private/site-search/`
5. Commit the changed `search-vectors/` rows (added and pruned) and
   `src/search/embeddings/manifest.json`, if it changed, with the change that
   needed them. There is no matrix to commit (plan 087, S3).

**Agents may run this without asking** when the run's conservative estimate
(the script prints it before any paid call, and refuses anything over $1) is
under $2, and the day's running total, including this run's estimate, stays
under $12. The total is kept in the shared ledger
`~/.local/state/magickli/search-publish.tsv`, one line a run, tab-separated:
local date (`date +%F`), the estimate in dollars, the tokens the run reports,
the worktree or branch. Add the line after every run, paid or not, and sum the
day's estimates before starting: if the day's total is $11 or more, or a run
would take it to $12 or more, ask the operator first. Any other paid
embedding work (a new profile, `search:compare`) is the operator's.

## Daily limits on paid work

Anything a request can make the site pay for (a model call, an embedding,
a fresh server render) is capped by a policy in `src/limits/policies.ts`
and reserved through `src/limits/counters.ts`, before the work starts.
Read `src/limits/README.md` before adding such a route or changing a
limit, or adding any other rate limit (it lists those too): it lists
every policy with its size and reason, the rules (client
bucket and pools reserved together, refusals `no-store`, no address
stored) and a recipe. A new limit goes in that table; a test fails until
it does. Firewall rules in Vercel are the owner's and are recorded there.

## Heavy tasks share the machine's CPUs

`test`, `test:coverage`, `test:chat-research`, `build` and
`check:turbopack` run their Vitest or `next build` step through
`loom slots run`. That step waits for a grant of CPUs from Loom's
machine-wide pool, shared by every Loom app and agent on this machine,
and runs pinned to them. Two cores always stay free. Vitest's
`maxWorkers` and Next's `experimental.cpus` follow the grant
(`LOOM_SLOTS`). Under CI the wrapper runs the step directly, so CI's own
sizing is unchanged. The design is Loom's `docs/machine-slots.md`.

- A gate that prints `Loom slots: waiting …` is queued, not hung. Run
  `pnpm exec loom slots status` to see who holds the CPUs and who is ahead.
  The wait gives up after 60 minutes with exit 122.
- Run these tasks through `pnpm`. Do not call `vitest` or `next build`
  directly to skip the line, and never add `--allow-unpooled`: it is the
  operator's choice.
- The test tasks ask for 4 to 8 CPUs (`--min 4 --max 8`), measured on
  22 November 2026. Alone, the coverage suite took 230 s on 22 CPUs, 287 s
  on 8 and 498 s on 4, so more than 8 barely helps.
  - The floor of 4 makes a run wait for a useful grant rather than start
    on 2 free CPUs: one such run took 18 minutes.
  - With two runs at once and no grants, 33 tests timed out; with grants,
    none did except corpus tests near their old 60 s budget.
- Light multi-threaded steps (tsc, biome) may run as
  `pnpm exec loom slots pin -- <command>`, which keeps them off the two
  free cores without waiting.
- A test budget raised for load (`tests/loadBudget.ts`) states what it
  measured. Fix a slow test's cause before raising its budget, and raise
  it per test, never across the board.

## The gates

`pnpm gate` is the full gate: what CI's required checks and the release
job run, step by step. That is install, `loom check`, lint, translations,
types, both package smokes, the tests with coverage, both builds and `loom
check --production`. `pnpm gate:quick` runs lint, translations and types,
none of which wait for CPUs. Both are `scripts/gate.mjs`.

- Each step runs with only basic variables from the shell (`PATH`, `HOME`,
  the locale) plus CI's placeholders from `.env.ci`, so a gate never sees a
  real credential or needs `.env.local`. Run them under Node 24 (`nvm use`);
  the gate refuses another major version.
- `.env.ci` is plain `KEY=value` lines and must stay equal to `ci.yml`'s
  top-level `env` block; `scripts/gate.test.ts` checks both, and that every
  value is a placeholder.
- Every run logs each step's duration and exit code under the git common
  directory, in `gate-logs/`.
- When CI gains a required `pnpm` step, add it to `STEPS.full`; the test
  fails until you do.
- A passing `pnpm gate` writes a pass record for HEAD's tree under the git
  common directory (`gate-stamps/`). It does so only if the worktree was
  clean before and after (untracked files included), HEAD didn't move,
  `node_modules` is the checkout's own, and no `.env*` other than `.env.ci`
  is at the top. Otherwise it says why there's no record.
- `pnpm gate --rc [rev]` (default `main`) gates a commit in one dedicated
  worktree beside the main checkout (`magickli-gate-rc`), one run at a
  time. Use it to get a record for main's tip before a push.
- The push check (`pnpm gate:install-hook warn|enforce`, run once in the
  main checkout) is a configured git hook. Pushing `main` needs a pass
  record for the pushed commit's tree. `warn` reports and pushes anyway;
  `enforce` refuses. `GATE_OVERRIDE=<sha>` (7 or more characters) lets
  that one commit through, and every check is logged in
  `gate-logs/push.tsv`. Never use `--no-verify`: it also skips the
  private-history guard in `.git/hooks/pre-push`.

## Landing

magickli has opted into Loom's tiered landing. The Loom skill's
`references/landing.md` has the rules; this section fills in magickli's
part.

- **The gates:** the full gate is `pnpm gate`, the quick gate
  `pnpm gate:quick`. Run both in your own worktree; `pnpm gate --rc` is the
  owner's. The push check has been enforcing in the main checkout since
  24 November 2026.
- **Land without asking** (owner's standing authorization, 23 November
  2026): once the work is finished, reviews included, land on local `main`
  from your own worktree as soon as the gates pass, unless told to wait.
  After a quick-tier landing, run `pnpm gate` on the landed commit. Pushing
  stays the owner's.
- **Hot files** and their resolution, then `git add` what changed before
  `git rebase --continue`:
  - `plans/000-current-status.md`: keep both sides' entries;
  - `src/locales/en/messages.po` and `src/locales/he/messages.po`: keep
    both sides' entries, then run `pnpm i18n:extract` and
    `pnpm i18n:check`. Both sides changing the same message is not a hot
    conflict;
  - `src/search/embeddings/manifest.json` and `search-vectors/`: resolve
    the manifest, then run `pnpm search:assemble
    gemini-embedding-2-768-search-v1`, which makes no paid call, and stage
    the rewritten manifest and pruned rows. If it reports a missing row, the
    conflict is not hot.
- **Direct work** (reaching `main` without a full gate before the landing)
  only when the owner says so in the chat. Several sessions land here at
  once, so it isn't the default.
- **No land task yet:** take the landing steps by hand.
