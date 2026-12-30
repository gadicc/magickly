"use client";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  Stack,
  Typography,
} from "@mui/material";
import { useId } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { CeremonyEditorForm } from "@/temples/ceremonyEditorForm";
import { ceremonyEditorRolePreview } from "@/temples/ceremonyEditorModel";
import type { CeremonyMemberChoice } from "@/temples/ceremonyMemberChoices";
import type { CeremonyOfficeDefault } from "@/temples/ceremonyOfficeDefaults";
import type { previewCeremonyOfficeDefaults } from "@/temples/ceremonyOfficeDefaultsForm";
import { CeremonyBindingTarget } from "./CeremonyBindingTarget";
import { ceremonyTouchTargets } from "./ceremonyPresentation";

/** Presentation only: previous/proposed local choices and draft-entry drops; no persistence or history lookup. */
export function CeremonyOfficeDefaultsDialog({
  current,
  proposal,
  defaults,
  selected,
  canApply,
  onCancel,
  onApply,
}: {
  readonly current: CeremonyEditorForm | null;
  readonly proposal: NonNullable<
    ReturnType<typeof previewCeremonyOfficeDefaults>
  > | null;
  readonly selected: readonly CeremonyMemberChoice[] | null;
  readonly defaults: readonly CeremonyOfficeDefault[];
  readonly canApply: boolean;
  readonly onCancel: () => void;
  readonly onApply: () => void;
}) {
  const { t } = useUiLanguage(),
    titleId = useId(),
    changed = new Set(proposal?.changedRoles);
  return (
    <Dialog
      open={!!current && !!proposal}
      onClose={onCancel}
      aria-labelledby={titleId}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id={titleId}>
        {t(/*i18n*/ "Review office defaults")}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>
            {t(
              /*i18n*/ "Review the offices to use for this ceremony. Roles with no office default keep their current choice. These changes stay here until you save.",
            )}
          </Typography>
          <List>
            {proposal?.form.values.bindings.map((binding, index) => {
              const previous = current?.values.bindings[index];
              return (
                <ListItem
                  key={binding.role}
                  sx={{ display: "block", overflowWrap: "anywhere", mb: 2 }}
                >
                  <Typography variant="subtitle2">
                    {t(/*i18n*/ "Role {position} of {count}", {
                      position: index + 1,
                      count: proposal.form.values.bindings.length,
                    })}
                    :{" "}
                    <bdi lang="en" dir="ltr">
                      {ceremonyEditorRolePreview(binding.role)}
                    </bdi>
                  </Typography>
                  <Typography variant="body2">
                    {changed.has(binding.role)
                      ? t(/*i18n*/ "Replace this choice with an office default")
                      : defaults[index]?.office === null
                        ? t(/*i18n*/ "Keep this choice: no office default")
                        : t(/*i18n*/ "Already uses this office")}
                  </Typography>
                  {previous && current && (
                    <>
                      <Typography variant="caption" component="div">
                        {t(/*i18n*/ "Current role choice")}
                      </Typography>
                      <Typography variant="body2">
                        <CeremonyBindingTarget
                          binding={previous}
                          form={current}
                          selected={selected}
                        />
                      </Typography>
                    </>
                  )}
                  <Typography variant="caption" component="div">
                    {t(/*i18n*/ "After applying office defaults")}
                  </Typography>
                  <Typography variant="body2">
                    <CeremonyBindingTarget
                      binding={binding}
                      form={proposal.form}
                      previousForm={current ?? undefined}
                      selected={selected}
                    />
                  </Typography>
                </ListItem>
              );
            })}
          </List>
          <Typography>
            {t(/*i18n*/ "Draft wording entries to remove: {count}", {
              count: proposal?.droppedEntryIds.length ?? 0,
            })}
          </Typography>
          <Typography>
            {t(
              /*i18n*/ "Removing wording from this draft does not erase its retained copies. Use the ceremony privacy controls for separate erasure.",
            )}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={ceremonyTouchTargets}>
        <Button onClick={onCancel}>{t(/*i18n*/ "Cancel")}</Button>
        <Button onClick={onApply} disabled={!canApply}>
          {t(/*i18n*/ "Apply reviewed office choices")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
