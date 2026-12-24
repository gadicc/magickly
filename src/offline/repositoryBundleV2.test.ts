import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it, vi } from "vitest";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { readRitualReaderV2 } from "../doc/ritualReaderV2";
import { createUuidV7 } from "../lib/ids";
import {
  type OfflineAccount,
  type PendingPermissionCheck,
  type PermissionReply,
  OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW,
} from "./lease";
import {
  type AcceptedBundleBinding,
  OfflineRitualRepository,
} from "./repository";
import {
  type ReadAssetEntry,
  type RitualBundle,
  type RitualBundleAnyV,
  type RitualBundleV2,
  RitualOfflineDatabase,
  type StoredAsset,
} from "./storage";

const A = "019af015-0000-7000-8000-000000000001";
const R = "019af015-0000-7000-8000-000000000010";
const R2 = "019af015-0000-7000-8000-000000000011";
const START = 2_000_000_000_000;
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg"><path id="part" d="M0 0L1 1"/></svg>';
const instances: RitualOfflineDatabase[] = [];
const id = (n: number) =>
  `019af015-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
afterEach(() => {
  for (const db of instances.splice(0)) db.close();
  vi.restoreAllMocks();
});
async function digest(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
function fixture() {
  const options = { indexedDB: new IDBFactory(), IDBKeyRange };
  const name = `synthetic-bundle2-${createUuidV7()}`;
  const db = new RitualOfflineDatabase(name, options);
  instances.push(db);
  let now = START;
  const repo = new OfflineRitualRepository(db, () => now);
  return {
    db,
    repo,
    options,
    name,
    get now() {
      return now;
    },
    set now(value: number) {
      now = value;
    },
  };
}
function grant(
  pending: PendingPermissionCheck,
): Extract<PermissionReply, { kind: "granted" }> {
  return {
    requestId: pending.requestId,
    ownerId: pending.ownerId,
    ritualId: pending.ritualId,
    kind: "granted",
    grant: {
      version: 1,
      leaseId: createUuidV7(),
      ownerId: pending.ownerId,
      ritualId: pending.ritualId,
      checkedAtMs: pending.startedAtMs,
      respondedAtMs: pending.startedAtMs,
      expiresAtMs: pending.startedAtMs + WINDOW,
      sourceEdit: false,
    },
  };
}
function binding(bundle: RitualBundleAnyV): AcceptedBundleBinding {
  return {
    bundleId: bundle.bundleId,
    manifestSha256: bundle.manifestSha256,
    ...(bundle.version === 2 ? { outputFormatVersion: "2" as const } : {}),
  };
}
async function data2(account: OfflineAccount, ritualId = R, count = 1) {
  const sha256 = await digest(SVG);
  const assets: ReadAssetEntry[] = Array.from(
    { length: count },
    (_, index) => ({
      key: id(0xa0 + index),
      reference: `/synthetic/stored-${index}.svg`,
      sha256,
      mime: "image/svg+xml",
      bytes: new Blob([SVG]).size,
      purpose: "read",
    }),
  );
  const renderedJson = JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {
      candidate: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
    },
    children: [
      {
        type: "person",
        referenceId: "Person0000000001",
        role: "candidate",
        form: "subject",
      },
      ...assets.map((asset) => ({
        type: "img",
        src: asset.reference + "#part",
      })),
    ],
  });
  if (!readRitualReaderV2(renderedJson))
    throw new Error("Invalid real reader2 fixture");
  const bundle: RitualBundleV2 = {
    version: 2,
    rendererFormat: "jrt-v2",
    ownerId: account.ownerId,
    ritualId,
    bundleId: createUuidV7(),
    title: "Synthetic stored participants",
    renderedJson,
    renderedSha256: await digest(renderedJson),
    // A synthetic accepted identity, not a claim of network/manifest verification.
    manifestSha256: await digest(`synthetic-manifest2:${renderedJson}`),
    assets,
    occurrences: assets.map((asset, index) => ({
      path: [index + 1],
      src: asset.reference + "#part",
      displayFragment: "#part",
      assetKey: asset.key,
    })),
  };
  const blobs: StoredAsset[] = assets.map((entry) => ({
    ...entry,
    ownerId: account.ownerId,
    ritualId,
    bundleId: bundle.bundleId,
    blob: new Blob([SVG], { type: entry.mime }),
  }));
  return { bundle, assets: blobs };
}
async function data1(account: OfflineAccount, ritualId = R) {
  const source = "legacy-image";
  const entry = {
    key: "image",
    reference: "/synthetic/legacy.png",
    sha256: await digest(source),
    mime: "image/png",
    bytes: source.length,
    purpose: "read" as const,
  };
  const renderedJson = JSON.stringify({
    children: [{ type: "img", src: entry.reference }],
  });
  const bundle: RitualBundle = {
    version: 1,
    rendererFormat: "jrt-v1",
    ownerId: account.ownerId,
    ritualId,
    bundleId: createUuidV7(),
    title: "Synthetic legacy",
    renderedJson,
    renderedSha256: await digest(renderedJson),
    manifestSha256: await digest("synthetic-manifest1"),
    assets: [entry],
    occurrences: [
      {
        path: [0],
        src: entry.reference,
        displayFragment: "",
        assetKey: entry.key,
      },
    ],
  };
  return {
    bundle,
    assets: [
      {
        ...entry,
        ownerId: account.ownerId,
        ritualId,
        bundleId: bundle.bundleId,
        blob: new Blob([source], { type: entry.mime }),
      },
    ],
  };
}
async function ready() {
  const f = fixture(),
    account = await f.repo.activateAccount(A);
  const pending = await f.repo.beginCheck(account, R),
    data = await data2(account);
  expect(
    await f.repo.acceptPermission(
      pending,
      grant(pending),
      binding(data.bundle),
    ),
  ).toBe("accepted");
  await expect(
    f.repo.installBundle(pending, data.bundle, data.assets),
  ).resolves.toBe(true);
  return { ...f, f, account, pending, data };
}

it("installs and reads genuine unresolved2 without leaking it through the legacy API", async () => {
  const { f, account, data } = await ready();
  const read = await f.repo.readSupportedBundle(account, R);
  expect(read).toEqual(data.bundle);
  expect(
    (await f.repo.readAsset(account, R, data.bundle.assets[0].key))?.size,
  ).toBe(data.assets[0].blob.size);
  expect(await f.repo.listDownloadedRitualIds(account)).toEqual([R]);
  const state = await f.repo.runtimeState([R]);
  expect(state.resources[0]).toMatchObject({
    ritualId: R,
    read: true,
    readDeadlineMs: START + WINDOW,
  });
  const counts = [await f.db.bundles.count(), await f.db.assets.count()];
  expect(await f.repo.readBundle(account, R)).toBeNull();
  expect([await f.db.bundles.count(), await f.db.assets.count()]).toEqual(
    counts,
  );
});

it.each(["1", 2, null, ""])(
  "rejects invalid granted-binding pin %s before writing",
  async (pin) => {
    const f = fixture(),
      account = await f.repo.activateAccount(A),
      pending = await f.repo.beginCheck(account, R);
    const data = await data2(account);
    const bad = {
      ...binding(data.bundle),
      outputFormatVersion: pin,
    } as unknown as AcceptedBundleBinding;
    await expect(
      f.repo.acceptPermission(pending, grant(pending), bad),
    ).rejects.toThrow("INVALID");
    expect(await f.db.authorizations.count()).toBe(0);
    expect((await f.db.checks.get([A, R]))?.acceptedLeaseId).toBeUndefined();
  },
);

it("applies denial even when an ignored binding has a malformed pin", async () => {
  const { f, account, data } = await ready();
  const pending = await f.repo.beginCheck(account, R);
  const bad = {
    ...binding(data.bundle),
    outputFormatVersion: "bad",
  } as unknown as AcceptedBundleBinding;
  await expect(
    f.repo.acceptPermission(
      pending,
      { requestId: pending.requestId, ownerId: A, ritualId: R, kind: "denied" },
      bad,
    ),
  ).resolves.toBe("accepted");
  expect(await f.db.bundles.count()).toBe(0);
  expect(await f.db.assets.count()).toBe(0);
});

it("preserves exact legacy check keys for no binding and an undefined or absent pin", async () => {
  const f = fixture(),
    account = await f.repo.activateAccount(A),
    data = await data1(account);
  for (const mode of ["none", "absent", "undefined"] as const) {
    const pending = await f.repo.beginCheck(account, R);
    const accepted =
      mode === "none"
        ? undefined
        : {
            ...binding(data.bundle),
            ...(mode === "undefined" ? { outputFormatVersion: undefined } : {}),
          };
    await f.repo.acceptPermission(pending, grant(pending), accepted);
    expect(Reflect.ownKeys((await f.db.checks.get([A, R])) ?? {})).toEqual([
      "ownerId",
      "ritualId",
      "accountEpoch",
      "requestId",
      "startedAtMs",
      "acceptedLeaseId",
      ...(mode === "none" ? [] : ["bundleId", "manifestSha256"]),
    ]);
  }
});

it.each(["unpinned2", "pinned1", "corrupt"] as const)(
  "refuses %s on a current accepted check",
  async (mode) => {
    const f = fixture(),
      account = await f.repo.activateAccount(A);
    const data =
      mode === "pinned1" ? await data1(account) : await data2(account);
    const accepted =
      mode === "unpinned2"
        ? {
            bundleId: data.bundle.bundleId,
            manifestSha256: data.bundle.manifestSha256,
          }
        : { ...binding(data.bundle), outputFormatVersion: "2" as const };
    const pending = await f.repo.beginCheck(account, R);
    expect(
      await f.repo.acceptPermission(pending, grant(pending), accepted),
    ).toBe("accepted");
    if (mode === "corrupt") {
      const row = await f.db.checks.get([A, R]);
      // Deliberate persisted corruption, outside the accepted-binding API.
      await f.db.table("checks").put({ ...row, outputFormatVersion: "3" });
    }
    expect(await f.repo.installBundle(pending, data.bundle, data.assets)).toBe(
      false,
    );
  },
);

it("renews held2 only for a matching profile, id and manifest hash", async () => {
  const { f, account, data } = await ready();
  const initial = (await f.db.bundles.get([A, R]))?.authorization;
  f.now += 1_000;
  const mismatch = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(mismatch, grant(mismatch), {
    bundleId: data.bundle.bundleId,
    manifestSha256: data.bundle.manifestSha256,
  });
  expect((await f.db.bundles.get([A, R]))?.authorization).toEqual(initial);
  const match = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(match, grant(match), binding(data.bundle));
  expect(
    (await f.db.bundles.get([A, R]))?.authorization.grant?.leaseId,
  ).not.toBe(initial?.grant?.leaseId);
  expect((await f.db.bundles.get([A, R]))?.authorization.localDeadlineMs).toBe(
    f.now + WINDOW,
  );
});

it.each([
  [2, "jrt-v1"],
  [1, "jrt-v2"],
  [3, "jrt-v3"],
] as const)(
  "rejects invalid format/renderer pair %s %s",
  async (version, rendererFormat) => {
    const f = fixture(),
      account = await f.repo.activateAccount(A),
      data = await data2(account);
    const pending = await f.repo.beginCheck(account, R);
    await f.repo.acceptPermission(
      pending,
      grant(pending),
      binding(data.bundle),
    );
    const bad = {
      ...data.bundle,
      version,
      rendererFormat,
    } as unknown as RitualBundleAnyV;
    await expect(
      f.repo.installBundle(pending, bad, data.assets),
    ).rejects.toThrow("INVALID");
  },
);

it.each([
  "raw1",
  "bad-person",
  "src",
  "fragment",
  "path",
  "unused",
  "blob-hash",
  "blob-mime",
  "blob-size",
] as const)("rejects incomplete2 %s", async (fault) => {
  const f = fixture(),
    account = await f.repo.activateAccount(A),
    data = await data2(account);
  const pending = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(pending, grant(pending), binding(data.bundle));
  if (fault === "raw1") {
    data.bundle.renderedJson = JSON.stringify({
      children: [
        { type: "text", value: "Literal" },
        { type: "img", src: data.bundle.occurrences[0].src },
      ],
    });
    data.bundle.renderedSha256 = await digest(data.bundle.renderedJson);
  }
  if (fault === "bad-person") {
    const raw = JSON.parse(data.bundle.renderedJson);
    raw.children[0].form = "not-a-form";
    data.bundle.renderedJson = JSON.stringify(raw);
    data.bundle.renderedSha256 = await digest(data.bundle.renderedJson);
  }
  if (fault === "src") data.bundle.occurrences[0].src += "wrong";
  if (fault === "fragment")
    data.bundle.occurrences[0].displayFragment = "#wrong";
  if (fault === "path") data.bundle.occurrences[0].path = [9];
  if (fault === "unused") {
    const entry = {
      ...data.bundle.assets[0],
      key: id(999),
      reference: "/synthetic/unused.svg",
    };
    data.bundle.assets.push(entry);
    data.assets.push({ ...data.assets[0], ...entry });
  }
  if (fault === "blob-hash")
    data.assets[0].blob = new Blob(["X".repeat(SVG.length)], {
      type: "image/svg+xml",
    });
  if (fault === "blob-mime")
    data.assets[0].blob = new Blob([SVG], { type: "image/png" });
  if (fault === "blob-size") {
    data.assets[0].blob = new Blob([SVG + " "], { type: "image/svg+xml" });
    // Keep the digest correct so the size guard, not a later hash failure, discriminates.
    data.assets[0].sha256 = data.bundle.assets[0].sha256 = await digest(
      SVG + " ",
    );
  }
  await expect(
    f.repo.installBundle(pending, data.bundle, data.assets),
  ).rejects.toThrow("INCOMPLETE");
});

it.each([
  "future",
  "key",
  "upper-key",
  "source",
  "mime",
  "zero",
  "fraction",
  "svg-over",
  "raster-over",
  "total-over",
  "count",
  "duplicate-key",
  "duplicate-ref",
  "fragment-ref",
  "empty-ref",
  "title-surrogate",
  "title-length",
  "title-utf8",
  "reference-length",
  "raw-length",
  "bad-sha",
] as const)("purges invalid2 metadata %s", async (fault) => {
  const { f, account, data } = await ready();
  const count =
    fault === "count"
      ? 513
      : fault === "total-over"
        ? 4
        : fault.startsWith("duplicate")
          ? 2
          : 1;
  const next = await data2(account, R, count);
  next.bundle.bundleId = data.bundle.bundleId;
  const bad = next.bundle as unknown as {
    version: number;
    rendererFormat: string;
    title: string;
    renderedJson: string;
    assets: {
      key: string;
      reference: string;
      sha256: string;
      mime: string;
      purpose: string;
      bytes: number;
    }[];
  };
  if (fault === "future") {
    bad.version = 3;
    bad.rendererFormat = "jrt-v3";
  }
  if (fault === "key") {
    bad.assets[0].key = "image";
    next.bundle.occurrences[0].assetKey = "image";
  }
  if (fault === "upper-key") {
    expect(bad.assets[0].key.toUpperCase()).not.toBe(bad.assets[0].key);
    bad.assets[0].key = bad.assets[0].key.toUpperCase();
    next.bundle.occurrences[0].assetKey = bad.assets[0].key;
  }
  if (fault === "source")
    bad.assets.push({
      ...bad.assets[0],
      key: id(0xff),
      reference: "/synthetic/unused-source.svg",
      purpose: "source",
    });
  if (fault === "mime") bad.assets[0].mime = "image/bmp";
  if (fault === "zero") bad.assets[0].bytes = 0;
  if (fault === "fraction") bad.assets[0].bytes = 1.5;
  if (fault === "svg-over") bad.assets[0].bytes = 4 * 1024 * 1024 + 1;
  if (fault === "raster-over") {
    bad.assets[0].mime = "image/png";
    bad.assets[0].bytes = 20 * 1024 * 1024 + 1;
  }
  if (fault === "total-over")
    for (const [i, entry] of bad.assets.entries()) {
      entry.mime = "image/png";
      entry.bytes = (i === 3 ? 4 : 20) * 1024 * 1024 + (i === 3 ? 1 : 0);
    }
  if (fault === "duplicate-key") bad.assets[1].key = bad.assets[0].key;
  if (fault === "duplicate-ref") {
    bad.assets[1].reference = bad.assets[0].reference;
    next.bundle.occurrences[1].src = next.bundle.occurrences[0].src;
    const raw = JSON.parse(bad.renderedJson);
    raw.children[2].src = raw.children[1].src;
    bad.renderedJson = JSON.stringify(raw);
    next.bundle.renderedSha256 = await digest(bad.renderedJson);
  }
  if (fault === "fragment-ref") bad.assets[0].reference += "#fragment";
  if (fault === "empty-ref") bad.assets[0].reference = "";
  if (fault === "title-surrogate") bad.title = "\ud800";
  if (fault === "title-length") bad.title = "x".repeat(64 * 1024 + 1);
  if (fault === "title-utf8") bad.title = "界".repeat(32 * 1024);
  if (fault === "reference-length")
    bad.assets[0].reference = "/" + "x".repeat(1024 * 1024);
  if (fault === "raw-length")
    bad.renderedJson = "x".repeat(4 * 1024 * 1024 + 1);
  if (fault === "bad-sha") bad.assets[0].sha256 = "invalid";
  const authorization = (await f.db.bundles.get([A, R]))?.authorization;
  if (!authorization) throw new Error("Missing installed copy authorization");
  await f.db.table("bundles").put({ ...next.bundle, authorization });
  expect(await f.repo.readSupportedBundle(account, R)).toBeNull();
  expect(await f.db.bundles.count()).toBe(0);
  expect(await f.db.assets.count()).toBe(0);
});

it.each(["svg", "total", "count"] as const)(
  "accepts boundary2 metadata %s without claiming absent blobs are download-ready",
  async (boundary) => {
    const { f, account, data } = await ready();
    const next = await data2(
      account,
      R,
      boundary === "count" ? 512 : boundary === "total" ? 4 : 1,
    );
    next.bundle.bundleId = data.bundle.bundleId;
    if (boundary === "svg") next.bundle.assets[0].bytes = 4 * 1024 * 1024;
    if (boundary === "total")
      for (const [i, entry] of next.bundle.assets.entries()) {
        entry.mime = "image/png";
        entry.bytes = (i === 3 ? 4 : 20) * 1024 * 1024;
      }
    const authorization = (await f.db.bundles.get([A, R]))?.authorization;
    if (!authorization) throw new Error("Missing copy authorization");
    await f.db.bundles.put({ ...next.bundle, authorization });
    expect((await f.repo.readSupportedBundle(account, R))?.assets).toEqual(
      next.bundle.assets,
    );
  },
);

it("expires an unviewed2 copy despite binding-less global renewal", async () => {
  const { f, account } = await ready();
  f.now += 1_000;
  const pending = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(pending, grant(pending));
  const state = await f.repo.runtimeState([R]);
  expect(state.resources[0].readDeadlineMs).toBe(START + WINDOW);
  f.now = START + WINDOW + 1;
  await f.repo.runtimeState([]);
  expect(await f.db.bundles.count()).toBe(0);
  expect(await f.db.assets.count()).toBe(0);
  expect((await f.db.authorizations.get([A, R]))?.grant?.expiresAtMs).toBe(
    START + 1_000 + WINDOW,
  );
});

it("purges2 by denial and by a second repository's signout", async () => {
  const { f, account, data } = await ready();
  const pending = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(pending, {
    kind: "denied",
    requestId: pending.requestId,
    ownerId: A,
    ritualId: R,
  });
  expect(await f.db.bundles.count()).toBe(0);
  expect(await f.db.assets.count()).toBe(0);
  const fresh = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(fresh, grant(fresh), binding(data.bundle));
  expect(await f.repo.installBundle(fresh, data.bundle, data.assets)).toBe(
    true,
  );
  const db2 = new RitualOfflineDatabase(f.name, f.options);
  instances.push(db2);
  await new OfflineRitualRepository(db2, () => f.now).signOut(account);
  expect(await f.db.bundles.count()).toBe(0);
  expect(await f.db.assets.count()).toBe(0);
});

it("replaces both formats atomically and preserves the prior copy on a bulkPut abort", async () => {
  const f = fixture(),
    account = await f.repo.activateAccount(A);
  const one = await data1(account),
    two = await data2(account);
  const install = async (data: {
    bundle: RitualBundleAnyV;
    assets: StoredAsset[];
  }) => {
    const pending = await f.repo.beginCheck(account, R);
    await f.repo.acceptPermission(
      pending,
      grant(pending),
      binding(data.bundle),
    );
    return {
      pending,
      result: await f.repo.installBundle(pending, data.bundle, data.assets),
    };
  };
  expect((await install(one)).result).toBe(true);
  const pending = await f.repo.beginCheck(account, R);
  await f.repo.acceptPermission(pending, grant(pending), binding(two.bundle));
  const check = await f.db.checks.get([A, R]);
  const abort = vi
    .spyOn(f.db.assets, "bulkPut")
    .mockRejectedValueOnce(new Error("Synthetic atomic abort"));
  await expect(
    f.repo.installBundle(pending, two.bundle, two.assets),
  ).rejects.toThrow("Synthetic atomic abort");
  abort.mockRestore();
  expect((await f.repo.readBundle(account, R))?.bundleId).toBe(
    one.bundle.bundleId,
  );
  expect(await f.db.checks.get([A, R])).toEqual(check);
  expect((await f.db.assets.toArray()).map(({ bundleId }) => bundleId)).toEqual(
    [one.bundle.bundleId],
  );
  expect((await install(two)).result).toBe(true);
  expect((await f.db.assets.toArray()).map(({ bundleId }) => bundleId)).toEqual(
    [two.bundle.bundleId],
  );
  expect((await install(one)).result).toBe(true);
  expect((await f.db.assets.toArray()).map(({ bundleId }) => bundleId)).toEqual(
    [one.bundle.bundleId],
  );
});

it("resolves2 aliases and refuses ambiguity across1 and2", async () => {
  const f = fixture(),
    account = await f.repo.activateAccount(A),
    alias = "0123456789abcdef01234567";
  const two = await data2(account),
    one = await data1(account, R2);
  for (const data of [two, one]) {
    data.bundle.routeAliases = [alias];
    const pending = await f.repo.beginCheck(account, data.bundle.ritualId);
    await f.repo.acceptPermission(pending, grant(pending), {
      ...binding(data.bundle),
      routeAlias: alias,
    });
    expect(await f.repo.installBundle(pending, data.bundle, data.assets)).toBe(
      true,
    );
    if (data.bundle.version === 2)
      expect(await f.repo.resolveDownloadedRitualAlias(account, alias)).toBe(R);
  }
  expect(await f.repo.resolveDownloadedRitualAlias(account, alias)).toBeNull();
  expect(await f.repo.listDownloadedRitualIds(account)).toEqual([R, R2]);
});
