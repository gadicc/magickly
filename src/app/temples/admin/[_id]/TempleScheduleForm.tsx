"use client";

import { Button, Stack, TextField } from "@mui/material";
import { useState } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { isOfficerTimeZone } from "@/temples/officerCommands";
import type { Hemisphere } from "@/temples/sql";
import { setTempleScheduleAction } from "../../actions";
import { TimeZoneField } from "../../TimeZoneField";

export function TempleScheduleForm({
  actorId,
  templeId,
  hemisphere,
  timeZone,
}: {
  actorId: string;
  templeId: string;
  hemisphere: Hemisphere;
  timeZone: string | null;
}) {
  const { t } = useUiLanguage();
  const [zone, setZone] = useState(timeZone ?? "");
  return (
    <Stack
      component="form"
      action={setTempleScheduleAction}
      spacing={2}
      sx={{ pt: 1 }}
    >
      <input type="hidden" name="expectedActorId" value={actorId} />
      <input type="hidden" name="templeId" value={templeId} />
      <TimeZoneField
        name="timeZone"
        value={zone}
        disabled={false}
        onChange={setZone}
      />
      <TextField
        select
        name="hemisphere"
        label={t(/*i18n*/ "Hemisphere")}
        defaultValue={hemisphere}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="north">{t(/*i18n*/ "Northern Hemisphere")}</option>
        <option value="south">{t(/*i18n*/ "Southern Hemisphere")}</option>
      </TextField>
      <Button
        variant="outlined"
        type="submit"
        disabled={!!zone && !isOfficerTimeZone(zone)}
        sx={{ minHeight: 44, alignSelf: "start" }}
      >
        {t(/*i18n*/ "Save defaults")}
      </Button>
    </Stack>
  );
}
