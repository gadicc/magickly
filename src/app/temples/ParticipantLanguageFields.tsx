"use client";
import { MenuItem, Stack, TextField, Typography } from "@mui/material";
import { participantPronounForms } from "@/doc/ritualParticipants";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  chooseParticipantPronouns,
  type ParticipantSettingsForm,
} from "@/temples/participantSettingsForm";
import { ceremonyTouchTargets as touchTargets } from "./ceremonyPresentation";

/** Presentational English forms only; no account, consent, saved-profile lookup or persistence. */
export function ParticipantLanguageFields({
  form,
  disabled,
  onChange,
}: {
  readonly form: ParticipantSettingsForm;
  readonly disabled: boolean;
  readonly onChange: (form: ParticipantSettingsForm) => void;
}) {
  const { t } = useUiLanguage();
  const labels = {
    subject: /*i18n*/ "Subject pronoun",
    object: /*i18n*/ "Object pronoun",
    possessiveDeterminer: /*i18n*/ "Possessive determiner",
    possessivePronoun: /*i18n*/ "Possessive pronoun",
    reflexive: /*i18n*/ "Reflexive pronoun",
  };
  return (
    <Stack spacing={2} sx={touchTargets}>
      <Typography>{t(/*i18n*/ "English ritual language choices")}</Typography>
      <Typography>
        {t(
          /*i18n*/ "Title and pronouns are separate choices. Leaving either unset keeps the document’s fallback for that component.",
        )}
      </Typography>
      <TextField
        select
        slotProps={{ select: { MenuProps: { sx: touchTargets } } }}
        label={t(/*i18n*/ "Title choice")}
        value={form.titleChoice}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            ...form,
            titleChoice: event.target
              .value as ParticipantSettingsForm["titleChoice"],
          })
        }
      >
        <MenuItem value="unset">{t(/*i18n*/ "Use document fallback")}</MenuItem>
        <MenuItem value="Frater" lang="en" dir="ltr">
          Frater
        </MenuItem>
        <MenuItem value="Soror" lang="en" dir="ltr">
          Soror
        </MenuItem>
        <MenuItem value="custom">{t(/*i18n*/ "Custom title")}</MenuItem>
      </TextField>
      {form.titleChoice === "custom" && (
        <TextField
          label={t(/*i18n*/ "Custom title")}
          value={form.customTitle}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...form, customTitle: event.target.value })
          }
          slotProps={{ htmlInput: { maxLength: 256, dir: "auto" } }}
          required
        />
      )}
      <TextField
        select
        slotProps={{ select: { MenuProps: { sx: touchTargets } } }}
        label={t(/*i18n*/ "Pronoun choice")}
        value={form.pronounsChoice}
        disabled={disabled}
        onChange={(event) =>
          onChange(
            chooseParticipantPronouns(
              form,
              event.target.value as ParticipantSettingsForm["pronounsChoice"],
            ),
          )
        }
      >
        <MenuItem value="unset">{t(/*i18n*/ "Use document fallback")}</MenuItem>
        <MenuItem value="he" lang="en" dir="ltr">
          he / him
        </MenuItem>
        <MenuItem value="she" lang="en" dir="ltr">
          she / her
        </MenuItem>
        <MenuItem value="they" lang="en" dir="ltr">
          they / them
        </MenuItem>
        <MenuItem value="custom">{t(/*i18n*/ "Custom pronouns")}</MenuItem>
      </TextField>
      {form.pronounsChoice !== "unset" && (
        <Stack spacing={2}>
          <Typography>
            {t(
              /*i18n*/ "Review every form, including the reflexive. Changing a field makes this a custom set.",
            )}
          </Typography>
          {participantPronounForms.map((key) => (
            <TextField
              key={key}
              label={t(labels[key])}
              value={form.grammar[key]}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...form,
                  pronounsChoice: "custom",
                  grammar: {
                    ...form.grammar,
                    [key]: event.target.value,
                  },
                })
              }
              slotProps={{
                htmlInput: { maxLength: 256, lang: "en", dir: "ltr" },
              }}
              required
            />
          ))}
          <TextField
            select
            slotProps={{
              select: { MenuProps: { sx: touchTargets } },
            }}
            label={t(/*i18n*/ "Verb agreement")}
            value={form.grammar.verbAgreement}
            disabled={disabled}
            onChange={(event) =>
              onChange({
                ...form,
                pronounsChoice: "custom",
                grammar: {
                  ...form.grammar,
                  verbAgreement: event.target
                    .value as ParticipantSettingsForm["grammar"]["verbAgreement"],
                },
              })
            }
          >
            <MenuItem value="singular-verb">
              {t(/*i18n*/ "Singular verb (is / has)")}
            </MenuItem>
            <MenuItem value="plural-verb">
              {t(/*i18n*/ "Plural verb (are / have)")}
            </MenuItem>
          </TextField>
        </Stack>
      )}
    </Stack>
  );
}
