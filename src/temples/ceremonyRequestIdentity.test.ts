import { expect, it, vi } from "vitest";
import type { CreateCeremony, PublishCeremony } from "./ceremonyCommands";
import {
  ceremonyCreateRequestHash,
  ceremonyPublishRequestHash,
} from "./ceremonyRequestIdentity";

vi.mock("server-only", () => ({}));
const create: CreateCeremony = {
  version: 1,
  expectedActorId: "019b0850-0000-7000-8000-000000000001",
  ceremonyId: "019b0850-0000-7000-8000-000000000004",
  templeId: "019b0850-0000-7000-8000-000000000002",
  ritualId: "019b0850-0000-7000-8000-000000000005",
  expectedContentSha256: "a".repeat(64),
  performanceInstantMs: 0,
  timeZone: "Asia/Jerusalem",
};
const publish: PublishCeremony = {
  version: 1,
  expectedActorId: create.expectedActorId,
  ceremonyId: create.ceremonyId,
  expectedHeadVersion: 2,
  expectedContentSha256: create.expectedContentSha256,
  operationId: "019b0850-0000-7000-8000-000000000006",
};
// Independently calculated with Python hashlib from the explicit protocol arrays,
// without importing production code; these literals pin the stored v1 preimages.
it("pins the creation receipt independently of parser/object property order", () => {
  expect(ceremonyCreateRequestHash(create)).toBe(
    "cb129e91ff2cd63ce097815859c23c289af511beb87250145061669160f0fb74",
  );
  expect(
    ceremonyCreateRequestHash(
      Object.fromEntries(
        Object.entries(create).reverse(),
      ) as unknown as CreateCeremony,
    ),
  ).toBe("cb129e91ff2cd63ce097815859c23c289af511beb87250145061669160f0fb74");
});
it("pins publication retry identity independently of parser/object property order", () => {
  expect(ceremonyPublishRequestHash(publish)).toBe(
    "2c415889ea7e86e195bdff7187539dcbeb29ae4415d1b4c107b78ce463e5a06a",
  );
  expect(
    ceremonyPublishRequestHash(
      Object.fromEntries(
        Object.entries(publish).reverse(),
      ) as unknown as PublishCeremony,
    ),
  ).toBe("2c415889ea7e86e195bdff7187539dcbeb29ae4415d1b4c107b78ce463e5a06a");
  expect(
    ceremonyPublishRequestHash({ ...publish, expectedHeadVersion: 3 }),
  ).not.toBe(ceremonyPublishRequestHash(publish));
});
