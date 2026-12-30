"use client";
import {
  Alert,
  Box,
  Button,
  List,
  ListItem,
  Stack,
  Typography,
} from "@mui/material";
import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { readCeremonyListReply } from "@/temples/ceremonyAdminClient";
import type {
  CeremonyListMetadataResult,
  CeremonyListMetadataRow,
} from "@/temples/ceremonyAdminMetadata";
import type { ListCeremonies } from "@/temples/ceremonyCommands";
import { listCeremoniesAction } from "./ceremonyAdminActions";
import {
  ceremonyAccessLost,
  ceremonyDate,
  ceremonyTouchTargets,
} from "./ceremonyPresentation";

interface Props {
  readonly scope: Omit<ListCeremonies, "before">;
  readonly initial: unknown;
  readonly action?: typeof listCeremoniesAction;
}
type Page = Extract<CeremonyListMetadataResult, { ok: true }>;
interface Row extends CeremonyListMetadataRow {
  readonly title: string | null;
}
const rowsOf = (page: Page): readonly Row[] =>
  page.ceremonies.map((row) => ({
    ...row,
    title:
      page.titles?.find((title) => title.id === row.ritualId)?.title ?? null,
  }));
/** Current temple metadata; no personal settings or offline cache is loaded here. */
export function CeremonyList(props: Props) {
  return (
    <ListPanel
      key={`${props.scope.expectedActorId}:${props.scope.templeId}`}
      {...props}
    />
  );
}
function ListPanel({ scope, initial, action = listCeremoniesAction }: Props) {
  const { t, locale } = useUiLanguage(),
    session = useSession();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const parsed = readCeremonyListReply(initial, { ...scope, before: null });
  const [rows, setRows] = useState<readonly Row[] | null>(
    parsed?.ok ? rowsOf(parsed) : null,
  );
  const [cursor, setCursor] = useState(parsed?.ok ? parsed.nextCursor : null);
  const [feedback, setFeedback] = useState<string | null>(
    parsed?.ok ? null : (parsed?.code ?? "UNAVAILABLE"),
  );
  const [busy, setBusy] = useState(false),
    busyRef = useRef(false),
    epoch = useRef(0),
    [, startTransition] = useTransition();
  useLayoutEffect(() => {
    epoch.current++;
    busyRef.current = false;
    setBusy(false);
    if (!session.isPending && session.data?.user.id !== scope.expectedActorId) {
      setRows(null);
      setCursor(null);
      setFeedback("ACCOUNT_CHANGED");
    }
    return () => {
      epoch.current++;
    };
  }, [scope.expectedActorId, session.isPending, session.data?.user.id]);
  async function load(more: boolean) {
    if (!permitted || busyRef.current || (more && !cursor)) return;
    busyRef.current = true;
    setBusy(true);
    const generation = epoch.current;
    const request = { ...scope, before: more ? cursor : null };
    try {
      const result = readCeremonyListReply(await action(request), request);
      if (generation !== epoch.current) return;
      if (!result || !result.ok) {
        const code = result?.code ?? "UNAVAILABLE";
        if (ceremonyAccessLost(code)) {
          setRows(null);
          setCursor(null);
        }
        setFeedback(code);
        return;
      }
      const incoming = rowsOf(result);
      setRows((old) => {
        if (!more) return incoming;
        const merged = new Map((old ?? []).map((row) => [row.ceremonyId, row]));
        for (const row of incoming) merged.set(row.ceremonyId, row);
        return [...merged.values()].sort(
          (a, b) =>
            b.performanceInstantMs - a.performanceInstantMs ||
            (a.ceremonyId < b.ceremonyId ? 1 : -1),
        );
      });
      setCursor(result.nextCursor);
      setFeedback(null);
    } catch {
      if (generation === epoch.current) setFeedback("UNAVAILABLE");
    } finally {
      if (generation === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  const base = `/temples/admin/${scope.templeId}/ceremonies`;
  return (
    <Box sx={{ ...ceremonyTouchTargets, maxWidth: "32rem", minInlineSize: 0 }}>
      {feedback && (
        <Alert role="alert" severity="warning" sx={{ my: 2 }}>
          {ceremonyAccessLost(feedback)
            ? t(
                /*i18n*/ "These ceremonies were not found, or your account cannot manage them.",
              )
            : t(
                /*i18n*/ "The ceremony list could not be refreshed. Previously loaded entries may be out of date.",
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
      {permitted && rows && (
        <>
          {!rows.length && (
            <Typography sx={{ my: 2 }}>
              {t(/*i18n*/ "No ceremonies are listed on this page.")}
            </Typography>
          )}
          <List disablePadding>
            {rows.map((row) => (
              <ListItem
                key={row.ceremonyId}
                disableGutters
                sx={{ display: "block", my: 2, minInlineSize: 0 }}
              >
                <Typography sx={{ overflowWrap: "anywhere" }}>
                  <bdi>{row.label ?? t(/*i18n*/ "Unlabelled ceremony")}</bdi>
                </Typography>
                <Typography sx={{ overflowWrap: "anywhere" }}>
                  <bdi>
                    {row.title ?? t(/*i18n*/ "Ritual title unavailable")}
                  </bdi>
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
                <Typography>
                  {row.latestRetained
                    ? t(/*i18n*/ "Latest version published")
                    : row.retainedCopies
                      ? t(
                          /*i18n*/ "Latest version withdrawn. Older copies are still retained.",
                        )
                      : row.latestRevision > 0
                        ? t(/*i18n*/ "All published versions withdrawn")
                        : t(/*i18n*/ "Draft only")}
                </Typography>
                <Button href={`${base}/${row.ceremonyId}/draft`}>
                  {t(/*i18n*/ "Edit ceremony draft")}
                </Button>
                <Button href={`${base}/${row.ceremonyId}`}>
                  {t(/*i18n*/ "Manage ceremony privacy")}
                </Button>
              </ListItem>
            ))}
          </List>
        </>
      )}
      <Stack
        direction="row"
        useFlexGap
        spacing={1}
        sx={{ flexWrap: "wrap", my: 2 }}
      >
        <Button
          disabled={!permitted || busy}
          onClick={() => startTransition(() => load(false))}
        >
          {t(/*i18n*/ "Refresh ceremony list")}
        </Button>
        {cursor && (
          <Button
            disabled={!permitted || busy}
            onClick={() => startTransition(() => load(true))}
          >
            {t(/*i18n*/ "Load more ceremonies")}
          </Button>
        )}
        {permitted && (
          <Button href={`${base}/new`}>{t(/*i18n*/ "Create ceremony")}</Button>
        )}
      </Stack>
    </Box>
  );
}
