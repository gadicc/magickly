"use client";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  Typography,
} from "@mui/material";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  readCeremonyEraseReply,
  readCeremonyPrivacyReply,
  readCeremonyWithdrawReply,
} from "@/temples/ceremonyAdminClient";
import type {
  CeremonyPrivacyMetadataResult,
  CeremonyRevisionMetadata,
} from "@/temples/ceremonyAdminMetadata";
import type {
  OpenCeremonyHead,
  WithdrawCeremony,
} from "@/temples/ceremonyCommands";
import {
  clearCeremonyLabelAction,
  eraseCeremonyEntryAction,
  readCeremonyPrivacyAction,
  withdrawCeremonyRevisionAction,
} from "./ceremonyAdminActions";
import {
  ceremonyAccessLost,
  ceremonyDate,
  ceremonyTouchTargets,
} from "./ceremonyPresentation";

const serverActions = {
  read: readCeremonyPrivacyAction,
  clear: clearCeremonyLabelAction,
  erase: eraseCeremonyEntryAction,
  withdraw: withdrawCeremonyRevisionAction,
};
interface Props {
  readonly scope: Omit<OpenCeremonyHead, "afterRevision"> & {
    readonly templeId: string;
  };
  readonly initial: unknown;
  readonly actions?: typeof serverActions;
}
type View = Extract<CeremonyPrivacyMetadataResult, { ok: true }>;
type Target =
  | { readonly kind: "label"; readonly headVersion: number }
  | {
      readonly kind: "entry";
      readonly entryId: string;
      readonly headVersion: number;
    }
  | { readonly kind: "revision"; readonly request: WithdrawCeremony };
/** Privacy metadata and current-state actions remain available without ritual read access. */
export function CeremonyPrivacyPanel(props: Props) {
  return (
    <PrivacyPanel
      key={`${props.scope.expectedActorId}:${props.scope.templeId}:${props.scope.ceremonyId}`}
      {...props}
    />
  );
}
function PrivacyPanel({ scope, initial, actions = serverActions }: Props) {
  const { t, locale } = useUiLanguage(),
    session = useSession(),
    dialogId = useId();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const parsed = readCeremonyPrivacyReply(initial, {
    ...scope,
    afterRevision: 0,
  });
  const [view, setView] = useState<View | null>(parsed?.ok ? parsed : null),
    viewRef = useRef(view);
  const floor = useRef(view?.snapshot.headVersion ?? 1),
    highest = useRef(view?.revisions.at(-1)?.revision ?? 0);
  const [confirm, setConfirm] = useState<Target | null>(null),
    [uncertain, setUncertain] = useState<Target | null>(null),
    uncertainRef = useRef<Target | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false),
    [stale, setStale] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(
      parsed?.ok ? null : (parsed?.code ?? "UNAVAILABLE"),
    ),
    [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    busyRef = useRef(false),
    epoch = useRef(0),
    [, startTransition] = useTransition();
  const alert = useRef<HTMLDivElement>(null);
  function remember(target: Target | null) {
    uncertainRef.current = target;
    setUncertain(target);
  }
  function adopt(next: View) {
    viewRef.current = next;
    setView(next);
    floor.current = Math.max(floor.current, next.snapshot.headVersion);
    highest.current = next.revisions.at(-1)?.revision ?? 0;
    setStale(false);
  }
  function refuse(code: string) {
    if (ceremonyAccessLost(code)) {
      if (uncertainRef.current) setNotice("changed");
      remember(null);
      viewRef.current = null;
      setView(null);
      setConfirm(null);
    }
    setFeedback(code);
  }
  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    setConfirm(null);
    if (session.isPending && uncertainRef.current) {
      setNeedsRefresh(true);
      setFeedback("UNKNOWN");
    }
    if (!session.isPending && session.data?.user.id !== scope.expectedActorId) {
      if (uncertainRef.current) setNotice("changed");
      uncertainRef.current = null;
      setUncertain(null);
      viewRef.current = null;
      setView(null);
      setFeedback("ACCOUNT_CHANGED");
      setNeedsRefresh(true);
    }
    return () => {
      epoch.current++;
    };
  }, [scope.expectedActorId, session.isPending, session.data?.user.id]);
  useEffect(() => {
    if (feedback) alert.current?.focus();
  }, [feedback]);
  useEffect(() => {
    if (!uncertain) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uncertain]);
  async function page(
    afterRevision: number,
    generation: number,
  ): Promise<View | null> {
    const request = { ...scope, afterRevision };
    const result = readCeremonyPrivacyReply(
      await actions.read({
        version: 1,
        expectedActorId: scope.expectedActorId,
        ceremonyId: scope.ceremonyId,
        afterRevision,
      }),
      request,
      floor.current,
    );
    if (generation !== epoch.current) return null;
    if (!result || !result.ok) {
      refuse(result?.code ?? "UNAVAILABLE");
      return null;
    }
    if (
      viewRef.current &&
      result.snapshot.ritualId !== viewRef.current.snapshot.ritualId
    ) {
      setFeedback("UNAVAILABLE");
      return null;
    }
    return result;
  }
  /** Reload every previously displayed page before asking for a fresh erasure confirmation. */
  async function refresh(generation: number): Promise<boolean> {
    const through = highest.current;
    let next = await page(0, generation);
    if (!next) return false;
    let revisions: readonly CeremonyRevisionMetadata[] = next.revisions;
    while ((revisions.at(-1)?.revision ?? 0) < through) {
      if (!next.revisions.length || next.revisions.length < 100) {
        setFeedback("UNAVAILABLE");
        return false;
      }
      next = await page(revisions.at(-1)!.revision, generation);
      if (!next || !next.revisions.length) return false;
      revisions = [...revisions, ...next.revisions];
    }
    if (generation !== epoch.current) return false;
    const loaded = { ...next, revisions };
    adopt(loaded);
    setFeedback(null);
    setNeedsRefresh(false);
    const pending = uncertainRef.current;
    if (pending?.kind === "label" && loaded.snapshot.label === null) {
      remember(null);
      setNotice("label-current");
    }
    // Entry absence is not global evidence: unrequested versions may still be linked.
    // Preserve its exact opaque ID and require a new human confirmation, even if absent.
    return true;
  }
  async function load(more: boolean) {
    if (
      !permitted ||
      busyRef.current ||
      (more && (!viewRef.current || needsRefresh))
    )
      return;
    busyRef.current = true;
    setBusy(true);
    const generation = epoch.current;
    try {
      if (!more) {
        if (!(await refresh(generation)) && generation === epoch.current)
          setStale(true);
        return;
      }
      const current = viewRef.current!,
        next = await page(highest.current, generation);
      if (!next || generation !== epoch.current) {
        if (generation === epoch.current) setStale(true);
        return;
      }
      const rows = new Map(current.revisions.map((row) => [row.revision, row]));
      for (const row of next.revisions) rows.set(row.revision, row);
      adopt({
        ...next,
        revisions: [...rows.values()].sort((a, b) => a.revision - b.revision),
      });
      setFeedback(null);
    } catch {
      if (generation === epoch.current) {
        setStale(true);
        setFeedback("UNAVAILABLE");
      }
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  async function mutate(target: Target) {
    setConfirm(null);
    if (
      !permitted ||
      busyRef.current ||
      needsRefresh ||
      !viewRef.current ||
      stale
    )
      return;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    setNotice(null);
    const previouslyUncertain = uncertainRef.current !== null;
    remember(target);
    const generation = epoch.current;
    let acknowledged = false;
    try {
      let result;
      try {
        const account = {
          version: 1,
          expectedActorId: scope.expectedActorId,
          ceremonyId: scope.ceremonyId,
        };
        result =
          target.kind === "revision"
            ? readCeremonyWithdrawReply(
                await actions.withdraw(target.request),
                target.request,
              )
            : readCeremonyEraseReply(
                await (target.kind === "label"
                  ? actions.clear(account)
                  : actions.erase({ ...account, entryId: target.entryId })),
                scope.ceremonyId,
                target.headVersion,
                target.kind === "entry" ? target.entryId : undefined,
              );
      } catch {
        result = null;
      }
      if (generation !== epoch.current) return;
      if (!result || (!result.ok && result.code === "UNAVAILABLE")) {
        setNeedsRefresh(target.kind !== "revision");
        setStale(target.kind !== "revision");
        setFeedback("UNKNOWN");
        return;
      }
      if (!result.ok) {
        refuse(result.code);
        if (
          !previouslyUncertain ||
          target.kind === "revision" ||
          ceremonyAccessLost(result.code)
        )
          remember(null);
        setNeedsRefresh(true);
        setStale(true);
        return;
      }
      if ("headVersion" in result)
        floor.current = Math.max(floor.current, result.headVersion);
      acknowledged = true;
      remember(null);
      setNotice(target.kind);
      setNeedsRefresh(true);
      if (!(await refresh(generation)) && generation === epoch.current)
        setStale(true);
    } catch {
      if (generation === epoch.current) {
        setNeedsRefresh(acknowledged || target.kind !== "revision");
        setStale(true);
        setFeedback(acknowledged ? "UNAVAILABLE" : "UNKNOWN");
      }
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  const entries = useMemo(() => {
    const found = new Map<string, Set<string>>();
    for (const row of view?.snapshot.enteredDraftEntries ?? []) {
      found.set(
        row.entryId,
        new Set(
          row.roles.map((r) => r.rolePreview + (r.roleTruncated ? "…" : "")),
        ),
      );
    }
    for (const revision of view?.revisions ?? [])
      for (const row of revision.enteredCopies) {
        let roles = found.get(row.entryId);
        if (!roles) {
          roles = new Set();
          found.set(row.entryId, roles);
        }
        roles.add(row.rolePreview + (row.roleTruncated ? "…" : ""));
      }
    return [...found].map(([entryId, roles]) => ({
      entryId,
      roles: [...roles],
    }));
  }, [view]);
  const disabled =
    !permitted || busy || needsRefresh || stale || uncertain !== null;
  const confirmationBody =
    confirm?.kind === "label"
      ? t(
          /*i18n*/ "This removes only this ceremony’s label. Published versions never contain the label.",
        )
      : confirm?.kind === "entry"
        ? t(
            /*i18n*/ "This erases this entry’s wording from the draft, returns its roles to the document’s fallbacks, and permanently withdraws every whole published version linked to it, including versions not loaded here. Other participants’ wording in those versions becomes unavailable too. This entry is separate from saved-settings permission.",
          )
        : t(
            /*i18n*/ "This permanently makes this published version unavailable. Its date and identifiers remain as a withdrawn record.",
          );
  return (
    <Box sx={{ ...ceremonyTouchTargets, maxWidth: "32rem", minInlineSize: 0 }}>
      {notice && (
        <Alert
          role="status"
          severity={notice === "changed" ? "warning" : "success"}
          sx={{ my: 2 }}
        >
          {notice === "changed"
            ? t(
                /*i18n*/ "Your account or access changed. A pending privacy action may already have completed.",
              )
            : notice === "label-current"
              ? t(/*i18n*/ "The ceremony currently has no label.")
              : notice === "label"
                ? t(/*i18n*/ "Label clearing acknowledged.")
                : notice === "entry"
                  ? t(
                      /*i18n*/ "Entry erasure acknowledged, including all linked published versions.",
                    )
                  : t(/*i18n*/ "Published version withdrawal acknowledged.")}
        </Alert>
      )}
      {feedback && (
        <Alert
          role="alert"
          severity="warning"
          tabIndex={-1}
          ref={alert}
          sx={{ my: 2 }}
        >
          {ceremonyAccessLost(feedback)
            ? t(
                /*i18n*/ "This ceremony was not found, or your account cannot manage it.",
              )
            : feedback === "UNKNOWN"
              ? t(
                  /*i18n*/ "The privacy action could not be confirmed. Refresh all previously loaded metadata before confirming an erasure again. An exact published-version withdrawal can be retried.",
                )
              : t(
                  /*i18n*/ "Ceremony privacy metadata is unavailable. Previously loaded details may be out of date; refresh before making changes.",
                )}
        </Alert>
      )}
      {!permitted && (
        <Typography sx={{ my: 2 }}>
          {session.isPending
            ? t(/*i18n*/ "Checking your membership account…")
            : t(
                /*i18n*/ "Sign in with the same account to administer this temple.",
              )}
        </Typography>
      )}
      {view && permitted && (
        <>
          <Typography sx={{ my: 2, overflowWrap: "anywhere" }}>
            <bdi>
              {view.snapshot.label ?? t(/*i18n*/ "Unlabelled ceremony")}
            </bdi>
          </Typography>
          <Typography sx={{ my: 2, overflowWrap: "anywhere" }}>
            <bdi>{view.title ?? t(/*i18n*/ "Ritual title unavailable")}</bdi>
          </Typography>
          <Typography>
            <bdi>
              {ceremonyDate(
                view.snapshot.performanceInstantMs,
                view.snapshot.timeZone,
                locale,
              )}
            </bdi>
          </Typography>
          {view.snapshot.label !== null && (
            <Button
              color="error"
              disabled={disabled}
              onClick={() =>
                setConfirm({
                  kind: "label",
                  headVersion: view.snapshot.headVersion,
                })
              }
            >
              {t(/*i18n*/ "Clear ceremony label")}
            </Button>
          )}
          <Typography sx={{ my: 2 }}>
            {t(
              /*i18n*/ "These controls show entry IDs and shortened role previews, never the entered title or pronouns. Erasing an entry affects all linked versions, including those not loaded here. Saved or printed copies may remain.",
            )}
          </Typography>
          {view.snapshot.unmanagedDraftChoices && (
            <Alert severity="warning" sx={{ my: 2 }}>
              {t(
                /*i18n*/ "Some draft choices cannot be shown. Label clearing, version withdrawal and erasure of listed entries remain available.",
              )}
            </Alert>
          )}
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            {t(/*i18n*/ "Entered wording")}
          </Typography>
          {!entries.length && (
            <Typography sx={{ my: 2 }}>
              {t(
                /*i18n*/ "No entered entries are shown in the loaded metadata. This does not confirm that all historical copies have been erased.",
              )}
            </Typography>
          )}
          <List disablePadding>
            {entries.map((entry) => (
              <ListItem
                key={entry.entryId}
                disableGutters
                sx={{ display: "block", my: 2 }}
              >
                <Typography sx={{ overflowWrap: "anywhere" }}>
                  <bdi dir="ltr">{entry.entryId}</bdi>
                </Typography>
                <Typography sx={{ overflowWrap: "anywhere" }}>
                  <bdi lang="en" dir="ltr">
                    {entry.roles.join(", ")}
                  </bdi>
                </Typography>
                <Button
                  color="error"
                  disabled={disabled}
                  onClick={() =>
                    setConfirm({
                      kind: "entry",
                      entryId: entry.entryId,
                      headVersion: view.snapshot.headVersion,
                    })
                  }
                >
                  {t(/*i18n*/ "Erase entered entry")}
                </Button>
              </ListItem>
            ))}
          </List>
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            {t(/*i18n*/ "Published versions")}
          </Typography>
          <List disablePadding>
            {view.revisions.map((row) => (
              <ListItem
                key={row.revision}
                disableGutters
                sx={{ display: "block", my: 2 }}
              >
                <Typography>
                  {t(/*i18n*/ "Version {revision}", { revision: row.revision })}
                </Typography>
                <Typography>
                  <bdi>
                    {ceremonyDate(
                      row.performanceInstantMs,
                      row.timeZone,
                      locale,
                    )}
                  </bdi>
                </Typography>
                {row.withdrawn ? (
                  <Typography>{t(/*i18n*/ "Withdrawn version")}</Typography>
                ) : (
                  <Button
                    color="error"
                    disabled={disabled}
                    onClick={() =>
                      setConfirm({
                        kind: "revision",
                        request: {
                          version: 1,
                          expectedActorId: scope.expectedActorId,
                          pin: {
                            templeId: scope.templeId,
                            ceremonyId: scope.ceremonyId,
                            ritualId: view.snapshot.ritualId,
                            revision: row.revision,
                            contentSha256: row.contentSha256,
                            locale: "en",
                          },
                          payloadSha256: row.payloadSha256,
                        },
                      })
                    }
                  >
                    {t(/*i18n*/ "Withdraw published version")}
                  </Button>
                )}
              </ListItem>
            ))}
          </List>
          {highest.current < view.snapshot.latestRevision && (
            <Button
              disabled={
                !permitted ||
                busy ||
                needsRefresh ||
                stale ||
                uncertain !== null
              }
              onClick={() => startTransition(() => load(true))}
            >
              {t(/*i18n*/ "Load more published versions")}
            </Button>
          )}
        </>
      )}
      {permitted && uncertain && !needsRefresh && !stale && view && (
        <Alert severity="warning" sx={{ my: 2 }}>
          <Typography>
            {uncertain.kind === "entry"
              ? t(
                  /*i18n*/ "Erasure is still unconfirmed. Absence from loaded pages does not prove erasure from every version. Confirm again to erase any remaining copies of this exact entry.",
                )
              : uncertain.kind === "label"
                ? t(
                    /*i18n*/ "Label clearing is still unconfirmed. Confirm again using the refreshed label.",
                  )
                : t(
                    /*i18n*/ "This exact published-version withdrawal is still unconfirmed.",
                  )}
          </Typography>
          {uncertain.kind === "entry" && (
            <Typography sx={{ overflowWrap: "anywhere" }}>
              <bdi dir="ltr">{uncertain.entryId}</bdi>
            </Typography>
          )}
          <Button
            disabled={busy}
            onClick={() =>
              uncertain.kind === "revision"
                ? startTransition(() => mutate(uncertain))
                : setConfirm({
                    ...uncertain,
                    headVersion: view.snapshot.headVersion,
                  })
            }
          >
            {uncertain.kind === "revision"
              ? t(/*i18n*/ "Retry exact version withdrawal")
              : uncertain.kind === "label"
                ? t(/*i18n*/ "Confirm label clearing again")
                : t(/*i18n*/ "Confirm erasure again")}
          </Button>
        </Alert>
      )}
      <Button
        disabled={!permitted || busy}
        onClick={() => startTransition(() => load(false))}
        sx={{ my: 2 }}
      >
        {t(/*i18n*/ "Refresh ceremony privacy")}
      </Button>
      <Dialog
        open={confirm !== null && permitted}
        onClose={() => setConfirm(null)}
        aria-labelledby={dialogId}
        sx={ceremonyTouchTargets}
      >
        <DialogTitle id={dialogId}>
          {confirm?.kind === "label"
            ? t(/*i18n*/ "Clear ceremony label?")
            : confirm?.kind === "entry"
              ? t(/*i18n*/ "Erase this entry and withdraw linked versions?")
              : t(/*i18n*/ "Withdraw this published version?")}
        </DialogTitle>
        <DialogContent>
          <Typography>{confirmationBody}</Typography>
          {confirm?.kind === "entry" && (
            <Typography sx={{ mt: 2, overflowWrap: "anywhere" }}>
              <bdi dir="ltr">{confirm.entryId}</bdi>
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>
            {t(/*i18n*/ "Cancel")}
          </Button>
          <Button
            color="error"
            disabled={!permitted || busy || needsRefresh || stale}
            onClick={() => {
              if (confirm) {
                const target = confirm;
                setConfirm(null);
                startTransition(() => mutate(target));
              }
            }}
          >
            {t(/*i18n*/ "Confirm privacy action")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
