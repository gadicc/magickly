import { parseCeremonyDraftBindings } from "./ceremonyCommands";
import {
  type CeremonyEditorForm,
  replaceCeremonyEditorBindings,
} from "./ceremonyEditorForm";
import type { CeremonyOfficeDefault } from "./ceremonyOfficeDefaults";

/** A deliberate point-in-time local edit: unmapped choices and all surviving raw fields are retained. */
export function previewCeremonyOfficeDefaults(
  form: CeremonyEditorForm,
  roles: readonly CeremonyOfficeDefault[],
) {
  if (
    roles.length !== form.values.bindings.length ||
    roles.some((r, i) => r.role !== form.values.bindings[i]?.role)
  )
    return null;
  const checked = parseCeremonyDraftBindings(
    roles.map(({ role, office }) =>
      office === null
        ? { role, kind: "fallback" }
        : { role, kind: "office", office },
    ),
  );
  if (!checked) return null;
  const changedRoles: string[] = [];
  const bindings = form.values.bindings.map((current, index) => {
    const office = roles[index].office;
    if (
      office === null ||
      (current.kind === "office" && current.office === office)
    )
      return current;
    changedRoles.push(current.role);
    return { role: current.role, kind: "office" as const, office };
  });
  const next = replaceCeremonyEditorBindings(form, bindings);
  return {
    form: next,
    changedRoles: Object.freeze(changedRoles),
    droppedEntryIds: Object.freeze(
      Object.keys(form.forms)
        .filter((id) => !Object.hasOwn(next.forms, id))
        .sort(),
    ),
  };
}
