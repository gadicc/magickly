"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import React from "react";
import { flushSync } from "react-dom";
import RitualEditorMenu from "@/app/doc/[_id]/edit/semantic/RitualEditorMenu";
import { useUiLanguage } from "../i18n/LocaleProvider";
import { installDraftDepartureGuard } from "./draftDeparture";
import { flushPendingEdits, hasPendingEdits } from "./pendingEdits";
import { RitualEditorVisualSlotV2 } from "./RitualEditorVisualSlotV2";
import { RitualParticipantReading } from "./RitualParticipantReading";
import RitualSourceEditor, {
  type RitualSourceV2Ready,
} from "./RitualSourceEditor";
import { RitualEditorHostOwnerV2 } from "./ritualEditorHostV2Owner";
import type { RitualEditorReverseSeedV2 } from "./ritualEditorHostV2ReverseTransfer";
import {
  RitualEditorHostSessionV2,
  type RitualSourceHostOptionsV2,
} from "./ritualEditorHostV2Session";
import type { RitualEditorTransferScopeV2 } from "./ritualEditorHostV2Transfer";
import {
  ritualEditorHostV2UiText as messages,
  ritualEditorHostV2Notices as notices,
} from "./ritualEditorHostV2UiText";
import type { RitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";
import {
  isRitualEditorRecoveryV2,
  type RitualEditorRecoveryV2,
} from "./ritualEditorRecoveryV2";
import type {
  RitualSourceHostBaseV2,
  RitualSourceHostPortsV2,
} from "./ritualSourceHostV2Contract";
import type {
  RitualSourceV2Destination,
  RitualSourceV2DestinationSurface,
} from "./ritualSourceV2Destination";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import type { RitualVisualRecovery } from "./ritualVisualRecoveryContract";
import SemanticPublication, {
  type SemanticPublicationStore,
} from "./SemanticPublication";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

const ParticipantReading = React.memo(RitualParticipantReading);

type VisualModule = typeof import("./ritualEditorHostV2Visual");
type ReverseModule = typeof import("./ritualVisualV2SourceTransfer");
type SourceReady = { generation: number; handle: RitualSourceV2Ready };

/** English ritual authoring host, mounted after verified admission.
 * Supply stable client-owned ports/base and existing reader DocContext above it.
 * A new generation is an external load: the caller MUST flush/export before
 * replacing/evicting it. Keep one owner per account/ritual, including hidden trees.
 */
export interface RitualEditorHostV2Props {
  readonly generation: string;
  readonly onDraftDiscarded?: () => void;
  readonly participantStore?: SemanticPublicationStore;
  readonly base: RitualSourceHostBaseV2;
  readonly ports: RitualSourceHostPortsV2;
  /** Captured client services, stable for this load. Production pairing requires
   * the existing app-lived queue; isolated authoring fixtures may omit it. */
  readonly recovery?: RitualEditorRecoveryV2;
  /** Trusted exact JSON initiation, captured by the verified production factory.
   * Omission retains the independent fixture's existing download helper. */
  readonly downloadRecovery?: (json: string, current: () => boolean) => boolean;
  /** Captured for this load. Production factories must supply the slot guard. */
  readonly admit?: RitualSourceHostOptionsV2["admit"];
  /** Reveal this owner after failed departure, including an Activity-hidden host. */
  readonly revealForRecovery: () => void;
  /** Initial ownership failure only, before this Core was ever writable. The
   * verified wrapper may offer a fresh load; later writer loss retains this UI. */
  readonly onInitialReadOnly?: () => void;
}

/** Abort-aware editor loading before a physical preparation is consumed. */
async function loadEditorModule<T>(
  signal: AbortSignal,
  load: () => Promise<T>,
): Promise<T> {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  let cancel = () => {};
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", cancel, { once: true });
  });
  try {
    return await Promise.race([load(), aborted]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
function loadVisual(signal: AbortSignal): Promise<VisualModule> {
  return loadEditorModule(signal, () => import("./ritualEditorHostV2Visual"));
}
function loadReverse(signal: AbortSignal): Promise<ReverseModule> {
  return loadEditorModule(
    signal,
    () => import("./ritualVisualV2SourceTransfer"),
  );
}
interface SourceMountRequest {
  readonly seed: RitualEditorReverseSeedV2;
  readonly destination: RitualSourceV2Destination;
  readonly mounted: Promise<boolean>;
  bound(): void;
  cancel(): void;
}
/** Pure request allocation outside any leaving PM/bridge lexical scope.
 * The promise contains only a boolean, never a Ready/physical-view handle.
 * Mount settlement does not remove the React slot or dispose its controller.
 */
function createSourceMountRequest(
  seed: RitualEditorReverseSeedV2,
  destination: RitualSourceV2Destination,
  signal: AbortSignal,
): SourceMountRequest {
  let resolve: ((value: boolean) => void) | null = null;
  const mounted = new Promise<boolean>((yes) => {
    resolve = yes;
  });
  const settle = (value: boolean) => {
    signal.removeEventListener("abort", cancel);
    const finish = resolve;
    resolve = null;
    finish?.(value);
  };
  const cancel = () => settle(false);
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  return { seed, destination, mounted, bound: () => settle(true), cancel };
}
type FocusRequest =
  | {
      kind: "source";
      generation: number;
      surface: RitualSourceV2DestinationSurface;
    }
  | { kind: "visual"; surface: RitualEditorVisualSurfaceV2 };

// Persistent destination callbacks are built outside Source Ready's lexical scope.
function mountTransferSurface(
  module: VisualModule,
  document: RitualSemanticDocumentV2,
  scope: RitualEditorTransferScopeV2,
  element: HTMLElement,
  label: string,
  onIssue: () => void,
) {
  return module.prepareRitualEditorVisualSurfaceV2(
    { kind: "source", document },
    {
      element,
      label,
      current: scope.destinationCurrent,
      capture: scope.capture,
      onPhysical: scope.retainPhysical,
      onIssue,
    },
  );
}
function exportRecovery(core: RitualEditorHostSessionV2) {
  const url = URL.createObjectURL(
    new Blob([core.exportJson()], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "ritual-editor-recovery.json";
  link.style.display = "none";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

/** Key the resource owner by load, account and ritual; locale never changes it. */
export function RitualEditorHostV2(props: RitualEditorHostV2Props) {
  if (props.recovery && !isRitualEditorRecoveryV2(props.recovery))
    throw new TypeError("Invalid editor recovery bundle");
  return (
    <EditorHost
      key={JSON.stringify([
        props.generation,
        props.base.ownerId,
        props.base.ritualId,
      ])}
      {...props}
    />
  );
}
function EditorHost({
  base,
  ports,
  admit,
  generation,
  revealForRecovery,
  recovery,
  downloadRecovery,
  participantStore,
  onDraftDiscarded,
  onInitialReadOnly,
}: RitualEditorHostV2Props) {
  const { t, locale } = useUiLanguage();
  const root = React.useRef<HTMLDivElement>(null);
  const titleInput = React.useRef<HTMLInputElement | HTMLTextAreaElement>(null),
    titleComposing = React.useRef(false);
  const visualElement = React.useRef<HTMLDivElement>(null);
  const sourceElement = React.useRef<HTMLDivElement>(null);
  const ready = React.useRef<SourceReady | null>(null);
  const visual = React.useRef<RitualEditorVisualSurfaceV2 | null>(null);
  const [sourceRequest, setSourceRequest] =
    React.useState<SourceMountRequest | null>(null);
  const [focusRequest, setFocusRequest] = React.useState<FocusRequest | null>(
    null,
  );
  const [retiredGeneration, setRetiredGeneration] = React.useState(-1);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [exportFailed, setExportFailed] = React.useState(false);
  const departureAcknowledged = React.useRef<number | null>(null);
  const everWritable = React.useRef(false),
    ownershipReported = React.useRef(false),
    initialReadOnly = React.useRef(onInitialReadOnly);
  React.useLayoutEffect(() => {
    initialReadOnly.current = onInitialReadOnly;
  }, [onInitialReadOnly]);
  // Updated in layout, so async preparation uses the committed UI language.
  const label = React.useRef(t(messages.visual));
  const [discardFailed, setDiscardFailed] = React.useState(false);
  const [discarding, setDiscarding] = React.useState(false);
  const [owner] = React.useState(
    () =>
      new RitualEditorHostOwnerV2({
        recovery: recovery?.queue,
        retiredRecovery: recovery?.retired,
        create: (options) =>
          new RitualEditorHostSessionV2(
            base,
            {
              ...ports,
              prepareVisual: async (
                recovery: RitualVisualRecovery,
                signal,
                current,
                retainPhysical,
              ) => {
                const module = await loadVisual(signal);
                const element = visualElement.current;
                if (!current() || !element?.isConnected) return null;
                const surface = module.prepareRitualEditorVisualSurfaceV2(
                  { kind: "recovery", recovery },
                  {
                    element,
                    label: label.current,
                    current,
                    onPhysical: retainPhysical,
                    capture: (input) =>
                      owner.core?.captureVisualContent(input) ?? false,
                    onIssue: () => {
                      departureAcknowledged.current = null;
                      owner.reportCaptureIssue();
                    },
                  },
                );
                visual.current = surface;
                return surface;
              },
            },
            {
              ...options,
              changed(view) {
                if (view.writable) everWritable.current = true;
                options.changed(view);
              },
              ...(admit ? { admit } : {}),
            },
            true,
          ),
        installDeparture: (core) =>
          installDraftDepartureGuard(
            {
              pending: () => {
                const view = core.view;
                if (departureAcknowledged.current === view.sequence)
                  return false;
                return (
                  owner.snapshot.issue === "capture" ||
                  view.sequence > view.durableSequence ||
                  (view.mode === "visual" &&
                    !!view.visualInput &&
                    view.visualInput.durability !== "ready")
                );
              },
              flush: async () => {
                if (owner.closing) {
                  await owner.closing;
                  if (
                    core.view.sequence > core.view.durableSequence ||
                    owner.snapshot.issue
                  )
                    throw Error("Recovery required");
                  return;
                }
                // These checks settle current physical input, without requiring semantic
                // validity. Invalid source/PM remains eligible for exact local recovery.
                if (core.view.mode === "source")
                  await ready.current?.handle.flush();
                else await visual.current?.checkSave();
                if (owner.snapshot.issue) throw Error("Recovery required");
                await core.flushLocal();
              },
              failed: () => {
                setNotice(messages.departureFailed);
                try {
                  revealForRecovery();
                } catch {
                  /* This owner retains its recovery state. */
                }
              },
            },
            {
              document,
              window,
              pendingFields: hasPendingEdits,
              flushFields: () =>
                flushSync(() => {
                  flushPendingEdits();
                }),
            },
          ),
        beforeDispose: () => {
          if (visual.current?.captureNow() === "refused")
            throw Error("Capture refused");
        },
      }),
  );
  React.useLayoutEffect(
    () => () => {
      const input = titleInput.current,
        core = owner.core;
      if (!input || !core) return;
      // A textarea normalizes CR/CRLF when presenting a controlled value. Keep
      // unchanged saved bytes; actual input/change events still capture edits.
      const titleView = core.view;
      const currentTitle = titleView.liveTitle ?? titleView.capture?.title;
      const value =
        currentTitle !== undefined &&
        currentTitle.replace(/\r\n?/g, "\n") === input.value
          ? currentTitle
          : input.value;
      core.retainPhysicalTitle(value, titleComposing.current);
      try {
        core.captureTitle(value);
      } catch {
        owner.reportCaptureIssue();
      }
    },
    [owner],
  );
  const [snapshot, setSnapshot] = React.useState(owner.snapshot);
  const version = React.useRef(snapshot.version);
  React.useLayoutEffect(() => {
    version.current = snapshot.version;
  });
  React.useLayoutEffect(
    () => owner.connect(root.current!, version.current, setSnapshot),
    [owner],
  );
  React.useEffect(() => owner.start(), [owner]);
  const getSurface = React.useCallback(() => visual.current, []);
  const reportCaptureIssue = React.useCallback(() => {
    departureAcknowledged.current = null;
    owner.reportCaptureIssue();
  }, [owner]);
  const reportAdoptedIssue = React.useCallback(() => {
    if (owner.core?.view.mode === "visual") {
      departureAcknowledged.current = null;
      owner.reportCaptureIssue();
    }
  }, [owner]);
  const core = snapshot.core,
    view = snapshot.view;
  const locked = !view?.writable || !!snapshot.issue || !!view?.surfaceCleanup;
  React.useEffect(() => {
    if (
      owner.active &&
      !everWritable.current &&
      !ownershipReported.current &&
      view?.phase === "read-only" &&
      view.issue === "ownership" &&
      initialReadOnly.current
    ) {
      ownershipReported.current = true;
      try {
        initialReadOnly.current();
      } catch {
        // An optional wrapper notification cannot unwind native capture.
      }
    }
  }, [owner, view?.phase, view?.issue]);
  React.useLayoutEffect(() => {
    label.current = t(messages.visual);
    visual.current?.setLabel(label.current);
    visual.current?.setWritable(view?.mode === "visual" && !locked);
  }, [t, locked, view?.mode]);
  const sourceVisible =
    !!view?.capture &&
    view.mode === "source" &&
    view.sourceGeneration > 0 &&
    retiredGeneration !== view.sourceGeneration &&
    (!sourceRequest || sourceRequest.seed.sourceCurrent());
  const busy =
    !!view?.switching || view?.phase === "flushing" || view?.phase === "saving";
  const sourceRequestCurrent = sourceRequest?.seed.current() ?? false;
  const pendingSource = sourceRequestCurrent ? sourceRequest : null;
  const sourceMounted = sourceVisible || !!pendingSource;
  React.useLayoutEffect(() => {
    if (!sourceRequest) return;
    // Wait for the Source snapshot to COMMIT before dropping pending props.
    // The same keyed SourceSlot retains its injected lease/configuration.
    if (!sourceRequestCurrent) sourceRequest.cancel();
    if (
      !sourceRequestCurrent ||
      (view?.mode === "source" &&
        view.sourceGeneration === sourceRequest.seed.lease.generation)
    )
      setSourceRequest((value) => (value === sourceRequest ? null : value));
  }, [sourceRequest, sourceRequestCurrent, view?.mode, view?.sourceGeneration]);
  React.useLayoutEffect(() => {
    if (!focusRequest || !owner.active || !core) return;
    if (focusRequest.kind === "source") {
      if (
        core.view.mode !== "source" ||
        core.view.sourceGeneration !== focusRequest.generation
      ) {
        setFocusRequest(null);
        return;
      }
      if (
        view?.mode === "source" &&
        view.sourceGeneration === focusRequest.generation &&
        sourceVisible
      ) {
        setFocusRequest(null);
        try {
          focusRequest.surface.focus();
        } catch {
          /* Focus is best effort, once. */
        }
      }
    } else {
      const surface = focusRequest.surface;
      if (
        core.view.mode !== "visual" ||
        visual.current !== surface ||
        !surface.current()
      ) {
        setFocusRequest(null);
        return;
      }
      // Core can adopt before its React snapshot makes the section visible.
      if (view?.mode !== "visual") return;
      setFocusRequest(null);
      try {
        surface.target.editor.view.focus();
      } catch {
        /* Focus is best effort, once. */
      }
    }
  }, [
    core,
    owner,
    focusRequest,
    sourceVisible,
    view?.mode,
    view?.sourceGeneration,
  ]);
  async function save() {
    if (
      !owner.active ||
      !core ||
      owner.snapshot.issue ||
      !core.view.writable ||
      core.view.surfaceCleanup
    )
      return;
    setNotice(null);
    const live = core.view;
    const result = live.pending
      ? await core.retryPending()
      : live.mode === "visual"
        ? await core.saveVisual(
            () =>
              visual.current?.checkSave() ??
              Promise.resolve({ kind: "unavailable" }),
          )
        : await core.save(
            () =>
              ready.current?.handle.flush() ??
              Promise.resolve({ kind: "unavailable" }),
          );
    if (!owner.active) return;
    if (result === "invalid") setNotice(messages.invalidSave);
    else if (result === "busy") setNotice(messages.busySave);
    else if (result === "saved")
      setNotice(core.view.unsaved ? messages.savedOlder : messages.saved);
  }
  async function switchVisual() {
    if (
      !owner.active ||
      !core ||
      owner.snapshot.issue ||
      !core.view.writable ||
      core.view.surfaceCleanup
    )
      return;
    const leaving = ready.current;
    if (
      !leaving?.handle.visualHandoff ||
      leaving.generation !== core.view.sourceGeneration
    )
      return;
    setNotice(null);
    const result = await core.switchSourceToVisual({
      prepare: async (scope) => {
        const module = await loadVisual(scope.signal);
        if (!owner.active || !scope.current() || ready.current !== leaving)
          return { kind: "busy" };
        const preparedSurface: { value: RitualEditorVisualSurfaceV2 | null } = {
          value: null,
        };
        const result = await leaving.handle.visualHandoff!.prepare({
          signal: scope.signal,
          current: scope.current,
          prepare: async (document) => {
            const element = visualElement.current;
            if (!element?.isConnected || !scope.current() || !owner.active)
              return null;
            const surface = mountTransferSurface(
              module,
              document,
              scope,
              element,
              label.current,
              reportAdoptedIssue,
            );
            preparedSurface.value = surface;
            visual.current = surface;
            return surface?.target ?? null;
          },
        });
        if (result.kind !== "prepared") return result;
        const surface = preparedSurface.value;
        if (!surface) {
          result.dispose();
          return { kind: "unavailable" };
        }
        return { ...result, surface, inspect: surface.inspect };
      },
      destroyLeaving: () => {
        if (
          !owner.active ||
          ready.current !== leaving ||
          core.view.sourceGeneration !== leaving.generation
        )
          throw Error("Source is inactive");
        flushSync(() => setRetiredGeneration(leaving.generation));
        if (sourceElement.current?.querySelector(".cm-editor"))
          throw Error("Source remains mounted");
      },
    });
    if (result !== "activated") visual.current = null;
    if (!owner.active) return;
    if (result === "activated") {
      const surface = visual.current;
      if (surface?.current()) setFocusRequest({ kind: "visual", surface });
    } else if (result === "recreate-source") setNotice(messages.recreated);
    else if (result === "blocked") setNotice(messages.cleanup);
    else if (result !== "activated" && result !== "inactive")
      setNotice(messages.switchRefused);
  }
  function convertAddress() {
    if (!owner.active) return;
    if (!core || owner.snapshot.issue) {
      setNotice(messages.addressNotReady);
      return;
    }
    const live = core.view;
    const surface = visual.current;
    if (
      !live.writable ||
      live.mode !== "visual" ||
      live.surfaceCleanup ||
      live.switching ||
      live.phase === "flushing" ||
      live.phase === "saving" ||
      live.visualRestoring ||
      !surface?.current()
    ) {
      setNotice(messages.addressNotReady);
      return;
    }
    const converted = surface.convertSelectedAddress();
    if (
      !owner.active ||
      visual.current !== surface ||
      !surface.current() ||
      core.view.mode !== "visual"
    )
      return;
    setNotice(
      converted === "converted"
        ? null
        : converted === "not-ready"
          ? messages.addressNotReady
          : messages.addressRefused,
    );
    if (converted === "converted") setFocusRequest({ kind: "visual", surface });
  }
  async function switchSource() {
    if (
      !owner.active ||
      !core ||
      owner.snapshot.issue ||
      !core.view.writable ||
      core.view.surfaceCleanup
    )
      return;
    const leaving = visual.current;
    if (!leaving?.current() || core.view.mode !== "visual") return;
    const mounted: { value: SourceMountRequest | null } = { value: null };
    setNotice(null);
    const result = await core.switchVisualToSource({
      prepare: async (scope) => {
        const module = await loadReverse(scope.signal);
        if (!owner.active || !scope.current() || visual.current !== leaving)
          return { kind: "busy" };
        return module.prepareRitualVisualV2SourceTransfer({
          visual: leaving,
          scope,
          mountDestination: (destination, seed, signal) => {
            if (!owner.active || !seed.current()) return Promise.resolve(false);
            mounted.value = createSourceMountRequest(seed, destination, signal);
            setSourceRequest(mounted.value);
            return mounted.value.mounted;
          },
        });
      },
      destroyLeaving: () => {
        // Core has rechecked its stamp and hide cancels either pending transfer.
        // This trusted port always enters physical retirement once called.
        if (visual.current === leaving) visual.current = null;
        leaving.dispose();
      },
    });
    if (result !== "activated" && visual.current && !visual.current.current())
      visual.current = null;
    if (!owner.active) return;
    const request = mounted.value;
    if (result === "activated") {
      if (request)
        setFocusRequest({
          kind: "source",
          generation: request.seed.lease.generation,
          surface: request.destination.surface,
        });
      // Pending props are removed only by the matching committed Source layout.
    } else {
      if (request)
        setSourceRequest((value) => (value === request ? null : value));
      const retained = visual.current;
      if (
        core.view.mode === "visual" &&
        !core.view.surfaceCleanup &&
        retained?.current()
      )
        setFocusRequest({ kind: "visual", surface: retained });
      if (result === "recreate-visual") setNotice(messages.reverseRecreated);
      else if (result === "blocked") setNotice(messages.cleanup);
      else if (result !== "inactive") setNotice(messages.reverseRefused);
    }
  }
  return (
    <Stack
      ref={root}
      spacing={2}
      lang={locale}
      dir={locale === "he" ? "rtl" : "ltr"}
    >
      <Typography component="h2" variant="h6">
        {t(messages.heading)}
      </Typography>
      {!core || !view ? (
        <Typography role="status">{t(messages.opening)}</Typography>
      ) : (
        <>
          {participantStore && !locked && (
            <Stack
              direction="row"
              useFlexGap
              sx={{ flexWrap: "wrap", alignItems: "center" }}
            >
              <SemanticPublication
                key={view.baseRevisionId}
                actorId={base.ownerId}
                ritualId={base.ritualId}
                revisionId={view.baseRevisionId}
                version={view.baseVersion}
                enabled={!view.pending && view.phase === "editing"}
                participantStore={participantStore}
              />
              <RitualEditorMenu
                actorId={base.ownerId}
                ritualId={base.ritualId}
                unsavedChanges={view.unsaved}
                managementDisabled={
                  busy || view.unsaved || !!view.pending || !!view.issue
                }
              />
            </Stack>
          )}
          {snapshot.issue && (
            <Alert severity="error">
              {t(
                snapshot.issue === "construction"
                  ? messages.construction
                  : messages.captureFailed,
              )}
            </Alert>
          )}
          {view.issue && (
            <Alert severity={view.issue === "ownership" ? "info" : "warning"}>
              {t(notices[view.issue])}
            </Alert>
          )}
          {view.persistenceIssue && (
            <Alert severity="warning">
              {t(notices[view.persistenceIssue])}
            </Alert>
          )}
          {onDraftDiscarded &&
            !snapshot.issue &&
            view.phase === "reconcile" &&
            view.sequence === view.durableSequence && (
              <Button
                color="error"
                disabled={discarding}
                onClick={async () => {
                  if (
                    !owner.active ||
                    !window.confirm(
                      t(
                        view.pending
                          ? messages.discardPending
                          : messages.discardConfirm,
                      ),
                    )
                  )
                    return;
                  setDiscarding(true);
                  const discarded = await core.discardConflictingDraft(
                    view.sequence,
                  );
                  if (!owner.active) return;
                  if (discarded) onDraftDiscarded();
                  else {
                    setDiscardFailed(true);
                    setDiscarding(false);
                  }
                }}
              >
                {t(messages.discard)}
              </Button>
            )}
          {discardFailed && (
            <Alert severity="warning">{t(messages.discardFailed)}</Alert>
          )}
          {view.pending && view.phase !== "reconcile" && (
            <Alert severity="warning">{t(messages.pending)}</Alert>
          )}
          {view.mode === "source" &&
            view.capture &&
            view.sourceStatus !== "valid" && (
              <Alert severity="info">
                {t(
                  view.sourceStatus === "checking"
                    ? messages.checking
                    : view.sourceStatus === "invalid"
                      ? messages.invalidSource
                      : messages.unavailableSource,
                )}
              </Alert>
            )}
          {view.visualInput && view.visualInput.validation !== "valid" && (
            <Alert severity="info">{t(messages.visualPreview)}</Alert>
          )}
          {view.visualInput && view.visualInput.durability !== "ready" && (
            <Alert severity="warning">{t(messages.lag)}</Alert>
          )}
          {notice &&
            (notice !== messages.leavingAllowed ||
              departureAcknowledged.current === view.sequence) && (
              <Typography role="status">{t(notice)}</Typography>
            )}
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: "wrap" }}
          >
            <Button
              type="button"
              variant="contained"
              disabled={
                locked ||
                busy ||
                !view.capture ||
                (!view.pending &&
                  view.mode === "source" &&
                  view.sourceStatus === "unavailable")
              }
              onClick={() => void save()}
            >
              {t(view.pending ? messages.retry : messages.save)}
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!owner.active) return;
                try {
                  if (downloadRecovery) {
                    if (
                      !downloadRecovery(core.exportJson(), () => owner.active)
                    ) {
                      if (owner.active) setExportFailed(true);
                      return;
                    }
                  } else exportRecovery(core);
                  setExportFailed(false);
                } catch {
                  setExportFailed(true);
                }
              }}
            >
              {t(messages.export)}
            </Button>
            {view.mode === "source" && !view.surfaceCleanup && (
              <Button
                type="button"
                disabled={
                  locked ||
                  busy ||
                  !sourceVisible ||
                  view.sourceStatus === "unavailable"
                }
                onClick={() => void switchVisual()}
              >
                {t(messages.switchVisual)}
              </Button>
            )}
            {view.mode === "visual" && !view.surfaceCleanup && (
              <Button
                type="button"
                disabled={
                  locked ||
                  busy ||
                  !!view.visualRestoring ||
                  !!owner.snapshot.issue
                }
                onMouseDown={(event) => {
                  if (event.button === 0) event.preventDefault();
                }}
                onClick={convertAddress}
              >
                {t(messages.convertAddress)}
              </Button>
            )}
            {view.mode === "visual" && !view.surfaceCleanup && (
              <Button
                type="button"
                disabled={locked || busy || !!view.visualRestoring}
                onClick={() => void switchSource()}
              >
                {t(messages.switchSource)}
              </Button>
            )}
            {view.switching && (
              <Button
                type="button"
                onClick={() => {
                  if (owner.active) {
                    core.cancelSourceToVisual();
                    core.cancelVisualToSource();
                  }
                }}
              >
                {t(messages.cancelSwitch)}
              </Button>
            )}
            {view.mode === "source" && view.sourceStatus === "unavailable" && (
              <Button
                type="button"
                disabled={locked || busy}
                onClick={() => {
                  if (
                    !owner.active ||
                    owner.snapshot.issue ||
                    !core.view.writable ||
                    core.view.switching ||
                    core.view.surfaceCleanup ||
                    core.view.mode !== "source" ||
                    core.view.sourceStatus !== "unavailable"
                  )
                    return;
                  const old = core.view.sourceGeneration;
                  flushSync(() => setRetiredGeneration(old));
                  if (
                    !core.replaceParser() &&
                    core.view.sourceGeneration === old
                  )
                    setRetiredGeneration(-1);
                }}
              >
                {t(messages.restart)}
              </Button>
            )}
          </Stack>
          {exportFailed && (
            <Alert severity="error">{t(messages.exportFailed)}</Alert>
          )}
          {(snapshot.issue === "capture" ||
            view.surfaceCleanup ||
            view.issue === "draft-limit" ||
            view.issue === "local-write" ||
            (!view.writable && view.sequence > view.durableSequence)) && (
            <Button
              type="button"
              onClick={() => {
                if (!owner.active) return;
                departureAcknowledged.current = core.view.sequence;
                setNotice(messages.leavingAllowed);
              }}
            >
              {t(messages.allowLeaving)}
            </Button>
          )}
          {view.mode === "source" && view.sourceStatus === "unavailable" && (
            <Typography sx={{ color: "text.secondary" }}>
              {t(messages.restartHelp)}
            </Typography>
          )}
          {view.capture && (
            <TextField
              label={t(messages.title)}
              multiline
              maxRows={4}
              slotProps={{
                htmlInput: {
                  lang: "en",
                  dir: "ltr",
                  ref: titleInput,
                  onCompositionStart: () => {
                    titleComposing.current = true;
                  },
                  onCompositionEnd: () => {
                    titleComposing.current = false;
                  },
                },
              }}
              value={view.liveTitle ?? view.capture.title}
              disabled={locked}
              onChange={(event) => {
                if (owner.active) core.captureTitle(event.target.value);
              }}
            />
          )}
        </>
      )}
      <Box
        component="section"
        ref={sourceElement}
        aria-label={t(messages.source)}
        hidden={!sourceVisible}
        inert={!sourceVisible}
      >
        <div lang="en" dir="ltr">
          {sourceMounted && core && (
            <SourceSlot
              key={
                pendingSource?.seed.lease.generation ?? view!.sourceGeneration
              }
              request={pendingSource ?? undefined}
              core={core}
              generation={generation}
              ready={ready}
              disabled={locked}
            />
          )}
        </div>
      </Box>
      <Box
        component="section"
        aria-label={t(messages.visual)}
        hidden={view?.mode !== "visual"}
      >
        <RitualEditorVisualSlotV2
          elementRef={visualElement}
          getSurface={getSurface}
          onCaptureIssue={reportCaptureIssue}
        />
      </Box>
      {snapshot.document && view?.capture && (
        <ParticipantReading
          document={snapshot.document}
          generation={generation}
        />
      )}
    </Stack>
  );
}
const SourceSlot = React.memo(function SourceSlot({
  core,
  generation,
  ready,
  disabled,
  request,
}: {
  core: RitualEditorHostSessionV2;
  generation: string;
  ready: React.RefObject<SourceReady | null>;
  disabled: boolean;
  request?: SourceMountRequest;
}) {
  const [initial] = React.useState(() => ({
    request,
    lease: request?.seed.lease ?? core.leaseSource(),
  }));
  const { lease } = initial;
  const ownedReady = React.useRef<RitualSourceV2Ready | null>(null);
  const [v2] = React.useState(() => ({
    generation: `${generation}:${lease.generation}`,
    initialIdentities: initial.request
      ? []
      : core.view.capture!.sourceIdentities,
    ...(initial.request
      ? {
          sourceDestination: {
            controller: initial.request.destination,
          },
        }
      : {}),
    allowVisualHandoff: true,
    onPhysical: lease.retainPhysical,
    onReady(handle: RitualSourceV2Ready | null) {
      if (handle) ready.current = { generation: lease.generation, handle };
      else if (ready.current?.handle === ownedReady.current)
        ready.current = null;
      ownedReady.current = handle;
      if (handle?.sourceDestination) initial.request?.bound();
    },
    options: {
      current: lease.current,
      adopt: readRitualSourceV2Document,
      createClient: lease.createParser,
      onSnapshot(
        snapshot: ReturnType<RitualSourceV2Ready["snapshot"]>,
        changed: boolean,
      ) {
        const staged = initial.request && !initial.request.seed.sourceCurrent();
        const live = staged
          ? {
              sourceBuffer: initial.request!.seed.source,
              documentJson: JSON.stringify(initial.request!.seed.document),
              sourceDirty: false,
            }
          : core.view.capture;
        if (!live) return;
        const sameText =
          snapshot.sourceBuffer.replace(/\r\n?/g, "\n") ===
          live.sourceBuffer.replace(/\r\n?/g, "\n");
        lease.capture({
          documentJson: live.documentJson,
          sourceBuffer: sameText ? live.sourceBuffer : snapshot.sourceBuffer,
          sourceIdentities: snapshot.sourceIdentities,
          sourceDirty: changed || live.sourceDirty,
        });
      },
      onValidated: lease.validated,
      onStatus: lease.status,
      onError: () => {
        lease.status("unavailable");
        initial.request?.cancel();
      },
    },
  }));
  return (
    <RitualSourceEditor
      dialect="pug-v2"
      value={
        initial.request
          ? initial.request.seed.source
          : core.view.capture!.sourceBuffer
      }
      disabled={disabled}
      v2={v2}
    />
  );
});
