"use client";

import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from "@mui/material";
import * as React from "react";
import { formatDay } from "@/app/gd/rituals/deleted/format";
import { ritualFailure } from "@/app/gd/rituals/feedback";
import {
  deleteRitual,
  loadRitualDeletion,
} from "@/app/gd/rituals/lifecycleActions";
import type { SqlRitualDeletionInfo } from "@/doc/sqlLifecycle";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { publicEdition } from "@/i18n/publications";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";

/** Who loses access. Names are isolated by the code-owned bdi component. */
export function deletionAudience(
  info: SqlRitualDeletionInfo,
): Pick<React.ComponentProps<typeof UiRichText>, "message" | "values"> {
  const { scope, scopeName } = info;
  if (scope.kind === "public")
    return {
      message: /*i18n*/ "Everyone loses online access now, signed in or not.",
    };
  if (scope.kind === "group")
    return {
      message:
        /*i18n*/ "Members of the group <name>{name}</name> lose online access now.",
      values: { name: scopeName || "(unnamed)" },
    };
  return {
    message:
      /*i18n*/ "Members of <name>{name}</name> at grade {grade} and above lose online access now.",
    values: { name: scopeName || "this temple", grade: scope.minGrade },
  };
}

/** What deleting does to downloaded copies (plan 065, §6). */
export const DOWNLOADED_COPIES =
  /*i18n*/ "A downloaded copy may stay readable until the device learns of the deletion. It locks no later than 14 days after the server last confirmed access.";

/**
 * Confirms deleting a ritual, saying who loses it. Everything is checked
 * again on the server; afterwards the rituals list offers Undo.
 */
export default function DeleteRitualDialog({
  ritualId,
  actorId,
  open,
  onClose,
  unsavedChanges = false,
  onDownloadDraft,
  onDeleted,
}: {
  ritualId: string;
  actorId: string;
  open: boolean;
  onClose: () => void;
  /** The editor holds changes not yet saved or sent. */
  unsavedChanges?: boolean;
  onDownloadDraft?: () => void;
  /** Where to go once it is deleted; the URL carries the ID, never the title. */
  onDeleted?: (ritualId: string) => void;
}) {
  const { t, locale } = useUiLanguage();
  const afterDeletion =
    onDeleted ??
    ((id: string) =>
      window.location.assign(
        `${publicEdition("/gd/rituals", locale)}?deleted=${id}`,
      ));
  const [info, setInfo] = React.useState<SqlRitualDeletionInfo | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setError(null);
    const unavailable =
      /*i18n*/ "This ritual could not be loaded. Check your connection and try again.";
    loadRitualDeletion(ritualId)
      .then((next) => {
        if (!current) return;
        setInfo(next);
        if (!next) setError(unavailable);
      })
      .catch(() => {
        if (current) setError(unavailable);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [open, ritualId]);

  const confirm = async () => {
    setDeleting(true);
    setError(null);
    try {
      const result = await deleteRitual({ ritualId, expectedActorId: actorId });
      if (result.ok) {
        afterDeletion(ritualId);
        return;
      }
      setError(ritualFailure(result.message));
    } catch {
      setError(
        /*i18n*/ "The ritual could not be deleted. Check your connection and try again.",
      );
    }
    setDeleting(false);
  };

  return (
    <Dialog open={open} onClose={deleting ? undefined : onClose} maxWidth="sm">
      <DialogTitle>
        {info ? (
          <UiRichText
            message={/*i18n*/ "Delete “<title>{title}</title>”?"}
            values={{ title: info.title }}
            components={{ title: <bdi /> }}
          />
        ) : (
          <UiText message={/*i18n*/ "Delete ritual"} />
        )}
      </DialogTitle>
      <DialogContent>
        {loading && (
          <DialogContentText>
            <UiText message={/*i18n*/ "Loading…"} />
          </DialogContentText>
        )}
        {info && (
          <>
            <DialogContentText sx={{ mb: 2 }}>
              <UiRichText
                {...deletionAudience({
                  ...info,
                  scopeName:
                    info.scopeName ||
                    t(
                      info.scope.kind === "group"
                        ? /*i18n*/ "(unnamed)"
                        : /*i18n*/ "this temple",
                    ),
                })}
                components={{ name: <bdi /> }}
              />{" "}
              <UiText message={DOWNLOADED_COPIES} />{" "}
              <UiText
                message={
                  /*i18n*/ "You can restore it from Recently deleted until {date}; after that it is gone for good."
                }
                values={{ date: formatDay(info.restoreUntil, locale) }}
              />
            </DialogContentText>
            {!info.canDelete && (
              <Alert severity="info" sx={{ mb: 2 }}>
                <UiText
                  message={
                    /*i18n*/ "Only a site administrator can delete a public ritual."
                  }
                />
              </Alert>
            )}
            {unsavedChanges && (
              <Alert
                severity="warning"
                sx={{ mb: 2 }}
                action={
                  onDownloadDraft && (
                    <Button
                      color="inherit"
                      size="small"
                      onClick={onDownloadDraft}
                    >
                      <UiText message={/*i18n*/ "Download draft"} />
                    </Button>
                  )
                }
              >
                <UiText
                  message={
                    /*i18n*/ "Your unsaved changes stay on this device as a draft."
                  }
                />
              </Alert>
            )}
          </>
        )}
        {error && (
          <Alert severity="error">
            <UiText message={error} />
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={deleting}>
          <UiText message={/*i18n*/ "Cancel"} />
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={!info?.canDelete || deleting}
          onClick={confirm}
        >
          <UiText message={/*i18n*/ "Delete"} />
        </Button>
      </DialogActions>
    </Dialog>
  );
}
