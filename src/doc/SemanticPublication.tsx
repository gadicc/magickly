"use client";

import { Alert, Button } from "@mui/material";
import React from "react";
import EditorFeedback from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { createUuidV7 } from "@/lib/ids";
import {
  parseRitualPublicationRequest,
  type RitualPublicationRequestV1,
} from "@/offline/ritualPublicationContract";
import {
  clearCreationPublicationHandoff,
  creationPublicationHandoffKey,
  readCreationPublicationHandoff,
} from "@/offline/ritualPublicationHandoff";
import {
  clearSemanticPublication,
  loadSemanticPublication,
  saveSemanticPublication,
} from "./semanticDraft";
import { sendRitualPublication } from "./sqlEditorClient";

const legacyStore = {
  load: loadSemanticPublication,
  save: saveSemanticPublication,
  clear: clearSemanticPublication,
  send: sendRitualPublication,
};
export type SemanticPublicationStore = typeof legacyStore;

const PUBLISHING = /*i18n*/ "Publishing the saved version for download…";

/** Online-only publishing retains exact requests across unknown outcomes and reloads. */
export default function SemanticPublication({
  actorId,
  ritualId,
  revisionId,
  version,
  enabled,
  participantStore,
  onMessage,
}: {
  actorId: string;
  ritualId: string;
  revisionId: string;
  version: number;
  enabled: boolean;
  /** Participant saves have their own durable receipts and no creation handoff. */
  participantStore?: SemanticPublicationStore;
  /**
   * Report status messages to the host instead of rendering them, and show a
   * compact button whose accessible name keeps the full action.
   */
  onMessage?(
    message: string | null,
    kind: "success" | "progress" | "info",
  ): void;
}) {
  const store = participantStore ?? legacyStore;
  const { t } = useUiLanguage();
  const [request, setRequest] =
    React.useState<RitualPublicationRequestV1 | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [renew, setRenew] = React.useState(false);
  const [staleTarget, setStaleTarget] = React.useState<string | null>(null);
  const staleRevision = staleTarget === `${revisionId}:${version}`;
  const [loaded, setLoaded] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const creating = React.useRef(false);
  const live = React.useRef({
    actorId,
    ritualId,
    revisionId,
    version,
    enabled,
  });
  live.current = { actorId, ritualId, revisionId, version, enabled };
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  React.useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoaded(false);
    void (async () => {
      const handoff = participantStore
        ? null
        : readCreationPublicationHandoff(localStorage, actorId, ritualId);
      if (
        !participantStore &&
        !handoff &&
        localStorage.getItem(creationPublicationHandoffKey(actorId, ritualId))
      )
        throw new Error("Invalid creation recovery");
      const stored = await store.load(actorId, ritualId);
      let next = stored ? parseRitualPublicationRequest(stored) : null;
      if (
        stored &&
        (!next ||
          next.expectedActorId !== actorId ||
          next.ritualId !== ritualId)
      )
        throw new Error("Invalid publication recovery");
      if (!active) return;
      if (
        !next &&
        handoff &&
        handoff.value.publication.expectedVersion >= version
      ) {
        next = handoff.value.publication;
        await store.save(next);
      }
      if (!active) return;
      if (handoff)
        clearCreationPublicationHandoff(
          localStorage,
          handoff.value,
          handoff.serialized,
        );
      setRequest(next);
      setRenew(
        !!next &&
          (next.expectedRevisionId !== revisionId ||
            next.expectedVersion !== version),
      );
      setLoaded(true);
    })().catch(() => {
      if (active)
        setMessage(
          /*i18n*/ "The ritual is saved, but publication recovery is unavailable. Reload to retry.",
        );
    });
    return () => {
      active = false;
    };
  }, [
    enabled,
    actorId,
    ritualId,
    revisionId,
    version,
    store,
    participantStore,
  ]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry increments attempt while preserving the immutable request.
  React.useEffect(() => {
    if (!enabled || (loaded && !request)) {
      setBusy(false);
      return;
    }
    if (
      !enabled ||
      !loaded ||
      !request ||
      staleRevision ||
      renew ||
      request.expectedRevisionId !== revisionId ||
      request.expectedVersion !== version
    )
      return;
    let active = true;
    const controller = new AbortController();
    setBusy(true);
    setMessage(PUBLISHING);
    void (async () => {
      const result = await store.send(request, controller.signal);
      if (!active) return;
      if (!result) {
        setMessage(
          /*i18n*/ "Publication could not be confirmed. Retry the same request.",
        );
      } else if (result.ok) {
        await store.clear(request);
        if (!active) return;
        setRequest(null);
        setMessage(/*i18n*/ "Published for download.");
      } else {
        if (result.code === "STALE") setStaleTarget(`${revisionId}:${version}`);
        setMessage(
          result.code === "STALE"
            ? /*i18n*/ "A newer revision exists. Download any local draft, then reload this page before publishing."
            : result.message,
        );
        setRenew(result.code === "EXPIRED");
      }
    })()
      .catch(() => {
        if (active)
          setMessage(
            /*i18n*/ "The ritual is saved. Publication needs the same request retried.",
          );
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      controller.abort();
      // A cancelled attempt never reports again; do not leave it "publishing".
      setMessage((current) => (current === PUBLISHING ? null : current));
    };
  }, [
    enabled,
    loaded,
    request,
    renew,
    attempt,
    revisionId,
    version,
    staleRevision,
    store,
  ]);
  const start = async () => {
    if (!enabled || busy || !loaded || creating.current || staleRevision)
      return;
    creating.current = true;
    setBusy(true);
    const next: RitualPublicationRequestV1 = {
      version: 1,
      operationId: createUuidV7(),
      expectedActorId: actorId,
      ritualId,
      expectedRevisionId: revisionId,
      expectedVersion: version,
    };
    try {
      await store.save(next, request?.operationId);
      if (
        !mounted.current ||
        !live.current.enabled ||
        live.current.actorId !== actorId ||
        live.current.ritualId !== ritualId ||
        live.current.revisionId !== revisionId ||
        live.current.version !== version
      )
        return;
      setRenew(false);
      setRequest(next);
    } catch {
      if (mounted.current)
        setMessage(
          /*i18n*/ "The ritual is saved, but its publication request could not be retained.",
        );
    } finally {
      creating.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const reportMessage = React.useRef(onMessage);
  reportMessage.current = onMessage;
  const compact = !!onMessage;
  React.useEffect(() => {
    reportMessage.current?.(
      message,
      message === /*i18n*/ "Published for download."
        ? "success"
        : message === PUBLISHING
          ? "progress"
          : "info",
    );
  }, [message]);
  const label = staleRevision
    ? null
    : request && !renew
      ? /*i18n*/ "Retry publication"
      : renew
        ? /*i18n*/ "Publish current saved version"
        : /*i18n*/ "Publish saved version for download";
  return (
    <>
      {!compact && message && (
        <Alert
          severity={
            message === /*i18n*/ "Published for download." ? "success" : "info"
          }
        >
          <EditorFeedback message={message} />
        </Alert>
      )}
      {label && (
        <Button
          disabled={!enabled || busy || !loaded}
          aria-label={compact ? t(label) : undefined}
          title={compact ? t(label) : undefined}
          onClick={() =>
            request && !renew ? setAttempt((value) => value + 1) : void start()
          }
        >
          <UiText
            message={
              compact && label !== /*i18n*/ "Retry publication"
                ? /*i18n*/ "Publish"
                : label
            }
          />
        </Button>
      )}
    </>
  );
}
