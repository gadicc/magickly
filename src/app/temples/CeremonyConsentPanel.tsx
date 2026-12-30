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
import { readCeremonyConsentReply } from "@/temples/ceremonyAdminClient";
import {
  CEREMONY_CONSENT_NOTICE_VERSION,
  type CeremonyConsentScope,
  parseSetCeremonyConsent,
  type SetCeremonyConsent,
} from "@/temples/ceremonyCommands";
import type { CeremonyConsentSnapshot } from "@/temples/ceremonyConsentSql";
import {
  readCeremonyConsentAction,
  setCeremonyConsentAction,
} from "./ceremonyConsentActions";
import { ceremonyConsentNotice } from "./ceremonyConsentNotice";

const serverActions = {
  read: readCeremonyConsentAction,
  set: setCeremonyConsentAction,
};
interface Props {
  readonly scope: CeremonyConsentScope;
  readonly initial: unknown;
  readonly actions?: typeof serverActions;
}
/** Separate saved-settings permission; no personal form draft or offline persistence. */
export function CeremonyConsentPanel(props: Props) {
  return (
    <ConsentPanel
      key={`${props.scope.expectedActorId}:${props.scope.templeId}:${props.scope.membershipId}`}
      {...props}
    />
  );
}
function ConsentPanel({ scope, initial, actions = serverActions }: Props) {
  const { t } = useUiLanguage(),
    session = useSession(),
    headingId = useId();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const parsed = readCeremonyConsentReply(initial, scope);
  const [current, setCurrent] = useState<CeremonyConsentSnapshot | null>(
    parsed?.ok ? parsed.snapshot : null,
  );
  const floor = useRef(parsed?.ok ? parsed.snapshot.revision : 0);
  const [pending, setPending] = useState<SetCeremonyConsent | null>(null),
    pendingRef = useRef<SetCeremonyConsent | null>(null);
  const [busy, setBusy] = useState(false),
    busyRef = useRef(false),
    epoch = useRef(0);
  const [confirm, setConfirm] = useState(false),
    [conflict, setConflict] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(
    parsed?.ok ? null : "UNAVAILABLE",
  );
  const [notice, setNotice] = useState<"saved" | "loaded" | "changed" | null>(
    null,
  );
  const alert = useRef<HTMLDivElement>(null);
  const [, startTransition] = useTransition();
  function clearPending() {
    pendingRef.current = null;
    setPending(null);
  }
  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    setConfirm(false);
    if (session.isPending && pendingRef.current) setFeedback("UNKNOWN");
    if (!session.isPending && session.data?.user.id !== scope.expectedActorId) {
      if (pendingRef.current) setNotice("changed");
      pendingRef.current = null;
      setPending(null);
      setCurrent(null);
      setConflict(false);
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
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);
  function refuse(code: string) {
    if (["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(code)) {
      if (pendingRef.current) setNotice("changed");
      clearPending();
      setCurrent(null);
      setConfirm(false);
    }
    setFeedback(code);
  }
  function adopt(snapshot: CeremonyConsentSnapshot) {
    floor.current = Math.max(floor.current, snapshot.revision);
    setCurrent(snapshot);
    clearPending();
    setConflict(false);
    setFeedback(null);
  }
  async function load() {
    if (!permitted || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const generation = epoch.current;
    try {
      const result = readCeremonyConsentReply(
        await actions.read(scope),
        scope,
        floor.current,
      );
      if (generation !== epoch.current) return;
      if (!result) {
        setFeedback(pendingRef.current ? "UNKNOWN" : "UNAVAILABLE");
        return;
      }
      if (!result.ok) {
        refuse(result.code);
        return;
      }
      adopt(result.snapshot);
      setNotice("loaded");
    } catch {
      if (generation === epoch.current)
        setFeedback(pendingRef.current ? "UNKNOWN" : "UNAVAILABLE");
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  async function save(request: SetCeremonyConsent) {
    if (!permitted || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    setNotice(null);
    const generation = epoch.current;
    try {
      const result = readCeremonyConsentReply(
        await actions.set(request),
        scope,
        floor.current,
        request,
      );
      if (generation !== epoch.current) return;
      if (!result) {
        setFeedback("UNKNOWN");
        return;
      }
      if (!result.ok) {
        if (result.code === "UNAVAILABLE") setFeedback("UNKNOWN");
        else {
          refuse(result.code);
          clearPending();
          if (result.code === "REVISION_CHANGED") setConflict(true);
        }
        return;
      }
      adopt(result.snapshot);
      setNotice(result.unchanged ? "loaded" : "saved");
    } catch {
      if (generation === epoch.current) setFeedback("UNKNOWN");
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  function submit(allowed: boolean) {
    setConfirm(false);
    if (
      !current ||
      !permitted ||
      busyRef.current ||
      pendingRef.current ||
      conflict
    )
      return;
    const request = parseSetCeremonyConsent({
      ...scope,
      expectedRevision: current.revision,
      allowed,
      noticeVersion: allowed ? CEREMONY_CONSENT_NOTICE_VERSION : null,
    });
    if (!request) {
      setFeedback("INVALID_REQUEST");
      return;
    }
    pendingRef.current = request;
    setPending(request);
    startTransition(() => save(request));
  }
  const disabled = !permitted || busy;
  const feedbackText =
    feedback === "UNKNOWN"
      ? t(
          /*i18n*/ "The permission change could not be confirmed. Retry the same request or load the current choice before continuing.",
        )
      : feedback === "REVISION_CHANGED"
        ? t(
            /*i18n*/ "This choice changed elsewhere. Load the current choice before continuing.",
          )
        : feedback === "REVISION_EXHAUSTED"
          ? t(
              /*i18n*/ "This choice cannot accept another revision. Contact support.",
            )
          : feedback === "INVALID_REQUEST"
            ? t(
                /*i18n*/ "This permission request is invalid. Load the current choice before trying again.",
              )
            : ["NOT_FOUND", "NOT_AUTHENTICATED", "ACCOUNT_CHANGED"].includes(
                  feedback ?? "",
                )
              ? t(
                  /*i18n*/ "Sign in with the same account and an active membership to change ceremony-copy permission.",
                )
              : t(
                  /*i18n*/ "Ceremony-copy permission is unavailable. Try loading it again.",
                );
  return (
    <Box
      component="section"
      aria-labelledby={headingId}
      sx={{
        my: 4,
        maxWidth: "32rem",
        minInlineSize: 0,
        "@media (pointer: coarse)": {
          "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
        },
      }}
    >
      <Typography id={headingId} component="h2" variant="h6">
        {t(ceremonyConsentNotice.heading)}
      </Typography>
      {ceremonyConsentNotice.paragraphs.map((message) => (
        <Typography key={message} sx={{ my: 2 }}>
          {t(message)}
        </Typography>
      ))}
      {notice && (
        <Alert
          role="status"
          severity={notice === "changed" ? "warning" : "success"}
          sx={{ my: 2 }}
        >
          {notice === "changed"
            ? t(
                /*i18n*/ "Your account or access changed. A pending permission change may already have completed.",
              )
            : notice === "loaded"
              ? t(/*i18n*/ "Current ceremony-copy choice confirmed.")
              : t(/*i18n*/ "Ceremony-copy choice saved.")}
        </Alert>
      )}
      {feedback && (
        <Alert
          role="alert"
          severity="warning"
          tabIndex={-1}
          ref={alert}
          sx={{ my: 2 }}
        >
          {feedbackText}
        </Alert>
      )}
      {permitted && current && (
        <Typography role="status" sx={{ my: 2 }}>
          {current.allowed
            ? t(/*i18n*/ "Ceremony copies are on.")
            : t(/*i18n*/ "Ceremony copies are off.")}
        </Typography>
      )}
      {!permitted && (
        <Typography sx={{ my: 2 }}>
          {session.isPending
            ? t(/*i18n*/ "Checking your membership account…")
            : t(
                /*i18n*/ "Sign in with the same account and an active membership to change ceremony-copy permission.",
              )}
        </Typography>
      )}
      <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap" }} spacing={1}>
        {permitted && current && !pending && !conflict && (
          <Button
            variant="outlined"
            disabled={disabled}
            color={current.allowed ? "error" : "primary"}
            onClick={() => (current.allowed ? setConfirm(true) : submit(true))}
          >
            {current.allowed
              ? t(/*i18n*/ "Stop ceremony copies")
              : t(/*i18n*/ "Allow ceremony copies")}
          </Button>
        )}
        {pending && (
          <Button
            disabled={disabled}
            onClick={() => startTransition(() => save(pending))}
          >
            {t(/*i18n*/ "Retry the same permission change")}
          </Button>
        )}
        <Button disabled={disabled} onClick={() => startTransition(load)}>
          {t(/*i18n*/ "Load current ceremony-copy choice")}
        </Button>
      </Stack>
      <Dialog
        open={confirm && permitted}
        onClose={() => setConfirm(false)}
        aria-labelledby={`${headingId}-confirm`}
        sx={{
          "@media (pointer: coarse)": {
            "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
          },
        }}
      >
        <DialogTitle id={`${headingId}-confirm`}>
          {t(/*i18n*/ "Stop copies and withdraw affected versions?")}
        </DialogTitle>
        <DialogContent>
          <Typography>{t(ceremonyConsentNotice.paragraphs[3])}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(false)}>
            {t(/*i18n*/ "Cancel")}
          </Button>
          <Button
            color="error"
            disabled={disabled}
            onClick={() => submit(false)}
          >
            {t(/*i18n*/ "Stop ceremony copies")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
