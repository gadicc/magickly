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

type ReaderState =
  | {
      routeKey: string;
      kind: "loading" | "locked" | "unavailable";
      title: null;
      reading: null;
    }
  | {
      routeKey: string;
      kind: "ready";
      title: string;
      reading: RitualReaderView;
      generation: string;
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
  const refreshRef = React.useRef<(replace?: boolean) => void>(() => {});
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
      const unavailable = () => {
        if (!current()) return;
        memory.clear();
        showingProtectedContent.current = false;
        setState({ routeKey, kind: "unavailable", title: null, reading: null });
      };
      const mismatch = async (captured: RitualBundleAnyV) => {
        owner.releaseObjectURLs(batch);
        if (!current()) return;
        showingProtectedContent.current = false;
        setState({ routeKey, kind: "locked", title: null, reading: null });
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
          unavailable();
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
          unavailable();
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
          unavailable();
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
            showingProtectedContent.current = true;
            setState({
              routeKey,
              kind: "ready",
              title: bundle.title,
              reading,
              generation,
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
      let waitForWake = false;
      const report: OfflineFetchReport = {
        outcome: null,
        broadcastOwed: false,
        broadcast: false,
      };
      try {
        await refreshOfflineRitual(runtime, registration, id, {
          ...(replaceFor ? { replaceFor } : {}),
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
    refreshRef.current = (replace = false) => {
      const account = runtime.coordinator.state.account;
      requestRefresh(replace && account ? { ...account } : null);
    };
    const online = () => requestRefresh();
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
        unsubscribeState = runtime.subscribeState((state) => {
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
      unsubscribeState();
      registration?.dispose();
    };
  }, [resolvedRitualId, routeAlias, routeId, routeKey]);

  const visibleState: ReaderState =
    state.routeKey === routeKey
      ? state
      : { routeKey, kind: "loading", title: null, reading: null };
  const ritualId = ritual.routeKey === routeKey ? ritual.id : null;

  if (visibleState.kind === "ready")
    return (
      <ReaderShell
        title={
          <Typography
            variant="h4"
            component="h1"
            sx={{ mb: 2 }}
            lang=""
            dir="auto"
          >
            {visibleState.title}
          </Typography>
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
        {visibleState.kind === "loading" ? (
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
        )}
        {ritualId && (
          <Button
            sx={{ mt: 2 }}
            onClick={() =>
              refreshRef.current(visibleState.kind === "unavailable")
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
