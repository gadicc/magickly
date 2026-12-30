import "server-only";
import {
  type OpenCeremonyDraft,
  type PublishCeremony,
  parseOpenCeremonyDraft,
  parsePublishCeremony,
  parseSaveCeremonyDraft,
  type SaveCeremonyDraft,
} from "./ceremonyCommands";
import {
  CEREMONY_EDITOR_ACK_MAX_BYTES,
  CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES,
  CEREMONY_EDITOR_FAILURE_STATUS,
  CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES,
  CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES,
  type CeremonyDraftDelivery,
  type CeremonyPublishAcknowledgement,
  type CeremonySaveAcknowledgement,
  ceremonySavedMetadata,
} from "./ceremonyEditorContract";
import { createPrivateCeremonyHttp } from "./ceremonyJsonHttp";

/** Real kernel ports: every call independently verifies actor, scope, policy and transaction rules. */
export interface CeremonyEditorHttpServices {
  draft(input: OpenCeremonyDraft): Promise<CeremonyDraftDelivery>;
  saveDraft(input: SaveCeremonyDraft): Promise<CeremonySaveAcknowledgement>;
  // Drizzle's SQL<boolean> expression is typed unknown by the kernel. Validate,
  // never coerce, that value before issuing a public acknowledgement.
  publish(
    input: PublishCeremony,
  ): Promise<
    | Extract<CeremonyPublishAcknowledgement, { ok: false }>
    | (Omit<
        Extract<CeremonyPublishAcknowledgement, { ok: true }>,
        "withdrawn"
      > & { readonly withdrawn: unknown })
  >;
}
function draftProjection(value: Extract<CeremonyDraftDelivery, { ok: true }>) {
  const h = value.snapshot;
  const forms = Object.freeze(
    Object.fromEntries(
      Object.entries(value.enteredForms).map(([entryId, settings]) => [
        entryId,
        Object.freeze({
          title: settings.title,
          pronouns:
            settings.pronouns &&
            Object.freeze({
              subject: settings.pronouns.subject,
              object: settings.pronouns.object,
              possessiveDeterminer: settings.pronouns.possessiveDeterminer,
              possessivePronoun: settings.pronouns.possessivePronoun,
              reflexive: settings.pronouns.reflexive,
              verbAgreement: settings.pronouns.verbAgreement,
            }),
        }),
      ]),
    ),
  );
  const bindings = h.draft.bindings.map((binding) => {
    if (binding.kind === "fallback")
      return { role: binding.role, kind: binding.kind };
    if (binding.kind === "member")
      return {
        role: binding.role,
        kind: binding.kind,
        membershipId: binding.membershipId,
      };
    if (binding.kind === "office")
      return { role: binding.role, kind: binding.kind, office: binding.office };
    return { role: binding.role, kind: binding.kind, entryId: binding.entryId };
  });
  return {
    ok: true,
    snapshot: {
      ceremonyId: h.ceremonyId,
      templeId: h.templeId,
      ritualId: h.ritualId,
      headVersion: h.headVersion,
      latestRevision: h.latestRevision,
      label: h.label,
      draft: {
        contentSha256: h.draft.contentSha256,
        performanceInstantMs: h.draft.performanceInstantMs,
        timeZone: h.draft.timeZone,
        bindings,
      },
    },
    enteredForms: forms,
    current:
      value.current.kind === "ready"
        ? {
            kind: "ready",
            contentSha256: value.current.contentSha256,
            roles: value.current.roles.map((role) => ({
              role: role.role,
              title: role.title,
              grammar: role.grammar,
              officeBindable: role.officeBindable,
            })),
          }
        : { kind: "unavailable", code: value.current.code },
  };
}
function publishProjection(
  value: Extract<
    Awaited<ReturnType<CeremonyEditorHttpServices["publish"]>>,
    { ok: true }
  >,
) {
  if (typeof value.withdrawn !== "boolean")
    throw new TypeError("Invalid publication metadata");
  const p = value.pin;
  return {
    ok: true,
    pin: {
      templeId: p.templeId,
      ceremonyId: p.ceremonyId,
      revision: p.revision,
      ritualId: p.ritualId,
      contentSha256: p.contentSha256,
      locale: p.locale,
    },
    payloadSha256: value.payloadSha256,
    withdrawn: value.withdrawn,
    replayed: value.replayed,
  };
}

/** Bounded private POST transport only. Neither construction nor a body precondition supplies SQL authority. */
export function createCeremonyEditorHttpHandlers(
  services: CeremonyEditorHttpServices,
  getVerifiedActorId: () => Promise<string | null>,
) {
  const { run, reply, refusal } = createPrivateCeremonyHttp(
    getVerifiedActorId,
    CEREMONY_EDITOR_FAILURE_STATUS,
  );
  return {
    draft: (request: Request) =>
      run(
        request,
        CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES,
        parseOpenCeremonyDraft,
        async (command) => {
          const value = await services.draft(command);
          return value.ok
            ? reply(
                draftProjection(value),
                CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES,
                request.signal,
              )
            : refusal(value.code);
        },
      ),
    save: (request: Request) =>
      run(
        request,
        CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES,
        parseSaveCeremonyDraft,
        async (command) => {
          const value = ceremonySavedMetadata(
            await services.saveDraft(command),
          );
          return value.ok
            ? reply(value, CEREMONY_EDITOR_ACK_MAX_BYTES)
            : refusal(value.code);
        },
      ),
    publish: (request: Request) =>
      run(
        request,
        CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES,
        parsePublishCeremony,
        async (command) => {
          const value = await services.publish(command);
          return value.ok
            ? reply(publishProjection(value), CEREMONY_EDITOR_ACK_MAX_BYTES)
            : refusal(value.code);
        },
      ),
  };
}
