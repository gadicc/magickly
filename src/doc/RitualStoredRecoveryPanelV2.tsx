"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import React from "react";
import UiText from "../i18n/UiText";
import { useRitualEditorProtectedContainerV2 } from "./RitualEditorProtectedViewV2";
import {
  RitualStoredRecoverySlotsV2,
  type RitualStoredRecoverySlotV2,
  ritualStoredRecoveryKeysV2,
} from "./RitualStoredRecoverySlotsV2";
import type { RitualRecoveryDownloadKindV2 } from "./ritualRecoveryDownloadsV2";
import { exactJsonRecovery } from "./ritualRecoveryJson";
import type { RitualUpgradeLocalRecoveryV2 } from "./ritualUpgradeCoordinatorV2";

const messages = {
  heading: /*i18n*/ "Stored ritual recovery copies",
  explanation:
    /*i18n*/ "Stored copies can include this editor's current local draft. Downloads read the selected copy again; they do not merge, save or delete any work.",
  loading: /*i18n*/ "Checking stored recovery copies…",
  empty:
    /*i18n*/ "No stored recovery copies were found for this account and ritual.",
  unavailable:
    /*i18n*/ "Stored copies could not be checked. Nothing was removed. Close and reopen this dialog to try again.",
  changed:
    /*i18n*/ "The selected stored copy is now absent or cannot be exported completely. Review the updated list.",
  close: /*i18n*/ "Close",
};
export interface RitualStoredRecoveryPanelV2Props {
  open: boolean;
  generation: string;
  read(
    signal: AbortSignal,
    current: () => boolean,
  ): Promise<RitualUpgradeLocalRecoveryV2 | null>;
  download(
    json: string,
    kind: RitualRecoveryDownloadKindV2,
    current: () => boolean,
  ): boolean;
  onClose(): void;
}

/** Controlled read-only recovery. Never receives a store, source Save, row
 * deletion or acknowledgment capability. Every click rereads with fresh access. */
export function RitualStoredRecoveryPanelV2({
  open,
  generation,
  read,
  download,
  onClose,
}: RitualStoredRecoveryPanelV2Props) {
  const container = useRitualEditorProtectedContainerV2();
  const [local, setLocal] = React.useState<RitualUpgradeLocalRecoveryV2 | null>(
    null,
  );
  const [busy, setBusy] = React.useState(true);
  const [issue, setIssue] = React.useState<string | null>(null);
  const action = React.useRef<{
    abort: AbortController;
    generation: string;
    download: RitualStoredRecoveryPanelV2Props["download"];
    busy: boolean;
    current: () => boolean;
  } | null>(null);
  React.useLayoutEffect(() => {
    const abort = new AbortController();
    const owned = {
      abort,
      generation,
      download,
      busy: false,
      current: () =>
        open &&
        !abort.signal.aborted &&
        action.current === owned &&
        action.current.generation === generation &&
        !!container?.isConnected,
    };
    action.current = owned;
    setLocal(null);
    setIssue(null);
    setBusy(open);
    if (owned.current()) {
      owned.busy = true;
      void (async () => {
        try {
          const latest = await read(abort.signal, owned.current);
          if (!owned.current()) return;
          setLocal(latest);
          if (!latest) setIssue(messages.unavailable);
        } catch {
          if (owned.current()) setIssue(messages.unavailable);
        } finally {
          owned.busy = false;
          if (owned.current()) setBusy(false);
        }
      })();
    }
    return () => {
      abort.abort();
      if (action.current === owned) action.current = null;
    };
  }, [open, generation, read, download, container]);

  function close() {
    action.current?.abort.abort();
    action.current = null;
    setLocal(null);
    onClose();
  }
  async function exportSlot(key: RitualStoredRecoverySlotV2) {
    const owned = action.current;
    if (!owned?.current() || owned.busy) return;
    owned.busy = true;
    setBusy(true);
    setIssue(null);
    try {
      const latest = await read(owned.abort.signal, owned.current);
      if (!owned.current()) return;
      setLocal(latest);
      if (!latest) {
        setIssue(messages.unavailable);
        return;
      }
      const value = latest[key];
      if (value === undefined || !exactJsonRecovery(value)) {
        setIssue(messages.changed);
        return;
      }
      if (
        !owned.download(JSON.stringify(value), key, owned.current) &&
        owned.current()
      )
        setIssue(messages.unavailable);
    } catch {
      if (owned.current()) setIssue(messages.unavailable);
    } finally {
      owned.busy = false;
      if (owned.current()) setBusy(false);
    }
  }
  if (!container) return null;
  return (
    <Dialog open={open} onClose={close} container={container}>
      <DialogTitle>
        <UiText message={messages.heading} />
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>
            <UiText message={messages.explanation} />
          </Typography>
          {busy && <UiText message={messages.loading} />}
          {issue && (
            <Alert severity="warning">
              <UiText message={issue} />
            </Alert>
          )}
          {local && (
            <RitualStoredRecoverySlotsV2
              local={local}
              disabled={busy}
              onDownload={(key) => void exportSlot(key)}
            />
          )}
          {local &&
            !ritualStoredRecoveryKeysV2.some(
              (key) => local[key] !== undefined,
            ) && <UiText message={messages.empty} />}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>
          <UiText message={messages.close} />
        </Button>
      </DialogActions>
    </Dialog>
  );
}
