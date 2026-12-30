import { createHash } from "node:crypto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { RitualParticipantMemory } from "../../src/doc/ritualParticipantMemory";
import { createUuidV7 } from "../../src/lib/ids";
import { OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW } from "../../src/offline/lease";
import { OfflineRitualRepository } from "../../src/offline/repository";
import {
  type RitualBundleV2,
  RitualOfflineDatabase,
} from "../../src/offline/storage";
import {
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "../../src/temples/ceremonyPayload";
import { ceremonyContextId as id } from "./ceremonyContext";
import { ceremonyProfile } from "./ceremonySchema";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
export async function ceremonyReaderFixture() {
  const { source: body, schema } = ceremonyProfile([
    { role: "stolistes", title: true, grammar: false },
  ]);
  const binding = {
    ownerId: id(42),
    epoch: id(50),
    ritualId: id(3),
    bundleId: id(51),
    manifestSha256: "d".repeat(64),
    contentSha256: sha(body),
    schema,
  };
  const pin = {
    templeId: id(1),
    ceremonyId: id(2),
    revision: 1,
    ritualId: binding.ritualId,
    contentSha256: binding.contentSha256,
    locale: "en" as const,
  };
  const source = serializeCeremonyPayload(
    createCeremonyPayload(
      {
        version: 1,
        pin,
        performanceInstantMs: 1000,
        timeZone: "UTC",
        nonce: "a".repeat(64),
        roles: [
          {
            role: "stolistes",
            needs: { title: true, grammar: false },
            binding: { kind: "value", title: "Soror" },
          },
        ],
      },
      schema,
    )!,
  );
  const payloadSha256 = sha(source);

  const original = { binding, body, pin, payloadSha256 };
  let now = 1000;
  const options = { indexedDB: new IDBFactory(), IDBKeyRange };
  const db = new RitualOfflineDatabase(
    `synthetic-context-${createUuidV7()}`,
    options,
  );

  const repo = new OfflineRitualRepository(db, () => now);
  const account = await repo.activateAccount(original.binding.ownerId);
  const ritual = original.binding.ritualId;
  const pending = await repo.beginCheck(account, ritual);
  const bundle: RitualBundleV2 = {
    version: 2,
    rendererFormat: "jrt-v2",
    ownerId: account.ownerId,
    ritualId: ritual,
    bundleId: original.binding.bundleId,
    manifestSha256: original.binding.manifestSha256,
    title: "Synthetic context",
    renderedJson: original.body,
    renderedSha256: original.binding.contentSha256,
    assets: [],
    occurrences: [],
  };
  const accepted = await repo.acceptPermission(
    pending,
    {
      requestId: pending.requestId,
      ownerId: account.ownerId,
      ritualId: ritual,
      kind: "granted",
      grant: {
        version: 1,
        leaseId: createUuidV7(),
        ownerId: account.ownerId,
        ritualId: ritual,
        checkedAtMs: now,
        respondedAtMs: now,
        expiresAtMs: now + WINDOW,
        sourceEdit: false,
      },
    },
    {
      bundleId: bundle.bundleId,
      manifestSha256: bundle.manifestSha256,
      outputFormatVersion: "2",
    },
  );
  if (
    accepted !== "accepted" ||
    !(await repo.installBundle(pending, bundle, []))
  )
    throw new Error("Synthetic bundle setup failed");

  const memory = new RitualParticipantMemory(() => now);
  const scope = { ...binding, ...account };
  memory.adopt(scope, scope);
  memory.selectCeremony(pin, payloadSha256);
  return {
    account,
    repo,
    db,
    ritual,
    memory,
    original,
    binding: scope,
    get now() {
      return now;
    },
    set now(value: number) {
      now = value;
    },
  };
}
