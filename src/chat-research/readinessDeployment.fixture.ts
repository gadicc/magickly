import type { ResearchReadinessDeployment } from "./readinessDeployment";

/** Synthetic non-adopted readiness settings; no identity or deployment is provisioned. */
export function readinessDeploymentFixture(
  now = 1900000000000,
): ResearchReadinessDeployment {
  return {
    schema_version: 1,
    kind: "private-research-login-readiness",
    origin: "https://research.example.test",
    operatorId: "019aa111-0000-7000-8000-000000000001",
    scopeSha256: "a".repeat(64),
    beginsAtMs: now - 1000,
    expiresAtMs: now + 60000,
  };
}
