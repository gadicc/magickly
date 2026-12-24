"use client";

import {
  Alert,
  Box,
  Button,
  MenuItem,
  TextField,
  Typography,
} from "@mui/material";
import { useRouter } from "next/navigation";
import React from "react";
import { retainsOnlineEditorIdentity } from "@/doc/onlineEditorIdentity";
import type { RitualSemanticDocument } from "@/doc/semantic";
import {
  checkSqlRitualCreationOptions,
  sendSqlRitualWrite,
} from "@/doc/sqlEditorClient";
import {
  creationScope,
  parseSqlRitualCreateRequest,
  type SqlRitualCreationOptionsV1,
} from "@/doc/sqlEditorContract";
import {
  SQL_RITUAL_WRITE_MESSAGES,
  type SqlRitualWriteResult,
} from "@/doc/sqlWriteContract";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { createUuidV7 } from "@/lib/ids";
import { getBrowserOfflineRuntime } from "@/offline/browserRuntime";
import {
  createCreationPublicationHandoff,
  retainCreationPublicationHandoff,
} from "@/offline/ritualPublicationHandoff";
import Link from "@/ui/Link";
import { ritualFailure } from "./feedback";

interface FormState {
  title: string;
  scopeKey: string;
  minGrade: number;
}

interface CreationIdentity {
  ownerId: string;
  epoch: string;
  generation: number;
}

interface PreservedForm {
  ownerId: string;
  form: FormState;
}

const emptyForm = (): FormState => ({
  title: "",
  scopeKey: "",
  minGrade: 0,
});
/**
 * A new ritual starts empty, as a semantic (Visual / Ritual Pug) document,
 * and the author writes it in the full editor that creation opens.
 */
const emptyRitualSource = JSON.stringify({
  format: "magickli-ritual",
  version: 1,
  nodes: [],
} satisfies RitualSemanticDocument);
/** The full editor; a legacy (SQL-v2) ritual is imported there too. */
const editorPath = (ritualId: string) => `/doc/${ritualId}/edit/semantic`;
const storageKey = (ownerId: string) => `magickli:ritual-create:v2:${ownerId}`;
const unavailable = (): SqlRitualWriteResult => ({
  ok: false,
  code: "UNAVAILABLE",
  message: SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
  retryable: true,
});
const scopeStillAuthorized = (
  options: SqlRitualCreationOptionsV1,
  scopeKey: string,
) => {
  if (!scopeKey) return true;
  if (scopeKey === "public") return options.public;
  const [kind, id] = scopeKey.split(":");
  const rows = kind === "group" ? options.groups : options.temples;
  return (
    (kind === "group" || kind === "temple") && rows.some((row) => row.id === id)
  );
};

export default function SqlDocAdmin() {
  const router = useRouter();
  const { t } = useUiLanguage();
  const [options, setOptions] =
    React.useState<SqlRitualCreationOptionsV1 | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [form, setForm] = React.useState<FormState>(emptyForm);
  const [pending, setPending] = React.useState<ReturnType<
    typeof parseSqlRitualCreateRequest
  > | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [terminal, setTerminal] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  /** The created ritual whose editor is opening. */
  const [opening, setOpening] = React.useState<string | null>(null);
  const openingLinkRef = React.useRef<HTMLAnchorElement | null>(null);
  const helpId = React.useId();
  const [blockedRecovery, setBlockedRecovery] = React.useState<string | null>(
    null,
  );
  const busyRef = React.useRef(false);
  const runtimeRef = React.useRef<ReturnType<
    typeof getBrowserOfflineRuntime
  > | null>(null);
  const identityRef = React.useRef<CreationIdentity | null>(null);
  const optionsRequestRef = React.useRef<AbortController | null>(null);
  const writeRequestRef = React.useRef<AbortController | null>(null);
  const formRef = React.useRef<FormState>(emptyForm());
  const pendingRef = React.useRef<ReturnType<
    typeof parseSqlRitualCreateRequest
  > | null>(null);
  const preservedFormRef = React.useRef<PreservedForm | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const presentationRef = React.useRef<{
    ownerId: string;
    epoch: string;
    height: number;
  } | null>(null);
  const [reservedHeight, setReservedHeight] = React.useState(0);

  const replaceForm = React.useCallback((next: FormState) => {
    formRef.current = next;
    setForm(next);
  }, []);
  const updateForm = React.useCallback(
    (change: (current: FormState) => FormState) => {
      presentationRef.current = null;
      setReservedHeight(0);
      replaceForm(change(formRef.current));
    },
    [replaceForm],
  );
  const replacePending = React.useCallback(
    (next: ReturnType<typeof parseSqlRitualCreateRequest> | null) => {
      pendingRef.current = next;
      setPending(next);
    },
    [],
  );

  const currentIdentity = React.useCallback((expected: CreationIdentity) => {
    const runtime = runtimeRef.current;
    const state = runtime?.coordinator.state;
    return (
      identityRef.current === expected &&
      !!state &&
      retainsOnlineEditorIdentity(state, expected)
    );
  }, []);

  React.useEffect(() => {
    let disposed = false;
    let lastStateKey = "";
    let loadGeneration = 0;
    let unsubscribe = () => {};
    let displayIdentity: CreationIdentity | null = null;

    const lock = (message: string | null = null) => {
      displayIdentity = null;
      const identity = identityRef.current;
      // Remove private form content while checking access, but keep its space
      // so the browser cannot clamp the ritual-list scroll to a shorter page.
      if (identity && rootRef.current) {
        const height = rootRef.current.getBoundingClientRect().height;
        presentationRef.current = { ...identity, height };
        setReservedHeight(height);
      }
      if (message) {
        presentationRef.current = null;
        setReservedHeight(0);
      }
      if (identity && !pendingRef.current)
        preservedFormRef.current = {
          ownerId: identity.ownerId,
          form: { ...formRef.current },
        };
      loadGeneration++;
      lastStateKey = "";
      optionsRequestRef.current?.abort();
      optionsRequestRef.current = null;
      writeRequestRef.current?.abort();
      writeRequestRef.current = null;
      identityRef.current = null;
      busyRef.current = false;
      setOptions(null);
      replaceForm(emptyForm());
      replacePending(null);
      setBlockedRecovery(null);
      setTerminal(false);
      setBusy(false);
      setOpening(null);
      setLoaded(message !== null);
      setError(message);
    };

    try {
      const runtime = getBrowserOfflineRuntime();
      runtimeRef.current = runtime;
      unsubscribe = runtime.subscribeState((state) => {
        if (disposed) return;
        if (state.phase !== "ready" || !state.account) {
          if (
            displayIdentity &&
            retainsOnlineEditorIdentity(state, displayIdentity)
          )
            return;
          lock();
          const presentation = presentationRef.current;
          if (
            presentation &&
            (!state.account ||
              presentation.ownerId !== state.account.ownerId ||
              presentation.epoch !== state.account.epoch)
          ) {
            presentationRef.current = null;
            setReservedHeight(0);
          }
          return;
        }
        const stateKey = `${state.generation}:${state.account.ownerId}:${state.account.epoch}`;
        if (stateKey === lastStateKey) return;
        const continuing =
          displayIdentity?.ownerId === state.account.ownerId &&
          displayIdentity.epoch === state.account.epoch;
        if (!continuing) lock();
        lastStateKey = stateKey;
        const load = ++loadGeneration;
        const expected: CreationIdentity =
          continuing && identityRef.current
            ? identityRef.current
            : {
                ownerId: state.account.ownerId,
                epoch: state.account.epoch,
                generation: state.generation,
              };
        const presentation = presentationRef.current;
        if (
          presentation &&
          (presentation.ownerId !== expected.ownerId ||
            presentation.epoch !== expected.epoch)
        ) {
          presentationRef.current = null;
          setReservedHeight(0);
        }
        const controller = new AbortController();
        optionsRequestRef.current?.abort();
        optionsRequestRef.current = controller;
        void (async () => {
          const timeout = window.setTimeout(() => {
            controller.abort();
            if (!disposed && load === loadGeneration && !continuing)
              lock(
                /*i18n*/ "Ritual creation is unavailable. Reconnect and try again.",
              );
          }, 5_000);
          try {
            const result = await checkSqlRitualCreationOptions(
              controller.signal,
            );
            if (
              disposed ||
              controller.signal.aborted ||
              load !== loadGeneration
            )
              return;
            const current = runtime.coordinator.state;
            if (!retainsOnlineEditorIdentity(current, expected)) {
              lock(
                /*i18n*/ "Ritual creation access changed. Reconnect with the authorized account.",
              );
              return;
            }
            setLoaded(true);
            if (result.kind === "authentication-required") {
              lock(
                /*i18n*/ "Ritual creation access changed. Sign in to the authorized account again.",
              );
              return;
            }
            if (result.kind !== "granted") {
              if (!continuing)
                lock(
                  /*i18n*/ "Ritual creation is unavailable. Reconnect and try again.",
                );
              return;
            }
            const next = result.options;
            if (next.ownerId !== expected.ownerId) {
              lock(
                /*i18n*/ "Ritual creation access changed. Reconnect with the authorized account.",
              );
              return;
            }
            identityRef.current = expected;
            displayIdentity = expected;
            if (!next.public && !next.groups.length && !next.temples.length) {
              presentationRef.current = null;
              setReservedHeight(0);
            }
            setOptions(next);
            if (continuing) {
              preservedFormRef.current = null;
              if (!scopeStillAuthorized(next, formRef.current.scopeKey)) {
                if (pendingRef.current) {
                  setBlockedRecovery(JSON.stringify(pendingRef.current));
                } else {
                  replaceForm(emptyForm());
                }
                setError(
                  pendingRef.current
                    ? /*i18n*/ "The pending request's visibility is no longer authorized. Download the retained request; retry when access is restored."
                    : /*i18n*/ "The selected visibility is no longer authorized. Choose an available visibility.",
                );
              } else if (pendingRef.current) {
                setBlockedRecovery(null);
              }
              return;
            }
            let serialized: string | null = null;
            try {
              serialized = localStorage.getItem(storageKey(next.ownerId));
              if (!serialized) {
                const preserved = preservedFormRef.current;
                if (preserved?.ownerId === next.ownerId) {
                  preservedFormRef.current = null;
                  if (!scopeStillAuthorized(next, preserved.form.scopeKey)) {
                    presentationRef.current = null;
                    setReservedHeight(0);
                  }
                  replaceForm(
                    scopeStillAuthorized(next, preserved.form.scopeKey)
                      ? { ...preserved.form }
                      : emptyForm(),
                  );
                }
                return;
              }
              const retained = parseSqlRitualCreateRequest(
                JSON.parse(serialized),
                next.ownerId,
              );
              if (!retained || JSON.stringify(retained) !== serialized)
                throw new Error("invalid retained request");
              const key =
                retained.scope.kind === "public"
                  ? "public"
                  : retained.scope.kind === "group"
                    ? `group:${retained.scope.groupId}`
                    : `temple:${retained.scope.templeId}`;
              replaceForm({
                title: retained.title,
                scopeKey: key,
                minGrade:
                  retained.scope.kind === "temple"
                    ? retained.scope.minGrade
                    : 0,
              });
              replacePending(retained);
            } catch {
              setBlockedRecovery(serialized ?? "unreadable");
              setError(
                /*i18n*/ "The retained creation request is unavailable. Preserve browser recovery before clearing it.",
              );
            }
          } finally {
            window.clearTimeout(timeout);
          }
        })();
      });
      void runtime.start().catch(() => {
        if (!disposed)
          lock(
            /*i18n*/ "Ritual creation is unavailable. Reconnect and try again.",
          );
      });
    } catch {
      lock(/*i18n*/ "Ritual creation is unavailable. Reconnect and try again.");
    }
    return () => {
      disposed = true;
      unsubscribe();
      optionsRequestRef.current?.abort();
      writeRequestRef.current?.abort();
      identityRef.current = null;
      runtimeRef.current = null;
    };
  }, [replaceForm, replacePending]);

  React.useLayoutEffect(() => {
    const content = contentRef.current;
    const presentation = presentationRef.current;
    if (!reservedHeight || !options || !content || !presentation) return;
    const finish = () => {
      const identity = identityRef.current;
      if (
        identity &&
        presentationRef.current === presentation &&
        currentIdentity(identity) &&
        identity.ownerId === presentation.ownerId &&
        identity.epoch === presentation.epoch &&
        content.getBoundingClientRect().height >= presentation.height - 1
      ) {
        presentationRef.current = null;
        setReservedHeight(0);
      }
    };
    finish();
    // Alerts and menus can finish layout after the form.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(finish);
    observer.observe(content);
    return () => observer.disconnect();
  }, [options, reservedHeight, currentIdentity]);

  // The form gives way to the opening notice: keep keyboard focus with it.
  React.useEffect(() => {
    if (opening) openingLinkRef.current?.focus();
  }, [opening]);

  const permitted = React.useCallback(
    (scopeKey: string) =>
      !!scopeKey && !!options && scopeStillAuthorized(options, scopeKey),
    [options],
  );

  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    const identity = identityRef.current;
    if (
      !options ||
      !identity ||
      options.ownerId !== identity.ownerId ||
      !currentIdentity(identity) ||
      busyRef.current
    )
      return;
    setError(null);
    setTerminal(false);
    if (!permitted(form.scopeKey)) {
      setError(/*i18n*/ "Choose a visibility you currently administer.");
      return;
    }
    const scope = creationScope(form.scopeKey, form.minGrade);
    if (!scope) {
      setError(/*i18n*/ "Choose a valid visibility and minimum grade.");
      return;
    }
    // A retained request (including a legacy SQL-v2 one from an older form)
    // is replayed exactly, so an uncertain creation never duplicates.
    const request =
      pending ??
      parseSqlRitualCreateRequest({
        version: 3,
        operationId: createUuidV7(),
        expectedActorId: options.ownerId,
        kind: "create",
        scope,
        title: form.title,
        source: emptyRitualSource,
      });
    if (!request) {
      setError(/*i18n*/ "Enter a valid title.");
      return;
    }
    const serialized = JSON.stringify(request);
    try {
      localStorage.setItem(storageKey(options.ownerId), serialized);
    } catch {
      setError(
        /*i18n*/ "The exact creation request could not be retained. Free browser storage and retry.",
      );
      return;
    }
    replacePending(request);
    busyRef.current = true;
    setBusy(true);
    const controller = new AbortController();
    writeRequestRef.current = controller;
    try {
      const result =
        (await sendSqlRitualWrite(request, controller.signal)) ?? unavailable();
      if (controller.signal.aborted || !currentIdentity(identity)) return;
      if (!result.ok) {
        setError(ritualFailure(result.message));
        setTerminal(!result.retryable);
        return;
      }
      const handoff = createCreationPublicationHandoff(request, result);
      if (!handoff) {
        setError(
          /*i18n*/ "The acknowledged ritual could not be prepared for publication safely. Retry the retained creation request.",
        );
        return;
      }
      try {
        retainCreationPublicationHandoff(localStorage, handoff);
        if (!currentIdentity(identity)) return;
        if (localStorage.getItem(storageKey(options.ownerId)) === serialized)
          localStorage.removeItem(storageKey(options.ownerId));
      } catch {
        setError(
          /*i18n*/ "The acknowledged ritual publication could not be retained. Free browser storage and retry the exact creation request.",
        );
        return;
      }
      // The ritual exists: nothing is left to retry or to create again, and
      // later access checks must not turn the opening notice back into a
      // recovery prompt or a filled form.
      replacePending(null);
      replaceForm(emptyForm());
      setOpening(result.ritualId);
      router.push(editorPath(result.ritualId));
    } catch {
      if (currentIdentity(identity))
        setError(ritualFailure(SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE));
    } finally {
      controller.abort();
      if (writeRequestRef.current === controller) {
        writeRequestRef.current = null;
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const startNew = () => {
    const identity = identityRef.current;
    if (
      !options ||
      !identity ||
      !currentIdentity(identity) ||
      !pending ||
      !terminal
    )
      return;
    const serialized = JSON.stringify(pending);
    try {
      if (localStorage.getItem(storageKey(options.ownerId)) === serialized)
        localStorage.removeItem(storageKey(options.ownerId));
    } catch {
      setError(/*i18n*/ "The retained request could not be cleared safely.");
      return;
    }
    replacePending(null);
    setBlockedRecovery(null);
    setTerminal(false);
    setError(null);
  };

  const downloadBlockedRecovery = () => {
    const retained =
      blockedRecovery ?? (pending ? JSON.stringify(pending) : null);
    const identity = identityRef.current;
    if (
      !retained ||
      !options ||
      !identity ||
      options.ownerId !== identity.ownerId ||
      !currentIdentity(identity)
    )
      return;
    const url = URL.createObjectURL(
      new Blob([retained], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "magickli-retained-ritual-create.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  if (opening)
    return (
      <Box
        ref={rootRef}
        aria-label={t(/*i18n*/ "Ritual creation area")}
        sx={{ my: 2 }}
      >
        <Typography variant="h6">
          <UiText>{/*i18n*/ "Create ritual"}</UiText>
        </Typography>
        <Alert severity="success">
          <UiRichText
            message={
              /*i18n*/ "Ritual created. Opening the editor… <editor>Open the editor</editor>"
            }
            components={{
              editor: <Link ref={openingLinkRef} href={editorPath(opening)} />,
            }}
          />
        </Alert>
      </Box>
    );

  if (!loaded)
    return (
      <Box
        ref={rootRef}
        aria-label={t(/*i18n*/ "Ritual creation area")}
        sx={{ my: 2, minHeight: reservedHeight }}
      >
        <Typography sx={{ my: 2 }} color="textSecondary">
          <UiText>{/*i18n*/ "Loading ritual creation access..."}</UiText>
        </Typography>
      </Box>
    );
  if (!options)
    return error ? (
      <Alert severity="info" sx={{ my: 2 }}>
        <UiText message={error} />
      </Alert>
    ) : null;
  if (!options.public && !options.groups.length && !options.temples.length)
    return pending || blockedRecovery ? (
      <Alert severity="warning" sx={{ my: 2 }}>
        <UiText>
          {
            /*i18n*/ "No creation visibility is currently authorized. Download the retained request for recovery; retry when access is restored."
          }
        </UiText>
        <Button onClick={downloadBlockedRecovery}>
          <UiText>{/*i18n*/ "Download retained request"}</UiText>
        </Button>
      </Alert>
    ) : null;

  return (
    <Box
      ref={rootRef}
      aria-label={t(/*i18n*/ "Ritual creation area")}
      aria-busy={busy}
      sx={{ my: 2, minHeight: reservedHeight }}
    >
      <div ref={contentRef}>
        <Typography variant="h6">
          <UiText>{/*i18n*/ "Create ritual"}</UiText>
        </Typography>
        <Typography
          id={helpId}
          variant="body2"
          color="textSecondary"
          sx={{ mb: 1 }}
        >
          <UiText>
            {
              /*i18n*/ "Choose a title and who can read the ritual. Create opens the new ritual in the editor."
            }
          </UiText>
        </Typography>
        {error && (
          <Alert severity="warning">
            <UiText message={error} />
          </Alert>
        )}
        {pending && (
          <Alert severity="info">
            <UiText>
              {
                /*i18n*/ "This exact creation request is retained. Retry it to resolve an uncertain result without creating a duplicate."
              }
            </UiText>
          </Alert>
        )}
        {blockedRecovery && (
          <Button onClick={downloadBlockedRecovery}>
            <UiText>{/*i18n*/ "Download retained request"}</UiText>
          </Button>
        )}
        <form
          onSubmit={submit}
          aria-describedby={helpId}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
          }}
        >
          <TextField
            label={t(/*i18n*/ "Title")}
            slotProps={{ htmlInput: { dir: "auto" } }}
            size="small"
            value={form.title}
            disabled={busy || !!pending || !!blockedRecovery}
            onChange={(event) =>
              updateForm((current) => ({
                ...current,
                title: event.target.value,
              }))
            }
          />{" "}
          <TextField
            select
            label={t(/*i18n*/ "Visibility")}
            size="small"
            value={form.scopeKey}
            disabled={busy || !!pending || !!blockedRecovery}
            onChange={(event) =>
              updateForm((current) => ({
                ...current,
                scopeKey: event.target.value,
              }))
            }
            sx={{ minWidth: 180 }}
          >
            <MenuItem value="">
              <UiText>{/*i18n*/ "Choose visibility"}</UiText>
            </MenuItem>
            {options.public && (
              <MenuItem value="public">
                <UiText>{/*i18n*/ "Public"}</UiText>
              </MenuItem>
            )}
            {options.temples.map((temple) => (
              <MenuItem value={`temple:${temple.id}`} key={temple.id}>
                <bdi>{temple.name}</bdi>
              </MenuItem>
            ))}
            {options.groups.map((group) => (
              <MenuItem value={`group:${group.id}`} key={group.id}>
                <bdi>{group.name}</bdi>
              </MenuItem>
            ))}
          </TextField>
          {form.scopeKey.startsWith("temple:") && (
            <TextField
              label={t(/*i18n*/ "Min Grade")}
              size="small"
              type="number"
              value={form.minGrade}
              disabled={busy || !!pending || !!blockedRecovery}
              onChange={(event) =>
                updateForm((current) => ({
                  ...current,
                  minGrade: Number(event.target.value),
                }))
              }
              sx={{ width: 120 }}
            />
          )}{" "}
          <Button
            type="submit"
            disabled={
              busy || !!blockedRecovery || !form.title.trim() || !form.scopeKey
            }
          >
            <UiText
              message={pending ? /*i18n*/ "Retry creation" : /*i18n*/ "Create"}
            />
          </Button>
          {pending && terminal && (
            <Button onClick={startNew} disabled={busy}>
              <UiText>{/*i18n*/ "Edit and start a new request"}</UiText>
            </Button>
          )}
        </form>
      </div>
    </Box>
  );
}
