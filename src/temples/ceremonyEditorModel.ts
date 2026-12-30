import type { CeremonyCreatedMetadata } from "./ceremonyAdminMetadata";
import {
  CEREMONY_MAX_REVISION,
  type CeremonyDraftBinding,
  type PublishCeremony,
  parsePublishCeremony,
  parseSaveCeremonyDraft,
  type SaveCeremonyDraft,
} from "./ceremonyCommands";
import type { CeremonyDraftDelivery } from "./ceremonyEditorContract";
import {
  type CeremonyEnteredForms,
  equalCeremonyEnteredForms,
} from "./ceremonyEnteredForms";

type Delivery = Extract<CeremonyDraftDelivery, { ok: true }>;
/** In-memory complete editable values; persisted history is never an input to this model. */
export interface CeremonyEditorValues {
  readonly contentSha256: string;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
  readonly label: string | null;
  readonly bindings: readonly CeremonyDraftBinding[];
  readonly enteredForms: CeremonyEnteredForms;
}
/** Full draft reads replace every local value, including erased forms and cleared labels. */
export function ceremonyEditorValues(delivery: Delivery): CeremonyEditorValues {
  return Object.freeze({
    ...delivery.snapshot.draft,
    label: delivery.snapshot.label,
    enteredForms: delivery.enteredForms,
  });
}
/** An explicit adoption preview; new roles start at fallback and only exact surviving keys retain choices. */
export function previewCeremonyContentAdoption(
  values: CeremonyEditorValues,
  current: Delivery["current"],
) {
  if (current.kind !== "ready") return null;
  const keys = new Set(current.roles.map((r) => r.role)),
    old = new Map(values.bindings.map((b) => [b.role, b]));
  const bindings = Object.freeze(
    current.roles.map(
      ({ role }) =>
        old.get(role) ?? Object.freeze({ role, kind: "fallback" as const }),
    ),
  );
  const needed = new Set(
    bindings.flatMap((b) => (b.kind === "entered" ? [b.entryId] : [])),
  );
  const enteredForms = Object.freeze(
    Object.fromEntries(
      Object.entries(values.enteredForms).filter(([key]) => needed.has(key)),
    ),
  );
  return Object.freeze({
    values: Object.freeze({
      ...values,
      contentSha256: current.contentSha256,
      bindings,
      enteredForms,
    }),
    removedRoles: Object.freeze(
      values.bindings.filter((b) => !keys.has(b.role)).map((b) => b.role),
    ),
    retainedRoles: Object.freeze(
      bindings
        .filter((b) => old.has(b.role))
        .map((b) => Object.freeze({ role: b.role, kind: b.kind })),
    ),
    newRoles: Object.freeze(
      current.roles.filter((r) => !old.has(r.role)).map((r) => r.role),
    ),
    droppedEntryIds: Object.freeze(
      Object.keys(values.enteredForms).filter((key) => !needed.has(key)),
    ),
    hashChanged: values.contentSha256 !== current.contentSha256,
  });
}
/** Loading/failure is unknown eligibility, never an inferred departure. */
export type CeremonyMemberAvailability =
  | { readonly kind: "unknown" }
  | { readonly kind: "ready"; readonly membershipIds: ReadonlySet<string> };
export function ceremonySelectedMembersAvailable(
  bindings: readonly CeremonyDraftBinding[],
  availability: CeremonyMemberAvailability,
): boolean {
  const selected = bindings.filter((b) => b.kind === "member");
  return (
    !selected.length ||
    (availability.kind === "ready" &&
      selected.every((b) => availability.membershipIds.has(b.membershipId)))
  );
}
/** Produce and retain one canonical complete request; content adoption and member checks are mandatory even for label-only saves. */
export function prepareCeremonyEditorSave(
  actorId: string,
  basis: CeremonyCreatedMetadata,
  values: CeremonyEditorValues,
  current: Delivery["current"],
  members: CeremonyMemberAvailability,
): SaveCeremonyDraft | null {
  if (
    current.kind !== "ready" ||
    values.contentSha256 !== current.contentSha256 ||
    current.roles.length !== values.bindings.length ||
    current.roles.some((r, i) => r.role !== values.bindings[i]?.role) ||
    !ceremonySelectedMembersAvailable(values.bindings, members)
  )
    return null;
  return parseSaveCeremonyDraft({
    version: 1,
    expectedActorId: actorId,
    ceremonyId: basis.ceremonyId,
    expectedHeadVersion: basis.headVersion,
    expectedContentSha256: current.contentSha256,
    performanceInstantMs: values.performanceInstantMs,
    timeZone: values.timeZone,
    label: values.label,
    bindings: values.bindings,
    enteredForms: values.enteredForms,
  });
}
/** Compare whole owned state; a matching label/hash alone is never a clean draft. */
export function equalCeremonyEditorValues(
  a: CeremonyEditorValues,
  b: CeremonyEditorValues,
): boolean {
  return (
    a.contentSha256 === b.contentSha256 &&
    a.performanceInstantMs === b.performanceInstantMs &&
    a.timeZone === b.timeZone &&
    a.label === b.label &&
    a.bindings.length === b.bindings.length &&
    a.bindings.every((binding, i) => {
      const other = b.bindings[i];
      if (!other || binding.role !== other.role || binding.kind !== other.kind)
        return false;
      return (
        binding.kind === "fallback" ||
        (binding.kind === "member" &&
          other.kind === "member" &&
          binding.membershipId === other.membershipId) ||
        (binding.kind === "office" &&
          other.kind === "office" &&
          binding.office === other.office) ||
        (binding.kind === "entered" &&
          other.kind === "entered" &&
          binding.entryId === other.entryId)
      );
    }) &&
    equalCeremonyEnteredForms(a.enteredForms, b.enteredForms)
  );
}
/** Publish only the confirmed complete baseline; callers retain the same operation ID for exact retries. */
export function prepareCeremonyEditorPublish(
  actorId: string,
  operationId: string,
  basis: CeremonyCreatedMetadata,
  values: CeremonyEditorValues,
  saved: CeremonyEditorValues,
  current: Delivery["current"],
  members: CeremonyMemberAvailability,
): PublishCeremony | null {
  if (
    !equalCeremonyEditorValues(values, saved) ||
    basis.draft.contentSha256 !== values.contentSha256 ||
    basis.draft.performanceInstantMs !== values.performanceInstantMs ||
    basis.draft.timeZone !== values.timeZone ||
    basis.label !== values.label ||
    !prepareCeremonyEditorSave(actorId, basis, values, current, members)
  )
    return null;
  return parsePublishCeremony({
    version: 1,
    expectedActorId: actorId,
    ceremonyId: basis.ceremonyId,
    expectedHeadVersion: basis.headVersion,
    expectedContentSha256: values.contentSha256,
    operationId,
  });
}
/** A small metadata refresh cannot rebase forms or the expected head. */
export function ceremonyEditorMetadataState(
  basis: CeremonyCreatedMetadata,
  observedHead: number,
): "same" | "stale" | "invalid" {
  return observedHead === basis.headVersion
    ? "same"
    : Number.isInteger(observedHead) && observedHead > basis.headVersion
      ? "stale"
      : "invalid";
}
/** A receipt advances only its own submitted basis; replay needs a separate exact-head metadata confirmation. */
export function ceremonyEditorPublishedBasis(
  basis: CeremonyCreatedMetadata,
): CeremonyCreatedMetadata | null {
  if (
    basis.headVersion >= CEREMONY_MAX_REVISION ||
    basis.latestRevision >= CEREMONY_MAX_REVISION
  )
    return null;
  return Object.freeze({
    ...basis,
    headVersion: basis.headVersion + 1,
    latestRevision: basis.latestRevision + 1,
  });
}
/** Bound every visible/ARIA role label without weakening the full exact role identity in state and requests. */
export function ceremonyEditorRolePreview(role: string): string {
  return role.length <= 128 ? role : `${role.slice(0, 64)}…${role.slice(-63)}`;
}
