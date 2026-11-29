/** Login-only opt-in; no source grant, accounting window or model capability. */
import "server-only";
import * as v from "valibot";
import { isUuidV7 } from "../lib/ids";
import { parseBoundedResearchJson } from "./boundedJson";

export const RESEARCH_READINESS_MAX_LEASE_MS = 72 * 3600000;
export const RESEARCH_READINESS_ERROR =
  "Private research readiness unavailable";
const time = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const shape = v.strictObject({
  schema_version: v.literal(1),
  kind: v.literal("private-research-login-readiness"),
  origin: v.string(),
  operatorId: v.pipe(
    v.string(),
    v.check((s) => isUuidV7(s) && s === s.toLowerCase()),
  ),
  scopeSha256: v.pipe(v.string(), v.length(64), v.regex(/^[a-f0-9]{64}$/)),
  beginsAtMs: time,
  expiresAtMs: time,
});
/** Private server settings only. These are never browser authorization evidence. */
export type ResearchReadinessDeployment = Readonly<v.InferInput<typeof shape>>;

export function prepareResearchReadinessDeployment(
  input: ResearchReadinessDeployment,
) {
  const value = v.parse(
    shape,
    Object.fromEntries(
      Object.keys(shape.entries).map((key) => [key, Reflect.get(input, key)]),
    ),
  );
  const origin = new URL(value.origin);
  if (
    origin.origin !== value.origin ||
    origin.protocol !== "https:" ||
    value.expiresAtMs <= value.beginsAtMs ||
    value.expiresAtMs - value.beginsAtMs > RESEARCH_READINESS_MAX_LEASE_MS
  )
    throw Error(RESEARCH_READINESS_ERROR);
  return Object.freeze(value);
}

/** Cheap closed-purpose gate. Inherited ordinary site settings are not private research configuration. */
export function readResearchReadinessDeployment(
  env: Readonly<Record<string, string | undefined>>,
): ResearchReadinessDeployment | null {
  if (env.MAGICKLI_PRIVATE_RESEARCH_READINESS !== "1") return null;
  try {
    if (
      env.NODE_ENV !== "production" ||
      env.VERCEL !== "1" ||
      !["production", "preview"].includes(env.VERCEL_ENV!) ||
      env.VERCEL_REGION !== "lhr1" ||
      [
        "MAGICKLI_PRIVATE_RESEARCH_MANAGED",
        "MAGICKLI_PRIVATE_RESEARCH_OPERATOR",
        "MAGICKLI_PRIVATE_RESEARCH_LOCAL",
        "MAGICKLI_PRIVATE_RESEARCH_MANAGED_CLEANUP",
      ].some((key) => env[key] === "1")
    )
      throw Error();
    const raw = env.MAGICKLI_RESEARCH_READINESS_JSON;
    if (typeof raw !== "string") throw Error();
    const input = v.parse(shape, parseBoundedResearchJson(raw, 8192));
    const deployment = prepareResearchReadinessDeployment(input);
    if (env.BETTER_AUTH_URL !== deployment.origin) throw Error();
    return deployment;
  } catch {
    throw Error(RESEARCH_READINESS_ERROR);
  }
}
