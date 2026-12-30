import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import React from "react";
import { usePrivateDisplay } from "@/doc/privateDisplay";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { LOCALE_INFO } from "@/i18n/locales";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import CeremonyContextControls, {
  type CeremonyContextControlsProps,
} from "./CeremonyContextControls";
import DocContext from "./context";
import type { PrivateParticipantActions } from "./ritualParticipantActions";
import type {
  ParticipantPreset,
  RitualParticipantMemory,
} from "./ritualParticipantMemory";
import {
  createEnglishParticipantSettings,
  type EnglishParticipantSettings,
  parseEnglishParticipantSettings,
  participantPronounForms,
} from "./ritualParticipants";
import {
  materializeRitualReaderV2,
  type RitualReaderV2Output,
  readRitualReaderV2,
} from "./ritualReaderV2";
import { roleAssignmentLabel } from "./ritualRoles";
import { type RitualReaderProfileV2 } from "./semanticV2";
import TempleContextControls, {
  type TempleContextControlsProps,
} from "./TempleContextControls";
import { templeContextLayer } from "./templeContextLayers";

// Examples are English ritual-language data, independent of the interface locale.
const englishExample = (value: string, locale: string) =>
  locale === "en" ? value : `\u2066${value}\u2069`;
const fields = {
  subject: { message: /*i18n*/ "Subject ({example})", example: "they" },
  object: { message: /*i18n*/ "Object ({example})", example: "them" },
  possessiveDeterminer: {
    message: /*i18n*/ "Possessive determiner ({example})",
    example: "their",
  },
  possessivePronoun: {
    message: /*i18n*/ "Possessive pronoun ({example})",
    example: "theirs",
  },
  reflexive: { message: /*i18n*/ "Reflexive pronoun", example: "" },
} as const;
type Preset = ParticipantPreset;
function presetFor(settings: EnglishParticipantSettings): Preset {
  for (const preset of ["he", "she", "they"] as const) {
    const standard = createEnglishParticipantSettings({
      title: settings.title,
      preset,
    });
    if (
      participantPronounForms
        .filter((key) => key !== "reflexive")
        .every((key) => standard[key] === settings[key]) &&
      standard.verbAgreement === settings.verbAgreement
    )
      return preset;
  }
  return "custom";
}
type ParticipantProps = {
  role: string;
  memory?: RitualParticipantMemory;
  /** Original reading and authored defaults, independent of temporarily paused local values. */
  draftFingerprint?: string;
  name: string;
  settings: EnglishParticipantSettings;
  overridden: boolean;
  sharedSource?: "temple" | "ceremony";
  onApply(value: EnglishParticipantSettings): boolean | void;
  onReset(): boolean | void;
};
function ParticipantForm(props: ParticipantProps) {
  const summary = React.useRef<HTMLElement>(null);
  const fingerprint = JSON.stringify([
    props.settings.title,
    ...participantPronounForms.map((field) => props.settings[field]),
    props.settings.verbAgreement,
    props.overridden,
  ]);
  return (
    <Box
      component="details"
      sx={{ borderBottom: 1, borderColor: "divider", py: 1.5 }}
    >
      <Box
        component="summary"
        ref={summary}
        sx={{ cursor: "pointer", fontWeight: 600 }}
      >
        <UiRichText
          message={
            props.overridden
              ? /*i18n*/ "<participant>{name}</participant> · Local settings"
              : props.sharedSource === "ceremony"
                ? /*i18n*/ "<participant>{name}</participant> · Ceremony defaults"
                : props.sharedSource === "temple"
                  ? /*i18n*/ "<participant>{name}</participant> · Temple defaults"
                  : /*i18n*/ "<participant>{name}</participant> · Document defaults"
          }
          components={{ participant: <bdi /> }}
          values={{ name: props.name }}
        />
      </Box>
      <ParticipantFormDraft
        key={fingerprint}
        {...props}
        fingerprint={props.draftFingerprint ?? fingerprint}
        focusStable={() => summary.current?.focus()}
      />
    </Box>
  );
}
function ParticipantFormDraft({
  sharedSource,
  role,
  memory,
  fingerprint,
  name,
  settings,
  onApply,
  onReset,
  focusStable,
}: ParticipantProps & { fingerprint: string; focusStable(): void }) {
  const { t, locale } = useUiLanguage();
  const { denied } = usePrivateDisplay();
  const example = (value: string) => englishExample(value, locale);
  const restored = React.useMemo(
    () => memory?.readDraft(role, fingerprint),
    [memory, role, fingerprint],
  );
  const [draft, setDraft] = React.useState(() => ({
    ...(restored?.draft ?? settings),
  }));
  const [preset, setPreset] = React.useState<Preset>(
    () => restored?.preset ?? presetFor(settings),
  );
  const [error, setError] = React.useState(false);
  const remember = (next: EnglishParticipantSettings, nextPreset = preset) =>
    memory?.writeDraft(role, { fingerprint, draft: next, preset: nextPreset });
  const update = (field: keyof EnglishParticipantSettings, value: string) => {
    const next = { ...draft, [field]: value };
    remember(next);
    setDraft(next);
    setError(false);
  };
  const invalid = (field: keyof EnglishParticipantSettings) =>
    error &&
    !parseEnglishParticipantSettings({
      ...settings,
      [field]: draft[field].trim(),
    });
  if (denied) return null;
  return (
    <Box
      component="form"
      aria-label={t(/*i18n*/ "Reading settings for {name}", {
        name: locale === "en" ? name : `\u2068${name}\u2069`,
      })}
      sx={{ pt: 2, display: "grid", gap: 2 }}
      onSubmit={(event) => {
        event.preventDefault();
        const checked = parseEnglishParticipantSettings(
          Object.fromEntries(
            Object.entries(draft).map(([key, value]) => [key, value.trim()]),
          ),
        );
        if (!checked) {
          setError(true);
          return;
        }
        if (onApply(checked) === false) return;
        // A semantically unchanged Apply does not remount this form, so
        // reflect trimmed input and recognized presets here as well.
        setDraft({ ...checked });
        setPreset(presetFor(checked));
        setError(false);
        focusStable();
      }}
    >
      <TextField
        label={t(/*i18n*/ "Form of address")}
        error={invalid("title")}
        value={draft.title}
        onChange={(event) => update("title", event.target.value)}
        slotProps={{ htmlInput: { maxLength: 256, lang: "en", dir: "auto" } }}
        size="small"
      />
      <TextField
        select
        label={t(/*i18n*/ "Pronouns")}
        value={preset}
        size="small"
        slotProps={{ select: { native: true } }}
        onChange={(event) => {
          const next = event.target.value as Preset;
          setPreset(next);
          setError(false);
          const nextDraft =
            next === "custom"
              ? draft
              : {
                  ...createEnglishParticipantSettings({
                    title: settings.title,
                    preset: next,
                  }),
                  title: draft.title,
                };
          remember(nextDraft, next);
          setDraft(nextDraft);
        }}
      >
        <option value="he">{example("he / him")}</option>
        <option value="she">{example("she / her")}</option>
        <option value="they">{example("they / them")}</option>
        <option value="custom">{t(/*i18n*/ "Custom forms")}</option>
      </TextField>
      {(preset === "custom"
        ? participantPronounForms
        : (["reflexive"] as const)
      ).map((field) => (
        <TextField
          key={field}
          label={t(fields[field].message, {
            example: example(fields[field].example),
          })}
          error={invalid(field)}
          helperText={
            field === "reflexive" && preset === "they"
              ? t(/*i18n*/ "Choose {singularReflexive} or {pluralReflexive}.", {
                  singularReflexive: example("themself"),
                  pluralReflexive: example("themselves"),
                })
              : undefined
          }
          value={draft[field]}
          onChange={(event) => update(field, event.target.value)}
          size="small"
          slotProps={{ htmlInput: { maxLength: 256, lang: "en", dir: "auto" } }}
        />
      ))}
      {preset === "custom" ? (
        <TextField
          select
          label={t(/*i18n*/ "Verb agreement")}
          error={invalid("verbAgreement")}
          value={draft.verbAgreement}
          size="small"
          slotProps={{ select: { native: true } }}
          onChange={(event) => update("verbAgreement", event.target.value)}
        >
          <option value="singular-verb">
            {t(/*i18n*/ "Singular verbs ({examples})", {
              examples: example("is / has"),
            })}
          </option>
          <option value="plural-verb">
            {t(/*i18n*/ "Plural verbs ({examples})", {
              examples: example("are / have"),
            })}
          </option>
        </TextField>
      ) : null}
      {error ? (
        <Alert severity="error">
          <UiText
            message={
              preset === "custom"
                ? /*i18n*/ "Complete the highlighted form of address, pronoun forms or verb agreement. Use visible plain text of at most {maxCharacters} characters."
                : /*i18n*/ "Complete the highlighted form of address or reflexive pronoun. Use visible plain text of at most {maxCharacters} characters."
            }
            values={{ maxCharacters: 256 }}
          />
        </Alert>
      ) : null}
      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
        <Button type="submit" variant="contained">
          <UiText message={/*i18n*/ "Apply to this reading"} />
        </Button>
        <Button
          type="button"
          onClick={() => {
            if (onReset() === false) return;
            setDraft({ ...settings });
            setPreset(presetFor(settings));
            setError(false);
            focusStable();
          }}
        >
          <UiText
            message={
              sharedSource === "ceremony"
                ? /*i18n*/ "Use ceremony defaults"
                : sharedSource === "temple"
                  ? /*i18n*/ "Use temple defaults"
                  : /*i18n*/ "Use document defaults"
            }
          />
        </Button>
      </Stack>
    </Box>
  );
}

/** Internal client composition; callbacks never cross a Server Component boundary. */
export interface RitualParticipantOutputSessionV2Props {
  /** Compiled raw output, revalidated here; the caller owns authorization/integrity. */
  contentJson: string;
  /** Replace for account, ritual or external artifact loads, not UI locale changes. */
  generation: string;
  /** Optional view-local controller; never a serialized public entry prop. */
  memory?: RitualParticipantMemory;
  /** Exact stable channel for the displayed private view, passed by reference; absent for public/editor readings. */
  privateActions?: PrivateParticipantActions;
  /** Private client context only; the anonymous public adapter never supplies it. */
  templeContext?: TempleContextControlsProps;
  /** Transient ceremony metadata and exact-source actions; never supplied by the anonymous adapter. */
  ceremonyContext?: CeremonyContextControlsProps;
  /** Called in place with a fresh owned tree, never used as a component type. */
  renderBody(document: RitualReaderV2Output["document"]): React.ReactNode;
  /** Optional app-shell placement; internal callback, never a serialized server prop. */
  renderLayout?(
    document: RitualReaderV2Output["document"],
    controls: React.ReactNode,
  ): React.ReactNode;
}

/** Parse in this runtime; materialize one fresh tree for the caller's reading view. */
export function RitualParticipantOutputSessionV2({
  contentJson,
  generation,
  renderBody,
  renderLayout,
  memory,
  privateActions,
  templeContext,
  ceremonyContext,
}: RitualParticipantOutputSessionV2Props) {
  const profile = React.useMemo(
    () => readRitualReaderV2(contentJson),
    [contentJson],
  );
  const Session = memory ? ReadingSession : LocalReadingSession;
  return profile ? (
    <Session
      key={
        memory
          ? generation
          : `${generation}:${templeContext?.view.baselineKey ?? "none"}:${templeContext?.view.localRevision ?? 0}`
      }
      profile={profile}
      generation={generation}
      renderBody={renderBody}
      renderLayout={renderLayout}
      memory={memory}
      privateActions={privateActions}
      templeContext={templeContext}
      ceremonyContext={ceremonyContext}
    />
  ) : (
    <ReaderUnavailable />
  );
}
function ReaderUnavailable() {
  return (
    <Alert severity="error">
      <UiText
        message={
          /*i18n*/ "This reading is unavailable. Check the document or open it again."
        }
      />
    </Alert>
  );
}
/** Contain reading failures while retaining the surrounding reader/editor owner. */
export class ReaderBoundary extends React.Component<
  {
    resetFor: unknown;
    children: React.ReactNode;
    onDefaults?(): boolean | void;
    /** A nonsemantic success wrapper lets the app grid place its child panels. */
    gridChildren?: boolean;
  },
  { resetFor: unknown; failed: boolean }
> {
  state = { resetFor: this.props.resetFor, failed: false };
  private root = React.createRef<HTMLDivElement>();
  static getDerivedStateFromProps(
    props: { resetFor: unknown },
    state: { resetFor: unknown },
  ) {
    return props.resetFor === state.resetFor
      ? null
      : { resetFor: props.resetFor, failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  /** Focus the newly mounted controls after recovery or an explicit baseline change. */
  focusControls() {
    this.root.current
      ?.querySelector<HTMLElement>("[data-reader-recovery-focus]")
      ?.focus();
  }
  /** Preserve focus only when a replaced controls subtree actually owned it. */
  containsFocus() {
    return this.root.current?.contains(document.activeElement) ?? false;
  }
  render() {
    return (
      <div
        ref={this.root}
        tabIndex={
          this.state.failed || !this.props.gridChildren ? -1 : undefined
        }
        data-reader-grid-boundary={this.props.gridChildren ? "" : undefined}
        style={
          this.props.gridChildren && !this.state.failed
            ? { display: "contents" }
            : undefined
        }
      >
        {this.state.failed ? (
          <>
            <ReaderUnavailable />
            <Button
              type="button"
              sx={{ "@media (pointer: coarse)": { minHeight: 44 } }}
              onClick={() => {
                // The failed subtree was unmounted. Retry starts with document defaults;
                // focus a stable container before removing the recovery button.
                if (this.props.onDefaults?.() === false) return;
                this.root.current?.focus();
                this.setState({ failed: false }, () => {
                  if (this.props.gridChildren)
                    this.root.current
                      ?.querySelector<HTMLElement>(
                        "[data-reader-recovery-focus]",
                      )
                      ?.focus();
                });
              }}
            >
              <UiText message={/*i18n*/ "Try again with document defaults"} />
            </Button>
          </>
        ) : (
          this.props.children
        )}
      </div>
    );
  }
}
// The same participant controls serve the sidebar and phone reading column.
const participantControlsSx = {
  "@media (pointer: coarse)": {
    "& button": { minHeight: 44 },
    "& details > summary": { minHeight: 44, py: 1.25, boxSizing: "border-box" },
    "& .MuiInputBase-root": { minHeight: 44 },
    "& select": { minHeight: 44, boxSizing: "border-box" },
  },
} as const;
function hasParticipantValues(value: unknown): boolean {
  return (
    value !== null && typeof value === "object" && Object.keys(value).length > 0
  );
}
function ReadingSession({
  profile,
  generation,
  renderBody,
  renderLayout,
  memory,
  privateActions,
  templeContext,
  ceremonyContext,
}: {
  profile: RitualReaderProfileV2;
  generation: string;
  renderBody: RitualParticipantOutputSessionV2Props["renderBody"];
  renderLayout?: RitualParticipantOutputSessionV2Props["renderLayout"];
  memory?: RitualParticipantMemory;
  privateActions?: PrivateParticipantActions;
  templeContext?: TempleContextControlsProps;
  /** Transient ceremony metadata and exact-source actions; never supplied by the anonymous adapter. */
  ceremonyContext?: CeremonyContextControlsProps;
}) {
  const { t, locale } = useUiLanguage();
  const headingId = React.useId();
  // Capture at the actual composer, including its own Apply/Reset and locale renders.
  const presentation = memory?.readingPresentation();
  const snapshot = presentation?.reading;
  const [local, setLocal] = React.useState<
    Record<string, EnglishParticipantSettings>
  >({});
  const [, repaint] = React.useReducer((value: number) => value + 1, 0);
  const [reset, setReset] = React.useState(0);
  const heading = React.useRef<HTMLHeadingElement>(null);
  const context = React.useContext(DocContext);
  const controlsRoot = React.useRef<HTMLElement>(null);
  const currentTempleContext =
    templeContext && (!presentation || presentation.temple?.enabled)
      ? { ...templeContext, view: presentation?.temple ?? templeContext.view }
      : undefined;
  const currentCeremonyContext =
    ceremonyContext && presentation?.ceremony && ceremonyContext.isCurrent()
      ? ceremonyContext
      : undefined;
  // The private map is the sole applied-values source. Public/editor state still prunes removed roles.
  const applied = snapshot?.local ?? local;
  const stale = Object.keys(applied).some(
    (role) => !Object.hasOwn(profile.participantFallbacks, role),
  );
  const effectiveLocal = stale
    ? Object.fromEntries(
        Object.entries(applied).filter(([role]) =>
          Object.hasOwn(profile.participantFallbacks, role),
        ),
      )
    : applied;
  // Prune state, rather than only filtering this render, so removed roles cannot
  // resurrect old settings if a later edit declares the role again.
  if (stale && !snapshot) setLocal(effectiveLocal);
  // Legacy Render may mutate its document; materialize a fresh owned copy.
  // Unexpected failures reach ReaderBoundary, which also offers a fresh retry.
  const source = snapshot?.source ?? "temple";
  const shared = snapshot
    ? (snapshot.layers[source] ?? {})
    : templeContextLayer(templeContext?.view.roles ?? null);
  const sharedValues = Object.values(shared).some(hasParticipantValues);
  const identity = snapshot
    ? JSON.stringify([
        snapshot.source,
        snapshot.baselineKey,
        snapshot.contextRevision,
        snapshot.localRevision,
      ])
    : null;
  const focusKey = JSON.stringify([
    identity ??
      `${templeContext?.view.baselineKey ?? "none"}:${templeContext?.view.localRevision ?? 0}`,
    currentTempleContext?.view.status ?? "none",
    currentTempleContext ? currentTempleContext.choices !== null : "none",
    snapshot?.status ?? "none",
    Boolean(presentation?.ceremony?.selected),
    currentCeremonyContext?.chooser?.status ?? "none",
    currentCeremonyContext?.chooser?.rows.length ?? 0,
    currentCeremonyContext?.chooser?.hasMore ?? false,
  ]);
  const previousFocus = React.useRef<string | null>(null);
  const restoreFocus =
    previousFocus.current !== null &&
    previousFocus.current !== focusKey &&
    controlsRoot.current?.contains(document.activeElement);
  React.useLayoutEffect(() => {
    previousFocus.current = focusKey;
    if (
      restoreFocus &&
      (!document.activeElement || document.activeElement === document.body)
    )
      heading.current?.focus();
  }, [focusKey, restoreFocus]);
  const output = materializeRitualReaderV2(
    profile,
    snapshot
      ? { ...snapshot.layers, local: effectiveLocal }
      : { temple: shared, local: effectiveLocal },
  );
  const limited = output.diagnostics.some(
    (issue) => issue.code === "output-limit",
  );
  // A withheld commit is still gated even though its new output is within
  // bounds. Only an actual body commit clears this history, never a refusal.
  const bodyGated = React.useRef(limited);
  const [approved, setApproved] =
    React.useState<PrivateParticipantActions | null>(null);
  const withhold =
    !limited &&
    privateActions !== undefined &&
    bodyGated.current &&
    approved !== privateActions;
  const bodyShown = !limited && !withhold;
  const wasBodyShown = React.useRef(bodyShown);
  React.useLayoutEffect(() => {
    if (withhold) {
      // No body/layout callback has run yet. A refusal need not hide the
      // parent, so retain the gate and wait for a genuine subsequent render.
      if (privateActions?.verify()) setApproved(privateActions);
      return;
    }
    if (limited) {
      bodyGated.current = true;
      if (approved !== null) setApproved(null);
    } else if (bodyShown) bodyGated.current = false;
    // Focus the final arrangement, not the temporary withheld heading.
    if (
      wasBodyShown.current !== bodyShown &&
      renderLayout &&
      (!document.activeElement || document.activeElement === document.body)
    )
      heading.current?.focus();
    wasBodyShown.current = bodyShown;
  });
  const controls = (
    <>
      <Box
        component="section"
        aria-labelledby={headingId}
        ref={controlsRoot}
        sx={participantControlsSx}
      >
        <Typography
          id={headingId}
          component="h2"
          variant="h6"
          tabIndex={-1}
          ref={heading}
          data-reader-recovery-focus=""
        >
          <UiText message={/*i18n*/ "Participants in this reading"} />
        </Typography>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          <UiText
            message={
              /*i18n*/ "Settings apply only to this reading. Titles and pronouns are independent."
            }
          />
        </Typography>
        {currentTempleContext ? (
          <TempleContextControls
            key={identity ?? undefined}
            {...currentTempleContext}
          />
        ) : null}
        {currentCeremonyContext && snapshot && presentation?.ceremony ? (
          <CeremonyContextControls
            {...currentCeremonyContext}
            reading={snapshot}
            ceremony={presentation.ceremony}
          />
        ) : snapshot?.source === "ceremony" ? (
          <>
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 1 }}>
              <UiText
                message={
                  sharedValues
                    ? /*i18n*/ "Ceremony defaults apply where you have not set your own."
                    : snapshot.layers.ceremony !== undefined
                      ? /*i18n*/ "This ceremony sets no participant defaults. Document defaults apply where you have not set your own."
                      : /*i18n*/ "Ceremony defaults are not available. Document defaults apply where you have not set your own."
                }
              />
            </Typography>
            {snapshot.suspendedCount ? (
              <Alert severity="info" sx={{ mt: 1 }}>
                <UiText
                  message={/*i18n*/ "Some of your settings are paused."}
                />
              </Alert>
            ) : null}
          </>
        ) : null}
        {Object.entries(profile.participantFallbacks).map(
          ([role, fallback]) => {
            const settings = Object.hasOwn(effectiveLocal, role)
              ? effectiveLocal[role]
              : fallback;
            return (
              <ParticipantForm
                key={
                  identity === null
                    ? `${role}:${reset}`
                    : `${role}:${identity}:${reset}`
                }
                role={role}
                memory={memory}
                draftFingerprint={
                  memory
                    ? JSON.stringify([
                        generation,
                        role,
                        fallback.title,
                        ...participantPronounForms.map(
                          (field) => fallback[field],
                        ),
                        fallback.verbAgreement,
                      ])
                    : undefined
                }
                sharedSource={
                  Object.hasOwn(shared, role) &&
                  hasParticipantValues(shared[role])
                    ? source
                    : undefined
                }
                name={roleAssignmentLabel(role, context?.roles ?? {})}
                settings={settings}
                overridden={Object.hasOwn(effectiveLocal, role)}
                onApply={(value) => {
                  if (privateActions) {
                    if (!privateActions.apply(role, value)) return false;
                    repaint();
                  } else if (memory) {
                    memory.apply(role, value);
                    repaint();
                  } else setLocal({ ...effectiveLocal, [role]: value });
                }}
                onReset={() => {
                  if (privateActions) {
                    if (!privateActions.resetRole(role)) return false;
                    repaint();
                  } else if (memory) {
                    memory.reset(role);
                    repaint();
                  } else
                    setLocal(
                      Object.fromEntries(
                        Object.entries(effectiveLocal).filter(
                          ([key]) => key !== role,
                        ),
                      ),
                    );
                }}
              />
            );
          },
        )}
      </Box>
      {output.diagnostics.length ? (
        <Alert
          severity={limited ? "error" : "warning"}
          sx={participantControlsSx}
        >
          <UiText
            message={
              limited
                ? Object.keys(effectiveLocal).length
                  ? /*i18n*/ "This reading is too large to display. Try shorter participant settings or document defaults."
                  : sharedValues
                    ? source === "ceremony"
                      ? /*i18n*/ "This reading is too large to display with its ceremony defaults. Try document defaults."
                      : /*i18n*/ "This reading is too large to display with its temple defaults. Try document defaults."
                    : /*i18n*/ "This reading is too large to display with its document defaults."
                : /*i18n*/ "Some content uses its authored fallback. Review it before reading."
            }
          />
          {Object.keys(effectiveLocal).length || sharedValues ? (
            <Button
              type="button"
              onClick={() => {
                if (privateActions) {
                  if (!privateActions.resetAll()) return;
                } else if (templeContext) templeContext.actions.resetAll();
                else memory?.resetToDocumentDefaults();
                if (!memory) setLocal({});
                setReset((previous) => previous + 1);
                // The reset removes this button and remounts disclosures;
                // keep keyboard focus on their stable heading.
                heading.current?.focus();
              }}
            >
              <UiText
                message={
                  source === "ceremony"
                    ? /*i18n*/ "Use document defaults for this ceremony reading"
                    : /*i18n*/ "Use document defaults for all participants"
                }
              />
            </Button>
          ) : null}
        </Alert>
      ) : null}
    </>
  );
  if (bodyShown && renderLayout)
    return renderLayout(
      output.document,
      <Stack lang={locale} dir={LOCALE_INFO[locale].direction} sx={{ gap: 3 }}>
        {controls}
      </Stack>,
    );
  return (
    <Stack lang={locale} dir={LOCALE_INFO[locale].direction} sx={{ gap: 3 }}>
      {controls}
      {bodyShown ? (
        <Box component="section" aria-label={t(/*i18n*/ "Ritual reading")}>
          {renderBody(output.document)}
        </Box>
      ) : null}
    </Stack>
  );
}

// No-memory public/editor readers retain the existing shallow-prop memoization.
const LocalReadingSession = React.memo(ReadingSession);
