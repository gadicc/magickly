import "server-only";
import { eq } from "drizzle-orm";
import { templeOfficerHistories } from "../db/schema/templeOfficers";
import type { OfficerSqlDatabase } from "./officerRead";
import type { TempleParticipantDefaultFailure } from "./participantDefaults";
import { isParticipantSettingsId } from "./participantSettings";
import {
  isTempleContextWithdrawalGeneration,
  parseTempleContextWithdrawalRequest,
  parseTempleContextWithdrawalScope,
  TEMPLE_CONTEXT_WITHDRAWAL_MAX,
} from "./templeContextWithdrawal";
import {
  loadSelectedTemplePrincipal,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

/** Admin-only boundary metadata; never sent with a reading's participant values. */
export interface TempleContextWithdrawalSnapshot {
  readonly version: 1;
  readonly templeId: string;
  readonly generation: number;
}
export type TempleContextWithdrawalResult =
  | {
      readonly ok: true;
      readonly snapshot: TempleContextWithdrawalSnapshot;
      readonly unchanged: boolean;
    }
  | {
      readonly ok: false;
      readonly code:
        | TempleParticipantDefaultFailure
        | "GENERATION_CHANGED"
        | "GENERATION_EXHAUSTED";
    };
class WithdrawalFailure extends Error {
  constructor(readonly code: "GENERATION_CHANGED" | "GENERATION_EXHAUSTED") {
    super(code);
  }
}
/** Fresh selected-temple administration, parent → principal → counter; no officer facts or member settings change. */
export function createSqlTempleContextWithdrawalService(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  async function run(
    input: unknown,
    writing: boolean,
  ): Promise<TempleContextWithdrawalResult> {
    try {
      const command = writing
        ? parseTempleContextWithdrawalRequest(input)
        : null;
      const request = writing
        ? command
        : parseTempleContextWithdrawalScope(input);
      if (!request) throw new TempleRitualScopeFailure("INVALID_REQUEST");
      const actorId = await getVerifiedActorId();
      if (!isParticipantSettingsId(actorId))
        throw new TempleRitualScopeFailure("NOT_AUTHENTICATED");
      if (actorId !== request.expectedActorId)
        throw new TempleRitualScopeFailure("ACCOUNT_CHANGED");
      return await database.transaction(
        async (tx) => {
          await loadSelectedTemplePrincipal(
            tx,
            request.templeId,
            actorId,
            writing ? "mapping-write" : "mapping-read",
          );
          const [counter] = await tx
            .select({
              generation: templeOfficerHistories.contextWithdrawalGeneration,
            })
            .from(templeOfficerHistories)
            .where(eq(templeOfficerHistories.templeId, request.templeId))
            .for(writing ? "update" : "share");
          let generation = counter?.generation ?? 0;
          if (!isTempleContextWithdrawalGeneration(generation))
            throw new TempleRitualScopeFailure("INVALID_HISTORY");
          let unchanged = true;
          if (command) {
            if (command.expectedGeneration > generation)
              throw new WithdrawalFailure("GENERATION_CHANGED");
            if (command.expectedGeneration === generation && counter) {
              if (generation === TEMPLE_CONTEXT_WITHDRAWAL_MAX)
                throw new WithdrawalFailure("GENERATION_EXHAUSTED");
              generation++;
              await tx
                .update(templeOfficerHistories)
                .set({ contextWithdrawalGeneration: generation })
                .where(eq(templeOfficerHistories.templeId, request.templeId));
              unchanged = false;
            }
          }
          return Object.freeze({
            ok: true,
            snapshot: Object.freeze({
              version: 1,
              templeId: request.templeId,
              generation,
            }),
            unchanged,
          });
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      return Object.freeze({
        ok: false,
        code:
          error instanceof TempleRitualScopeFailure ||
          error instanceof WithdrawalFailure
            ? error.code
            : "UNAVAILABLE",
      });
    }
  }
  return {
    open: (input: unknown) => run(input, false),
    withdraw: (input: unknown) => run(input, true),
  };
}
