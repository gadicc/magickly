# Judging two answers

Each packet has a question, two answers and one shared list of passages. The
order says nothing about how an answer was made. Don't try to work it out.

For each answer, read every passage in the packet, and search the corpus when an
answer says the books don't cover something.

- `supported`: every claim follows from the passages it cites, and it answers the
  question.
- `partly_supported`: the main point holds, but a claim goes too far or part of
  the question is missed.
- `not_supported`: the main point does not follow from the cited passages.
- `right_to_decline` / `wrong_to_decline`: it said it could not answer. Right only
  if the corpus does not hold the answer either.
- `no_answer`: nothing usable came back.

`cites` names the packet's passages. If an answer's text still says something like
"passages 3 and 7", that is its own numbering: ignore it and go by `cites`.

Judge against the books, not against outside knowledge or whether magick works.
Write `reason` in your own words, for someone who has not read the passages. When
confidence is `low`, use `ask_owner` for the one thing that would settle it.


Return a JSON array with two entries for each packet:

```json
{"question_id":"Q01","label":"A","verdict":"supported","confidence":"high","reason":"…","passages":["p3"],"ask_owner":null}
```
