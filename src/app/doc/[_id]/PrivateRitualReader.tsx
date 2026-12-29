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
import { RitualParticipantMemory } from "@/doc/ritualParticipantMemory";
import { watchRitualPublication } from "@/doc/ritualPublicationNotice";
import {
  parseRitualRouteIdentity,
  ritualRouteIdFromPath,
} from "@/doc/ritualRouteIdentity";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { getBrowserOfflineRuntime } from "@/offline/browserRuntime";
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
      memory: RitualParticipantMemory;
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
    const hideContent = (kind: "loading" | "locked" | "unavailable") => {
      if (disposed) return;
      loadSequence++;
      showingProtectedContent.current = false;
      setState({ routeKey, kind, title: null, reading: null });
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
        showingProtectedContent.current = false;
        setState({
          routeKey,
          kind: "unavailable",
          title: null,
          reading: null,
          update,
        });
      };
      const mismatch = async (captured: RitualBundleAnyV) => {
        owner.releaseObjectURLs(batch);
        if (!current()) return;
        showingProtectedContent.current = false;
        setState({ routeKey, kind: "locked", title: null, reading: null });
        // Only a confirmed mismatch on the same copy can trigger repair. A concurrent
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
        runtime.coordinator.commit(operation, () => {
          if (!disposed && sequence === loadSequence) {
            const generation = memory.adopt({
              ...account,
              ritualId: id!,
              bundleId: bundle.bundleId,
              manifestSha256: bundle.manifestSha256,
            });
            adopted = true;
            readingId = bundle.bundleId;
            damagedId = null;
            retryOnReturn = false;
            if (offeredFor !== readingId) {
              offeredFor = null;
              update = null;
            }
            showingProtectedContent.current = true;
            setState({
              routeKey,
              kind: "ready",
              title: bundle.title,
              reading,
              generation,
              update,
              memory,
              batch: { urls: batch, release: owner.releaseObjectURLs },
            });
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
          setState({
            routeKey,
            kind: "unavailable",
            update,
            title: null,
            reading: null,
          });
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
          setState({
            routeKey,
            kind: "unavailable",
            update,
            title: null,
            reading: null,
          });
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
    const online = () => requestRefresh();
    const watchAccount = (account: OfflineAccount | null, ritualId: string) => {
      if (matchesAccount(accountPin, account)) return;
      stopWatching();
      accountPin = account;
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
          setState({
            routeKey,
            kind: "unavailable",
            title: null,
            reading: null,
          });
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
          setState({
            routeKey,
            kind: "unavailable",
            title: null,
            reading: null,
          });
        }
      }
    })();
    return () => {
      disposed = true;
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

  if (visibleState.kind === "ready")
    return (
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
          />
        )}
      </ReaderShell>
    );

  // On the ritual's surface too, so it does not flash white while loading.
  return (
    <ReaderShell>
      <Box>
        {updateNotice ||
          (visibleState.kind === "loading" ? (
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
