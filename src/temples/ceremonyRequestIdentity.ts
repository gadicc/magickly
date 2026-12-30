import "server-only";
import { createHash } from "node:crypto";
import type { CreateCeremony, PublishCeremony } from "./ceremonyCommands";

const hash = (domain: string, fields: readonly (number | string)[]) =>
  createHash("sha256")
    .update(domain + JSON.stringify(fields), "utf8")
    .digest("hex");
/** Stable v1 receipt preimage. Never hash entered forms, draft choices or payload bytes here. */
export function ceremonyCreateRequestHash(request: CreateCeremony): string {
  return hash("magickli:ceremony-create:v1\n", [
    request.version,
    request.expectedActorId,
    request.ceremonyId,
    request.templeId,
    request.ritualId,
    request.expectedContentSha256,
    request.performanceInstantMs,
    request.timeZone,
  ]);
}
/** Parser property order may change without changing a retained publication's retry identity. */
export function ceremonyPublishRequestHash(request: PublishCeremony): string {
  return hash("magickli:ceremony-publish:v1\n", [
    request.version,
    request.expectedActorId,
    request.ceremonyId,
    request.expectedHeadVersion,
    request.expectedContentSha256,
    request.operationId,
  ]);
}
