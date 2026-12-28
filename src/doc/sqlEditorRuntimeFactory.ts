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

/** A source-only runtime cannot save. Capture both choices before composing
 * the routes. Each write still verifies the actor again after reading the body. */
export function createSqlRitualEditorRuntime(
  database: SqlRitualReadDatabase & SqlRitualWriteDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: {
    semanticSourceV2Enabled?: boolean;
    semanticWriteV2Enabled?: boolean;
  } = {},
) {
  const semanticSourceV2 =
    options.semanticSourceV2Enabled === true
      ? createSqlSemanticSourceV2Delivery(database, getVerifiedActorId, {
          enabled: true,
        })
      : undefined;
  const writes = !!semanticSourceV2 && options.semanticWriteV2Enabled === true;
  return createSqlRitualEditorHttpHandlers(
    {
      source: createSqlRitualSourceDelivery(database, getVerifiedActorId),
      write: createSqlRitualWriter(database, getVerifiedActorId, {
        enableSemanticV2: writes,
      }),
      creationOptions: createSqlRitualCreationOptionsReader(
        database,
        getVerifiedActorId,
      ),
    },
    {
      semanticSourceV2,
      allowSemanticV2Write: writes
        ? async () => (await getVerifiedActorId()) !== null
        : undefined,
    },
  );
}
