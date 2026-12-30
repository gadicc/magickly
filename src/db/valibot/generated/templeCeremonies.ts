// This file is auto-generated. Do not edit.

import * as v from "valibot";

export const templeCeremoniesSelect = v.object({
  id: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  ritualId: v.pipe(v.string(), v.uuid()),
  createRequestHash: v.string(),
  headVersion: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  latestRevision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  label: v.nullable(v.string()),
  draftContentSha256: v.string(),
  performanceInstantMs: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  timeZone: v.string(),
  bindings: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
  enteredForms: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
});

export const templeCeremoniesInsert = v.object({
  id: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  ritualId: v.pipe(v.string(), v.uuid()),
  createRequestHash: v.string(),
  headVersion: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  latestRevision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  label: v.optional(v.nullable(v.string())),
  draftContentSha256: v.string(),
  performanceInstantMs: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  timeZone: v.string(),
  bindings: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
  enteredForms: v.optional(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
});

export const templeCeremoniesUpdate = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  ritualId: v.optional(v.pipe(v.string(), v.uuid())),
  createRequestHash: v.optional(v.string()),
  headVersion: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  latestRevision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  label: v.optional(v.nullable(v.string())),
  draftContentSha256: v.optional(v.string()),
  performanceInstantMs: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-9007199254740991),
      v.maxValue(9007199254740991),
      v.integer(),
    ),
  ),
  timeZone: v.optional(v.string()),
  bindings: v.optional(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
  enteredForms: v.optional(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
});

export type TempleCeremoniesSelect = v.InferOutput<
  typeof templeCeremoniesSelect
>;
export type TempleCeremoniesInsert = v.InferInput<
  typeof templeCeremoniesInsert
>;
export type TempleCeremoniesUpdate = v.InferInput<
  typeof templeCeremoniesUpdate
>;
export const templeCeremonyConsentsSelect = v.object({
  membershipId: v.pipe(v.string(), v.uuid()),
  userId: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  allowed: v.boolean(),
  noticeVersion: v.nullable(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
});

export const templeCeremonyConsentsInsert = v.object({
  membershipId: v.pipe(v.string(), v.uuid()),
  userId: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  allowed: v.boolean(),
  noticeVersion: v.optional(
    v.nullable(
      v.pipe(
        v.number(),
        v.minValue(-2147483648),
        v.maxValue(2147483647),
        v.integer(),
      ),
    ),
  ),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
});

export const templeCeremonyConsentsUpdate = v.object({
  membershipId: v.optional(v.pipe(v.string(), v.uuid())),
  userId: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  allowed: v.optional(v.boolean()),
  noticeVersion: v.optional(
    v.nullable(
      v.pipe(
        v.number(),
        v.minValue(-2147483648),
        v.maxValue(2147483647),
        v.integer(),
      ),
    ),
  ),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
});

export type TempleCeremonyConsentsSelect = v.InferOutput<
  typeof templeCeremonyConsentsSelect
>;
export type TempleCeremonyConsentsInsert = v.InferInput<
  typeof templeCeremonyConsentsInsert
>;
export type TempleCeremonyConsentsUpdate = v.InferInput<
  typeof templeCeremonyConsentsUpdate
>;
export const templeCeremonyEnteredLineageSelect = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  role: v.string(),
  roleKey: v.string(),
  entryId: v.pipe(v.string(), v.uuid()),
});

export const templeCeremonyEnteredLineageInsert = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  role: v.string(),
  entryId: v.pipe(v.string(), v.uuid()),
});

export const templeCeremonyEnteredLineageUpdate = v.object({
  ceremonyId: v.optional(v.pipe(v.string(), v.uuid())),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  role: v.optional(v.string()),
  entryId: v.optional(v.pipe(v.string(), v.uuid())),
});

export type TempleCeremonyEnteredLineageSelect = v.InferOutput<
  typeof templeCeremonyEnteredLineageSelect
>;
export type TempleCeremonyEnteredLineageInsert = v.InferInput<
  typeof templeCeremonyEnteredLineageInsert
>;
export type TempleCeremonyEnteredLineageUpdate = v.InferInput<
  typeof templeCeremonyEnteredLineageUpdate
>;
export const templeCeremonyLineageSelect = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  role: v.string(),
  roleKey: v.string(),
  membershipId: v.pipe(v.string(), v.uuid()),
  settingsRevision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
});

export const templeCeremonyLineageInsert = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  role: v.string(),
  membershipId: v.pipe(v.string(), v.uuid()),
  settingsRevision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
});

export const templeCeremonyLineageUpdate = v.object({
  ceremonyId: v.optional(v.pipe(v.string(), v.uuid())),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  role: v.optional(v.string()),
  membershipId: v.optional(v.pipe(v.string(), v.uuid())),
  settingsRevision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
});

export type TempleCeremonyLineageSelect = v.InferOutput<
  typeof templeCeremonyLineageSelect
>;
export type TempleCeremonyLineageInsert = v.InferInput<
  typeof templeCeremonyLineageInsert
>;
export type TempleCeremonyLineageUpdate = v.InferInput<
  typeof templeCeremonyLineageUpdate
>;
export const templeCeremonyPayloadsSelect = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  source: v.nullable(v.string()),
});

export const templeCeremonyPayloadsInsert = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  source: v.optional(v.nullable(v.string())),
});

export const templeCeremonyPayloadsUpdate = v.object({
  ceremonyId: v.optional(v.pipe(v.string(), v.uuid())),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  source: v.optional(v.nullable(v.string())),
});

export type TempleCeremonyPayloadsSelect = v.InferOutput<
  typeof templeCeremonyPayloadsSelect
>;
export type TempleCeremonyPayloadsInsert = v.InferInput<
  typeof templeCeremonyPayloadsInsert
>;
export type TempleCeremonyPayloadsUpdate = v.InferInput<
  typeof templeCeremonyPayloadsUpdate
>;
export const templeCeremonyRevisionsSelect = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  operationId: v.pipe(v.string(), v.uuid()),
  requestHash: v.string(),
  contentSha256: v.string(),
  artifactId: v.pipe(v.string(), v.uuid()),
  payloadSha256: v.string(),
  performanceInstantMs: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  timeZone: v.string(),
  createdXid: v.string(),
});

export const templeCeremonyRevisionsInsert = v.object({
  ceremonyId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  operationId: v.pipe(v.string(), v.uuid()),
  requestHash: v.string(),
  contentSha256: v.string(),
  artifactId: v.pipe(v.string(), v.uuid()),
  payloadSha256: v.string(),
  performanceInstantMs: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  timeZone: v.string(),
  createdXid: v.optional(v.string()),
});

export const templeCeremonyRevisionsUpdate = v.object({
  ceremonyId: v.optional(v.pipe(v.string(), v.uuid())),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  operationId: v.optional(v.pipe(v.string(), v.uuid())),
  requestHash: v.optional(v.string()),
  contentSha256: v.optional(v.string()),
  artifactId: v.optional(v.pipe(v.string(), v.uuid())),
  payloadSha256: v.optional(v.string()),
  performanceInstantMs: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-9007199254740991),
      v.maxValue(9007199254740991),
      v.integer(),
    ),
  ),
  timeZone: v.optional(v.string()),
  createdXid: v.optional(v.string()),
});

export type TempleCeremonyRevisionsSelect = v.InferOutput<
  typeof templeCeremonyRevisionsSelect
>;
export type TempleCeremonyRevisionsInsert = v.InferInput<
  typeof templeCeremonyRevisionsInsert
>;
export type TempleCeremonyRevisionsUpdate = v.InferInput<
  typeof templeCeremonyRevisionsUpdate
>;
