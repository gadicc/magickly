import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import type { CeremonyCreatedMetadata } from "./ceremonyAdminMetadata";
import {
  CEREMONY_MAX_REVISION,
  type OpenCeremonyDraft,
  type PublishCeremony,
  parseCeremonyDraftBindings,
  type SaveCeremonyDraft,
} from "./ceremonyCommands";
import {
  CEREMONY_EDITOR_FAILURE_STATUS,
  type CeremonyDraftDelivery,
  type CeremonyEditorFailure,
  type CeremonyEditorOperation,
  type CeremonyEditorResult,
  type CeremonyPublishAcknowledgement,
  type CeremonySaveAcknowledgement,
  isCeremonyEditorFailureForOperation,
} from "./ceremonyEditorContract";
import { parseCeremonyEnteredForms } from "./ceremonyEnteredForms";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
  parseCeremonyPin,
} from "./ceremonyPayload";
import { isParticipantSettingsId as id } from "./participantSettings";
import { isBindableRitualMappingRole } from "./ritualOfficeMapping";

function record(v: unknown, keys: readonly string[]) {
  const r = readRitualWireRecord(v);
  return ritualWireKeys(r, keys) ? r : null;
}
function guarded<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}
const hash = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const revision = (v: unknown, min = 0): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= min &&
  v <= CEREMONY_MAX_REVISION;
const instant = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= CEREMONY_MIN_INSTANT_MS &&
  v <= CEREMONY_MAX_INSTANT_MS;
const snapshotKeys = [
  "ceremonyId",
  "templeId",
  "ritualId",
  "headVersion",
  "latestRevision",
  "label",
  "draft",
];
/** Stored labels and zones remain readable even when current input validation would refuse a save. */
function metadata(
  value: unknown,
  scope: { ceremonyId: string; templeId: string; ritualId: string },
  bindings: boolean,
): CeremonyCreatedMetadata | null {
  const s = record(value, snapshotKeys),
    d =
      s &&
      record(
        s.draft,
        bindings
          ? ["contentSha256", "performanceInstantMs", "timeZone", "bindings"]
          : ["contentSha256", "performanceInstantMs", "timeZone"],
      );
  if (
    !s ||
    !d ||
    s.ceremonyId !== scope.ceremonyId ||
    s.templeId !== scope.templeId ||
    s.ritualId !== scope.ritualId ||
    !id(s.ceremonyId) ||
    !id(s.templeId) ||
    !id(s.ritualId) ||
    !revision(s.headVersion, 1) ||
    !revision(s.latestRevision) ||
    !(
      s.label === null ||
      (typeof s.label === "string" && s.label.length <= 240)
    ) ||
    !hash(d.contentSha256) ||
    !instant(d.performanceInstantMs) ||
    typeof d.timeZone !== "string" ||
    !d.timeZone.length ||
    d.timeZone.length > 255
  )
    return null;
  return Object.freeze({
    ceremonyId: s.ceremonyId,
    templeId: s.templeId,
    ritualId: s.ritualId,
    headVersion: s.headVersion,
    latestRevision: s.latestRevision,
    label: s.label,
    draft: Object.freeze({
      contentSha256: d.contentSha256,
      performanceInstantMs: d.performanceInstantMs,
      timeZone: d.timeZone,
    }),
  });
}
/** Closed code/status pairs only; a surprise code cannot settle an ambiguous mutation. */
export function readCeremonyEditorFailure(
  value: unknown,
  operation: CeremonyEditorOperation,
  status: number,
): CeremonyEditorResult<never> | null {
  return guarded(() => {
    const r = record(value, ["ok", "code"]);
    if (
      !r ||
      r.ok !== false ||
      typeof r.code !== "string" ||
      !Object.hasOwn(CEREMONY_EDITOR_FAILURE_STATUS, r.code)
    )
      return null;
    const code = r.code as CeremonyEditorFailure;
    return CEREMONY_EDITOR_FAILURE_STATUS[code] === status &&
      isCeremonyEditorFailureForOperation(operation, code)
      ? Object.freeze({ ok: false, code })
      : null;
  });
}
type DraftScope = OpenCeremonyDraft & {
  readonly templeId: string;
  readonly ritualId: string;
};
/** Own the whole protected draft; callers may advance their expected head only after this succeeds. */
export function readCeremonyDraftReply(
  value: unknown,
  request: DraftScope,
  status = 200,
  minimumHead = 1,
): CeremonyEditorResult<
  Omit<Extract<CeremonyDraftDelivery, { ok: true }>, "ok">
> | null {
  return guarded(() => {
    const failed = readCeremonyEditorFailure(value, "draft", status);
    if (failed) return failed;
    if (status !== 200) return null;
    const r = record(value, ["ok", "snapshot", "enteredForms", "current"]);
    if (!r || r.ok !== true) return null;
    const s = metadata(r.snapshot, request, true),
      raw = readRitualWireRecord(r.snapshot),
      draft = raw && readRitualWireRecord(raw.draft);
    if (!s || !draft || s.headVersion < minimumHead) return null;
    const bindings = parseCeremonyDraftBindings(draft.bindings);
    if (!bindings) return null;
    const forms = parseCeremonyEnteredForms(
      r.enteredForms,
      new Set(
        bindings.flatMap((b) => (b.kind === "entered" ? [b.entryId] : [])),
      ),
    );
    if (!forms) return null;
    const ready = record(r.current, ["kind", "contentSha256", "roles"]),
      unavailable = record(r.current, ["kind", "code"]);
    let current: Extract<CeremonyDraftDelivery, { ok: true }>["current"];
    if (
      unavailable?.kind === "unavailable" &&
      (unavailable.code === "UNSUPPORTED_CONTENT" ||
        unavailable.code === "INVALID_CONTENT")
    )
      current = Object.freeze({ kind: "unavailable", code: unavailable.code });
    else {
      if (
        !ready ||
        ready.kind !== "ready" ||
        !hash(ready.contentSha256) ||
        !Array.isArray(ready.roles) ||
        ready.roles.length > RITUAL_V2_LIMITS.participants
      )
        return null;
      const items = readRitualWireArray(ready.roles, ready.roles.length);
      if (!items) return null;
      const roles: Extract<
        typeof current,
        { kind: "ready" }
      >["roles"][number][] = [];
      let previous = "",
        bytes = 0;
      for (const item of items) {
        const role = record(item, [
          "role",
          "title",
          "grammar",
          "officeBindable",
        ]);
        if (
          !role ||
          typeof role.role !== "string" ||
          role.role <= previous ||
          !parseCeremonyDraftBindings([
            { role: role.role, kind: "fallback" },
          ]) ||
          (bytes += role.role.length) > RITUAL_V2_LIMITS.sourceBytes ||
          typeof role.title !== "boolean" ||
          typeof role.grammar !== "boolean" ||
          (!role.title && !role.grammar) ||
          typeof role.officeBindable !== "boolean" ||
          role.officeBindable !== isBindableRitualMappingRole(role.role)
        )
          return null;
        roles.push(
          Object.freeze({
            role: role.role,
            title: role.title,
            grammar: role.grammar,
            officeBindable: role.officeBindable,
          }),
        );
        previous = role.role;
      }
      current = Object.freeze({
        kind: "ready",
        contentSha256: ready.contentSha256,
        roles: Object.freeze(roles),
      });
    }
    return Object.freeze({
      ok: true,
      snapshot: Object.freeze({
        ...s,
        draft: Object.freeze({ ...s.draft, bindings }),
      }),
      enteredForms: forms,
      current,
    });
  });
}
/** Changed saves advance exactly once; unchanged saves can acknowledge a later matching complete state. */
export function readCeremonySaveReply(
  value: unknown,
  request: SaveCeremonyDraft,
  basis: CeremonyCreatedMetadata,
  status = 200,
): CeremonyEditorResult<
  Omit<Extract<CeremonySaveAcknowledgement, { ok: true }>, "ok">
> | null {
  return guarded(() => {
    const failed = readCeremonyEditorFailure(value, "save", status);
    if (failed) return failed;
    if (status !== 200) return null;
    const r = record(value, ["ok", "unchanged", "snapshot"]);
    if (
      !r ||
      r.ok !== true ||
      typeof r.unchanged !== "boolean" ||
      basis.ceremonyId !== request.ceremonyId ||
      basis.headVersion !== request.expectedHeadVersion
    )
      return null;
    const s = metadata(r.snapshot, basis, false);
    if (
      !s ||
      s.label !== request.label ||
      s.draft.contentSha256 !== request.expectedContentSha256 ||
      s.draft.performanceInstantMs !== request.performanceInstantMs ||
      s.draft.timeZone !== request.timeZone ||
      // Every publication increments both counters; other changes only advance
      // the head. Even an unchanged acknowledgement must preserve that relation.
      (r.unchanged
        ? s.headVersion < request.expectedHeadVersion ||
          s.latestRevision < basis.latestRevision ||
          s.latestRevision - basis.latestRevision >
            s.headVersion - request.expectedHeadVersion
        : s.headVersion !== request.expectedHeadVersion + 1 ||
          s.latestRevision !== basis.latestRevision)
    )
      return null;
    return Object.freeze({ ok: true, unchanged: r.unchanged, snapshot: s });
  });
}
/** Receipt identity is bound to the saved baseline, never inferred from current mutable metadata. */
export function readCeremonyPublishReply(
  value: unknown,
  request: PublishCeremony,
  basis: CeremonyCreatedMetadata,
  status = 200,
): CeremonyEditorResult<
  Omit<Extract<CeremonyPublishAcknowledgement, { ok: true }>, "ok">
> | null {
  return guarded(() => {
    const failed = readCeremonyEditorFailure(value, "publish", status);
    if (failed) return failed;
    if (status !== 200) return null;
    const r = record(value, [
        "ok",
        "pin",
        "payloadSha256",
        "withdrawn",
        "replayed",
      ]),
      pin = r && parseCeremonyPin(r.pin);
    if (
      !r ||
      r.ok !== true ||
      !pin ||
      !hash(r.payloadSha256) ||
      typeof r.withdrawn !== "boolean" ||
      typeof r.replayed !== "boolean" ||
      (!r.replayed && r.withdrawn) ||
      basis.ceremonyId !== request.ceremonyId ||
      basis.headVersion !== request.expectedHeadVersion ||
      basis.draft.contentSha256 !== request.expectedContentSha256 ||
      pin.templeId !== basis.templeId ||
      pin.ceremonyId !== request.ceremonyId ||
      pin.ritualId !== basis.ritualId ||
      pin.contentSha256 !== request.expectedContentSha256 ||
      pin.revision !== basis.latestRevision + 1 ||
      pin.locale !== "en"
    )
      return null;
    return Object.freeze({
      ok: true,
      pin,
      payloadSha256: r.payloadSha256,
      withdrawn: r.withdrawn,
      replayed: r.replayed,
    });
  });
}
