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
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { createUuidV7 } from "@/lib/ids";
import { readCeremonyPrivacyReply } from "@/temples/ceremonyAdminClient";
import type { CeremonyCreatedMetadata } from "@/temples/ceremonyAdminMetadata";
import type {
  OpenCeremonyDraft,
  PublishCeremony,
  SaveCeremonyDraft,
} from "@/temples/ceremonyCommands";
import {
  readCeremonyDraftReply,
  readCeremonyPublishReply,
  readCeremonySaveReply,
} from "@/temples/ceremonyEditorClient";
import {
  type CeremonyDraftDelivery,
  type CeremonyEditorOperation,
  type CeremonyPublishAcknowledgement,
  ceremonyMutationOutcome,
} from "@/temples/ceremonyEditorContract";
import { fetchCeremonyEditorReply } from "@/temples/ceremonyEditorFetch";
import {
  type CeremonyEditorForm,
  ceremonyEditorForm,
  ceremonyEditorFormValues,
  previewCeremonyEditorFormAdoption,
} from "@/temples/ceremonyEditorForm";
import {
  type CeremonyEditorValues,
  ceremonyEditorPublishedBasis,
  ceremonyEditorRolePreview,
  ceremonyEditorValues,
  equalCeremonyEditorValues,
  prepareCeremonyEditorPublish,
  prepareCeremonyEditorSave,
} from "@/temples/ceremonyEditorModel";
import { isCeremonyLabel } from "@/temples/ceremonyLabels";
import {
  type CeremonyMemberChoice,
  type CeremonyMemberCursor,
  parseReadCeremonyMembers,
  readCeremonyMemberPage,
  readCeremonySelectedMembers,
} from "@/temples/ceremonyMemberChoices";
import {
  type CeremonyOfficeDefault,
  readCeremonyOfficeDefaultsReply,
} from "@/temples/ceremonyOfficeDefaults";
import { fetchCeremonyOfficeDefaults } from "@/temples/ceremonyOfficeDefaultsFetch";
import { previewCeremonyOfficeDefaults } from "@/temples/ceremonyOfficeDefaultsForm";
import { resolveOfficerCivilTime } from "@/temples/officerCivilTime";
import { isParticipantSettingsId } from "@/temples/participantSettings";
import { OfficerDateField } from "./admin/[_id]/OfficerDateField";
import { CeremonyBindingTarget } from "./CeremonyBindingTarget";
import { CeremonyOfficeDefaultsDialog } from "./CeremonyOfficeDefaultsDialog";
import { CeremonyRoleFields } from "./CeremonyRoleFields";
import { readCeremonyPrivacyAction } from "./ceremonyAdminActions";
import {
  listCeremonyMembersAction,
  readCeremonySelectedMembersAction,
} from "./ceremonyMemberActions";
import {
  ceremonyAccessLost,
  ceremonyTouchTargets,
} from "./ceremonyPresentation";

const serverActions = {
  post: (
    operation: CeremonyEditorOperation,
    input: unknown,
    signal: AbortSignal,
  ) =>
    fetchCeremonyEditorReply(operation, input, {
      origin: window.location.origin,
      signal,
    }),
  defaults: (input: unknown, signal: AbortSignal) =>
    fetchCeremonyOfficeDefaults(input, {
      origin: window.location.origin,
      signal,
    }),
  privacy: readCeremonyPrivacyAction,
  members: listCeremonyMembersAction,
  selected: readCeremonySelectedMembersAction,
};
interface Props {
  readonly scope: OpenCeremonyDraft & {
    readonly templeId: string;
    readonly ritualId: string;
  };
  readonly actions?: typeof serverActions;
}
type Context = Extract<CeremonyDraftDelivery, { ok: true }>["current"];
interface View {
  readonly basis: CeremonyCreatedMetadata;
  readonly current: Context;
  readonly saved: CeremonyEditorValues;
  readonly form: CeremonyEditorForm;
}
interface DefaultsPreview {
  readonly view: View;
  readonly epoch: number;
  readonly defaults: readonly CeremonyOfficeDefault[];
  readonly proposal: NonNullable<
    ReturnType<typeof previewCeremonyOfficeDefaults>
  >;
}
type WireReply = Awaited<ReturnType<typeof fetchCeremonyEditorReply>>;
interface SaveAttempt {
  readonly request: SaveCeremonyDraft;
  readonly basis: CeremonyCreatedMetadata;
  readonly unknown: boolean;
}
interface PublishAttempt {
  readonly request: PublishCeremony;
  readonly basis: CeremonyCreatedMetadata;
  readonly unknown: boolean;
}
type Receipt = Extract<CeremonyPublishAcknowledgement, { ok: true }>;
/** One memory-only editor per verified account, temple and event; publication is a separate explicit intent. */
export function CeremonyEditor(props: Props) {
  return (
    <Editor
      key={`${props.scope.expectedActorId}:${props.scope.templeId}:${props.scope.ceremonyId}`}
      {...props}
    />
  );
}
function Editor({ scope, actions = serverActions }: Props) {
  const { t } = useUiLanguage(),
    session = useSession(),
    dialogId = useId();
  const permitted =
    !session.isPending && session.data?.user.id === scope.expectedActorId;
  const permittedRef = useRef(permitted),
    epoch = useRef(0),
    retiredRef = useRef(false),
    busyRef = useRef(false),
    loadedRef = useRef(false),
    minimumHead = useRef(1),
    abortRef = useRef<AbortController | null>(null);
  const [view, setView] = useState<View | null>(null),
    viewRef = useRef<View | null>(null);
  const [busy, setBusy] = useState(false),
    [retired, setRetired] = useState(false),
    [stale, setStale] = useState(false),
    [feedback, setFeedback] = useState<string | null>(null),
    [notice, setNotice] = useState<"loaded" | "saved" | "published" | null>(
      null,
    );
  const [saveAttempt, setSaveAttempt] = useState<SaveAttempt | null>(null),
    saveRef = useRef<SaveAttempt | null>(null),
    [publishAttempt, setPublishAttempt] = useState<PublishAttempt | null>(null),
    publishRef = useRef<PublishAttempt | null>(null);
  // Keep only the receipt preimage across a deliberate local discard. This preserves
  // the same-ID rule for the same confirmed head without retaining a private label.
  const lastPublicationRequest = useRef<PublishCeremony | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null),
    [dialog, setDialog] = useState<"reload" | "adopt" | "publish" | null>(null);
  const [defaultsPreview, setDefaultsPreview] =
      useState<DefaultsPreview | null>(null),
    [defaultsMessage, setDefaultsMessage] = useState<
      | "UNAVAILABLE"
      | "MAPPING_STALE"
      | "INVALID_MAPPING"
      | "UNCHANGED"
      | "APPLIED"
      | null
    >(null),
    readingDefaultsRef = useRef(false);
  const [members, setMembers] = useState<readonly CeremonyMemberChoice[]>([]),
    [cursor, setCursor] = useState<CeremonyMemberCursor | null>(null),
    [memberBusy, setMemberBusy] = useState(false),
    memberBusyRef = useRef(false),
    [memberError, setMemberError] = useState(false);
  const [memberRefresh, setMemberRefresh] = useState(0),
    [selectedLookup, setSelectedLookup] = useState<{
      readonly key: string;
      readonly members: readonly CeremonyMemberChoice[];
    } | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const assignView = useCallback((next: View | null) => {
    viewRef.current = next;
    setView(next);
  }, []);
  const assignSave = useCallback((next: SaveAttempt | null) => {
    saveRef.current = next;
    setSaveAttempt(next);
  }, []);
  const assignPublish = useCallback((next: PublishAttempt | null) => {
    publishRef.current = next;
    setPublishAttempt(next);
  }, []);
  const usable = useCallback(
    (token: number) =>
      token === epoch.current && !retiredRef.current && permittedRef.current,
    [],
  );
  const retire = useCallback(() => {
    retiredRef.current = true;
    epoch.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    memberBusyRef.current = false;
    assignView(null);
    assignSave(null);
    assignPublish(null);
    lastPublicationRequest.current = null;
    minimumHead.current = 1;
    setMembers([]);
    setCursor(null);
    setSelectedLookup(null);
    setReceipt(null);
    setDialog(null);
    setDefaultsPreview(null);
    setDefaultsMessage(null);
    readingDefaultsRef.current = false;
    setBusy(false);
    setMemberBusy(false);
    setMemberError(false);
    setStale(false);
    setNotice(null);
    setFeedback(null);
    setRetired(true);
  }, [assignView, assignSave, assignPublish]);
  useLayoutEffect(() => {
    permittedRef.current = permitted;
    if (!session.isPending && !permitted) retire();
  }, [permitted, session.isPending, retire]);
  useLayoutEffect(() => {
    if (!permitted) {
      if (readingDefaultsRef.current) abortRef.current?.abort();
      setDefaultsPreview(null);
      setDefaultsMessage(null);
    }
  }, [permitted]);
  useEffect(() => {
    if (defaultsPreview && defaultsPreview.view !== view)
      setDefaultsPreview(null);
  }, [view, defaultsPreview]);
  useEffect(
    () => () => {
      epoch.current++;
      abortRef.current?.abort();
      busyRef.current = false;
      memberBusyRef.current = false;
      loadedRef.current = false;
      readingDefaultsRef.current = false;
    },
    [],
  );
  useEffect(() => {
    if (feedback) feedbackRef.current?.focus();
  }, [feedback]);
  const loadMembers = useCallback(
    async (after: CeremonyMemberCursor | null) => {
      if (!permittedRef.current || retiredRef.current || memberBusyRef.current)
        return;
      const token = epoch.current,
        request = {
          version: 1 as const,
          expectedActorId: scope.expectedActorId,
          templeId: scope.templeId,
          after,
        };
      memberBusyRef.current = true;
      setMemberBusy(true);
      setMemberError(false);
      try {
        const reply = readCeremonyMemberPage(
          await actions.members(request),
          request,
        );
        if (!usable(token)) return;
        if (!reply?.ok) {
          if (reply && ceremonyAccessLost(reply.code)) {
            retire();
            return;
          }
          setMemberError(true);
          return;
        }
        setMembers(reply.members);
        setCursor(reply.nextCursor);
      } catch {
        if (usable(token)) setMemberError(true);
      } finally {
        if (token === epoch.current) {
          memberBusyRef.current = false;
          setMemberBusy(false);
        }
      }
    },
    [scope.expectedActorId, scope.templeId, actions, usable, retire],
  );
  const requestResponse = useCallback(
    async (
      work: (signal: AbortSignal) => Promise<WireReply>,
    ): Promise<WireReply> => {
      const abort = new AbortController();
      abortRef.current = abort;
      try {
        return await work(abort.signal);
      } catch {
        return null;
      } finally {
        if (abortRef.current === abort) abortRef.current = null;
      }
    },
    [],
  );
  const post = useCallback(
    (operation: CeremonyEditorOperation, input: unknown) =>
      requestResponse((signal) => actions.post(operation, input, signal)),
    [actions, requestResponse],
  );
  const loadCurrent = useCallback(
    async (discard: boolean) => {
      if (!permittedRef.current || retiredRef.current || busyRef.current)
        return;
      setDefaultsPreview(null);
      setDefaultsMessage(null);
      const token = ++epoch.current;
      busyRef.current = true;
      memberBusyRef.current = false;
      setBusy(true);
      setMemberBusy(false);
      setFeedback(null);
      setNotice(null);
      setStale(false);
      if (discard) {
        assignView(null);
        assignSave(null);
        assignPublish(null);
        setReceipt(null);
        setMembers([]);
        setCursor(null);
        setSelectedLookup(null);
      }
      try {
        const raw = await post("draft", {
          version: 1,
          expectedActorId: scope.expectedActorId,
          ceremonyId: scope.ceremonyId,
        });
        if (!usable(token)) {
          if (token === epoch.current && !retiredRef.current)
            setFeedback("UNAVAILABLE");
          return;
        }
        const reply =
          raw &&
          readCeremonyDraftReply(
            raw.value,
            scope,
            raw.status,
            minimumHead.current,
          );
        if (!reply?.ok) {
          if (reply && ceremonyAccessLost(reply.code)) {
            retire();
            return;
          }
          setFeedback(reply?.code ?? "UNAVAILABLE");
          return;
        }
        const saved = ceremonyEditorValues(reply);
        minimumHead.current = reply.snapshot.headVersion;
        assignView({
          basis: reply.snapshot,
          current: reply.current,
          saved,
          form: ceremonyEditorForm(saved),
        });
        setNotice("loaded");
        setMemberRefresh((r) => r + 1);
        void loadMembers(null);
      } finally {
        if (token === epoch.current) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [
      scope,
      post,
      usable,
      retire,
      assignView,
      assignSave,
      assignPublish,
      loadMembers,
    ],
  );
  useEffect(() => {
    if (permitted && !loadedRef.current && !retiredRef.current) {
      loadedRef.current = true;
      void loadCurrent(false);
    }
  }, [permitted, loadCurrent]);
  const selectedIds = useMemo(
    () =>
      [
        ...new Set(
          view?.form.values.bindings.flatMap((b) =>
            b.kind === "member" && isParticipantSettingsId(b.membershipId)
              ? [b.membershipId]
              : [],
          ) ?? [],
        ),
      ].sort(),
    [view?.form.values.bindings],
  );
  const selectedKey = JSON.stringify(selectedIds),
    lookupKey = `${selectedKey}:${memberRefresh}`,
    hasView = view !== null;
  useEffect(() => {
    if (!permitted || !hasView || retiredRef.current) return;
    const request = parseReadCeremonyMembers({
      version: 1,
      expectedActorId: scope.expectedActorId,
      templeId: scope.templeId,
      membershipIds: JSON.parse(selectedKey) as unknown,
    });
    if (!request) {
      setSelectedLookup(null);
      return;
    }
    if (!request.membershipIds.length) {
      setSelectedLookup({ key: lookupKey, members: [] });
      return;
    }
    let canceled = false;
    const token = epoch.current;
    setSelectedLookup(null);
    void (async () => {
      try {
        const result = readCeremonySelectedMembers(
          await actions.selected(request),
          request,
        );
        if (canceled || !usable(token)) return;
        if (!result?.ok) {
          if (result && ceremonyAccessLost(result.code)) {
            retire();
            return;
          }
          setSelectedLookup(null);
          return;
        }
        setSelectedLookup({ key: lookupKey, members: result.members });
      } catch {
        if (!canceled && usable(token)) setSelectedLookup(null);
      }
    })();
    return () => {
      canceled = true;
    };
  }, [
    permitted,
    hasView,
    selectedKey,
    lookupKey,
    scope.expectedActorId,
    scope.templeId,
    actions,
    usable,
    retire,
  ]);
  const selected = selectedIds.length
    ? selectedLookup?.key === lookupKey
      ? selectedLookup.members
      : null
    : [];
  const availability =
    selected === null
      ? { kind: "unknown" as const }
      : {
          kind: "ready" as const,
          membershipIds: new Set(selected.map((m) => m.membershipId)),
        };
  const values = view ? ceremonyEditorFormValues(view.form) : null;
  const dirty =
    !!view && (!values || !equalCeremonyEditorValues(values, view.saved));
  const locked =
    !permitted ||
    retired ||
    busy ||
    stale ||
    saveAttempt !== null ||
    publishAttempt?.unknown === true;
  const prepared =
    view && values && !locked && dirty
      ? prepareCeremonyEditorSave(
          scope.expectedActorId,
          view.basis,
          values,
          view.current,
          availability,
        )
      : null;
  const publishable = !!(
    view &&
    values &&
    !locked &&
    !dirty &&
    prepareCeremonyEditorPublish(
      scope.expectedActorId,
      lastPublicationRequest.current?.operationId ?? scope.ceremonyId,
      view.basis,
      values,
      view.saved,
      view.current,
      availability,
    )
  );
  const adoption = useMemo(
    () =>
      view ? previewCeremonyEditorFormAdoption(view.form, view.current) : null,
    [view],
  );
  const previousBindings = view?.form.values.bindings ?? [];
  const retainedRoles = new Set(adoption?.retainedRoles.map((r) => r.role));
  const reviewRows =
    adoption?.form.values.bindings.map((binding, index) => ({
      role: binding.role,
      position: index + 1,
      retained: retainedRoles.has(binding.role),
      note: !retainedRoles.has(binding.role)
        ? /*i18n*/ "New role: ritual fallback"
        : binding.kind === "fallback"
          ? /*i18n*/ "Unchanged ritual fallback"
          : binding.kind === "member"
            ? /*i18n*/ "Retain selected original membership"
            : binding.kind === "office"
              ? /*i18n*/ "Retain selected office"
              : /*i18n*/ "Retain entered wording",
    })) ?? [];
  const removedRows = previousBindings.flatMap((binding, index) =>
    adoption?.removedRoles.includes(binding.role)
      ? [{ role: binding.role, position: index + 1 }]
      : [],
  );
  function reviewTarget(role: string) {
    const binding = adoption?.form.values.bindings.find((b) => b.role === role);
    return binding && binding.kind !== "fallback" && view && adoption ? (
      <CeremonyBindingTarget
        binding={binding}
        form={adoption.form}
        previousForm={view.form}
        selected={selected}
      />
    ) : null;
  }
  const needsAdoption =
    !!view &&
    view.current.kind === "ready" &&
    (view.form.values.contentSha256 !== view.current.contentSha256 ||
      view.form.values.bindings.length !== view.current.roles.length ||
      view.current.roles.some(
        (r, i) => r.role !== view.form.values.bindings[i]?.role,
      ));
  const warn =
    dirty || busy || saveAttempt !== null || publishAttempt?.unknown === true;
  useEffect(() => {
    if (!warn) return;
    const listener = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", listener);
    return () => window.removeEventListener("beforeunload", listener);
  }, [warn]);
  function editable() {
    return (
      permittedRef.current &&
      !retiredRef.current &&
      !busyRef.current &&
      !stale &&
      !saveRef.current &&
      !publishRef.current?.unknown
    );
  }
  function changeForm(form: CeremonyEditorForm) {
    if (editable() && viewRef.current) {
      assignView({ ...viewRef.current, form });
      setDefaultsMessage((message) =>
        message === "APPLIED" || message === "UNCHANGED" ? null : message,
      );
    }
  }
  async function reviewOfficeDefaults() {
    const current = viewRef.current;
    if (
      !current ||
      current !== view ||
      !editable() ||
      needsAdoption ||
      current.current.kind !== "ready" ||
      dialog !== null ||
      defaultsPreview
    )
      return;
    const token = epoch.current,
      request = {
        version: 1 as const,
        expectedActorId: scope.expectedActorId,
        templeId: scope.templeId,
        ritualId: scope.ritualId,
        locale: "en" as const,
        expectedContentSha256: current.current.contentSha256,
      };
    busyRef.current = true;
    readingDefaultsRef.current = true;
    setBusy(true);
    setDefaultsMessage(null);
    setFeedback(null);
    try {
      const raw = await requestResponse(async (signal) => {
        const value = await actions.defaults(request, signal);
        return signal.aborted ? null : value;
      });
      if (!usable(token) || viewRef.current !== current) return;
      const reply = raw
        ? readCeremonyOfficeDefaultsReply(
            raw.value,
            request,
            current.current,
            raw.status,
          )
        : null;
      if (!reply?.ok) {
        if (reply && ceremonyAccessLost(reply.code)) {
          retire();
          return;
        }
        if (
          reply &&
          [
            "CONTENT_CHANGED",
            "UNSUPPORTED_CONTENT",
            "INVALID_CONTENT",
          ].includes(reply.code)
        ) {
          setStale(true);
          setFeedback("CONTENT_CHANGED");
          return;
        }
        setDefaultsMessage(
          reply?.code === "MAPPING_STALE" || reply?.code === "INVALID_MAPPING"
            ? reply.code
            : "UNAVAILABLE",
        );
        return;
      }
      const proposal = previewCeremonyOfficeDefaults(current.form, reply.roles);
      if (!proposal) {
        setDefaultsMessage("UNAVAILABLE");
        return;
      }
      if (proposal.form === current.form) {
        setDefaultsMessage("UNCHANGED");
        return;
      }
      setDefaultsPreview({
        view: current,
        epoch: token,
        defaults: reply.roles,
        proposal,
      });
    } finally {
      if (token === epoch.current) {
        readingDefaultsRef.current = false;
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  const activeDefaults =
    defaultsPreview &&
    defaultsPreview.view === view &&
    usable(defaultsPreview.epoch) &&
    !locked &&
    !needsAdoption
      ? defaultsPreview
      : null;
  function applyOfficeDefaults() {
    const proposal = defaultsPreview;
    setDefaultsPreview(null);
    if (
      !proposal ||
      !usable(proposal.epoch) ||
      viewRef.current !== proposal.view ||
      !editable() ||
      needsAdoption
    )
      return;
    if (proposal.proposal.form !== proposal.view.form) {
      changeForm(proposal.proposal.form);
      setDefaultsMessage("APPLIED");
    }
  }
  async function save(attempt?: SaveAttempt) {
    const current = viewRef.current;
    if (
      !current ||
      !permittedRef.current ||
      retiredRef.current ||
      busyRef.current
    )
      return;
    let next = attempt;
    if (!next) {
      if (!editable()) return;
      const candidate = ceremonyEditorFormValues(current.form),
        request =
          candidate &&
          prepareCeremonyEditorSave(
            scope.expectedActorId,
            current.basis,
            candidate,
            current.current,
            availability,
          );
      if (!request) {
        setFeedback("INVALID_REQUEST");
        return;
      }
      next = { request, basis: current.basis, unknown: false };
    }
    const token = epoch.current;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    setNotice(null);
    setDefaultsMessage(null);
    assignSave(next);
    try {
      const raw = await post("save", next.request);
      if (!usable(token)) {
        if (token === epoch.current && !retiredRef.current) {
          assignSave({ ...next, unknown: true });
          setFeedback("UNKNOWN_SAVE");
        }
        return;
      }
      const result = raw
          ? readCeremonySaveReply(
              raw.value,
              next.request,
              next.basis,
              raw.status,
            )
          : null,
        outcome = ceremonyMutationOutcome("save", result, next.unknown);
      if (outcome === "access-lost") {
        retire();
        return;
      }
      if (result?.ok) {
        const saved: CeremonyEditorValues = {
          contentSha256: next.request.expectedContentSha256,
          performanceInstantMs: next.request.performanceInstantMs,
          timeZone: next.request.timeZone,
          label: next.request.label,
          bindings: next.request.bindings,
          enteredForms: next.request.enteredForms,
        };
        minimumHead.current = result.snapshot.headVersion;
        assignView({
          basis: result.snapshot,
          current: current.current,
          saved,
          form: ceremonyEditorForm(saved),
        });
        assignSave(null);
        assignPublish(null);
        setNotice("saved");
        setMemberRefresh((r) => r + 1);
        return;
      }
      if (outcome === "uncertain") {
        assignSave({ ...next, unknown: true });
        setFeedback("UNKNOWN_SAVE");
        return;
      }
      assignSave(null);
      setFeedback(result?.code ?? "UNAVAILABLE");
      if (
        result &&
        ["REVISION_CHANGED", "CONTENT_CHANGED", "STALE_BINDING"].includes(
          result.code,
        )
      )
        setStale(true);
    } finally {
      if (token === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  async function refreshPublishedHead(
    expected: CeremonyCreatedMetadata,
    token: number,
  ) {
    try {
      const reply = readCeremonyPrivacyReply(
        await actions.privacy({
          version: 1,
          expectedActorId: scope.expectedActorId,
          ceremonyId: scope.ceremonyId,
          afterRevision: 0,
        }),
        { ...scope, afterRevision: 0 },
        expected.headVersion,
      );
      if (!usable(token)) return;
      if (reply && !reply.ok && ceremonyAccessLost(reply.code)) {
        retire();
        return;
      }
      if (
        !reply?.ok ||
        reply.snapshot.headVersion !== expected.headVersion ||
        reply.snapshot.latestRevision !== expected.latestRevision
      ) {
        setStale(true);
        setFeedback("PUBLISHED_REFRESH");
        return;
      }
      setStale(false);
    } catch {
      if (usable(token)) {
        setStale(true);
        setFeedback("PUBLISHED_REFRESH");
      }
    }
  }
  async function publish(attempt?: PublishAttempt) {
    const current = viewRef.current;
    if (
      !current ||
      !permittedRef.current ||
      retiredRef.current ||
      busyRef.current
    )
      return;
    let next = attempt;
    if (!next) {
      if (!editable()) return;
      const candidate = ceremonyEditorFormValues(current.form),
        old = lastPublicationRequest.current,
        operationId =
          old?.expectedHeadVersion === current.basis.headVersion &&
          old.expectedContentSha256 === current.basis.draft.contentSha256
            ? old.operationId
            : createUuidV7(),
        request =
          candidate &&
          prepareCeremonyEditorPublish(
            scope.expectedActorId,
            operationId,
            current.basis,
            candidate,
            current.saved,
            current.current,
            availability,
          );
      if (!request) {
        setFeedback("INVALID_REQUEST");
        return;
      }
      lastPublicationRequest.current = request;
      next = { request, basis: current.basis, unknown: false };
    }
    const token = epoch.current;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    setNotice(null);
    setDefaultsMessage(null);
    assignPublish(next);
    try {
      const raw = await post("publish", next.request);
      if (!usable(token)) {
        if (token === epoch.current && !retiredRef.current) {
          assignPublish({ ...next, unknown: true });
          setFeedback("UNKNOWN_PUBLISH");
        }
        return;
      }
      const result = raw
          ? readCeremonyPublishReply(
              raw.value,
              next.request,
              next.basis,
              raw.status,
            )
          : null,
        outcome = ceremonyMutationOutcome("publish", result, next.unknown);
      if (outcome === "access-lost") {
        retire();
        return;
      }
      if (result?.ok) {
        const predicted = ceremonyEditorPublishedBasis(next.basis);
        if (!predicted) {
          assignPublish({ ...next, unknown: true });
          setFeedback("UNKNOWN_PUBLISH");
          return;
        }
        setReceipt(result);
        assignPublish(null);
        minimumHead.current = predicted.headVersion;
        assignView({ ...current, basis: predicted });
        setStale(true);
        setNotice("published");
        // The mutation is settled. A separate metadata read must not prevent a
        // deliberate reload if its server-action response never arrives.
        busyRef.current = false;
        setBusy(false);
        await refreshPublishedHead(predicted, token);
        return;
      }
      if (outcome === "uncertain") {
        assignPublish({ ...next, unknown: true });
        setFeedback("UNKNOWN_PUBLISH");
        return;
      }
      if (outcome === "publication-not-committed") {
        assignPublish(null);
        setStale(true);
        setFeedback("NOT_COMMITTED");
        return;
      }
      assignPublish({ ...next, unknown: false });
      setFeedback(result?.code ?? "UNAVAILABLE");
      if (
        result &&
        ["REVISION_CHANGED", "CONTENT_CHANGED", "STALE_BINDING"].includes(
          result.code,
        )
      )
        setStale(true);
    } finally {
      if (token === epoch.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }
  const resolved =
    view?.form.date && "civil" in view.form.date
      ? resolveOfficerCivilTime({
          ...view.form.date,
          timeZone: view.form.values.timeZone,
        })
      : null;
  const dateError =
    resolved && !resolved.ok
      ? resolved.code === "NONEXISTENT_TIME"
        ? t(
            /*i18n*/ "This local time does not exist in the selected time zone.",
          )
        : resolved.code === "AMBIGUOUS_TIME"
          ? t(/*i18n*/ "Choose which occurrence of this local time you mean.")
          : t(/*i18n*/ "Enter a valid date, time and named time zone.")
      : undefined;
  const feedbackText =
    feedback === "UNKNOWN_SAVE"
      ? t(
          /*i18n*/ "Saving could not be confirmed. Your changes are kept here and editing is paused. An earlier attempt may already have saved. Retry it, or load the current draft and discard your local attempt.",
        )
      : feedback === "UNKNOWN_PUBLISH"
        ? t(
            /*i18n*/ "Publication could not be confirmed. The same publication attempt is kept here and editing is paused. An earlier attempt may already have published, even if a later retry reports that the ritual changed. Retry it, or load the current draft and discard your local attempt.",
          )
        : feedback === "PUBLISHED_REFRESH"
          ? t(
              /*i18n*/ "Publication was acknowledged, but the current draft could not be confirmed. Load the current draft before continuing.",
            )
          : feedback === "NOT_COMMITTED"
            ? t(
                /*i18n*/ "This publication did not complete. The saved draft changed. Load the current draft before continuing.",
              )
            : feedback &&
                [
                  "CONTENT_CHANGED",
                  "STALE_BINDING",
                  "REVISION_CHANGED",
                ].includes(feedback)
              ? t(
                  /*i18n*/ "The ritual, membership choices or saved draft changed. Load the current draft and review it before continuing.",
                )
              : feedback
                ? t(
                    /*i18n*/ "This operation could not be completed. Check the fields and try again, or load the current draft.",
                  )
                : null;
  if (!permitted || retired)
    return (
      <Alert sx={{ my: 2 }}>
        {session.isPending
          ? t(/*i18n*/ "Checking your membership account…")
          : t(
              /*i18n*/ "Your account or access changed. A pending operation may already have completed. Sign in with the same account and reload this page to continue.",
            )}
      </Alert>
    );
  return (
    <Box sx={{ ...ceremonyTouchTargets, maxWidth: "32rem", minInlineSize: 0 }}>
      {notice && (
        <Alert severity="success" role="status" sx={{ my: 2 }}>
          {notice === "saved"
            ? t(/*i18n*/ "Ceremony draft saved.")
            : notice === "published"
              ? t(/*i18n*/ "Ceremony publication acknowledged.")
              : t(/*i18n*/ "Current ceremony draft loaded.")}
        </Alert>
      )}
      {feedbackText && (
        <Alert
          severity="warning"
          role="alert"
          ref={feedbackRef}
          tabIndex={-1}
          sx={{ my: 2 }}
        >
          {feedbackText}
        </Alert>
      )}
      {receipt && (
        <Alert
          severity={receipt.withdrawn ? "warning" : "info"}
          role="status"
          sx={{ my: 2 }}
        >
          {receipt.withdrawn
            ? t(/*i18n*/ "Version {revision} was already withdrawn.", {
                revision: receipt.pin.revision,
              })
            : t(/*i18n*/ "Version {revision} was stored for this ceremony.", {
                revision: receipt.pin.revision,
              })}
        </Alert>
      )}
      {busy && (
        <Stack spacing={1} sx={{ my: 2 }}>
          <Typography role="status">
            {t(/*i18n*/ "Waiting for the response…")}
          </Typography>
          {abortRef.current && (
            <Button onClick={() => abortRef.current?.abort()}>
              {t(/*i18n*/ "Stop waiting for this response")}
            </Button>
          )}
        </Stack>
      )}
      {!view && !busy && (
        <Button variant="contained" onClick={() => void loadCurrent(false)}>
          {t(/*i18n*/ "Load ceremony draft")}
        </Button>
      )}
      {view && (
        <Stack spacing={3} sx={{ my: 2 }}>
          {view.current.kind === "unavailable" && (
            <Alert severity="warning">
              {t(
                /*i18n*/ "The current ritual cannot be used for editing or publication. The ceremony privacy controls remain available.",
              )}
            </Alert>
          )}
          {needsAdoption && (
            <Alert severity="info">
              <Stack spacing={1}>
                <Typography>
                  {t(
                    /*i18n*/ "The ritual changed. Review its current roles and retained choices before saving, even if you only edit the event label or date.",
                  )}
                </Typography>
                <Button
                  disabled={locked || !adoption}
                  onClick={() => setDialog("adopt")}
                >
                  {t(/*i18n*/ "Review current ritual content")}
                </Button>
              </Stack>
            </Alert>
          )}
          {stale && (
            <Alert severity="warning">
              {t(
                /*i18n*/ "Load the current draft to continue. Your local changes are discarded only when you confirm.",
              )}
            </Alert>
          )}
          <TextField
            label={t(/*i18n*/ "Ceremony label")}
            value={view.form.values.label ?? ""}
            disabled={locked}
            onChange={(event) =>
              changeForm({
                ...view.form,
                values: {
                  ...view.form.values,
                  label: event.target.value === "" ? null : event.target.value,
                },
              })
            }
            error={!isCeremonyLabel(view.form.values.label)}
            helperText={t(
              /*i18n*/ "Optional neutral event label, at most 120 characters. For a published ceremony, saving or clearing this label immediately changes what members with ritual access see. The performance date, time zone and participant defaults change only when you publish a new version. Existing text is never shortened automatically.",
            )}
            slotProps={{ htmlInput: { maxLength: 240, dir: "auto" } }}
          />
          <TextField
            label={t(/*i18n*/ "Time zone")}
            value={view.form.values.timeZone}
            disabled={locked}
            onChange={(event) => {
              const zone = event.target.value;
              changeForm({
                ...view.form,
                values: { ...view.form.values, timeZone: zone },
                date:
                  view.form.date && "civil" in view.form.date
                    ? { civil: view.form.date.civil, timeZone: zone }
                    : view.form.date,
              });
            }}
            slotProps={{ htmlInput: { dir: "ltr", maxLength: 255 } }}
          />
          <OfficerDateField
            label={t(/*i18n*/ "Ceremony date and time")}
            value={view.form.date}
            timeZone={view.form.values.timeZone}
            disabled={locked}
            onChange={(date) => changeForm({ ...view.form, date })}
            choices={
              resolved && !resolved.ok && resolved.code === "AMBIGUOUS_TIME"
                ? resolved.choices
                : undefined
            }
            error={dateError}
          />
          <Stack spacing={1}>
            <Button
              onClick={() => void reviewOfficeDefaults()}
              disabled={
                locked ||
                needsAdoption ||
                view.current.kind !== "ready" ||
                dialog !== null ||
                !!defaultsPreview
              }
            >
              {t(/*i18n*/ "Review office defaults")}
            </Button>
            {defaultsMessage && (
              <Alert
                severity={
                  defaultsMessage === "APPLIED"
                    ? "success"
                    : defaultsMessage === "UNCHANGED"
                      ? "info"
                      : "warning"
                }
                role={
                  defaultsMessage === "APPLIED" ||
                  defaultsMessage === "UNCHANGED"
                    ? "status"
                    : "alert"
                }
              >
                {defaultsMessage === "APPLIED"
                  ? t(
                      /*i18n*/ "Office choices updated here. Save the ceremony draft to store them.",
                    )
                  : defaultsMessage === "UNCHANGED"
                    ? t(
                        /*i18n*/ "There are no office-default changes to apply.",
                      )
                    : defaultsMessage === "MAPPING_STALE"
                      ? t(
                          /*i18n*/ "The temple’s office mapping needs review before its defaults can be used. Your local choices are unchanged.",
                        )
                      : defaultsMessage === "INVALID_MAPPING"
                        ? t(
                            /*i18n*/ "The temple’s office mapping is invalid, so its defaults cannot be used. Your local choices are unchanged.",
                          )
                        : t(
                            /*i18n*/ "Office defaults could not be loaded. Your local choices are unchanged. Try again when you are ready.",
                          )}
                {(defaultsMessage === "MAPPING_STALE" ||
                  defaultsMessage === "INVALID_MAPPING") && (
                  <Button
                    href={`/temples/admin/${scope.templeId}/ritual-defaults/${scope.ritualId}`}
                  >
                    {t(/*i18n*/ "Review temple office mapping")}
                  </Button>
                )}
              </Alert>
            )}
          </Stack>
          <CeremonyRoleFields
            key={view.form.values.contentSha256}
            form={view.form}
            disabled={locked}
            members={members}
            selected={selected}
            onChange={changeForm}
          />
          <Stack
            direction="row"
            useFlexGap
            spacing={1}
            sx={{ flexWrap: "wrap" }}
          >
            <Button
              disabled={locked || memberBusy}
              onClick={() => {
                setMemberRefresh((r) => r + 1);
                void loadMembers(null);
              }}
            >
              {t(/*i18n*/ "Refresh current members")}
            </Button>
            {cursor && (
              <Button
                disabled={locked || memberBusy}
                onClick={() => void loadMembers(cursor)}
              >
                {t(/*i18n*/ "More current members")}
              </Button>
            )}
          </Stack>
          {memberBusy && (
            <Typography role="status">
              {t(/*i18n*/ "Loading current members…")}
            </Typography>
          )}
          {memberError && (
            <Alert severity="warning">
              {t(
                /*i18n*/ "The member list could not be refreshed. Selected memberships are checked separately.",
              )}
            </Alert>
          )}
          {dirty && !locked && !prepared && (
            <Alert severity="warning" role="status">
              {t(
                /*i18n*/ "Check the date, time and role assignments. Complete all required fields for any wording you entered.",
              )}
            </Alert>
          )}
          <Stack
            direction="row"
            useFlexGap
            spacing={1}
            sx={{ flexWrap: "wrap" }}
          >
            <Button
              variant="contained"
              disabled={!prepared || !dirty}
              onClick={() => void save()}
            >
              {t(/*i18n*/ "Save ceremony draft")}
            </Button>
            <Button
              variant="outlined"
              disabled={!publishable || dirty}
              onClick={() => setDialog("publish")}
            >
              {t(/*i18n*/ "Publish ceremony version")}
            </Button>
            <Button disabled={busy} onClick={() => setDialog("reload")}>
              {t(/*i18n*/ "Load current draft and discard mine")}
            </Button>
          </Stack>
        </Stack>
      )}
      {saveAttempt?.unknown && (
        <Button disabled={busy} onClick={() => void save(saveAttempt)}>
          {t(/*i18n*/ "Retry the identical save")}
        </Button>
      )}
      {publishAttempt?.unknown && (
        <Button disabled={busy} onClick={() => void publish(publishAttempt)}>
          {t(/*i18n*/ "Retry the identical publication")}
        </Button>
      )}
      <CeremonyOfficeDefaultsDialog
        current={activeDefaults?.view.form ?? null}
        proposal={activeDefaults?.proposal ?? null}
        defaults={activeDefaults?.defaults ?? []}
        selected={selected}
        canApply={!!activeDefaults}
        onCancel={() => setDefaultsPreview(null)}
        onApply={applyOfficeDefaults}
      />
      <Dialog
        open={dialog !== null}
        onClose={() => !busy && setDialog(null)}
        aria-labelledby={dialogId}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle id={dialogId}>
          {dialog === "reload"
            ? t(/*i18n*/ "Load current draft?")
            : dialog === "adopt"
              ? t(/*i18n*/ "Review current ritual content")
              : dialog === "publish"
                ? t(/*i18n*/ "Publish this ceremony version?")
                : t(/*i18n*/ "Edit ceremony draft")}
        </DialogTitle>
        <DialogContent>
          {dialog === "reload" && (
            <Typography>
              {t(
                /*i18n*/ "This replaces all local choices, labels and wording with the current saved draft. It discards your local attempt and cannot cancel a request already sent. An earlier save or publication may already have completed.",
              )}
            </Typography>
          )}
          {dialog === "publish" && (
            <Typography>
              {t(
                /*i18n*/ "Publication stores a version using the saved date and choices. It copies only permitted saved settings and the wording entered for this ceremony. Later settings edits do not rewrite it; revocation or erasure can withdraw the whole version.",
              )}
            </Typography>
          )}
          {dialog === "adopt" && adoption && (
            <Stack spacing={2}>
              <Typography>
                {t(
                  /*i18n*/ "Review every retained choice below. New roles start with ritual fallback. Removed draft wording is not erased from retained versions. Adoption is local until you save the complete draft.",
                )}
              </Typography>
              <Typography id={`${dialogId}-current-roles`} variant="subtitle2">
                {t(/*i18n*/ "Roles in the current ritual")}
              </Typography>
              <List aria-labelledby={`${dialogId}-current-roles`}>
                {reviewRows.map((row) => (
                  <ListItem
                    key={row.role}
                    sx={{ display: "block", overflowWrap: "anywhere" }}
                  >
                    {t(/*i18n*/ "Role {position} of {count}", {
                      position: row.position,
                      count: reviewRows.length,
                    })}
                    :{" "}
                    <bdi lang="en" dir="ltr">
                      {ceremonyEditorRolePreview(row.role)}
                    </bdi>{" "}
                    — {t(row.note)}
                    {row.retained && reviewTarget(row.role) && (
                      <Typography variant="body2">
                        {reviewTarget(row.role)}
                      </Typography>
                    )}
                  </ListItem>
                ))}
              </List>
              {removedRows.length > 0 && (
                <>
                  <Typography
                    id={`${dialogId}-removed-roles`}
                    variant="subtitle2"
                  >
                    {t(/*i18n*/ "Roles to remove from this draft")}
                  </Typography>
                  <List aria-labelledby={`${dialogId}-removed-roles`}>
                    {removedRows.map((row) => (
                      <ListItem
                        key={`previous-${row.position}`}
                        sx={{ display: "block", overflowWrap: "anywhere" }}
                      >
                        {t(/*i18n*/ "Previous role {position} of {count}", {
                          position: row.position,
                          count: previousBindings.length,
                        })}
                        :{" "}
                        <bdi lang="en" dir="ltr">
                          {ceremonyEditorRolePreview(row.role)}
                        </bdi>{" "}
                        — {t(/*i18n*/ "Remove draft role")}
                      </ListItem>
                    ))}
                  </List>
                </>
              )}
              <Typography>
                {t(/*i18n*/ "Draft wording entries to remove: {count}", {
                  count: adoption.droppedEntryIds.length,
                })}
              </Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={ceremonyTouchTargets}>
          <Button
            onClick={() => setDialog(null)}
            disabled={busy || dialog === null}
          >
            {t(/*i18n*/ "Cancel")}
          </Button>
          <Button
            disabled={
              dialog === null ||
              busy ||
              (dialog === "adopt" && (!adoption || locked)) ||
              (dialog === "publish" && !publishable)
            }
            onClick={() => {
              const choice = dialog;
              setDialog(null);
              if (choice === "reload") void loadCurrent(true);
              else if (choice === "publish") void publish();
              else if (choice === "adopt" && adoption)
                changeForm(adoption.form);
            }}
          >
            {dialog === "reload"
              ? t(/*i18n*/ "Discard mine and load current")
              : dialog === "adopt"
                ? t(/*i18n*/ "Keep reviewed choices and adopt current content")
                : dialog === "publish"
                  ? t(/*i18n*/ "Publish ceremony version")
                  : t(/*i18n*/ "Cancel")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
