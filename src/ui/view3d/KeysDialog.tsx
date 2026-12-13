"use client";
/**
 * The 3D view's keys in a dialog (plan 110): the keyboard's drawing, the
 * same as a table of key caps and plain words, and how a press and a hold
 * differ. Loaded with MUI's `Dialog` only when the reader asks for it
 * (`KeysWindow`), so neither page's first load nor the 3D view's lazy JS
 * carries it; client-only, so search does not index it.
 */
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiRichText from "@/i18n/UiRichText";
import KeysDrawing from "./KeysDrawing";
import styles from "./keysDialog.module.css";
import { isKeysKey } from "./View3DControls";

/** How the dialog was closed: MUI's reasons, "?" and Close. */
export type KeysCloseReason =
  | "escapeKeyDown"
  | "backdropClick"
  | "keysKey"
  | "closeButton";

export interface KeysDialogProps {
  open: boolean;
  moveLabel?: string;
  /** Closes it; no reason when its code failed to load. */
  onClose: (reason?: KeysCloseReason) => void;
  /**
   * Where the dialog goes: inside the full window's paper while the
   * window is open, since the body sits under the browser's full screen
   * (plan 101); else the body.
   */
  container?: () => HTMLElement | null;
}

const TITLE = /*i18n*/ {
  id: "Keys",
  comment:
    "The title of the 3D view's dialog listing its keyboard keys (keys on a computer keyboard, not the Enochian Keys or Calls)",
};
const OR = /*i18n*/ {
  id: "<0/> or <1/>",
  comment:
    "Between two groups of keyboard keys that do the same in the 3D view's keys dialog, such as W A S D or the arrows; <0/> and <1/> are the groups' key caps",
};

/** The table's rows: each its keys, in groups that do the same, and what they do. */
const ROWS: { keys: string[][]; does: string }[] = [
  {
    keys: [
      ["W", "A", "S", "D"],
      ["↑", "←", "↓", "→"],
    ],
    does: /*i18n*/ "move across the tablet",
  },
  { keys: [["Q", "E"]], does: /*i18n*/ "turn the view left, right" },
  {
    keys: [
      ["R", "F"],
      ["PgUp", "PgDn"],
    ],
    does: /*i18n*/ "tilt the view up, down",
  },
  { keys: [["+", "−"]], does: /*i18n*/ "zoom in, out" },
  { keys: [["0"]], does: /*i18n*/ "back to the start" },
  { keys: [["Esc"]], does: /*i18n*/ "leave full screen" },
];

/** One group's caps, left to right in every language. */
const Caps = ({ keys }: { keys: string[] }) => (
  <span className={styles.caps}>
    {keys.map((key) => (
      <kbd key={key}>{key}</kbd>
    ))}
  </span>
);

export default function KeysDialog({
  open,
  onClose,
  container,
  moveLabel,
}: KeysDialogProps) {
  const { t } = useUiLanguage();
  return (
    <Dialog
      open={open}
      onClose={(_, reason) => onClose(reason)}
      container={container}
      maxWidth="sm"
      fullWidth
      transitionDuration={0}
      // `useKeys` gives the focus back, to the "?" button too where a
      // click does not focus it (Safari).
      disableRestoreFocus
      // "?" again closes it, as it opened it; not its repeats while held.
      onKeyDown={(event) => {
        if (!isKeysKey(event)) return;
        event.preventDefault();
        if (!event.repeat) onClose("keysKey");
      }}
      // No dark overlay on the paper, so the labels' halo matches it.
      slotProps={{ paper: { sx: { backgroundImage: "none" } } }}
    >
      <DialogTitle>{t(TITLE.id)}</DialogTitle>
      <DialogContent>
        <KeysDrawing />
        <table className={styles.table}>
          <tbody>
            {ROWS.map(({ keys, does }, index) => (
              <tr key={does}>
                <td>
                  {keys.length > 1 ? (
                    <UiRichText
                      message={OR.id}
                      components={{
                        0: <Caps keys={keys[0]} />,
                        1: <Caps keys={keys[1]} />,
                      }}
                    />
                  ) : (
                    <Caps keys={keys[0]} />
                  )}
                </td>
                <td>{moveLabel && index === 0 ? moveLabel : t(does)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={styles.foot}>
          {t(
            /*i18n*/ "Press a key for one step, or hold it to keep going. The letters are where they sit on an English keyboard.",
          )}
        </p>
      </DialogContent>
      <DialogActions>
        <Button className={styles.close} onClick={() => onClose("closeButton")}>
          {t(/*i18n*/ "Close")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
