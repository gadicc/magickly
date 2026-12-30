"use client";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { createUuidV7 } from "@/lib/ids";
import {
  readCeremonyCreateProbe,
  readCeremonyCreateReply,
  readCeremonyPrepareReply,
} from "@/temples/ceremonyAdminClient";
import {
  type CreateCeremony,
  type PrepareCeremonyCreate,
  parseCreateCeremony,
} from "@/temples/ceremonyCommands";
import { resolveOfficerCivilTime } from "@/temples/officerCivilTime";
import type { OfficerDateField as DateValue } from "@/temples/officerForm";
import { OfficerDateField } from "./admin/[_id]/OfficerDateField";
import {
  createCeremonyAction,
  prepareCeremonyCreateAction,
  readCeremonyPrivacyAction,
} from "./ceremonyAdminActions";
import {
  ceremonyAccessLost,
  ceremonyTouchTargets,
} from "./ceremonyPresentation";
import { TimeZoneField } from "./TimeZoneField";

const serverActions = {
  prepare: prepareCeremonyCreateAction,
  create: createCeremonyAction,
  privacy: readCeremonyPrivacyAction,
};
interface Props {
  readonly scope: PrepareCeremonyCreate;
  readonly initial: unknown;
  readonly actions?: typeof serverActions;
}
/** One ceremony ID per fixed ritual intent; preparation, edits and retries never mint another. */
export function CeremonyCreateForm(props: Props) {
  return (
    <CreateForm
      key={`${props.scope.expectedActorId}:${props.scope.templeId}:${props.scope.ritualId}`}
      {...props}
    />
  );
}
function CreateForm({ scope, initial, actions = serverActions }: Props) {
  const { t } = useUiLanguage(),
    session = useSession();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const parsed = readCeremonyPrepareReply(initial, scope);
  const [preparation, setPreparation] = useState(
    parsed?.ok ? parsed.current : null,
  );
  const [ceremonyId, setCeremonyId] = useState<string | null>(createUuidV7);
  // A changed ritual can require preparation again without starting a new draft.
  const needsDefault = useRef(!parsed?.ok);
  const [timeZone, setTimeZone] = useState(
      parsed?.ok ? parsed.defaultTimeZone : "UTC",
    ),
    [date, setDate] = useState<DateValue | null>({
      civil: "",
      timeZone,
    });
  const resolved =
    date && "civil" in date ? resolveOfficerCivilTime(date) : null;
  const [dateError, setDateError] = useState(false);
  const [pending, setPending] = useState<CreateCeremony | null>(null),
    pendingRef = useRef<CreateCeremony | null>(null),
    mayExistRef = useRef(false);
  const [mayExist, setMayExist] = useState(false),
    [discard, setDiscard] = useState(false),
    discardId = useId();
  const [existing, setExisting] = useState<string | null>(null),
    [notice, setNotice] = useState<"created" | "existing" | "changed" | null>(
      null,
    );
  const [feedback, setFeedback] = useState<string | null>(
    parsed?.ok ? null : (parsed?.code ?? "UNAVAILABLE"),
  );
  const [busy, setBusy] = useState(false),
    busyRef = useRef(false),
    epoch = useRef(0),
    [, startTransition] = useTransition();
  const alert = useRef<HTMLDivElement>(null);
  function clearPending() {
    pendingRef.current = null;
    setPending(null);
  }
  function resolveUncertainty() {
    mayExistRef.current = false;
    setMayExist(false);
  }
  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    setDiscard(false);
    if (session.isPending && pendingRef.current) {
      mayExistRef.current = true;
      setMayExist(true);
      setFeedback("UNKNOWN");
    }
    if (!session.isPending && session.data?.user.id !== scope.expectedActorId) {
      if (pendingRef.current) setNotice("changed");
      pendingRef.current = null;
      setPending(null);
      mayExistRef.current = false;
      setMayExist(false);
      setDiscard(false);
      setExisting(null);
      setPreparation(null);
      setCeremonyId(null);
      setDate({ civil: "", timeZone: "UTC" });
      setTimeZone("UTC");
      setFeedback("ACCOUNT_CHANGED");
    }
    return () => {
      epoch.current++;
    };
  }, [scope.expectedActorId, session.isPending, session.data?.user.id]);
  useEffect(() => {
    if (feedback) alert.current?.focus();
  }, [feedback]);
  useEffect(() => {
    if (!pending && !mayExist) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending, mayExist]);
  function refuse(code: string) {
    if (ceremonyAccessLost(code)) {
      if (pendingRef.current) setNotice("changed");
      clearPending();
      setExisting(null);
      setPreparation(null);
    }
    setFeedback(code);
  }
  async function prepare() {
    if (!permitted || busyRef.current || pendingRef.current || existing) return;
    busyRef.current = true;
    setBusy(true);
    const generation = epoch.current;
    try {
      const result = readCeremonyPrepareReply(
        await actions.prepare(scope),
        scope,
      );
      if (generation !== epoch.current) return;
      if (!result || !result.ok) {
        refuse(result?.code ?? "UNAVAILABLE");
        return;
      }
      if (needsDefault.current) {
        needsDefault.current = false;
        setTimeZone(result.defaultTimeZone);
        setDate({ civil: "", timeZone: result.defaultTimeZone });
      }
      setPreparation(result.current);
      setFeedback(null);
    } catch {
      if (generation === epoch.current) setFeedback("UNAVAILABLE");
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  async function probe(
    request: CreateCeremony,
    generation: number,
  ): Promise<"found" | "missing" | "unresolved" | "denied" | "conflict"> {
    try {
      const result = readCeremonyCreateProbe(
        await actions.privacy({
          version: 1,
          expectedActorId: scope.expectedActorId,
          ceremonyId: request.ceremonyId,
          afterRevision: 0,
        }),
        request,
      );
      if (generation !== epoch.current) return "unresolved";
      if (!result) return "unresolved";
      if (!result.ok) {
        if (result.code === "NOT_FOUND") return "missing";
        if (ceremonyAccessLost(result.code)) {
          refuse(result.code);
          return "denied";
        }
        return "unresolved";
      }
      if (!result.matching) {
        clearPending();
        setFeedback("OPERATION_CONFLICT");
        return "conflict";
      }
      setExisting(request.ceremonyId);
      clearPending();
      resolveUncertainty();
      setFeedback(null);
      setNotice("existing");
      return "found";
    } catch {
      return "unresolved";
    }
  }
  async function create(request: CreateCeremony) {
    if (!permitted || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    setFeedback(null);
    const generation = epoch.current;
    try {
      let result;
      try {
        result = readCeremonyCreateReply(
          await actions.create(request),
          request,
        );
      } catch {
        result = null;
      }
      if (generation !== epoch.current) return;
      if (!result || (!result.ok && result.code === "UNAVAILABLE")) {
        mayExistRef.current = true;
        setMayExist(true);
        setFeedback("UNKNOWN");
        return;
      }
      if (result.ok) {
        setExisting(request.ceremonyId);
        clearPending();
        resolveUncertainty();
        setNotice(result.replayed ? "existing" : "created");
        return;
      }
      if (ceremonyAccessLost(result.code)) {
        refuse(result.code);
        return;
      }
      if (result.code === "OPERATION_CONFLICT" || mayExistRef.current) {
        const probed = await probe(request, generation);
        if (
          generation !== epoch.current ||
          probed === "found" ||
          probed === "denied" ||
          probed === "conflict"
        )
          return;
        if (probed === "unresolved") {
          mayExistRef.current = true;
          setMayExist(true);
          setFeedback("UNKNOWN");
          return;
        }
        // Missing privacy metadata does not prove that a lost request cannot commit.
        // Release this request for edits, retaining the intent ID and sticky warning.
      }
      clearPending();
      if (result.code === "CONTENT_CHANGED") setPreparation(null);
      setFeedback(result.code);
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  function submit() {
    if (
      !permitted ||
      busyRef.current ||
      pendingRef.current ||
      existing ||
      !ceremonyId ||
      preparation?.kind !== "ready"
    )
      return;
    if (!resolved?.ok) {
      setDateError(true);
      return;
    }
    const request = parseCreateCeremony({
      ...scope,
      ceremonyId,
      expectedContentSha256: preparation.contentSha256,
      performanceInstantMs: Date.parse(resolved.value.instant),
      timeZone,
    });
    if (!request) {
      setDateError(true);
      setFeedback("INVALID_REQUEST");
      return;
    }
    pendingRef.current = request;
    setPending(request);
    startTransition(() => create(request));
  }
  const dateFeedback =
    !dateError || resolved?.ok
      ? undefined
      : resolved?.code === "NONEXISTENT_TIME"
        ? t(
            /*i18n*/ "This local time does not exist in the selected time zone.",
          )
        : resolved?.code === "AMBIGUOUS_TIME"
          ? t(/*i18n*/ "Choose which occurrence of this local time you mean.")
          : t(/*i18n*/ "Enter a valid date, time and named time zone.");
  const disabled =
    !permitted ||
    busy ||
    pending !== null ||
    existing !== null ||
    ceremonyId === null;
  const feedbackText =
    feedback === "UNKNOWN"
      ? t(
          /*i18n*/ "Creation could not be confirmed. Retry the same request; its ceremony ID is kept here. Do not start another creation to resolve this one.",
        )
      : feedback === "CONTENT_CHANGED"
        ? t(
            /*i18n*/ "The ritual changed. Check its current format again before creating this ceremony.",
          )
        : feedback === "OPERATION_CONFLICT"
          ? t(
              /*i18n*/ "This ceremony ID conflicts with another creation. No existing event was adopted.",
            )
          : ceremonyAccessLost(feedback ?? "")
            ? t(
                /*i18n*/ "Your account or access changed. A previous creation may already have completed.",
              )
            : feedback === "UNSUPPORTED_CONTENT" ||
                feedback === "INVALID_CONTENT"
              ? t(
                  /*i18n*/ "This ritual’s current format cannot be used for a ceremony.",
                )
              : t(
                  /*i18n*/ "The ceremony could not be prepared or created. Check the form and try again.",
                );
  return (
    <Box sx={{ ...ceremonyTouchTargets, maxWidth: "32rem", minInlineSize: 0 }}>
      {mayExist && permitted && !existing && (
        <Alert severity="warning" sx={{ my: 2 }}>
          <Typography>
            {t(
              /*i18n*/ "An earlier attempt may already have created this ceremony. Check the ceremony list before starting another.",
            )}
          </Typography>
          <Button href={`/temples/admin/${scope.templeId}/ceremonies`}>
            {t(/*i18n*/ "View ceremony list")}
          </Button>
        </Alert>
      )}

      {feedback && (
        <Alert
          ref={alert}
          tabIndex={-1}
          role="alert"
          severity="warning"
          sx={{ my: 2 }}
        >
          {feedbackText}
        </Alert>
      )}
      {notice && (
        <Alert
          role="status"
          severity={notice === "changed" ? "warning" : "success"}
          sx={{ my: 2 }}
        >
          {notice === "created"
            ? t(/*i18n*/ "Ceremony created.")
            : notice === "existing"
              ? t(
                  /*i18n*/ "An existing ceremony was found for this ID. Its saved details may differ from this form.",
                )
              : t(
                  /*i18n*/ "Your account or access changed. A previous creation may already have completed.",
                )}
        </Alert>
      )}
      {existing && permitted ? (
        <>
          <Button
            href={`/temples/admin/${scope.templeId}/ceremonies/${existing}/draft`}
          >
            {t(/*i18n*/ "Edit ceremony draft")}
          </Button>
          <Button
            href={`/temples/admin/${scope.templeId}/ceremonies/${existing}`}
          >
            {t(/*i18n*/ "Manage ceremony privacy")}
          </Button>
        </>
      ) : (
        <>
          {preparation?.kind === "unavailable" && permitted && (
            <Alert severity="warning" sx={{ my: 2 }}>
              {t(
                /*i18n*/ "This ritual’s current format cannot be used for a ceremony.",
              )}
            </Alert>
          )}
          {!permitted && (
            <Typography sx={{ my: 2 }}>
              {session.isPending
                ? t(/*i18n*/ "Checking your membership account…")
                : t(
                    /*i18n*/ "Sign in with the same account to administer this temple.",
                  )}
            </Typography>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Stack spacing={2} sx={{ my: 2 }}>
              <TimeZoneField
                value={timeZone}
                disabled={disabled}
                onChange={(next) => {
                  needsDefault.current = false;
                  setTimeZone(next);
                  setDate((old) => ({
                    civil: old && "civil" in old ? old.civil : "",
                    timeZone: next,
                  }));
                }}
              />
              <OfficerDateField
                label={t(/*i18n*/ "Ceremony date and time")}
                value={date}
                timeZone={timeZone}
                disabled={disabled}
                onChange={(next) => {
                  needsDefault.current = false;
                  setDate(next);
                }}
                choices={
                  resolved && !resolved.ok && resolved.code === "AMBIGUOUS_TIME"
                    ? resolved.choices
                    : undefined
                }
                error={dateFeedback}
              />
              <Typography>
                {t(
                  /*i18n*/ "Creation starts an unpublished draft using the document’s fallbacks. It does not copy anyone’s saved settings.",
                )}
              </Typography>
              <Button
                type="submit"
                variant="contained"
                disabled={disabled || preparation?.kind !== "ready"}
              >
                {t(/*i18n*/ "Create ceremony")}
              </Button>
            </Stack>
          </form>
          <Stack
            direction="row"
            useFlexGap
            spacing={1}
            sx={{ flexWrap: "wrap", my: 2 }}
          >
            <Button
              disabled={
                !permitted || busy || pending !== null || ceremonyId === null
              }
              onClick={() => startTransition(prepare)}
            >
              {t(/*i18n*/ "Check current ritual format")}
            </Button>
            {pending && (
              <Button
                disabled={!permitted || busy}
                onClick={() => startTransition(() => create(pending))}
              >
                {t(/*i18n*/ "Retry the same creation")}
              </Button>
            )}
            {(pending || mayExist) && (
              <Button
                color="error"
                disabled={!permitted || busy}
                onClick={() => setDiscard(true)}
              >
                {t(/*i18n*/ "Discard local creation attempt")}
              </Button>
            )}
          </Stack>
        </>
      )}
      {notice === null && ceremonyId === null && permitted && (
        <Typography sx={{ my: 2 }}>
          {t(
            /*i18n*/ "This local creation attempt is closed. A ceremony may still exist; check the list before starting another.",
          )}
        </Typography>
      )}
      <Dialog
        open={discard && permitted}
        onClose={() => setDiscard(false)}
        aria-labelledby={discardId}
        sx={ceremonyTouchTargets}
      >
        <DialogTitle id={discardId}>
          {t(/*i18n*/ "Discard this local creation attempt?")}
        </DialogTitle>
        <DialogContent>
          <Typography>
            {t(
              /*i18n*/ "This forgets the local request and stops retrying it. It does not cancel or delete a ceremony the server may already have created. Check the ceremony list before starting another.",
            )}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscard(false)}>
            {t(/*i18n*/ "Cancel")}
          </Button>
          <Button
            color="error"
            disabled={!permitted || busy}
            onClick={() => {
              epoch.current++;
              clearPending();
              resolveUncertainty();
              setDiscard(false);
              setCeremonyId(null);
              setPreparation(null);
              setDate({ civil: "", timeZone: "UTC" });
              setTimeZone("UTC");
              setNotice(null);
              setFeedback(null);
            }}
          >
            {t(/*i18n*/ "Discard local creation attempt")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
