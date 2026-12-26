# Ask the private books

```bash
pnpm chat:ask "How does Fortune describe the Four Worlds?"
```

One question, one answer, on this computer. It finds ten passages by vector search
(`src/chat-research/dense.ts`), then the engine's own model, prompt and checks write
the answer. It prints the answer with its sources: author, title, publisher, year and
PDF page, so two editions with one title can be told apart. It never prints passages.
Source numbers can have gaps, because only the passages an answer cites are listed.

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
- **Check.** `pnpm chat:ask --check` opens the books and vectors and shows the limit. It
  sends nothing.
- **Kept.** Answered questions, their answers, unusable responses and spending are
  saved in `asks/`, beside the private books in `~/.local/share/magickli/chat-corpus/`,
  never in Git.

Each question stands alone: no follow-ups. The website's research page is separate, is
still off, and still searches by keyword.
