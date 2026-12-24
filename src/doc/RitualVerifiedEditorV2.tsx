"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import React from "react";
import UiText from "../i18n/UiText";
import { RitualEditorProtectedViewV2 } from "./RitualEditorProtectedViewV2";
import { RitualHeldRecoveryPanelV2 } from "./RitualHeldRecoveryPanelV2";
import { RitualStoredRecoveryPanelV2 } from "./RitualStoredRecoveryPanelV2";
import { RitualUpgradePanelV2 } from "./RitualUpgradePanelV2";
import type { RitualBrowserScopeV2 } from "./ritualBrowserAdaptersV2Factory";
import type { RitualRecoveryDownloadKindV2 } from "./ritualRecoveryDownloadsV2";
import {
  canReopenVerifiedEditorV2,
  RitualVerifiedEditorV2Owner,
} from "./ritualVerifiedEditorV2Owner";
import type { AcceptedSqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";

const messages = {
  verifying: /*i18n*/ "Verifying editor access…",
  held: /*i18n*/ "This tab holds ritual changes. Recover them before reopening the editor.",
  unavailable:
    /*i18n*/ "Editor access could not be verified. Reconnect and reopen the editor to try again.",
  retired:
    /*i18n*/ "Editor access changed. Reload to verify this account again.",
  closed: /*i18n*/ "This editor is closed.",
  recover: /*i18n*/ "Recover held ritual changes",
  upgrade: /*i18n*/ "Review ritual upgrade",
  reopen: /*i18n*/ "Verify and reopen editor",
  stored: /*i18n*/ "Review stored recovery copies",
  closingFailed:
    /*i18n*/ "This editor could not finish closing. Keep this tab open and recover any held changes.",
  browserUnsupported:
    /*i18n*/ "This browser cannot open the editor. Retained changes can still be recovered.",
  ownership:
    /*i18n*/ "This window does not own the editor. Close it and reopen after the other writer has finished.",
} as const;

/** Inactive client composition under the existing DocContext. Pass expected
 * IDs and a load key, never saved source or a claimed permission DTO. The reveal
 * callback belongs to the existing client Activity owner. No route adopts this
 * component until the separate native/provider/role and rollout gates pass. */
export interface RitualVerifiedEditorV2Props extends RitualBrowserScopeV2 {
  readonly revealForRecovery: () => void;
}

/** Locale changes keep the same owner. An explicit reopen bumps only this keyed
 * load, preserving the runtime's app-lived queue and held-copy registry. */
export function RitualVerifiedEditorV2(props: RitualVerifiedEditorV2Props) {
  const [reload, setReload] = React.useState(0);
  return (
    <VerifiedLoad
      key={JSON.stringify([
        props.ownerId,
        props.ritualId,
        props.generation,
        reload,
      ])}
      {...props}
      reopen={() => setReload((value) => value + 1)}
    />
  );
}

function VerifiedLoad({
  ownerId,
  ritualId,
  generation,
  revealForRecovery,
  reopen,
}: RitualVerifiedEditorV2Props & { reopen(): void }) {
  const root = React.useRef<HTMLDivElement>(null);
  const reveal = React.useRef(revealForRecovery);
  React.useLayoutEffect(() => {
    reveal.current = revealForRecovery;
  }, [revealForRecovery]);
  const [owner] = React.useState(
    () =>
      new RitualVerifiedEditorV2Owner({ ownerId, ritualId, generation }, () =>
        reveal.current(),
      ),
  );
  const snapshot = React.useSyncExternalStore(
    owner.subscribe,
    owner.getSnapshot,
    owner.getSnapshot,
  );
  React.useLayoutEffect(() => owner.connect(root.current!), [owner]);
  React.useEffect(() => owner.start(), [owner]);
  const [upgradeOpen, setUpgradeOpen] = React.useState(true);
  const [storedOpen, setStoredOpen] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);
  const reopenAbort = React.useRef<AbortController | null>(null);
  React.useLayoutEffect(() => () => reopenAbort.current?.abort(), []);
  const handoff = React.useCallback(
    (delivery: AcceptedSqlSemanticSourceV2) => owner.acceptHandoff(delivery),
    [owner],
  );
  const download = React.useCallback(
    (
      text: string,
      kind: RitualRecoveryDownloadKindV2,
      current: () => boolean,
    ) => owner.downloadUpgrade(text, kind, current),
    [owner],
  );
  const closeUpgrade = React.useCallback(() => setUpgradeOpen(false), []);
  const closeRecovery = React.useCallback(() => owner.closeRecovery(), [owner]);
  const readStored = React.useCallback(
    (signal: AbortSignal, current: () => boolean) =>
      owner.readStoredRecovery(signal, current),
    [owner],
  );
  const closeStored = React.useCallback(() => setStoredOpen(false), []);
  const held = snapshot.heldPanel;
  const controller = snapshot.controller;
  const verifying = ["idle", "verifying"].includes(snapshot.phase);
  const canReopen = canReopenVerifiedEditorV2(snapshot) && !reopening;
  async function beginReopen() {
    if (!canReopen || reopenAbort.current) return;
    const controller = new AbortController();
    reopenAbort.current = controller;
    setReopening(true);
    try {
      if (await owner.prepareReopen(controller.signal)) {
        if (root.current?.isConnected) reopen();
      }
    } finally {
      reopenAbort.current = null;
      setReopening(false);
    }
  }
  const status =
    snapshot.reopenBlocked && !snapshot.host
      ? messages.closingFailed
      : snapshot.phase === "unavailable" &&
          snapshot.unavailableReason === "browser"
        ? messages.browserUnsupported
        : snapshot.phase === "unavailable" &&
            snapshot.unavailableReason === "ownership"
          ? messages.ownership
          : verifying
            ? messages.verifying
            : snapshot.phase === "held"
              ? snapshot.heldCount > 0
                ? messages.held
                : null
              : snapshot.phase === "unavailable"
                ? messages.unavailable
                : snapshot.phase === "retired"
                  ? messages.retired
                  : snapshot.phase === "disposed"
                    ? messages.closed
                    : null;
  return (
    <Stack ref={root} spacing={2}>
      {status && (
        <Typography role="status">
          <UiText message={status} />
        </Typography>
      )}
      {snapshot.heldCount > 0 && (
        <Alert severity="warning">
          <Button onClick={() => owner.openRecovery()}>
            <UiText message={messages.recover} />
          </Button>
        </Alert>
      )}
      {snapshot.phase === "upgrade" && !upgradeOpen && (
        <Button onClick={() => setUpgradeOpen(true)}>
          <UiText message={messages.upgrade} />
        </Button>
      )}
      {canReopen && (
        <Button onClick={() => void beginReopen()}>
          <UiText message={messages.reopen} />
        </Button>
      )}
      <RitualEditorProtectedViewV2 protection={owner.protection}>
        {snapshot.host}
        {snapshot.phase === "normal" && (
          <>
            <Button onClick={() => setStoredOpen(true)}>
              <UiText message={messages.stored} />
            </Button>
            <RitualStoredRecoveryPanelV2
              open={storedOpen}
              generation={generation}
              read={readStored}
              download={download}
              onClose={closeStored}
            />
          </>
        )}
        {snapshot.phase === "upgrade" && snapshot.upgrade && controller && (
          <RitualUpgradePanelV2
            open={upgradeOpen}
            generation={generation}
            controller={controller}
            view={snapshot.upgrade}
            onClose={closeUpgrade}
            onHandoff={handoff}
            download={download}
          />
        )}
      </RitualEditorProtectedViewV2>
      {held && (
        <RitualHeldRecoveryPanelV2
          {...held}
          open
          version={snapshot.version}
          onClose={closeRecovery}
          onResolved={closeRecovery}
        />
      )}
    </Stack>
  );
}
