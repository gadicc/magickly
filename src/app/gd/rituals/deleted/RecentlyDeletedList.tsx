"use client";

import {
  Alert,
  Button,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { ritualFailure } from "../feedback";
import { cancelRemoval, restoreRitual } from "../lifecycleActions";
import PurgeRitualDialog from "./PurgeRitualDialog";

/** One row as the server formatted it, so the browser renders the same text. */
export interface DeletedRitualRow {
  ritualId: string;
  title: string;
  /** The temple or group, or "Public". */
  where: string;
  /** "Deleted by … on …". */
  deleted: string;
  /** "Scheduled for removal on 30 November 2026", or how its removal stands. */
  removal: string;
  /** The removal is late: shown as a warning. */
  late: boolean;
  restorable: boolean;
  canPurge: boolean;
  canCancelRemoval: boolean;
}

/** The nightly run's last heartbeat line, for global administrators. */
export interface PurgeHeartbeatLine {
  text: string;
  warning: boolean;
}

/** Recently deleted, with Restore and Delete permanently. Every check is repeated on the server. */
export default function RecentlyDeletedList({
  rows,
  actorId,
  heartbeat,
}: {
  rows: DeletedRitualRow[];
  actorId: string;
  heartbeat?: PurgeHeartbeatLine;
}) {
  const router = useRouter();
  const { t, locale } = useUiLanguage();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [purging, setPurging] = React.useState<DeletedRitualRow | null>(null);
  const [message, setMessage] = React.useState<{
    severity: "success" | "error";
    text: string;
    values?: Record<string, string>;
  } | null>(null);

  const act = async (
    row: DeletedRitualRow,
    action: typeof restoreRitual,
    done: { text: string; values: Record<string, string> },
  ) => {
    setBusy(row.ritualId);
    setMessage(null);
    try {
      const result = await action({
        ritualId: row.ritualId,
        expectedActorId: actorId,
      });
      setMessage(
        result.ok
          ? { severity: "success", ...done }
          : { severity: "error", text: ritualFailure(result.message) },
      );
      if (result.ok) router.refresh();
    } catch {
      setMessage({
        severity: "error",
        text: /*i18n*/ "The change could not be made. Check your connection and try again.",
      });
    }
    setBusy(null);
  };

  return (
    <>
      {heartbeat && (
        <Alert severity={heartbeat.warning ? "warning" : "info"} sx={{ mb: 2 }}>
          {heartbeat.text}
        </Alert>
      )}
      {message && (
        <Alert severity={message.severity} sx={{ mb: 2 }} role="status">
          <UiRichText
            message={message.text}
            values={message.values}
            components={{ title: <bdi /> }}
          />
        </Alert>
      )}
      {rows.length === 0 ? (
        <Typography>
          <UiText message={/*i18n*/ "Nothing has been deleted."} />
        </Typography>
      ) : (
        <Paper>
          <List aria-label={t(/*i18n*/ "Recently deleted rituals")}>
            {rows.map((row) => (
              <ListItem
                key={row.ritualId}
                divider
                sx={{ flexWrap: "wrap", gap: 1 }}
              >
                <ListItemText
                  primary={<bdi>{row.title}</bdi>}
                  secondary={
                    <>
                      <bdi>{row.where}</bdi> · {row.deleted}
                      <br />
                      <Typography
                        component="span"
                        variant="body2"
                        color={row.late ? "warning" : "textSecondary"}
                      >
                        {row.removal}
                      </Typography>
                    </>
                  }
                  sx={{ minWidth: 220 }}
                />
                <Stack direction="row" spacing={1}>
                  {row.restorable && (
                    <Button
                      size="small"
                      disabled={busy !== null}
                      onClick={() =>
                        act(row, restoreRitual, {
                          text: /*i18n*/ "Restored “<title>{title}</title>”.",
                          values: { title: row.title },
                        })
                      }
                      aria-label={t(/*i18n*/ "Restore: {title}", {
                        title:
                          locale === "en"
                            ? row.title
                            : "\u2068" + row.title + "\u2069",
                      })}
                    >
                      <UiText message={/*i18n*/ "Restore"} />
                    </Button>
                  )}
                  {row.restorable && row.canPurge && (
                    <Button
                      size="small"
                      color="error"
                      disabled={busy !== null}
                      onClick={() => setPurging(row)}
                      aria-label={t(/*i18n*/ "Delete permanently: {title}", {
                        title:
                          locale === "en"
                            ? row.title
                            : "\u2068" + row.title + "\u2069",
                      })}
                    >
                      <UiText message={/*i18n*/ "Delete permanently"} />
                    </Button>
                  )}
                  {row.canCancelRemoval && (
                    <Button
                      size="small"
                      disabled={busy !== null}
                      onClick={() =>
                        act(row, cancelRemoval, {
                          text: /*i18n*/ "Removal of “<title>{title}</title>” cancelled; it can be restored again.",
                          values: { title: row.title },
                        })
                      }
                      aria-label={t(/*i18n*/ "Cancel removal: {title}", {
                        title:
                          locale === "en"
                            ? row.title
                            : "\u2068" + row.title + "\u2069",
                      })}
                    >
                      <UiText message={/*i18n*/ "Cancel removal"} />
                    </Button>
                  )}
                </Stack>
              </ListItem>
            ))}
          </List>
        </Paper>
      )}
      {purging && (
        <PurgeRitualDialog
          ritualId={purging.ritualId}
          title={purging.title}
          actorId={actorId}
          open
          onClose={() => setPurging(null)}
          onDone={() => {
            setMessage({
              severity: "success",
              text: /*i18n*/ "“<title>{title}</title>” will be removed for good within a day.",
              values: { title: purging.title },
            });
            setPurging(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
