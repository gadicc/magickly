"use client";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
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
import { participantPronounForms } from "@/doc/ritualParticipants";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  equalMemberParticipantSettings,
  PARTICIPANT_SETTINGS_MAX_REVISION,
  type ParticipantSettingsScope,
  parseMemberParticipantSettings,
  parseSaveParticipantSettings,
  type SaveParticipantSettings,
} from "@/temples/participantSettings";
import {
  chooseParticipantPronouns,
  equalParticipantSettingsForms,
  type ParticipantSettingsForm,
  participantSettingsForm,
  participantSettingsFromForm,
} from "@/temples/participantSettingsForm";
import type {
  ParticipantSettingsReadResult,
  ParticipantSettingsSnapshot,
} from "@/temples/participantSettingsSql";
import {
  readParticipantSettingsAction,
  saveParticipantSettingsAction,
} from "./participantSettingsActions";

const serverActions = {
  read: readParticipantSettingsAction,
  save: saveParticipantSettingsAction,
};
interface Props {
  scope: ParticipantSettingsScope;
  initial: ParticipantSettingsReadResult;
  actions?: typeof serverActions;
}
const touchTargets = {
  "@media (pointer: coarse)": {
    "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
  },
};
function boundSnapshot(
  value: ParticipantSettingsSnapshot,
  scope: ParticipantSettingsScope,
  minimumRevision: number,
): boolean {
  return (
    value.templeId === scope.templeId &&
    value.membershipId === scope.membershipId &&
    value.locale === scope.locale &&
    Number.isInteger(value.revision) &&
    value.revision >= minimumRevision &&
    value.revision <= PARTICIPANT_SETTINGS_MAX_REVISION &&
    typeof value.templeName === "string" &&
    parseMemberParticipantSettings({
      title: value.title,
      pronouns: value.pronouns,
    }) !== null
  );
}
const empty = () => participantSettingsForm({ title: null, pronouns: null });

/** Isolated per account and original enrollment; personal drafts never enter offline storage. */
export function ParticipantSettingsEditor(props: Props) {
  return (
    <SettingsPanel
      key={`${props.scope.expectedActorId}:${props.scope.templeId}:${props.scope.membershipId}`}
      {...props}
    />
  );
}
function SettingsPanel({ scope, initial, actions = serverActions }: Props) {
  const { t } = useUiLanguage();
  const session = useSession();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const initialSnapshot =
    initial.ok && boundSnapshot(initial.snapshot, scope, 0)
      ? initial.snapshot
      : null;
  const [current, setCurrent] = useState(initialSnapshot);
  const [form, setForm] = useState<ParticipantSettingsForm>(() =>
    initialSnapshot ? participantSettingsForm(initialSnapshot) : empty(),
  );
  const [pending, setPending] = useState<SaveParticipantSettings | null>(null);
  const pendingRef = useRef<SaveParticipantSettings | null>(null);
  const minimumRevision = useRef(initialSnapshot?.revision ?? 0);
  const [busy, setBusy] = useState(false),
    busyRef = useRef(false);
  const [conflict, setConflict] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(
    initialSnapshot ? null : "UNAVAILABLE",
  );
  const [notice, setNotice] = useState<"saved" | "loaded" | "retired" | null>(
    null,
  );
  const [discard, setDiscard] = useState(false);
  const epoch = useRef(0);
  const feedbackElement = useRef<HTMLDivElement>(null);
  const [, startTransition] = useTransition();
  const dirty =
    current !== null &&
    !equalParticipantSettingsForms(form, participantSettingsForm(current));
  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    if (session.isPending && pendingRef.current) setFeedback("UNKNOWN_SAVE");
    if (!session.isPending && session.data?.user.id !== scope.expectedActorId) {
      if (pendingRef.current) setNotice("retired");
      pendingRef.current = null;
      setPending(null);
      setCurrent(null);
      setForm(empty());
      setDiscard(false);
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
  const clearPending = () => {
    pendingRef.current = null;
    setPending(null);
  };
  function refuse(code: string) {
    if (["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(code)) {
      if (pendingRef.current) setNotice("retired");
      clearPending();
      setCurrent(null);
      setForm(empty());
    }
    setFeedback(code);
  }
  function adopt(snapshot: ParticipantSettingsSnapshot) {
    minimumRevision.current = Math.max(
      minimumRevision.current,
      snapshot.revision,
    );
    setCurrent(snapshot);
    setForm(participantSettingsForm(snapshot));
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
      const result = await actions.read(scope);
      if (epoch.current !== generation) return;
      if (!result.ok) {
        if (
          pendingRef.current &&
          !["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(
            result.code,
          )
        )
          setFeedback("UNKNOWN_SAVE");
        else refuse(result.code);
        return;
      }
      if (!boundSnapshot(result.snapshot, scope, minimumRevision.current)) {
        setFeedback(pendingRef.current ? "UNKNOWN_SAVE" : "UNAVAILABLE");
        return;
      }
      adopt(result.snapshot);
      setNotice("loaded");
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
  async function publish(request: SaveParticipantSettings) {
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
        if (result.code === "REVISION_CHANGED") {
          clearPending();
          setConflict(true);
          setFeedback(result.code);
        } else if (
          [
            "INVALID_REQUEST",
            "REVISION_EXHAUSTED",
            "INVALID_SETTINGS",
            "NOT_AUTHENTICATED",
            "ACCOUNT_CHANGED",
            "NOT_FOUND",
          ].includes(result.code)
        ) {
          refuse(result.code);
          clearPending();
        } else setFeedback("UNKNOWN_SAVE");
        return;
      }
      if (
        !boundSnapshot(
          result.snapshot,
          scope,
          Math.max(minimumRevision.current, request.expectedRevision),
        ) ||
        !equalMemberParticipantSettings(request, result.snapshot) ||
        (result.unchanged !== true &&
          result.snapshot.revision !== request.expectedRevision + 1)
      ) {
        setFeedback("UNKNOWN_SAVE");
        return;
      }
      adopt(result.snapshot);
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
      conflict
    )
      return;
    const settings = participantSettingsFromForm(form);
    const request =
      settings &&
      parseSaveParticipantSettings({
        ...scope,
        expectedRevision: current.revision,
        ...settings,
      });
    if (!request) {
      setFeedback("INVALID_REQUEST");
      return;
    }
    pendingRef.current = request;
    setPending(request);
    startTransition(() => publish(request));
  }
  function feedbackText(code: string): string {
    if (code === "UNKNOWN_SAVE")
      return t(
        /*i18n*/ "The save could not be confirmed. Retry the same choices or load the current settings before editing again.",
      );
    if (code === "REVISION_CHANGED")
      return t(
        /*i18n*/ "Your choices changed elsewhere. Your draft is kept here; load the current settings to continue.",
      );
    if (code === "INVALID_REQUEST")
      return t(
        /*i18n*/ "Enter a valid title and all five pronoun forms with their verb agreement, or leave that component unset.",
      );
    if (["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(code))
      return t(
        /*i18n*/ "Sign in with the same account and an active membership to edit these settings.",
      );
    if (code === "REVISION_EXHAUSTED")
      return t(
        /*i18n*/ "These settings cannot accept another revision. Contact support.",
      );
    if (code === "INVALID_SETTINGS")
      return t(
        /*i18n*/ "The stored settings could not be read safely. Contact support before changing them.",
      );
    return t(
      /*i18n*/ "Participant settings are unavailable. Try loading them again.",
    );
  }
  const disabled = busy || pending !== null || conflict || !permitted;
  const labels = {
    subject: /*i18n*/ "Subject pronoun",
    object: /*i18n*/ "Object pronoun",
    possessiveDeterminer: /*i18n*/ "Possessive determiner",
    possessivePronoun: /*i18n*/ "Possessive pronoun",
    reflexive: /*i18n*/ "Reflexive pronoun",
  };
  return (
    <Box sx={{ ...touchTargets, maxWidth: "32rem", minInlineSize: 0 }}>
      {notice && (
        <Alert
          severity={notice === "retired" ? "warning" : "success"}
          sx={{ my: 2 }}
          role="status"
        >
          {notice === "saved"
            ? t(/*i18n*/ "Participant settings saved.")
            : notice === "loaded"
              ? t(/*i18n*/ "Current participant settings loaded.")
              : t(
                  /*i18n*/ "Your account or access changed. A pending save may already have completed.",
                )}
        </Alert>
      )}
      {feedback && (
        <Alert
          severity="warning"
          role="alert"
          tabIndex={-1}
          ref={feedbackElement}
          sx={{ my: 2 }}
        >
          {feedbackText(feedback)}
        </Alert>
      )}
      {!permitted ? (
        <Typography sx={{ my: 2 }}>
          {session.isPending
            ? t(/*i18n*/ "Checking your membership account…")
            : t(
                /*i18n*/ "Sign in with the same account and an active membership to edit these settings.",
              )}
        </Typography>
      ) : (
        <>
          {current && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              <Stack spacing={2} sx={{ my: 2 }}>
                <Typography>
                  {t(/*i18n*/ "English ritual language choices")}
                </Typography>
                <Typography>
                  {t(
                    /*i18n*/ "Title and pronouns are separate choices. Leaving either unset keeps the document’s fallback for that component.",
                  )}
                </Typography>
                <TextField
                  select
                  slotProps={{ select: { MenuProps: { sx: touchTargets } } }}
                  label={t(/*i18n*/ "Title choice")}
                  value={form.titleChoice}
                  disabled={disabled}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      titleChoice: event.target
                        .value as ParticipantSettingsForm["titleChoice"],
                    })
                  }
                >
                  <MenuItem value="unset">
                    {t(/*i18n*/ "Use document fallback")}
                  </MenuItem>
                  <MenuItem value="Frater" lang="en" dir="ltr">
                    Frater
                  </MenuItem>
                  <MenuItem value="Soror" lang="en" dir="ltr">
                    Soror
                  </MenuItem>
                  <MenuItem value="custom">
                    {t(/*i18n*/ "Custom title")}
                  </MenuItem>
                </TextField>
                {form.titleChoice === "custom" && (
                  <TextField
                    label={t(/*i18n*/ "Custom title")}
                    value={form.customTitle}
                    disabled={disabled}
                    onChange={(event) =>
                      setForm({ ...form, customTitle: event.target.value })
                    }
                    slotProps={{ htmlInput: { maxLength: 256, dir: "auto" } }}
                    required
                  />
                )}
                <TextField
                  select
                  slotProps={{ select: { MenuProps: { sx: touchTargets } } }}
                  label={t(/*i18n*/ "Pronoun choice")}
                  value={form.pronounsChoice}
                  disabled={disabled}
                  onChange={(event) =>
                    setForm(
                      chooseParticipantPronouns(
                        form,
                        event.target
                          .value as ParticipantSettingsForm["pronounsChoice"],
                      ),
                    )
                  }
                >
                  <MenuItem value="unset">
                    {t(/*i18n*/ "Use document fallback")}
                  </MenuItem>
                  <MenuItem value="he" lang="en" dir="ltr">
                    he / him
                  </MenuItem>
                  <MenuItem value="she" lang="en" dir="ltr">
                    she / her
                  </MenuItem>
                  <MenuItem value="they" lang="en" dir="ltr">
                    they / them
                  </MenuItem>
                  <MenuItem value="custom">
                    {t(/*i18n*/ "Custom pronouns")}
                  </MenuItem>
                </TextField>
                {form.pronounsChoice !== "unset" && (
                  <Stack spacing={2}>
                    <Typography>
                      {t(
                        /*i18n*/ "Review every form, including the reflexive. Changing a field makes this a custom set.",
                      )}
                    </Typography>
                    {participantPronounForms.map((key) => (
                      <TextField
                        key={key}
                        label={t(labels[key])}
                        value={form.grammar[key]}
                        disabled={disabled}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            pronounsChoice: "custom",
                            grammar: {
                              ...form.grammar,
                              [key]: event.target.value,
                            },
                          })
                        }
                        slotProps={{
                          htmlInput: { maxLength: 256, lang: "en", dir: "ltr" },
                        }}
                        required
                      />
                    ))}
                    <TextField
                      select
                      slotProps={{
                        select: { MenuProps: { sx: touchTargets } },
                      }}
                      label={t(/*i18n*/ "Verb agreement")}
                      value={form.grammar.verbAgreement}
                      disabled={disabled}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          pronounsChoice: "custom",
                          grammar: {
                            ...form.grammar,
                            verbAgreement: event.target
                              .value as ParticipantSettingsForm["grammar"]["verbAgreement"],
                          },
                        })
                      }
                    >
                      <MenuItem value="singular-verb">
                        {t(/*i18n*/ "Singular verb (is / has)")}
                      </MenuItem>
                      <MenuItem value="plural-verb">
                        {t(/*i18n*/ "Plural verb (are / have)")}
                      </MenuItem>
                    </TextField>
                  </Stack>
                )}
                <Stack
                  direction="row"
                  useFlexGap
                  sx={{ flexWrap: "wrap" }}
                  spacing={1}
                >
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={disabled || !dirty}
                  >
                    {t(/*i18n*/ "Save participant settings")}
                  </Button>
                  <Button
                    type="button"
                    disabled={disabled}
                    onClick={() => setForm(empty())}
                  >
                    {t(/*i18n*/ "Reset draft to document defaults")}
                  </Button>
                </Stack>
              </Stack>
            </form>
          )}
          <Stack
            direction="row"
            useFlexGap
            sx={{ flexWrap: "wrap" }}
            spacing={1}
          >
            {pending && (
              <Button
                variant="contained"
                disabled={busy}
                onClick={() => {
                  const request = pendingRef.current;
                  if (request) startTransition(() => publish(request));
                }}
              >
                {t(/*i18n*/ "Retry same choices")}
              </Button>
            )}
            <Button
              variant="outlined"
              disabled={busy}
              onClick={() => {
                if (dirty || pending) setDiscard(true);
                else startTransition(load);
              }}
            >
              {t(/*i18n*/ "Load current settings")}
            </Button>
          </Stack>
        </>
      )}
      <Dialog
        open={discard}
        onClose={() => {
          if (!busy) setDiscard(false);
        }}
        sx={touchTargets}
      >
        <DialogTitle>{t(/*i18n*/ "Replace this local draft?")}</DialogTitle>
        <DialogContent>
          {t(
            /*i18n*/ "Loading current settings replaces your local choices. An unconfirmed save may already have completed.",
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscard(false)}>
            {t(/*i18n*/ "Keep draft")}
          </Button>
          <Button
            onClick={() => {
              setDiscard(false);
              startTransition(load);
            }}
          >
            {t(/*i18n*/ "Load current settings")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
