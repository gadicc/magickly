import { expect, it } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { parseRitualSemanticV2Json } from "./semanticV2";
import type { SqlRitualWriteRequest } from "./sqlWriteContract";
import {
  SQL_V4_SOURCE_UTF8_BYTES,
  SQL_V4_TITLE_UTF16_UNITS,
  SQL_V4_WRITE_REQUEST_BYTES,
  serializeSqlWriteV4,
} from "./sqlWriteTransportV4";

const bytes = (value: string) => new TextEncoder().encode(value).byteLength;
const source = (text: string) =>
  JSON.stringify({
    format: "magickli-ritual",
    version: 2,
    nodes: [{ kind: "text", text }],
  });
const request = (
  text: string,
): Extract<SqlRitualWriteRequest, { kind: "save" }> => ({
  version: 4,
  kind: "save",
  operationId: createUuidV7(),
  expectedActorId: createUuidV7(),
  ritualId: createUuidV7(),
  expectedRevisionId: createUuidV7(),
  expectedVersion: Number.MAX_SAFE_INTEGER,
  source: text,
});
it("fits a parser-valid escape-dense candidate at exactly one MiB", () => {
  const empty = bytes(source(""));
  const quotes = '"'.repeat(Math.floor((SQL_V4_SOURCE_UTF8_BYTES - empty) / 2));
  let candidate = source(quotes);
  if (bytes(candidate) < SQL_V4_SOURCE_UTF8_BYTES)
    candidate = source(quotes + "a");
  expect(bytes(candidate)).toBe(SQL_V4_SOURCE_UTF8_BYTES);
  expect(parseRitualSemanticV2Json(candidate)).not.toBeNull();
  const command = request(candidate);
  const body = serializeSqlWriteV4(command)!;
  expect(body).toBe(JSON.stringify(command));
  expect(bytes(body)).toBeGreaterThan(1024 * 1024 + 16 * 1024);
  expect(bytes(body)).toBeLessThanOrEqual(SQL_V4_WRITE_REQUEST_BYTES);
});
it.each(["\t\n\r", '"\\', "שלום 🌍 é \u2028\u2029", "\u0001\u0002"])(
  "bounds canonical JSON escaping for %j",
  (text) => {
    const candidate = source(text.repeat(100));
    expect(bytes(JSON.stringify(candidate)) - 2).toBeLessThanOrEqual(
      2 * bytes(candidate),
    );
    const command = request(candidate);
    expect(serializeSqlWriteV4(command)).toBe(JSON.stringify(command));
  },
);
it("measures UTF8 bytes rather than UTF16 units near the source limit", () => {
  const empty = bytes(source(""));
  const text = "ש".repeat(Math.floor((SQL_V4_SOURCE_UTF8_BYTES - empty) / 2));
  const candidate = source(text);
  expect(bytes(candidate)).toBeLessThanOrEqual(SQL_V4_SOURCE_UTF8_BYTES);
  expect(serializeSqlWriteV4(request(candidate))).not.toBeNull();
  expect(serializeSqlWriteV4(request(source(text + "ש")))).toBeNull();
});
it.each(["source", "title"] as const)(
  "rejects a raw lone surrogate in %s",
  (field) => {
    expect(
      serializeSqlWriteV4({ ...request(source("Valid")), [field]: "\ud800" }),
    ).toBeNull();
  },
);
it("bounds structural overhead for save and temple-create envelopes", () => {
  const base = request(source("Small"));
  const shapes: Exclude<SqlRitualWriteRequest, { kind: "publish" }>[] = [
    { ...base, title: "\u0001".repeat(SQL_V4_TITLE_UTF16_UNITS) },
    {
      version: 4,
      operationId: createUuidV7(),
      expectedActorId: createUuidV7(),
      kind: "create",
      scope: { kind: "temple", templeId: createUuidV7(), minGrade: 5 },
      title: "\u0001".repeat(SQL_V4_TITLE_UTF16_UNITS),
      source: base.source,
    },
  ];
  for (const command of shapes) {
    const body = JSON.stringify(command);
    expect(
      bytes(body) -
        bytes(JSON.stringify(command.source)) -
        bytes(JSON.stringify(command.title)),
    ).toBeLessThanOrEqual(1024);
    expect(serializeSqlWriteV4(command)).toBe(body);
  }
});

it("works at the browser floor without String.prototype.isWellFormed", () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    String.prototype,
    "isWellFormed",
  );
  try {
    Object.defineProperty(String.prototype, "isWellFormed", {
      configurable: true,
      value: undefined,
    });
    const command = request(source("Synthetic שלום 🌍"));
    expect(serializeSqlWriteV4(command)).toBe(JSON.stringify(command));
    expect(serializeSqlWriteV4({ ...command, title: "\ud800" })).toBeNull();
  } finally {
    if (descriptor)
      Object.defineProperty(String.prototype, "isWellFormed", descriptor);
    else Reflect.deleteProperty(String.prototype, "isWellFormed");
  }
});

it.each(["source", "title"] as const)("rejects NUL in %s", (field) => {
  expect(
    serializeSqlWriteV4({ ...request(source("Valid")), [field]: "\0" }),
  ).toBeNull();
});
it("accepts exactly500 title UTF16 units and refuses501", () => {
  const command = request(source("Valid"));
  expect(
    serializeSqlWriteV4({ ...command, title: "\u0001".repeat(500) }),
  ).not.toBeNull();
  expect(
    serializeSqlWriteV4({ ...command, title: "\u0001".repeat(501) }),
  ).toBeNull();
});
it("rejects an envelope-only overflow even when raw strings fit", () => {
  const raw = "\u0001".repeat(360_000);
  expect(bytes(raw)).toBeLessThan(SQL_V4_SOURCE_UTF8_BYTES);
  expect(bytes(JSON.stringify(request(raw)))).toBeGreaterThan(
    SQL_V4_WRITE_REQUEST_BYTES,
  );
  expect(serializeSqlWriteV4(request(raw))).toBeNull();
});
it("fits combined maximal source/title budgets for each create scope", () => {
  let candidate = source('"'.repeat(500_000));
  candidate += "\t".repeat(SQL_V4_SOURCE_UTF8_BYTES - bytes(candidate));
  expect(bytes(candidate)).toBe(SQL_V4_SOURCE_UTF8_BYTES);
  expect(parseRitualSemanticV2Json(candidate)).not.toBeNull();
  const scopes = [
    { kind: "public" },
    { kind: "group", groupId: createUuidV7() },
    { kind: "temple", templeId: createUuidV7(), minGrade: 5 },
  ] as const;
  for (const scope of scopes) {
    const command: SqlRitualWriteRequest = {
      version: 4,
      kind: "create",
      operationId: createUuidV7(),
      expectedActorId: createUuidV7(),
      scope,
      title: "\u0001".repeat(SQL_V4_TITLE_UTF16_UNITS),
      source: candidate,
    };
    const body = serializeSqlWriteV4(command)!;
    expect(body).toBe(JSON.stringify(command));
    expect(bytes(body)).toBeLessThanOrEqual(SQL_V4_WRITE_REQUEST_BYTES);
    expect(
      bytes(body) -
        bytes(JSON.stringify(candidate)) -
        bytes(JSON.stringify(command.title)),
    ).toBeLessThanOrEqual(1024);
  }
});
it("keeps record-v1's full one-MiB requests sendable under live source budgets", () => {
  expect(SQL_V4_SOURCE_UTF8_BYTES).toBeGreaterThanOrEqual(1024 * 1024);
});
