# Ask the private books

```bash
pnpm chat:ask "How does Fortune describe the Four Worlds?"
```

One question, one answer, on this computer. It finds ten passages by vector search
(`src/chat-research/dense.ts`) and adds up to ten beside them on the neighbouring pages,
because an entry often runs over the page. Then the engine's own model, prompt and
checks write the answer. It prints the answer with its sources: author, title,
publisher, year and PDF page, so two editions with one title can be told apart. It never
prints passages. Source numbers can have gaps, because only the passages an answer cites
are listed.

Name an author or a title in the question and those books are searched first: "How do the
two Goetia editions describe Bael?" Seven of the ten passages then come from the books
named, shared between the names, and the other three are the next best of the whole
library. This is plain word matching (`library.mts`), so names need their capitals unless
the question has none, and "Golden Dawn" alone is a topic, not a book. It prints which
books it picked. If you are comparing books and one is missing from that list, name them
with `--book` instead, or the ones it did find will crowd the missing one out.

To search only one book, or only two, name each with words from its label, such as its
author, title, publisher or year. Two books get five passages each, plus neighbours, so
neither crowds the other out. The search only knows the question, so name the subject:
"Do these cover the same material?" gives it nothing to look for.

```bash
pnpm chat:ask --book "peterson lesser key" --book "mathers lesser key" "How do these two describe Bael?"
```

- **Books.** `pnpm chat:ask --books` lists every label. A name that fits no book, or more
  than one, stops before anything is sent.
- **What leaves the computer.** The question goes to Google to be embedded. The
  question and the passages found go to OpenAI. Both go through the AI Gateway, paid
  with `AI_GATEWAY_API_KEY`.
- **Daily limit.** Questions are refused until the owner has approved a limit and it is
  saved as `asks/limit.json`, for example `{"usd_per_day": 2}`; $10 is the most it
  accepts. The most a question could cost, $0.28, is reserved before the question is
  sent. The answer's reported cost then replaces it, plus up to $0.004 for the search.
  An answer that never came back, or failed the engine's checks, stays counted in full.
  Agents don't create or raise the limit without the owner's word.
- **Prices.** It stops first if the Gateway's prices for the answer model differ from
  the recorded ones. The price of embedding a question isn't checked.
- **Check.** `pnpm chat:ask --check` opens the books, their reading order and the vectors,
  and shows the limit. It sends nothing.
- **Kept.** Answered questions, their answers, unusable responses and spending are
  saved in `asks/`, beside the private books in `~/.local/share/magickli/chat-corpus/`,
  never in Git.

Each question stands alone: no follow-ups. The website's research page is separate, is
still off, and still searches by keyword.
