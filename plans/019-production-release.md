# Staged production release

The app-owned release workflow runs for `main` after the reusable quality
workflow succeeds. Vercel's automatic `main` deployment remains disabled.
Both release jobs use the GitHub `Production` environment and read Vercel
project and team IDs from its variables.
Third-party Actions and the Vercel CLI are pinned.

## Deployment credentials (18 December 2026)

The stored token expired on 14 December. Both build and promote-existing
now use [Vercel CLI OIDC](https://vercel.com/docs/cli/oidc). The live policy
`magickly-production-github-release` is restricted to this project and
`https://token.actions.githubusercontent.com` with six exact claims.

- `repository` is `gadicc/magickly` and `repository_id` is `271738405`.
- `ref` is `refs/heads/main` and `environment` is `Production`.
- `workflow_ref` is `gadicc/magickly/.github/workflows/release.yml@refs/heads/main`.
- `aud` is `https://vercel.com/gadicc/magickly/production-release`.
  The separate HTTP smoke identity uses `https://github.com/gadicc`.

Policy inspection confirmed deployment read/write (including promotion)
and read access to deployment checks, project, team and project environment
variables in production and non-production. Review these grants after any
policy change. Every step of a job with `id-token: write` can request an
identity. Keep that permission inside the protected jobs and review all code
they run. `scripts/vercel-oidc.mjs` pins the policy ID and masks both tokens.
It issues ten-minute credentials by phase, including a fresh exchange for
post-promotion checks. A failed exchange stops the release. If it fails after
promotion, inspect the live alias and provider state before any retry.

**First production run passed.** On 18 December 2026,
[run 50343190715](https://github.com/gadicc/magickly/actions/runs/50343190715/job/155308761095)
released `dd8b2a09` from main. All six exchanges succeeded, including the
fresh one after promotion. The settings pull, metadata read, build, staged
deployment, migration, protected smoke checks, promotion and canonical alias
verification passed. The manual `promote-existing` path was skipped. Verify
it with the next reviewed configuration variant.

Keep the expired secret and expiry metadata unused until cleanup is
authorized. Loom's stored-token setup and network check cannot validate
the exchange. The protected migration secret and Trusted Sources rules
are independent.

## Release sequence

The workflow preserves an untouched, mode-0600 production environment snapshot
before preparing build-only placeholders. Loom validates the selected direct
migration connection before building. Vercel metadata determines which unreadable
Sensitive values may receive placeholders, and Loom rejects a built artifact
containing any placeholder marker. A configured protected migration URL overlays
the preserved snapshot only during validation and migration.

The production artifact is uploaded without moving domain aliases. Compatible
Drizzle migrations run before HTTP checks. The staged checks obtain a short-lived
GitHub OIDC identity and send it only to the API-verified production artifact.
Vercel Trusted Sources must restrict that identity to this repository, `main`,
the `Production` GitHub environment, and Vercel's production environment. No
persistent deployment-protection bypass is created by the workflow. Both the
homepage and anonymous Better Auth session endpoint must return exactly HTTP
200, and the latter must return JSON `null`. Redirects and HTML login pages fail.
The auth handler requires the protected legacy-import singleton to be complete
and reconciled; the release workflow never imports the legacy corpus itself.

Only a successful staged check permits promotion. A CLI timeout does not cancel
the provider's promotion, so the following check polls the project's actual
`lastAliasRequest`, verifies the exact production deployment and `magick.ly`
alias, then smokes the public site without a bypass token. A partial failed
promotion also receives the public smoke before the job reports failure. An
unresolved outcome stops with an explicit recovery instruction; the next release
refuses any still-pending alias change regardless of its age. Inspect the Vercel
project/alias and verify the live app before retrying an uncertain promotion.

Provider contracts: [Trusted Sources](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/trusted-sources),
[promotion timeout semantics](https://vercel.com/docs/cli/promote).
## Original rollout notes (historical)

Testing with Vercel CLI 59.13.1 confirmed that `vercel curl` can create a persistent
bypass and that its promotion-status age cutoff is unsuitable as the release
recovery guard. The app's checks use the underlying read-only project state.

This workflow has been reviewed locally. Twenty-four focused release-check
tests pass, including delayed promotion, wrong artifact, old unresolved jobs,
overlapping promotions, partial failure, redirects, and token scoping. Both YAML
files parse and all 25 shell blocks pass syntax checks. A synthetic rehearsal
validates all 24 environment requirements, rejects leaked placeholders and missing
database metadata, and preserves the untouched migration snapshot. These checks
do not establish a successful GitHub or Vercel run. The required environment
policy now includes the active/readable ritual publication policy IDs. Protected
GitHub and Trusted Sources configuration, private storage credentials, fresh
import and deployed acceptance must be completed before the first release.

Read-only GitHub inspection found existing `Preview` and `Production`
environments. `Production` has no environment secrets, variables or branch
policy yet. This does not describe repository-level secrets. Configure the
reviewed release environment through Loom and verify the remote settings before
dispatching a release. Do not bypass the import gate to bootstrap deployment.
