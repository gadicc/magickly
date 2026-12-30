"use client";

import {
  Alert,
  Box,
  Button,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import type {
  CeremonyChoiceRow,
  CeremonyChooserView,
} from "../offline/ceremonyChooser";
import { formatCeremonyDate } from "./ceremonyDate";
import type {
  ParticipantReadingContext,
  ParticipantReadingPresentation,
} from "./ritualParticipantMemory";
import { ceremonyReadingSelectionKey } from "./ritualParticipantSourceActions";

/** No label is retained when a publication is selected. A source marker owns this display-only date. */
export interface SelectedCeremonyDate {
  readonly pinKey: string;
  readonly revision: number;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
}
/** Exact-source handlers and transient metadata, supplied only by the private reader host. */
export interface CeremonyContextControlsProps {
  isCurrent(): boolean;
  readonly chooser: CeremonyChooserView | null;
  readonly selectedDate: SelectedCeremonyDate | null;
  readonly actions: Readonly<{
    browse(): void;
    check(): void;
    adopt(): void;
    detach(): void;
    reapply(): void;
    discard(): void;
    returnToTemple(): void;
  }>;
}
/** Atomically checked Core presentation comes from the actual composer, including child-only renders. */
export default function CeremonyContextControls({
  reading,
  ceremony,
  ...props
}: CeremonyContextControlsProps & {
  reading: ParticipantReadingContext;
  ceremony: NonNullable<ParticipantReadingPresentation["ceremony"]>;
}) {
  const headingId = React.useId();
  if (!props.isCurrent()) return null;
  const selected = ceremony.selected;
  const date =
    selected &&
    props.selectedDate?.pinKey === ceremonyReadingSelectionKey(selected)
      ? props.selectedDate
      : null;
  const active = reading.source === "ceremony";
  const sharedValues = Object.values(reading.layers.ceremony ?? {}).some(
    (value) =>
      value !== null &&
      typeof value === "object" &&
      Object.keys(value).length > 0,
  );

  return (
    <Box
      component="section"
      aria-labelledby={headingId}
      sx={{
        mt: 2,
        minWidth: 0,
        overflowWrap: "anywhere",
        "@media (pointer: coarse)": { "& button": { minHeight: 44 } },
      }}
    >
      <Typography
        id={headingId}
        component="h3"
        variant="subtitle1"
        sx={{ fontWeight: 600 }}
      >
        <UiText message={/*i18n*/ "Ceremony defaults for this reading"} />
      </Typography>
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        <UiText
          message={
            /*i18n*/ "Choose a published ceremony that matches this ritual version. Browsing leaves your reading and unfinished settings unchanged."
          }
        />
      </Typography>
      <Typography variant="body2" sx={{ mt: 1, color: "text.secondary" }}>
        <UiText
          message={
            /*i18n*/ "The ceremony choice lasts for this visit. Switching to a different downloaded copy ends the choice."
          }
        />
      </Typography>
      {active ? (
        <>
          <Typography variant="body2" sx={{ mt: 1 }}>
            <UiText
              message={
                ceremony.active
                  ? sharedValues
                    ? /*i18n*/ "Ceremony defaults apply where you have not set your own."
                    : /*i18n*/ "This ceremony sets no participant defaults. Document defaults apply where you have not set your own."
                  : selected
                    ? /*i18n*/ "Ceremony defaults are not available. Document defaults apply where you have not set your own."
                    : /*i18n*/ "No ceremony is selected. This reading uses document defaults where you have not set your own."
              }
            />
          </Typography>
          {selected ? (
            <Box sx={{ my: 1 }}>
              {date ? (
                <CeremonyDate
                  instant={date.performanceInstantMs}
                  timeZone={date.timeZone}
                  revision={date.revision}
                />
              ) : (
                <Typography variant="body2">
                  <UiText
                    message={
                      /*i18n*/ "Ceremony version {revision} is selected for this reading."
                    }
                    values={{ revision: selected.pin.revision }}
                  />
                </Typography>
              )}
            </Box>
          ) : null}
          {reading.status === "withdrawn" ? (
            <Alert severity="warning">
              <UiText
                message={
                  /*i18n*/ "This ceremony's defaults were withdrawn. Choose another publication or use document defaults."
                }
              />
            </Alert>
          ) : null}
          {reading.status === "expired" ||
          reading.status === "clock-rollback" ? (
            <Alert severity="info">
              <UiText
                message={
                  /*i18n*/ "This reading's ceremony defaults have expired. Check for a fresh copy and choose it to continue."
                }
              />
            </Alert>
          ) : null}
          {reading.status === "terminal-capacity" ? (
            <Alert severity="info">
              <UiText
                message={
                  /*i18n*/ "Open this ritual again before choosing ceremony defaults."
                }
              />
            </Alert>
          ) : null}
          {reading.hasCandidate ? (
            <Alert severity="info" sx={{ my: 1 }}>
              <UiText
                message={
                  /*i18n*/ "A fresh copy of this ceremony's defaults is available. Using it pauses your own settings."
                }
              />
              <Button type="button" onClick={props.actions.adopt}>
                <UiText message={/*i18n*/ "Use fresh ceremony defaults"} />
              </Button>
            </Alert>
          ) : null}
          {reading.suspendedCount ? (
            <Alert severity="info" sx={{ my: 1 }}>
              <UiText
                message={
                  /*i18n*/ "Some of your settings are paused. This same set of paused settings is kept when you switch between temple and ceremony defaults."
                }
              />
              <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                <Button type="button" onClick={props.actions.reapply}>
                  <UiText message={/*i18n*/ "Reapply my settings"} />
                </Button>
                <Button type="button" onClick={props.actions.discard}>
                  <UiText message={/*i18n*/ "Discard my paused settings"} />
                </Button>
              </Stack>
            </Alert>
          ) : null}
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            {selected &&
            reading.status !== "withdrawn" &&
            reading.status !== "terminal-capacity" ? (
              <Button
                type="button"
                onClick={() => {
                  if (!reading.checking) props.actions.check();
                }}
                aria-disabled={reading.checking}
              >
                <UiText
                  message={
                    reading.checking
                      ? /*i18n*/ "Checking…"
                      : /*i18n*/ "Check ceremony defaults"
                  }
                />
              </Button>
            ) : null}
            {selected ? (
              <Button type="button" onClick={props.actions.detach}>
                <UiText message={/*i18n*/ "Stop using this ceremony"} />
              </Button>
            ) : null}
            <Button type="button" onClick={props.actions.returnToTemple}>
              <UiText message={/*i18n*/ "Return to temple defaults"} />
            </Button>
          </Stack>
          <Typography variant="body2" sx={{ mt: 1, color: "text.secondary" }}>
            <UiText
              message={
                /*i18n*/ "Returning to temple controls leaves temple defaults off until you choose or check a temple."
              }
            />
          </Typography>
        </>
      ) : null}
      <Button
        type="button"
        onClick={props.actions.browse}
        disabled={reading.status === "terminal-capacity"}
        sx={{ mt: 1 }}
      >
        <UiText message={/*i18n*/ "Choose a ceremony"} />
      </Button>
      {props.chooser ? <CeremonyPicker view={props.chooser} /> : null}
    </Box>
  );
}
function CeremonyDate({
  instant,
  timeZone,
  revision,
}: {
  instant: number;
  timeZone: string;
  revision: number;
}) {
  const { locale } = useUiLanguage(),
    date = formatCeremonyDate(instant, timeZone, locale);
  return (
    <>
      <Typography variant="body2">
        <UiText
          message={/*i18n*/ "Ceremony version {revision}: {date}"}
          values={{ revision, date: date.text ?? "—" }}
        />
      </Typography>
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        <bdi lang="" dir="auto">
          {timeZone}
        </bdi>
        {date.usedUtc ? (
          <>
            {" "}
            · <UiText message={/*i18n*/ "Time shown in UTC"} />
          </>
        ) : null}
      </Typography>
    </>
  );
}
function CeremonyPicker({ view }: { view: CeremonyChooserView }) {
  const { t } = useUiLanguage();
  return (
    <Box sx={{ mt: 1, minWidth: 0 }}>
      {view.status === "loading-temples" ? (
        <Typography role="status">
          <UiText message={/*i18n*/ "Loading your temples…"} />
        </Typography>
      ) : null}
      {view.temples.length ? (
        <TextField
          select
          fullWidth
          label={t(/*i18n*/ "Choose a temple for ceremony defaults")}
          value={view.templeId ?? ""}
          onChange={(event) => view.actions.chooseTemple(event.target.value)}
          sx={{ my: 1 }}
        >
          <MenuItem value="" disabled>
            {t(/*i18n*/ "Choose a temple")}
          </MenuItem>
          {view.temples.map((temple) => (
            <MenuItem
              key={temple.templeId}
              value={temple.templeId}
              sx={{
                whiteSpace: "normal",
                overflowWrap: "anywhere",
                "@media (pointer: coarse)": { minHeight: 44 },
              }}
            >
              <bdi lang="" dir="auto">
                {temple.name}
              </bdi>
            </MenuItem>
          ))}
        </TextField>
      ) : null}
      {view.status === "choose-temple" && !view.temples.length ? (
        <Typography>
          <UiText
            message={/*i18n*/ "Join a temple to browse published ceremonies."}
          />
        </Typography>
      ) : null}
      {view.status === "loading-ceremonies" || view.loadingMore ? (
        <Typography role="status">
          <UiText message={/*i18n*/ "Loading published ceremonies…"} />
        </Typography>
      ) : null}
      {view.status === "available" && !view.rows.length ? (
        <Typography>
          <UiText
            message={
              /*i18n*/ "No published ceremonies match this ritual version in this temple."
            }
          />
        </Typography>
      ) : null}
      {view.status === "denied" ? (
        <Alert severity="info">
          <UiText
            message={
              /*i18n*/ "Published ceremonies are unavailable for this temple and ritual version."
            }
          />
        </Alert>
      ) : null}
      {view.status === "authentication-required" ? (
        <Alert severity="info">
          <UiText
            message={
              /*i18n*/ "Check your sign-in to browse published ceremonies."
            }
          />
        </Alert>
      ) : null}
      {view.status === "temporarily-unavailable" ? (
        <Alert severity="info">
          <UiText
            message={
              /*i18n*/ "Published ceremonies could not be loaded. Connect and try again."
            }
          />
        </Alert>
      ) : null}
      {view.rows.length ? (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
          {view.rows.map((row) => (
            <CeremonyRow key={row.entry.ceremonyId} row={row} />
          ))}
        </Box>
      ) : null}
      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap", mt: 1 }}>
        {view.hasMore ? (
          <Button
            type="button"
            aria-disabled={view.loadingMore}
            onClick={view.actions.more}
          >
            <UiText message={/*i18n*/ "Load more ceremonies"} />
          </Button>
        ) : null}
        <Button type="button" onClick={view.actions.refresh}>
          <UiText message={/*i18n*/ "Refresh ceremony list"} />
        </Button>
        <Button type="button" onClick={view.actions.cancel}>
          <UiText message={/*i18n*/ "Close ceremony chooser"} />
        </Button>
      </Stack>
    </Box>
  );
}
function CeremonyRow({ row }: { row: CeremonyChoiceRow }) {
  const title = React.useId(),
    action = React.useId();
  return (
    <Box component="li" sx={{ py: 1, borderBottom: 1, borderColor: "divider" }}>
      <Typography id={title} component="h4" variant="body1">
        {row.entry.label === null ? (
          <UiText message={/*i18n*/ "Untitled ceremony"} />
        ) : (
          <bdi lang="" dir="auto">
            {row.entry.label}
          </bdi>
        )}
      </Typography>
      <CeremonyDate
        instant={row.entry.performanceInstantMs}
        timeZone={row.entry.timeZone}
        revision={row.entry.revision}
      />
      <Button
        id={action}
        aria-labelledby={`${action} ${title}`}
        type="button"
        onClick={row.choose}
      >
        <UiText message={/*i18n*/ "Use this ceremony"} />
      </Button>
    </Box>
  );
}
