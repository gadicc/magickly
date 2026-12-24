"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import React from "react";
import { useUiLanguage } from "../i18n/LocaleProvider";
import UiText from "../i18n/UiText";
import { visuallyHidden } from "../ui/visuallyHidden";
import { useRitualEditorProtectedContainerV2 } from "./RitualEditorProtectedViewV2";
import { RitualStoredRecoverySlotsV2 } from "./RitualStoredRecoverySlotsV2";
import type { RitualRecoveryDownloadKindV2 } from "./ritualRecoveryDownloadsV2";
import { exactJsonRecovery } from "./ritualRecoveryJson";
import { usableRitualTitleV2 } from "./ritualTitleV2";
import { isWellFormedRitualText } from "./ritualUnicode";
import type {
  RitualUpgradeCoordinatorV2,
  RitualUpgradeCoordinatorViewV2,
} from "./ritualUpgradeCoordinatorV2";
import type { RitualUpgradeOperationV2 } from "./ritualUpgradeOperationV2";
import { ritualUpgradeProjectionPreviewV2 } from "./ritualUpgradePreviewV2";
import { prepareRitualUpgradeV2 } from "./ritualUpgradeV2";
import type {
  AcceptedSqlSemanticSourceV2,
  SqlSemanticSourceV2,
} from "./sqlSemanticSourceV2Contract";
import type { SqlRitualWriteFailureCode } from "./sqlWriteContract";

const messages = {
  heading: /*i18n*/ "Upgrade ritual format",
  close: /*i18n*/ "Close",
  prepare: /*i18n*/ "Prepare upgrade candidate",
  save: /*i18n*/ "Save reviewed upgrade",
  retry: /*i18n*/ "Retry the same Save",
  refresh: /*i18n*/ "Refresh saved source and local work",
  continue: /*i18n*/ "Continue to the editor",
  original: /*i18n*/ "Download original saved source",
  candidate: /*i18n*/ "Download upgrade candidate",
  operation: /*i18n*/ "Download complete upgrade operation",
  forget: /*i18n*/ "Forget this local upgrade operation",
  forgetHeading: /*i18n*/ "Forget the reviewed operation?",
  forgetWarning:
    /*i18n*/ "This Save may already have completed or may still finish. Forgetting removes only this local operation; it does not cancel the server Save. Download recovery files before continuing.",
  cancel: /*i18n*/ "Keep operation",
  confirmForget: /*i18n*/ "Forget reviewed operation",
  changed:
    /*i18n*/ "The reviewed operation or saved source changed. Nothing was removed. Review the current state before continuing.",
  failed:
    /*i18n*/ "This action could not complete. Your saved source and retained local work remain available for recovery.",
  introduction:
    /*i18n*/ "The upgrade uses the saved ritual. Unsaved and pending changes in the old editor are excluded and kept separately.",
  literal: /*i18n*/ "Existing words and pronouns stay as written.",
  unsaved:
    /*i18n*/ "This candidate has not been saved. Review its projection or download its complete source before saving.",
  loading: /*i18n*/ "Loading saved source and retained local work…",
  saving: /*i18n*/ "Saving the retained upgrade request…",
  pending:
    /*i18n*/ "The Save result is unconfirmed. The exact request is retained. Retry sends that same request; a matching saved ritual does not confirm this operation.",
  confirmed:
    /*i18n*/ "This operation was accepted. Continue fetches the current saved ritual before opening the editor.",
  saved:
    /*i18n*/ "The saved ritual already uses this format. Continue fetches its current saved source.",
  unavailable:
    /*i18n*/ "The current saved source is unavailable. Reconnect and refresh to try again.",
  readOnly:
    /*i18n*/ "This window does not own the editor. Close it and reopen after the other writer has finished.",
  access:
    /*i18n*/ "Editor access changed. Reload to verify this account again.",
  handoff:
    /*i18n*/ "Editor handoff has finished. If the editor did not open, reopen this flow with a fresh verified load.",
  title:
    /*i18n*/ "Choose a replacement title before saving this upgrade. This tool cannot restore the previous title after saving. Original source and candidate downloads remain available.",
  replacementTitle: /*i18n*/ "Replacement title",
  titleInvalid:
    /*i18n*/ "The title is too long or contains unsupported characters.",
  useEmptyTitle: /*i18n*/ "Use an empty title",
  emptyTitle: /*i18n*/ "(empty title)",
  requestedTitle: /*i18n*/ "Requested title",
  emptyTitleDescription: /*i18n*/ "The title is empty.",
  savedTitleRepair:
    /*i18n*/ "The saved title needs repair before this editor can open. Download the saved source for recovery.",
  recovery:
    /*i18n*/ "Review retained local work before continuing. No local work has been deleted.",
  destination:
    /*i18n*/ "The new editor already has local work. Recover that work before upgrading this ritual.",
  unsupported:
    /*i18n*/ "This local operation uses an unsupported format. It stays retained for a compatible editor or recovery tool.",
  damaged:
    /*i18n*/ "This local operation is damaged. It stays retained for a recovery tool; installing a newer version may not repair it.",
  unexportable:
    /*i18n*/ "This value cannot be exported completely as JSON. It remains stored for a compatible recovery tool.",
  legacy:
    /*i18n*/ "Older editor work is present. Review or download it first. Keeping it separate excludes it from this saved-source upgrade.",
  acknowledge: /*i18n*/ "Keep reviewed old work separate",
  legacyUnknown:
    /*i18n*/ "This old work cannot be compared safely in this version. It remains stored; use a compatible recovery tool before upgrading.",
  localUnknown:
    /*i18n*/ "Local recovery has not been inspected. Refresh while owning the editor to inspect it.",
  projection: /*i18n*/ "Upgrade candidate projection",
  shortened:
    /*i18n*/ "This view is shortened. Downloads contain the complete source.",
  prepareFailed:
    /*i18n*/ "A literal upgrade candidate could not be prepared. Download the original source for repair.",
  unknownSave:
    /*i18n*/ "The server result could not be interpreted. Keep the retained operation for recovery.",
  protocol:
    /*i18n*/ "This server does not currently support this operation. Keep the exact request and retry after support is available.",
  invalid:
    /*i18n*/ "The retained request or its source was rejected. Keep its recovery files before deciding whether to forget it.",
  account:
    /*i18n*/ "Verify the original saving account and its editor access before retrying.",
  missing:
    /*i18n*/ "This ritual or its editor access is unavailable. Keep the retained operation for recovery.",
  conflict:
    /*i18n*/ "The saved ritual changed. Retrying this request cannot merge those changes. Download recovery files and review the current saved source before deciding whether to forget it.",
  key: /*i18n*/ "This request identity conflicts with an earlier operation. Preserve the exact request for recovery; do not change its identity.",
  transient:
    /*i18n*/ "The ritual is busy or the server is unavailable. You can retry the identical retained request.",
} as const;
const failures = {
  UPGRADE_REQUIRED: messages.protocol,
  INVALID_REQUEST: messages.invalid,
  INVALID_SOURCE: messages.invalid,
  NOT_AUTHENTICATED: messages.account,
  ACCOUNT_CHANGED: messages.account,
  FORBIDDEN: messages.missing,
  NOT_FOUND: messages.missing,
  INVALID_STATE: messages.missing,
  CONFLICT: messages.conflict,
  IDEMPOTENCY_KEY_REUSED: messages.key,
  RETRYABLE: messages.transient,
  UNAVAILABLE: messages.transient,
} satisfies Record<SqlRitualWriteFailureCode, string>;
type Controller = Pick<
  RitualUpgradeCoordinatorV2,
  | "view"
  | "recovery"
  | "begin"
  | "retry"
  | "refresh"
  | "forget"
  | "acknowledgeLegacy"
  | "handoff"
>;

/** Controlled presentation only. The verified owning wrapper starts/subscribes/
 * disposes the coordinator, passes its current view and remounts for a new load.
 * Closing retires preparation; it never discards or cancels a durable Save. */
export interface RitualUpgradePanelV2Props {
  readonly open: boolean;
  readonly generation: string;
  readonly controller: Controller;
  /** Parent notification snapshot triggers render; display/events reread this owner. */
  readonly view: RitualUpgradeCoordinatorViewV2;
  readonly onClose: () => void;
  readonly onHandoff: (delivery: AcceptedSqlSemanticSourceV2) => void;
  /** Verified adoption supplies its runtime URL owner. The independent fixture
   * helper remains only when this capability is deliberately omitted. */
  readonly download?: (
    text: string,
    kind: RitualRecoveryDownloadKindV2,
    current: () => boolean,
  ) => boolean;
}
export function RitualUpgradePanelV2(props: RitualUpgradePanelV2Props) {
  const heading = React.useId();
  const container = useRitualEditorProtectedContainerV2();
  return (
    <Dialog
      open={props.open}
      container={container ?? undefined}
      onClose={props.onClose}
      fullWidth
      maxWidth="lg"
      aria-labelledby={heading}
    >
      <DialogTitle id={heading}>
        <UiText message={messages.heading} />
      </DialogTitle>
      {props.open && <PanelContents key={props.generation} {...props} />}
    </Dialog>
  );
}
const sameSource = (a: SqlSemanticSourceV2, b: SqlSemanticSourceV2 | null) =>
  !!b &&
  a.revisionId === b.revisionId &&
  a.parentVersion === b.parentVersion &&
  a.source === b.source &&
  a.title === b.title &&
  a.sourceFormat === b.sourceFormat &&
  a.sourceFormatVersion === b.sourceFormatVersion;

function PanelContents({
  controller,
  onClose,
  onHandoff,
  download: initiateDownload,
}: RitualUpgradePanelV2Props) {
  const { t } = useUiLanguage();
  const container = useRitualEditorProtectedContainerV2();
  const view = controller.view;
  const redacted = ["disposed", "access-changed"].includes(view.phase);
  const [prepared, setPrepared] = React.useState<{
    source: SqlSemanticSourceV2;
    controller: Controller;
    json: string;
    projection: string;
    replacementTitle: string | null;
    emptyTitleChosen: boolean;
  } | null>(null);
  const [issue, setIssue] = React.useState<string | null>(null);
  const [forget, setForget] = React.useState<RitualUpgradeOperationV2 | null>(
    null,
  );
  const [working, setWorking] = React.useState(false);
  const active = React.useRef(true),
    committed = React.useRef(controller),
    inFlight = React.useRef<symbol | null>(null);
  const urls = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const forgetHeading = React.useId();
  const requestedTitleHeading = React.useId();
  const projectionElement = React.useRef<HTMLElement>(null);
  const replacementTitleElement = React.useRef<HTMLTextAreaElement>(null);
  const current = () =>
    active.current &&
    committed.current === controller &&
    !["disposed", "access-changed"].includes(controller.view.phase);
  const revoke = React.useCallback(() => {
    for (const [url, timer] of urls.current) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    urls.current.clear();
  }, []);
  React.useLayoutEffect(() => {
    committed.current = controller;
    active.current = true;
    inFlight.current = null;
    setPrepared(null);
    setForget(null);
    setIssue(null);
    setWorking(false);
    return () => {
      active.current = false;
      if (["disposed", "access-changed"].includes(controller.view.phase))
        revoke();
    };
  }, [controller, revoke]);
  React.useEffect(() => {
    if (redacted) {
      revoke();
      setPrepared(null);
      setForget(null);
      setIssue(null);
    }
  }, [redacted, revoke]);
  React.useEffect(() => {
    if (
      view.operation ||
      view.unsupported ||
      view.issue === "changed" ||
      (prepared && !sameSource(prepared.source, view.source))
    )
      setPrepared(null);
  }, [view.operation, view.unsupported, view.issue, view.source, prepared]);
  // Started browser downloads retain their delayed URL owner across ordinary
  // dialog close, as in the independent preview. Access redaction revokes now.
  const candidate =
    !view.operation &&
    !view.unsupported &&
    prepared &&
    prepared.controller === controller &&
    sameSource(prepared.source, view.source)
      ? prepared
      : null;
  const projection = candidate
    ? ritualUpgradeProjectionPreviewV2(candidate.projection)
    : null;
  // Title edits must not move focus back to the unchanged projection.
  const projectionSource = candidate?.source;
  React.useLayoutEffect(() => {
    if (projectionSource?.title === null)
      replacementTitleElement.current?.focus();
    else if (projectionSource) projectionElement.current?.focus();
  }, [projectionSource]);
  const titleValid =
    !candidate ||
    candidate.source.title !== null ||
    candidate.emptyTitleChosen ||
    (candidate.replacementTitle !== null &&
      usableRitualTitleV2(candidate.replacementTitle));
  function chooseTitle(change: {
    replacementTitle?: string | null;
    emptyTitleChosen?: boolean;
  }) {
    if (!current() || working || view.busy || inFlight.current || !candidate)
      return;
    setPrepared((previous) =>
      previous &&
      previous.controller === controller &&
      sameSource(previous.source, candidate.source)
        ? { ...previous, ...change }
        : previous,
    );
  }
  async function act(work: () => Promise<void>) {
    if (!current() || inFlight.current) return;
    const token = Symbol("upgrade action");
    inFlight.current = token;
    setWorking(true);
    setIssue(null);
    try {
      await work();
    } catch {
      if (current()) setIssue(messages.failed);
    } finally {
      if (inFlight.current === token) {
        inFlight.current = null;
        if (current()) setWorking(false);
      }
    }
  }
  function download(text: string, kind: RitualRecoveryDownloadKindV2) {
    if (!current()) return;
    if (!isWellFormedRitualText(text)) {
      setIssue(messages.unexportable);
      return;
    }
    try {
      if (initiateDownload) {
        if (!initiateDownload(text, kind, current) && current())
          setIssue(messages.failed);
        return;
      }
      const url = URL.createObjectURL(
        new Blob([text], { type: "application/json;charset=utf-8" }),
      );
      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        urls.current.delete(url);
      }, 30_000);
      urls.current.set(url, timer);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `ritual-upgrade-${kind}.json`;
      try {
        document.body.append(anchor);
        anchor.click();
      } finally {
        anchor.remove();
      }
    } catch {
      if (current()) setIssue(messages.failed);
    }
  }
  function exportRaw(value: unknown, kind: RitualRecoveryDownloadKindV2) {
    if (!current()) return;
    if (!exactJsonRecovery(value)) {
      setIssue(messages.unexportable);
      return;
    }
    download(JSON.stringify(value), kind);
  }
  const recovery = redacted ? null : controller.recovery();
  const operation = view.operation;
  const displayedTitle =
    operation?.version === 2
      ? operation.request.title
      : (view.source?.title ?? null);
  const source = operation?.originalSource ?? view.source?.source ?? null;
  const candidateJson = operation?.request.source ?? candidate?.json ?? null;
  const pending = operation?.state === "pending";
  const saveResult = view.lastSave;
  const saveMessage =
    saveResult?.ok === false
      ? Object.hasOwn(failures, saveResult.code)
        ? failures[saveResult.code]
        : messages.unknownSave
      : null;
  const raw = recovery?.upgrade;
  const knownDamaged =
    raw !== null &&
    typeof raw === "object" &&
    Object.getOwnPropertyDescriptor(raw, "format")?.value ===
      "magickli-ritual-upgrade-operation" &&
    [1, 2].includes(Object.getOwnPropertyDescriptor(raw, "version")?.value);
  const terminal = ["read-only", "handoff"].includes(view.phase);
  const notice = redacted
    ? messages.access
    : view.unsupported
      ? knownDamaged
        ? messages.damaged
        : messages.unsupported
      : view.phase === "loading"
        ? messages.loading
        : view.phase === "saving"
          ? messages.saving
          : view.phase === "pending"
            ? messages.pending
            : view.phase === "confirmed"
              ? messages.confirmed
              : view.phase === "saved"
                ? messages.saved
                : view.phase === "unavailable"
                  ? messages.unavailable
                  : view.phase === "read-only"
                    ? messages.readOnly
                    : view.phase === "handoff"
                      ? messages.handoff
                      : view.phase === "legacy-review"
                        ? messages.legacy
                        : view.issue === "title"
                          ? view.source?.sourceFormatVersion === "2"
                            ? messages.savedTitleRepair
                            : messages.title
                          : view.phase === "recovery"
                            ? view.issue === "destination"
                              ? messages.destination
                              : messages.recovery
                            : null;
  return (
    <>
      <DialogContent>
        <Stack spacing={2} aria-busy={working || view.busy}>
          {notice && (
            <Alert severity={redacted || view.unsupported ? "warning" : "info"}>
              <UiText message={notice} />
            </Alert>
          )}
          {!redacted && (
            <>
              {displayedTitle !== null && (
                <Stack
                  spacing={0.5}
                  role={operation?.version === 2 ? "group" : undefined}
                  aria-labelledby={
                    operation?.version === 2 ? requestedTitleHeading : undefined
                  }
                >
                  {operation?.version === 2 && (
                    <Typography variant="caption" id={requestedTitleHeading}>
                      <UiText message={messages.requestedTitle} />
                    </Typography>
                  )}
                  <Typography dir="auto" sx={{ whiteSpace: "pre-wrap" }}>
                    {displayedTitle === "" ? (
                      <>
                        <span style={visuallyHidden}>
                          <UiText message={messages.emptyTitleDescription} />
                        </span>
                        <Box component="em" aria-hidden="true">
                          <UiText message={messages.emptyTitle} />
                        </Box>
                      </>
                    ) : (
                      displayedTitle
                    )}
                  </Typography>
                </Stack>
              )}
              <Typography>
                <UiText message={messages.introduction} />
              </Typography>
              <Typography>
                <UiText message={messages.literal} />
              </Typography>
              {saveMessage && (
                <Alert severity="warning">
                  <UiText message={saveMessage} />
                </Alert>
              )}
              <Stack
                direction="row"
                useFlexGap
                spacing={1}
                sx={{ flexWrap: "wrap" }}
              >
                {!view.operation &&
                  !view.unsupported &&
                  view.source?.sourceFormatVersion === "1" && (
                    <Button
                      disabled={working || view.busy || !!candidate}
                      onClick={() => {
                        const now = controller.view;
                        const fresh = now.source;
                        if (
                          !current() ||
                          now.operation ||
                          now.unsupported ||
                          !fresh ||
                          fresh.sourceFormatVersion !== "1"
                        )
                          return;
                        let result;
                        try {
                          result = prepareRitualUpgradeV2(fresh.source);
                        } catch {
                          setIssue(messages.prepareFailed);
                          return;
                        }
                        if (result.status !== "prepared") {
                          setIssue(messages.prepareFailed);
                          return;
                        }
                        setPrepared({
                          source: fresh,
                          controller,
                          json: result.documentJson,
                          projection: result.sourcePreview,
                          replacementTitle: null,
                          emptyTitleChosen: false,
                        });
                      }}
                    >
                      <UiText message={messages.prepare} />
                    </Button>
                  )}
                {source !== null && (
                  <Button
                    onClick={() => {
                      const fresh = controller.view;
                      const original =
                        fresh.operation?.originalSource ?? fresh.source?.source;
                      if (original !== undefined)
                        download(original, "original");
                    }}
                  >
                    <UiText message={messages.original} />
                  </Button>
                )}
                {candidateJson !== null && (
                  <Button
                    onClick={() => {
                      const fresh = controller.view;
                      const json =
                        fresh.operation?.request.source ??
                        (candidate && sameSource(candidate.source, fresh.source)
                          ? candidate.json
                          : null);
                      if (json !== null) download(json, "candidate");
                    }}
                  >
                    <UiText message={messages.candidate} />
                  </Button>
                )}
                {recovery?.upgrade !== undefined && (
                  <Button
                    onClick={() => {
                      const raw = controller.recovery()?.upgrade;
                      if (raw !== undefined) exportRaw(raw, "operation");
                    }}
                  >
                    <UiText message={messages.operation} />
                  </Button>
                )}
              </Stack>
              {candidate && (
                <Alert severity="info">
                  <UiText message={messages.unsaved} />
                </Alert>
              )}
              {candidate?.source.title === null && (
                <Stack spacing={1}>
                  <TextField
                    label={t(messages.replacementTitle)}
                    inputRef={replacementTitleElement}
                    multiline
                    value={candidate.replacementTitle ?? ""}
                    disabled={
                      working || view.busy || candidate.emptyTitleChosen
                    }
                    error={candidate.replacementTitle !== null && !titleValid}
                    helperText={
                      candidate.replacementTitle !== null && !titleValid
                        ? t(messages.titleInvalid)
                        : undefined
                    }
                    slotProps={{ htmlInput: { dir: "auto" } }}
                    onChange={(event) =>
                      chooseTitle({
                        replacementTitle:
                          event.target.value === "" ? null : event.target.value,
                      })
                    }
                  />
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={candidate.emptyTitleChosen}
                        disabled={working || view.busy}
                        onChange={(_, checked) =>
                          chooseTitle({ emptyTitleChosen: checked })
                        }
                      />
                    }
                    label={<UiText message={messages.useEmptyTitle} />}
                  />
                </Stack>
              )}
              {projection && (
                <>
                  {projection.truncated && (
                    <Typography>
                      <UiText message={messages.shortened} />
                    </Typography>
                  )}
                  <Box
                    component="pre"
                    ref={projectionElement}
                    role="region"
                    aria-label={t(messages.projection)}
                    dir="ltr"
                    lang="en"
                    tabIndex={0}
                    sx={{
                      unicodeBidi: "plaintext",
                      overflow: "auto",
                      maxHeight: "35vh",
                    }}
                  >
                    {projection.text}
                  </Box>
                </>
              )}
              {recovery?.local === null && (
                <Typography>
                  <UiText message={messages.localUnknown} />
                </Typography>
              )}
              {recovery?.local && (
                <RitualStoredRecoverySlotsV2
                  local={recovery.local}
                  preview
                  onDownload={(key) => {
                    const latest = controller.recovery()?.local?.[key];
                    if (latest !== undefined) exportRaw(latest, key);
                  }}
                />
              )}
              <Stack
                direction="row"
                useFlexGap
                spacing={1}
                sx={{ flexWrap: "wrap" }}
              >
                <Button
                  disabled={
                    working ||
                    view.busy ||
                    !candidate ||
                    !view.canBegin ||
                    !titleValid
                  }
                  onClick={() =>
                    void act(async () => {
                      if (
                        !candidate ||
                        !titleValid ||
                        !sameSource(candidate.source, controller.view.source)
                      ) {
                        setIssue(messages.changed);
                        return;
                      }
                      await controller.begin({
                        baseRevisionId: candidate.source.revisionId,
                        baseVersion: candidate.source.parentVersion,
                        originalSource: candidate.source.source,
                        candidateSource: candidate.json,
                        ...(candidate.source.title === null
                          ? {
                              replacementTitle: candidate.emptyTitleChosen
                                ? ""
                                : candidate.replacementTitle!,
                            }
                          : {}),
                      });
                    })
                  }
                >
                  <UiText message={messages.save} />
                </Button>
                {pending && (
                  <Button
                    disabled={working || view.busy || !view.canRetry}
                    onClick={() => void act(() => controller.retry())}
                  >
                    <UiText message={messages.retry} />
                  </Button>
                )}
                <Button
                  disabled={working || view.busy || terminal}
                  onClick={() => void act(() => controller.refresh())}
                >
                  <UiText message={messages.refresh} />
                </Button>
                {view.phase === "legacy-review" && (
                  <Button
                    disabled={working || view.busy}
                    onClick={() => {
                      if (!current() || inFlight.current || !recovery?.local)
                        return;
                      const result = controller.acknowledgeLegacy(
                        recovery.local,
                      );
                      if (result === "noncomparable")
                        setIssue(messages.legacyUnknown);
                      else if (result !== "acknowledged")
                        setIssue(messages.changed);
                    }}
                  >
                    <UiText message={messages.acknowledge} />
                  </Button>
                )}
                {(operation?.state === "confirmed" ||
                  view.phase === "saved") && (
                  <Button
                    disabled={working || view.busy || terminal}
                    onClick={() =>
                      void act(async () => {
                        const delivery = await controller.handoff();
                        if (current() && delivery) onHandoff(delivery);
                      })
                    }
                  >
                    <UiText message={messages.continue} />
                  </Button>
                )}
                {operation && (
                  <Button
                    disabled={working || view.busy || terminal}
                    onClick={() => {
                      if (current()) setForget(controller.view.operation);
                    }}
                  >
                    <UiText message={messages.forget} />
                  </Button>
                )}
              </Stack>
            </>
          )}
          {issue && !redacted && (
            <Alert severity="warning">
              <UiText message={issue} />
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>
          <UiText message={messages.close} />
        </Button>
      </DialogActions>
      {forget && !redacted && (
        <Dialog
          open
          container={container ?? undefined}
          onClose={() => {
            if (!inFlight.current) setForget(null);
          }}
          aria-labelledby={forgetHeading}
        >
          <DialogTitle id={forgetHeading}>
            <UiText message={messages.forgetHeading} />
          </DialogTitle>
          <DialogContent>
            <UiText message={messages.forgetWarning} />
          </DialogContent>
          <DialogActions>
            <Button
              disabled={working || view.busy}
              onClick={() => {
                if (!inFlight.current) setForget(null);
              }}
            >
              <UiText message={messages.cancel} />
            </Button>
            <Button
              disabled={working || view.busy}
              onClick={() =>
                void act(async () => {
                  const expected = forget;
                  if (!expected) return;
                  const removed = await controller.forget(expected);
                  if (current()) {
                    setForget(null);
                    if (!removed) setIssue(messages.changed);
                  }
                })
              }
            >
              <UiText message={messages.confirmForget} />
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
