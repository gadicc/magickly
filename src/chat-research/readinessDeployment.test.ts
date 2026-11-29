import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  prepareResearchReadinessDeployment,
  RESEARCH_READINESS_ERROR,
  RESEARCH_READINESS_MAX_LEASE_MS,
  readResearchReadinessDeployment,
} from "./readinessDeployment";
import { readinessDeploymentFixture } from "./readinessDeployment.fixture";
import { readResearchWebDeployment } from "./webDeployment";

const input = readinessDeploymentFixture();
const env = () => ({
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_REGION: "lhr1",
  BETTER_AUTH_URL: input.origin,
  MAGICKLI_PRIVATE_RESEARCH_READINESS: "1",
  MAGICKLI_RESEARCH_READINESS_JSON: JSON.stringify(input),
});
it("does not inspect private settings unless the readiness purpose is explicitly enabled", () => {
  expect(
    readResearchReadinessDeployment({
      get MAGICKLI_RESEARCH_READINESS_JSON(): never {
        throw Error("Must not load");
      },
    }),
  ).toBeNull();
});
it("accepts only the separate bounded login purpose and returns owned immutable settings", () => {
  const value = readResearchReadinessDeployment(env());
  expect(value).toEqual(input);
  expect(Object.isFrozen(value)).toBe(true);
  expect(JSON.stringify(value)).not.toMatch(
    /windowId|startupJson|corpus|gateway/,
  );
});
it.each([
  "MAGICKLI_PRIVATE_RESEARCH_MANAGED",
  "MAGICKLI_PRIVATE_RESEARCH_OPERATOR",
  "MAGICKLI_PRIVATE_RESEARCH_LOCAL",
  "MAGICKLI_PRIVATE_RESEARCH_MANAGED_CLEANUP",
])("rejects simultaneous activation of %s", (key) => {
  expect(() =>
    readResearchReadinessDeployment({ ...env(), [key]: "1" }),
  ).toThrow(RESEARCH_READINESS_ERROR);
});
it.each([
  { NODE_ENV: "development" },
  { VERCEL: "0" },
  { VERCEL_REGION: "iad1" },
  { VERCEL_ENV: "development" },
  { BETTER_AUTH_URL: "https://other.example.test" },
  { MAGICKLI_RESEARCH_READINESS_JSON: "Private malformed settings" },
])(
  "refuses unsupported hosting/configuration without diagnostics: %s",
  (change) => {
    expect(() =>
      readResearchReadinessDeployment({ ...env(), ...change }),
    ).toThrow(/^Private research readiness unavailable$/);
  },
);
it.each([
  { origin: "http://research.example.test" },
  { operatorId: "not-a-user" },
  { expiresAtMs: input.beginsAtMs },
  { expiresAtMs: input.beginsAtMs + RESEARCH_READINESS_MAX_LEASE_MS + 1 },
])("rejects invalid purpose bounds: %s", (change) => {
  expect(() =>
    prepareResearchReadinessDeployment({ ...input, ...change }),
  ).toThrow();
});
it("rejects undeclared configuration fields rather than adopting a private startup", () => {
  expect(() =>
    readResearchReadinessDeployment({
      ...env(),
      MAGICKLI_RESEARCH_READINESS_JSON: JSON.stringify({
        ...input,
        startupJson: "unapproved",
      }),
    }),
  ).toThrow(RESEARCH_READINESS_ERROR);
});

it.each(["\n", "\r", "\u2028", "\u2029"])(
  "rejects a hash with a trailing line terminator: %j",
  (suffix) => {
    expect(() =>
      prepareResearchReadinessDeployment({
        ...input,
        scopeSha256: input.scopeSha256 + suffix,
      }),
    ).toThrow();
  },
);

it("dispatches the real web page configuration only to readiness and refuses mixed-purpose fallback", () => {
  expect(readResearchWebDeployment(env())).toEqual({
    mode: "readiness",
    ...input,
  });
  expect(() =>
    readResearchWebDeployment({
      ...env(),
      MAGICKLI_PRIVATE_RESEARCH_MANAGED: "1",
    }),
  ).toThrow(RESEARCH_READINESS_ERROR);
});
