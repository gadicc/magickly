"use client";

import HelpOutlined from "@mui/icons-material/HelpOutlined";
import MoreVert from "@mui/icons-material/MoreVert";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  IconButton,
  Menu,
  MenuItem,
  Snackbar,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { EditorContent, useEditor } from "@tiptap/react";
import React from "react";
import EditorActionButton from "@/doc/EditorActionButton";
import linkedCaret from "@/doc/linkedCaret.module.css";
import { retainsOnlineEditorIdentity } from "@/doc/onlineEditorIdentity";
import { flushPendingEdits } from "@/doc/pendingEdits";
import { RitualLayoutSwitch } from "@/doc/RitualLayoutSwitch";
import RitualSourceEditor from "@/doc/RitualSourceEditor";
import RitualVisualControls, {
  modifierLabel,
} from "@/doc/RitualVisualControls";
import { RitualHallLinkContext } from "@/doc/ritualHallLink";
import {
  revealRitualNode,
  ritualNodeIdAtSelection,
} from "@/doc/ritualPanelFollow";
import { ritualPugTopLevelLines } from "@/doc/ritualPug";
import { ritualPugLineOfId } from "@/doc/ritualPugIds";
import {
  detectRitualSourceDialect,
  parseRitualSource,
  printRitualSource,
  type RitualSourceDialect,
  restoreDraftSourceAnnotations,
  restorePugDraftAnnotations,
} from "@/doc/ritualSource";
import {
  type RitualSourceDiagnostic,
  ritualSourceDiagnostic,
} from "@/doc/ritualSourceDiagnostics";
import SemanticPublication from "@/doc/SemanticPublication";
import {
  type RitualSemanticDocument,
  validateRitualSemantic,
} from "@/doc/semantic";
import {
  clearSemanticDraft,
  confirmSemanticSave,
  loadSemanticDraft,
  type SemanticDraft,
  saveSemanticDraft,
} from "@/doc/semanticDraft";
import { withoutEmptyText } from "@/doc/semanticNormalize";
import {
  fetchSqlRitualSource,
  sendSqlRitualWrite,
} from "@/doc/sqlEditorClient";
import type { SqlRitualWriteRequest } from "@/doc/sqlWriteContract";
import {
  locateVisualIssue,
  normalizeTiptapNodeIds,
  semanticFromTiptap,
  visualRitualState,
} from "@/doc/tiptapRitual";
import { ritualTiptapClientExtensions } from "@/doc/tiptapRitualClient";
import { useDraftDeparture } from "@/doc/useDraftDeparture";
import { useRitualEditorLayout } from "@/doc/useRitualEditorLayout";
import EditorFeedback from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { createUuidV7 } from "@/lib/ids";
import { getBrowserOfflineRuntime } from "@/offline/browserRuntime";
import Link from "@/ui/Link";
import styles from "./SemanticEditor.module.css";
import type { SemanticEditorProps } from "./SemanticEditorShell";
import { useRitualHallLink } from "./useRitualHallLink";

// Loaded on first use: it calls server actions, which the editor's own tests
// and first paint have no need of.
const RitualAccessDialog = React.lazy(() =>
  import("./RitualAccessDialog").catch(() => ({
    // Offline or a stale deployment: say so instead of tearing the editor down.
    default: function RitualAccessUnavailable({
      onClose,
    }: {
      onClose: () => void;
      ritualId?: string;
      actorId?: string;
      open?: boolean;
    }) {
      return (
        <Dialog open onClose={onClose}>
          <DialogContent>
            <UiText
              message={
                /*i18n*/ "Who can read this ritual could not be loaded. Check your connection and try again."
              }
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>
              <UiText message={/*i18n*/ "Close"} />
            </Button>
          </DialogActions>
        </Dialog>
      );
    },
  })),
);

// Loaded on first use, like the access dialog, with the same offline fallback.
const DeleteRitualDialog = React.lazy(() =>
  import("./DeleteRitualDialog").catch(() => ({
    default: function DeleteRitualUnavailable({
      onClose,
    }: {
      onClose: () => void;
      ritualId?: string;
      actorId?: string;
      open?: boolean;
      unsavedChanges?: boolean;
      onDownloadDraft?: () => void;
    }) {
      return (
        <Dialog open onClose={onClose}>
          <DialogContent>
            <UiText
              message={
                /*i18n*/ "Deleting this ritual could not be loaded. Check your connection and try again."
              }
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>
              <UiText message={/*i18n*/ "Close"} />
            </Button>
          </DialogActions>
        </Dialog>
      );
    },
  })),
);

type SaveRequest = Extract<SqlRitualWriteRequest, { kind: "save" }> & {
  version: 2 | 3;
};
interface SourceState {
  text: string;
  dialect: RitualSourceDialect;
  dirty: boolean;
  conflict: boolean;
}
const stringify = (document: RitualSemanticDocument) =>
  JSON.stringify(document, null, 2);

function downloadDraft(draft: SemanticDraft) {
  const blob = new Blob([JSON.stringify(draft, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ritual-draft-${draft.ritualId}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SemanticEditor(props: SemanticEditorProps) {
  const { t: translateUi } = useUiLanguage();

  const [document, setDocument] = React.useState(props.initialDocument);
  const [source, setSource] = React.useState<SourceState>(() => ({
    text: printRitualSource(props.initialDocument),
    dialect: "pug",
    dirty: false,
    conflict: false,
  }));
  const [title, setTitle] = React.useState(props.title);
  const [mode, chooseMode, setMode] = useRitualEditorLayout();
  const [base, setBase] = React.useState({
    revisionId: props.revisionId,
    version: props.parentVersion,
  });
  const [pending, setPending] = React.useState<SaveRequest | null>(null);
  const [stale, setStale] = React.useState<SemanticDraft | null>(null);
  const [manualRecoveryDraft, setManualRecoveryDraft] =
    React.useState<SemanticDraft | null>(null);
  const [reloadRequired, setReloadRequired] = React.useState(false);
  const [recoveryBlocked, setRecoveryBlocked] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [access, setAccess] = React.useState<"checking" | "ready" | "locked">(
    "checking",
  );
  const [lockedMessage, setLockedMessage] = React.useState(
    /*i18n*/ "Editor access changed. Reload to verify this account again.",
  );
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sourceError, setSourceError] =
    React.useState<RitualSourceDiagnostic | null>(null);
  const [sourceComposing, setSourceComposing] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
  const [initialVisual] = React.useState(() =>
    visualRitualState(props.initialDocument),
  );
  const [visualIssue, setVisualIssue] = React.useState(initialVisual.issue);
  const narrow = useMediaQuery("(max-width: 800px)", { noSsr: true });
  // Narrow screens show split as Visual without overwriting the preference.
  // Split on a narrow screen shows Visual, unless the source has an error
  // that only the source panel can show and resolve.
  const narrowSourceProblem =
    source.conflict || (!!sourceError && source.dirty);
  const displayMode = visualIssue
    ? "source"
    : narrow && mode === "split"
      ? narrowSourceProblem
        ? "source"
        : "visual"
      : mode;
  const [saved, setSaved] = React.useState(() => ({
    title: props.title,
    document: stringify(props.initialDocument),
  }));
  const documentJson = React.useMemo(() => stringify(document), [document]);
  // A legacy conversion is itself the change until its first semantic save.
  const unsaved =
    source.dirty ||
    title !== saved.title ||
    documentJson !== saved.document ||
    (props.importedFromLegacy && base.revisionId === props.revisionId);
  // Point at the first structure that keeps the ritual source-only.
  const issueLine = React.useMemo(() => {
    if (!visualIssue) return null;
    const issue = locateVisualIssue(document);
    if (!issue) return null;
    // The parser's own locations are exact while the buffer is the source of
    // the current document; an ID can also appear in links or comments.
    const parsed =
      source.dialect === "pug" && !source.dirty
        ? ritualPugTopLevelLines(source.text)?.[issue.index]
        : undefined;
    if (parsed) return parsed;
    return issue.id ? ritualPugLineOfId(source.text, issue.id) : null;
  }, [visualIssue, document, source.text, source.dialect, source.dirty]);
  // A hall open for editing links its selection with the source caret
  // (plan 064), in both directions.
  const hallLink = useRitualHallLink({ displayMode, source });
  // In split view the other panel follows the caret's node, never its own
  // caret or focus, and only when that node changes.
  const [follow, setFollow] = React.useState<{
    id: string;
    key: number;
  } | null>(null);
  const [reveal, setReveal] = React.useState<{
    line: number;
    key: number;
  } | null>(null);
  const [menuAnchor, setMenuAnchor] = React.useState<HTMLElement | null>(null);
  const [accessOpen, setAccessOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [conversionNotice, setConversionNotice] = React.useState(true);
  const [publicationMessage, setPublicationMessage] = React.useState<
    string | null
  >(null);
  const [publishing, setPublishing] = React.useState(false);
  const onPublicationMessage = React.useCallback(
    (message: string | null, kind: "success" | "progress" | "info") => {
      // Progress belongs in the header status; an alert would shift the panels.
      setPublishing(kind === "progress");
      if (kind === "success")
        setNotice((current) =>
          current === "Saved."
            ? /*i18n*/ "Saved and published for download."
            : message,
        );
      setPublicationMessage(kind === "info" ? message : null);
    },
    [],
  );
  const saveShortcut = React.useRef(() => {});
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key.toLowerCase() === "s" || event.code === "KeyS")
      ) {
        // Never let the browser's Save Page dialog replace a ritual save.
        event.preventDefault();
        saveShortcut.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  React.useEffect(() => {
    // Removing the source panel can interrupt IME without compositionend.
    if (displayMode === "visual") setSourceComposing(false);
  }, [displayMode]);
  const skipPersist = React.useRef(true);
  const liveDraft = React.useRef<SemanticDraft | null>(null);
  const draftScheduled = React.useRef(false);
  const draftWrites = React.useRef<Promise<void>>(Promise.resolve());
  const pendingDraftWrites = React.useRef(0);
  const durableDraft = React.useRef<SemanticDraft | null>(null);
  const recoveryQueue = React.useRef<
    ReturnType<typeof getBrowserOfflineRuntime>["recovery"] | null
  >(null);
  const draftWriteVersion = React.useRef(0);
  const accessGeneration = React.useRef(0);

  const queueDraftWrite = React.useCallback(
    (operation: () => Promise<unknown>) => {
      pendingDraftWrites.current++;
      const next = draftWrites.current.then(operation).finally(() => {
        pendingDraftWrites.current--;
      });
      draftWrites.current = next.then(
        () => {},
        () => {},
      );
      return next;
    },
    [],
  );

  useDraftDeparture({
    pending: () =>
      Boolean(
        manualRecoveryDraft ||
          pendingDraftWrites.current ||
          recoveryQueue.current?.state.pending ||
          (!skipPersist.current &&
            liveDraft.current &&
            liveDraft.current !== durableDraft.current),
      ),
    flush: async () => {
      if (manualRecoveryDraft)
        throw new Error(
          /*i18n*/ "Download the retained recovery draft before leaving.",
        );
      const snapshot = liveDraft.current;
      if (
        !skipPersist.current &&
        snapshot &&
        snapshot !== durableDraft.current
      ) {
        draftWriteVersion.current++;
        draftScheduled.current = false;
        await queueDraftWrite(async () => {
          await saveSemanticDraft(snapshot);
          durableDraft.current = snapshot;
        });
      }
      await draftWrites.current;
      const recovery = recoveryQueue.current;
      if (recovery?.state.pending) {
        await recovery.retry();
        if (recovery.state.pending)
          throw new Error(/*i18n*/ "Local recovery could not be persisted.");
      }
    },
    failed: () =>
      setError(
        /*i18n*/ "Local edits could not be saved. Correct unfinished fields or download recovery before leaving.",
      ),
  });

  const editor = useEditor({
    extensions: ritualTiptapClientExtensions,
    content: initialVisual.content,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        dir: "ltr",
        role: "textbox",
        "aria-label": translateUi(/*i18n*/ "Ritual visual editor"),
        "aria-multiline": "true",
      },
    },
    onUpdate({ editor: changed, transaction }) {
      if (!transaction.docChanged) return;
      try {
        if (normalizeTiptapNodeIds(changed)) return;
        const next = semanticFromTiptap(changed.getJSON());
        skipPersist.current = false;
        setDocument(next);
        setSource((current) =>
          current.dirty
            ? { ...current, conflict: true }
            : {
                text: printRitualSource(next),
                dialect: "pug",
                dirty: false,
                conflict: false,
              },
        );
        setError(null);
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : /*i18n*/ "The visual document is invalid.",
        );
      }
    },
  });

  React.useEffect(() => {
    if (!editor || displayMode !== "split") return;
    let last: string | null = null;
    const report = () => {
      if (!editor.view.hasFocus()) return;
      const id = ritualNodeIdAtSelection(editor);
      if (!id || id === last) return;
      last = id;
      setFollow((current) => ({ id, key: (current?.key ?? 0) + 1 }));
    };
    const reset = () => {
      last = null;
    };
    // Not on focus: a click focuses before it moves the selection, which
    // would scroll the source to the previous node first.
    editor.on("selectionUpdate", report);
    editor.on("blur", reset);
    return () => {
      editor.off("selectionUpdate", report);
      editor.off("blur", reset);
    };
  }, [editor, displayMode]);
  const { caretMoved } = hallLink;
  const onCaretNode = React.useCallback(
    (ids: string[]) => {
      if (!editor || displayMode !== "split") return;
      // In an item of an open hall, the hall editor selects the item and
      // scrolls the panel just enough to show it (plan 064).
      if (caretMoved(ids)) return;
      // Inline spans and nodes inside a source-only block have no visual
      // block of their own: reveal the nearest enclosing one that does.
      ids.some((id) => revealRitualNode(editor, id));
    },
    [editor, displayMode, caretMoved],
  );
  // Nodes kept verbatim as "Needs source editing" blocks in visual editing.
  const sourceOnlyIds = React.useMemo(() => {
    const ids: string[] = [];
    if (document)
      editor?.state.doc.forEach((node) => {
        if (node.type.name === "ritualAtom" && node.attrs.tag === "sourceOnly")
          ids.push(node.attrs.id);
      });
    return ids;
  }, [editor, document]);
  const lineOfNode = (id: string) => {
    const line = ritualPugLineOfId(source.text, id);
    if (line || source.dialect !== "pug" || source.dirty) return line;
    const index = document.nodes.findIndex(
      (node) => "id" in node && node.id === id,
    );
    return ritualPugTopLevelLines(source.text)?.[index] || null;
  };

  React.useEffect(() => {
    if (!editor) return;
    let active = true;
    let seenReady = false;
    let authorizedEpoch: string | undefined;
    let permanentlyLocked = false;
    let verifying = false;
    let unsubscribe = () => {};
    let runtime: ReturnType<typeof getBrowserOfflineRuntime> | null = null;
    const requests = new Set<AbortController>();
    const lock = (
      message = /*i18n*/ "Editor access changed. Reload to verify this account again.",
    ) => {
      if (!active || permanentlyLocked) return;
      permanentlyLocked = true;
      seenReady = true;
      accessGeneration.current++;
      const recovery = liveDraft.current;
      if (recovery) {
        const snapshot = structuredClone(recovery);
        runtime?.recovery.add({
          persist: async () => {
            await draftWrites.current;
            await saveSemanticDraft(snapshot);
          },
        });
      }
      liveDraft.current = null;
      skipPersist.current = true;
      editor.setEditable(false);
      editor.commands.setContent(
        { type: "doc", content: [] },
        { emitUpdate: false },
      );
      setDocument({ format: "magickli-ritual", version: 1, nodes: [] });
      setSource({ text: "", dialect: "pug", dirty: false, conflict: false });
      setTitle("");
      setPending(null);
      setReady(false);
      setLockedMessage(message);
      setAccess("locked");
      for (const controller of requests) controller.abort();
    };
    const checkState = () => {
      if (!active || !runtime || permanentlyLocked) return;
      const state = runtime.coordinator.state;
      if (
        seenReady &&
        !retainsOnlineEditorIdentity(state, {
          ownerId: props.actorId,
          epoch: authorizedEpoch,
        })
      ) {
        lock();
      }
    };
    const verifyPermission = async (controller: AbortController) => {
      const delivery = await fetchSqlRitualSource(
        {
          version: 1,
          requestId: createUuidV7(),
          expectedActorId: props.actorId,
          ritualId: props.ritualId,
        },
        controller.signal,
      );
      return delivery?.permission;
    };
    const recheck = async () => {
      if (!active || !runtime || permanentlyLocked || verifying) return;
      verifying = true;
      const controller = new AbortController();
      requests.add(controller);
      const timeout = window.setTimeout(() => controller.abort(), 10_000);
      // A deadline must also release the check if another session refresh stalls.
      const deadline = new Promise<void>((resolve) =>
        controller.signal.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      );
      try {
        await Promise.race([runtime.refreshVerifiedAccount(), deadline]);
        if (!active || permanentlyLocked || controller.signal.aborted) return;
        const state = runtime.coordinator.state;
        if (
          seenReady &&
          !retainsOnlineEditorIdentity(state, {
            ownerId: props.actorId,
            epoch: authorizedEpoch,
          })
        ) {
          lock();
          return;
        }
        const permission = await Promise.race([
          verifyPermission(controller),
          deadline,
        ]);
        if (!active || permanentlyLocked || controller.signal.aborted) return;
        if (
          permission &&
          (permission.kind === "denied" ||
            permission.kind === "authentication-required" ||
            (permission.kind === "granted" && !permission.grant.sourceEdit))
        ) {
          lock();
          return;
        }
        if (
          permission?.kind !== "granted" ||
          permission.ownerId !== props.actorId
        )
          return;
        const current = runtime.coordinator.state;
        if (
          !retainsOnlineEditorIdentity(current, {
            ownerId: props.actorId,
            epoch: authorizedEpoch,
          }) ||
          (!seenReady && current.phase !== "ready")
        )
          return;
        seenReady = true;
        authorizedEpoch = current.account!.epoch;
        setAccess("ready");
      } catch {
        // A transport failure says nothing about the previously granted access.
      } finally {
        window.clearTimeout(timeout);
        controller.abort();
        requests.delete(controller);
        verifying = false;
        if (active && !seenReady && !permanentlyLocked)
          lock(
            /*i18n*/ "Editor access could not be verified. Reconnect and reload to try again.",
          );
      }
    };
    try {
      runtime = getBrowserOfflineRuntime();
      recoveryQueue.current = runtime.recovery;
      const current = runtime;
      void (async () => {
        await current.start();
        if (!active) return;
        unsubscribe = current.subscribeState(checkState);
        await recheck();
      })().catch(() =>
        lock(
          /*i18n*/ "Editor access could not be verified. Reconnect and reload to try again.",
        ),
      );
    } catch {
      lock();
    }
    const refresh = () => {
      if (globalThis.document.visibilityState !== "hidden") void recheck();
    };
    window.addEventListener("focus", refresh);
    globalThis.document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener("focus", refresh);
      globalThis.document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(interval);
      for (const controller of requests) controller.abort();
    };
  }, [editor, props.actorId, props.ritualId]);

  React.useEffect(() => {
    if (!editor || access !== "ready" || ready) return;
    let active = true;
    loadSemanticDraft(props.actorId, props.ritualId)
      .then(async (draft) => {
        if (!active || !draft) return;
        if (
          draft.baseRevisionId !== props.revisionId ||
          draft.baseVersion !== props.parentVersion
        ) {
          setStale(draft);
          return;
        }
        try {
          const draftDialect =
            draft.sourceDialect ??
            detectRitualSourceDialect(draft.sourceBuffer) ??
            "ritual-text";
          if (!draftDialect || !["pug", "ritual-text"].includes(draftDialect))
            throw new Error("Unsupported draft source dialect");
          const parsed: unknown = JSON.parse(draft.documentJson);
          const errors = validateRitualSemantic(parsed);
          if (errors.length) throw new Error(errors[0]);
          if (
            !draft.pending &&
            !draft.sourceDirty &&
            !draft.sourceConflict &&
            draft.title === props.title &&
            stringify(withoutEmptyText(parsed as RitualSemanticDocument)) ===
              stringify(props.initialDocument) &&
            draft.sourceBuffer ===
              printRitualSource(props.initialDocument, draftDialect)
          ) {
            await clearSemanticDraft(props.actorId, props.ritualId);
            return;
          }
          // Drafts saved before empty text was dropped may still carry it.
          let restored = withoutEmptyText(parsed as RitualSemanticDocument);
          // Older clean Pug buffers retain trivia that their saved JSON dropped.
          // The pending request itself remains immutable; recovered annotations
          // can become an unsaved follow-up after its receipt is confirmed.
          if (
            draftDialect === "pug" &&
            !draft.sourceDirty &&
            !draft.sourceConflict
          )
            restored = restorePugDraftAnnotations(restored, draft.sourceBuffer);
          let restoredSource: SourceState = {
            text: draft.sourceBuffer,
            dialect: draftDialect,
            dirty: draft.sourceDirty,
            conflict: draft.sourceConflict,
          };
          if (draftDialect === "ritual-text") {
            setMode("source");
            // Pending requests and conflicted/incomplete buffers retain their
            // bytes. Only clean, reconciled source can migrate immediately.
            if (!draft.sourceDirty && !draft.sourceConflict) {
              try {
                restored = restoreDraftSourceAnnotations(
                  restored,
                  draft.sourceBuffer,
                  "ritual-text",
                );
                if (!draft.pending)
                  restoredSource = {
                    text: printRitualSource(restored),
                    dialect: "pug",
                    dirty: false,
                    conflict: false,
                  };
              } catch {
                restoredSource.dirty = true;
                restoredSource.conflict = true;
              }
            }
          }
          const visual = visualRitualState(restored);
          setVisualIssue(visual.issue);
          editor.commands.setContent(visual.content, {
            emitUpdate: false,
          });
          setDocument(restored);
          setTitle(draft.title);
          setSource(restoredSource);
          setPending(draft.pending);
          setNotice(/*i18n*/ "Recovered the local draft.");
          skipPersist.current = false;
        } catch {
          setStale(draft);
          setError(
            /*i18n*/ "The local draft needs manual recovery. Download it before editing.",
          );
        }
      })
      .catch(() => setRecoveryBlocked(true))
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [
    editor,
    access,
    ready,
    props.actorId,
    props.ritualId,
    props.revisionId,
    props.parentVersion,
    props.title,
    props.initialDocument,
    setMode,
  ]);

  const visualEditable =
    !visualIssue &&
    access === "ready" &&
    ready &&
    !recoveryBlocked &&
    !saving &&
    !pending &&
    !stale &&
    !source.dirty &&
    !sourceComposing;
  React.useEffect(() => {
    editor?.setEditable(visualEditable);
  }, [editor, visualEditable]);

  // A new ritual arrives empty from creation. When the editor first becomes
  // editable, put the caret in it, so the author can type at once and the
  // visual panel's "Type /" hint (shown only while focused) appears.
  const arrivalFocused = React.useRef(false);
  const sourceLines = source.text.split("\n").length;
  React.useEffect(() => {
    if (!editor || !visualEditable || arrivalFocused.current) return;
    arrivalFocused.current = true;
    if (document.nodes.length) return;
    if (displayMode === "source")
      setReveal((current) => ({
        line: sourceLines,
        key: (current?.key ?? 0) + 1,
      }));
    else editor.commands.focus("end");
  }, [editor, visualEditable, document.nodes.length, displayMode, sourceLines]);

  React.useEffect(() => {
    if (access !== "ready" || !ready || skipPersist.current) return;
    liveDraft.current = {
      ownerId: props.actorId,
      ritualId: props.ritualId,
      baseRevisionId: base.revisionId,
      baseVersion: base.version,
      title,
      documentJson: stringify(document),
      sourceBuffer: source.text,
      sourceDialect: source.dialect,
      sourceDirty: source.dirty,
      sourceConflict: source.conflict,
      pending,
      updatedAt: Date.now(),
    };
    const writeVersion = draftWriteVersion.current;
    draftScheduled.current = true;
    const timer = setTimeout(() => {
      draftScheduled.current = false;
      if (skipPersist.current || writeVersion !== draftWriteVersion.current)
        return;
      const draft = liveDraft.current;
      if (!draft) return;
      void queueDraftWrite(async () => {
        await saveSemanticDraft(draft);
        durableDraft.current = draft;
      }).catch(() =>
        setError(
          /*i18n*/ "The local draft could not be saved. Download a recovery copy.",
        ),
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [
    ready,
    access,
    props.actorId,
    props.ritualId,
    base,
    title,
    document,
    source,
    pending,
    queueDraftWrite,
  ]);

  React.useEffect(
    () => () => {
      // Leaving the page cancels the debounce; keep its edits recoverable.
      const draft = liveDraft.current;
      if (draft && draft !== durableDraft.current && !skipPersist.current) {
        const snapshot = structuredClone(draft);
        const version = draftWriteVersion.current;
        const persist = async () => {
          await draftWrites.current;
          if (
            skipPersist.current ||
            version !== draftWriteVersion.current ||
            draft === durableDraft.current
          )
            return;
          await saveSemanticDraft(snapshot);
          durableDraft.current = draft;
        };
        if (recoveryQueue.current) recoveryQueue.current.add({ persist });
        else void persist().catch(() => {});
      }
    },
    [],
  );

  const currentDraft = (): SemanticDraft => ({
    ownerId: props.actorId,
    ritualId: props.ritualId,
    baseRevisionId: base.revisionId,
    baseVersion: base.version,
    title,
    documentJson: stringify(document),
    sourceBuffer: source.text,
    sourceDialect: source.dialect,
    sourceDirty: source.dirty,
    sourceConflict: source.conflict,
    pending,
    updatedAt: Date.now(),
  });

  const applySource = React.useCallback(() => {
    if (
      !editor ||
      pending ||
      saving ||
      stale ||
      sourceComposing ||
      access !== "ready"
    )
      return;
    try {
      const next =
        source.dialect === "ritual-text" && !source.dirty
          ? restoreDraftSourceAnnotations(document, source.text, "ritual-text")
          : parseRitualSource(source.text, source.dialect);
      const visual = visualRitualState(next);
      editor.commands.setContent(visual.content, { emitUpdate: false });
      setVisualIssue(visual.issue);
      setDocument(next);
      setSource((current) =>
        current.dialect === "ritual-text"
          ? {
              text: printRitualSource(next),
              dialect: "pug",
              dirty: false,
              conflict: false,
            }
          : { ...current, dirty: false, conflict: false },
      );
      if (source.dialect === "ritual-text")
        setNotice(/*i18n*/ "Recovered Ritual Text source converted to Pug.");
      setSourceError(null);
      setError(null);
      skipPersist.current = false;
    } catch (cause) {
      setSourceError(ritualSourceDiagnostic(cause, source.text));
    }
  }, [
    editor,
    pending,
    saving,
    stale,
    access,
    source.text,
    source.dialect,
    source.dirty,
    sourceComposing,
    document,
  ]);

  React.useEffect(() => {
    if (
      !ready ||
      (!source.dirty && source.dialect !== "ritual-text") ||
      source.conflict
    )
      return;
    // Keep the typed buffer intact. Incomplete syntax leaves the last valid
    // document visible; visual editing waits until this source catches up.
    const timer = window.setTimeout(applySource, 200);
    return () => window.clearTimeout(timer);
  }, [ready, source.dirty, source.dialect, source.conflict, applySource]);

  const confirmStalePending = async () => {
    const request = stale?.pending;
    if (!stale || !request || saving || access !== "ready") return;
    if (
      request.version !== 3 ||
      request.expectedActorId !== props.actorId ||
      request.ritualId !== props.ritualId
    ) {
      setError(
        /*i18n*/ "The retained request does not belong to this account and ritual.",
      );
      return;
    }
    setSaving(true);
    setError(null);
    const generation = accessGeneration.current;
    try {
      const result = await sendSqlRitualWrite(
        request,
        new AbortController().signal,
      );
      if (generation !== accessGeneration.current) return;
      if (!result) {
        setError(
          /*i18n*/ "The pending save result is still unknown. Keep this draft and retry later.",
        );
        return;
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      let followUp: SemanticDraft | undefined;
      const dialect =
        stale.sourceDialect ??
        detectRitualSourceDialect(stale.sourceBuffer) ??
        "ritual-text";
      if (stale.sourceDirty || stale.sourceConflict) {
        if (
          result.revisionId !== props.revisionId ||
          result.version !== props.parentVersion
        ) {
          setError(
            /*i18n*/ "The pending save is confirmed, but a newer server revision exists. Download this draft to recover its source changes before discarding it.",
          );
          return;
        }
        followUp = {
          ...stale,
          baseRevisionId: result.revisionId,
          baseVersion: result.version,
          pending: null,
          updatedAt: Date.now(),
        };
      } else {
        const restored = restoreDraftSourceAnnotations(
          JSON.parse(stale.documentJson),
          stale.sourceBuffer,
          dialect,
        );
        if (
          JSON.stringify(withoutEmptyText(JSON.parse(request.source))) !==
          JSON.stringify(restored)
        ) {
          if (
            result.revisionId !== props.revisionId ||
            result.version !== props.parentVersion
          ) {
            setError(
              /*i18n*/ "The pending save is confirmed, but a newer server revision exists. Download this draft to recover its author annotations before discarding it.",
            );
            return;
          }
          const current = restoreDraftSourceAnnotations(
            props.initialDocument,
            stale.sourceBuffer,
            dialect,
          );
          followUp = {
            ...stale,
            baseRevisionId: result.revisionId,
            baseVersion: result.version,
            documentJson: stringify(current),
            pending: null,
            updatedAt: Date.now(),
          };
        }
      }
      setManualRecoveryDraft(followUp ?? null);
      const retained = await confirmSemanticSave(
        {
          version: 1,
          operationId: request.operationId,
          expectedActorId: props.actorId,
          ritualId: props.ritualId,
          expectedRevisionId: result.revisionId,
          expectedVersion: result.version,
        },
        followUp,
      );
      if (retained !== false) setManualRecoveryDraft(null);
      else setManualRecoveryDraft(followUp ?? stale);
      setStale(null);
      setReloadRequired(true);
      setNotice(
        /*i18n*/ "The pending save is confirmed. Reload to open the current revision.",
      );
    } catch {
      setError(
        /*i18n*/ "The pending save result is still unknown. Keep this draft and retry later.",
      );
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (
      !editor ||
      saving ||
      !ready ||
      access !== "ready" ||
      stale ||
      (!pending &&
        (!unsaved ||
          source.dirty ||
          sourceComposing ||
          source.conflict ||
          error))
    )
      return;
    const generation = accessGeneration.current;
    if (!title.trim() || title.length > 500) {
      setError(/*i18n*/ "Enter a title of at most 500 characters.");
      return;
    }
    const request: SaveRequest = pending ?? {
      version: 3,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: props.actorId,
      ritualId: props.ritualId,
      expectedRevisionId: base.revisionId,
      expectedVersion: base.version,
      title,
      source: stringify(document),
    };
    setSaving(true);
    setPending(request);
    setNotice(null);
    setActionNotice(null);
    try {
      await queueDraftWrite(() =>
        saveSemanticDraft({ ...currentDraft(), pending: request }),
      );
      const result = await sendSqlRitualWrite(
        request,
        new AbortController().signal,
      );
      if (generation !== accessGeneration.current) return;
      if (!result) {
        setError(
          /*i18n*/ "The save result is unknown. Retry the same pending request.",
        );
        return;
      }
      if (!result.ok) {
        setError(result.message);
        if (!result.retryable) setPending(null);
        return;
      }
      const followUp: SemanticDraft | undefined =
        source.dirty ||
        source.conflict ||
        JSON.stringify(withoutEmptyText(JSON.parse(request.source))) !==
          JSON.stringify(document)
          ? {
              ...currentDraft(),
              baseRevisionId: result.revisionId,
              baseVersion: result.version,
              pending: null,
              updatedAt: Date.now(),
            }
          : undefined;
      skipPersist.current = true;
      draftWriteVersion.current++;
      // Rejected recovery must never become the access-lock persistence snapshot.
      liveDraft.current = null;
      setManualRecoveryDraft(followUp ?? null);
      setBase({ revisionId: result.revisionId, version: result.version });
      setSaved((current) => ({
        title: request.title ?? current.title,
        // Retained requests may format their JSON differently, and ones made
        // before empty text was dropped still carry it.
        document: stringify(withoutEmptyText(JSON.parse(request.source))),
      }));
      setPending(null);
      try {
        const retained = await queueDraftWrite(() =>
          confirmSemanticSave(
            {
              version: 1,
              operationId: request.operationId,
              expectedActorId: props.actorId,
              ritualId: props.ritualId,
              expectedRevisionId: result.revisionId,
              expectedVersion: result.version,
            },
            followUp,
          ),
        );
        if (retained === false) {
          setReloadRequired(true);
          return;
        }
        setManualRecoveryDraft(null);
        setError(null);
      } catch {
        setError(
          /*i18n*/ "The revision was saved, but its local draft could not be cleared. Reload to recover or discard that draft.",
        );
      }
      // Follow-ups ask for action, so they stay as alerts; plain success
      // fades as a snackbar.
      if (followUp)
        setActionNotice(
          source.dirty || source.conflict
            ? /*i18n*/ "Save confirmed. Unapplied source changes remain in your local draft; resolve them before saving again."
            : /*i18n*/ "Save confirmed. Recovered author annotations remain in your local draft; save again to include them.",
        );
      else
        setNotice(
          result.replayed ? /*i18n*/ "Save confirmed after retry." : "Saved.",
        );
    } catch {
      setError(
        /*i18n*/ "The save result is unknown. Retry the same pending request.",
      );
    } finally {
      setSaving(false);
    }
  };

  const sourceProblem = source.conflict || (!!sourceError && source.dirty);
  // A request is pending from the moment Save starts; only one left pending
  // after its attempt (failed or unknown) asks the author to retry.
  const retryPending = !!pending && !saving;
  const sourceSyncing = source.dirty || sourceComposing;
  const canSave =
    access === "ready" &&
    !saving &&
    !stale &&
    (!!pending || (unsaved && !error && !sourceProblem && !sourceSyncing));
  const saveQueued = React.useRef(false);
  /**
   * Saves, after writing what a hall editor field still holds (Ctrl+S
   * does not leave the field); a value so written saves once the
   * document has taken it, at the next render.
   */
  const saveWithPending = () => {
    if (flushPendingEdits()) saveQueued.current = true;
    else void save();
  };
  saveShortcut.current = () => {
    if (flushPendingEdits()) saveQueued.current = true;
    else if (canSave) void save();
    // Ctrl+S right after typing source saves once that source applies.
    else if (sourceSyncing && !sourceProblem) saveQueued.current = true;
  };
  React.useEffect(() => {
    if (!saveQueued.current) return;
    if (canSave) {
      saveQueued.current = false;
      void save();
    } else if (!sourceSyncing || sourceProblem) saveQueued.current = false;
  });

  if (access === "locked")
    return (
      <Alert severity="info" sx={{ m: 2 }}>
        <EditorFeedback message={lockedMessage} />
      </Alert>
    );
  if (reloadRequired)
    return (
      <Alert severity="success" sx={{ m: 2 }}>
        <UiText
          message={
            manualRecoveryDraft
              ? /*i18n*/ "The pending save is confirmed, but local recovery changed. Download this draft before reloading."
              : /*i18n*/ "The pending save is confirmed. Reload this page to open the current revision."
          }
        />
        {manualRecoveryDraft && (
          <Button
            disabled={access !== "ready"}
            onClick={() => downloadDraft(manualRecoveryDraft)}
          >
            <UiText message={/*i18n*/ "Download recovered draft"} />
          </Button>
        )}
      </Alert>
    );
  if (recoveryBlocked)
    return (
      <Alert severity="error" sx={{ m: 2 }}>
        <UiText
          message={
            /*i18n*/ "The local draft could not be loaded. Reload this page before editing."
          }
        />
      </Alert>
    );
  if (!editor || !ready)
    return (
      <Typography color="textSecondary" sx={{ p: 2 }}>
        <UiText
          message={/*i18n*/ "Verifying account and loading local draft…"}
        />
      </Typography>
    );
  const saveStatus = saving
    ? /*i18n*/ "Saving…"
    : publishing
      ? /*i18n*/ "Publishing…"
      : pending
        ? /*i18n*/ "Save not confirmed"
        : unsaved
          ? /*i18n*/ "Unsaved changes"
          : /*i18n*/ "Saved";
  return (
    <Box
      className={styles.surface}
      aria-busy={access === "checking"}
      sx={{ visibility: access === "checking" ? "hidden" : undefined }}
      aria-hidden={access === "checking"}
    >
      <header className={styles.header}>
        <TextField
          className={styles.title}
          variant="standard"
          placeholder={translateUi(/*i18n*/ "Untitled ritual")}
          value={title}
          // Read-only, not disabled, while saving: no grey flash on every save.
          disabled={access !== "ready" || retryPending || !!stale}
          onChange={(event) => {
            skipPersist.current = false;
            setTitle(event.target.value);
          }}
          slotProps={{
            htmlInput: {
              "aria-label": translateUi(/*i18n*/ "Title"),
              dir: "auto",
              readOnly: !!pending,
            },
            input: { sx: { fontSize: "1.25rem" } },
          }}
        />
        <Typography
          variant="body2"
          color="textSecondary"
          role="status"
          className={styles.status}
          title={
            unsaved && !pending
              ? translateUi(
                  /*i18n*/ "Unsaved changes are kept as a draft on this device.",
                )
              : undefined
          }
        >
          <UiText message={saveStatus} />
        </Typography>
        <RitualLayoutSwitch
          label={translateUi(/*i18n*/ "Editor layout")}
          value={displayMode}
          onChoose={chooseMode}
          withoutSplit={narrow}
          isDisabled={(item) =>
            access !== "ready" || (!!visualIssue && item !== "source")
          }
        />
        <SemanticPublication
          actorId={props.actorId}
          ritualId={props.ritualId}
          revisionId={base.revisionId}
          version={base.version}
          enabled={access === "ready" && !saving && !pending && !stale}
          onMessage={onPublicationMessage}
        />
        <EditorActionButton
          variant="contained"
          disabled={
            access !== "ready" ||
            !!stale ||
            (!pending && (!!error || sourceProblem || !unsaved))
          }
          // Saving keeps the button steady; the spinner shows the wait.
          inactive={saving || (!pending && sourceSyncing)}
          inactiveReason={translateUi(
            saving
              ? "Saving…"
              : sourceProblem
                ? /*i18n*/ "Fix the ritual source error first."
                : /*i18n*/ "The visual panel is catching up with ritual source.",
          )}
          startIcon={
            saving ? <CircularProgress size={16} color="inherit" /> : undefined
          }
          title={translateUi(/*i18n*/ "Save ({shortcut})", {
            shortcut: modifierLabel + "S",
          })}
          onClick={saveWithPending}
        >
          <UiText
            message={retryPending ? /*i18n*/ "Retry save" : /*i18n*/ "Save"}
          />
        </EditorActionButton>
        <IconButton
          aria-label={translateUi(/*i18n*/ "More editor actions")}
          aria-haspopup="menu"
          aria-expanded={!!menuAnchor || undefined}
          onClick={(event) => setMenuAnchor(event.currentTarget)}
        >
          <MoreVert />
        </IconButton>
        <Menu
          anchorEl={menuAnchor}
          open={!!menuAnchor}
          onClose={() => setMenuAnchor(null)}
        >
          <MenuItem
            disabled={access !== "ready"}
            onClick={() => {
              setMenuAnchor(null);
              downloadDraft(currentDraft());
            }}
          >
            <UiText message={/*i18n*/ "Download draft"} />
          </MenuItem>
          <MenuItem
            component={Link}
            href={`/doc/${props.ritualId}`}
            onClick={() => setMenuAnchor(null)}
          >
            <UiText message={/*i18n*/ "View ritual"} />
          </MenuItem>
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setAccessOpen(true);
            }}
          >
            <UiText message={/*i18n*/ "Who can read this ritual…"} />
          </MenuItem>
          <MenuItem
            sx={{ color: "error.main" }}
            onClick={() => {
              setMenuAnchor(null);
              setDeleteOpen(true);
            }}
          >
            <UiText message={/*i18n*/ "Delete ritual…"} />
          </MenuItem>
          <MenuItem
            component="a"
            href="/help/ritual-pug"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMenuAnchor(null)}
          >
            <UiText
              message={/*i18n*/ "Ritual Pug guide (opens in a new tab)"}
            />
          </MenuItem>
        </Menu>
        {accessOpen && (
          <React.Suspense fallback={null}>
            <RitualAccessDialog
              ritualId={props.ritualId}
              actorId={props.actorId}
              open
              onClose={() => setAccessOpen(false)}
            />
          </React.Suspense>
        )}
        {deleteOpen && (
          <React.Suspense fallback={null}>
            <DeleteRitualDialog
              ritualId={props.ritualId}
              actorId={props.actorId}
              open
              unsavedChanges={unsaved || !!pending}
              onDownloadDraft={() => downloadDraft(currentDraft())}
              onClose={() => setDeleteOpen(false)}
            />
          </React.Suspense>
        )}
      </header>
      <div className={styles.notices}>
        {props.importedFromLegacy && conversionNotice && (
          <Alert severity="info" onClose={() => setConversionNotice(false)}>
            <UiText
              message={
                /*i18n*/ "This is a semantic conversion of the current Pug revision. Saving creates a new revision; the original source remains in history."
              }
            />
          </Alert>
        )}
        {props.importReport && props.importReport.opaqueCount > 0 && (
          <Alert severity="warning">
            <UiText
              message={
                /*i18n*/ "{count, plural, one {# unsupported legacy block is preserved. Inspect it in ritual source; it cannot be edited visually.} other {# unsupported legacy blocks are preserved. Inspect them in ritual source; they cannot be edited visually.}}"
              }
              values={{ count: props.importReport.opaqueCount }}
            />
          </Alert>
        )}
        {visualIssue && (
          <Alert
            severity="warning"
            action={
              issueLine ? (
                <Button
                  color="inherit"
                  size="small"
                  onClick={() =>
                    setReveal((current) => ({
                      line: issueLine,
                      key: (current?.key ?? 0) + 1,
                    }))
                  }
                >
                  <UiText
                    message={/*i18n*/ "Show line {line}"}
                    values={{ line: issueLine }}
                  />
                </Button>
              ) : undefined
            }
          >
            <EditorFeedback message={visualIssue} />
            {issueLine && (
              <>
                {" "}
                <UiText
                  message={
                    /*i18n*/ "The first structure that needs source editing is on line {line}."
                  }
                  values={{ line: issueLine }}
                />
              </>
            )}
            {props.importedFromLegacy && (
              <Button href={`/doc/${props.ritualId}/edit?legacy=1`}>
                <UiText message={/*i18n*/ "Open Pug editor"} />
              </Button>
            )}
          </Alert>
        )}
        {!visualIssue &&
          sourceOnlyIds.length > 0 &&
          (() => {
            const line = lineOfNode(sourceOnlyIds[0]);
            const count = sourceOnlyIds.length;
            return (
              <Alert
                severity="info"
                action={
                  line ? (
                    <Button
                      color="inherit"
                      size="small"
                      onClick={() => {
                        const show = () =>
                          setReveal((current) => ({
                            line,
                            key: (current?.key ?? 0) + 1,
                          }));
                        // Open the source panel first; it reveals once mounted.
                        // Narrow screens show split as Visual, so use Source.
                        if (displayMode === "visual") {
                          setMode(narrow ? "source" : "split");
                          setTimeout(show);
                        } else show();
                      }}
                    >
                      <UiText
                        message={/*i18n*/ "Show line {line}"}
                        values={{ line: line }}
                      />
                    </Button>
                  ) : undefined
                }
              >
                <UiText
                  message={
                    /*i18n*/ "{count, plural, one {One structure can only be edited in ritual source; it appears as a “Needs source editing” block.} other {# structures can only be edited in ritual source; they appear as “Needs source editing” blocks.}}"
                  }
                  values={{ count }}
                />
                {props.importedFromLegacy && (
                  <Button href={`/doc/${props.ritualId}/edit?legacy=1`}>
                    <UiText message={/*i18n*/ "Open Pug editor"} />
                  </Button>
                )}
              </Alert>
            );
          })()}
        {stale && (
          <Alert severity="warning">
            <UiText
              message={
                /*i18n*/ "A local draft needs recovery or belongs to an older revision. Review it before editing this ritual."
              }
            />{" "}
            <Button
              disabled={access !== "ready"}
              onClick={() => {
                if (access === "ready") downloadDraft(stale);
              }}
            >
              <UiText message={/*i18n*/ "Download draft"} />
            </Button>{" "}
            {stale.pending && (
              <Button
                disabled={access !== "ready" || saving}
                onClick={confirmStalePending}
              >
                <UiText message={/*i18n*/ "Confirm pending save"} />
              </Button>
            )}{" "}
            <Button
              disabled={access !== "ready" || saving}
              onClick={() => {
                if (access !== "ready") return;
                void clearSemanticDraft(props.actorId, props.ritualId).then(
                  () => {
                    setStale(null);
                    setError(null);
                  },
                );
              }}
            >
              <UiText message={/*i18n*/ "Discard local draft"} />
            </Button>
          </Alert>
        )}
        {error && (
          <Alert severity="error">
            <EditorFeedback message={error} />{" "}
            <Button
              disabled={access !== "ready"}
              onClick={() => {
                if (access === "ready") downloadDraft(stale ?? currentDraft());
              }}
            >
              <UiText message={/*i18n*/ "Download draft"} />
            </Button>
          </Alert>
        )}
        {actionNotice && (
          <Alert severity="info" onClose={() => setActionNotice(null)}>
            <EditorFeedback message={actionNotice} />
          </Alert>
        )}
        {publicationMessage && (
          <Alert severity="info">
            <EditorFeedback message={publicationMessage} />
          </Alert>
        )}
        {retryPending && (
          <Alert severity="warning">
            <UiText
              message={
                /*i18n*/ "A save is pending. Retry it unchanged before making another edit."
              }
            />
          </Alert>
        )}
      </div>
      <Box className={styles.panels} data-layout={displayMode} dir="ltr">
        {displayMode !== "visual" && (
          <section
            dir="ltr"
            className={`${styles.sourcePanel} ${linkedCaret.panel}`}
            aria-label={translateUi(/*i18n*/ "Semantic source panel")}
            data-linked-caret={hallLink.marked || undefined}
            onFocus={hallLink.onSourceFocus}
          >
            {source.dialect === "ritual-text" && (
              <Alert severity="info">
                <UiText
                  message={
                    /*i18n*/ "This older Ritual Text draft is being recovered. Correct or resolve its source changes to convert it to Pug. Pending saves must be confirmed first. Download the draft to keep its original recovery buffer before changing it. Ritual Text uses command lines and quoted text fragments."
                  }
                />
              </Alert>
            )}
            <RitualSourceEditor
              fill
              reveal={reveal}
              follow={follow}
              onCaretNode={onCaretNode}
              cursor={hallLink.cursor}
              header={
                <>
                  <Typography
                    variant="subtitle1"
                    component="h2"
                    className={styles.panelTitle}
                  >
                    <UiText message={/*i18n*/ "Ritual source"} />
                  </Typography>
                  {source.dialect === "pug" && (
                    <Tooltip
                      title={translateUi(
                        /*i18n*/ "Pug uses indentation for blocks and #[…] for inline formatting. Valid edits update the visual panel as you type.",
                      )}
                    >
                      <IconButton
                        size="small"
                        component={Link}
                        href="/help/ritual-pug"
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={translateUi(
                          /*i18n*/ "Ritual Pug guide (opens in a new tab)",
                        )}
                      >
                        <HelpOutlined fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </>
              }
              diagnostic={sourceError}
              value={source.text}
              dialect={source.dialect}
              disabled={access !== "ready" || !!pending || !!stale}
              onCompositionChange={setSourceComposing}
              onChange={(text) => {
                skipPersist.current = false;
                setSource({
                  text,
                  dialect: source.dialect,
                  dirty: true,
                  conflict: source.conflict,
                });
              }}
            />
            {sourceError?.source === source.text && (
              <Alert severity="warning">
                <EditorFeedback message={sourceError.message} />{" "}
                <UiText
                  message={
                    /*i18n*/ "The visual panel shows the last valid source."
                  }
                />
              </Alert>
            )}
            {source.conflict && (
              <Alert severity="warning">
                <UiText
                  message={
                    /*i18n*/ "Both panels changed. Apply source to replace visual changes, or discard source changes."
                  }
                />
              </Alert>
            )}
            <Box className={styles.sourceActions}>
              {source.conflict && (
                <Button
                  onClick={applySource}
                  disabled={
                    access !== "ready" || !source.dirty || !!pending || !!stale
                  }
                >
                  <UiText message={/*i18n*/ "Apply source"} />
                </Button>
              )}
              <EditorActionButton
                size="small"
                inactive={!source.dirty || sourceComposing}
                inactiveReason={translateUi(
                  sourceComposing
                    ? /*i18n*/ "Finish composing ritual source first."
                    : /*i18n*/ "There are no unapplied source changes.",
                )}
                onClick={() => {
                  setSourceError(null);
                  setSource({
                    text: printRitualSource(document),
                    dialect: "pug",
                    dirty: false,
                    conflict: false,
                  });
                  try {
                    // A source error can be cleared only if the other panel is valid.
                    if (!visualIssue) semanticFromTiptap(editor.getJSON());
                    setError(null);
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : /*i18n*/ "The visual document is invalid.",
                    );
                  }
                }}
                disabled={access !== "ready" || !!pending || !!stale}
              >
                <UiText message={/*i18n*/ "Discard source changes"} />
              </EditorActionButton>
            </Box>
          </section>
        )}
        {displayMode !== "source" && (
          <section
            className={styles.visualPanel}
            aria-label={translateUi(/*i18n*/ "Visual editor panel")}
            aria-busy={(sourceSyncing && !sourceProblem) || undefined}
            onFocus={hallLink.onVisualFocus}
          >
            <RitualVisualControls
              editor={editor}
              concealed={access === "checking"}
              disabled={
                access !== "ready" || retryPending || !!stale || sourceProblem
              }
              // A normal save only pauses commands; keep the toolbar steady.
              syncingSource={sourceSyncing || saving}
              waitReason={
                saving
                  ? "Saving…"
                  : /*i18n*/ "The visual panel is catching up with ritual source."
              }
              actorId={props.actorId}
              ritualId={props.ritualId}
              title={title}
            />
            <RitualHallLinkContext value={hallLink.link}>
              <EditorContent editor={editor} className={styles.editor} />
            </RitualHallLinkContext>
          </section>
        )}
      </Box>
      <Snackbar
        open={!!notice}
        message={<EditorFeedback message={notice} />}
        autoHideDuration={6000}
        onClose={(_event, reason) => {
          if (reason !== "clickaway") setNotice(null);
        }}
      />
    </Box>
  );
}
