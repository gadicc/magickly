// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LocaleProvider from "@/i18n/LocaleProvider";
import { messages as english } from "@/locales/en/messages.js";
import { messages as hebrew } from "@/locales/he/messages.js";
import type {
  CeremonyMemberPage,
  CeremonySelectedMembers,
} from "@/temples/ceremonyMemberChoices";
import { CeremonyEditor } from "./CeremonyEditor";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("./ceremonyAdminActions", () => ({
  readCeremonyPrivacyAction: vi.fn(),
}));
vi.mock("./ceremonyMemberActions", () => ({
  listCeremonyMembersAction: vi.fn(),
  readCeremonySelectedMembersAction: vi.fn(),
}));
const id = (n: number) =>
    `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`,
  hash = "a".repeat(64);
const scope = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  ceremonyId: id(4),
};
const settled = (actor: string | null = id(1)) => ({
  isPending: false,
  data: actor ? { user: { id: actor } } : null,
});
const metadata = (
  headVersion = 4,
  latestRevision = 1,
  label: string | null = null,
) => ({
  templeId: id(2),
  ritualId: id(3),
  ceremonyId: id(4),
  headVersion,
  latestRevision,
  label,
  draft: { contentSha256: hash, performanceInstantMs: 0, timeZone: "UTC" },
});
const delivery = () => ({
  ok: true as const,
  snapshot: {
    ...metadata(),
    draft: {
      ...metadata().draft,
      bindings: [{ role: "stolistes", kind: "fallback" as const }],
    },
  },
  enteredForms: {},
  current: {
    kind: "ready" as const,
    contentSha256: hash,
    roles: [
      { role: "stolistes", title: true, grammar: false, officeBindable: true },
    ],
  },
});
const privacy = (headVersion = 6, latestRevision = 2) => ({
  ok: true as const,
  snapshot: {
    templeId: id(2),
    ritualId: id(3),
    ceremonyId: id(4),
    headVersion,
    latestRevision,
    label: null,
    performanceInstantMs: 0,
    timeZone: "UTC",
    enteredDraftEntries: [],
    unmanagedDraftChoices: false,
  },
  revisions: [],
  title: null,
});
const published = () => ({
  ok: true,
  pin: {
    templeId: id(2),
    ritualId: id(3),
    ceremonyId: id(4),
    revision: 2,
    contentSha256: hash,
    locale: "en",
  },
  payloadSha256: "b".repeat(64),
  withdrawn: false,
  replayed: false,
});
const response = (value: unknown, status = 200) => ({ value, status });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function disabled(element: HTMLElement) {
  return (element as HTMLButtonElement | HTMLInputElement).disabled;
}
function ports() {
  return {
    defaults: vi.fn(
      async (
        _input: unknown,
        _signal: AbortSignal,
      ): Promise<{ status: number; value: unknown } | null> =>
        response({ ok: false, code: "UNAVAILABLE" }, 503),
    ),
    post: vi.fn(
      async (
        operation: string,
        input: unknown,
        _signal: AbortSignal,
      ): Promise<{ status: number; value: unknown } | null> =>
        operation === "draft"
          ? response(delivery())
          : operation === "publish"
            ? response(published())
            : response({
                ok: true,
                unchanged: false,
                snapshot: {
                  ...metadata(5),
                  label: (input as { label: string | null }).label,
                },
              }),
    ),
    privacy: vi.fn(async () => privacy()),
    members: vi.fn(
      async (_input: unknown): Promise<CeremonyMemberPage> => ({
        ok: true as const,
        templeId: id(2),
        members: [],
        nextCursor: null,
      }),
    ),
    selected: vi.fn(
      async (_input: unknown): Promise<CeremonySelectedMembers> => ({
        ok: true as const,
        templeId: id(2),
        members: [],
      }),
    ),
  };
}
async function opened(actions = ports()) {
  const result = render(<CeremonyEditor scope={scope} actions={actions} />);
  await screen.findByLabelText("Ceremony label");
  return { ...result, actions };
}
async function confirmPublish() {
  fireEvent.click(
    screen.getByRole("button", { name: "Publish ceremony version" }),
  );
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Publish ceremony version",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
async function reload() {
  fireEvent.click(
    screen.getByRole("button", { name: "Load current draft and discard mine" }),
  );
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Discard mine and load current",
    }),
  );
  await screen.findByLabelText("Ceremony label");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockReturnValue(settled());
});
afterEach(cleanup);
describe("ceremony complete-state editing", () => {
  it("loads through HTTP, saves complete state and publishes only a confirmed clean draft", async () => {
    const { actions } = await opened();
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Synthetic event" },
    });
    expect(
      disabled(
        screen.getByRole("button", { name: "Publish ceremony version" }),
      ),
    ).toBe(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    await screen.findByText("Ceremony draft saved.");
    const save = actions.post.mock.calls.find((c) => c[0] === "save")![1];
    expect(save).toMatchObject({
      version: 1,
      expectedHeadVersion: 4,
      label: "Synthetic event",
      enteredForms: {},
      bindings: [{ role: "stolistes", kind: "fallback" }],
    });
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(true);
    await confirmPublish();
    await screen.findByText("Ceremony publication acknowledged.");
    await waitFor(() =>
      expect(
        disabled(
          screen.getByRole("button", { name: "Publish ceremony version" }),
        ),
      ).toBe(false),
    );
    expect(
      actions.post.mock.calls.find((c) => c[0] === "publish")?.[1],
    ).toMatchObject({ expectedHeadVersion: 5, expectedContentSha256: hash });
    expect(
      screen.getByText("Version 2 was stored for this ceremony."),
    ).not.toBeNull();
  });
  it("keeps unknown saves exact and read-only after a later content refusal", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation, input) =>
      operation === "draft"
        ? response(delivery())
        : actions.post.mock.calls.filter((c) => c[0] === "save").length === 1
          ? null
          : response({ ok: false, code: "CONTENT_CHANGED" }, 409),
    );
    await opened(actions);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Local event" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    await screen.findByRole("button", { name: "Retry the identical save" });
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the identical save" }),
    );
    await waitFor(() =>
      expect(
        actions.post.mock.calls.filter((c) => c[0] === "save"),
      ).toHaveLength(2),
    );
    const calls = actions.post.mock.calls.filter((c) => c[0] === "save");
    expect(calls[1][1]).toBe(calls[0][1]);
    expect(screen.getByText(/Saving could not be confirmed/)).not.toBeNull();
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
  });
  it("an explicit unknown-save reload replaces cleared labels and removed wording without recreation", async () => {
    const entryId = id(8),
      initial = {
        ...delivery(),
        snapshot: {
          ...metadata(4, 1, "Old label"),
          draft: {
            ...metadata().draft,
            bindings: [{ role: "stolistes", kind: "entered", entryId }],
          },
        },
        enteredForms: {
          [entryId]: { title: "Synthetic private wording", pronouns: null },
        },
      };
    let reads = 0;
    const actions = ports();
    actions.post.mockImplementation(async (operation) =>
      operation === "draft"
        ? response(
            reads++ === 0
              ? initial
              : {
                  ...delivery(),
                  snapshot: { ...delivery().snapshot, headVersion: 5 },
                },
          )
        : null,
    );
    await opened(actions);
    expect(
      (
        screen.getByRole("combobox", {
          name: "Title choice",
        }) as HTMLInputElement
      ).textContent,
    ).toContain("Custom title");
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Local label" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    await screen.findByRole("button", { name: "Retry the identical save" });
    await reload();
    expect(
      (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
    ).toBe("");
    expect(screen.queryByDisplayValue("Synthetic private wording")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Retry the identical save" }),
    ).toBeNull();
  });
  it("checks an explicitly selected original membership and saves its pointer without profile wording", async () => {
    const actions = ports(),
      member = {
        membershipId: id(8),
        sortKey: "Current synthetic member",
        displayName: "Current synthetic member",
        nameTruncated: false,
        motto: null,
        mottoTruncated: false,
      };
    actions.members.mockResolvedValue({
      ok: true,
      templeId: id(2),
      members: [member],
      nextCursor: null,
    });
    actions.selected.mockResolvedValue({
      ok: true,
      templeId: id(2),
      members: [member],
    });
    await opened(actions);
    await waitFor(() => expect(actions.members).toHaveBeenCalled());
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "Participant source" }),
    );
    fireEvent.click(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Current temple member",
      }),
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "Temple member" }),
    );
    fireEvent.click(
      await within(screen.getByRole("listbox")).findByRole("option", {
        name: "Current synthetic member",
      }),
    );
    await waitFor(() =>
      expect(
        disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
      ).toBe(false),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    await screen.findByText("Ceremony draft saved.");
    expect(
      actions.post.mock.calls.find((c) => c[0] === "save")?.[1],
    ).toMatchObject({
      bindings: [{ role: "stolistes", kind: "member", membershipId: id(8) }],
      enteredForms: {},
    });
  });
  it("an empty member choice never poisons another checked off-page membership or prevents reusing it", async () => {
    const actions = ports(),
      member = {
        membershipId: id(8),
        sortKey: "Checked off-page member",
        displayName: "Checked off-page member",
        nameTruncated: false,
        motto: null,
        mottoTruncated: false,
      };
    actions.selected.mockResolvedValue({
      ok: true,
      templeId: id(2),
      members: [member],
    });
    actions.post.mockImplementation(async (operation) =>
      response(
        operation === "draft"
          ? {
              ...delivery(),
              snapshot: {
                ...delivery().snapshot,
                draft: {
                  ...metadata().draft,
                  bindings: [
                    { role: "candidate", kind: "member", membershipId: id(8) },
                    { role: "stolistes", kind: "fallback" },
                  ],
                },
              },
              current: {
                kind: "ready",
                contentSha256: hash,
                roles: [
                  {
                    role: "candidate",
                    title: true,
                    grammar: true,
                    officeBindable: false,
                  },
                  {
                    role: "stolistes",
                    title: true,
                    grammar: false,
                    officeBindable: true,
                  },
                ],
              },
            }
          : { ok: false, code: "UNAVAILABLE" },
      ),
    );
    await opened(actions);
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "Temple member" }).textContent,
      ).toContain("Checked off-page member"),
    );
    fireEvent.mouseDown(
      screen.getAllByRole("combobox", { name: "Participant source" })[1],
    );
    fireEvent.click(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Current temple member",
      }),
    );
    expect(
      screen.getAllByRole("combobox", { name: "Temple member" })[0].textContent,
    ).toContain("Checked off-page member");
    expect(
      screen.queryByText(/The selected membership has not been checked/),
    ).toBeNull();
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(true);
    fireEvent.mouseDown(
      screen.getAllByRole("combobox", { name: "Temple member" })[1],
    );
    fireEvent.click(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Checked off-page member",
      }),
    );
    await waitFor(() =>
      expect(
        disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
      ).toBe(false),
    );
    expect(
      actions.selected.mock.calls.every(
        (call) =>
          JSON.stringify(call[0]) ===
          JSON.stringify({
            version: 1,
            expectedActorId: id(1),
            templeId: id(2),
            membershipIds: [id(8)],
          }),
      ),
    ).toBe(true);
  });
  it("numbers kept and new roles in current order, removed roles in old order, and entries after adoption", async () => {
    const actions = ports(),
      old = [
        { role: "a", kind: "entered", entryId: id(5) },
        { role: "b", kind: "entered", entryId: id(6) },
        { role: "d", kind: "fallback" },
      ],
      roles = ["b", "c", "d"].map((role) => ({
        role,
        title: true,
        grammar: false,
        officeBindable: true,
      }));
    actions.post.mockImplementation(async (operation) =>
      response(
        operation === "draft"
          ? {
              ...delivery(),
              snapshot: {
                ...delivery().snapshot,
                draft: { ...metadata().draft, bindings: old },
              },
              enteredForms: {
                [id(5)]: { title: "Removed old entry", pronouns: null },
                [id(6)]: { title: "Retained entry", pronouns: null },
              },
              current: { kind: "ready", contentSha256: "c".repeat(64), roles },
            }
          : { ok: false, code: "UNAVAILABLE" },
      ),
    );
    await opened(actions);
    fireEvent.click(
      screen.getByRole("button", { name: "Review current ritual content" }),
    );
    const dialog = screen.getByRole("dialog"),
      current = within(dialog).getByRole("list", {
        name: "Roles in the current ritual",
      }),
      removed = within(dialog).getByRole("list", {
        name: "Roles to remove from this draft",
      });
    const rows = within(current).getAllByRole("listitem");
    expect(
      rows.map((row) => row.querySelector('bdi[lang="en"]')?.textContent),
    ).toEqual(["b", "c", "d"]);
    expect(
      rows.map((row) => row.textContent?.match(/Role [0-9]+ of [0-9]+/)?.[0]),
    ).toEqual(["Role 1 of 3", "Role 2 of 3", "Role 3 of 3"]);
    expect(rows[0].textContent).toContain(
      "Wording entry 1 (Previously wording entry 2)",
    );
    expect(removed.textContent).toContain("Previous role 1 of 3");
    expect(removed.querySelector('bdi[lang="en"]')?.textContent).toBe("a");
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Keep reviewed choices and adopt current content",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      screen
        .getAllByRole("group", { name: /^Role / })
        .map((group) => group.querySelector("legend bdi")?.textContent),
    ).toEqual(["b", "c", "d"]);
    expect(screen.queryByDisplayValue("Removed old entry")).toBeNull();
    expect(screen.getByDisplayValue("Retained entry")).not.toBeNull();
    expect(actions.post.mock.calls.filter((c) => c[0] === "save")).toHaveLength(
      0,
    );
  });
  it.each(["en", "he"] as const)(
    "isolates only role keys, office keys and member IDs as English in %s review",
    async (locale) => {
      const actions = ports(),
        bindings = [
          { role: "a", kind: "entered", entryId: id(5) },
          { role: "b", kind: "office", office: "hegemon" },
          { role: "c", kind: "member", membershipId: id(8) },
          { role: "d", kind: "member", membershipId: id(9) },
        ];
      actions.post.mockResolvedValue(
        response({
          ...delivery(),
          snapshot: {
            ...delivery().snapshot,
            draft: { ...metadata().draft, bindings },
          },
          enteredForms: { [id(5)]: { title: "Soror", pronouns: null } },
          current: {
            kind: "ready",
            contentSha256: "c".repeat(64),
            roles: bindings.map(({ role }) => ({
              role,
              title: true,
              grammar: false,
              officeBindable: true,
            })),
          },
        }),
      );
      actions.selected.mockResolvedValue({
        ok: true,
        templeId: id(2),
        members: [
          {
            membershipId: id(8),
            sortKey: "שם לדוגמה",
            displayName: "שם לדוגמה",
            nameTruncated: false,
            motto: "מוטו לדוגמה",
            mottoTruncated: false,
          },
        ],
      });
      render(
        <LocaleProvider
          locale={locale}
          messages={locale === "he" ? hebrew : english}
          policy="private"
        >
          <CeremonyEditor scope={scope} actions={actions} />
        </LocaleProvider>,
      );
      await screen.findByLabelText(
        locale === "he" ? "תווית אירוע הטקס" : "Ceremony label",
      );
      await screen.findByText("שם לדוגמה — מוטו לדוגמה");
      fireEvent.click(
        screen.getByRole("button", {
          name:
            locale === "he"
              ? "סקירת התוכן העדכני של מסמך הטקס"
              : "Review current ritual content",
        }),
      );
      const dialog = screen.getByRole("dialog"),
        rows = within(dialog).getAllByRole("listitem");
      expect(
        [...dialog.querySelectorAll('bdi[lang="en"]')].map(
          (e) => e.textContent,
        ),
      ).toEqual(["a", "b", "hegemon", "c", id(8), "d", id(9)]);
      for (const index of [0, 2, 3]) {
        const text = rows[index].querySelector("p bdi");
        expect(text?.getAttribute("lang")).toBeNull();
        expect(text?.getAttribute("dir")).toBeNull();
      }
      expect(rows[0].querySelector("p")?.textContent).toBe(
        locale === "he" ? "רשומת נוסח 1" : "Wording entry 1",
      );
      expect(rows[2].querySelector("p bdi")?.textContent).toBe(
        "שם לדוגמה — מוטו לדוגמה",
      );
      expect(rows[3].querySelector("p")?.textContent).toContain(
        locale === "he" ? "החברוּת אינה זמינה" : "Member unavailable",
      );
    },
  );
  it("requires explicit same-role hash adoption and lists unchanged fallbacks", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation) =>
      response(
        operation === "draft"
          ? {
              ...delivery(),
              current: { ...delivery().current, contentSha256: "c".repeat(64) },
            }
          : { ok: false, code: "UNAVAILABLE" },
      ),
    );
    await opened(actions);
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Review current ritual content" }),
    );
    expect(
      within(screen.getByRole("dialog")).getByText(/Unchanged ritual fallback/),
    ).not.toBeNull();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Keep reviewed choices and adopt current content",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    await waitFor(() =>
      expect(actions.post.mock.calls.some((c) => c[0] === "save")).toBe(true),
    );
    expect(
      actions.post.mock.calls.find((c) => c[0] === "save")?.[1],
    ).toMatchObject({ expectedContentSha256: "c".repeat(64) });
  });
});
describe("ceremony publication and scope recovery", () => {
  it("keeps the same publication ID across unknown content refusals and explicit same-head reload", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation) =>
      operation === "draft"
        ? response(delivery())
        : actions.post.mock.calls.filter((c) => c[0] === "publish").length === 1
          ? null
          : response({ ok: false, code: "CONTENT_CHANGED" }, 409),
    );
    await opened(actions);
    await confirmPublish();
    await screen.findByRole("button", {
      name: "Retry the identical publication",
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the identical publication" }),
    );
    await waitFor(() =>
      expect(
        actions.post.mock.calls.filter((c) => c[0] === "publish"),
      ).toHaveLength(2),
    );
    expect(
      screen.getByRole("button", { name: "Retry the identical publication" }),
    ).not.toBeNull();
    const first = actions.post.mock.calls.find((c) => c[0] === "publish")![1];
    await reload();
    await confirmPublish();
    await waitFor(() =>
      expect(
        actions.post.mock.calls.filter((c) => c[0] === "publish"),
      ).toHaveLength(3),
    );
    const calls = actions.post.mock.calls.filter((c) => c[0] === "publish");
    expect(calls[1][1]).toBe(first);
    expect(calls[2][1]).toEqual(first);
  });
  it("separates an acknowledged publication from a failed metadata refresh", async () => {
    const actions = ports();
    actions.privacy.mockRejectedValue(Error("synthetic metadata loss"));
    await opened(actions);
    await confirmPublish();
    await screen.findByText(
      /Publication was acknowledged, but the current draft could not be confirmed/,
    );
    expect(
      screen.queryByRole("button", { name: "Retry the identical publication" }),
    ).toBeNull();
    expect(
      disabled(
        screen.getByRole("button", { name: "Publish ceremony version" }),
      ),
    ).toBe(true);
    expect(
      disabled(
        screen.getByRole("button", {
          name: "Load current draft and discard mine",
        }),
      ),
    ).toBe(false);
  });
  it("lets explicit reload proceed while acknowledged metadata is still pending", async () => {
    const actions = ports(),
      held = deferred<ReturnType<typeof privacy>>();
    actions.privacy.mockReturnValue(held.promise);
    await opened(actions);
    await confirmPublish();
    await screen.findByText("Ceremony publication acknowledged.");
    await waitFor(() =>
      expect(
        disabled(
          screen.getByRole("button", {
            name: "Load current draft and discard mine",
          }),
        ),
      ).toBe(false),
    );
    actions.post.mockImplementation(async (operation) =>
      operation === "draft"
        ? response({
            ...delivery(),
            snapshot: {
              ...delivery().snapshot,
              headVersion: 5,
              latestRevision: 2,
            },
          })
        : response(published()),
    );
    await reload();
    await act(async () => held.resolve(privacy(6, 2)));
    expect(screen.queryByText(/Publication was acknowledged, but/)).toBeNull();
  });
  it("settles an unknown publication only on the receipt-first revision refusal", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation) =>
      operation === "draft"
        ? response(delivery())
        : actions.post.mock.calls.filter((c) => c[0] === "publish").length === 1
          ? null
          : response({ ok: false, code: "REVISION_CHANGED" }, 409),
    );
    await opened(actions);
    await confirmPublish();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Retry the identical publication",
      }),
    );
    await screen.findByText(/This publication did not complete/);
    expect(
      screen.queryByRole("button", { name: "Retry the identical publication" }),
    ).toBeNull();
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
  });
  it("hides private fields during session checking and keeps a late save uncertain until the identical retry", async () => {
    const actions = ports(),
      held = deferred<{ status: number; value: unknown } | null>();
    actions.post.mockImplementation(async (operation) =>
      operation === "draft" ? response(delivery()) : held.promise,
    );
    const result = await opened(actions);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Local private label" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    mocks.session.mockReturnValue({ isPending: true, data: undefined });
    result.rerender(<CeremonyEditor scope={scope} actions={actions} />);
    expect(screen.queryByLabelText("Ceremony label")).toBeNull();
    expect(
      actions.post.mock.calls.find((c) => c[0] === "save")?.[2].aborted,
    ).toBe(false);
    await act(async () =>
      held.resolve(
        response({
          ok: true,
          unchanged: false,
          snapshot: { ...metadata(5), label: "Local private label" },
        }),
      ),
    );
    expect(screen.queryByText("Ceremony draft saved.")).toBeNull();
    mocks.session.mockReturnValue(settled());
    result.rerender(<CeremonyEditor scope={scope} actions={actions} />);
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
    const first = actions.post.mock.calls.find((c) => c[0] === "save")![1];
    actions.post.mockImplementation(async () =>
      response({
        ok: true,
        unchanged: true,
        snapshot: { ...metadata(5), label: "Local private label" },
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the identical save" }),
    );
    await screen.findByText("Ceremony draft saved.");
    expect(actions.post.mock.calls.filter((c) => c[0] === "save")[1][1]).toBe(
      first,
    );
  });
  it("stopping a held response preserves mutation uncertainty and the native navigation warning", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation, _input, signal) =>
      operation === "draft"
        ? response(delivery())
        : new Promise((resolve) =>
            signal.addEventListener("abort", () => resolve(null), {
              once: true,
            }),
          ),
    );
    await opened(actions);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Local event" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Stop waiting for this response",
      }),
    );
    await screen.findByRole("button", { name: "Retry the identical save" });
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
  });
  it("blocks a selected off-page membership that the by-ID lookup says is missing", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation) =>
      response(
        operation === "draft"
          ? {
              ...delivery(),
              snapshot: {
                ...delivery().snapshot,
                draft: {
                  ...metadata().draft,
                  bindings: [
                    { role: "stolistes", kind: "member", membershipId: id(8) },
                  ],
                },
              },
            }
          : { ok: false, code: "UNAVAILABLE" },
      ),
    );
    await opened(actions);
    await screen.findByText(/This original membership is unavailable/);
    expect(actions.selected).toHaveBeenCalledWith({
      version: 1,
      expectedActorId: id(1),
      templeId: id(2),
      membershipIds: [id(8)],
    });
    expect(
      disabled(
        screen.getByRole("button", { name: "Publish ceremony version" }),
      ),
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "New label" },
    });
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(true);
  });
  it("acknowledges a withdrawn replay, requires reload after later erasure, and never republishes automatically", async () => {
    const actions = ports();
    let reads = 0;
    actions.post.mockImplementation(async (operation) =>
      operation === "draft"
        ? response(
            reads++ === 0
              ? {
                  ...delivery(),
                  snapshot: {
                    ...delivery().snapshot,
                    label: "Retained old label",
                  },
                }
              : {
                  ...delivery(),
                  snapshot: {
                    ...delivery().snapshot,
                    headVersion: 6,
                    latestRevision: 2,
                  },
                },
          )
        : actions.post.mock.calls.filter((c) => c[0] === "publish").length === 1
          ? null
          : response({ ...published(), withdrawn: true, replayed: true }),
    );
    await opened(actions);
    await confirmPublish();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Retry the identical publication",
      }),
    );
    await screen.findByText("Version 2 was already withdrawn.");
    await screen.findByText(
      /Publication was acknowledged, but the current draft could not be confirmed/,
    );
    expect(
      (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
    ).toBe("Retained old label");
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Retry the identical publication" }),
    ).toBeNull();
    await reload();
    expect(
      (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
    ).toBe("");
    const calls = actions.post.mock.calls.filter((c) => c[0] === "publish");
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toBe(calls[0][1]);
  });
  it("clears all private fields on account loss and ignores a late save acknowledgement", async () => {
    const actions = ports(),
      held = deferred<{ status: number; value: unknown } | null>();
    const initial = {
      ...delivery(),
      snapshot: { ...delivery().snapshot, label: "Synthetic private event" },
    };
    actions.post.mockImplementation(async (operation) =>
      operation === "draft" ? response(initial) : held.promise,
    );
    const result = await opened(actions);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Private local change" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    mocks.session.mockReturnValue(settled(id(9)));
    result.rerender(<CeremonyEditor scope={scope} actions={actions} />);
    expect(screen.queryByLabelText("Ceremony label")).toBeNull();
    await act(async () =>
      held.resolve(
        response({
          ok: true,
          unchanged: false,
          snapshot: { ...metadata(5), label: "Private local change" },
        }),
      ),
    );
    expect(screen.queryByDisplayValue("Private local change")).toBeNull();
    expect(screen.queryByText("Ceremony draft saved.")).toBeNull();
  });
});

function officeDefaults(
  roles = [{ role: "stolistes", office: "stolistes" as string | null }],
) {
  return response({
    ok: true,
    templeId: scope.templeId,
    ritualId: scope.ritualId,
    contentSha256: hash,
    roles,
  });
}
async function reviewDefaults() {
  const button = screen.getByRole("button", { name: "Review office defaults" });
  await waitFor(() => expect(disabled(button)).toBe(false));
  fireEvent.click(button);
  return screen.findByRole("dialog", { name: "Review office defaults" });
}
async function applyDefaults() {
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Apply reviewed office choices",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
describe("explicit local office-default application", () => {
  it("never loads automatically, previews before replacement, cancels without changes and applies without saving", async () => {
    const actions = ports();
    actions.defaults.mockResolvedValue(officeDefaults());
    await opened(actions);
    expect(actions.defaults).not.toHaveBeenCalled();
    let dialog = await reviewDefaults();
    expect(within(dialog).getByText("Current role choice")).not.toBeNull();
    expect(
      within(dialog).getByText("After applying office defaults"),
    ).not.toBeNull();
    expect(screen.queryByRole("textbox", { name: /^Office key/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("textbox", { name: /^Office key/ })).toBeNull();
    dialog = await reviewDefaults();
    expect(
      within(dialog).getAllByText("stolistes", { selector: 'bdi[lang="en"]' }),
    ).toHaveLength(2);
    await applyDefaults();
    expect(
      (screen.getByRole("textbox", { name: /^Office key/ }) as HTMLInputElement)
        .value,
    ).toBe("stolistes");
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(false);
    expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
    expect(actions.defaults.mock.calls[0][0]).toEqual({
      version: 1,
      expectedActorId: id(1),
      templeId: id(2),
      ritualId: id(3),
      locale: "en",
      expectedContentSha256: hash,
    });
  });
  it.each([false, true])(
    "keeps the existing %s dirty state and fields on a no-op",
    async (dirty) => {
      const actions = ports();
      actions.defaults.mockResolvedValue(
        officeDefaults([{ role: "stolistes", office: null }]),
      );
      await opened(actions);
      const label = screen.getByLabelText("Ceremony label");
      if (dirty)
        fireEvent.change(label, {
          target: { value: "Unsaved synthetic label" },
        });
      await waitFor(() =>
        expect(
          disabled(
            screen.getByRole("button", { name: "Review office defaults" }),
          ),
        ).toBe(false),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Review office defaults" }),
      );
      await screen.findByText("There are no office-default changes to apply.");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByLabelText("Ceremony label")).toBe(label);
      expect((label as HTMLInputElement).value).toBe(
        dirty ? "Unsaved synthetic label" : "",
      );
      expect(
        disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
      ).toBe(!dirty);
      expect(
        disabled(
          screen.getByRole("button", { name: "Publish ceremony version" }),
        ),
      ).toBe(dirty);
      expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
    },
  );
  it("shows previous and proposed choices with shifted entry numbers, keeps the candidate and drops only unreferenced draft wording", async () => {
    const actions = ports();
    const bindings = [
      { role: "candidate", kind: "entered", entryId: id(6) },
      { role: "stolistes", kind: "entered", entryId: id(5) },
    ];
    actions.post.mockResolvedValue(
      response({
        ...delivery(),
        snapshot: {
          ...delivery().snapshot,
          draft: { ...metadata().draft, bindings },
        },
        enteredForms: {
          [id(5)]: { title: "Removed officer wording", pronouns: null },
          [id(6)]: { title: "Retained candidate wording", pronouns: null },
        },
        current: {
          kind: "ready",
          contentSha256: hash,
          roles: bindings.map(({ role }) => ({
            role,
            title: true,
            grammar: false,
            officeBindable: role !== "candidate",
          })),
        },
      }),
    );
    actions.defaults.mockResolvedValue(
      officeDefaults([
        { role: "candidate", office: null },
        { role: "stolistes", office: "stolistes" },
      ]),
    );
    await opened(actions);
    const dialog = await reviewDefaults(),
      rows = within(dialog).getAllByRole("listitem");
    expect(rows[0].textContent).toContain(
      "Keep this choice: no office default",
    );
    expect(rows[0].textContent).toContain("Wording entry 2");
    expect(rows[0].textContent).toContain(
      "Wording entry 1 (Previously wording entry 2)",
    );
    expect(rows[1].textContent).toContain("Wording entry 1");
    expect(rows[1].textContent).toContain(
      "Replace this choice with an office default",
    );
    expect(
      within(dialog).getByText("Draft wording entries to remove: 1"),
    ).not.toBeNull();
    expect(
      within(dialog).getByText(/does not erase its retained copies/),
    ).not.toBeNull();
    await applyDefaults();
    expect(screen.queryByDisplayValue("Removed officer wording")).toBeNull();
    expect(
      screen.getByDisplayValue("Retained candidate wording"),
    ).not.toBeNull();
    expect(
      screen.getByRole("group", { name: /^Role 1 of 2:/ }).textContent,
    ).toContain("Wording entry 1");
    expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
  });
  it("applies the exact point-in-time mapping it displayed when the mapping later changes", async () => {
    const actions = ports();
    actions.defaults.mockResolvedValue(officeDefaults());
    await opened(actions);
    await reviewDefaults();
    actions.defaults.mockResolvedValue(
      officeDefaults([{ role: "stolistes", office: "sentinel" }]),
    );
    await applyDefaults();
    expect(
      (screen.getByRole("textbox", { name: /^Office key/ }) as HTMLInputElement)
        .value,
    ).toBe("stolistes");
    expect(actions.defaults).toHaveBeenCalledOnce();
  });
  it.each(["office", "member"] as const)(
    "shows an incomplete previous %s choice and can replace it without requiring a valid Save first",
    async (kind) => {
      const actions = ports();
      // Empty choices are local editor states, so begin valid then select the incomplete source.
      actions.post.mockResolvedValue(
        response({
          ...delivery(),
          snapshot: {
            ...delivery().snapshot,
            draft: {
              ...metadata().draft,
              bindings: [{ role: "customSpeaker", kind: "fallback" }],
            },
          },
          current: {
            kind: "ready",
            contentSha256: hash,
            roles: [
              {
                role: "customSpeaker",
                title: true,
                grammar: false,
                officeBindable: true,
              },
            ],
          },
        }),
      );
      actions.defaults.mockResolvedValue(
        officeDefaults([{ role: "customSpeaker", office: "sentinel" }]),
      );
      await opened(actions);
      fireEvent.mouseDown(
        screen.getByRole("combobox", { name: "Participant source" }),
      );
      fireEvent.click(
        within(screen.getByRole("listbox")).getByRole("option", {
          name:
            kind === "office"
              ? "Office at the performance time"
              : "Current temple member",
        }),
      );
      expect(
        disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
      ).toBe(true);
      const dialog = await reviewDefaults();
      expect(
        within(dialog).getByText(
          kind === "office"
            ? "No office key entered"
            : "Choose a current member",
        ),
      ).not.toBeNull();
      await applyDefaults();
      expect(
        (
          screen.getByRole("textbox", {
            name: /^Office key/,
          }) as HTMLInputElement
        ).value,
      ).toBe("sentinel");
      expect(
        disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
      ).toBe(false);
    },
  );
  it.each(["MAPPING_STALE", "INVALID_MAPPING"] as const)(
    "leaves manual edits usable after %s and links to the existing mapping editor",
    async (code) => {
      const actions = ports();
      actions.defaults.mockResolvedValue(
        response({ ok: false, code }, code === "MAPPING_STALE" ? 409 : 422),
      );
      await opened(actions);
      fireEvent.change(screen.getByLabelText("Ceremony label"), {
        target: { value: "Unsaved choice" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Review office defaults" }),
      );
      const link = await screen.findByRole("link", {
        name: "Review temple office mapping",
      });
      expect(link.getAttribute("href")).toBe(
        `/temples/admin/${id(2)}/ritual-defaults/${id(3)}`,
      );
      expect(
        (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
      ).toBe("Unsaved choice");
      expect(
        disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
      ).toBe(false);
      expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
    },
  );
  it("treats Stop waiting as a safe read failure, leaving edits usable without mutation retries", async () => {
    const actions = ports();
    actions.defaults.mockImplementation(
      async (_input, signal) =>
        await new Promise((resolve) =>
          signal.addEventListener("abort", () => resolve(null), { once: true }),
        ),
    );
    await opened(actions);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Unsaved choice" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Review office defaults" }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Stop waiting for this response",
      }),
    );
    await screen.findByText(/Office defaults could not be loaded/);
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(false);
    expect(
      screen.queryByRole("button", { name: /Retry the identical/ }),
    ).toBeNull();
    expect(
      (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
    ).toBe("Unsaved choice");
  });
  it.each([
    "CONTENT_CHANGED",
    "UNSUPPORTED_CONTENT",
    "INVALID_CONTENT",
  ] as const)(
    "requires explicit reload after %s without refreshing or rebasing local fields",
    async (code) => {
      const actions = ports();
      actions.defaults.mockResolvedValue(
        response({ ok: false, code }, code === "CONTENT_CHANGED" ? 409 : 422),
      );
      await opened(actions);
      fireEvent.change(screen.getByLabelText("Ceremony label"), {
        target: { value: "Old local label" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Review office defaults" }),
      );
      await screen.findByText(
        /The ritual, membership choices or saved draft changed/,
      );
      expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(true);
      expect(
        (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
      ).toBe("Old local label");
      expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
      await reload();
      expect(
        (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
      ).toBe("");
    },
  );
  it("ignores an aborted read that returns after session checking and revalidation, without reviving its preview", async () => {
    const actions = ports(),
      held = deferred<Awaited<ReturnType<typeof actions.defaults>>>();
    actions.defaults.mockReturnValue(held.promise);
    const result = await opened(actions);
    fireEvent.click(
      screen.getByRole("button", { name: "Review office defaults" }),
    );
    await screen.findByText("Waiting for the response…");
    const signal = actions.defaults.mock.calls[0][1];
    mocks.session.mockReturnValue({ isPending: true, data: null });
    result.rerender(<CeremonyEditor scope={scope} actions={actions} />);
    expect(screen.queryByLabelText("Ceremony label")).toBeNull();
    expect(signal.aborted).toBe(true);
    mocks.session.mockReturnValue(settled());
    result.rerender(<CeremonyEditor scope={scope} actions={actions} />);
    await act(async () => held.resolve(officeDefaults()));
    await screen.findByText(/Office defaults could not be loaded/);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(disabled(screen.getByLabelText("Ceremony label"))).toBe(false);
  });
  it("clears scope on access loss and ignores a later successful read", async () => {
    const actions = ports(),
      held = deferred<Awaited<ReturnType<typeof actions.defaults>>>();
    actions.defaults.mockReturnValue(held.promise);
    const result = await opened(actions);
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Private local label" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Review office defaults" }),
    );
    await screen.findByText("Waiting for the response…");
    mocks.session.mockReturnValue(settled(id(9)));
    result.rerender(<CeremonyEditor scope={scope} actions={actions} />);
    await act(async () => held.resolve(officeDefaults()));
    expect(screen.queryByLabelText("Ceremony label")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Private local label")).toBeNull();
  });
  it("allows an ordinary local Apply after a known publication refusal without publishing again", async () => {
    const actions = ports();
    actions.post.mockImplementation(async (operation) =>
      operation === "draft"
        ? response(delivery())
        : response({ ok: false, code: "INVALID_REQUEST" }, 400),
    );
    actions.defaults.mockResolvedValue(officeDefaults());
    await opened(actions);
    await confirmPublish();
    await screen.findByText(/This operation could not be completed/);
    await reviewDefaults();
    await applyDefaults();
    expect(actions.post.mock.calls.map((c) => c[0])).toEqual([
      "draft",
      "publish",
    ]);
    expect(
      disabled(screen.getByRole("button", { name: "Save ceremony draft" })),
    ).toBe(false);
  });
  it.each(["save", "publish"] as const)(
    "never issues a defaults read while %s is uncertain",
    async (operation) => {
      const actions = ports();
      actions.post.mockImplementation(async (op) =>
        op === "draft" ? response(delivery()) : null,
      );
      await opened(actions);
      if (operation === "save") {
        fireEvent.change(screen.getByLabelText("Ceremony label"), {
          target: { value: "Unknown local save" },
        });
        fireEvent.click(
          screen.getByRole("button", { name: "Save ceremony draft" }),
        );
        await screen.findByRole("button", { name: "Retry the identical save" });
      } else {
        await confirmPublish();
        await screen.findByRole("button", {
          name: "Retry the identical publication",
        });
      }
      const button = screen.getByRole("button", {
        name: "Review office defaults",
      });
      expect(disabled(button)).toBe(true);
      fireEvent.click(button);
      expect(actions.defaults).not.toHaveBeenCalled();
    },
  );
  it("shows the Hebrew before/after review with shifted entries and correctly isolated member names and IDs", async () => {
    const actions = ports(),
      bindings = [
        { role: "candidate", kind: "entered", entryId: id(6) },
        { role: "hegemon", kind: "entered", entryId: id(5) },
        { role: "stolistes", kind: "member", membershipId: id(8) },
      ];
    actions.post.mockResolvedValue(
      response({
        ...delivery(),
        snapshot: {
          ...delivery().snapshot,
          draft: { ...metadata().draft, bindings },
        },
        enteredForms: {
          [id(5)]: { title: "Frater", pronouns: null },
          [id(6)]: { title: "Soror", pronouns: null },
        },
        current: {
          kind: "ready",
          contentSha256: hash,
          roles: bindings.map(({ role }) => ({
            role,
            title: true,
            grammar: false,
            officeBindable: role !== "candidate",
          })),
        },
      }),
    );
    actions.selected.mockResolvedValue({
      ok: true,
      templeId: id(2),
      members: [
        {
          membershipId: id(8),
          sortKey: "שם לדוגמה",
          displayName: "שם לדוגמה",
          nameTruncated: false,
          motto: "מוטו לדוגמה",
          mottoTruncated: false,
        },
      ],
    });
    actions.defaults.mockResolvedValue(
      officeDefaults([
        { role: "candidate", office: null },
        { role: "hegemon", office: "hegemon" },
        { role: "stolistes", office: "stolistes" },
      ]),
    );
    render(
      <LocaleProvider locale="he" messages={hebrew} policy="private">
        <CeremonyEditor scope={scope} actions={actions} />
      </LocaleProvider>,
    );
    await screen.findByLabelText("תווית אירוע הטקס");
    await screen.findByText("שם לדוגמה — מוטו לדוגמה");
    fireEvent.click(
      screen.getByRole("button", { name: "סקירת ברירות המחדל של המשרות" }),
    );
    const dialog = await screen.findByRole("dialog", {
        name: "סקירת ברירות המחדל של המשרות",
      }),
      rows = within(dialog).getAllByRole("listitem");
    expect(rows[0].textContent).toContain("רשומת נוסח 1 (קודם: רשומת נוסח 2)");
    expect(rows[2].textContent).toContain("שם לדוגמה — מוטו לדוגמה");
    expect(
      [...dialog.querySelectorAll('bdi[lang="en"]')].map((n) => n.textContent),
    ).toEqual([
      "candidate",
      "hegemon",
      "hegemon",
      "stolistes",
      id(8),
      "stolistes",
    ]);
    const name = within(dialog).getByText("שם לדוגמה — מוטו לדוגמה", {
      selector: "bdi",
    });
    expect(name.getAttribute("lang")).toBeNull();
    expect(name.getAttribute("dir")).toBeNull();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "החלת בחירות המשרות שנסקרו" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      await screen.findByText(
        "בחירות המשרות עודכנו כאן. שמירת הטיוטה של אירוע הטקס תשמור גם אותן.",
      ),
    ).not.toBeNull();
    expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
  });
  it("invalidates a preview if the local View changes before confirmation", async () => {
    const actions = ports();
    actions.defaults.mockResolvedValue(officeDefaults());
    await opened(actions);
    await reviewDefaults();
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Newer local view" },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("textbox", { name: /^Office key/ })).toBeNull();
    expect(
      (screen.getByLabelText("Ceremony label") as HTMLInputElement).value,
    ).toBe("Newer local view");
    expect(actions.post.mock.calls.map((c) => c[0])).toEqual(["draft"]);
  });
  it("clears local office hints at Save and Publish instead of contradicting the acknowledged state", async () => {
    const actions = ports();
    actions.defaults.mockResolvedValue(officeDefaults());
    await opened(actions);
    await reviewDefaults();
    await applyDefaults();
    expect(
      screen.getByText(
        "Office choices updated here. Save the ceremony draft to store them.",
      ),
    ).not.toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Save ceremony draft" }),
    );
    await screen.findByText("Ceremony draft saved.");
    expect(
      screen.queryByText(
        "Office choices updated here. Save the ceremony draft to store them.",
      ),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Review office defaults" }),
    );
    await screen.findByText("There are no office-default changes to apply.");
    await confirmPublish();
    await screen.findByText("Ceremony publication acknowledged.");
    expect(
      screen.queryByText("There are no office-default changes to apply."),
    ).toBeNull();
  });
  it("clears no-op hints on manual edits while keeping mapping warnings available", async () => {
    const actions = ports();
    actions.defaults.mockResolvedValue(
      officeDefaults([{ role: "stolistes", office: null }]),
    );
    await opened(actions);
    fireEvent.click(
      screen.getByRole("button", { name: "Review office defaults" }),
    );
    await screen.findByText("There are no office-default changes to apply.");
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Changed locally" },
    });
    expect(
      screen.queryByText("There are no office-default changes to apply."),
    ).toBeNull();
    actions.defaults.mockResolvedValue(
      response({ ok: false, code: "MAPPING_STALE" }, 409),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Review office defaults" }),
    );
    await screen.findByRole("link", { name: "Review temple office mapping" });
    fireEvent.change(screen.getByLabelText("Ceremony label"), {
      target: { value: "Still local" },
    });
    expect(
      screen.getByRole("link", { name: "Review temple office mapping" }),
    ).not.toBeNull();
  });
  it.each([
    ["NOT_AUTHENTICATED", 401],
    ["ACCOUNT_CHANGED", 409],
    ["NOT_FOUND", 404],
  ] as const)(
    "retires private state when the defaults read itself returns %s",
    async (code, status) => {
      const actions = ports();
      actions.defaults.mockResolvedValue(response({ ok: false, code }, status));
      await opened(actions);
      fireEvent.change(screen.getByLabelText("Ceremony label"), {
        target: { value: "Private pending label" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Review office defaults" }),
      );
      await screen.findByText(/Your account or access changed/);
      expect(screen.queryByLabelText("Ceremony label")).toBeNull();
      expect(screen.queryByDisplayValue("Private pending label")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );
});
