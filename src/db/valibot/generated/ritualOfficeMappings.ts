// This file is auto-generated. Do not edit.

import * as v from "valibot";

export const templeRitualOfficeMappingsSelect = v.object({
  templeId: v.pipe(v.string(), v.uuid()),
  ritualId: v.pipe(v.string(), v.uuid()),
  schemaVersion: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  revision: v.pipe(
    v.number(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.integer(),
  ),
  bindingSchemaSha256: v.nullable(v.string()),
  overrides: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
  updatedAt: v.date(),
});

export const templeRitualOfficeMappingsInsert = v.object({
  templeId: v.pipe(v.string(), v.uuid()),
  ritualId: v.pipe(v.string(), v.uuid()),
  schemaVersion: v.optional(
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
  bindingSchemaSha256: v.optional(v.nullable(v.string())),
  overrides: v.union([
    v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
    v.array(v.any()),
    v.record(v.string(), v.any()),
  ]),
  updatedAt: v.optional(v.date()),
});

export const templeRitualOfficeMappingsUpdate = v.object({
  templeId: v.optional(v.pipe(v.string(), v.uuid())),
  ritualId: v.optional(v.pipe(v.string(), v.uuid())),
  schemaVersion: v.optional(
    v.pipe(
      v.number(),
      v.minValue(-2147483648),
      v.maxValue(2147483647),
      v.integer(),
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
  bindingSchemaSha256: v.optional(v.nullable(v.string())),
  overrides: v.optional(
    v.union([
      v.union([v.string(), v.number(), v.boolean(), (v.null ?? v.null_)()]),
      v.array(v.any()),
      v.record(v.string(), v.any()),
    ]),
  ),
  updatedAt: v.optional(v.date()),
});

export type TempleRitualOfficeMappingsSelect = v.InferOutput<
  typeof templeRitualOfficeMappingsSelect
>;
export type TempleRitualOfficeMappingsInsert = v.InferInput<
  typeof templeRitualOfficeMappingsInsert
>;
export type TempleRitualOfficeMappingsUpdate = v.InferInput<
  typeof templeRitualOfficeMappingsUpdate
>;
