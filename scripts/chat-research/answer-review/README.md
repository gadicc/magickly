# Answer review

Compares two ways of finding passages by the answers they lead to, for an owner
who has little time to mark answers. An independent agent gives an opinion of
every answer, and the owner approves or disputes the opinions.

| Setup | Search |
| --- | --- |
| `keyword` | BM25, `src/chat-research/lexical.ts` |
| `vector` | embeddings, `src/chat-research/dense.ts` |

Both get up to ten passages, so only the search differs, and both use the engine's
own prompt, limits and answer checks. The corpus, vectors, questions and results
are private and stay outside Git; the output directory is new, mode 0700.

## Steps

1. **Plan.** Makes no request. It checks the inputs and gives the most the
   keyword setup could cost. The vector setup needs a paid search first, so its
   ceiling appears only in a live run.

   ```sh
   node --conditions=react-server --import tsx scripts/chat-research/answer-review/trial.mts \
     run --corpus <dir> --vectors <vectors.bin> --questions <questions.jsonl> --output <new dir>
   ```

   A question is one line: `{"id":"Q01","question":"…"}`. Leave out any that
   helped choose a search, or the result will favour it.
2. **Run.** Add `--live --max-usd <n>` with `AI_GATEWAY_API_KEY` set. Each question
   goes to the embedding provider once, and with its passages to the answer model
   twice. The run stops first if the Gateway's prices have changed. A question is
   sent only if the highest possible cost of both its answers fits under the cap;
   otherwise both setups skip it. The tiny embedding charges are not counted.
   Nothing is retried. A failed search or answer counts against its setup.
3. **Judge.** Give an agent that had no part in the work `packets.json` and
   [`rubric.md`](rubric.md), copied to a directory of their own. Never show it this
   page, `seed.json`, `answers.json`, `ledger.json` or the `response-*` files. Save its answer as `judgments.json`.
4. **Review.** `trial.mts review --output <dir>` writes `review.html`, which makes no
   requests. The least certain opinions come first, so stopping early is fine. Save
   the decisions as `decisions.json` in the same directory.
5. **Report.** `trial.mts report --output <dir>` reveals the setups and counts,
   with every failure and exclusion. An opinion you left undecided counts as the
   judge gave it. A disputed one counts for neither setup. If more than a
   stray search or answer failed, discard the run: that was an outage.

## When the owner can't judge the answers

Agents can stand in, but test them, and save `{}` as `decisions.json`:

- Write down what would count as a lead before anyone sees the setups.
- Judge twice, with new agents who aren't told of the first verdicts. Mix in copies
  of good answers with a mistake planted in each (a changed fact, a wrong citation,
  a false refusal), never beside the original. Report how many were caught.
- Send each disagreement to a third judge. Call it a lead only if it survives every
  disputed answer going against it.
- Give each judge a scratch folder of their own, keep the list of plants outside
  every folder they use, and check afterwards what they opened.
- Judges can't see what both searches missed. If the right pages are known, count
  how often each search found one.

## What the result means

An agent's opinion, approved by the owner or not, is not an expert label. Report it
as what it is.
