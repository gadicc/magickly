"use client";
import {
  Alert,
  Box,
  Button,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import DocContext from "./context";
import type { ParticipantTempleContextView } from "./ritualParticipantMemory";
import { roleAssignmentLabel } from "./ritualRoles";

/** Client-owned handlers always reenter the private reader's protected operation boundary. */
export interface TempleContextActions {
  check(): void;
  choose(templeId: string): void;
  adopt(): void;
  detach(): void;
  resetAll(): void;
  reapply(): void;
  discard(): void;
}
export interface TempleContextControlsProps {
  readonly view: ParticipantTempleContextView;
  readonly choices:
    | readonly { readonly templeId: string; readonly name: string }[]
    | null;
  readonly actions: TempleContextActions;
}
/** Session-only temple layer controls; never mounted by the anonymous public reader. */
export default function TempleContextControls({
  view,
  choices,
  actions,
}: TempleContextControlsProps) {
  const context = React.useContext(DocContext),
    headingId = React.useId();
  return (
    <Box
      component="section"
      aria-labelledby={headingId}
      sx={{
        mt: 2,
        minWidth: 0,
        overflowWrap: "anywhere",
        "@media (pointer: coarse)": { "& button": { minHeight: 44 } },
      }}
    >
      <Typography
        id={headingId}
        component="h3"
        variant="subtitle1"
        sx={{ fontWeight: 600 }}
      >
        <UiText message={/*i18n*/ "Temple defaults for this reading"} />
      </Typography>
      <Typography variant="body2" color="text.secondary">
        <UiText
          message={
            /*i18n*/ "Temple defaults are a separate copy for this reading. Newer defaults need your approval before they replace it."
          }
        />
      </Typography>
      {view.status === "fresh" && !view.checking && choices === null ? (
        <Typography variant="body2">
          <UiText
            message={
              /*i18n*/ "Temple defaults are not loaded. Document defaults apply."
            }
          />
        </Typography>
      ) : null}
      {view.status === "withdrawn" ? (
        <Alert severity="warning">
          <UiText
            message={
              /*i18n*/ "Earlier temple defaults were withdrawn. This reading now uses document defaults until you choose an update."
            }
          />
        </Alert>
      ) : null}
      {view.status === "expired" || view.status === "clock-rollback" ? (
        <Alert severity="info">
          <UiText
            message={
              /*i18n*/ "This reading's temple defaults have expired. Check for a fresh copy and choose it to continue."
            }
          />
        </Alert>
      ) : null}
      {view.status === "denied" ? (
        <Alert severity="info">
          <UiText
            message={
              /*i18n*/ "Temple defaults are unavailable for this reading. Document defaults still work."
            }
          />
        </Alert>
      ) : null}
      {view.status === "detached" ? (
        <Typography variant="body2">
          <UiText
            message={
              /*i18n*/ "This reading uses document defaults. Check for temple defaults to use them again."
            }
          />
        </Typography>
      ) : null}
      {choices !== null ? (
        <>
          {choices.length ? (
            <TemplePicker choices={choices} choose={actions.choose} />
          ) : (
            <Typography variant="body2">
              <UiText
                message={/*i18n*/ "Join a temple to use officer defaults."}
              />
            </Typography>
          )}
        </>
      ) : null}
      {view.roles?.length ? (
        <Box component="dl" sx={{ m: 0, mt: 1 }}>
          {view.roles.map((role) => (
            <Box
              component="div"
              key={role.role}
              sx={{ borderBottom: 1, borderColor: "divider", py: 1 }}
            >
              <Typography component="dt" sx={{ fontWeight: 600 }}>
                <bdi lang="en" dir="auto">
                  {roleAssignmentLabel(role.role, context?.roles ?? {})}
                </bdi>
              </Typography>
              <Box component="dd" sx={{ m: 0 }}>
                {role.binding.kind === "none" ? (
                  <Typography variant="body2">
                    <UiText message={/*i18n*/ "Document defaults"} />
                  </Typography>
                ) : role.binding.kind === "unassigned" ? (
                  <Typography variant="body2">
                    <UiText
                      message={
                        /*i18n*/ "No officer is assigned. Document defaults apply."
                      }
                    />
                  </Typography>
                ) : (
                  <>
                    {role.needs.title ? (
                      role.binding.title !== null ? (
                        <Typography variant="body2">
                          <UiText message={/*i18n*/ "Form of address"} />
                          {": "}
                          <bdi lang="en" dir="auto">
                            {role.binding.title}
                          </bdi>
                        </Typography>
                      ) : (
                        <Typography variant="body2">
                          <UiText
                            message={
                              /*i18n*/ "Form of address uses document defaults."
                            }
                          />
                        </Typography>
                      )
                    ) : null}
                    {role.needs.grammar ? (
                      role.binding.pronouns ? (
                        <Typography variant="body2">
                          <UiText message={/*i18n*/ "Pronouns"} />
                          {": "}
                          <bdi lang="en" dir="auto">
                            {[
                              role.binding.pronouns.subject,
                              role.binding.pronouns.object,
                              role.binding.pronouns.possessiveDeterminer,
                              role.binding.pronouns.possessivePronoun,
                              role.binding.pronouns.reflexive,
                            ].join(" / ")}
                          </bdi>
                        </Typography>
                      ) : (
                        <Typography variant="body2">
                          <UiText
                            message={/*i18n*/ "Pronouns use document defaults."}
                          />
                        </Typography>
                      )
                    ) : null}
                  </>
                )}
              </Box>
            </Box>
          ))}
        </Box>
      ) : null}
      {view.hasCandidate ? (
        <Alert severity="info" sx={{ mt: 1 }}>
          <UiText
            message={
              /*i18n*/ "Updated temple defaults are available. Using them will pause your local settings."
            }
          />
          <Button type="button" onClick={actions.adopt}>
            <UiText message={/*i18n*/ "Use updated temple defaults"} />
          </Button>
        </Alert>
      ) : null}
      {view.suspendedCount ? (
        <Alert severity="info" sx={{ mt: 1 }}>
          <UiText
            message={
              /*i18n*/ "Your local settings are paused. Reapply them when you are ready."
            }
          />
          <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap" }}>
            <Button type="button" onClick={actions.reapply}>
              <UiText message={/*i18n*/ "Reapply local settings"} />
            </Button>
            <Button type="button" onClick={actions.discard}>
              <UiText message={/*i18n*/ "Discard paused settings"} />
            </Button>
          </Stack>
        </Alert>
      ) : null}
      <Stack direction="row" useFlexGap sx={{ mt: 1, flexWrap: "wrap" }}>
        <Button type="button" onClick={actions.check} disabled={view.checking}>
          <UiText
            message={
              view.checking
                ? /*i18n*/ "Checking temple defaults…"
                : /*i18n*/ "Check temple defaults"
            }
          />
        </Button>
        {view.status !== "detached" ? (
          <Button type="button" onClick={actions.detach}>
            <UiText message={/*i18n*/ "Use document defaults"} />
          </Button>
        ) : null}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        <UiText
          message={
            /*i18n*/ "Local settings start from the document defaults. They never change your temple's settings."
          }
        />
      </Typography>
    </Box>
  );
}

/** Selection remains local until explicit confirmation, including native keyboard navigation. */
function TemplePicker({
  choices,
  choose,
}: {
  choices: NonNullable<TempleContextControlsProps["choices"]>;
  choose(templeId: string): void;
}) {
  const { t } = useUiLanguage();
  const [selected, setSelected] = React.useState("");
  const valid = choices.some((choice) => choice.templeId === selected);
  return (
    <Stack spacing={1} sx={{ mt: 1, minWidth: 0 }}>
      <TextField
        select
        fullWidth
        label={t(/*i18n*/ "Choose a temple for this reading")}
        value={valid ? selected : ""}
        onChange={(event) => setSelected(event.target.value)}
        slotProps={{ select: { native: true } }}
      >
        <option value="" disabled>
          {t(/*i18n*/ "Choose a temple")}
        </option>
        {choices.map((choice) => (
          <option key={choice.templeId} value={choice.templeId}>
            {choice.name}
          </option>
        ))}
      </TextField>
      <Button
        disabled={!valid}
        onClick={() => {
          if (valid) choose(selected);
        }}
      >
        <UiText message={/*i18n*/ "Use this temple"} />
      </Button>
    </Stack>
  );
}
