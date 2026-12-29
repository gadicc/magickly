"use client";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useSession } from "@/auth/client";
import { roles } from "@/doc/ritualBlocks/roles";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { canonicalOfficeForRole } from "@/temples/canonicalOfficeMapping";
import { isRitualMappingOffice } from "@/temples/ritualOfficeMapping";
import type { SaveRitualOfficeMapping } from "@/temples/ritualOfficeMappingCommands";
import {
  parseBoundRitualOfficeMappingSnapshot,
  parseRitualOfficeMappingOpenReply,
  parseRitualOfficeMappingSaveReply,
  type RitualOfficeMappingForm,
  ritualOfficeMappingForm,
  ritualOfficeMappingRequest,
  ritualOfficeOverridesFromForm,
} from "@/temples/ritualOfficeMappingForm";
import type { OpenCurrentRitualOfficeMapping } from "@/temples/ritualOfficeMappingOpen";
import type {
  RitualOfficeMappingReadResult,
  RitualOfficeMappingSnapshot,
} from "@/temples/ritualOfficeMappingSql";
import {
  openCurrentRitualOfficeMappingAction,
  saveRitualOfficeMappingAction,
} from "./ritualOfficeMappingActions";

const serverActions = {
  open: openCurrentRitualOfficeMappingAction,
  save: saveRitualOfficeMappingAction,
};
interface Props {
  scope: OpenCurrentRitualOfficeMapping;
  initial: RitualOfficeMappingReadResult;
  actions?: typeof serverActions;
}
const canonicalOffices = Object.keys(roles).filter(
  (key) => canonicalOfficeForRole(key) === key,
);
const label = (key: string) =>
  Object.hasOwn(roles, key) ? roles[key].name : key;
const touchTargets = {
  "@media (pointer: coarse)": {
    "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
  },
};
const terminal = [
  "REVISION_CHANGED",
  "INVALID_REQUEST",
  "REVISION_EXHAUSTED",
  "INVALID_MAPPING",
];
const redact = ["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"];

/** Private memory is owned by the account and selected temple/ritual, independently of content refreshes. */
export function RitualOfficeMappingEditor(props: Props) {
  return (
    <MappingPanel
      key={`${props.scope.expectedActorId}:${props.scope.templeId}:${props.scope.ritualId}`}
      {...props}
    />
  );
}
function MappingPanel({ scope, initial, actions = serverActions }: Props) {
  const { t } = useUiLanguage(),
    session = useSession(),
    router = useRouter();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const [current, setCurrent] = useState(() =>
    initial.ok
      ? parseBoundRitualOfficeMappingSnapshot(initial.snapshot, scope, 0)
      : null,
  );
  const [form, setForm] = useState<RitualOfficeMappingForm>(() =>
    current ? ritualOfficeMappingForm(current) : {},
  );
  const [pending, setPending] = useState<SaveRitualOfficeMapping | null>(null),
    pendingRef = useRef<SaveRitualOfficeMapping | null>(null);
  const floor = useRef(current?.revision ?? 0),
    epoch = useRef(0),
    busyRef = useRef(false);
  const [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [reviewed, setReviewed] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(
    current ? null : "UNAVAILABLE",
  );
  const [notice, setNotice] = useState<"saved" | "loaded" | "changed" | null>(
    null,
  );
  const [discard, setDiscard] = useState<"load" | "back" | null>(null),
    feedbackElement = useRef<HTMLDivElement>(null);
  const [, startTransition] = useTransition();
  const unopenable =
    feedback === "CANNOT_OPEN" || feedback === "CANNOT_OPEN_AFTER_SAVE";
  const back = `/temples/admin/${scope.templeId}/ritual-defaults`;
  const normalized = current
    ? ritualOfficeOverridesFromForm(form, current)
    : null;
  const original = current ? ritualOfficeMappingForm(current) : {};
  const originalNormalized = current
    ? ritualOfficeOverridesFromForm(original, current)
    : null;
  const dirty =
    !!current &&
    (normalized && originalNormalized
      ? JSON.stringify(normalized) !== JSON.stringify(originalNormalized)
      : JSON.stringify(form) !== JSON.stringify(original));
  const staleReady = current?.status !== "stale" || reviewed;
  const disabled = busy || !!pending || blocked;

  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    if (session.isPending && pendingRef.current) setFeedback("UNKNOWN_SAVE");
    if (!session.isPending && session.data?.user.id !== scope.expectedActorId) {
      pendingRef.current = null;
      setPending(null);
      setCurrent(null);
      setForm({});
      setReviewed(false);
      setDiscard(null);
      setNotice(null);
    }
    return () => {
      epoch.current++;
    };
  }, [scope.expectedActorId, session.isPending, session.data?.user.id]);
  useEffect(() => {
    if (feedback) feedbackElement.current?.focus();
  }, [feedback]);
  useEffect(() => {
    if (!dirty && !pending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, pending]);
  function clearPending() {
    pendingRef.current = null;
    setPending(null);
  }
  function refuse(code: string) {
    if (redact.includes(code)) {
      clearPending();
      setCurrent(null);
      setForm({});
      setReviewed(false);
      setNotice(null);
      setDiscard(null);
    }
    setFeedback(code);
  }
  function adopt(snapshot: RitualOfficeMappingSnapshot) {
    floor.current = Math.max(floor.current, snapshot.revision);
    setCurrent(snapshot);
    setForm(ritualOfficeMappingForm(snapshot));
    clearPending();
    setReviewed(false);
    setBlocked(false);
    setFeedback(null);
  }
  async function load() {
    if (!permitted || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const generation = epoch.current;
    try {
      const result = await actions.open(scope);
      if (epoch.current !== generation) return;
      if (!result.ok) {
        if (redact.includes(result.code)) refuse(result.code);
        else if (
          [
            "UNSUPPORTED_CONTENT",
            "INVALID_CONTENT",
            "INVALID_MAPPING",
          ].includes(result.code)
        ) {
          const previousAttempt = pendingRef.current !== null;
          clearPending();
          setCurrent(null);
          setForm({});
          setReviewed(false);
          setNotice(null);
          setFeedback(
            previousAttempt ? "CANNOT_OPEN_AFTER_SAVE" : "CANNOT_OPEN",
          );
        } else setFeedback(pendingRef.current ? "UNKNOWN_SAVE" : result.code);
        return;
      }
      const next = parseRitualOfficeMappingOpenReply(
        result,
        scope,
        floor.current,
      );
      if (!next) {
        setFeedback(pendingRef.current ? "UNKNOWN_SAVE" : "UNAVAILABLE");
        return;
      }
      const changed =
        !!current &&
        (current.contentSha256 !== next.contentSha256 ||
          current.bindingSchemaSha256 !== next.bindingSchemaSha256);
      adopt(next);
      setNotice(changed ? "changed" : "loaded");
    } catch {
      if (epoch.current === generation)
        setFeedback(pendingRef.current ? "UNKNOWN_SAVE" : "UNAVAILABLE");
    } finally {
      if (epoch.current === generation) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  async function publish(request: SaveRitualOfficeMapping) {
    if (!permitted || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    setFeedback(null);
    const generation = epoch.current;
    try {
      const result = await actions.save(request);
      if (epoch.current !== generation) return;
      if (!result.ok) {
        if (redact.includes(result.code)) refuse(result.code);
        else if (terminal.includes(result.code)) {
          clearPending();
          setBlocked(true);
          setFeedback(result.code);
        } else setFeedback("UNKNOWN_SAVE");
        return;
      }
      const next = parseRitualOfficeMappingSaveReply(
        result,
        scope,
        floor.current,
        request,
      );
      if (!next) {
        setFeedback("UNKNOWN_SAVE");
        return;
      }
      adopt(next);
      setNotice("saved");
    } catch {
      if (epoch.current === generation) setFeedback("UNKNOWN_SAVE");
    } finally {
      if (epoch.current === generation) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  function submit() {
    if (
      !current ||
      !permitted ||
      busyRef.current ||
      pendingRef.current ||
      blocked ||
      !staleReady
    )
      return;
    const request = ritualOfficeMappingRequest(scope, current, form);
    if (!request) {
      setFeedback("INVALID_DRAFT");
      return;
    }
    pendingRef.current = request;
    setPending(request);
    startTransition(() => publish(request));
  }
  function navigate(kind: "load" | "back") {
    if (busyRef.current) return;
    if (dirty || pendingRef.current) setDiscard(kind);
    else if (kind === "load") startTransition(load);
    else router.push(back);
  }
  function feedbackText(code: string) {
    if (code === "CANNOT_OPEN" || code === "CANNOT_OPEN_AFTER_SAVE")
      return (
        t(
          /*i18n*/ "This ritual’s current output or saved office mapping cannot be opened for editing. It may use an unsupported format or need attention before changes are safe.",
        ) +
        (code === "CANNOT_OPEN_AFTER_SAVE"
          ? " " +
            t(/*i18n*/ "An earlier save attempt may already have completed.")
          : "")
      );
    if (code === "UNKNOWN_SAVE")
      return t(
        /*i18n*/ "The save could not be confirmed. Retry the same mapping or load current settings before editing again. An earlier attempt may already have saved.",
      );
    if (code === "REVISION_CHANGED")
      return t(
        /*i18n*/ "The mapping changed elsewhere. Your draft is kept read-only; load current settings to continue.",
      );
    if (code === "INVALID_DRAFT")
      return t(
        /*i18n*/ "Enter a valid canonical office key for every custom choice. Participant roles and aliases cannot be office keys.",
      );
    if (terminal.includes(code))
      return t(
        /*i18n*/ "This mapping cannot be saved from the current screen. Your draft is kept read-only; load current settings before continuing.",
      );
    if (redact.includes(code))
      return t(
        /*i18n*/ "Sign in with the same account and current temple administration access to edit this mapping.",
      );
    return t(
      /*i18n*/ "Ritual office defaults are unavailable. Try loading current settings again.",
    );
  }
  if (!permitted)
    return (
      <Alert severity="info">
        {t(
          /*i18n*/ "Confirming the current account. Private office mappings are hidden until you are signed in with the original account.",
        )}
      </Alert>
    );
  return (
    <Box sx={{ ...touchTargets, maxWidth: "32rem" }}>
      <Stack spacing={2}>
        {feedback && (
          <Alert
            ref={feedbackElement}
            tabIndex={-1}
            severity="warning"
            role="alert"
          >
            {feedbackText(feedback)}
          </Alert>
        )}
        {notice && (
          <Alert severity="success" role="status">
            {notice === "saved"
              ? t(/*i18n*/ "Current settings match your submission.")
              : notice === "changed"
                ? t(
                    /*i18n*/ "The ritual content or role schema changed. The current mapping replaced your draft; review it before saving.",
                  )
                : t(
                    /*i18n*/ "Current office settings loaded. Your previous draft was replaced.",
                  )}
          </Alert>
        )}
        {current?.status === "stale" && (
          <Alert severity="warning">
            {t(
              /*i18n*/ "The ritual’s required roles changed. Review every surviving mapping and the removed roles before deliberately saving or resetting these settings.",
            )}
          </Alert>
        )}
        {current?.removedRoles.length ? (
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography>
              {t(/*i18n*/ "Removed roles (will not be submitted)")}
            </Typography>
            <ul>
              {current.removedRoles.map((role) => (
                <li key={role}>
                  <bdi lang="en">{label(role)}</bdi>
                </li>
              ))}
            </ul>
          </Paper>
        ) : null}
        {current?.roles.map(({ role, bindable, defaultOffice }) => {
          const field = form[role];
          const selection =
            !field || field.choice === "standard"
              ? "standard"
              : field.choice === "none"
                ? "none"
                : field.choice === "custom"
                  ? "custom"
                  : `office:${field.office}`;
          return (
            <Paper key={role} variant="outlined" sx={{ p: 2, minWidth: 0 }}>
              <Typography
                component="h2"
                variant="subtitle1"
                sx={{ overflowWrap: "anywhere" }}
              >
                <bdi lang="en">{label(role)}</bdi>
              </Typography>
              <Typography variant="body2" sx={{ my: 1 }}>
                {defaultOffice ? (
                  <>
                    {t(/*i18n*/ "Standard office:")}{" "}
                    <bdi lang="en">{label(defaultOffice)}</bdi>
                  </>
                ) : (
                  t(/*i18n*/ "No standard office")
                )}
              </Typography>
              {!bindable ? (
                <Typography variant="body2">
                  {t(
                    /*i18n*/ "This participant role cannot be connected to a temple office.",
                  )}
                </Typography>
              ) : (
                <Stack spacing={2}>
                  <TextField
                    select
                    fullWidth
                    label={t(/*i18n*/ "Office mapping")}
                    value={selection}
                    disabled={disabled}
                    onChange={(event) => {
                      const value = event.target.value;
                      const next: RitualOfficeMappingForm[string] =
                        value === "standard"
                          ? { choice: "standard" as const, office: "" }
                          : value === "none"
                            ? { choice: "none" as const, office: "" }
                            : {
                                choice:
                                  value === "custom" ? "custom" : "office",
                                office:
                                  value === "custom" ? "" : value.slice(7),
                              };
                      if (
                        next.choice === "office" &&
                        next.office === defaultOffice
                      )
                        next.choice = "standard";
                      setNotice(null);
                      setForm((previous) => ({ ...previous, [role]: next }));
                    }}
                    slotProps={{
                      select: {
                        MenuProps: {
                          slotProps: { paper: { sx: touchTargets } },
                        },
                      },
                    }}
                  >
                    <MenuItem value="standard">
                      {t(/*i18n*/ "Standard")}
                    </MenuItem>
                    {defaultOffice !== null && (
                      <MenuItem value="none">
                        {t(/*i18n*/ "No office")}
                      </MenuItem>
                    )}
                    {canonicalOffices.map((office) => (
                      <MenuItem key={office} value={`office:${office}`}>
                        <bdi lang="en">{label(office)}</bdi>
                      </MenuItem>
                    ))}
                    <MenuItem value="custom">
                      {t(/*i18n*/ "Custom office key")}
                    </MenuItem>
                  </TextField>
                  {selection === "custom" && (
                    <TextField
                      fullWidth
                      label={t(/*i18n*/ "Custom office key")}
                      value={field.office}
                      disabled={disabled}
                      error={!isRitualMappingOffice(field.office)}
                      onChange={(event) => {
                        setNotice(null);
                        setForm((previous) => ({
                          ...previous,
                          [role]: {
                            choice: "custom",
                            office: event.target.value,
                          },
                        }));
                      }}
                      helperText={t(
                        /*i18n*/ "Use the exact canonical key used for appointments, for example preparedCustomOffice. An office may be configured before its first appointment.",
                      )}
                      slotProps={{
                        htmlInput: { lang: "en", dir: "ltr", maxLength: 64 },
                      }}
                    />
                  )}
                </Stack>
              )}
            </Paper>
          );
        })}
        {current?.status === "stale" && (
          <FormControlLabel
            control={
              <Checkbox
                checked={reviewed}
                disabled={disabled}
                onChange={(event) => setReviewed(event.target.checked)}
              />
            }
            label={t(
              /*i18n*/ "I reviewed the current roles, surviving mappings and removed roles.",
            )}
          />
        )}
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          {current && (
            <Button
              variant="contained"
              disabled={
                disabled ||
                !staleReady ||
                !normalized ||
                (!dirty && current.status !== "stale")
              }
              onClick={submit}
            >
              {t(/*i18n*/ "Save office mapping")}
            </Button>
          )}
          {current && (
            <Button
              disabled={disabled || !staleReady}
              onClick={() =>
                setForm(
                  Object.fromEntries(
                    current.roles
                      .filter((r) => r.bindable)
                      .map(({ role }) => [
                        role,
                        { choice: "standard", office: "" },
                      ]),
                  ),
                )
              }
            >
              {t(/*i18n*/ "Reset draft to standard")}
            </Button>
          )}
          {pending && (
            <Button
              disabled={busy}
              onClick={() => {
                const request = pendingRef.current;
                if (request) startTransition(() => publish(request));
              }}
            >
              {t(/*i18n*/ "Retry same mapping")}
            </Button>
          )}
          {!unopenable && (
            <Button disabled={busy} onClick={() => navigate("load")}>
              {t(/*i18n*/ "Load current settings")}
            </Button>
          )}
        </Stack>
        <Button disabled={busy} onClick={() => navigate("back")}>
          {t(/*i18n*/ "Back to ritual office defaults")}
        </Button>
      </Stack>
      <Dialog
        open={discard !== null}
        onClose={() => setDiscard(null)}
        sx={touchTargets}
      >
        <DialogTitle>{t(/*i18n*/ "Discard this mapping draft?")}</DialogTitle>
        <DialogContent>
          <Typography>
            {t(
              /*i18n*/ "This discards your local choices. An unconfirmed save may already have changed the stored mapping. Loading current settings replaces the whole draft; it does not merge your choices.",
            )}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscard(null)}>
            {t(/*i18n*/ "Keep draft")}
          </Button>
          <Button
            onClick={() => {
              const kind = discard;
              setDiscard(null);
              if (kind === "load") startTransition(load);
              else if (kind === "back") router.push(back);
            }}
          >
            {t(/*i18n*/ "Discard and continue")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
