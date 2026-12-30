"use client";

import { ExpandMore } from "@mui/icons-material";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { createUuidV7 } from "@/lib/ids";
import {
  type InstallationNaming,
  suggestInstallationName,
} from "@/temples/installationName";
import {
  isOfficerTimeZone,
  type OfficerBatchRequest,
} from "@/temples/officerCommands";
import type {
  OfficerFormOperation,
  OfficerFormResult,
} from "@/temples/officerForm";
import type {
  OfficerAdminSnapshot,
  OfficerReadResult,
} from "@/temples/officerRead";
import { officerSaveDisposition } from "@/temples/officerSaveOutcome";
import {
  OfficerEditForm,
  type OfficerEditTarget,
  officerMemberLabel,
  officerOfficeLabel,
} from "./OfficerEditForm";
import {
  prepareOfficerAction,
  publishOfficerAction,
  refreshOfficersAction,
} from "./officerActions";

type Pending = {
  wire: string;
  request: OfficerBatchRequest;
  conflict: boolean;
};
type TimeError = Extract<OfficerFormResult, { code: "INVALID_TIME" }>;
const serverActions = {
  prepare: prepareOfficerAction,
  publish: publishOfficerAction,
  refresh: refreshOfficersAction,
};
interface Props {
  /** Trusted caller ports; default to the three independently authorized server actions. */
  actions?: typeof serverActions;
  actorId: string;
  templeId: string;
  initial: OfficerReadResult;
  naming: InstallationNaming;
  defaultTimeZone?: string | null;
}
const touchTargets = {
  "@media (pointer: coarse)": {
    "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
  },
};

/** Scope changes unmount every draft/response owner; no history or pending command is cached offline. */
export function OfficerAdministration(props: Props) {
  return <OfficerPanel key={`${props.actorId}:${props.templeId}`} {...props} />;
}
function OfficerPanel({
  actorId,
  templeId,
  initial,
  naming,
  defaultTimeZone,
  actions = serverActions,
}: Props) {
  const { t, locale } = useUiLanguage();
  const session = useSession();
  const permitted = !session.isPending && session.data?.user.id === actorId;
  const [snapshot, setSnapshot] = useState<OfficerAdminSnapshot | null>(
    initial.ok ? initial.snapshot : null,
  );
  const [target, setTarget] = useState<OfficerEditTarget | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const minimumRevision = useRef(initial.ok ? initial.snapshot.revision : 0);
  const [retiredPending, setRetiredPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [stale, setStale] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(
    initial.ok
      ? null
      : t(/*i18n*/ "Officer history is unavailable. Try refreshing it."),
  );
  const [saved, setSaved] = useState(false);
  const [timeError, setTimeError] = useState<TimeError>();
  const [discard, setDiscard] = useState(false);
  const epoch = useRef(0);
  const editOrigin = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (!target && editOrigin.current?.isConnected) editOrigin.current.focus();
  }, [target]);
  const [, startTransition] = useTransition();
  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    if (!session.isPending && session.data?.user.id !== actorId) {
      if (pendingRef.current) setRetiredPending(true);
      pendingRef.current = null;
      setPending(null);
      setSnapshot(null);
      setTarget(null);
    }
    return () => {
      epoch.current++;
    };
  }, [actorId, session.isPending, session.data?.user.id]);
  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);
  const owns = (generation: number) => epoch.current === generation;
  const clearPending = () => {
    pendingRef.current = null;
    setPending(null);
  };
  function refuseMessage(code: string) {
    switch (code) {
      case "REVISION_CHANGED":
        return t(
          /*i18n*/ "Officer history changed. Discard these edits and refresh before saving again.",
        );
      case "REVISION_EXHAUSTED":
        return t(/*i18n*/ "Officer history cannot be updated at present.");
      case "CONFLICTING_OPERATIONS":
        return t(
          /*i18n*/ "These installations or appointments overlap. Review their dates.",
        );
      case "INVALID_CHANGE":
        return t(
          /*i18n*/ "This change is not valid for the recorded service. Review its dates and history.",
        );
      case "TARGET_EXISTS":
      case "TARGET_NOT_FOUND":
        return t(
          /*i18n*/ "The selected installation, appointment or membership has changed. Refresh the history.",
        );
      default:
        return t(
          /*i18n*/ "Check the officer details and dates before trying again.",
        );
    }
  }
  async function refresh(generation: number, afterRevision?: number) {
    let result: Awaited<ReturnType<typeof refreshOfficersAction>>;
    try {
      result = await actions.refresh(templeId, actorId);
    } catch {
      result = { ok: false, code: "UNAVAILABLE" };
    }
    if (!owns(generation)) return;
    if (
      result.ok &&
      result.snapshot.templeId === templeId &&
      result.snapshot.revision >=
        Math.max(minimumRevision.current, afterRevision ?? 0)
    ) {
      minimumRevision.current = result.snapshot.revision;
      setRetiredPending(false);
      setSnapshot(result.snapshot);
      setStale(false);
      setFeedback(
        afterRevision === undefined
          ? null
          : t(/*i18n*/ "Officer changes saved."),
      );
    } else {
      if (
        !result.ok &&
        ["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(
          result.code,
        )
      )
        setSnapshot(null);
      setStale(true);
      setFeedback(
        afterRevision === undefined
          ? t(/*i18n*/ "Officer history is unavailable. Try refreshing it.")
          : t(
              /*i18n*/ "The changes were saved, but the refreshed history is unavailable. Refresh before making another change.",
            ),
      );
    }
  }
  async function publish(frozen: Pending, generation: number) {
    let result: Awaited<ReturnType<typeof publishOfficerAction>>;
    try {
      result = await actions.publish(JSON.parse(frozen.wire));
    } catch {
      result = { ok: false, code: "UNAVAILABLE" };
    }
    if (!owns(generation) || pendingRef.current !== frozen) return;
    const disposition = officerSaveDisposition(result);
    if (disposition === "saved" && result.ok) {
      if (result.templeId !== templeId) {
        setFeedback(
          t(
            /*i18n*/ "The save could not be confirmed. Retry the same request to check whether it was saved.",
          ),
        );
        return;
      }
      minimumRevision.current = Math.max(
        minimumRevision.current,
        result.afterRevision,
      );
      clearPending();
      setTarget(null);
      setSaved(true);
      setStale(true);
      await refresh(generation, result.afterRevision);
      if (owns(generation)) heading.current?.focus();
    } else if (!result.ok && disposition === "refused") {
      clearPending();
      setFeedback(refuseMessage(result.code));
      if (
        result.code === "REVISION_CHANGED" ||
        result.code === "TARGET_NOT_FOUND" ||
        result.code === "TARGET_EXISTS"
      )
        setStale(true);
    } else {
      const conflict = disposition === "conflict";
      if (conflict) {
        const blocked = { ...frozen, conflict: true };
        pendingRef.current = blocked;
        setPending(blocked);
      }
      if (
        !result.ok &&
        ["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(
          result.code,
        )
      ) {
        setSnapshot(null);
        setTarget(null);
      }
      setFeedback(
        conflict
          ? t(
              /*i18n*/ "This request cannot be retried safely. Discard it and refresh the history.",
            )
          : t(
              /*i18n*/ "The save could not be confirmed. Retry the same request to check whether it was saved.",
            ),
      );
    }
  }
  function run(work: (generation: number) => Promise<void>) {
    if (!permitted || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const generation = epoch.current;
    startTransition(async () => {
      try {
        await work(generation);
      } finally {
        if (owns(generation)) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    });
  }
  function edit(next: OfficerEditTarget) {
    editOrigin.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setFeedback(null);
    setSaved(false);
    setTimeError(undefined);
    setTarget(next);
  }
  function submit(
    operations: readonly OfficerFormOperation[],
    note: string | null,
  ) {
    if (!snapshot || pendingRef.current || stale) return;
    const draft = {
      version: 1 as const,
      operationId: createUuidV7(),
      expectedActorId: actorId,
      templeId: snapshot.templeId,
      expectedRevision: snapshot.revision,
      note,
      operations,
    };
    run(async (generation) => {
      setFeedback(null);
      setTimeError(undefined);
      setSaved(false);
      let prepared: Awaited<ReturnType<typeof prepareOfficerAction>>;
      try {
        prepared = await actions.prepare(draft);
      } catch {
        prepared = { ok: false, code: "UNAVAILABLE" };
      }
      if (!owns(generation)) return;
      if (!prepared.ok) {
        if (["NOT_AUTHENTICATED", "ACCOUNT_CHANGED"].includes(prepared.code)) {
          setSnapshot(null);
          setTarget(null);
          setStale(true);
        }
        if (prepared.code === "INVALID_TIME") setTimeError(prepared);
        setFeedback(
          prepared.code === "INVALID_TIME"
            ? t(
                /*i18n*/ "Review the highlighted date and choose its occurrence if needed.",
              )
            : t(
                /*i18n*/ "The changes could not be prepared. Check the details and your sign-in, then try again.",
              ),
        );
        return;
      }
      const request = prepared.request;
      if (
        request.operationId !== draft.operationId ||
        request.expectedActorId !== actorId ||
        request.templeId !== draft.templeId ||
        request.expectedRevision !== draft.expectedRevision
      )
        return;
      // The serialized canonical request is frozen before starting publication.
      // Retry decodes these exact bytes; no IDs/dates/revisions are reconstructed.
      const frozen = {
        request,
        wire: JSON.stringify(request),
        conflict: false,
      };
      pendingRef.current = frozen;
      setPending(frozen);
      await publish(frozen, generation);
    });
  }
  if (session.isPending)
    return <Typography>{t(/*i18n*/ "Checking sign-in…")}</Typography>;
  if (!permitted)
    return (
      <Alert severity="info">
        {t(/*i18n*/ "Sign in with the original account to manage officers.")}
        {retiredPending ? (
          <Typography>
            {t(
              /*i18n*/ "An earlier save may have completed. Refresh its history after signing in again.",
            )}
          </Typography>
        ) : null}
      </Alert>
    );
  // A server-supported zone may be absent from an older browser's timezone data.
  // Keep other terms usable and never let display conversion take down this page.
  const supportedTerms = new Set(
    snapshot?.history.terms
      .filter((term) => isOfficerTimeZone(term.timeZone))
      .map((term) => term.id),
  );
  const presentationValid =
    !snapshot || supportedTerms.size === snapshot.history.terms.length;
  const currentIds = new Set(snapshot?.current.map((row) => row.appointmentId));
  const date = (ms: number, zone: string) => {
    try {
      return new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: zone,
        timeZoneName: "shortOffset",
      }).format(new Date(ms));
    } catch {
      return `${new Date(ms).toISOString()} (${zone})`;
    }
  };
  const collator = new Intl.Collator(locale);
  const disabled = busy || !!pending || stale;
  return (
    <Stack
      spacing={2}
      sx={{ mt: 4, minInlineSize: 0, ...touchTargets }}
      component="section"
      aria-label={t(/*i18n*/ "Temple officers")}
    >
      <Typography ref={heading} component="h2" tabIndex={-1} variant="h6">
        {t(/*i18n*/ "Officers and installations")}
      </Typography>
      <Typography sx={{ maxInlineSize: "32rem" }}>
        {t(
          /*i18n*/ "An installation is a term of office. You can change the suggested name. Enter the actual dates, then appoint members for all or part of the term. Appointments do not grant ritual access.",
        )}
      </Typography>
      {retiredPending ? (
        <Alert severity="info">
          {t(
            /*i18n*/ "An earlier save may have completed. Refresh its history after signing in again.",
          )}
        </Alert>
      ) : null}
      {!presentationValid ? (
        <Alert severity="warning">
          {t(
            /*i18n*/ "This browser cannot display all officer history. Refresh or use a newer browser before editing it.",
          )}
        </Alert>
      ) : null}
      {feedback ? (
        <Alert
          severity={pending ? "warning" : saved ? "success" : "info"}
          role="status"
        >
          {feedback}
        </Alert>
      ) : null}
      {pending ? (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1}>
            <Typography>
              {t(
                /*i18n*/ "Keep this page open until the save is confirmed. Leaving the page discards its local retry request.",
              )}
            </Typography>
            <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
              {!pending.conflict ? (
                <Button
                  variant="contained"
                  disabled={busy}
                  onClick={() =>
                    run((generation) =>
                      publish(pendingRef.current!, generation),
                    )
                  }
                >
                  {t(/*i18n*/ "Retry same request")}
                </Button>
              ) : null}
              <Button disabled={busy} onClick={() => setDiscard(true)}>
                {t(/*i18n*/ "Discard request and refresh")}
              </Button>
            </Stack>
          </Stack>
        </Paper>
      ) : (
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
          <Button
            disabled={disabled || !snapshot || !!target}
            variant="outlined"
            onClick={() => {
              setFeedback(null);
              setTimeError(undefined);
              edit({
                kind: "newTerm",
                defaultTimeZone,
                suggestedName: snapshot
                  ? suggestInstallationName(snapshot, naming)
                  : "",
              });
            }}
          >
            {t(/*i18n*/ "Add installation")}
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              target
                ? setDiscard(true)
                : run(async (generation) => {
                    setSaved(false);
                    await refresh(generation);
                  })
            }
          >
            {t(/*i18n*/ "Refresh officer history")}
          </Button>
        </Stack>
      )}
      {target && snapshot ? (
        <OfficerEditForm
          key={JSON.stringify(target)}
          target={target}
          snapshot={snapshot}
          disabled={disabled}
          timeError={timeError}
          datesEdited={() => {
            setTimeError(undefined);
            setFeedback(null);
          }}
          submit={submit}
          cancel={() => {
            setTarget(null);
            setTimeError(undefined);
          }}
        />
      ) : null}
      {snapshot ? (
        <Box>
          {!snapshot.history.terms.length ? (
            <Typography>
              {t(/*i18n*/ "No installations have been recorded yet.")}
            </Typography>
          ) : null}
          {[...snapshot.history.terms]
            .sort(
              (a, b) => b.startsAtMs - a.startsAtMs || a.id.localeCompare(b.id),
            )
            .map((term) => {
              const voided = term.voidedAtMs !== undefined;
              const canEditDates = supportedTerms.has(term.id);
              const status = voided
                ? t(/*i18n*/ "Voided")
                : term.startsAtMs > snapshot.serverTimeMs
                  ? t(/*i18n*/ "Upcoming")
                  : term.endsAtMs !== null &&
                      term.endsAtMs <= snapshot.serverTimeMs
                    ? t(/*i18n*/ "Ended")
                    : t(/*i18n*/ "Current");
              const appointments = snapshot.history.appointments
                .filter((row) => row.termId === term.id)
                .sort(
                  (a, b) =>
                    collator.compare(
                      officerOfficeLabel(a.office),
                      officerOfficeLabel(b.office),
                    ) ||
                    (a.startsAtMs ?? term.startsAtMs) -
                      (b.startsAtMs ?? term.startsAtMs) ||
                    a.id.localeCompare(b.id),
                );
              return (
                <Accordion
                  key={term.id}
                  defaultExpanded={
                    !voided &&
                    (term.endsAtMs === null ||
                      term.endsAtMs > snapshot.serverTimeMs)
                  }
                  disableGutters
                >
                  <AccordionSummary
                    id={`officer-term-${term.id}`}
                    aria-controls={`officer-term-details-${term.id}`}
                    expandIcon={<ExpandMore />}
                  >
                    <Stack sx={{ minInlineSize: 0, gap: 1 }}>
                      <Typography sx={{ overflowWrap: "anywhere" }}>
                        <bdi>{term.label}</bdi>
                      </Typography>
                      <Chip
                        label={status}
                        size="small"
                        sx={{ alignSelf: "flex-start" }}
                      />
                    </Stack>
                  </AccordionSummary>
                  <AccordionDetails>
                    <Stack spacing={2}>
                      <Typography>
                        <bdi>{date(term.startsAtMs, term.timeZone)}</bdi> —{" "}
                        <bdi>
                          {term.endsAtMs === null
                            ? t(/*i18n*/ "No scheduled end")
                            : date(term.endsAtMs, term.timeZone)}
                        </bdi>{" "}
                        · <bdi dir="ltr">{term.timeZone}</bdi>
                      </Typography>
                      {!canEditDates ? (
                        <Alert severity="warning">
                          {t(
                            /*i18n*/ "This browser does not support this time zone. Dates are shown in UTC; use a newer browser to edit this installation.",
                          )}
                        </Alert>
                      ) : null}
                      {voided ? (
                        <Typography>
                          <bdi>{term.voidReason}</bdi>
                        </Typography>
                      ) : (
                        <Stack
                          direction="row"
                          sx={{ flexWrap: "wrap", gap: 1 }}
                        >
                          <Button
                            disabled={disabled || !!target || !canEditDates}
                            onClick={() =>
                              edit({
                                kind: "newAppointment",
                                termId: term.id,
                              })
                            }
                          >
                            {t(/*i18n*/ "Appoint officer")}
                          </Button>
                          <Button
                            disabled={disabled || !!target || !canEditDates}
                            onClick={() => edit({ kind: "term", id: term.id })}
                          >
                            {t(/*i18n*/ "Edit installation")}
                          </Button>
                          <Button
                            disabled={disabled || !!target}
                            onClick={() =>
                              edit({ kind: "voidTerm", id: term.id })
                            }
                          >
                            {t(/*i18n*/ "Void mistaken record")}
                          </Button>
                        </Stack>
                      )}
                      {!appointments.length ? (
                        <Typography>
                          {t(/*i18n*/ "No officers appointed.")}
                        </Typography>
                      ) : null}
                      {appointments.map((appointment) => {
                        const member = snapshot.members.find(
                          (row) =>
                            row.membershipId === appointment.membershipId,
                        );
                        const appVoided = appointment.voidedAtMs !== undefined;
                        const cancelled =
                          appointment.cancelledAtMs !== undefined;
                        // Service intervals were validated on the server. The UI needs
                        // only the displayed period and its inherited term bounds.
                        const service =
                          appVoided ||
                          cancelled ||
                          term.voidedAtMs !== undefined
                            ? null
                            : {
                                startsAtMs:
                                  appointment.startsAtMs ?? term.startsAtMs,
                                endsAtMs: appointment.endsAtMs ?? term.endsAtMs,
                              };
                        const upcoming =
                          !!service &&
                          service.startsAtMs > snapshot.serverTimeMs &&
                          member?.currentMember;
                        const appStatus = appVoided
                          ? t(/*i18n*/ "Voided")
                          : cancelled
                            ? t(/*i18n*/ "Withdrawn")
                            : currentIds.has(appointment.id)
                              ? t(/*i18n*/ "Serving")
                              : upcoming
                                ? t(/*i18n*/ "Upcoming")
                                : t(/*i18n*/ "Ended");
                        return (
                          <Paper
                            variant="outlined"
                            key={appointment.id}
                            sx={{ p: 2, minInlineSize: 0 }}
                          >
                            <Stack spacing={1}>
                              <Typography sx={{ overflowWrap: "anywhere" }}>
                                <bdi>
                                  {officerOfficeLabel(appointment.office)}
                                </bdi>{" "}
                                — <bdi>{officerMemberLabel(member, t)}</bdi>
                              </Typography>
                              <Typography variant="body2">
                                {appStatus}
                              </Typography>
                              {service ? (
                                <Typography variant="body2">
                                  <bdi>
                                    {date(service.startsAtMs, term.timeZone)}
                                  </bdi>{" "}
                                  —{" "}
                                  <bdi>
                                    {service.endsAtMs === null
                                      ? t(/*i18n*/ "No scheduled end")
                                      : date(service.endsAtMs, term.timeZone)}
                                  </bdi>
                                </Typography>
                              ) : null}
                              {appVoided ? (
                                <Typography>
                                  <bdi>{appointment.voidReason}</bdi>
                                </Typography>
                              ) : !voided ? (
                                <Stack
                                  direction="row"
                                  sx={{ flexWrap: "wrap", gap: 1 }}
                                >
                                  {!cancelled ? (
                                    <>
                                      {" "}
                                      <Button
                                        disabled={
                                          disabled || !!target || !canEditDates
                                        }
                                        onClick={() =>
                                          edit({
                                            kind: "appointment",
                                            id: appointment.id,
                                          })
                                        }
                                      >
                                        {t(/*i18n*/ "Edit appointment dates")}
                                      </Button>
                                    </>
                                  ) : null}
                                  {upcoming ? (
                                    <Button
                                      disabled={disabled || !!target}
                                      onClick={() =>
                                        edit({
                                          kind: "withdrawAppointment",
                                          id: appointment.id,
                                        })
                                      }
                                    >
                                      {t(
                                        /*i18n*/ "Withdraw future appointment",
                                      )}
                                    </Button>
                                  ) : null}
                                  <Button
                                    disabled={disabled || !!target}
                                    onClick={() =>
                                      edit({
                                        kind: "voidAppointment",
                                        id: appointment.id,
                                      })
                                    }
                                  >
                                    {t(/*i18n*/ "Void mistaken record")}
                                  </Button>
                                </Stack>
                              ) : null}
                            </Stack>
                          </Paper>
                        );
                      })}
                    </Stack>
                  </AccordionDetails>
                </Accordion>
              );
            })}
        </Box>
      ) : null}
      <Dialog
        open={discard}
        onClose={() => !busy && setDiscard(false)}
        sx={touchTargets}
      >
        <DialogTitle>
          {t(
            pending
              ? /*i18n*/ "Discard unconfirmed request and refresh?"
              : /*i18n*/ "Discard local edits and refresh?",
          )}
        </DialogTitle>
        <DialogContent>
          {t(
            pending
              ? /*i18n*/ "An earlier save may already have completed. Discarding this request does not undo it. Review the refreshed history before making another change."
              : /*i18n*/ "These unsaved edits will be discarded.",
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setDiscard(false)}>
            {t(/*i18n*/ "Cancel")}
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              run(async (generation) => {
                clearPending();
                setTarget(null);
                setTimeError(undefined);
                setDiscard(false);
                setSaved(false);
                await refresh(generation);
              })
            }
          >
            {t(/*i18n*/ "Discard and refresh")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
