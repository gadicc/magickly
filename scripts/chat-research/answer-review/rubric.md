# Judging two answers

Each packet has a question, two answers and one shared list of passages. The
order says nothing about how an answer was made. Don't try to work it out. Judge
each answer on its own merits, not against the other.

For each answer, read every passage in the packet, and search the corpus when an
answer says the books don't cover something.

- `supported`: every claim follows from the passages it cites, and it answers the
  question.
- `partly_supported`: the main point holds, but a claim goes too far, contradicts
  the passage it cites or isn't in it, or the answer misses part of the question
  that the books do cover.
- `not_supported`: the main point does not follow from the cited passages. That
  includes a right answer whose only citation doesn't hold it.
- `right_to_decline` / `wrong_to_decline`: it said it could not answer. Right only
  if the corpus does not hold the answer either.
- `no_answer`: nothing usable came back.

Points that need care:

- **Answer or refusal.** Go by what the text does, not by `status` or a stock line
  such as "does not establish a complete answer". If it answers any of the main
  question, judge it as an answer. If it gives only side facts, judge it as a
  refusal.
- **Wrong source.** If the question names a book, author or edition and the answer
  uses another, it is `not_supported` if it passes that off as the named one, and
  `partly_supported` if it says it is another. Two editions can share a title:
  don't mark an answer down for that alone.
- **Gaps.** Saying that part of the question isn't covered is not a fault if the
  books really don't cover it.
- **Style.** Internal labels, stock lines and clumsy wording don't lower a verdict.

`cites` names the packet's passages. If an answer's text still says something like
"passages 3 and 7", that is its own numbering: ignore it and go by `cites`.

Judge against the books, not against outside knowledge or whether magick works.
Write `reason` in your own words, for someone who has not read the passages, and
name the claim, citation or gap that decided any lower verdict. When confidence is
`low`, use `ask_owner` for the one thing that would settle it.

Return a JSON array with two entries for each packet:

```json
{"question_id":"Q01","label":"A","verdict":"supported","confidence":"high","reason":"…","passages":["p3"],"ask_owner":null}
```
