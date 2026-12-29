"use client";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  readRitualWireRecord,
  ritualWireKeys,
} from "@/offline/ritualReadContractV2";
import {
  isTempleContextWithdrawalGeneration,
  type TempleContextWithdrawalRequest,
} from "@/temples/templeContextWithdrawal";
import type {
  TempleContextWithdrawalResult,
  TempleContextWithdrawalSnapshot,
} from "@/temples/templeContextWithdrawalSql";
import {
  openTempleContextWithdrawalAction,
  withdrawEarlierTempleContextsAction,
} from "../../templeContextWithdrawalActions";

const serverActions = {
  open: openTempleContextWithdrawalAction,
  withdraw: withdrawEarlierTempleContextsAction,
};
interface Props {
  actorId: string;
  templeId: string;
  actions?: typeof serverActions;
}
function ownedSnapshot(
  value: unknown,
  templeId: string,
  floor: number,
): { snapshot: TempleContextWithdrawalSnapshot; unchanged: boolean } | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, ["ok", "snapshot", "unchanged"]) ||
    row.ok !== true ||
    typeof row.unchanged !== "boolean"
  )
    return null;
  const snapshot = readRitualWireRecord(row.snapshot);
  return ritualWireKeys(snapshot, ["version", "templeId", "generation"]) &&
    snapshot.version === 1 &&
    snapshot.templeId === templeId &&
    isTempleContextWithdrawalGeneration(snapshot.generation) &&
    snapshot.generation >= floor
    ? {
        snapshot: Object.freeze({
          version: 1,
          templeId,
          generation: snapshot.generation,
        }),
        unchanged: row.unchanged,
      }
    : null;
}
/** Scope/account-owned UI; the actual service rechecks administration for both commands. */
export function TempleContextWithdrawalPanel(props: Props) {
  return <Panel key={`${props.actorId}:${props.templeId}`} {...props} />;
}
function Panel({ actorId, templeId, actions = serverActions }: Props) {
  const { t } = useUiLanguage(),
    session = useSession(),
    permitted = !session.isPending && session.data?.user.id === actorId;
  const allowed = useRef(permitted);
  allowed.current = permitted;
  const unknownAttempt = useRef(false);
  const epoch = useRef(0),
    mounted = useRef(true),
    busyRef = useRef(false),
    floor = useRef(0);
  const [busy, setBusy] = useState(false),
    [dialog, setDialog] = useState(false),
    [snapshot, setSnapshot] = useState<TempleContextWithdrawalSnapshot | null>(
      null,
    ),
    [pending, setPending] = useState<TempleContextWithdrawalRequest | null>(
      null,
    ),
    [message, setMessage] = useState<
      | "success"
      | "empty"
      | "uncertain"
      | "unavailable"
      | "denied"
      | "exhausted"
      | null
    >(null),
    [earlierUnknown, setEarlierUnknown] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      epoch.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (!permitted) {
      epoch.current++;
      busyRef.current = false;
      floor.current = 0;
      setBusy(false);
      setDialog(false);
      setSnapshot(null);
      setPending(null);
      setMessage(null);
      setEarlierUnknown(false);
      unknownAttempt.current = false;
    }
  }, [permitted]);
  const scope = { version: 1 as const, expectedActorId: actorId, templeId };
  const current = (attempt: number) =>
    mounted.current && allowed.current && attempt === epoch.current;
  function failure(
    result: TempleContextWithdrawalResult | undefined,
    uncertain: boolean,
  ) {
    const code = result && !result.ok ? result.code : "UNAVAILABLE";
    if (
      code === "NOT_AUTHENTICATED" ||
      code === "ACCOUNT_CHANGED" ||
      code === "NOT_FOUND"
    ) {
      setPending(null);
      setSnapshot(null);
      setMessage("denied");
    } else if (code === "GENERATION_EXHAUSTED") {
      setPending(null);
      setMessage("exhausted");
    } else if (code === "GENERATION_CHANGED") {
      setPending(null);
      setSnapshot(null);
      setMessage("unavailable");
    } else {
      if (uncertain) unknownAttempt.current = true;
      setMessage(uncertain ? "uncertain" : "unavailable");
    }
  }
  async function open() {
    if (!allowed.current || busyRef.current) return;
    const attempt = ++epoch.current;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await actions.open(scope);
      if (!current(attempt)) return;
      const owned = ownedSnapshot(result, templeId, floor.current);
      if (!owned) {
        failure(result, false);
        return;
      }
      floor.current = owned.snapshot.generation;
      setSnapshot(owned.snapshot);
      setEarlierUnknown(unknownAttempt.current || pending !== null);
      setPending(null);
      setDialog(true);
    } catch {
      if (current(attempt)) setMessage("unavailable");
    } finally {
      if (current(attempt)) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  async function withdraw() {
    if (!allowed.current || busyRef.current) return;
    const request =
      pending ??
      (snapshot ? { ...scope, expectedGeneration: snapshot.generation } : null);
    if (!request) return;
    const attempt = ++epoch.current;
    busyRef.current = true;
    setBusy(true);
    setDialog(false);
    setPending(request);
    setMessage(null);
    try {
      const result = await actions.withdraw(request);
      if (!current(attempt)) return;
      const owned = ownedSnapshot(
        result,
        templeId,
        Math.max(floor.current, request.expectedGeneration),
      );
      if (!owned) {
        failure(result, true);
        return;
      }
      const noCopies =
        owned.unchanged &&
        request.expectedGeneration === 0 &&
        owned.snapshot.generation === 0;
      if (
        !noCopies &&
        owned.snapshot.generation <= request.expectedGeneration
      ) {
        unknownAttempt.current = true;
        setMessage("uncertain");
        return;
      }
      floor.current = owned.snapshot.generation;
      setSnapshot(owned.snapshot);
      setPending(null);
      unknownAttempt.current = false;
      setEarlierUnknown(false);
      setMessage(noCopies ? "empty" : "success");
    } catch {
      if (current(attempt)) {
        unknownAttempt.current = true;
        setMessage("uncertain");
      }
    } finally {
      if (current(attempt)) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  if (!permitted) return null;
  return (
    <Box
      component="section"
      sx={{
        mt: 3,
        maxWidth: "32rem",
        "@media (pointer: coarse)": {
          "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
        },
      }}
    >
      <Typography component="h2" variant="h6">
        {t(/*i18n*/ "Withdraw earlier temple defaults")}
      </Typography>
      <Typography variant="body2" sx={{ my: 1 }}>
        {t(
          /*i18n*/ "Readings using superseded temple defaults stop showing them at their next online check. Readings that stay offline can keep their copy for up to 14 days. Current defaults and members' settings do not change.",
        )}
      </Typography>
      {message ? (
        <Alert
          severity={
            message === "success" || message === "empty" ? "success" : "warning"
          }
          sx={{ my: 1 }}
        >
          {t(
            message === "success"
              ? /*i18n*/ "Earlier copies will be withdrawn at their next online check."
              : message === "empty"
                ? /*i18n*/ "There are no earlier officer defaults to withdraw."
                : message === "uncertain"
                  ? /*i18n*/ "Withdrawal could not be confirmed. Retry the same withdrawal or load current state before starting a new one."
                  : message === "denied"
                    ? /*i18n*/ "Sign in with the same account and current temple administration access to withdraw earlier copies."
                    : message === "exhausted"
                      ? /*i18n*/ "This temple cannot accept another withdrawal. Contact support."
                      : /*i18n*/ "Withdrawal state is unavailable. Load current state before trying again.",
          )}
        </Alert>
      ) : null}
      <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap" }}>
        <Button type="button" onClick={() => void open()} disabled={busy}>
          {t(
            pending
              ? /*i18n*/ "Load current withdrawal state"
              : /*i18n*/ "Withdraw earlier defaults",
          )}
        </Button>
        {pending ? (
          <Button type="button" onClick={() => void withdraw()} disabled={busy}>
            {t(/*i18n*/ "Retry same withdrawal")}
          </Button>
        ) : null}
      </Stack>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        slotProps={{
          paper: {
            sx: {
              "@media (pointer: coarse)": {
                "& .MuiButtonBase-root": {
                  minBlockSize: 44,
                  minInlineSize: 44,
                },
              },
            },
          },
        }}
      >
        <DialogTitle>
          {t(/*i18n*/ "Withdraw earlier temple defaults?")}
        </DialogTitle>
        <DialogContent>
          <Typography>
            {t(
              /*i18n*/ "This retires superseded copies across the temple at their next online check. It does not change current defaults. Offline copies expire within 14 days.",
            )}
          </Typography>
          {earlierUnknown ? (
            <Typography sx={{ mt: 1 }}>
              {t(
                /*i18n*/ "A previous withdrawal may already have completed. Confirming now starts a new withdrawal from the current state.",
              )}
            </Typography>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={() => setDialog(false)}>
            {t(/*i18n*/ "Cancel")}
          </Button>
          <Button type="button" onClick={() => void withdraw()}>
            {t(/*i18n*/ "Withdraw earlier copies")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
