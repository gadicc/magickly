import "server-only";

import { createSqlRitualEditorHttpHandlers } from "./sqlEditorHttp";
import {
  createSqlRitualCreationOptionsReader,
  createSqlRitualSourceDelivery,
} from "./sqlEditorServices";
import type { SqlRitualReadDatabase } from "./sqlReads";
import { createSqlSemanticSourceV2Delivery } from "./sqlSemanticSourceV2Services";
import {
  createSqlRitualWriter,
  type SqlRitualWriteDatabase,
} from "./sqlWrites";

/** Server-only composition with one captured opt-in. Source2 does not enable SQL4.
 * Both source services receive the identical fresh actor/session reader. No database
 * request is executed during construction; disabled Source2 constructs nothing. */
export function createSqlRitualEditorRuntime(
  database: SqlRitualReadDatabase & SqlRitualWriteDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { semanticSourceV2Enabled?: boolean } = {},
) {
  const semanticSourceV2 =
    options.semanticSourceV2Enabled === true
      ? createSqlSemanticSourceV2Delivery(database, getVerifiedActorId, {
          enabled: true,
        })
      : undefined;
  return createSqlRitualEditorHttpHandlers(
    {
      source: createSqlRitualSourceDelivery(database, getVerifiedActorId),
      write: createSqlRitualWriter(database, getVerifiedActorId),
      creationOptions: createSqlRitualCreationOptionsReader(
        database,
        getVerifiedActorId,
      ),
    },
    { semanticSourceV2 },
  );
}
