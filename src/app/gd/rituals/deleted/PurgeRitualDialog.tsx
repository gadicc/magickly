"use client";

import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from "@mui/material";
import * as React from "react";
import { confirmsRitualTitle } from "@/doc/ritualTitleMatch";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { DOWNLOADED_COPIES, ritualFailure } from "../feedback";
import { purgeRitualNow } from "../lifecycleActions";

/**
 * Deleting a ritual for good, from Recently deleted only, with its title
 * typed. Final the moment it is confirmed; the nightly run carries it out.
 * The server checks the title again.
 */
export default function PurgeRitualDialog({
  ritualId,
  title,
  actorId,
  open,
  onClose,
  onDone,
}: {
  ritualId: string;
  title: string;
  actorId: string;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useUiLanguage();
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const matches = confirmsRitualTitle(typed, title);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await purgeRitualNow({
        ritualId,
        expectedActorId: actorId,
        confirmTitle: typed,
      });
      if (result.ok) {
        onDone();
        return;
      }
      setError(ritualFailure(result.message));
    } catch {
      setError(
        /*i18n*/ "It could not be deleted. Check your connection and try again.",
      );
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm">
      <DialogTitle>
        <UiRichText
          message={/*i18n*/ "Delete “<title>{title}</title>” permanently?"}
          values={{ title }}
          components={{ title: <bdi /> }}
        />
      </DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>
          <UiText
            message={
              /*i18n*/ "This removes the ritual’s text, its whole history, its images and its published copies, including the records that carry its title."
            }
          />{" "}
          <UiText message={DOWNLOADED_COPIES} />
        </DialogContentText>
        <DialogContentText sx={{ mb: 2 }}>
          <UiText
            message={
              /*i18n*/ "It is final at once: nobody can restore it, even before the nightly run removes it, within a day, and nobody can bring it back afterwards."
            }
          />
        </DialogContentText>
        <TextField
          label={t(/*i18n*/ "Type the ritual's title to confirm")}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          fullWidth
          autoFocus
          disabled={busy}
          autoComplete="off"
          slotProps={{ htmlInput: { dir: "auto" } }}
        />
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            <UiText message={error} />
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          <UiText message={/*i18n*/ "Cancel"} />
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={!matches || busy}
          onClick={confirm}
        >
          <UiText message={/*i18n*/ "Delete permanently"} />
        </Button>
      </DialogActions>
    </Dialog>
  );
}
