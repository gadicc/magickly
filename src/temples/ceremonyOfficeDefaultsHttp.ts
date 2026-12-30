import "server-only";
import { createPrivateCeremonyHttp } from "./ceremonyJsonHttp";
import {
  CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS,
  CEREMONY_OFFICE_DEFAULTS_REQUEST_MAX_BYTES,
  CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES,
  type CeremonyOfficeDefaultsReply,
  ceremonyOfficeDefaultsKernelFailure,
  parseCeremonyOfficeDefaultsRequest,
} from "./ceremonyOfficeDefaults";
import type { TempleParticipantDefaultRequest } from "./participantDefaults";

/** Fresh mapping authority remains in the real SQL service; no ceremony mutation or holder read. */
export function createCeremonyOfficeDefaultsHttpHandler(
  resolve: (
    request: TempleParticipantDefaultRequest,
  ) => Promise<CeremonyOfficeDefaultsReply>,
  getVerifiedActorId: () => Promise<string | null>,
) {
  const { run, reply, refusal } = createPrivateCeremonyHttp(
    getVerifiedActorId,
    CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS,
  );
  return (request: Request) =>
    run(
      request,
      CEREMONY_OFFICE_DEFAULTS_REQUEST_MAX_BYTES,
      parseCeremonyOfficeDefaultsRequest,
      async (command) => {
        const result = await resolve(command);
        if (!result.ok)
          return refusal(ceremonyOfficeDefaultsKernelFailure(result.code).code);
        return reply(
          {
            ok: true,
            templeId: result.templeId,
            ritualId: result.ritualId,
            contentSha256: result.contentSha256,
            roles: result.roles.map(({ role, office }) => ({ role, office })),
          },
          CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES,
          request.signal,
        );
      },
    );
}
