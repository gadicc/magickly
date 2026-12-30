// This file is auto-generated. Do not edit.

import * as v from "valibot";

export const templeOfficerAppointmentsSelect = v.object({
  id: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  termId: v.pipe(v.string(), v.uuid()),
  membershipId: v.pipe(v.string(), v.uuid()),
  userId: v.pipe(v.string(), v.uuid()),
  office: v.string(),
  startsAt: v.nullable(v.date()),
  endsAt: v.nullable(v.date()),
  cancelledAt: v.nullable(v.date()),
  voidedAt: v.nullable(v.date()),
  voidReason: v.nullable(v.string()),
  createdAt: v.date(),
  updatedAt: v.date(),
});

export const templeOfficerAppointmentsInsert = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.pipe(v.string(), v.uuid()),
  termId: v.pipe(v.string(), v.uuid()),
  membershipId: v.pipe(v.string(), v.uuid()),
  userId: v.pipe(v.string(), v.uuid()),
  office: v.string(),
  startsAt: v.optional(v.nullable(v.date())),
  endsAt: v.optional(v.nullable(v.date())),
  cancelledAt: v.optional(v.nullable(v.date())),
  voidedAt: v.optional(v.nullable(v.date())),
  voidReason: v.optional(v.nullable(v.string())),
  createdAt: v.optional(v.date()),
  updatedAt: v.optional(v.date()),
});

export const templeOfficerAppointmentsUpdate = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  termId: v.optional(v.pipe(v.string(), v.uuid())),
  membershipId: v.optional(v.pipe(v.string(), v.uuid())),
  userId: v.optional(v.pipe(v.string(), v.uuid())),
  office: v.optional(v.string()),
  startsAt: v.optional(v.nullable(v.date())),
  endsAt: v.optional(v.nullable(v.date())),
  cancelledAt: v.optional(v.nullable(v.date())),
  voidedAt: v.optional(v.nullable(v.date())),
  voidReason: v.optional(v.nullable(v.string())),
  createdAt: v.optional(v.date()),
  updatedAt: v.optional(v.date()),
});

export type TempleOfficerAppointmentsSelect = v.InferOutput<
  typeof templeOfficerAppointmentsSelect
>;
export type TempleOfficerAppointmentsInsert = v.InferInput<
  typeof templeOfficerAppointmentsInsert
>;
export type TempleOfficerAppointmentsUpdate = v.InferInput<
  typeof templeOfficerAppointmentsUpdate
>;
export const templeOfficerHistoriesSelect = v.object({
  templeId: v.pipe(v.string(), v.uuid()),
  revision: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  contextWithdrawalGeneration: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
});

export const templeOfficerHistoriesInsert = v.object({
  templeId: v.pipe(v.string(), v.uuid()),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-9007199254740991),
      v.maxValue(9007199254740991),
      v.integer(),
    ),
  ),
  contextWithdrawalGeneration: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
});

export const templeOfficerHistoriesUpdate = v.object({
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  revision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-9007199254740991),
      v.maxValue(9007199254740991),
      v.integer(),
    ),
  ),
  contextWithdrawalGeneration: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
});

export type TempleOfficerHistoriesSelect = v.InferOutput<
  typeof templeOfficerHistoriesSelect
>;
export type TempleOfficerHistoriesInsert = v.InferInput<
  typeof templeOfficerHistoriesInsert
>;
export type TempleOfficerHistoriesUpdate = v.InferInput<
  typeof templeOfficerHistoriesUpdate
>;
export const templeOfficerHistoryEventChangesSelect = v.object({
  eventId: v.pipe(v.string(), v.uuid()),
  entityKind: v.string(),
  entityId: v.pipe(v.string(), v.uuid()),
  before: v.nullable(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
  after: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
});

export const templeOfficerHistoryEventChangesInsert = v.object({
  eventId: v.pipe(v.string(), v.uuid()),
  entityKind: v.string(),
  entityId: v.pipe(v.string(), v.uuid()),
  before: v.optional(
    v.nullable(
      v.union([
        v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
        v.array(v.any()),
        v.record(v.string(), v.any()),
      ]),
    ),
  ),
  after: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
});

export const templeOfficerHistoryEventChangesUpdate = v.object({
  eventId: v.optional(v.pipe(v.string(), v.uuid())),
  entityKind: v.optional(v.string()),
  entityId: v.optional(v.pipe(v.string(), v.uuid())),
  before: v.optional(
    v.nullable(
      v.union([
        v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
        v.array(v.any()),
        v.record(v.string(), v.any()),
      ]),
    ),
  ),
  after: v.optional(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
});

export type TempleOfficerHistoryEventChangesSelect = v.InferOutput<
  typeof templeOfficerHistoryEventChangesSelect
>;
export type TempleOfficerHistoryEventChangesInsert = v.InferInput<
  typeof templeOfficerHistoryEventChangesInsert
>;
export type TempleOfficerHistoryEventChangesUpdate = v.InferInput<
  typeof templeOfficerHistoryEventChangesUpdate
>;
export const templeOfficerHistoryEventsSelect = v.object({
  id: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  beforeRevision: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  afterRevision: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  kind: v.string(),
  actorId: v.nullable(v.pipe(v.string(), v.uuid())),
  operationId: v.nullable(v.pipe(v.string(), v.uuid())),
  requestHash: v.nullable(v.string()),
  departedMembershipId: v.nullable(v.pipe(v.string(), v.uuid())),
  note: v.nullable(v.string()),
  snapshotVersion: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  writeXid: v.string(),
  observedAt: v.date(),
});

export const templeOfficerHistoryEventsInsert = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.pipe(v.string(), v.uuid()),
  beforeRevision: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  afterRevision: v.pipe(
    v.number(),
    v.minValue(-9007199254740991),
    v.maxValue(9007199254740991),
    v.integer(),
  ),
  kind: v.string(),
  actorId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
  operationId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
  requestHash: v.optional(v.nullable(v.string())),
  departedMembershipId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
  note: v.optional(v.nullable(v.string())),
  snapshotVersion: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  writeXid: v.optional(v.string()),
  observedAt: v.optional(v.date()),
});

export const templeOfficerHistoryEventsUpdate = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  beforeRevision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-9007199254740991),
      v.maxValue(9007199254740991),
      v.integer(),
    ),
  ),
  afterRevision: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-9007199254740991),
      v.maxValue(9007199254740991),
      v.integer(),
    ),
  ),
  kind: v.optional(v.string()),
  actorId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
  operationId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
  requestHash: v.optional(v.nullable(v.string())),
  departedMembershipId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
  note: v.optional(v.nullable(v.string())),
  snapshotVersion: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  writeXid: v.optional(v.string()),
  observedAt: v.optional(v.date()),
});

export type TempleOfficerHistoryEventsSelect = v.InferOutput<
  typeof templeOfficerHistoryEventsSelect
>;
export type TempleOfficerHistoryEventsInsert = v.InferInput<
  typeof templeOfficerHistoryEventsInsert
>;
export type TempleOfficerHistoryEventsUpdate = v.InferInput<
  typeof templeOfficerHistoryEventsUpdate
>;
export const templeOfficerTermsSelect = v.object({
  id: v.pipe(v.string(), v.uuid()),
  templeId: v.pipe(v.string(), v.uuid()),
  label: v.string(),
  timeZone: v.string(),
  startsAt: v.date(),
  endsAt: v.nullable(v.date()),
  voidedAt: v.nullable(v.date()),
  voidReason: v.nullable(v.string()),
  createdAt: v.date(),
  updatedAt: v.date(),
});

export const templeOfficerTermsInsert = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.pipe(v.string(), v.uuid()),
  label: v.string(),
  timeZone: v.string(),
  startsAt: v.date(),
  endsAt: v.optional(v.nullable(v.date())),
  voidedAt: v.optional(v.nullable(v.date())),
  voidReason: v.optional(v.nullable(v.string())),
  createdAt: v.optional(v.date()),
  updatedAt: v.optional(v.date()),
});

export const templeOfficerTermsUpdate = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  label: v.optional(v.string()),
  timeZone: v.optional(v.string()),
  startsAt: v.optional(v.date()),
  endsAt: v.optional(v.nullable(v.date())),
  voidedAt: v.optional(v.nullable(v.date())),
  voidReason: v.optional(v.nullable(v.string())),
  createdAt: v.optional(v.date()),
  updatedAt: v.optional(v.date()),
});

export type TempleOfficerTermsSelect = v.InferOutput<
  typeof templeOfficerTermsSelect
>;
export type TempleOfficerTermsInsert = v.InferInput<
  typeof templeOfficerTermsInsert
>;
export type TempleOfficerTermsUpdate = v.InferInput<
  typeof templeOfficerTermsUpdate
>;
export const templeSettingsSelect = v.object({
  templeId: v.pipe(v.string(), v.uuid()),
  timeZone: v.nullable(v.string()),
  hemisphere: v.string(),
});

export const templeSettingsInsert = v.object({
  templeId: v.pipe(v.string(), v.uuid()),
  timeZone: v.optional(v.nullable(v.string())),
  hemisphere: v.optional(v.string()),
});

export const templeSettingsUpdate = v.object({
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  timeZone: v.optional(v.nullable(v.string())),
  hemisphere: v.optional(v.string()),
});

export type TempleSettingsSelect = v.InferOutput<typeof templeSettingsSelect>;
export type TempleSettingsInsert = v.InferInput<typeof templeSettingsInsert>;
export type TempleSettingsUpdate = v.InferInput<typeof templeSettingsUpdate>;
