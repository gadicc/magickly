# Daily limits

Every daily limit on work that costs money (model calls, embeddings,
server renders) is a policy in [`policies.ts`](policies.ts), reserved
through [`counters.ts`](counters.ts). Read this before adding a route that
spends money on a request, or changing a limit's size.

## The policies

A **pool** is one counter everyone it covers shares; a **user** policy is
a signed-in reader's own counter; a **client** policy is a signed-out
client's (or, for search, renders and pronunciation clips, any client's)
own counter, keyed by an HMAC of its IP address under a key for the day
(`client.ts`).

| Policy | Kind | A day | Counts | Enforced in |
|---|---|---|---|---|
| `RESEARCH_READINESS_POOL` | pool | 100 | login-only private pilot readiness checks | `chat-research/readinessBootstrap.ts` |
| `RESEARCH_READINESS_CLIENT` | client | 20 | those checks from one client | same |
| `CHAT_USER` | user | 100 | chat submissions, AI-reading units and hearing units, signed in | `app/chat/usage.ts`, `reading/allowance.ts`, `speak/respond.ts` |
| `ANONYMOUS_POOL` | pool | 500 | the same, every signed-out reader together | same |
| `CHAT_CLIENT` | client | 20 | chat submissions from one signed-out client | `app/chat/usage.ts` |
| `READING_CLIENT` | client | 10 | AI-reading and hearing units from one signed-out client (plan 081, S4; plan 116, §4; shown on the page) | `reading/allowance.ts`, `speak/respond.ts` |
| `SEARCH_POOL` | pool | 10,000 | searches by meaning, the whole site | `search/usage.ts` |
| `SEARCH_CLIENT` | client | 100 | searches by meaning from one client | `search/usage.ts` |
| `RENDER_POOL` | pool | 20,000 | fresh renders of personal images, the whole site | `render/renderAllowance.ts` |
| `RENDER_CROSS_SITE_POOL` | pool | 2,000 | the part of those from outside the site's own pages | same |
| `RENDER_CLIENT` | client | 60 | fresh personal renders one client causes | same |
| `SAY_POOL` | pool | 2,000 | fresh renders of pronunciation clips, the whole site | `app/api/enochian/say/…/route.ts` |
| `SAY_CLIENT` | client | 100 | fresh pronunciation renders from one client | same |
| `SPEAK_POOL` | pool | 2,500 | hundreds of characters the translator's speaker sends the voice, the whole site; a reader's hearing unit is also capped at 2,250 characters | `translate/speak/respond.ts` |

The readiness page has an explicit exception to the response convention below:
quota refusal uses the same private404 as an unavailable/unauthorized readiness
page, with `private, no-store` response headers. It reveals neither operator
membership nor whether a pilot is active. The20-per-client/100-pool allowance is
for a few explicit login reloads; it reserves before fresh auth and creates no
research window, packet or source-policy row. Ordinary usage counters are written; the existing normal authentication
path can also delete an expired session. It does not refresh the session. These caps bound admitted auth work, not every denied counter request
or the hosting account's spend. Normal readiness has no background polling.

Why these sizes (24 November 2026):

- **Chat and readings.** 500 signed-out units a day was the original
  budget. Without a per-client share one script could use it all and stop
  chat for every signed-out reader; 20 submissions is more than a reader
  asks in a sitting. The reading keeps its own 10 units, as plan 081 set.
- **Search.** One embedding call a search. The dialog searches by meaning
  only when the reader asks, so 100 a client is generous; 10,000 bounds
  the day's cost.
- **Renders.** Only contracts with `personal: true` (`kamea-sigil`,
  `rose-sigil`, `astro-geomancy-chart`) are counted: their free text makes
  every request a possible new CDN key. Every other image has a closed set
  of inputs the CDN soon holds. A CDN hit never reaches the function, so
  only fresh renders count; personal images are sent without
  stale-while-revalidate, so no background refresh (from the CDN, not a
  reader) is counted either. The worst kamea sigil measured took about 2 s
  (about $0.00012 at Vercel's London prices), so 20,000 bounds a day at
  about $2.40; the generators draw in the browser and call the API only to
  export or share, so 60 a client is a busy reader's day. The cross-site
  pool keeps link previews, hotlinks and scripts from using up what the
  site's readers need. Headers can be forged, so it is fairness, not a
  boundary: the client and site pools are the bound.
- **Pronunciation clips** (plan 113, decisions C and E). A dictionary
  word's reading is rendered by a synthetic voice the first time anyone
  plays it, then stored and served to everyone from storage, uncounted.
  Only a dictionary headword's own reading is ever rendered: its phoneme
  tag is at most 71 characters (50 on average), so a render costs at most
  about $0.0028 (George, $0.00004 a character of the tag, measured 30
  November 2026), and 2,000 bound a day at about $5.70. 100 is far more
  new words than a reader plays in a day. They are their own limit, not
  the readers' AI allowance: like search, one short call, and its clip
  then serves every reader (Gadi, 30 November 2026). A failed render stays
  counted.
- **The translator's speaker** (plan 116, §4). A press voices the
  reader's Enochian, up to 200 words, in one render a part, and is
  counted against the reader's own allowance: one unit plus one per 25
  words, and at least one per 2,250 characters sent to the voice, so a
  unit buys at most about $0.09 of voicing whatever the words (real text,
  about 50 characters a word, never reaches it), from `CHAT_USER`, or
  `READING_CLIENT` and `ANONYMOUS_POOL` (Gadi's rule: a call a reader
  triggers draws on their allowance). Units
  alone don't bound the day, so `SPEAK_POOL` counts what the voice is
  sent, in hundreds of characters of phoneme tags, rounded up a press:
  2,500 is about $10 at $0.00004 a character (about 28 hearings of Key
  19). It is reserved in the same statement as the reader's units, and
  when it refuses, voicing stops for everyone until midnight UTC. Both go
  back only when nothing was generated (a provider's 401, 403, 404 or 429
  on every part).
- **What they don't stop.** Someone with many addresses (one IPv6 /48 is
  65,536 /64 buckets) can use up a shared pool on purpose: 17 addresses
  empty `ANONYMOUS_POOL`'s day (each holds a chat bucket of 20 and a
  reading bucket of 10) and 334 `RENDER_POOL`'s. The pools
  bound the cost; they don't keep the feature up for everyone else.

### Other limits

Limits on something other than paid work keep their own counters, beside
the feature they guard. List each here, so this file finds them all.

- **Failed temple join-code lookups:** `JOIN_FAILURES_PER_DAY` (10 an
  account a UTC day) in `src/temples/joinAttempts.ts`, table
  `temple_join_failures` (plan 098, M2). Against guessing codes: only the
  guessing account is refused, and a matching code gives its lookup back.

## How a limit works

- **Reserve before the work, and keep it.** A request reserves its units
  before it calls the provider or renders; a call that fails may still
  have cost, so it stays counted. Only work that provably never started
  is given back (`returnDailyUsage`, as the reading does).
- **Narrowest first, all or none, one statement.** `reserveTogether`
  takes every bucket in a single SQL statement, in order: each guarded
  upsert runs only if the one before took its units, and a refusal fails
  the statement, which undoes the others. So a client over its own limit
  never touches a pool, a pool that refuses leaves the client's bucket as
  it was, and no transaction is needed. Use `@/db/neon` (HTTP, one round
  trip, no connection held), not `@/db/neonFull`, whose direct connections
  a burst could use up; never call it inside a transaction, and name each
  subject once. A refusal shows in Neon's logs as `division by zero`.
- **Atomic and day-stamped.** Each counter is one row in
  `chat_daily_usage` (named for its first user), updated with a guarded
  upsert, so concurrent requests on any instance never overshoot, and a
  stale request from before midnight UTC never rolls a row's day back.
  The purge-readings cron deletes earlier days' rows, so no client bucket
  outlives its day.
- **No address is stored.** A client's subject is
  `<prefix>:<HMAC-SHA-256 of the address>` under an HKDF key from the auth
  secret, the policy's label and the day. IPv6 addresses are cut to their
  /64; a request with no usable address shares `<prefix>:none`.
- **Refusals are never cached.** Send `refusalHeaders(resetAt)`: a 429
  with `Retry-After` and `Cache-Control: no-store`, so the CDN never keeps
  a refusal under a URL it would otherwise serve.
- **Same-origin where a reader's allowance is spent.** Routes that spend
  an allowance on a model call (chat, the reading, search) refuse requests
  that aren't from the site's own pages (`src/lib/sameOrigin.ts`), as a
  pronunciation clip's first render does (a stored clip is served to
  anyone). Image renders can't: an image is loaded without an `Origin`,
  and shared links must work, so they use the cross-site pool instead.
- **Fail closed.** If the counters can't be reached, the request fails
  (search answers 503 and text search carries on).
- **Only where it's needed.** Load the database and the secret only on the
  path that counts (the render route imports `@/db/neon` inside it), so a
  route's uncounted requests don't depend on them. `requestClientSubject`
  reads the auth secret alone, not the rest of the auth configuration.

## Adding a limit

1. Add a policy to `policies.ts` and to `LIMIT_POLICIES`: a pool's
   `subject`, or a client policy's `prefix` and `label`
   (`magickli/<purpose>/client-cap/v1`), each unique (the test checks).
2. Reserve in the route's server code, before the work:

   ```ts
   const now = new Date();
   const reserved = await reserveTogether(
     db, // @/db/neon
     [
       clientBucket(MY_CLIENT, requestClientSubject(request, MY_CLIENT, now)),
       poolBucket(MY_POOL),
     ],
     1,
     now,
   );
   if (!reserved.ok)
     return new Response("…", {
       status: 429,
       headers: refusalHeaders(usageDay(now).resetAt),
     });
   ```

   Take the database as a parameter where you can, so a test passes
   PGlite's (`createMemoryPgliteHarness({ schema: { chatDailyUsage } })`),
   and mock `@/limits/request` there, which needs the deployment's secret.
3. Add the policy's row to the table above, with why it is that size.
   `policies.test.ts` fails until every policy is in this file.

## Outside the app

A Vercel Firewall rate-limit rule is the only thing that sees requests the
CDN answers from cache, so it is what stops someone hammering a cached URL
for bandwidth. It is configured in Vercel, not here, and changing it is the
owner's call. Record any such rule in this section when it is added.

The project's rate-limit rules (Vercel Firewall, per IP, fixed 60 s
window; the firewall counts every matching request, cached or not, and
its counters are per region):

| Rule | Paths | A minute | Over the limit |
|---|---|---|---|
| `render-sigil` | `/api/render/rose-sigil`, `kamea-sigil`, `astro-geomancy-chart` | 20 | 429 (enforced 24 November 2026) |
| `render-images` | every other `/api/render/*`, and `/api/treeOfLife` | 600 | 429 (enforced 24 November 2026) |
| `chat` | `/chat/api*` | 20 | logged only |
| `say` (proposed, plan 113) | `/api/enochian/say/*` | the owner's choice | not yet added |

The `say` rule is optional. A stored clip is sent with a year's
`s-maxage`, so the CDN answers its URL until the next deploy; a deploy
starts with an empty cache, so each clip's first request after one
reaches the function and costs a storage read. A query-string variant of
its URL misses the CDN every time and costs a function call and a
storage read, never a render, which the rule would stop.

Two deny rules sit beside them: `render-encoded-path` (a `%` in a render
path) and `Retire legacy file2 writes`. Crawlers are not exempt; the
render images they fetch are the closed-input ones, far below 600 a
minute an address. We want search engines to index every image, so if
crawlers ever reach that limit, exempt verified bots from `render-images`
(a follow-up in `plans/000-current-status.md`) rather than raising it.
