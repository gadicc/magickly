"use client";
import {
  Box,
  Button,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useId } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { createUuidV7 } from "@/lib/ids";
import { canonicalOfficeForRole } from "@/temples/canonicalOfficeMapping";
import {
  type CeremonyEditorForm,
  changeCeremonyEditorBinding,
} from "@/temples/ceremonyEditorForm";
import { ceremonyEditorRolePreview } from "@/temples/ceremonyEditorModel";
import type { CeremonyMemberChoice } from "@/temples/ceremonyMemberChoices";
import { isParticipantSettingsId } from "@/temples/participantSettings";
import { participantSettingsForm } from "@/temples/participantSettingsForm";
import { isBindableRitualMappingRole } from "@/temples/ritualOfficeMapping";
import { ceremonyTouchTargets } from "./ceremonyPresentation";
import { ParticipantLanguageFields } from "./ParticipantLanguageFields";

interface Props {
  readonly form: CeremonyEditorForm;
  readonly disabled: boolean;
  readonly members: readonly CeremonyMemberChoice[];
  readonly selected: readonly CeremonyMemberChoice[] | null;
  readonly onChange: (form: CeremonyEditorForm) => void;
}
/** Exact role choices with bounded visible labels; manually entered wording never comes from a profile. */
export function CeremonyRoleFields({
  form,
  disabled,
  members,
  selected,
  onChange,
}: Props) {
  const { t } = useUiLanguage(),
    baseId = useId(),
    entries = Object.keys(form.forms).sort();
  const selectedIds = new Set(
      form.values.bindings.flatMap((b) =>
        b.kind === "member" && isParticipantSettingsId(b.membershipId)
          ? [b.membershipId]
          : [],
      ),
    ),
    checkedIds = new Set((selected ?? []).map((m) => m.membershipId));
  // A stale page label cannot override a missing/unknown selected-enrollment check.
  const options = new Map(
    members
      .filter(
        (m) =>
          !selectedIds.has(m.membershipId) || checkedIds.has(m.membershipId),
      )
      .map((m) => [m.membershipId, m]),
  );
  for (const member of selected ?? []) options.set(member.membershipId, member);
  const memberLabel = (m: CeremonyMemberChoice) =>
    `${m.displayName || t(/*i18n*/ "Unnamed member")}${m.nameTruncated ? "…" : ""}${m.motto ? ` — ${m.motto}${m.mottoTruncated ? "…" : ""}` : ""}`;
  const labelCounts = new Map<string, number>();
  for (const member of options.values()) {
    const label = memberLabel(member);
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  function newEntry(index: number) {
    const role = form.values.bindings[index]?.role;
    if (!role) return;
    const entryId = createUuidV7(),
      next = changeCeremonyEditorBinding(form, index, {
        role,
        kind: "entered",
        entryId,
      });
    onChange({
      ...next,
      forms: {
        ...next.forms,
        [entryId]: participantSettingsForm({ title: null, pronouns: null }),
      },
    });
  }
  return (
    <Stack spacing={3} sx={ceremonyTouchTargets}>
      <Typography>
        {t(
          /*i18n*/ "Choose a source for each role. Titles and pronouns remain separate; missing components use the ritual’s wording.",
        )}
      </Typography>
      {form.values.bindings.map((binding, index) => {
        const headingId = `${baseId}-role-${index}`,
          roleLabel = ceremonyEditorRolePreview(binding.role),
          position = index + 1;
        const selectedMember =
          binding.kind === "member"
            ? selected?.find((m) => m.membershipId === binding.membershipId)
            : null;
        const available = options.has(
          binding.kind === "member" ? binding.membershipId : "",
        );
        return (
          <Box
            component="fieldset"
            key={headingId}
            aria-labelledby={headingId}
            sx={{
              m: 0,
              p: 2,
              minInlineSize: 0,
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
            }}
          >
            <Typography
              component="legend"
              id={headingId}
              sx={{ overflowWrap: "anywhere" }}
            >
              {t(/*i18n*/ "Role {position} of {count}", {
                position,
                count: form.values.bindings.length,
              })}
              :{" "}
              <bdi lang="en" dir="ltr">
                {roleLabel}
              </bdi>
            </Typography>
            <Stack spacing={2}>
              <TextField
                select
                label={t(/*i18n*/ "Participant source")}
                value={binding.kind}
                disabled={disabled}
                slotProps={{
                  select: { MenuProps: { sx: ceremonyTouchTargets } },
                }}
                onChange={(event) => {
                  const kind = event.target.value,
                    role = binding.role;
                  if (kind === "entered") {
                    newEntry(index);
                    return;
                  }
                  if (kind === "fallback")
                    onChange(
                      changeCeremonyEditorBinding(form, index, { role, kind }),
                    );
                  if (kind === "member")
                    onChange(
                      changeCeremonyEditorBinding(form, index, {
                        role,
                        kind,
                        membershipId: "",
                      }),
                    );
                  if (kind === "office" && isBindableRitualMappingRole(role))
                    onChange(
                      changeCeremonyEditorBinding(form, index, {
                        role,
                        kind,
                        office: canonicalOfficeForRole(role) ?? "",
                      }),
                    );
                }}
              >
                <MenuItem value="fallback">
                  {t(/*i18n*/ "Use ritual fallback")}
                </MenuItem>
                <MenuItem value="member">
                  {t(/*i18n*/ "Current temple member")}
                </MenuItem>
                <MenuItem
                  value="office"
                  disabled={!isBindableRitualMappingRole(binding.role)}
                >
                  {t(/*i18n*/ "Office at the performance time")}
                </MenuItem>
                <MenuItem value="entered">
                  {t(/*i18n*/ "Wording for this ceremony")}
                </MenuItem>
              </TextField>
              {binding.kind === "member" && (
                <>
                  <TextField
                    select
                    label={t(/*i18n*/ "Temple member")}
                    value={binding.membershipId}
                    disabled={disabled}
                    slotProps={{
                      select: {
                        MenuProps: {
                          sx: {
                            ...ceremonyTouchTargets,
                            "& .MuiMenuItem-root": {
                              whiteSpace: "normal",
                              overflowWrap: "anywhere",
                            },
                          },
                        },
                      },
                    }}
                    onChange={(event) =>
                      onChange(
                        changeCeremonyEditorBinding(form, index, {
                          ...binding,
                          membershipId: event.target.value,
                        }),
                      )
                    }
                  >
                    <MenuItem value="" disabled>
                      {t(/*i18n*/ "Choose a current member")}
                    </MenuItem>
                    {binding.membershipId && !available && (
                      <MenuItem value={binding.membershipId} disabled>
                        <bdi>{binding.membershipId}</bdi> —{" "}
                        {selected === null
                          ? t(/*i18n*/ "Member status unknown")
                          : t(/*i18n*/ "Member unavailable")}
                      </MenuItem>
                    )}
                    {[...options.values()].map((member) => (
                      <MenuItem
                        key={member.membershipId}
                        value={member.membershipId}
                      >
                        <bdi>
                          {memberLabel(member)}
                          {(labelCounts.get(memberLabel(member)) ?? 0) > 1
                            ? ` (${member.membershipId})`
                            : ""}
                        </bdi>
                      </MenuItem>
                    ))}
                  </TextField>
                  {binding.membershipId && !selectedMember && (
                    <Typography role="status">
                      {selected === null
                        ? t(
                            /*i18n*/ "The selected membership has not been checked. Save and Publish are paused.",
                          )
                        : t(
                            /*i18n*/ "This original membership is unavailable. Choose another source before saving or publishing.",
                          )}
                    </Typography>
                  )}
                </>
              )}
              {binding.kind === "office" && (
                <>
                  <TextField
                    label={t(/*i18n*/ "Office key")}
                    value={binding.office}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(
                        changeCeremonyEditorBinding(form, index, {
                          ...binding,
                          office: event.target.value,
                        }),
                      )
                    }
                    slotProps={{
                      htmlInput: { maxLength: 64, lang: "en", dir: "ltr" },
                    }}
                    required
                  />
                  <Typography variant="body2">
                    {t(
                      /*i18n*/ "When you publish, the saved performance time determines who holds the office. If the office is vacant, the ritual’s wording applies.",
                    )}
                  </Typography>
                </>
              )}
              {(binding.kind === "member" || binding.kind === "office") && (
                <Typography variant="body2">
                  {t(
                    /*i18n*/ "To share a saved title and pronouns, the member can select “Allow ceremony copies” in Participant settings. This covers all ceremonies in this temple. Each published version uses the ritual’s wording for anything missing or unshared.",
                  )}
                </Typography>
              )}
              {binding.kind === "entered" && (
                <>
                  <TextField
                    select
                    label={t(/*i18n*/ "Wording entry")}
                    value={binding.entryId}
                    disabled={disabled}
                    slotProps={{
                      select: { MenuProps: { sx: ceremonyTouchTargets } },
                    }}
                    onChange={(event) => {
                      if (Object.hasOwn(form.forms, event.target.value))
                        onChange(
                          changeCeremonyEditorBinding(form, index, {
                            ...binding,
                            entryId: event.target.value,
                          }),
                        );
                    }}
                  >
                    {entries.map((entryId, i) => (
                      <MenuItem key={entryId} value={entryId}>
                        {t(/*i18n*/ "Wording entry {number}", {
                          number: i + 1,
                        })}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Button onClick={() => newEntry(index)} disabled={disabled}>
                    {t(/*i18n*/ "Create a new wording entry for this role")}
                  </Button>
                </>
              )}
            </Stack>
          </Box>
        );
      })}
      {entries.length > 0 && (
        <>
          <Typography>
            {t(
              /*i18n*/ "Entered wording can describe anyone and is separate from saved member settings. Several roles can use the same entry. Removing its last draft role removes it from this draft; retained versions need separate erasure in the privacy controls.",
            )}
          </Typography>
          {entries.map((entryId, index) => (
            <Box
              component="fieldset"
              key={entryId}
              sx={{
                m: 0,
                p: 2,
                minInlineSize: 0,
                border: 1,
                borderColor: "divider",
                borderRadius: 1,
              }}
            >
              <Typography component="legend">
                {t(/*i18n*/ "Wording entry {number}", { number: index + 1 })}
              </Typography>
              <ParticipantLanguageFields
                form={form.forms[entryId]}
                disabled={disabled}
                onChange={(next) =>
                  onChange({
                    ...form,
                    forms: { ...form.forms, [entryId]: next },
                  })
                }
              />
            </Box>
          ))}
        </>
      )}
    </Stack>
  );
}
