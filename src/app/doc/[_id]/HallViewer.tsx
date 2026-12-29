"use client";

import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import {
  Box,
  Button,
  Dialog,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Typography,
} from "@mui/material";
import { estimateHallAspect, type HallNode } from "magick-components/gd/hall";
import React from "react";
import { DARK_SELECTOR } from "@/colorScheme";
import { usePrivateDisplay } from "@/doc/privateDisplay";
import { ritualAuthoredText } from "@/doc/ritualAuthoredText";
import { GdHallFrame } from "@/doc/ritualBlocks/GdHallFrame";
import type { RitualHall, RitualHallDisplay } from "@/doc/ritualHalls";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { HallPanZoom } from "./HallPanZoom";

const hallOf = (hall: RitualHallDisplay) => hall.row as unknown as HallNode;

/**
 * A ritual's halls as a bottom sheet (plan 069, mock-up B): each with a
 * small drawing, its name and its context. The drawings carry no id, so
 * the reader's `hall-N` anchors stay unique.
 */
export function HallSheet({
  open,
  halls,
  onClose,
  onPick,
  contentLocale,
}: {
  open: boolean;
  halls: readonly RitualHall[];
  onClose: () => void;
  /** The index, in `halls`, of the hall picked. */
  onPick: (index: number) => void;
  contentLocale?: "en";
}) {
  const { denied } = usePrivateDisplay();
  const titleId = React.useId();
  if (denied) return null;
  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          role: "dialog",
          "aria-modal": true,
          "aria-labelledby": titleId,
          sx: {
            maxHeight: "75vh",
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            maxWidth: 640,
            mx: "auto",
          },
        },
      }}
    >
      <Typography
        id={titleId}
        component="h2"
        variant="subtitle1"
        sx={{ px: 2, py: 1.5, fontWeight: 500 }}
      >
        <UiText message={/*i18n*/ "Halls in this ritual"} />
      </Typography>
      <List disablePadding sx={{ overflowY: "auto" }}>
        {halls.map((hall, index) => (
          <ListItemButton
            key={hall.ordinal}
            divider
            onClick={() => onPick(index)}
            sx={{ gap: 2 }}
          >
            <Box
              aria-hidden="true"
              sx={{
                width: 88,
                flexShrink: 0,
                pointerEvents: "none",
                "& > figure": { margin: 0 },
              }}
            >
              <GdHallFrame hall={hallOf(hall)} contentLocale={contentLocale} />
            </Box>
            <ListItemText
              primary={ritualAuthoredText(hall.name, contentLocale)}
              secondary={ritualAuthoredText(hall.context, contentLocale)}
            />
            <ChevronRightIcon color="action" />
          </ListItemButton>
        ))}
      </List>
    </Drawer>
  );
}

/**
 * One hall full screen (plan 069, mock-up C): its name, context and place
 * among the ritual's halls, the drawing with pan and zoom, previous and
 * next, and "Go to it in the ritual". `index` is the hall shown, or null
 * when closed; the last hall stays drawn while the dialog closes. `halls`
 * must not be empty.
 */
export function HallViewer({
  halls,
  index,
  onIndexChange,
  onClose,
  onGoTo,
  contentLocale,
}: {
  halls: readonly RitualHallDisplay[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onGoTo: (hall: RitualHallDisplay) => void;
  contentLocale?: "en";
}) {
  const { t: translateUi } = useUiLanguage();
  const { denied } = usePrivateDisplay();

  const titleId = React.useId();
  const last = React.useRef(0);
  if (index !== null) last.current = index;
  // `halls` is never empty (the reader offers no Halls action then); it may
  // shrink if the ritual changes while the viewer is open.
  const shown = Math.min(index ?? last.current, halls.length - 1);
  const hall = halls[shown];
  const aspect = React.useMemo(() => estimateHallAspect(hallOf(hall)), [hall]);
  const previous = shown > 0 ? shown - 1 : null;
  const next = shown < halls.length - 1 ? shown + 1 : null;

  // Stepping to the first or last hall disables the arrow just used; focus
  // moves to the other one rather than falling to the page.
  const previousButton = React.useRef<HTMLButtonElement>(null);
  const nextButton = React.useRef<HTMLButtonElement>(null);
  const refocus = React.useRef(false);
  React.useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    if (previous === null) nextButton.current?.focus();
    else if (next === null) previousButton.current?.focus();
  }, [previous, next]);
  const step = (to: number | null, viaButton: boolean) => {
    if (to === null) return;
    refocus.current = viaButton;
    onIndexChange(to);
  };

  if (denied) return null;
  return (
    <Dialog
      fullScreen
      open={index !== null}
      onClose={onClose}
      aria-labelledby={titleId}
      slotProps={{
        paper: { sx: { display: "flex", flexDirection: "column" } },
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 1,
          py: 1,
          borderBottom: "1px solid #e0e0e0",
          [DARK_SELECTOR]: { borderColor: "divider" },
        }}
      >
        <IconButton
          aria-label={translateUi(/*i18n*/ "Close")}
          onClick={onClose}
        >
          <CloseIcon />
        </IconButton>
        {/* Announced as a whole when the hall changes. */}
        <Box
          aria-live="polite"
          aria-atomic="true"
          sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center" }}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography id={titleId} component="h2" variant="h6" noWrap>
              {ritualAuthoredText(hall.name, contentLocale)}
            </Typography>
            {hall.context && (
              <Typography variant="body2" color="textSecondary" noWrap>
                {ritualAuthoredText(hall.context, contentLocale)}
              </Typography>
            )}
          </Box>
          <Typography variant="body2" color="textSecondary" sx={{ px: 1 }}>
            <UiText
              message={/*i18n*/ "{currentHall} of {totalHalls}"}
              values={{ currentHall: shown + 1, totalHalls: halls.length }}
            />
          </Typography>
        </Box>
      </Box>
      <HallPanZoom
        // A new hall starts at 1×.
        key={hall.ordinal}
        aspect={aspect}
        active={index !== null}
        onSwipe={(direction) =>
          step(direction === "next" ? next : previous, false)
        }
      >
        <GdHallFrame hall={hallOf(hall)} contentLocale={contentLocale} />
      </HallPanZoom>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: 1,
          py: 1.5,
          borderTop: "1px solid #e0e0e0",
          [DARK_SELECTOR]: { borderColor: "divider" },
        }}
      >
        <IconButton
          ref={previousButton}
          aria-label={translateUi(/*i18n*/ "Previous hall")}
          disabled={previous === null}
          onClick={() => step(previous, true)}
        >
          <ChevronLeftIcon />
        </IconButton>
        <Button variant="contained" onClick={() => onGoTo(hall)}>
          <UiText message={/*i18n*/ "Go to it in the ritual"} />
        </Button>
        <IconButton
          ref={nextButton}
          aria-label={translateUi(/*i18n*/ "Next hall")}
          disabled={next === null}
          onClick={() => step(next, true)}
        >
          <ChevronRightIcon />
        </IconButton>
      </Box>
    </Dialog>
  );
}
