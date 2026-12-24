import "server-only";

import { and, eq, sql } from "drizzle-orm";
import type {
  PgDatabase,
  PgQueryResultHKT,
  PgTransactionConfig,
} from "drizzle-orm/pg-core";
import { rituals } from "../db/schema/rituals";
import { getRitualAccess } from "../doc/access";
import {
  liveRitual,
  loadSqlRitualPrincipal,
  type SqlRitualParentRow,
  sqlRitualParentFields,
  sqlRitualPolicy,
} from "../doc/sqlPolicy";
import { selectSqlReadRenderIdentity } from "../doc/sqlReadRendered";
import { selectSqlRenderedRitual } from "../doc/sqlRendered";
import { selectSqlRenderedRitualV2 } from "../doc/sqlRenderedV2";
import { isUuidV7 } from "../lib/ids";
import type { RitualRenderDescriptorV2 } from "./ritualReadContractV2";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";

type ReadDatabase = Pick<PgDatabase<PgQueryResultHKT>, "select">;
export interface SqlRitualPublicationSelectionDatabase {
  transaction<T>(
    work: (tx: ReadDatabase) => Promise<T>,
    config?: PgTransactionConfig,
  ): Promise<T>;
}

export interface RitualPublicationSelectionRequest {
  expectedActorId: string;
  ritualId: string;
  expectedRevisionId: string;
  expectedVersion: number;
}

export interface RitualPublicationSelection {
  ritualId: string;
  title: string;
  contentJson: string;
  currentRevisionId: string;
  currentCompiledArtifactId: string | null;
  version: number;
  descriptor: ReturnType<typeof createRitualRenderDescriptor>;
}

/** Current edit-authorized profile-2 selection; imported archives are excluded. */
export interface RitualPublicationSelectionV2
  extends Omit<
    RitualPublicationSelection,
    "descriptor" | "currentCompiledArtifactId"
  > {
  currentCompiledArtifactId: string;
  descriptor: RitualRenderDescriptorV2;
}

type SelectionReader<S> = (
  input: RitualPublicationSelectionRequest,
  signal?: AbortSignal,
) => Promise<S>;

export class SqlRitualPublicationSelectionError extends Error {
  constructor(
    readonly code:
      | "INVALID_REQUEST"
      | "AUTH_REQUIRED"
      | "ACTOR_CHANGED"
      | "FORBIDDEN"
      | "STALE"
      | "UNAVAILABLE",
  ) {
    super(code);
    this.name = "SqlRitualPublicationSelectionError";
  }
}

const id = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();
const version = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0);
function fail(code: SqlRitualPublicationSelectionError["code"]): never {
  throw new SqlRitualPublicationSelectionError(code);
}
// JSON decoding preserves opaque leading BOMs in PGlite's text path too.
const selectionFields = {
  ...sqlRitualParentFields,
  title: sql<string>`to_json(${rituals.title})`,
};

/**
 * Loads one exact current rendered selection for a current editor. Every call
 * independently verifies the session and persisted grants, so callers can place
 * it directly before each provider mutation without holding a SQL transaction.
 */
export function createSqlRitualPublicationSelectionReader(
  database: SqlRitualPublicationSelectionDatabase,
  getVerifiedActorId: () => Promise<string | null>,
): SelectionReader<RitualPublicationSelection> {
  return createSelectionReader(
    database,
    getVerifiedActorId,
    async (tx, parent, currentRevisionId, signal) => {
      const selected = await selectSqlRenderedRitual(tx, parent);
      if (signal.aborted) fail("UNAVAILABLE");
      if (!selected) fail("UNAVAILABLE");
      return Object.freeze({
        ritualId: parent.id,
        title: parent.title,
        contentJson: selected.contentJson,
        currentRevisionId,
        currentCompiledArtifactId: parent.currentCompiledArtifactId,
        version: parent.version,
        descriptor: createRitualRenderDescriptor(parent, selected),
      });
    },
  );
}

/** Loads profile 2 only; each call independently requires current EDIT access. */
export function createSqlRitualPublicationSelectionReaderV2(
  database: SqlRitualPublicationSelectionDatabase,
  getVerifiedActorId: () => Promise<string | null>,
): SelectionReader<RitualPublicationSelectionV2> {
  return createSelectionReader(
    database,
    getVerifiedActorId,
    async (tx, parent, currentRevisionId, signal) => {
      const currentCompiledArtifactId = parent.currentCompiledArtifactId;
      const selected = await selectSqlRenderedRitualV2(tx, parent);
      if (signal.aborted) fail("UNAVAILABLE");
      if (!selected || currentCompiledArtifactId === null) fail("UNAVAILABLE");
      return Object.freeze({
        ritualId: parent.id,
        title: parent.title,
        contentJson: selected.contentJson,
        currentRevisionId,
        currentCompiledArtifactId,
        version: parent.version,
        descriptor: createRitualRenderDescriptorV2(
          { ...parent, currentRevisionId, currentCompiledArtifactId },
          selected,
        ),
      });
    },
  );
}

/**
 * Fresh EDIT-authorized routing metadata only. The chosen fixed service must
 * reload its own selection; this probe grants no future publication or access.
 */
export function createSqlRitualPublicationProfileProbe(
  database: SqlRitualPublicationSelectionDatabase,
  getVerifiedActorId: () => Promise<string | null>,
): SelectionReader<1 | 2> {
  return createSelectionReader<1 | 2>(
    database,
    getVerifiedActorId,
    async (
      tx: ReadDatabase,
      parent: SqlRitualParentRow,
      _currentRevisionId: string,
      signal: AbortSignal,
    ): Promise<1 | 2> => {
      const identity = await selectSqlReadRenderIdentity(tx, parent);
      if (signal.aborted || !identity) fail("UNAVAILABLE");
      switch (identity.outputFormatVersion) {
        case "1":
          return 1;
        case "2":
          return 2;
      }
    },
  );
}

function createSelectionReader<S>(
  database: SqlRitualPublicationSelectionDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  finish: (
    tx: ReadDatabase,
    parent: SqlRitualParentRow,
    currentRevisionId: string,
    signal: AbortSignal,
  ) => Promise<S>,
): SelectionReader<S> {
  return async function load(
    input: RitualPublicationSelectionRequest,
    signal = new AbortController().signal,
  ): Promise<S> {
    const request = structuredClone(input);
    if (
      !request ||
      !id(request.expectedActorId) ||
      !id(request.ritualId) ||
      !id(request.expectedRevisionId) ||
      !version(request.expectedVersion)
    )
      fail("INVALID_REQUEST");
    if (signal.aborted) fail("UNAVAILABLE");
    const actorId = await getVerifiedActorId();
    if (signal.aborted) fail("UNAVAILABLE");
    if (!id(actorId)) fail("AUTH_REQUIRED");
    if (actorId !== request.expectedActorId) fail("ACTOR_CHANGED");
    try {
      return await database.transaction(
        async (tx) => {
          const principal = await loadSqlRitualPrincipal(tx, actorId);
          if (signal.aborted) fail("UNAVAILABLE");
          if (!principal) fail("AUTH_REQUIRED");
          const rows = await tx
            .select(selectionFields)
            .from(rituals)
            .where(and(eq(rituals.id, request.ritualId), liveRitual))
            .limit(2);
          if (rows.length !== 1 || !rows[0].currentRevisionId)
            fail("UNAVAILABLE");
          const parent = rows[0];
          const currentRevisionId = parent.currentRevisionId;
          if (!currentRevisionId) fail("UNAVAILABLE");
          if (!getRitualAccess(sqlRitualPolicy(parent), principal).edit)
            fail("FORBIDDEN");
          if (
            parent.currentRevisionId !== request.expectedRevisionId ||
            parent.version !== request.expectedVersion
          )
            fail("STALE");
          return finish(tx, parent, currentRevisionId, signal);
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    } catch (error) {
      if (error instanceof SqlRitualPublicationSelectionError) throw error;
      fail("UNAVAILABLE");
    }
  };
}
