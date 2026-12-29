// This file is auto-generated. Do not edit.

import * as v from "valibot";

export const templeParticipantSettingsSelect = v.object({
  membershipId: v.pipe(v.string(), v.uuid()),
  locale: v.string(),
  schemaVersion: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  title: v.nullable(v.string()),
  pronouns: v.nullable(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  updatedAt: v.date(),
});

export const templeParticipantSettingsInsert = v.object({
  membershipId: v.pipe(v.string(), v.uuid()),
  locale: v.string(),
  schemaVersion: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  title: v.optional(v.nullable(v.string())),
  pronouns: v.optional(
    v.nullable(
      v.union([
        v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
        v.array(v.any()),
        v.record(v.string(), v.any()),
      ]),
    ),
  ),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  updatedAt: v.optional(v.date()),
});

export const templeParticipantSettingsUpdate = v.object({
  membershipId: v.optional(v.pipe(v.string(), v.uuid())),
  locale: v.optional(v.string()),
  schemaVersion: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
    ),
  ),
  title: v.optional(v.nullable(v.string())),
  pronouns: v.optional(
    v.nullable(
      v.union([
        v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
        v.array(v.any()),
        v.record(v.string(), v.any()),
      ]),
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
  updatedAt: v.optional(v.date()),
});

export type TempleParticipantSettingsSelect = v.InferOutput<
  typeof templeParticipantSettingsSelect
>;
export type TempleParticipantSettingsInsert = v.InferInput<
  typeof templeParticipantSettingsInsert
>;
export type TempleParticipantSettingsUpdate = v.InferInput<
  typeof templeParticipantSettingsUpdate
>;
