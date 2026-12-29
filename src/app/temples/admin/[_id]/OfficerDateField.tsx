"use client";

import {
  Checkbox,
  FormControlLabel,
  FormHelperText,
  Radio,
  RadioGroup,
  Stack,
  TextField,
} from "@mui/material";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  type OfficerCivilChoice,
  officerCivilInputForInstant,
} from "@/temples/officerCivilTime";
import type { OfficerDateField as DateValue } from "@/temples/officerForm";

function utcOffset(seconds: number) {
  const absolute = Math.abs(seconds),
    hours = Math.floor(absolute / 3600),
    minutes = Math.floor((absolute % 3600) / 60),
    remainder = absolute % 60;
  return `UTC${seconds >= 0 ? "+" : "−"}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}${remainder ? ":" + String(remainder).padStart(2, "0") : ""}`;
}

/** Edited local fields clear their old fold token; untouched stored instants remain exact. */
export function OfficerDateField({
  label,
  value,
  timeZone,
  nullable,
  disabled,
  onChange,
  choices,
  error,
}: {
  label: string;
  value: DateValue | null;
  timeZone: string;
  nullable?: string;
  disabled?: boolean;
  onChange(value: DateValue | null): void;
  choices?: readonly OfficerCivilChoice[];
  error?: string;
}) {
  const { t, locale } = useUiLanguage();
  const stored =
    value && "instant" in value
      ? officerCivilInputForInstant(Date.parse(value.instant), timeZone)
      : null;
  const civil =
    value && "civil" in value ? value.civil : stored?.ok ? stored.civil : "";
  const selected = value && "civil" in value ? (value.chosenInstant ?? "") : "";
  const edit = (next: string) => onChange({ civil: next, timeZone });
  return (
    <Stack spacing={1}>
      {nullable ? (
        <FormControlLabel
          control={
            <Checkbox
              disabled={disabled}
              checked={value === null}
              onChange={(_, checked) =>
                onChange(checked ? null : { civil: "", timeZone })
              }
            />
          }
          label={nullable}
        />
      ) : null}
      <TextField
        label={label}
        type="datetime-local"
        value={civil}
        disabled={disabled || value === null}
        onChange={(event) => edit(event.target.value)}
        error={!!error}
        helperText={
          error ||
          (value && "instant" in value && !stored?.ok
            ? t(
                /*i18n*/ "The stored date is retained. Edit it only to replace it.",
              )
            : undefined)
        }
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: { step: "0.001", dir: "ltr" },
        }}
      />
      {choices?.length ? (
        <>
          <FormHelperText>
            {t(
              /*i18n*/ "This local time occurs twice. Choose which occurrence you mean.",
            )}
          </FormHelperText>
          <RadioGroup
            aria-label={t(/*i18n*/ "Occurrence for {field}", { field: label })}
            value={selected}
            onChange={(_, chosenInstant) =>
              onChange({ civil, timeZone, chosenInstant })
            }
          >
            {choices.map((choice) => (
              <FormControlLabel
                key={choice.instant}
                value={choice.instant}
                control={<Radio disabled={disabled} />}
                label={
                  <bdi dir="ltr">
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "long",
                      timeZone: "UTC",
                    }).format(new Date(choice.instant))}{" "}
                    ({utcOffset(choice.offsetSeconds)})
                  </bdi>
                }
              />
            ))}
          </RadioGroup>
        </>
      ) : null}
    </Stack>
  );
}
