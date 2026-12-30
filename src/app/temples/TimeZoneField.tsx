"use client";

import { Autocomplete, TextField } from "@mui/material";
import { createFilterOptions } from "@mui/material/Autocomplete";
import { useState } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";

import { isOfficerTimeZone } from "@/temples/officerCommands";

function namedZones() {
  // Some engines accept names (including UTC and aliases) they don't list.
  return [
    "UTC",
    ...(Intl.supportedValuesOf?.("timeZone") ?? []).filter(
      (zone) => zone !== "UTC",
    ),
  ];
}

const filterZones = createFilterOptions<string>({
  stringify: (zone) => zone + " " + zone.replaceAll("_", " "),
});

/** Suggest browser-known names while preserving the exact typed ID for date validation. */
export function TimeZoneField({
  value,
  onChange,
  disabled,
  required,
  helperText,
  name,
}: {
  value: string;
  onChange: (zone: string) => void;
  disabled: boolean;
  required?: boolean;
  helperText?: string;
  name?: string;
}) {
  const { t } = useUiLanguage();
  const [zones] = useState(namedZones);
  return (
    <Autocomplete
      freeSolo
      forcePopupIcon
      selectOnFocus
      options={zones}
      filterOptions={filterZones}
      value={value || null}
      inputValue={value}
      disabled={disabled}
      openText={t(/*i18n*/ "Open")}
      closeText={t(/*i18n*/ "Close")}
      clearText={t(/*i18n*/ "Clear")}
      onInputChange={(_, next, reason) => {
        if (
          reason === "input" ||
          reason === "selectOption" ||
          reason === "clear"
        )
          onChange(next);
      }}
      slotProps={{
        popper: { placement: "bottom-start" },
        listbox: {
          dir: "ltr",
          sx: {
            "& .MuiAutocomplete-option": {
              overflowWrap: "anywhere",
              minHeight: 32,
              "@media (pointer: coarse)": { minHeight: 44 },
            },
          },
        },
      }}
      sx={{
        "@media (pointer: coarse)": {
          "& .MuiAutocomplete-popupIndicator, & .MuiAutocomplete-clearIndicator":
            { minWidth: 44, minHeight: 44 },
          "& .MuiAutocomplete-inputRoot.MuiOutlinedInput-root": {
            paddingInlineEnd: value ? "100px" : "56px",
          },
        },
      }}
      renderInput={(params) => {
        // A search such as "new york" isn't an invalid choice while options are visible.
        const invalid =
          !!value &&
          !params.slotProps.htmlInput["aria-expanded"] &&
          !isOfficerTimeZone(value);
        return (
          <TextField
            {...params}
            name={name}
            label={t(/*i18n*/ "Time zone")}
            placeholder="Asia/Jerusalem"
            required={required}
            error={invalid}
            helperText={
              invalid
                ? t(
                    /*i18n*/ "This browser does not recognize this time zone. Check its name or use a newer browser.",
                  )
                : helperText
            }
            slotProps={{
              ...params.slotProps,
              htmlInput: {
                ...params.slotProps.htmlInput,
                dir: "ltr",
                maxLength: 64,
              },
            }}
          />
        );
      }}
    />
  );
}
