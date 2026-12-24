"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useId, useMemo } from "react";
import UiText from "../i18n/UiText";
import { exactJsonRecovery } from "./ritualRecoveryJson";
import type { RitualUpgradeLocalRecoveryV2 } from "./ritualUpgradeCoordinatorV2";
import { ritualUpgradeProjectionPreviewV2 } from "./ritualUpgradePreviewV2";

const messages = {
  v1Draft: /*i18n*/ "Old editor draft",
  v1Publication: /*i18n*/ "Old editor pending publication",
  v2Draft: /*i18n*/ "New editor draft",
  v2Publication: /*i18n*/ "New editor pending publication",
  download: /*i18n*/ "Download this complete local value",
  unexportable:
    /*i18n*/ "This value cannot be exported completely as JSON. It remains stored for a compatible recovery tool.",
  shortened:
    /*i18n*/ "This view is shortened. Downloads contain the complete source.",
};
export type RitualStoredRecoverySlotV2 = keyof RitualUpgradeLocalRecoveryV2;
export const ritualStoredRecoveryKeysV2 = Object.freeze([
  "v1Draft",
  "v1Publication",
  "v2Draft",
  "v2Publication",
] as const);

/** One presentational slot list for upgrade review and later read-only export.
 * The owner rereads and authorizes export; these render values confer no access. */
export function RitualStoredRecoverySlotsV2({
  local,
  preview = false,
  disabled = false,
  onDownload,
}: {
  local: RitualUpgradeLocalRecoveryV2;
  preview?: boolean;
  disabled?: boolean;
  onDownload(key: RitualStoredRecoverySlotV2): void;
}) {
  const headingPrefix = useId();
  const slots = useMemo(
    () =>
      ritualStoredRecoveryKeysV2.flatMap((key) => {
        const raw = local[key];
        if (raw === undefined) return [];
        const exact = exactJsonRecovery(raw);
        return [
          {
            key,
            exact,
            shown:
              exact && preview
                ? ritualUpgradeProjectionPreviewV2(JSON.stringify(raw))
                : null,
          },
        ];
      }),
    [local, preview],
  );
  return slots.map(({ key, exact, shown }) => {
    const heading = `${headingPrefix}-${key}`;
    return (
      <Box key={key}>
        <Typography variant="h6" id={heading}>
          <UiText message={messages[key]} />
        </Typography>
        {shown && (
          <>
            <Box
              component="pre"
              dir="ltr"
              sx={{ overflow: "auto", maxHeight: "15vh" }}
            >
              {shown.text}
            </Box>
            {shown.truncated && <UiText message={messages.shortened} />}
          </>
        )}
        {exact ? (
          <Button
            aria-describedby={heading}
            disabled={disabled}
            onClick={() => onDownload(key)}
          >
            <UiText message={messages.download} />
          </Button>
        ) : (
          <UiText message={messages.unexportable} />
        )}
      </Box>
    );
  });
}
