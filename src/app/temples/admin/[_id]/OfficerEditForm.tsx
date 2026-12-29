"use client";

import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { roles } from "@/doc/ritualBlocks/roles";
import { canonicalRole } from "@/doc/ritualRoles";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { createUuidV7 } from "@/lib/ids";
import { officerCivilInputForInstant } from "@/temples/officerCivilTime";
import { isOfficerTimeZone } from "@/temples/officerCommands";
import type {
  OfficerDateField as DateValue,
  OfficerFormOperation,
  OfficerFormResult,
} from "@/temples/officerForm";
import { isTempleOfficerKey } from "@/temples/officerKeys";
import type {
  OfficerAdminMember,
  OfficerAdminSnapshot,
} from "@/temples/officerRead";
import type { TempleOfficerTerm } from "@/temples/officerTerms";
import { OfficerDateField } from "./OfficerDateField";

/** Editing never changes an existing appointment's original member, term or office. */
export type OfficerEditTarget =
  | { kind: "newTerm"; suggestedName?: string }
  | { kind: "term"; id: string }
  | { kind: "newAppointment"; termId: string }
  | { kind: "appointment"; id: string }
  | {
      kind: "withdrawAppointment" | "voidTerm" | "voidAppointment";
      id: string;
    };
type TimeError = Extract<OfficerFormResult, { code: "INVALID_TIME" }>;
interface Props {
  target: OfficerEditTarget;
  snapshot: OfficerAdminSnapshot;
  disabled: boolean;
  timeError?: TimeError;
  datesEdited?(): void;
  submit(
    operations: readonly OfficerFormOperation[],
    note: string | null,
  ): void;
  cancel(): void;
}
const existingDate = (ms: number | null | undefined): DateValue | null =>
  ms == null ? null : { instant: new Date(ms).toISOString() };
const fieldError = (
  error: TimeError | undefined,
  field: "startsAt" | "endsAt",
) => (error?.field === field ? error : undefined);
function inZone(
  value: DateValue | null,
  timeZone: string,
  editStored = false,
): DateValue | null {
  if (value === null) return null;
  if ("instant" in value) {
    if (!editStored) return value;
    const input = officerCivilInputForInstant(
      Date.parse(value.instant),
      timeZone,
    );
    if (!input.ok) throw new Error("Unsupported edited date");
    return {
      civil: input.civil,
      timeZone,
      ...(input.chosenInstant ? { chosenInstant: input.chosenInstant } : {}),
    };
  }
  return value.timeZone === timeZone ? value : { civil: value.civil, timeZone };
}
/** Shared private labels: prefer retained motto, then authorized name, then an honest fallback. */
export function officerMemberLabel(
  member: OfficerAdminMember | undefined,
  t: (message: string) => string,
) {
  return (
    member?.motto ||
    member?.displayName ||
    t(
      member?.currentMember
        ? /*i18n*/ "Unnamed member"
        : /*i18n*/ "Former member",
    )
  );
}
export function officerOfficeLabel(key: string) {
  return Object.hasOwn(roles, key)
    ? roles[key].name
    : key.slice(0, 1).toUpperCase() + key.slice(1);
}
function DateFields({
  start,
  end,
  zone,
  disabled,
  timeError,
  setStart,
  setEnd,
  appointment = false,
}: {
  start: DateValue | null;
  end: DateValue | null;
  zone: string;
  disabled: boolean;
  timeError?: TimeError;
  setStart(value: DateValue | null): void;
  setEnd(value: DateValue | null): void;
  appointment?: boolean;
}) {
  const { t } = useUiLanguage();
  const errorText = (field: "startsAt" | "endsAt") =>
    fieldError(timeError, field)
      ? t(
          /*i18n*/ "Choose a valid local date and occurrence in the installation time zone.",
        )
      : undefined;
  return (
    <>
      <OfficerDateField
        label={t(/*i18n*/ "Starts")}
        value={start}
        timeZone={zone}
        disabled={disabled}
        nullable={
          appointment ? t(/*i18n*/ "Use installation start") : undefined
        }
        onChange={setStart}
        choices={fieldError(timeError, "startsAt")?.choices}
        error={errorText("startsAt")}
      />
      <OfficerDateField
        label={t(/*i18n*/ "Ends")}
        value={end}
        timeZone={zone}
        disabled={disabled}
        nullable={t(
          appointment
            ? /*i18n*/ "Use installation end"
            : /*i18n*/ "No scheduled end",
        )}
        onChange={setEnd}
        choices={fieldError(timeError, "endsAt")?.choices}
        error={errorText("endsAt")}
      />
    </>
  );
}
function TermForm({ term, ...props }: Props & { term?: TempleOfficerTerm }) {
  const { t } = useUiLanguage();
  const [label, setLabel] = useState(
    props.target.kind === "newTerm"
      ? (props.target.suggestedName ?? "")
      : (term?.label ?? ""),
  );
  const [zone, setZone] = useState(term?.timeZone ?? "");
  const [start, setStart] = useState<DateValue | null>(
    term ? existingDate(term.startsAtMs) : { civil: "", timeZone: "" },
  );
  const [end, setEnd] = useState<DateValue | null>(
    existingDate(term?.endsAtMs),
  );
  const [confirmedZone, setConfirmedZone] = useState(false);
  const [error, setError] = useState(false);
  const zoneChanged = !!term && zone !== term.timeZone;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setError(false);
        if (
          !start ||
          !isOfficerTimeZone(zone) ||
          (zoneChanged && !confirmedZone)
        ) {
          setError(true);
          return;
        }
        try {
          const startsAt = inZone(start, zone, zoneChanged)!;
          props.submit(
            [
              {
                kind: term ? "correctTerm" : "addTerm",
                id: term?.id ?? createUuidV7(),
                label,
                timeZone: zone,
                startsAt,
                endsAt: inZone(end, zone, zoneChanged),
              },
            ],
            null,
          );
        } catch {
          setError(true);
        }
      }}
    >
      <Stack spacing={2}>
        <Typography variant="h6">
          {t(term ? /*i18n*/ "Edit installation" : /*i18n*/ "Add installation")}
        </Typography>
        <TextField
          required
          label={t(/*i18n*/ "Installation name")}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          disabled={props.disabled}
          slotProps={{ htmlInput: { maxLength: 120 } }}
        />
        <TextField
          required
          label={t(/*i18n*/ "Time zone")}
          placeholder="Asia/Jerusalem"
          value={zone}
          onChange={(event) => {
            setZone(event.target.value);
            setConfirmedZone(false);
            props.datesEdited?.();
          }}
          disabled={props.disabled}
          error={zone !== "" && !isOfficerTimeZone(zone)}
          helperText={t(
            zone !== "" && !isOfficerTimeZone(zone)
              ? /*i18n*/ "This browser does not recognize this time zone. Check its name or use a newer browser."
              : /*i18n*/ "Use a named time zone, such as Asia/Jerusalem.",
          )}
          slotProps={{ htmlInput: { maxLength: 64, dir: "ltr" } }}
        />
        <DateFields
          start={start}
          end={end}
          zone={zone}
          disabled={props.disabled}
          timeError={props.timeError}
          setStart={(value) => {
            setStart(value);
            if (!value || !("chosenInstant" in value)) props.datesEdited?.();
          }}
          setEnd={(value) => {
            setEnd(value);
            if (!value || !("chosenInstant" in value)) props.datesEdited?.();
          }}
        />
        {zoneChanged ? (
          <FormControlLabel
            control={
              <Checkbox
                checked={confirmedZone}
                disabled={props.disabled}
                onChange={(_, checked) => setConfirmedZone(checked)}
              />
            }
            label={t(
              /*i18n*/ "I have checked these dates in the new time zone.",
            )}
          />
        ) : null}
        {error ? (
          <Alert severity="error">
            {t(/*i18n*/ "Check the dates and confirm the changed time zone.")}
          </Alert>
        ) : null}
        <FormButtons disabled={props.disabled} cancel={props.cancel} />
      </Stack>
    </form>
  );
}
function AppointmentForm(props: Props) {
  const { t, locale } = useUiLanguage();
  const target = props.target;
  const appointment =
    target.kind === "appointment"
      ? props.snapshot.history.appointments.find((row) => row.id === target.id)
      : undefined;
  const initialTerm =
    target.kind === "newAppointment"
      ? target.termId
      : (appointment?.termId ?? "");
  const [termId, setTermId] = useState(initialTerm);
  const [membershipId, setMembershipId] = useState(
    appointment?.membershipId ?? "",
  );
  const [office, setOffice] = useState(appointment?.office ?? "stolistes");
  const [start, setStart] = useState<DateValue | null>(
    existingDate(appointment?.startsAtMs),
  );
  const [end, setEnd] = useState<DateValue | null>(
    existingDate(appointment?.endsAtMs),
  );
  const term = props.snapshot.history.terms.find((row) => row.id === termId);
  const zone = term?.timeZone ?? "";
  const collator = new Intl.Collator(locale);
  const members = [...props.snapshot.members]
    .filter((row) => row.currentMember)
    .sort((a, b) =>
      collator.compare(officerMemberLabel(a, t), officerMemberLabel(b, t)),
    );
  const offices = [
    ...new Set([
      ...Object.keys(roles),
      ...props.snapshot.history.appointments.map((row) => row.office),
    ]),
  ].filter(isTempleOfficerKey);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!term) return;
        const enteredOffice = office.trim();
        const selectedOffice =
          offices.find(
            (key) =>
              officerOfficeLabel(key).toLowerCase() ===
              enteredOffice.toLowerCase(),
          ) ?? canonicalRole(enteredOffice);
        const bounds = {
          startsAt: inZone(start, zone),
          endsAt: inZone(end, zone),
        };
        props.submit(
          [
            appointment
              ? {
                  kind: "correctAppointment",
                  id: appointment.id,
                  termId,
                  timeZone: zone,
                  ...bounds,
                }
              : {
                  kind: "appoint",
                  id: createUuidV7(),
                  termId,
                  membershipId,
                  office: selectedOffice,
                  timeZone: zone,
                  ...bounds,
                },
          ],
          null,
        );
      }}
    >
      <Stack spacing={2}>
        <Typography variant="h6">
          {t(
            appointment
              ? /*i18n*/ "Edit appointment dates"
              : /*i18n*/ "Appoint officer",
          )}
        </Typography>
        <TextField
          select
          required
          label={t(/*i18n*/ "Installation")}
          value={termId}
          disabled={props.disabled || !!appointment}
          onChange={(event) => {
            setTermId(event.target.value);
            setStart(null);
            setEnd(null);
            props.datesEdited?.();
          }}
        >
          {props.snapshot.history.terms
            .filter((row) => row.voidedAtMs === undefined || row.id === termId)
            .map((row) => (
              <MenuItem value={row.id} key={row.id}>
                <bdi>{row.label}</bdi>
              </MenuItem>
            ))}
        </TextField>
        {appointment ? (
          <Typography>
            <bdi>
              {officerMemberLabel(
                props.snapshot.members.find(
                  (row) => row.membershipId === appointment.membershipId,
                ),
                t,
              )}
            </bdi>{" "}
            — <bdi>{officerOfficeLabel(office)}</bdi>
          </Typography>
        ) : (
          <>
            <TextField
              select
              required
              label={t(/*i18n*/ "Member")}
              value={membershipId}
              disabled={props.disabled}
              onChange={(event) => setMembershipId(event.target.value)}
            >
              {members.map((member) => (
                <MenuItem key={member.membershipId} value={member.membershipId}>
                  <bdi>{officerMemberLabel(member, t)}</bdi>
                </MenuItem>
              ))}
            </TextField>
            <Autocomplete
              freeSolo
              options={offices}
              value={office}
              disabled={props.disabled}
              getOptionLabel={officerOfficeLabel}
              onChange={(_, value) => setOffice(value ?? "")}
              onInputChange={(_, value, reason) => {
                if (reason === "input") setOffice(value);
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  required
                  label={t(/*i18n*/ "Office")}
                  helperText={t(
                    /*i18n*/ "Choose an office or enter its ritual role key.",
                  )}
                />
              )}
            />
          </>
        )}
        <Typography variant="body2">
          <bdi dir="ltr">{zone}</bdi>
        </Typography>
        <DateFields
          start={start}
          end={end}
          zone={zone}
          disabled={props.disabled}
          timeError={props.timeError}
          setStart={(value) => {
            setStart(value);
            if (!value || !("chosenInstant" in value)) props.datesEdited?.();
          }}
          setEnd={(value) => {
            setEnd(value);
            if (!value || !("chosenInstant" in value)) props.datesEdited?.();
          }}
          appointment
        />
        <FormButtons disabled={props.disabled || !term} cancel={props.cancel} />
      </Stack>
    </form>
  );
}
function FormButtons({
  disabled,
  cancel,
  label,
}: {
  disabled: boolean;
  cancel(): void;
  label?: string;
}) {
  const { t } = useUiLanguage();
  return (
    <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
      <Button type="submit" variant="contained" disabled={disabled}>
        {label ?? t(/*i18n*/ "Save officers")}
      </Button>
      <Button type="button" onClick={cancel} disabled={disabled}>
        {t(/*i18n*/ "Cancel")}
      </Button>
    </Stack>
  );
}
function CorrectionForm(props: Props) {
  const { t } = useUiLanguage();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const target = props.target;
  if (
    target.kind !== "voidTerm" &&
    target.kind !== "voidAppointment" &&
    target.kind !== "withdrawAppointment"
  )
    return null;
  const withdraw = target.kind === "withdrawAppointment";
  const appointment = props.snapshot.history.appointments.find(
    (row) => row.id === target.id,
  );
  const recordTerm = props.snapshot.history.terms.find(
    (row) => row.id === target.id || row.id === appointment?.termId,
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirmed) return;
        props.submit(
          [
            withdraw
              ? { kind: "withdrawAppointment", id: target.id }
              : { kind: target.kind, id: target.id, reason },
          ],
          null,
        );
      }}
    >
      <Stack spacing={2}>
        <Typography variant="h6">
          {t(
            withdraw
              ? /*i18n*/ "Withdraw future appointment"
              : /*i18n*/ "Void mistaken record",
          )}
        </Typography>
        <Typography>
          {t(
            withdraw
              ? /*i18n*/ "This cancels service that has not started. The appointment stays in history."
              : /*i18n*/ "Use a void to correct a mistaken record. It stays in the audit history. Voiding an installation also voids its appointments.",
          )}
        </Typography>
        <Typography>
          <bdi>{recordTerm?.label}</bdi>
          {appointment ? (
            <>
              {" "}
              — <bdi>{officerOfficeLabel(appointment.office)}</bdi> —{" "}
              <bdi>
                {officerMemberLabel(
                  props.snapshot.members.find(
                    (member) =>
                      member.membershipId === appointment.membershipId,
                  ),
                  t,
                )}
              </bdi>
            </>
          ) : null}
        </Typography>
        {!withdraw ? (
          <TextField
            required
            multiline
            label={t(/*i18n*/ "Reason for correction")}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={props.disabled}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        ) : null}
        <FormControlLabel
          control={
            <Checkbox
              checked={confirmed}
              onChange={(_, value) => setConfirmed(value)}
              disabled={props.disabled}
            />
          }
          label={t(/*i18n*/ "Confirm this correction")}
        />
        <FormButtons
          disabled={props.disabled || !confirmed}
          cancel={props.cancel}
          label={t(
            withdraw
              ? /*i18n*/ "Withdraw future appointment"
              : /*i18n*/ "Void mistaken record",
          )}
        />
      </Stack>
    </form>
  );
}
export function OfficerEditForm(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The form appears above the history. Bring it into view and move keyboard
    // focus to its first enabled field instead of leaving focus below it.
    container.current?.scrollIntoView?.({ block: "start" });
    container.current
      ?.querySelector<HTMLElement>(
        "input:not([disabled]),button:not([disabled])",
      )
      ?.focus({ preventScroll: true });
  }, []);
  const target = props.target;
  const term =
    target.kind === "term"
      ? props.snapshot.history.terms.find((row) => row.id === target.id)
      : undefined;
  return (
    <Paper
      ref={container}
      variant="outlined"
      sx={{
        p: 2,
        minInlineSize: 0,
        maxInlineSize: "36rem",
        scrollMarginBlockStart: "5rem",
      }}
    >
      {props.target.kind === "term" || props.target.kind === "newTerm" ? (
        <TermForm {...props} term={term} />
      ) : props.target.kind === "appointment" ||
        props.target.kind === "newAppointment" ? (
        <AppointmentForm {...props} />
      ) : (
        <CorrectionForm {...props} />
      )}
    </Paper>
  );
}
