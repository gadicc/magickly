"use client";

import { StreamLanguage } from "@codemirror/language";
import { pug } from "@codemirror/legacy-modes/mode/pug";
import { type Diagnostic, setDiagnostics } from "@codemirror/lint";
import { type EditorState, Transaction } from "@codemirror/state";
import { Save } from "@mui/icons-material";
import {
  Alert,
  Badge,
  Button,
  IconButton,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { type EditorView, Prec, useCodeMirror } from "@uiw/react-codemirror";
import Split from "@uiw/react-split";
import pugLex from "pug-lexer";
import pugParse from "pug-parser";
import React from "react";
import { downloadRitualRecovery } from "@/doc/drafts";
import { toJrt } from "@/doc/prepare";
import {
  sendRitualPublication,
  sendSqlRitualWrite,
} from "@/doc/sqlEditorClient";
import {
  SQL_RITUAL_WRITE_MESSAGES,
  type SqlRitualWriteRequest,
  type SqlRitualWriteResult,
} from "@/doc/sqlWriteContract";
import { useDraftDeparture } from "@/doc/useDraftDeparture";
import { parseRitualFileLocator } from "@/files/ritualFileLocator";
import EditorFeedback from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { createUuidV7 } from "@/lib/ids";
import { getBrowserOfflineRuntime } from "@/offline/browserRuntime";
import type { OfflineOperation } from "@/offline/lifecycle";
import { failedRitualPublication } from "@/offline/ritualPublicationContract";
import {
  clearCreationPublicationHandoff,
  creationPublicationHandoffKey,
  readCreationPublicationHandoff,
} from "@/offline/ritualPublicationHandoff";
import { syncOfflineRitualSource } from "@/offline/ritualSourceSync";
import type {
  DraftInput,
  OfflineDraft,
  PublicationOutboxBinding,
  SourceSnapshot,
} from "@/offline/storage";
import type { DocNode } from "@/schemas";
import DocRender from "../DocRender";
import { checkSrc } from "./checkSrc";
import {
  capturePreview,
  type PreviewPresentation,
  restorePreview,
} from "./previewResume";
import SourceMapConsumer from "./SourceMapConsumer";
import scripts from "./scripts";
import { shortcutHighlighters, transformAndMapShortcuts } from "./shortcuts";

const extensions = [
  StreamLanguage.define(pug),
  ...shortcutHighlighters.map(Prec.highest),
];
const emptyDoc = (): DocNode => ({ type: "root", children: [] });

type Display =
  | { kind: "loading" | "locked" | "unavailable"; ritualId: string }
  | {
      kind: "ready";
      ritualId: string;
      title: string;
      draft: OfflineDraft;
      doc: DocNode;
    };

type ScriptHandle = {
  onChange(value: string, update?: unknown): void;
  value: string;
  transformed: string;
  run(script: string): void;
  view?: EditorView;
};

type ResumePresentation = {
  ownerId: string;
  epoch: string;
  ritualId: string;
  draftId: string;
  source: string;
  state: EditorState;
  scroll: ReturnType<EditorView["scrollSnapshot"]>;
  sourceTop: number;
  sourceLeft: number;
  doc: DocNode;
  rootTop: number;
  rootLeft: number;
  preview: PreviewPresentation;
};

function toPos(value: string, line: number, column: number) {
  let position = 0;
  for (let index = 0; index < line - 1; index++)
    position = value.indexOf("\n", position) + 1;
  return position + column - 1;
}

function unavailableResult(): SqlRitualWriteResult {
  return {
    ok: false,
    code: "UNAVAILABLE",
    message: SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
    retryable: true,
  };
}
function samePublication(
  left: PublicationOutboxBinding | null,
  right: PublicationOutboxBinding,
) {
  return (
    left?.parentWriteOperationId === right.parentWriteOperationId &&
    left.request.operationId === right.request.operationId
  );
}

export default function SqlDocEdit({ ritualId }: { ritualId: string }) {
  const { t: translateUi } = useUiLanguage();

  const [display, setDisplay] = React.useState<Display>({
    kind: "loading",
    ritualId,
  });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [publicationNotice, setPublicationNotice] = React.useState<{
    kind: "queued" | "completed" | "error";
    message: string;
  } | null>(null);
  const [assetLocator, setAssetLocator] = React.useState("");
  const runtimeRef = React.useRef<ReturnType<
    typeof getBrowserOfflineRuntime
  > | null>(null);
  const registrationRef = React.useRef<ReturnType<
    ReturnType<typeof getBrowserOfflineRuntime>["coordinator"]["register"]
  > | null>(null);
  const sourceRef = React.useRef<SourceSnapshot | null>(null);
  const titleRef = React.useRef("Ritual editor");
  const draftRef = React.useRef<OfflineDraft | null>(null);
  const unpersistedDraft = React.useRef<OfflineDraft | null>(null);
  const pendingDraftWrites = React.useRef(new Set<Promise<unknown>>());
  const pendingRef = React.useRef<Extract<
    SqlRitualWriteRequest,
    { kind: "save" }
  > | null>(null);
  const publicationRef = React.useRef<PublicationOutboxBinding | null>(null);
  const expiredPublicationRef = React.useRef<PublicationOutboxBinding | null>(
    null,
  );
  const [renewalAvailable, setRenewalAvailable] = React.useState(false);
  const savingRef = React.useRef(false);
  const exportingRef = React.useRef(false);
  const publishingRef = React.useRef(false);
  const visibleRef = React.useRef(false);
  const generation = React.useRef(0);
  const compilationGeneration = React.useRef(0);
  const viewRef = React.useRef<EditorView | undefined>(undefined);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const previewRef = React.useRef<HTMLDivElement | null>(null);
  const displayRef = React.useRef(display);
  displayRef.current = display;
  // Held only across visibility/focus checks, never used as an access grant.
  const resumeRef = React.useRef<ResumePresentation | null>(null);
  const restoreRef = React.useRef<ResumePresentation | null>(null);
  const previewRestoreRef = React.useRef<ReturnType<
    typeof restorePreview
  > | null>(null);
  const sourceRestoreRef = React.useRef<{
    view: EditorView;
    saved: ResumePresentation;
    pending(): boolean;
    stop(): void;
  } | null>(null);
  const synchronizingViewRef = React.useRef(false);
  const compileTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const persistTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const scriptRef = React.useRef<ScriptHandle | null>(null);
  const syncRef = React.useRef<() => Promise<void>>(async () => {});
  const publishRef = React.useRef<() => Promise<void>>(async () => {});

  const showScriptHandle = React.useCallback((source: string) => {
    const handle = scriptRef.current;
    if (!handle) return;
    handle.value = source;
    handle.transformed = "";
    handle.view = viewRef.current;
    (window as Window & { doc?: Partial<ScriptHandle> }).doc = handle;
  }, []);

  const hideScriptHandle = React.useCallback(() => {
    const handle = scriptRef.current;
    if (!handle) return;
    const scriptingWindow = window as Window & { doc?: Partial<ScriptHandle> };
    if (scriptingWindow.doc === handle) delete scriptingWindow.doc;
    handle.value = "";
    handle.transformed = "";
    handle.view = undefined;
  }, []);

  const updateDraft = React.useCallback((draft: OfflineDraft) => {
    draftRef.current = draft;
    setDisplay((current) =>
      current.kind === "ready" ? { ...current, draft } : current,
    );
  }, []);

  const preserveWithRuntime = React.useCallback(
    async (
      runtime: ReturnType<typeof getBrowserOfflineRuntime>,
      captured: OfflineDraft,
    ) => {
      const input: DraftInput = {
        ownerId: captured.ownerId,
        ritualId: captured.ritualId,
        id: captured.id,
        source: captured.source,
        savedSource: captured.savedSource,
        expectedRevisionId: captured.expectedRevisionId,
        expectedVersion: captured.expectedVersion,
        updatedAtMs: captured.updatedAtMs,
      };
      const stored = await runtime.repository.preserveDraft(
        input,
        captured.localVersion,
      );
      const persisted: OfflineDraft = {
        ...captured,
        id: stored.id,
        localVersion: stored.localVersion,
        conflictOf: stored.conflict ? captured.id : captured.conflictOf,
      };
      const current = draftRef.current;
      if (
        current?.id === captured.id &&
        current.source === captured.source &&
        current.updatedAtMs === captured.updatedAtMs
      )
        updateDraft({ ...current, ...persisted });
      return persisted;
    },
    [updateDraft],
  );

  const persist = React.useCallback(
    async (captured: OfflineDraft) => {
      const runtime = runtimeRef.current;
      if (!runtime) throw new Error("Offline ritual storage is unavailable");
      const attempt = preserveWithRuntime(runtime, captured);
      pendingDraftWrites.current.add(attempt);
      try {
        const result = await attempt;
        if (unpersistedDraft.current === captured)
          unpersistedDraft.current = null;
        return result;
      } finally {
        pendingDraftWrites.current.delete(attempt);
      }
    },
    [preserveWithRuntime],
  );

  useDraftDeparture({
    pending: () =>
      Boolean(
        unpersistedDraft.current ||
          pendingDraftWrites.current.size ||
          runtimeRef.current?.recovery.state.pending,
      ),
    flush: async () => {
      clearTimeout(persistTimer.current);
      await Promise.all([...pendingDraftWrites.current]);
      const marker = unpersistedDraft.current;
      const current = draftRef.current;
      if (marker && current) {
        await persist(current);
        if (unpersistedDraft.current === marker)
          unpersistedDraft.current = null;
      }
      const recovery = runtimeRef.current?.recovery;
      if (recovery?.state.pending) {
        await recovery.retry();
        if (recovery.state.pending)
          throw new Error(/*i18n*/ "Local recovery could not be persisted.");
      }
    },
    failed: () =>
      setError(
        /*i18n*/ "Local draft storage is unavailable. Keep this tab open and download recovery.",
      ),
  });

  const compile = React.useCallback((value: string) => {
    const currentGeneration = generation.current;
    const currentCompilation = ++compilationGeneration.current;
    clearTimeout(compileTimer.current);
    compileTimer.current = setTimeout(async () => {
      let consumer: Awaited<InstanceType<typeof SourceMapConsumer>> | undefined;
      try {
        const { transformed, sourceMap } =
          await transformAndMapShortcuts(value);
        if (
          !visibleRef.current ||
          generation.current !== currentGeneration ||
          compilationGeneration.current !== currentCompilation
        )
          return;
        // @ts-expect-error The installed source-map consumer accepts this generated map.
        consumer = await new SourceMapConsumer(sourceMap);
        if (
          !visibleRef.current ||
          generation.current !== currentGeneration ||
          compilationGeneration.current !== currentCompilation
        )
          return;
        if (scriptRef.current) scriptRef.current.transformed = transformed;
        const parsed = pugParse(pugLex(transformed), { src: transformed });
        const diagnostics = checkSrc(parsed, consumer).map((item) => ({
          ...item,
          from: toPos(value, item.from.line, item.from.column),
          to: toPos(value, item.to.line, item.to.column),
        }));
        const view = viewRef.current;
        view?.dispatch(setDiagnostics(view.state, diagnostics));
        const doc = toJrt(parsed) as unknown as DocNode;
        setDisplay((current) =>
          current.kind === "ready" ? { ...current, doc } : current,
        );
        setError(null);
      } catch (failure) {
        if (
          !visibleRef.current ||
          generation.current !== currentGeneration ||
          compilationGeneration.current !== currentCompilation
        )
          return;
        const message =
          failure instanceof Error ? failure.message : "Invalid source";
        const match = message.match(
          /^Pug:(?<line>\d+):(?<column>\d+)\n(?<inline>[\s\S]+?)\n\n(?<message>.+)$/,
        );
        if (match?.groups && consumer) {
          const original = consumer.originalPositionFor({
            line: Number(match.groups.line),
            column: Number(match.groups.column),
          });
          const position = toPos(
            value,
            original.line ?? Number(match.groups.line),
            original.column ?? Number(match.groups.column),
          );
          const diagnostics: Diagnostic[] = [
            {
              from: position,
              to: position,
              message: match.groups.message,
              severity: "error",
            },
          ];
          const view = viewRef.current;
          view?.dispatch(setDiagnostics(view.state, diagnostics));
        } else setError(message);
      } finally {
        consumer?.destroy();
      }
    }, 300);
  }, []);

  const onChange = React.useCallback(
    (value: string) => {
      if (synchronizingViewRef.current) return;
      if (!visibleRef.current) return;
      const current = draftRef.current;
      if (!current) return;
      if (scriptRef.current) scriptRef.current.value = value;
      const next = { ...current, source: value, updatedAtMs: Date.now() };
      unpersistedDraft.current = next;
      updateDraft(next);
      clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(() => {
        void persist(next).catch(() =>
          setError(
            /*i18n*/ "Local draft storage is unavailable. Keep this tab open and download recovery.",
          ),
        );
      }, 500);
      compile(value);
    },
    [compile, persist, updateDraft],
  );

  const { setContainer, view } = useCodeMirror({
    theme: "dark",
    extensions,
    onChange,
    height: "100%",
    width: "100%",
  });
  viewRef.current = view;
  // uiw creates its view after the container commit. Hydrate only after
  // rechecking live capability refs, and compile the authorized load separately.
  const displayedDraft =
    display.kind === "ready" && display.ritualId === ritualId
      ? display.draft
      : null;
  React.useLayoutEffect(() => {
    if (!view) return;
    const currentDraft = draftRef.current;
    const source =
      visibleRef.current &&
      displayedDraft &&
      currentDraft?.id === displayedDraft.id &&
      currentDraft.ritualId === ritualId
        ? currentDraft.source
        : "";
    const restore = restoreRef.current;
    if (visibleRef.current && displayedDraft && restore) {
      restoreRef.current = null;
      synchronizingViewRef.current = true;
      try {
        view.setState(restore.state);
        sourceRestoreRef.current?.stop();
        // CM applies its snapshot during a later measurement. IdentityBridge
        // can reclose the view before then; retain the original target until
        // the scroll event confirms it or the user interacts.
        const scroller = view.scrollDOM;
        const events = [
          "wheel",
          "touchstart",
          "pointerdown",
          "keydown",
        ] as const;
        let stopped = false;
        const stop = () => {
          stopped = true;
          scroller.removeEventListener("scroll", check);
          for (const event of events) scroller.removeEventListener(event, stop);
        };
        const check = () => {
          if (
            !stopped &&
            Math.abs(scroller.scrollTop - restore.sourceTop) < 1 &&
            Math.abs(scroller.scrollLeft - restore.sourceLeft) < 1
          )
            stop();
        };
        scroller.addEventListener("scroll", check);
        for (const event of events)
          scroller.addEventListener(event, stop, { passive: true });
        sourceRestoreRef.current = {
          view,
          saved: restore,
          pending: () => !stopped,
          stop,
        };
        view.dispatch({ effects: restore.scroll });
        check();
        if (rootRef.current) {
          rootRef.current.scrollTop = restore.rootTop;
          rootRef.current.scrollLeft = restore.rootLeft;
        }
        if (previewRef.current) {
          previewRestoreRef.current?.stop();
          previewRestoreRef.current = restorePreview(
            previewRef.current,
            restore.preview,
          );
        }
      } finally {
        synchronizingViewRef.current = false;
      }
      return;
    }
    if (view.state.doc.toString() === source) return;
    synchronizingViewRef.current = true;
    try {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: source },
        annotations: Transaction.addToHistory.of(false),
      });
    } finally {
      synchronizingViewRef.current = false;
    }
  }, [displayedDraft, ritualId, view]);

  const load = React.useCallback(
    async (operation: OfflineOperation) => {
      const runtime = runtimeRef.current;
      const account = runtime?.coordinator.state.account;
      if (!runtime || !account) return;
      try {
        const heldSource = sourceRef.current;
        const source =
          (heldSource?.ownerId === account.ownerId &&
          heldSource.ritualId === ritualId
            ? heldSource
            : null) ??
          (await runtime.repository.readInstalledSource(account, ritualId));
        if (!source || operation.signal.aborted) return;
        let handoffWarning: string | null = null;
        try {
          const handoffKey = creationPublicationHandoffKey(
            account.ownerId,
            ritualId,
          );
          const serialized = localStorage.getItem(handoffKey);
          const handoff = readCreationPublicationHandoff(
            localStorage,
            account.ownerId,
            ritualId,
          );
          if (serialized && !handoff)
            handoffWarning =
              /*i18n*/ "The retained creation publication is invalid. Preserve browser recovery and retry from the creation page.";
          if (handoff) {
            await runtime.repository.enqueuePublication(
              account,
              handoff.value.write,
              handoff.value.result,
              handoff.value.publication,
            );
            clearCreationPublicationHandoff(
              localStorage,
              handoff.value,
              handoff.serialized,
            );
          }
        } catch {
          handoffWarning =
            /*i18n*/ "The acknowledged creation is saved, but its publication could not be moved into durable offline storage. Retry when browser storage is available.";
        }
        const [storedDrafts, pending, publication, expiredPublication] =
          await Promise.all([
            runtime.repository.listDrafts(account, ritualId),
            runtime.repository.readRetriableSave(account, ritualId),
            runtime.repository.readRetriablePublication(account, ritualId),
            runtime.repository.readExpiredPublication(account, ritualId),
          ]);
        if (!storedDrafts || operation.signal.aborted) return;
        sourceRef.current = source;
        titleRef.current = source.title;
        pendingRef.current = pending;
        publicationRef.current = publication;
        expiredPublicationRef.current = expiredPublication;
        const heldDraft = draftRef.current;
        let draft =
          (heldDraft?.ownerId === account.ownerId &&
          heldDraft.ritualId === ritualId
            ? heldDraft
            : null) ??
          (pending
            ? storedDrafts.find(
                (candidate) =>
                  candidate.expectedRevisionId === pending.expectedRevisionId &&
                  candidate.expectedVersion === pending.expectedVersion &&
                  candidate.source === pending.source,
              )
            : null) ??
          storedDrafts.find(
            (candidate) => candidate.source !== candidate.savedSource,
          ) ??
          storedDrafts.find(
            (candidate) =>
              candidate.expectedRevisionId === source.revisionId &&
              candidate.expectedVersion === source.parentVersion,
          ) ??
          null;
        if (!draft && pending) {
          const input: DraftInput = {
            ownerId: account.ownerId,
            ritualId,
            id: createUuidV7(),
            source: pending.source,
            savedSource:
              pending.expectedRevisionId === source.revisionId &&
              pending.expectedVersion === source.parentVersion
                ? source.source
                : pending.source,
            expectedRevisionId: pending.expectedRevisionId,
            expectedVersion: pending.expectedVersion,
            updatedAtMs: Date.now(),
          };
          const stored = await runtime.repository.preserveDraft(input, null);
          draft = {
            ...input,
            id: stored.id,
            localVersion: stored.localVersion,
            conflictOf: null,
          };
        }
        if (!draft) {
          const input: DraftInput = {
            ownerId: account.ownerId,
            ritualId,
            id: createUuidV7(),
            source: source.source,
            savedSource: source.source,
            expectedRevisionId: source.revisionId,
            expectedVersion: source.parentVersion,
            updatedAtMs: Date.now(),
          };
          const stored = await runtime.repository.preserveDraft(input, null);
          draft = {
            ...input,
            id: stored.id,
            localVersion: stored.localVersion,
            conflictOf: null,
          };
        }
        runtime.coordinator.commit(operation, () => {
          const held = resumeRef.current;
          const resume =
            held?.ownerId === account.ownerId &&
            held.epoch === account.epoch &&
            held.ritualId === ritualId &&
            held.draftId === draft.id &&
            held.source === draft.source
              ? held
              : null;
          resumeRef.current = null;
          restoreRef.current = resume;
          visibleRef.current = true;
          draftRef.current = draft;
          setDisplay({
            kind: "ready",
            ritualId,
            title: source.title,
            draft,
            doc: resume?.doc ?? emptyDoc(),
          });
          setError(
            handoffWarning ??
              (draft.expectedRevisionId !== source.revisionId ||
              draft.expectedVersion !== source.parentVersion
                ? /*i18n*/ "This retained draft is based on an earlier revision. Keep it for recovery and merge it with the current source before saving."
                : null),
          );
          setPublicationNotice(
            publication
              ? {
                  kind: "queued",
                  message:
                    /*i18n*/ "The saved version is queued for publication and can be retried with the same request ID.",
                }
              : expiredPublication
                ? {
                    kind: "error",
                    message:
                      /*i18n*/ "The previous publication attempt expired. Start a new attempt for this unchanged saved version.",
                  }
                : null,
          );
          setRenewalAvailable(expiredPublication !== null);
          showScriptHandle(draft.source);
          compile(draft.source);
          if (publication)
            queueMicrotask(() => {
              void publishRef.current();
            });
        });
      } catch {
        if (!visibleRef.current) setDisplay({ kind: "unavailable", ritualId });
      } finally {
        runtime.coordinator.finish(operation);
      }
    },
    [compile, ritualId, showScriptHandle],
  );

  React.useEffect(() => {
    let disposed = false;
    let runtime: ReturnType<typeof getBrowserOfflineRuntime>;
    try {
      runtime = getBrowserOfflineRuntime();
      runtimeRef.current = runtime;
    } catch {
      setDisplay({ kind: "unavailable", ritualId });
      return;
    }
    let registration: ReturnType<typeof runtime.coordinator.register> | null =
      null;
    let activeSync: Promise<void> | null = null;
    let syncPending = false;
    let unsubscribeState = () => {};
    const runSync = () => {
      if (!registration || disposed) return Promise.resolve();
      if (activeSync) return activeSync;
      const operation = (async () => {
        try {
          const result = await syncOfflineRitualSource(
            runtime,
            registration,
            ritualId,
            fetch,
            (installed) => {
              if (disposed || installed.snapshot.ritualId !== ritualId) return;
              sourceRef.current = installed.snapshot;
              titleRef.current = installed.snapshot.title;
            },
            requestSync,
          );
          if (!result && !disposed && !visibleRef.current)
            setDisplay({ kind: "unavailable", ritualId });
        } catch {
          if (!disposed && !visibleRef.current)
            setDisplay({ kind: "unavailable", ritualId });
        } finally {
          activeSync = null;
          if (syncPending) queueMicrotask(attemptPendingSync);
        }
      })();
      activeSync = operation;
      return operation;
    };
    const attemptPendingSync = () => {
      if (
        !syncPending ||
        activeSync ||
        disposed ||
        !registration ||
        document.visibilityState !== "visible" ||
        runtime.coordinator.state.phase !== "ready" ||
        !runtime.coordinator.state.account
      )
        return;
      syncPending = false;
      void runSync();
    };
    const requestSync = () => {
      syncPending = true;
      queueMicrotask(attemptPendingSync);
    };
    const syncAfterSave = async () => {
      // A pre-existing check may reflect the source before this save. Await it,
      // then make one fresh attempt before publication when the account is ready.
      if (activeSync) await activeSync;
      if (disposed || !registration) return;
      if (
        runtime.coordinator.state.phase !== "ready" ||
        !runtime.coordinator.state.account
      ) {
        requestSync();
        return;
      }
      await runSync();
    };
    syncRef.current = syncAfterSave;
    void (async () => {
      try {
        await runtime.start();
        if (disposed) return;
        await runtime.refreshVerifiedAccount();
        if (disposed) return;
        unsubscribeState = runtime.subscribeState(() => {
          attemptPendingSync();
        });
        registration = runtime.coordinator.register({
          ritualId,
          capability: "source",
          captureRecovery: () => {
            const captured = draftRef.current;
            if (!captured || captured.source === captured.savedSource)
              return null;
            const recovery = structuredClone(captured);
            return {
              persist: async () => {
                await preserveWithRuntime(runtime, recovery);
              },
            };
          },
          hide: (reason) => {
            if (reason === "account") syncPending = true;
            // IdentityBridge re-verifies the account on visibility return;
            // another tab may broadcast the same persisted account/lease.
            const transient =
              reason === "hidden" ||
              reason === "resume" ||
              reason === "account" ||
              reason === "change";
            const account = runtime.coordinator.state.account;
            const currentDraft = draftRef.current;
            const currentView = viewRef.current;
            const currentDisplay = displayRef.current;
            if (
              transient &&
              visibleRef.current &&
              currentView &&
              account &&
              currentDraft &&
              currentDraft.ownerId === account.ownerId &&
              currentDraft.ritualId === ritualId &&
              currentView.state.doc.toString() === currentDraft.source &&
              currentDisplay.kind === "ready"
            ) {
              const pendingScroll = sourceRestoreRef.current;
              const scroll =
                pendingScroll?.pending() &&
                pendingScroll.view === currentView &&
                pendingScroll.saved.draftId === currentDraft.id &&
                pendingScroll.saved.source === currentDraft.source
                  ? pendingScroll.saved
                  : null;
              resumeRef.current = {
                ...account,
                ritualId,
                draftId: currentDraft.id,
                source: currentDraft.source,
                state: currentView.state,
                scroll: scroll?.scroll ?? currentView.scrollSnapshot(),
                sourceTop: scroll?.sourceTop ?? currentView.scrollDOM.scrollTop,
                sourceLeft:
                  scroll?.sourceLeft ?? currentView.scrollDOM.scrollLeft,
                // The preview may lag a just-typed edit. Keep its existing
                // height until compilation catches up, so scroll cannot clamp.
                doc: currentDisplay.doc,
                rootTop: rootRef.current?.scrollTop ?? 0,
                rootLeft: rootRef.current?.scrollLeft ?? 0,
                preview: previewRestoreRef.current?.pending()
                  ? previewRestoreRef.current.saved
                  : capturePreview(previewRef.current),
              };
            } else if (transient && restoreRef.current) {
              // Focus/pageshow can interrupt before uiw creates its new view.
              resumeRef.current = restoreRef.current;
            } else if (!transient) resumeRef.current = null;
            restoreRef.current = null;
            previewRestoreRef.current?.stop();
            previewRestoreRef.current = null;
            sourceRestoreRef.current?.stop();
            sourceRestoreRef.current = null;
            visibleRef.current = false;
            generation.current++;
            compilationGeneration.current++;
            clearTimeout(compileTimer.current);
            clearTimeout(persistTimer.current);
            setDisplay({ kind: "locked", ritualId });
            setError(null);
            setPublicationNotice(null);
            setAssetLocator("");
            hideScriptHandle();
            currentView?.dispatch({
              changes: {
                from: 0,
                to: currentView.state.doc.length,
                insert: "",
              },
            });
            sourceRef.current = null;
            titleRef.current = "Ritual editor";
            draftRef.current = null;
            unpersistedDraft.current = null;
            pendingRef.current = null;
            publicationRef.current = null;
            expiredPublicationRef.current = null;
            setRenewalAvailable(false);
          },
          available: () => {
            const operation = registration?.begin();
            if (operation) void load(operation);
          },
        });
        registrationRef.current = registration;
        requestSync();
      } catch {
        if (!disposed) setDisplay({ kind: "unavailable", ritualId });
      }
    })();
    const online = requestSync;
    window.addEventListener("online", online);
    return () => {
      disposed = true;
      syncPending = false;
      visibleRef.current = false;
      generation.current++;
      compilationGeneration.current++;
      clearTimeout(compileTimer.current);
      clearTimeout(persistTimer.current);
      window.removeEventListener("online", online);
      unsubscribeState();
      registration?.dispose();
      registrationRef.current = null;
      syncRef.current = async () => {};
      hideScriptHandle();
      runtimeRef.current = null;
      resumeRef.current = null;
      restoreRef.current = null;
      previewRestoreRef.current?.stop();
      previewRestoreRef.current = null;
      sourceRestoreRef.current?.stop();
      sourceRestoreRef.current = null;
    };
  }, [hideScriptHandle, load, preserveWithRuntime, ritualId]);

  React.useEffect(() => {
    const handle: ScriptHandle = {
      value: draftRef.current?.source ?? "",
      transformed: "",
      view,
      onChange,
      run(name) {
        if (!visibleRef.current || !handle.view) return;
        const script = scripts[name];
        if (!script) throw new Error(`Script ${name} not found in scripts.ts`);
        script(handle as never);
      },
    };
    scriptRef.current = handle;
    const scriptingWindow = window as Window & { doc?: Partial<ScriptHandle> };
    if (visibleRef.current) showScriptHandle(draftRef.current?.source ?? "");
    return () => {
      if (scriptingWindow.doc === handle) delete scriptingWindow.doc;
      if (scriptRef.current === handle) scriptRef.current = null;
      handle.value = "";
      handle.transformed = "";
      handle.view = undefined;
    };
  }, [onChange, showScriptHandle, view]);

  const publish = React.useCallback(async () => {
    const runtime = runtimeRef.current;
    const registration = registrationRef.current;
    const account = runtime?.coordinator.state.account;
    const binding = publicationRef.current;
    const request = binding?.request;
    if (!runtime || !account || !binding || !request || publishingRef.current)
      return;
    if (
      request.expectedActorId !== account.ownerId ||
      request.ritualId !== ritualId
    )
      return;
    const operation = registration?.begin();
    if (!operation) {
      setPublicationNotice({
        kind: "error",
        message:
          /*i18n*/ "Ritual source is locked. Reconnect before publishing.",
      });
      return;
    }
    publishingRef.current = true;
    setPublishing(true);
    setPublicationNotice({
      kind: "queued",
      message: /*i18n*/ "Publishing the saved version for download...",
    });
    try {
      await runtime.repository.resumeAuthenticatedPublication(account, binding);
      if (operation.signal.aborted) return;
      const claim = await runtime.repository.claimPublication(account, binding);
      if (!claim)
        throw new Error(
          /*i18n*/ "The retained publication is currently unavailable. Reconnect and retry.",
        );
      const result =
        (await sendRitualPublication(request, operation.signal)) ??
        failedRitualPublication("UNAVAILABLE");
      const settled = await runtime.repository.settlePublication(claim, result);
      if (!settled)
        throw new Error(
          /*i18n*/ "The publication result could not be retained safely. Retry the same request.",
        );
      if (result.ok) {
        runtime.coordinator.commit(operation, () => {
          if (samePublication(publicationRef.current, binding)) {
            publicationRef.current = null;
            expiredPublicationRef.current = null;
            setRenewalAvailable(false);
            setPublicationNotice({
              kind: "completed",
              message:
                /*i18n*/ "Published for download. Open the ritual reader to download it for offline use.",
            });
          }
        });
        return;
      }
      const mayRetry =
        result.retryable ||
        result.code === "AUTH_REQUIRED" ||
        result.code === "ACTOR_CHANGED";
      runtime.coordinator.commit(operation, () => {
        if (samePublication(publicationRef.current, binding)) {
          if (!mayRetry) publicationRef.current = null;
          if (result.code === "EXPIRED") {
            expiredPublicationRef.current = binding;
            setRenewalAvailable(true);
          } else if (!mayRetry) {
            expiredPublicationRef.current = null;
            setRenewalAvailable(false);
          }
          setPublicationNotice({
            kind: mayRetry ? "queued" : "error",
            message:
              result.code === "EXPIRED"
                ? /*i18n*/ "This publication attempt expired. Start a new attempt for this unchanged saved version."
                : result.message,
          });
        }
      });
    } catch (failure) {
      runtime.coordinator.commit(operation, () => {
        if (samePublication(publicationRef.current, binding))
          setPublicationNotice({
            kind: "error",
            message:
              failure instanceof Error
                ? failure.message
                : /*i18n*/ "The retained publication is unavailable. Retry the same request.",
          });
      });
    } finally {
      runtime.coordinator.finish(operation);
      publishingRef.current = false;
      setPublishing(false);
      if (
        publicationRef.current &&
        !samePublication(publicationRef.current, binding)
      )
        queueMicrotask(() => {
          void publishRef.current();
        });
    }
  }, [ritualId]);
  publishRef.current = publish;

  const renewPublication = React.useCallback(async () => {
    const runtime = runtimeRef.current;
    const registration = registrationRef.current;
    const account = runtime?.coordinator.state.account;
    const binding = expiredPublicationRef.current;
    const source = sourceRef.current;
    if (!runtime || !account || !binding || !source || publishingRef.current)
      return;
    const request = binding.request;
    if (
      request.expectedActorId !== account.ownerId ||
      request.ritualId !== ritualId ||
      source.ownerId !== account.ownerId ||
      source.ritualId !== ritualId ||
      source.revisionId !== request.expectedRevisionId ||
      source.parentVersion !== request.expectedVersion
    ) {
      setPublicationNotice({
        kind: "error",
        message:
          /*i18n*/ "This saved version is no longer current. Reload the source before starting another publication attempt.",
      });
      return;
    }
    const operation = registration?.begin();
    if (!operation) {
      setPublicationNotice({
        kind: "error",
        message:
          /*i18n*/ "Ritual source is locked. Reconnect before starting another publication attempt.",
      });
      return;
    }
    publishingRef.current = true;
    setPublishing(true);
    setPublicationNotice({
      kind: "queued",
      message: /*i18n*/ "Preparing a new publication attempt...",
    });
    let publishRenewed = false;
    try {
      const renewed = await runtime.repository.renewExpiredPublication(
        account,
        binding,
      );
      if (operation.signal.aborted) return;
      if (
        !renewed ||
        renewed.parentWriteOperationId !== binding.parentWriteOperationId ||
        renewed.request.operationId === binding.request.operationId ||
        renewed.request.expectedActorId !== request.expectedActorId ||
        renewed.request.ritualId !== request.ritualId ||
        renewed.request.expectedRevisionId !== request.expectedRevisionId ||
        renewed.request.expectedVersion !== request.expectedVersion
      )
        throw new Error(
          /*i18n*/ "The expired attempt could not be renewed for the current saved version. Refresh source access and retry, or ask an administrator to publish it.",
        );
      runtime.coordinator.commit(operation, () => {
        if (
          samePublication(expiredPublicationRef.current, binding) &&
          publicationRef.current === null
        ) {
          expiredPublicationRef.current = null;
          setRenewalAvailable(false);
          publicationRef.current = renewed;
          setPublicationNotice({
            kind: "queued",
            message:
              /*i18n*/ "The new publication attempt is retained and ready to send.",
          });
          publishRenewed = true;
        }
      });
    } catch (failure) {
      runtime.coordinator.commit(operation, () => {
        if (samePublication(expiredPublicationRef.current, binding))
          setPublicationNotice({
            kind: "error",
            message:
              failure instanceof Error
                ? failure.message
                : /*i18n*/ "The expired attempt could not be renewed. Refresh source access and retry, or ask an administrator to publish it.",
          });
      });
    } finally {
      runtime.coordinator.finish(operation);
      publishingRef.current = false;
      setPublishing(false);
      if (publishRenewed)
        queueMicrotask(() => {
          void publishRef.current();
        });
    }
  }, [ritualId]);

  const save = React.useCallback(async () => {
    const runtime = runtimeRef.current;
    const registration = registrationRef.current;
    const account = runtime?.coordinator.state.account;
    const current = draftRef.current;
    if (!runtime || !account || !current || savingRef.current) return;
    if (current.source === current.savedSource && !pendingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const operation = registration?.begin();
    if (!operation) {
      savingRef.current = false;
      setSaving(false);
      setError(/*i18n*/ "Ritual source is locked. Reconnect before saving.");
      return;
    }
    let publishAfterSave = false;
    try {
      await persist(current);
      if (operation.signal.aborted) return;
      const request =
        pendingRef.current ??
        ({
          version: 2,
          kind: "save",
          operationId: createUuidV7(),
          expectedActorId: account.ownerId,
          ritualId,
          expectedRevisionId: current.expectedRevisionId,
          expectedVersion: current.expectedVersion,
          source: current.source,
        } satisfies Extract<SqlRitualWriteRequest, { kind: "save" }>);
      pendingRef.current = request;
      await runtime.repository.enqueueSave(account, request);
      await runtime.repository.resumeAuthenticatedSave(
        account,
        ritualId,
        request.operationId,
      );
      const claim = await runtime.repository.claimSave(
        account,
        ritualId,
        request.operationId,
      );
      if (!claim)
        throw new Error(/*i18n*/ "The retained save is currently unavailable.");
      const result =
        (await sendSqlRitualWrite(request, operation.signal)) ??
        unavailableResult();
      const settled = await runtime.repository.settleSave(claim, result);
      if (!settled)
        throw new Error(
          /*i18n*/ "The save result could not be retained safely.",
        );
      if (!result.ok) {
        runtime.coordinator.commit(operation, () => {
          setError(result.message);
          if (
            !result.retryable &&
            result.code !== "NOT_AUTHENTICATED" &&
            result.code !== "ACCOUNT_CHANGED" &&
            pendingRef.current?.operationId === request.operationId
          )
            pendingRef.current = null;
        });
        return;
      }
      let updated: OfflineDraft | null = null;
      runtime.coordinator.commit(operation, () => {
        const latest = draftRef.current;
        if (
          !latest ||
          latest.ownerId !== account.ownerId ||
          latest.ritualId !== ritualId ||
          pendingRef.current?.operationId !== request.operationId
        )
          return;
        pendingRef.current = null;
        updated = {
          ...latest,
          savedSource: request.source,
          expectedRevisionId: result.revisionId,
          expectedVersion: result.version,
          updatedAtMs: Date.now(),
        };
        sourceRef.current = {
          ownerId: account.ownerId,
          ritualId,
          revisionId: result.revisionId,
          parentVersion: result.version,
          title: titleRef.current,
          source: request.source,
        };
        updateDraft(updated);
      });
      if (!updated) return;
      await preserveWithRuntime(runtime, updated);
      if (operation.signal.aborted) return;
      const publication = await runtime.repository.readRetriablePublication(
        account,
        ritualId,
      );
      runtime.coordinator.commit(operation, () => {
        publicationRef.current = publication;
        expiredPublicationRef.current = null;
        setRenewalAvailable(false);
        setPublicationNotice(
          publication
            ? {
                kind: "queued",
                message:
                  /*i18n*/ "The saved version is queued for publication.",
              }
            : {
                kind: "error",
                message:
                  /*i18n*/ "The ritual was saved, but its publication request is unavailable. Reconnect to recover it from durable storage.",
              },
        );
        publishAfterSave = publication !== null;
      });
      if (operation.signal.aborted) return;
      // Refresh the acknowledged source before publication. A failure is caught
      // by the refresh and the durable publication remains independently retryable.
      await syncRef.current();
    } catch (failure) {
      runtime.coordinator.commit(operation, () =>
        setError(
          failure instanceof Error
            ? failure.message
            : SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
        ),
      );
    } finally {
      runtime.coordinator.finish(operation);
      savingRef.current = false;
      setSaving(false);
      if (publishAfterSave)
        queueMicrotask(() => {
          void publishRef.current();
        });
    }
  }, [persist, preserveWithRuntime, ritualId, updateDraft]);

  React.useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key === "s" && event.ctrlKey) {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [save]);

  const downloadRecovery = async () => {
    const runtime = runtimeRef.current;
    const registration = registrationRef.current;
    const account = runtime?.coordinator.state.account;
    const current = draftRef.current;
    if (
      !runtime ||
      !account ||
      !current ||
      current.ownerId !== account.ownerId ||
      current.ritualId !== ritualId ||
      exportingRef.current
    )
      return;
    const operation = registration?.begin();
    if (!operation) {
      setError(
        /*i18n*/ "Ritual source is locked. Reconnect before exporting recovery.",
      );
      return;
    }
    exportingRef.current = true;
    setExporting(true);
    try {
      const preserved = await preserveWithRuntime(
        runtime,
        structuredClone(current),
      );
      if (operation.signal.aborted) return;
      const exported = await runtime.repository.exportDraft(
        account,
        ritualId,
        preserved.id,
      );
      if (!exported) {
        runtime.coordinator.commit(operation, () =>
          setError(
            /*i18n*/ "Ritual recovery is locked. Reconnect with source access before exporting.",
          ),
        );
        return;
      }
      runtime.coordinator.commit(operation, () => {
        if (
          exported.ownerId === account.ownerId &&
          exported.ritualId === ritualId
        )
          downloadRitualRecovery({ draft: exported });
      });
    } catch {
      runtime.coordinator.commit(operation, () =>
        setError(
          /*i18n*/ "Ritual recovery could not be exported safely. Reconnect and retry.",
        ),
      );
    } finally {
      runtime.coordinator.finish(operation);
      exportingRef.current = false;
      setExporting(false);
    }
  };

  const insertAsset = () => {
    const locator = parseRitualFileLocator(assetLocator);
    if (!locator || locator.ritualId !== ritualId) {
      setError(
        /*i18n*/ "Paste the exact source reference for an image attached to this ritual.",
      );
      return;
    }
    const current = draftRef.current;
    if (!current || !visibleRef.current) return;
    const currentView = viewRef.current;
    if (!currentView) {
      setError(
        /*i18n*/ "The source editor is unavailable. Retry after it loads.",
      );
      return;
    }
    const separator =
      current.source.endsWith("\n") || !current.source ? "" : "\n";
    const next = `${current.source}${separator}img(src=${JSON.stringify(assetLocator)})\n`;
    currentView.dispatch({
      changes: { from: 0, to: currentView.state.doc.length, insert: next },
    });
    setAssetLocator("");
  };

  const currentDisplay =
    display.ritualId === ritualId
      ? display
      : ({ kind: "loading", ritualId } as const);
  const dirty =
    currentDisplay.kind === "ready" &&
    currentDisplay.draft.source !== currentDisplay.draft.savedSource;
  if (currentDisplay.kind !== "ready")
    return (
      <div style={{ padding: 16, height: "calc(100vh - 64px)" }}>
        {currentDisplay.kind === "loading" ? (
          <div>
            <UiText message={/*i18n*/ "Loading ritual source..."} />
          </div>
        ) : (
          <Alert severity="info">
            <UiText
              message={
                /*i18n*/ "Ritual source is locked or unavailable. Connect and retry with the authorized account."
              }
            />
          </Alert>
        )}
        {error && (
          <Alert severity="warning">
            <EditorFeedback message={error} />
          </Alert>
        )}
      </div>
    );

  return (
    <div
      ref={rootRef}
      dir="ltr"
      aria-label={translateUi(/*i18n*/ "Ritual editor panes")}
      style={{
        height: "calc(100vh - 64px)",
        maxWidth: "100%",
        overflowX: "hidden",
        overflowY: "auto",
      }}
    >
      <Typography variant="h5" component="h1" sx={{ px: 1, pt: 1 }}>
        {currentDisplay.title}
      </Typography>
      {error && (
        <Alert severity="warning">
          <EditorFeedback message={error} />
        </Alert>
      )}
      {publicationNotice && (
        <Alert
          severity={
            publicationNotice.kind === "completed"
              ? "success"
              : publicationNotice.kind === "queued"
                ? "info"
                : "warning"
          }
        >
          <EditorFeedback message={publicationNotice.message} />
        </Alert>
      )}
      {publicationRef.current && (
        <Button onClick={() => void publish()} disabled={saving || publishing}>
          <UiText
            message={
              publishing
                ? /*i18n*/ "Publishing saved version..."
                : /*i18n*/ "Retry publication"
            }
          />
        </Button>
      )}
      {renewalAvailable && (
        <Button
          onClick={() => void renewPublication()}
          disabled={saving || publishing}
        >
          <UiText
            message={
              publishing
                ? /*i18n*/ "Preparing publication attempt..."
                : /*i18n*/ "Start new publication attempt"
            }
          />
        </Button>
      )}
      {pendingRef.current && (
        <Alert severity="info">
          <UiText
            message={
              /*i18n*/ "Retry keeps the exact retained save request and operation ID."
            }
          />
        </Alert>
      )}
      <Button onClick={() => void downloadRecovery()} disabled={exporting}>
        <UiText
          message={
            exporting
              ? /*i18n*/ "Preparing recovery..."
              : /*i18n*/ "Download recovery"
          }
        />
      </Button>
      <Button href="/upload">
        <UiText message={/*i18n*/ "Attach image"} />
      </Button>
      <TextField
        size="small"
        label={translateUi(/*i18n*/ "Attached image source reference")}
        value={assetLocator}
        disabled={saving}
        onChange={(event) => setAssetLocator(event.target.value)}
      />
      <Button onClick={insertAsset} disabled={saving || !assetLocator}>
        <UiText message={/*i18n*/ "Insert image"} />
      </Button>
      <Split style={{ width: "100%", minWidth: 0, overflow: "hidden" }}>
        <div
          style={{
            width: "50%",
            minWidth: 0,
            height: "100%",
            position: "relative",
          }}
        >
          <div
            ref={setContainer}
            style={{ height: "100%", width: "100%", overflow: "auto" }}
          />
          <Tooltip
            title={translateUi(
              pendingRef.current
                ? /*i18n*/ "Retry pending save"
                : /*i18n*/ "Save",
            )}
          >
            <IconButton
              aria-label={translateUi(
                pendingRef.current
                  ? /*i18n*/ "Retry pending save"
                  : /*i18n*/ "Save ritual",
              )}
              disabled={saving || (!dirty && !pendingRef.current)}
              onClick={() => void save()}
              sx={{ position: "absolute", right: 10, top: 10, color: "#aaa" }}
            >
              <Badge color={dirty ? "error" : "success"} variant="dot">
                <Save />
              </Badge>
            </IconButton>
          </Tooltip>
        </div>
        <div
          ref={previewRef}
          aria-label={translateUi(/*i18n*/ "Ritual preview pane")}
          style={{
            width: "50%",
            minWidth: 100,
            height: "100%",
            overflow: "auto",
          }}
        >
          <DocRender
            doc={currentDisplay.doc}
            wrapWithErrorBoundary={true}
            hallNavigation={false}
            chrome={false}
            scrollPane={previewRef}
          />
        </div>
      </Split>
    </div>
  );
}
