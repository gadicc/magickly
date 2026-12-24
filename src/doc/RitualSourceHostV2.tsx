"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import React from "react";
import { RitualParticipantReading } from "./RitualParticipantReading";
import RitualSourceEditor, {
  type RitualSourceV2Ready,
} from "./RitualSourceEditor";
import type {
  RitualSourceHostBaseV2,
  RitualSourceHostPortsV2,
} from "./ritualSourceHostV2Contract";
import {
  RitualSourceHostSessionV2,
  type RitualSourceHostViewV2,
} from "./ritualSourceHostV2Session";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";

/**
 * Isolated source host, with no production route or save-protocol enablement.
 * Supply ports in a client wrapper and existing reader DocContext above this host.
 * Use a fresh generation for each external load/account/ritual adoption; keep base
 * and ports stable within it. Primitive JSON is adopted locally, never RSC-branded.
 */
export interface RitualSourceHostV2Props {
  readonly generation: string;
  readonly base: RitualSourceHostBaseV2;
  readonly ports: RitualSourceHostPortsV2;
}
type Runtime = {
  session: RitualSourceHostSessionV2;
  view: RitualSourceHostViewV2;
  nonce: number;
  current(): boolean;
};
const notices = {
  unsupported:
    "This draft uses unsupported recovery information. Export it before opening it in a compatible editor.",
  "surface-conflict":
    "This draft includes visual recovery or conflicting source. Export it before reconciling the two versions.",
  "base-conflict":
    "The saved ritual and this draft have different revisions. Export your work before reconciling them.",
  projection:
    "The source could not be restored without changing the ritual. Your recovery information is retained for export.",
  parser:
    "The source checker could not start. Your recovery information is retained for export.",
  "draft-limit":
    "This input exceeds local draft limits. Keep the editor open and export your work.",
  "local-write":
    "Your latest work could not be preserved locally. Keep the editor open and export your work.",
  ownership:
    "This editor cannot write local drafts. Another tab may own this ritual, or exclusive browser locks may be unavailable.",
  "save-rejected":
    "The save was rejected. Export your work before reconciling the request and the saved ritual.",
} as const;
function exportRecovery(session: RitualSourceHostSessionV2) {
  const url = URL.createObjectURL(
    new Blob([session.exportJson()], { type: "application/json" }),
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

/** Replace the entire effect-owned coordinator when a loaded generation changes. */
export function RitualSourceHostV2(props: RitualSourceHostV2Props) {
  return <SourceHost key={props.generation} {...props} />;
}
function SourceHost({ base, ports, generation }: RitualSourceHostV2Props) {
  const [runtime, setRuntime] = React.useState<Runtime | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [exportFailed, setExportFailed] = React.useState(false);
  const ready = React.useRef<RitualSourceV2Ready | null>(null);
  const serial = React.useRef(0);
  const mounted = React.useRef(false);
  React.useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Ports/base are fixed per generation. Construction and all I/O occur after commit.
  // biome-ignore lint/correctness/useExhaustiveDependencies: external adoption requires a fresh keyed generation.
  React.useEffect(() => {
    let active = true;
    const nonce = ++serial.current;
    const current = () => active && mounted.current;
    const session = new RitualSourceHostSessionV2(base, ports, {
      current,
      changed: (view) => {
        if (current()) setRuntime({ session, view, nonce, current });
      },
    });
    setRuntime({ session, view: session.view, nonce, current });
    void session.start();
    return () => {
      active = false;
      void session.dispose().catch(() => {});
    };
  }, []);
  if (!runtime)
    return <Typography role="status">Opening ritual editor…</Typography>;
  const { session, view, current, nonce } = runtime;
  const capture = view.capture;
  const locked = !view.writable;
  const sourceGeneration = `${generation}:${nonce}:${view.sourceGeneration}`;
  const sourceAvailable = !!capture && view.sourceGeneration > 0;
  const busy = view.phase === "flushing" || view.phase === "saving";
  const save = async () => {
    setNotice(null);
    const result = view.pending
      ? await session.retryPending()
      : await session.save(
          () =>
            ready.current?.flush() ?? Promise.resolve({ kind: "unavailable" }),
        );
    if (!current()) return;
    if (result === "invalid")
      setNotice(
        "The ritual could not be saved. Check the source and title before trying again.",
      );
    else if (result === "busy")
      setNotice(
        "The source is not ready to save. Finish the current edit and try again.",
      );
    else if (result === "saved")
      setNotice(
        session.view.unsaved
          ? "The requested version was saved. Newer edits remain in this editor."
          : "Ritual saved.",
      );
  };
  return (
    <Stack spacing={2}>
      <Typography component="h2" variant="h6">
        Ritual source editor
      </Typography>
      {view.issue && (
        <Alert severity={view.issue === "ownership" ? "info" : "warning"}>
          {notices[view.issue]}
        </Alert>
      )}
      {view.pending && (
        <Alert severity="warning">
          A previous save is unresolved. Retry sends the exact same request;
          newer edits remain in your draft.
        </Alert>
      )}
      {view.sourceStatus !== "valid" && capture && (
        <Alert severity="info">
          The preview shows the last valid ritual while the source{" "}
          {view.sourceStatus === "unavailable"
            ? "checker is unavailable"
            : view.sourceStatus === "checking"
              ? "is being checked"
              : "has errors"}
          .
        </Alert>
      )}
      {notice && <Typography role="status">{notice}</Typography>}
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
        <Button
          type="button"
          variant="contained"
          disabled={
            !sourceAvailable ||
            locked ||
            busy ||
            (!view.pending && view.sourceStatus === "unavailable")
          }
          onClick={() => void save()}
        >
          {view.pending ? "Retry pending save" : "Save ritual"}
        </Button>
        <Button
          type="button"
          onClick={() => {
            try {
              exportRecovery(session);
              setExportFailed(false);
            } catch {
              setExportFailed(true);
            }
          }}
        >
          Export recovery
        </Button>
        {view.sourceStatus === "unavailable" && view.writable && (
          <Button
            type="button"
            onClick={() => {
              ready.current = null;
              session.replaceParser();
            }}
          >
            Restart source checker
          </Button>
        )}
      </Stack>
      {exportFailed && (
        <Alert severity="error">
          The recovery download could not start. Keep this editor open and copy
          your source. Unsupported recovery data may require a compatible
          editor.
        </Alert>
      )}
      {view.sourceStatus === "unavailable" && (
        <Typography sx={{ color: "text.secondary" }}>
          Restarting the source checker keeps your source and IDs and resets
          source Undo history.
        </Typography>
      )}
      {capture && (
        <TextField
          label="Ritual title"
          value={capture.title}
          disabled={locked}
          onChange={(event) =>
            session.capture({
              ...session.view.capture!,
              title: event.target.value,
            })
          }
        />
      )}
      {sourceAvailable && (
        <Box component="section" aria-label="Ritual source">
          <RitualSourceEditor
            key={sourceGeneration}
            dialect="pug-v2"
            value={capture.sourceBuffer}
            disabled={locked}
            v2={{
              generation: sourceGeneration,
              initialIdentities: capture.sourceIdentities,
              onReady: (handle) => {
                ready.current = handle;
              },
              options: {
                current,
                adopt: readRitualSourceV2Document,
                createClient: () => session.leaseParser(),
                onSnapshot: (snapshot, changed) => {
                  const live = session.view.capture;
                  if (live)
                    session.capture({
                      ...live,
                      sourceBuffer: changed
                        ? snapshot.sourceBuffer
                        : live.sourceBuffer,
                      sourceIdentities: snapshot.sourceIdentities,
                      sourceDirty: changed || live.sourceDirty,
                    });
                },
                onValidated: (value) => {
                  session.validated(value);
                },
                onStatus: (status) => session.status(status),
                onError: () => session.status("unavailable"),
              },
            }}
          />
        </Box>
      )}
      {capture && (
        <RitualParticipantReading
          document={session.document}
          generation={`${generation}:${nonce}`}
        />
      )}
    </Stack>
  );
}
