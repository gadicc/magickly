"use client";

import MoreVert from "@mui/icons-material/MoreVert";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  IconButton,
  Menu,
  MenuItem,
} from "@mui/material";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import Link from "@/ui/Link";

// Loaded on first use: it calls server actions, which the editor's own tests
// and first paint have no need of.
const RitualAccessDialog = React.lazy(() =>
  import("./RitualAccessDialog").catch(() => ({
    // Offline or a stale deployment: say so instead of tearing the editor down.
    default: function RitualAccessUnavailable({
      onClose,
    }: {
      onClose: () => void;
      ritualId?: string;
      actorId?: string;
      open?: boolean;
    }) {
      return (
        <Dialog open onClose={onClose}>
          <DialogContent>
            <UiText
              message={
                /*i18n*/ "Who can read this ritual could not be loaded. Check your connection and try again."
              }
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>
              <UiText message={/*i18n*/ "Close"} />
            </Button>
          </DialogActions>
        </Dialog>
      );
    },
  })),
);

// Loaded on first use, like the access dialog, with the same offline fallback.
const DeleteRitualDialog = React.lazy(() =>
  import("./DeleteRitualDialog").catch(() => ({
    default: function DeleteRitualUnavailable({
      onClose,
    }: {
      onClose: () => void;
      ritualId?: string;
      actorId?: string;
      open?: boolean;
      unsavedChanges?: boolean;
      onDownloadDraft?: () => void;
    }) {
      return (
        <Dialog open onClose={onClose}>
          <DialogContent>
            <UiText
              message={
                /*i18n*/ "Deleting this ritual could not be loaded. Check your connection and try again."
              }
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>
              <UiText message={/*i18n*/ "Close"} />
            </Button>
          </DialogActions>
        </Dialog>
      );
    },
  })),
);

/** Both formats keep access management and deletion on the same menu. */
export default function RitualEditorMenu(props: {
  actorId: string;
  ritualId: string;
  unsavedChanges: boolean;
  managementDisabled?: boolean;
  onDownloadDraft?: () => void;
  downloadDisabled?: boolean;
  canReviewUpgrade?: boolean;
  reviewDisabled?: boolean;
}) {
  const { t: translateUi } = useUiLanguage();
  const [menuAnchor, setMenuAnchor] = React.useState<HTMLElement | null>(null);
  const [accessOpen, setAccessOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  return (
    <>
      <IconButton
        aria-label={translateUi(/*i18n*/ "More editor actions")}
        aria-haspopup="menu"
        aria-expanded={!!menuAnchor || undefined}
        onClick={(event) => setMenuAnchor(event.currentTarget)}
      >
        <MoreVert />
      </IconButton>
      <Menu
        anchorEl={menuAnchor}
        open={!!menuAnchor}
        onClose={() => setMenuAnchor(null)}
      >
        {props.onDownloadDraft && (
          <MenuItem
            disabled={props.downloadDisabled}
            onClick={() => {
              setMenuAnchor(null);
              props.onDownloadDraft?.();
            }}
          >
            <UiText message={/*i18n*/ "Download draft"} />
          </MenuItem>
        )}
        <MenuItem
          component={Link}
          href={`/doc/${props.ritualId}`}
          onClick={() => setMenuAnchor(null)}
        >
          <UiText message={/*i18n*/ "View ritual"} />
        </MenuItem>
        {props.canReviewUpgrade && (
          <MenuItem
            disabled={props.reviewDisabled}
            onClick={() => {
              setMenuAnchor(null);
              // A new document retires the v1 editor before acquiring the upgrade writer.
              window.location.assign(
                `/doc/${props.ritualId}/edit/semantic?upgrade=1`,
              );
            }}
          >
            <UiText message={/*i18n*/ "Review ritual upgrade"} />
          </MenuItem>
        )}
        <MenuItem
          disabled={props.managementDisabled}
          onClick={() => {
            setMenuAnchor(null);
            setAccessOpen(true);
          }}
        >
          <UiText message={/*i18n*/ "Who can read this ritual…"} />
        </MenuItem>
        <MenuItem
          disabled={props.managementDisabled}
          sx={{ color: "error.main" }}
          onClick={() => {
            setMenuAnchor(null);
            setDeleteOpen(true);
          }}
        >
          <UiText message={/*i18n*/ "Delete ritual…"} />
        </MenuItem>
        <MenuItem
          component="a"
          href="/help/ritual-pug"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMenuAnchor(null)}
        >
          <UiText message={/*i18n*/ "Ritual Pug guide (opens in a new tab)"} />
        </MenuItem>
      </Menu>
      {accessOpen && (
        <React.Suspense fallback={null}>
          <RitualAccessDialog
            ritualId={props.ritualId}
            actorId={props.actorId}
            open
            onClose={() => setAccessOpen(false)}
          />
        </React.Suspense>
      )}
      {deleteOpen && (
        <React.Suspense fallback={null}>
          <DeleteRitualDialog
            ritualId={props.ritualId}
            actorId={props.actorId}
            open
            unsavedChanges={props.unsavedChanges}
            onDownloadDraft={props.onDownloadDraft}
            onClose={() => setDeleteOpen(false)}
          />
        </React.Suspense>
      )}
    </>
  );
}
