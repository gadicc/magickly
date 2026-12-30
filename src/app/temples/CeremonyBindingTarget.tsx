"use client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { CeremonyDraftBinding } from "@/temples/ceremonyCommands";
import type { CeremonyEditorForm } from "@/temples/ceremonyEditorForm";
import type { CeremonyMemberChoice } from "@/temples/ceremonyMemberChoices";

/** Semantic isolation for current choices; never reads profiles or turns a label into an English identifier. */
export function CeremonyBindingTarget({
  binding,
  form,
  previousForm,
  selected,
}: {
  readonly binding: CeremonyDraftBinding;
  readonly form: CeremonyEditorForm;
  readonly previousForm?: CeremonyEditorForm;
  readonly selected: readonly CeremonyMemberChoice[] | null;
}) {
  const { t } = useUiLanguage();
  if (binding.kind === "fallback")
    return <bdi>{t(/*i18n*/ "Use ritual fallback")}</bdi>;
  if (binding.kind === "office")
    return binding.office ? (
      <bdi lang="en" dir="ltr">
        {binding.office}
      </bdi>
    ) : (
      <bdi>{t(/*i18n*/ "No office key entered")}</bdi>
    );
  if (binding.kind === "entered") {
    const number = Object.keys(form.forms).sort().indexOf(binding.entryId) + 1,
      previous = previousForm
        ? Object.keys(previousForm.forms).sort().indexOf(binding.entryId) + 1
        : number;
    return (
      <bdi>{`${t(/*i18n*/ "Wording entry {number}", { number })}${number !== previous ? ` (${t(/*i18n*/ "Previously wording entry {number}", { number: previous })})` : ""}`}</bdi>
    );
  }
  const member = selected?.find((m) => m.membershipId === binding.membershipId);
  return (
    <>
      <bdi>
        {member
          ? `${member.displayName || t(/*i18n*/ "Unnamed member")}${member.nameTruncated ? "…" : ""}${member.motto ? ` — ${member.motto}${member.mottoTruncated ? "…" : ""}` : ""}`
          : binding.membershipId
            ? selected === null
              ? t(/*i18n*/ "Member status unknown")
              : t(/*i18n*/ "Member unavailable")
            : t(/*i18n*/ "Choose a current member")}
      </bdi>
      {binding.membershipId && (
        <>
          {member ? " (" : ": "}
          <bdi lang="en" dir="ltr">
            {binding.membershipId}
          </bdi>
          {member ? ")" : ""}
        </>
      )}
    </>
  );
}
