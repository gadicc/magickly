"use client";

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Typography,
} from "@mui/material";
import { usePathname } from "next/navigation";
import React from "react";
import type {
  CeremonyContextControlsProps,
  SelectedCeremonyDate,
} from "@/doc/CeremonyContextControls";
import {
  type PrivateDisplayGate,
  PrivateDisplayProvider,
  usePrivateDisplay,
} from "@/doc/privateDisplay";
import {
  createPrivateParticipantActions,
  type PrivateParticipantActions,
} from "@/doc/ritualParticipantActions";
import {
  type RitualParticipantBindingSchema,
  readRitualParticipantBindingSchema,
} from "@/doc/ritualParticipantBindings";
import {
  type ParticipantTempleContextView,
  RitualParticipantMemory,
} from "@/doc/ritualParticipantMemory";
import {
  ceremonyReadingSelectionKey,
  createPrivateParticipantSourceActions,
} from "@/doc/ritualParticipantSourceActions";
import { createPrivateTempleContextActions } from "@/doc/ritualParticipantTempleActions";
import { watchRitualPublication } from "@/doc/ritualPublicationNotice";
import {
  parseRitualRouteIdentity,
  ritualRouteIdFromPath,
} from "@/doc/ritualRouteIdentity";
import type {
  TempleContextActions,
  TempleContextControlsProps,
} from "@/doc/TempleContextControls";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { getBrowserOfflineRuntime } from "@/offline/browserRuntime";
import {
  type CeremonyChooserView,
  createCeremonyChooser,
} from "@/offline/ceremonyChooser";
import { fetchCeremonyContext } from "@/offline/ceremonyContextClient";
import type { OfflineAccount } from "@/offline/lease";
import type { OfflineOperation } from "@/offline/lifecycle";
import {
  type OfflineFetchReport,
  refreshOfflineRitual,
} from "@/offline/ritualDownload";
import {
  prepareRitualReaderView,
  type RitualReaderView,
  verifyRitualReaderAsset,
} from "@/offline/ritualReaderView";
import type { RitualBundleAnyV } from "@/offline/storage";
import { fetchTempleContext } from "@/offline/templeContextClient";
import { templeContextSha256 } from "@/offline/templeContextTransport";
import ReaderShell from "../ReaderShell";
import DocRender from "./DocRender";
import ParticipantDocReading from "./ParticipantDocReading";

type UpdateStatus = "available" | "updating" | "failed" | null;

type ReaderState =
  | {
      routeKey: string;
      kind: "loading" | "locked" | "unavailable";
      update?: UpdateStatus;
      title: null;
      reading: null;
    }
  | {
      routeKey: string;
      kind: "ready";
      title: string;
      reading: RitualReaderView;
      generation: string;
      update: UpdateStatus;
      display: PrivateDisplayGate;
      fieldKey: number;
      memory: RitualParticipantMemory;
      privateActions: PrivateParticipantActions;
      ceremonyContext: CeremonyContextControlsProps | null;
      context: ParticipantTempleContextView;
      contextActions: TempleContextActions;
      contextChoices: TempleContextControlsProps["choices"];
      batch: { urls: string[]; release(urls: Iterable<string>): void };
    };

type ReplacePin = Readonly<OfflineAccount>;
const matchesAccount = (
  pin: ReplacePin | null,
  account: OfflineAccount | null,
) =>
  pin !== null &&
  account !== null &&
  pin.ownerId === account.ownerId &&
  pin.epoch === account.epoch;

function currentRouteId(routerPathname: string): string | null {
  return (
    ritualRouteIdFromPath(routerPathname) ??
    (typeof window === "undefined"
      ? null
      : ritualRouteIdFromPath(window.location.pathname))
  );
}

export default function PrivateRitualReader({
  resolvedRitualId = null,
  routeAlias = null,
}: {
  resolvedRitualId?: string | null;
  routeAlias?: string | null;
}) {
  const { t: translateUi } = useUiLanguage();

  const routerPathname = usePathname();
  const routeId = currentRouteId(routerPathname);
  const validRoute = parseRitualRouteIdentity(routeId) !== null;
  const routeKey = JSON.stringify([routeId, resolvedRitualId, routeAlias]);
  const [ritual, setRitual] = React.useState<{
    routeKey: string;
    id: string | null;
  }>({ routeKey, id: null });
  const [state, setState] = React.useState<ReaderState>({
    routeKey,
    kind: "loading",
    title: null,
    reading: null,
  });
  const refreshRef = React.useRef<
    (action: "retry" | "replace" | "update") => void
  >(() => {});
  const showingProtectedContent = React.useRef(false);
  const displaySerial = React.useRef(0);
  const committedBatch =
    state.routeKey === routeKey && state.kind === "ready" ? state.batch : null;
  React.useEffect(
    () => () => {
      // Release replaced images after their old body leaves the committed tree.
      committedBatch?.release(committedBatch.urls);
    },
    [committedBatch],
  );

  React.useEffect(() => {
    const identity = parseRitualRouteIdentity(routeId);
    showingProtectedContent.current = false;
    setRitual({ routeKey, id: null });
    setState({ routeKey, kind: "loading", title: null, reading: null });
    if (!identity) {
      setState({ routeKey, kind: "unavailable", title: null, reading: null });
      return;
    }
    let disposed = false;
    let runtime: ReturnType<typeof getBrowserOfflineRuntime>;
    try {
      runtime = getBrowserOfflineRuntime();
    } catch {
      setState({ routeKey, kind: "unavailable", title: null, reading: null });
      return;
    }
    let loadSequence = 0;
    let pendingLoads = 0;
    const memory = new RitualParticipantMemory();
    let refreshing = false;
    let refreshPending: { replaceFor: ReplacePin | null } | null = null;
    let id: string | null = null;
    let registration: ReturnType<typeof runtime.coordinator.register> | null =
      null;
    let unsubscribeState = () => {};
    let stopWatching = () => {};
    let accountPin: ReplacePin | null = null;
    let readingId: string | null = null;
    let offeredFor: string | null = null;
    let approvedFor: string | null = null;
    let update: UpdateStatus = null;
    const offerUpdate = (
      heldId: string | null,
      status: UpdateStatus = "available",
    ) => {
      offeredFor = heldId;
      const next = heldId ? status : null;
      update = next;
      setState((current) =>
        current.routeKey === routeKey &&
        (current.kind === "ready" || current.kind === "unavailable") &&
        current.update !== next
          ? { ...current, update: next }
          : current,
      );
    };
    let retryOnReturn = false;
    let initialRetry: number | undefined;
    let initialCheck = true;
    let damagedId: string | null = null;
    let checkedCopy = false;
    let repairAttempted = false;
    // The permission check and local asset verification can finish in either order.
    // Only repair a confirmed, still unreadable copy, once per account and visit.
    const tryRepair = () => {
      if (
        disposed ||
        refreshing ||
        repairAttempted ||
        !damagedId ||
        !checkedCopy ||
        !matchesAccount(accountPin, runtime.coordinator.state.account)
      )
        return;
      repairAttempted = true;
      requestRefresh(accountPin);
    };
    let contextTimer: number | null = null;
    let contextGeneration: string | null = null;
    let liveTicket: object | null = null;
    let currentDisplay: PrivateDisplayGate | null = null;
    let continuationKey: number | null = null;
    let contextSelectionBinding: {
      ownerId: string;
      ritualId: string;
      contentSha256: string;
    } | null = null;
    let contextChooser: ReturnType<typeof createCeremonyChooser> | null = null;
    let chooserModel: CeremonyChooserView | null = null;
    const selectedCeremonyDates = new WeakMap<object, SelectedCeremonyDate>();
    const sourceMarker = () => memory.templeIntent() ?? memory.ceremonyIntent();
    type ContextActionsScope = {
      ticket: object;
      generation: string;
      marker: object | null;
      actions: ReturnType<typeof createPrivateTempleContextActions>;
      ceremony: Omit<
        CeremonyContextControlsProps,
        "chooser" | "selectedDate"
      > | null;
    };
    let contextActionsCache: ContextActionsScope | null = null;
    const ceremonyControls = (
      scope: ContextActionsScope,
    ): CeremonyContextControlsProps | null =>
      scope.ceremony
        ? {
            ...scope.ceremony,
            chooser: chooserModel,
            selectedDate: scope.marker
              ? (selectedCeremonyDates.get(scope.marker) ?? null)
              : null,
          }
        : null;
    const contextActionsFor = (
      owner: ReturnType<typeof runtime.coordinator.register>,
      ticket: object,
      generation: string,
      marker: object | null,
    ): ContextActionsScope => {
      if (
        contextActionsCache?.ticket === ticket &&
        contextActionsCache.generation === generation &&
        contextActionsCache.marker === marker
      )
        return contextActionsCache;
      closeChooser();
      const current = () =>
        marker !== null &&
        !disposed &&
        liveTicket === ticket &&
        contextGeneration === generation &&
        sourceMarker() === marker;
      const actions = createPrivateTempleContextActions({
        memory,
        view: owner,
        coordinator: runtime.coordinator,
        isCurrent: current,
        publish: (clearChoices) =>
          publishContext(clearChoices ? null : undefined),
        refresh: () => void refreshContext(true),
      });
      let ceremony: ContextActionsScope["ceremony"] = null;
      const binding = contextSelectionBinding;
      if (binding && marker) {
        let chooser: ReturnType<typeof createCeremonyChooser>;
        const sourceActions = (choiceCurrent: () => boolean = () => true) =>
          createPrivateParticipantSourceActions({
            memory,
            binding,
            view: owner,
            coordinator: runtime.coordinator,
            isCurrent: () => current() && choiceCurrent(),
            beforeSwitch: () => {
              reconnect = null;
            },
            selected: (selection) => {
              const selectedMarker = memory.ceremonyIntent();
              if (selectedMarker)
                selectedCeremonyDates.set(
                  selectedMarker,
                  Object.freeze({
                    pinKey: ceremonyReadingSelectionKey(selection),
                    revision: selection.pin.revision,
                    performanceInstantMs: selection.performanceInstantMs,
                    timeZone: selection.timeZone,
                  }),
                );
            },
            closeChooser: () => {
              chooser.retire();
              chooserModel = null;
            },
            publish: () => {
              const changed = sourceMarker() !== marker;
              publishContext(null);
              if (changed && memory.ceremonyIntent()) void refreshContext();
            },
          });
        chooser = createCeremonyChooser({
          binding,
          view: owner,
          coordinator: runtime.coordinator,
          isCurrent: current,
          publish: (model) => {
            chooserModel = model;
            publishContext();
          },
          select: (selection, choiceCurrent) =>
            sourceActions(choiceCurrent).select(selection),
        });
        contextChooser = chooser;
        const switches = sourceActions();
        ceremony = Object.freeze({
          isCurrent: current,
          actions: Object.freeze({
            browse: () => {
              chooser.open();
            },
            check: actions.check,
            adopt: actions.adopt,
            detach: actions.detach,
            reapply: actions.reapply,
            discard: actions.discard,
            returnToTemple: switches.returnToTemple,
          }),
        });
      }
      contextActionsCache = { ticket, generation, marker, actions, ceremony };
      return contextActionsCache;
    };

    function closeChooser() {
      contextChooser?.close();
      contextChooser = null;
      chooserModel = null;
    }
    let reconnect: { retryOnLoad: boolean } | null = null;
    const clearContextTimer = () => {
      if (contextTimer !== null) window.clearTimeout(contextTimer);
      contextTimer = null;
    };
    const retirePresentation = () => {
      liveTicket = null;
      currentDisplay = null;
      continuationKey = null;
      closeChooser();
      contextSelectionBinding = null;
      contextActionsCache = null;
      clearContextTimer();
      contextGeneration = null;
      showingProtectedContent.current = false;
    };
    const showClosed = (kind: "loading" | "locked" | "unavailable") => {
      if (disposed) return;
      retirePresentation();
      setState({
        routeKey,
        kind,
        title: null,
        reading: null,
        update: kind === "unavailable" ? update : null,
      });
    };
    const publishContext = (
      choices?: TempleContextControlsProps["choices"],
    ) => {
      clearContextTimer();
      const generation = contextGeneration;
      const ticket = liveTicket;
      if (disposed || generation === null || ticket === null || !registration)
        return;
      const context = memory.contextView();
      const contextScope = contextActionsFor(
        registration,
        ticket,
        generation,
        sourceMarker(),
      );
      if (
        context.nextDeadlineMs !== null &&
        document.visibilityState === "visible"
      )
        contextTimer = window.setTimeout(
          () => runContextAction(() => {}),
          Math.max(0, context.nextDeadlineMs - Date.now()),
        );
      const ceremonyContext = ceremonyControls(contextScope);
      // Capture while protected. A queued React updater never reads a later
      // account's memory or applies an older generation to a replacement view.
      setState((previous) =>
        previous.kind === "ready" &&
        previous.routeKey === routeKey &&
        previous.memory === memory &&
        previous.generation === generation
          ? {
              ...previous,
              context,
              contextActions: contextScope.actions,
              ceremonyContext,
              ...(choices === undefined ? {} : { contextChoices: choices }),
            }
          : previous,
      );
    };
    const refreshContext = async (manual = false) => {
      if (disposed || !registration || contextGeneration === null) return;
      const operation = registration.begin();
      if (!operation) return;
      const wake = reconnect;
      if (memory.ceremonyIntent()) {
        const pending = memory.beginCeremony(
          manual ||
            (wake !== null && memory.readingContext().status !== "detached"),
        );
        publishContext();
        try {
          if (!pending) return;
          const reply = await fetchCeremonyContext(
            pending.request,
            pending.binding,
            [operation.signal, pending.abort.signal],
          );
          runtime.coordinator.commit(operation, () => {
            if (pending.abort.signal.aborted) return;
            if (wake && wake === reconnect) {
              if (reply || !wake.retryOnLoad) reconnect = null;
              else wake.retryOnLoad = false;
            }
            const outcome = memory.acceptCeremony(
              pending.request.requestId,
              reply,
            );
            memory.finishCeremony(pending.request.requestId);
            publishContext(null);
            if (outcome.refreshContent) requestRefresh();
            if (reconnect && reconnect !== wake) void refreshContext();
          });
        } finally {
          if (pending) memory.finishCeremony(pending.request.requestId);
          runtime.coordinator.finish(operation);
        }
        return;
      }
      const pending = memory.beginContext(
        manual || (wake !== null && memory.contextView().status !== "detached"),
      );
      publishContext();
      if (!pending) {
        runtime.coordinator.finish(operation);
        return;
      }
      try {
        const reply = await fetchTempleContext(
          pending.request,
          pending.schema,
          [operation.signal, pending.abort.signal],
        );
        runtime.coordinator.commit(operation, () => {
          if (pending.abort.signal.aborted) return;
          // A check started before reconnect cannot consume that wake. A
          // failed forced check may retry once on the permission reload.
          if (wake && wake === reconnect) {
            if (reply || !wake.retryOnLoad) reconnect = null;
            else wake.retryOnLoad = false;
          }
          const outcome = memory.acceptContext(
            pending.request.requestId,
            reply,
          );
          memory.finishContext(pending.request.requestId);
          publishContext(outcome.choices);
          if (outcome.refreshContent) requestRefresh();
          if (reconnect && reconnect !== wake) void refreshContext();
        });
      } finally {
        memory.finishContext(pending.request.requestId);
        runtime.coordinator.finish(operation);
      }
    };
    function runContextAction(
      action: () => void,
      refresh = false,
      clearChoices = false,
    ) {
      const operation = registration?.begin();
      if (!operation || disposed) {
        if (operation) runtime.coordinator.finish(operation);
        return;
      }
      let committed = false;
      try {
        committed = runtime.coordinator.commit(operation, () => {
          memory.checkContext();
          action();
          publishContext(clearChoices ? null : undefined);
        });
      } finally {
        runtime.coordinator.finish(operation);
      }
      if (committed && refresh) void refreshContext(true);
    }
    const hideContent = (kind: "loading" | "locked" | "unavailable") => {
      if (disposed) return;
      loadSequence++;
      showClosed(kind);
    };

    const load = async () => {
      const sequence = ++loadSequence;
      const account = runtime.coordinator.state.account;
      const owner = registration;
      const operation: OfflineOperation | null = owner?.begin() ?? null;
      if (!account || !operation || !id || !owner) {
        if (operation) runtime.coordinator.finish(operation);
        return;
      }
      pendingLoads++;
      const batch: string[] = [];
      let adopted = false;
      const current = () =>
        !disposed &&
        sequence === loadSequence &&
        !operation.signal.aborted &&
        runtime.coordinator.current(operation);
      const unavailable = (corruptId: string | null = null) => {
        if (!current()) return;
        readingId = null;
        damagedId = corruptId;
        if (damagedId) tryRepair();
        memory.clear();
        showClosed("unavailable");
      };
      const mismatch = async (captured: RitualBundleAnyV) => {
        owner.releaseObjectURLs(batch);
        if (!current()) return;
        // Retire old UI actions without invalidating this inspection's load sequence.
        showClosed("locked");
        // One identity inspection, never a render/network retry. A concurrent
        // install's actual changed()/focus event owns the next authorized load.
        const latest = await runtime.repository.readSupportedBundle(
          account,
          id!,
        );
        if (!current()) return;
        if (
          !latest ||
          (latest.bundleId === captured.bundleId &&
            latest.manifestSha256 === captured.manifestSha256)
        )
          unavailable(latest?.bundleId);
      };
      try {
        const bundle = await runtime.repository.readSupportedBundle(
          account,
          id,
        );
        if (!current()) return;
        if (!bundle) {
          unavailable();
          return;
        }
        let contextBinding:
          | { contentSha256: string; schema: RitualParticipantBindingSchema }
          | undefined;
        if (bundle.version === 2) {
          try {
            // View JSON below gets Blob URLs. Only original, verified artifact
            // bytes can supply the server's content precondition.
            const digest = await templeContextSha256(bundle.renderedJson);
            if (!current()) return;
            const schema =
              digest === bundle.renderedSha256
                ? readRitualParticipantBindingSchema(bundle.renderedJson)
                : null;
            if (schema?.roles.length)
              contextBinding = { contentSha256: digest, schema };
          } catch {
            /* Missing browser crypto disables context, not the downloaded reading. */
          }
        }
        if (!current()) return;
        const prepared = prepareRitualReaderView(bundle);
        if (!prepared) {
          unavailable(bundle.bundleId);
          return;
        }
        const urls = new Map<string, string>();
        for (const asset of prepared.assets) {
          const blob = await runtime.repository.readAsset(
            account,
            id,
            asset.key,
          );
          if (!current()) return;
          const verified = blob
            ? await verifyRitualReaderAsset(blob, asset)
            : null;
          if (!current()) return;
          if (!verified) {
            await mismatch(bundle);
            return;
          }
          const url = runtime.coordinator.objectURL(operation, verified);
          if (!url) return;
          batch.push(url);
          urls.set(asset.key, url);
        }
        const reading = prepared.bind(urls);
        if (!reading) {
          unavailable(bundle.bundleId);
          return;
        }
        runtime.coordinator.commit(operation, (scope) => {
          if (!disposed && sequence === loadSequence) {
            // Read the old scope BEFORE replacing its memory/ticket bindings.
            const continuing = currentDisplay?.allowed() === true;
            const previousGeneration = contextGeneration;
            const generation = memory.adopt(
              {
                ...account,
                ritualId: id!,
                bundleId: bundle.bundleId,
                manifestSha256: bundle.manifestSha256,
              },
              contextBinding,
            );
            contextGeneration = generation;
            const ticket = {};
            const privateActions = createPrivateParticipantActions({
              memory,
              view: owner,
              coordinator: runtime.coordinator,
              isCurrent: () =>
                !disposed &&
                liveTicket === ticket &&
                contextGeneration === generation,
              publish: (clearChoices) =>
                publishContext(clearChoices ? null : undefined),
            });
            const fieldKey =
              continuing &&
              previousGeneration === generation &&
              continuationKey !== null
                ? continuationKey
                : ++displaySerial.current;
            const isCurrent = () =>
              !disposed &&
              liveTicket === ticket &&
              contextGeneration === generation;
            const display: PrivateDisplayGate = Object.freeze({
              allowed: () =>
                isCurrent() && runtime.coordinator.displayable(scope),
              close: () => {
                if (!isCurrent()) return;
                // Only post-render: let normal expiry/rollback hide apply its
                // established memory policy. An unknown denial keeps drafts.
                const check = owner.begin();
                if (check) runtime.coordinator.finish(check);
                if (isCurrent() && !display.allowed()) showClosed("locked");
              },
            });
            // Replace even a same-generation ready view's old action scope.
            liveTicket = ticket;
            currentDisplay = display;
            continuationKey = fieldKey;
            adopted = true;
            readingId = bundle.bundleId;
            damagedId = null;
            retryOnReturn = false;
            if (offeredFor !== readingId) {
              offeredFor = null;
              update = null;
            }
            showingProtectedContent.current = true;
            contextSelectionBinding = contextBinding
              ? {
                  ownerId: account.ownerId,
                  ritualId: id!,
                  contentSha256: contextBinding.contentSha256,
                }
              : null;
            const scopeActions = contextActionsFor(
              owner,
              ticket,
              generation,
              sourceMarker(),
            );
            setState({
              routeKey,
              kind: "ready",
              title: bundle.title,
              reading,
              generation,
              update,
              display,
              fieldKey,
              memory,
              privateActions,
              context: memory.contextView(),
              contextActions: scopeActions.actions,
              ceremonyContext: ceremonyControls(scopeActions),
              contextChoices: null,
              batch: { urls: batch, release: owner.releaseObjectURLs },
            });
            void refreshContext();
          }
        });
      } catch {
        unavailable();
      } finally {
        pendingLoads--;
        if (!adopted) owner.releaseObjectURLs(batch);
        runtime.coordinator.finish(operation);
        // Whichever operation settles last owns the presentation fallback.
        // Silent aborts must not leave a spinner, and never clear preferences.
        if (
          !disposed &&
          sequence === loadSequence &&
          !refreshing &&
          pendingLoads === 0 &&
          !showingProtectedContent.current
        )
          showClosed("unavailable");
      }
    };

    const rememberRefresh = (replaceFor: ReplacePin | null) => {
      // A late old-account interruption must not erase a newer user's request.
      const incoming = matchesAccount(
        replaceFor,
        runtime.coordinator.state.account,
      )
        ? replaceFor
        : null;
      refreshPending = {
        replaceFor: incoming ?? refreshPending?.replaceFor ?? null,
      };
    };
    const refresh = async (replaceFor: ReplacePin | null) => {
      if (refreshing || disposed || !registration || !id) return;
      refreshing = true;
      window.clearTimeout(initialRetry);
      const first = initialCheck;
      const pin = accountPin;
      const approved = approvedFor === offeredFor ? approvedFor : null;
      approvedFor = null;
      if (approved) offerUpdate(approved, "updating");
      checkedCopy = false;
      retryOnReturn = false;
      if (replaceFor) repairAttempted = true;
      let waitForWake = false;
      const report: OfflineFetchReport = {
        outcome: null,
        broadcastOwed: false,
        broadcast: false,
      };
      try {
        await refreshOfflineRitual(runtime, registration, id, {
          ...(replaceFor ? { replaceFor } : {}),
          deferUpdate: (heldId) => {
            if (disposed || !matchesAccount(pin, accountPin)) return true;
            // A cached reading may open while replacement images download.
            // Protect it before the first asset request, even before it renders.
            if (approved === heldId || damagedId === heldId) return false;
            offerUpdate(heldId);
            return true;
          },
          ...(identity.kind === "legacy-objectid"
            ? { routeAlias: identity.legacyId }
            : {}),
          report,
          onInterrupted: () => requestRefresh(replaceFor),
        });
        if (!disposed && report.outcome === null) {
          // No permission operation started. Retain intent until another wake;
          // only an independently queued wake may run a follow-up immediately.
          waitForWake = refreshPending === null;
          rememberRefresh(replaceFor);
        }
      } catch {
        // Account/epoch changes and storage failures are ordinary closed states.
      } finally {
        refreshing = false;
        if (!disposed && matchesAccount(pin, accountPin)) {
          if (report.outcome && report.outcome !== "interrupted")
            initialCheck = false;
          checkedCopy =
            report.outcome === "current" || report.outcome === "deferred";
          if (
            report.outcome === "current" ||
            report.outcome === "downloaded" ||
            report.outcome === "denied"
          )
            offerUpdate(null);
          else if (approved && offeredFor === approved)
            offerUpdate(approved, "failed");
          retryOnReturn = !readingId && report.outcome === "unavailable";
          // One short grace period for a just-published reading or a transient
          // first download failure. Later attempts need a real wake or user action.
          if (first && retryOnReturn && !refreshPending && navigator.onLine)
            initialRetry = window.setTimeout(checkOnReturn, 1500);
          tryRepair();
        }
        if (
          !disposed &&
          runtime.coordinator.state.phase === "ready" &&
          !showingProtectedContent.current &&
          pendingLoads === 0
        )
          // Presentation fallback only: a refresh is not definitive denial.
          showClosed("unavailable");
        if (refreshPending && !waitForWake)
          queueMicrotask(attemptPendingRefresh);
      }
    };
    const attemptPendingRefresh = () => {
      if (
        !refreshPending ||
        refreshing ||
        disposed ||
        !registration ||
        !id ||
        document.visibilityState !== "visible" ||
        runtime.coordinator.state.phase !== "ready" ||
        !runtime.coordinator.state.account
      )
        return;
      const requested = refreshPending.replaceFor;
      const replaceFor = matchesAccount(
        requested,
        runtime.coordinator.state.account,
      )
        ? requested
        : null;
      refreshPending = null;
      void refresh(replaceFor);
    };
    const requestRefresh = (replaceFor: ReplacePin | null = null) => {
      if (disposed) return;
      rememberRefresh(replaceFor);
      queueMicrotask(attemptPendingRefresh);
    };
    refreshRef.current = (action) => {
      const account = runtime.coordinator.state.account;
      if (action === "update") approvedFor = offeredFor;
      requestRefresh(action === "replace" && account ? { ...account } : null);
    };
    const checkOnReturn = () => {
      if (
        retryOnReturn &&
        !readingId &&
        !refreshing &&
        document.visibilityState === "visible"
      )
        requestRefresh();
    };
    const online = () => {
      reconnect = { retryOnLoad: true };
      requestRefresh();
      void refreshContext();
    };
    const watchAccount = (account: OfflineAccount | null, ritualId: string) => {
      if (matchesAccount(accountPin, account)) return;
      stopWatching();
      accountPin = account;
      reconnect = null;
      window.clearTimeout(initialRetry);
      initialCheck = true;
      update = null;
      readingId = offeredFor = approvedFor = damagedId = null;
      retryOnReturn = checkedCopy = repairAttempted = false;
      if (!account) return;
      stopWatching = watchRitualPublication(
        account.ownerId,
        ritualId,
        (bundleId) => {
          if (matchesAccount(account, accountPin) && readingId !== bundleId)
            requestRefresh();
        },
      );
    };
    window.addEventListener("focus", checkOnReturn);
    document.addEventListener("visibilitychange", checkOnReturn);
    window.addEventListener("online", online);
    void (async () => {
      try {
        await runtime.start();
        if (disposed) return;
        await runtime.refreshVerifiedAccount();
        if (disposed) return;
        if (identity.kind === "canonical") id = identity.ritualId;
        else if (
          routeAlias === identity.legacyId &&
          parseRitualRouteIdentity(resolvedRitualId)?.kind === "canonical"
        )
          id = resolvedRitualId;
        else {
          const account = runtime.coordinator.state.account;
          id = account
            ? await runtime.repository.resolveDownloadedRitualAlias(
                account,
                identity.legacyId,
              )
            : null;
        }
        if (disposed) return;
        if (!id) {
          setRitual({ routeKey, id: null });
          showClosed("unavailable");
          return;
        }
        setRitual({ routeKey, id });
        const ritualId = id;
        unsubscribeState = runtime.subscribeState((state) => {
          watchAccount(state.cleanupPending ? null : state.account, ritualId);
          // A missed peer signout can settle blocked without available/unavailable.
          if (memory.observe(state)) hideContent("locked");
          attemptPendingRefresh();
        });
        registration = runtime.coordinator.register({
          ritualId: id,
          capability: "read",
          hide: (reason) => {
            if (reason === "account") refreshPending ??= { replaceFor: null };
            const revalidating = runtime.coordinator.state.revalidating;
            // A closing-epoch fence may inspect the same account without a
            // terminal availability callback. Only a retained pin may spin.
            hideContent(
              memory.hide(reason, revalidating) ? "loading" : "locked",
            );
          },
          available: () => void load(),
          unavailable: () => {
            readingId = null;
            damagedId = approvedFor = null;
            offerUpdate(null);
            memory.clear();
            hideContent("unavailable");
          },
        });
        requestRefresh();
      } catch {
        if (!disposed) {
          setRitual({ routeKey, id: null });
          showClosed("unavailable");
        }
      }
    })();
    return () => {
      disposed = true;
      retirePresentation();
      memory.clear();
      refreshPending = null;
      refreshRef.current = () => {};
      window.removeEventListener("online", online);
      window.clearTimeout(initialRetry);
      window.removeEventListener("focus", checkOnReturn);
      document.removeEventListener("visibilitychange", checkOnReturn);
      stopWatching();
      unsubscribeState();
      registration?.dispose();
    };
  }, [resolvedRitualId, routeAlias, routeId, routeKey]);

  const visibleState: ReaderState =
    state.routeKey === routeKey
      ? state
      : { routeKey, kind: "loading", title: null, reading: null };
  const ritualId = ritual.routeKey === routeKey ? ritual.id : null;
  const { denied } = usePrivateDisplay(
    visibleState.kind === "ready" ? visibleState.display : null,
  );

  const updateNotice = visibleState.update && (
    <Alert severity="info" sx={{ mb: 2 }}>
      <UiText
        message={
          visibleState.reading?.version === 2
            ? /*i18n*/ "A different version is available. Updating replaces the downloaded copy and resets participant settings, including unfinished edits for this reading. Your editor draft stays unchanged."
            : /*i18n*/ "A different version is available. Updating replaces the downloaded copy. Your editor draft stays unchanged."
        }
      />
      <Box>
        <Button
          color="inherit"
          sx={{ minHeight: 44 }}
          loading={visibleState.update === "updating"}
          onClick={() => refreshRef.current("update")}
        >
          <UiText
            message={
              visibleState.update === "failed"
                ? /*i18n*/ "Retry update"
                : /*i18n*/ "Update reading"
            }
          />
        </Button>
      </Box>
    </Alert>
  );

  if (visibleState.kind === "ready" && !denied)
    return (
      <PrivateDisplayProvider
        key={visibleState.fieldKey}
        value={visibleState.display}
      >
        <ReaderShell
          title={
            <>
              {updateNotice}
              <Typography
                variant="h4"
                component="h1"
                sx={{ mb: 2 }}
                lang=""
                dir="auto"
              >
                {visibleState.title}
              </Typography>
            </>
          }
        >
          {visibleState.reading.version === 1 ? (
            <DocRender doc={visibleState.reading.document} />
          ) : (
            <ParticipantDocReading
              contentJson={visibleState.reading.contentJson}
              generation={visibleState.generation}
              memory={visibleState.memory}
              privateActions={visibleState.privateActions}
              ceremonyContext={visibleState.ceremonyContext ?? undefined}
              templeContext={
                visibleState.context.enabled
                  ? {
                      view: visibleState.context,
                      choices: visibleState.contextChoices,
                      actions: visibleState.contextActions,
                    }
                  : undefined
              }
            />
          )}
        </ReaderShell>
      </PrivateDisplayProvider>
    );

  // On the ritual's surface too, so it does not flash white while loading.
  return (
    <ReaderShell>
      <Box>
        {updateNotice ||
          (visibleState.kind === "loading" || denied ? (
            <CircularProgress
              aria-label={translateUi(/*i18n*/ "Loading ritual")}
            />
          ) : (
            <Alert severity="info">
              <UiText
                message={
                  validRoute
                    ? visibleState.kind === "unavailable"
                      ? /*i18n*/ "This ritual is unavailable on this device. Connect and retry to check access and download a fresh copy."
                      : /*i18n*/ "This ritual is unavailable on this device. Connect and retry to check access."
                    : /*i18n*/ "Open the original ritual link to use the offline reader."
                }
              />
            </Alert>
          ))}
        {ritualId && !updateNotice && (
          <Button
            sx={{ mt: 2 }}
            onClick={() =>
              refreshRef.current(
                visibleState.kind === "unavailable" ? "replace" : "retry",
              )
            }
          >
            <UiText message={/*i18n*/ "Retry"} />
          </Button>
        )}
        <Button sx={{ mt: 2, ml: ritualId ? 1 : 0 }} href="/offline/ritual">
          <UiText message={/*i18n*/ "Downloaded rituals"} />
        </Button>
      </Box>
    </ReaderShell>
  );
}
