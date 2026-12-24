"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import React from "react";
import { useUiLanguage } from "../i18n/LocaleProvider";
import UiText from "../i18n/UiText";
import { downloadRitualUpgradeSourceV2 } from "./ritualUpgradeDownloadV2";
import {
  captureRitualUpgradePreviewInputV2,
  isRitualUpgradePreviewScopeV2,
  type RitualUpgradePreviewInputV2,
  ritualUpgradePreviewSourceStatusV2,
  ritualUpgradeProjectionPreviewV2,
  sameRitualUpgradePreviewInputV2,
} from "./ritualUpgradePreviewV2";
import {
  prepareRitualUpgradeV2,
  type RitualUpgradeV2Failure,
  type RitualUpgradeV2Result,
} from "./ritualUpgradeV2";

const messages = {
  heading: /*i18n*/ "Preview format upgrade",
  close: /*i18n*/ "Close preview",
  prepare: /*i18n*/ "Prepare preview",
  original: /*i18n*/ "Download original source",
  candidate: /*i18n*/ "Download candidate source",
  savedParent:
    /*i18n*/ "Saved version {parentVersion}. Unsaved or pending changes in the old editor are not included.",
  introduction:
    /*i18n*/ "Preparing a preview does not save or change the ritual.",
  local: /*i18n*/ "This candidate is local and has not been saved.",
  literal: /*i18n*/ "Existing words and pronouns stay as written.",
  projection: /*i18n*/ "Editor projection",
  projectionHelp:
    /*i18n*/ "The editor projection is a view of the candidate. Its complete source is in the candidate download.",
  truncated:
    /*i18n*/ "Editor projection shortened; its full text is {projectionBytes} bytes. The candidate download contains the complete source.",
  scope: /*i18n*/ "The saved version could not be identified for this preview.",
  sourceLimit:
    /*i18n*/ "The stored source is unavailable or exceeds the preview and export limit. Continue in the original editor to recover it.",
  invalidText:
    /*i18n*/ "The stored text contains invalid characters. Continue in the original editor to recover it without changing the text.",
  invalidSource:
    /*i18n*/ "The saved source needs repair before a preview can be prepared. Its original source remains available.",
  complexity:
    /*i18n*/ "This saved source cannot be previewed safely here. Its original source remains available.",
  changedReading:
    /*i18n*/ "A format candidate could not preserve this ritual's reading. Its original source remains available.",
  saveLimit:
    /*i18n*/ "The candidate is too large to save in the new format. Its original source remains available.",
  unavailable:
    /*i18n*/ "The preview could not be prepared. Its original source remains available.",
  downloadFailed:
    /*i18n*/ "The source download could not start. The original source and any prepared candidate are still available here.",
} as const;

// A helper refusal never exposes its partially prepared document or diagnostics.
const failures = {
  "invalid-input": messages.unavailable,
  "source-limit": messages.sourceLimit,
  "invalid-json": messages.invalidSource,
  "json-budget": messages.complexity,
  "invalid-v1": messages.invalidSource,
  "not-representable": messages.changedReading,
  "save-limit": messages.saveLimit,
  "preview-limit": messages.unavailable,
  "preview-unavailable": messages.unavailable,
} satisfies Record<RitualUpgradeV2Failure, string>;

/** Read-only, currently unwired preview/export. Callers supply the original
 * stored TEXT value and retire this access generation when its load loses access.
 * There is deliberately no save, adoption, transport or recovery-store callback.
 */
export interface RitualUpgradePreviewV2Props {
  readonly open: boolean;
  readonly input: RitualUpgradePreviewInputV2;
  readonly onClose: () => void;
}

/** Closing or changing access/parent identity removes the entire prepared view. */
export function RitualUpgradePreviewV2({
  open,
  input,
  onClose,
}: RitualUpgradePreviewV2Props) {
  const heading = React.useId();
  const validScope = isRitualUpgradePreviewScopeV2(input);
  const identity = validScope
    ? JSON.stringify([
        input.viewerId,
        input.accessGeneration,
        input.ritualId,
        input.baseRevisionId,
        input.baseVersion,
      ])
    : "invalid";
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby={heading}
      fullWidth
      maxWidth="lg"
    >
      <DialogTitle id={heading}>
        <UiText message={messages.heading} />
      </DialogTitle>
      {open &&
        (validScope ? (
          <PreviewContents key={identity} input={input} />
        ) : (
          <DialogContent>
            <Alert severity="error">
              <UiText message={messages.scope} />
            </Alert>
          </DialogContent>
        ))}
      <DialogActions>
        <Button onClick={onClose}>
          <UiText message={messages.close} />
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function PreviewContents({ input }: { input: RitualUpgradePreviewInputV2 }) {
  const { t } = useUiLanguage();
  const [prepared, setPrepared] = React.useState<{
    input: RitualUpgradePreviewInputV2;
    result: RitualUpgradeV2Result;
  } | null>(null);
  const [downloadFailure, setDownloadFailure] =
    React.useState<RitualUpgradePreviewInputV2 | null>(null);
  const focusRequest = React.useRef<RitualUpgradePreviewInputV2 | null>(null);
  const projectionRef = React.useRef<HTMLPreElement>(null);
  const failureRef = React.useRef<HTMLDivElement>(null);
  const result =
    prepared && sameRitualUpgradePreviewInputV2(prepared.input, input)
      ? prepared.result
      : null;
  const status = ritualUpgradePreviewSourceStatusV2(input.storedSemanticV1Json);
  const candidate = result?.status === "prepared" ? result : null;
  const projection = candidate
    ? ritualUpgradeProjectionPreviewV2(candidate.sourcePreview)
    : null;

  React.useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    focusRequest.current = null;
    if (!result || !sameRitualUpgradePreviewInputV2(request, input)) return;
    // Prepare becomes disabled. Keep keyboard focus on this operation's result,
    // never on a newly supplied parent or an earlier hidden projection.
    (candidate ? projectionRef.current : failureRef.current)?.focus();
  });

  function prepare() {
    if (status !== "ready" || result) return;
    const snapshot = captureRitualUpgradePreviewInputV2(input);
    let next: RitualUpgradeV2Result;
    try {
      next = prepareRitualUpgradeV2(snapshot.storedSemanticV1Json);
    } catch {
      next = { status: "preview-unavailable" };
    }
    focusRequest.current = snapshot;
    setPrepared({ input: snapshot, result: next });
    setDownloadFailure(null);
  }

  function download(kind: "original" | "candidate") {
    if (status !== "ready") return;
    // Same-parent source/title changes must also retire an old candidate.
    const current =
      prepared && sameRitualUpgradePreviewInputV2(prepared.input, input)
        ? prepared.result
        : null;
    const source =
      kind === "original"
        ? input.storedSemanticV1Json
        : current?.status === "prepared"
          ? current.documentJson
          : null;
    if (source === null) return;
    try {
      downloadRitualUpgradeSourceV2(source, kind, input.baseVersion);
      setDownloadFailure(null);
    } catch {
      setDownloadFailure(captureRitualUpgradePreviewInputV2(input));
    }
  }

  return (
    <DialogContent>
      <Stack spacing={2}>
        <Typography component="p" dir="auto">
          {input.title}
        </Typography>
        <Typography>
          <UiText
            message={messages.savedParent}
            values={{ parentVersion: input.baseVersion }}
          />
        </Typography>
        <Typography>
          <UiText message={messages.introduction} />
        </Typography>
        <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap" }} spacing={1}>
          <Button onClick={prepare} disabled={status !== "ready" || !!result}>
            <UiText message={messages.prepare} />
          </Button>
          <Button
            onClick={() => download("original")}
            disabled={status !== "ready"}
          >
            <UiText message={messages.original} />
          </Button>
          <Button onClick={() => download("candidate")} disabled={!candidate}>
            <UiText message={messages.candidate} />
          </Button>
        </Stack>
        {status !== "ready" && (
          <Alert severity="error">
            <UiText
              message={
                status === "source-limit"
                  ? messages.sourceLimit
                  : messages.invalidText
              }
            />
          </Alert>
        )}
        {result && result.status !== "prepared" && (
          <Alert severity="error" ref={failureRef} tabIndex={-1}>
            <UiText message={failures[result.status]} />
          </Alert>
        )}
        {downloadFailure &&
          sameRitualUpgradePreviewInputV2(downloadFailure, input) && (
            <Alert severity="error">
              <UiText message={messages.downloadFailed} />
            </Alert>
          )}
        {projection && (
          <>
            <Alert severity="info">
              <UiText message={messages.local} />
            </Alert>
            <Typography>
              <UiText message={messages.literal} />
            </Typography>
            <Typography>
              <UiText message={messages.projectionHelp} />
            </Typography>
            {projection.truncated && (
              <Typography>
                <UiText
                  message={messages.truncated}
                  values={{ projectionBytes: projection.bytes }}
                />
              </Typography>
            )}
            <Box
              component="pre"
              ref={projectionRef}
              role="region"
              aria-label={t(messages.projection)}
              dir="ltr"
              tabIndex={0}
              sx={{
                unicodeBidi: "plaintext",
                overflow: "auto",
                maxHeight: "45vh",
              }}
            >
              {projection.text}
            </Box>
          </>
        )}
      </Stack>
    </DialogContent>
  );
}
