// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EditorPage from "../(private)/temples/admin/[_id]/ritual-defaults/[ritualId]/page";
import ChooserPage from "../(private)/temples/admin/[_id]/ritual-defaults/page";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  choices: vi.fn(),
  open: vi.fn(),
  editor: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: {} }));
vi.mock("@/i18n/server", () => ({ privateUiMetadata: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("SYNTHETIC_NOT_FOUND");
  },
}));
vi.mock("@/temples/ritualOfficeMappingChooserSql", () => ({
  readRitualOfficeMappingChoices: mocks.choices,
}));
vi.mock("@/temples/ritualOfficeMappingSql", () => ({
  createSqlRitualOfficeMappingService: () => ({ openCurrent: mocks.open }),
}));
vi.mock("./RitualOfficeMappingEditor", () => ({
  RitualOfficeMappingEditor: (props: unknown) => {
    mocks.editor(props);
    return <div data-synthetic="mapping-editor" />;
  },
}));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const choose = (temple = id(2), after?: string | string[]) =>
  ChooserPage({
    params: Promise.resolve({ _id: temple }),
    searchParams: Promise.resolve({ after }),
  });
const edit = (temple = id(2), ritual = id(3)) =>
  EditorPage({ params: Promise.resolve({ _id: temple, ritualId: ritual }) });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(id(1));
  mocks.choices.mockResolvedValue({ rituals: [], nextCursor: null });
  mocks.open.mockResolvedValue({ ok: false, code: "UNSUPPORTED_CONTENT" });
});
describe("canonical private mapping pages", () => {
  it.each(["a-slug", "019B085A-0000-7000-8000-000000000002", "bad"])(
    "refuses temple alias %s before service access",
    async (temple) => {
      await expect(choose(temple)).rejects.toThrow("SYNTHETIC_NOT_FOUND");
      await expect(edit(temple)).rejects.toThrow("SYNTHETIC_NOT_FOUND");
      expect(mocks.actor).not.toHaveBeenCalled();
      expect(mocks.open).not.toHaveBeenCalled();
    },
  );
  it("rejects cursor arrays and noncanonical ritual IDs rather than making aliases", async () => {
    await expect(choose(id(2), [id(3)])).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    await expect(edit(id(2), "ritual-slug")).rejects.toThrow(
      "SYNTHETIC_NOT_FOUND",
    );
    expect(mocks.choices).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });
  it("shows sign-in without opening data and retains only canonical callback IDs", async () => {
    mocks.actor.mockResolvedValue(null);
    const chooser = renderToStaticMarkup(await choose()),
      editor = renderToStaticMarkup(await edit());
    expect(chooser).toContain("/signin?callbackURL=%2Ftemples%2Fadmin%2F");
    expect(editor).toContain("/signin?callbackURL=%2Ftemples%2Fadmin%2F");
    expect(mocks.choices).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });
  it("uses fresh selected-temple chooser authority and escapes hostile title metadata", async () => {
    mocks.choices.mockResolvedValue({
      rituals: [{ id: id(3), title: '<img src=x onerror="synthetic">' }],
      nextCursor: id(3),
    });
    const html = renderToStaticMarkup(await choose(id(2), id(4)));
    expect(mocks.choices.mock.calls[0].slice(2)).toEqual([id(2), id(4)]);
    expect(html).toContain("&lt;img");
    expect(html).not.toContain('<img src="x"');
    expect(html).toContain(`/temples/admin/${id(2)}/ritual-defaults/${id(3)}`);
    expect(html).toContain(`?after=${id(3)}`);
  });
  it.each(["INVALID_REQUEST", "NOT_FOUND"])(
    "uses notFound for %s",
    async (code) => {
      mocks.open.mockResolvedValue({ ok: false, code });
      await expect(edit()).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    },
  );
  it.each([
    "UNSUPPORTED_CONTENT",
    "INVALID_CONTENT",
    "INVALID_MAPPING",
    "UNAVAILABLE",
    "ACCOUNT_CHANGED",
  ])("does not expose an editing/reset form for %s", async (code) => {
    mocks.open.mockResolvedValue({ ok: false, code });
    const html = renderToStaticMarkup(await edit());
    expect(html).toContain("cannot be opened for editing");
    expect(mocks.editor).not.toHaveBeenCalled();
  });
  it("opens current state with only the session-bound five-field request", async () => {
    const initial = { ok: true, snapshot: { version: 1 } };
    mocks.open.mockResolvedValue(initial);
    renderToStaticMarkup(await edit());
    const scope = {
      version: 1,
      expectedActorId: id(1),
      templeId: id(2),
      ritualId: id(3),
      locale: "en",
    };
    expect(mocks.open).toHaveBeenCalledWith(scope);
    expect(mocks.editor).toHaveBeenCalledWith({ scope, initial });
  });
});
