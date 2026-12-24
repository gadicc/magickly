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
import type {
  RetiredRitualEditorsV2,
  RitualHeldRecoveryAccessV2,
} from "./ritualRetiredRecoveryV2";

const messages = {
  heading: /*i18n*/ "Recover held ritual changes",
  intro:
    /*i18n*/ "These changes are still held in this tab. Keep it open until you have saved a recovery file or chosen to discard them.",
  copy: /*i18n*/ "Recovery copy {number}",
  empty: /*i18n*/ "There are no held changes in this tab.",
  failed:
    /*i18n*/ "Local storage could not keep these changes. Download recovery before deciding whether to discard this held copy.",
  blocked:
    /*i18n*/ "These changes need manual recovery. Download a recovery file before deciding whether to discard them.",
  saving:
    /*i18n*/ "The tab is still trying to keep these changes. Closing this panel does not discard them.",
  uncaptured:
    /*i18n*/ "The latest edit could not be captured completely. A complete recovery download is unavailable. Keep this tab open.",
  download: /*i18n*/ "Download recovery file",
  started:
    /*i18n*/ "A recovery download was started. Open the saved file and check it before confirming.",
  saved: /*i18n*/ "I have saved this recovery file",
  manual:
    /*i18n*/ "Some edits could not be captured as an editable ritual. This file is for manual recovery and may be incomplete. Check it before deciding whether to discard the held copy.",
  discard: /*i18n*/ "Discard these held changes",
  discardHeading: /*i18n*/ "Discard held changes?",
  discardBody:
    /*i18n*/ "This releases this tab's held copy. Download recovery first if you want to keep these changes. Previously stored recovery is kept.",
  keep: /*i18n*/ "Keep changes",
  confirmDiscard: /*i18n*/ "Discard held copy",
  unavailable:
    /*i18n*/ "Access could not be verified or the recovery action could not finish. Keep this tab open and try again.",
  close: /*i18n*/ "Close",
} as const;

/** Controlled metadata-only presentation. The wrapper owns verified action
 * transport, queue notifications and download URLs. No source enters React state.
 * Remount for a fresh load; closing aborts presentation, never discards memory. */
export interface RitualHeldRecoveryPanelV2Props {
  readonly open: boolean;
  readonly generation: string;
  readonly ownerId: string;
  readonly ritualId: string;
  readonly registry: RetiredRitualEditorsV2;
  /** Stable for this UI generation; every action still verifies independently. */
  readonly access: RitualHeldRecoveryAccessV2;
  /** Queue notification only; event handlers reread actual retained metadata. */
  readonly version: number;
  /** Start an exact JSON download with a generic filename. The owning
   * wrapper must fence/revoke Blob URLs on authority loss, including after close;
   * native completion/lifetime acceptance is a separate activation gate. */
  readonly download: (json: string, current: () => boolean) => boolean;
  readonly onClose: () => void;
  readonly onResolved?: () => void;
}
export function RitualHeldRecoveryPanelV2(
  props: RitualHeldRecoveryPanelV2Props,
) {
  const heading = React.useId();
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby={heading}
    >
      <DialogTitle id={heading}>
        <UiText message={messages.heading} />
      </DialogTitle>
      {props.open && (
        <Contents
          key={JSON.stringify([
            props.generation,
            props.ownerId,
            props.ritualId,
          ])}
          {...props}
        />
      )}
    </Dialog>
  );
}
function Contents(props: RitualHeldRecoveryPanelV2Props) {
  const binding = React.useMemo(
    () => ({ registry: props.registry, access: props.access }),
    [props.registry, props.access],
  );
  const latest = React.useRef({
    download: props.download,
    onResolved: props.onResolved,
  });
  React.useLayoutEffect(() => {
    latest.current = { download: props.download, onResolved: props.onResolved };
  });
  const committed = React.useRef(binding),
    active = React.useRef(true),
    pending = React.useRef<symbol | null>(null),
    controllers = React.useRef(new Set<AbortController>());
  const [working, setWorking] = React.useState(false),
    [issue, setIssue] = React.useState(false),
    [downloaded, setDownloaded] = React.useState<ReadonlyMap<string, boolean>>(
      new Map(),
    ),
    [confirm, setConfirm] = React.useState<string | null>(null),
    [, refresh] = React.useState(0);
  const confirmationHeading = React.useId(),
    copies = React.useId(),
    confirmationBody = React.useId();
  const current = React.useCallback(() => {
    try {
      return (
        active.current &&
        committed.current === binding &&
        binding.access.current() === true
      );
    } catch {
      return false;
    }
  }, [binding]);
  const actions = React.useMemo(
    () =>
      binding.registry.open(props.ownerId, props.ritualId, {
        verify: binding.access.verify,
        current,
      }),
    [binding, props.ownerId, props.ritualId, current],
  );
  React.useLayoutEffect(() => {
    active.current = true;
    committed.current = binding;
    pending.current = null;
    setWorking(false);
    setIssue(false);
    setConfirm(null);
    setDownloaded(new Map());
    const requests = controllers.current;
    return () => {
      active.current = false;
      for (const controller of requests) controller.abort();
      requests.clear();
    };
  }, [binding]);
  const inactive = !current();
  const entries = props.registry.has(props.ownerId, props.ritualId);
  const exists = (entryId: string) =>
    props.registry
      .has(props.ownerId, props.ritualId)
      .some((entry) => entry.entryId === entryId);
  async function act(entryId: string, kind: "download" | "saved" | "discard") {
    if (!current() || pending.current || !exists(entryId)) return;
    const token = Symbol("held recovery action"),
      controller = new AbortController();
    pending.current = token;
    controllers.current.add(controller);
    setWorking(true);
    setIssue(false);
    try {
      if (kind === "download") {
        const json = await actions.exportJson(entryId, controller.signal);
        if (!current()) return;
        if (json === null || !latest.current.download(json, current)) {
          if (current()) setIssue(true);
          return;
        }
        if (current()) {
          let complete = false;
          try {
            const file = JSON.parse(json);
            complete =
              file.format === "magickli-ritual-editor-recovery" &&
              file.version === 3 &&
              file.complete === true;
          } catch {
            /* Unknown exports cannot acknowledge completeness. */
          }
          setDownloaded((before) => new Map([...before, [entryId, complete]]));
        }
      } else {
        const resolved =
          kind === "saved"
            ? await actions.confirmSavedAndRelease(entryId, controller.signal)
            : await actions.discard(entryId, controller.signal);
        if (!current()) return;
        if (!resolved) setIssue(true);
        else {
          setConfirm(null);
          try {
            latest.current.onResolved?.();
          } catch {
            /* A notification cannot undo the completed local resolution. */
          }
        }
      }
    } catch {
      if (current()) setIssue(true);
    } finally {
      controllers.current.delete(controller);
      controller.abort();
      if (pending.current === token) {
        pending.current = null;
        setWorking(false);
        refresh((value) => value + 1);
      }
    }
  }
  const confirming =
    confirm && entries.some((entry) => entry.entryId === confirm)
      ? confirm
      : null;
  return (
    <>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>
            <UiText message={messages.intro} />
          </Typography>
          {issue && !confirming && (
            <Alert severity="error">
              <UiText message={messages.unavailable} />
            </Alert>
          )}
          {entries.length === 0 && (
            <Typography>
              <UiText message={messages.empty} />
            </Typography>
          )}
          {entries.map((entry, index) => (
            <Stack spacing={1} key={entry.entryId}>
              <Typography
                component="h3"
                variant="subtitle1"
                id={`${copies}-${entry.entryId}`}
              >
                <UiText
                  message={messages.copy}
                  values={{ number: index + 1 }}
                />
              </Typography>
              <Alert severity={entry.exportable ? "warning" : "error"}>
                <UiText
                  message={
                    !entry.exportable
                      ? messages.uncaptured
                      : entry.status === "saving" ||
                          entry.status === "resolving"
                        ? messages.saving
                        : entry.status === "blocked"
                          ? messages.blocked
                          : messages.failed
                  }
                />
              </Alert>
              {entry.exportable && (
                <Button
                  disabled={working || inactive}
                  aria-describedby={`${copies}-${entry.entryId}`}
                  onClick={() => void act(entry.entryId, "download")}
                >
                  <UiText message={messages.download} />
                </Button>
              )}
              {downloaded.has(entry.entryId) && entry.exportable && (
                <>
                  <Typography>
                    <UiText
                      message={
                        downloaded.get(entry.entryId)
                          ? messages.started
                          : messages.manual
                      }
                    />
                  </Typography>
                  {downloaded.get(entry.entryId) && (
                    <Button
                      disabled={working || inactive}
                      aria-describedby={`${copies}-${entry.entryId}`}
                      onClick={() => void act(entry.entryId, "saved")}
                    >
                      <UiText message={messages.saved} />
                    </Button>
                  )}
                </>
              )}
              <Button
                color="error"
                disabled={working || inactive}
                aria-describedby={`${copies}-${entry.entryId}`}
                onClick={() => {
                  if (current() && exists(entry.entryId)) {
                    setIssue(false);
                    setConfirm(entry.entryId);
                  }
                }}
              >
                <UiText message={messages.discard} />
              </Button>
            </Stack>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>
          <UiText message={messages.close} />
        </Button>
      </DialogActions>
      {confirming && !inactive && (
        <Dialog
          open
          aria-labelledby={confirmationHeading}
          aria-describedby={`${copies}-${confirming} ${confirmationBody}`}
          onClose={() => {
            if (!working) setConfirm(null);
          }}
        >
          <DialogTitle id={confirmationHeading}>
            <UiText message={messages.discardHeading} />
          </DialogTitle>
          <DialogContent>
            {issue && (
              <Alert severity="error">
                <UiText message={messages.unavailable} />
              </Alert>
            )}
            <Typography id={confirmationBody}>
              <UiText message={messages.discardBody} />
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button
              disabled={working || inactive}
              onClick={() => setConfirm(null)}
            >
              <UiText message={messages.keep} />
            </Button>
            <Button
              color="error"
              disabled={working || inactive}
              onClick={() => void act(confirming, "discard")}
            >
              <UiText message={messages.confirmDiscard} />
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
