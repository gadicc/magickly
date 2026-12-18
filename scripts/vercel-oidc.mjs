import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

// Public identifiers for https://vercel.com/docs/cli/oidc (manual exchange).
// Never accept the separate Trusted Sources audience used by release-checks.
const audience = "https://vercel.com/gadicc/magickly/production-release";
const policy = "pol_51e12b46-c34a-451d-897b-205017f7f958";

class ExchangeError extends Error {}

export async function issueReleaseToken(
  env,
  request = fetch,
  log = console.log,
  append = appendFileSync,
) {
  if (
    !/^team_[a-zA-Z0-9_-]+$/.test(env.VERCEL_ORG_ID) ||
    !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ||
    !env.GITHUB_OUTPUT ||
    env.GITHUB_ACTIONS !== "true"
  )
    throw new Error("Missing release configuration");

  const issuer = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if (issuer.protocol !== "https:" || issuer.username || issuer.password)
    throw new Error("Invalid identity endpoint");
  issuer.searchParams.set("audience", audience);

  async function token(url, init, field, stage) {
    // No response bodies or underlying fetch errors in the workflow log.
    const send = () =>
      request(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
    let response = await send();
    // A temporary outage after promotion must not leave aliases unchecked.
    if (!response || response.status >= 500) {
      await delay(1000);
      response = await send();
    }
    if (!response?.ok)
      throw new ExchangeError(
        `${stage} failed (${response?.status ?? "network"})`,
      );
    const value = (await response.json().catch(() => null))?.[field];
    if (typeof value !== "string" || !/^[a-zA-Z0-9._~+/-]+=*$/.test(value))
      throw new Error(`Invalid ${stage} response`);
    log(`::add-mask::${value}`);
    return value;
  }

  const identity = await token(
    issuer.href,
    {
      headers: {
        Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}`,
      },
    },
    "value",
    "GitHub identity",
  );
  const access = await token(
    "https://api.vercel.com/login/oauth/token",
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        client_id: "cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp",
        subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
        requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
        team_id_or_slug: env.VERCEL_ORG_ID,
        policy_id: policy,
        subject_token: identity,
      }),
    },
    "access_token",
    "Vercel exchange",
  );
  append(env.GITHUB_OUTPUT, `token=${access}\n`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  issueReleaseToken(process.env).catch((error) => {
    console.error(
      error instanceof ExchangeError
        ? error.message
        : "Could not issue a Vercel release token",
    );
    process.exitCode = 1;
  });
}
