import type { CeremonyDraftBinding } from "./ceremonyCommands";
import type { CeremonyDraftDelivery } from "./ceremonyEditorContract";
import {
  type CeremonyEditorValues,
  previewCeremonyContentAdoption,
} from "./ceremonyEditorModel";
import { resolveOfficerCivilTime } from "./officerCivilTime";
import type { OfficerDateField } from "./officerForm";
import type { MemberParticipantSettings } from "./participantSettings";
import {
  type ParticipantSettingsForm,
  participantSettingsForm,
  participantSettingsFromForm,
} from "./participantSettingsForm";

/** Raw in-memory fields may be incomplete; only ceremonyEditorFormValues can prepare a complete candidate. */
export interface CeremonyEditorForm {
  readonly values: Omit<CeremonyEditorValues, "enteredForms">;
  readonly forms: Readonly<Record<string, ParticipantSettingsForm>>;
  readonly date: OfficerDateField | null;
}
/** A full confirmed reload creates a fresh form with no old local wording carried across. */
export function ceremonyEditorForm(
  values: CeremonyEditorValues,
): CeremonyEditorForm {
  return {
    values: {
      contentSha256: values.contentSha256,
      performanceInstantMs: values.performanceInstantMs,
      timeZone: values.timeZone,
      label: values.label,
      bindings: values.bindings,
    },
    date: { instant: new Date(values.performanceInstantMs).toISOString() },
    forms: Object.fromEntries(
      Object.entries(values.enteredForms).map(([entryId, settings]) => [
        entryId,
        participantSettingsForm(settings),
      ]),
    ),
  };
}
/** Never omit incomplete wording or substitute a different source just to make a save valid. */
export function ceremonyEditorFormValues(
  form: CeremonyEditorForm,
): CeremonyEditorValues | null {
  const date = form.date;
  const instant =
    date &&
    ("instant" in date
      ? Date.parse(date.instant)
      : (() => {
          const r = resolveOfficerCivilTime({
            ...date,
            timeZone: form.values.timeZone,
          });
          return r.ok ? Date.parse(r.value.instant) : NaN;
        })());
  if (typeof instant !== "number" || !Number.isFinite(instant)) return null;
  const needed = new Set(
    form.values.bindings.flatMap((b) =>
      b.kind === "entered" ? [b.entryId] : [],
    ),
  );
  const entries: (readonly [string, MemberParticipantSettings])[] = [];
  for (const entryId of needed) {
    const raw = form.forms[entryId];
    if (!raw) return null;
    const settings = participantSettingsFromForm(raw);
    if (!settings) return null;
    entries.push([entryId, settings] as const);
  }
  return {
    ...form.values,
    performanceInstantMs: instant,
    enteredForms: Object.freeze(Object.fromEntries(entries)),
  };
}
/** Replace one exact role choice, dropping only unreferenced draft forms; retained history is untouched. */
export function changeCeremonyEditorBinding(
  form: CeremonyEditorForm,
  index: number,
  binding: CeremonyDraftBinding,
): CeremonyEditorForm {
  if (form.values.bindings[index]?.role !== binding.role) return form;
  return replaceCeremonyEditorBindings(
    form,
    form.values.bindings.map((b, i) => (i === index ? binding : b)),
  );
}
function sameBinding(
  a: CeremonyDraftBinding,
  b: CeremonyDraftBinding,
): boolean {
  if (a.role !== b.role || a.kind !== b.kind) return false;
  if (a.kind === "fallback") return true;
  if (a.kind === "office" && b.kind === "office") return a.office === b.office;
  if (a.kind === "member" && b.kind === "member")
    return a.membershipId === b.membershipId;
  return (
    a.kind === "entered" && b.kind === "entered" && a.entryId === b.entryId
  );
}
/** Replace exact-key local bindings in one step; keep raw fields and drop only now-unreferenced draft forms. */
export function replaceCeremonyEditorBindings(
  form: CeremonyEditorForm,
  bindings: readonly CeremonyDraftBinding[],
): CeremonyEditorForm {
  if (
    bindings.length !== form.values.bindings.length ||
    bindings.some((b, i) => b.role !== form.values.bindings[i]?.role)
  )
    return form;
  if (bindings.every((b, i) => sameBinding(b, form.values.bindings[i])))
    return form;
  const needed = new Set(
    bindings.flatMap((b) => (b.kind === "entered" ? [b.entryId] : [])),
  );
  return {
    ...form,
    values: { ...form.values, bindings },
    forms: Object.fromEntries(
      Object.entries(form.forms).filter(([id]) => needed.has(id)),
    ),
  };
}

/** Preview exact-key adoption without requiring a user to complete wording that will be dropped. */
export function previewCeremonyEditorFormAdoption(
  form: CeremonyEditorForm,
  current: Extract<CeremonyDraftDelivery, { ok: true }>["current"],
) {
  // The existing adoption algorithm needs only entry identities. Placeholder
  // components never leave this preview or replace any retained raw field.
  const preview = previewCeremonyContentAdoption(
    {
      ...form.values,
      enteredForms: Object.fromEntries(
        Object.keys(form.forms).map((entryId) => [
          entryId,
          { title: null, pronouns: null },
        ]),
      ),
    },
    current,
  );
  if (!preview) return null;
  const needed = new Set(Object.keys(preview.values.enteredForms));
  return {
    form: {
      ...form,
      values: {
        ...form.values,
        contentSha256: preview.values.contentSha256,
        bindings: preview.values.bindings,
      },
      forms: Object.fromEntries(
        Object.entries(form.forms).filter(([entryId]) => needed.has(entryId)),
      ),
    },
    removedRoles: preview.removedRoles,
    newRoles: preview.newRoles,
    retainedRoles: preview.retainedRoles,
    droppedEntryIds: preview.droppedEntryIds,
    hashChanged: preview.hashChanged,
  };
}
