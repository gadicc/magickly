// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  privacy: vi.fn(),
  editor: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/app/temples/ceremonyAdminActions", () => ({
  readCeremonyPrivacyAction: mocks.privacy,
}));
vi.mock("@/i18n/server", () => ({ privateUiMetadata: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Error("SYNTHETIC_NOT_FOUND");
  },
}));
vi.mock("@/app/temples/CeremonyEditor", () => ({
  CeremonyEditor: (props: unknown) => {
    mocks.editor(props);
    return <div>synthetic editor</div>;
  },
}));

import Page from "../(private)/temples/admin/[_id]/ceremonies/[ceremonyId]/draft/page";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const render = (_id = id(2), ceremonyId = id(4)) =>
  Page({ params: Promise.resolve({ _id, ceremonyId }) });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.actor.mockResolvedValue(id(1));
  mocks.privacy.mockResolvedValue({
    ok: true,
    snapshot: {
      templeId: id(2),
      ritualId: id(3),
      ceremonyId: id(4),
      label: "synthetic private metadata must not be serialized",
    },
    revisions: [],
    title: null,
  });
});
describe("private ceremony editor page", () => {
  it("refuses noncanonical temple/event parameters before auth or SQL", async () => {
    await expect(render("slug")).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    await expect(render(id(2), "alias")).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    expect(mocks.actor).not.toHaveBeenCalled();
  });
  it("renders sign-in without reading private metadata", async () => {
    mocks.actor.mockResolvedValue(null);
    expect(renderToStaticMarkup(await render())).toContain(
      "/signin?callbackURL=",
    );
    expect(mocks.privacy).not.toHaveBeenCalled();
    expect(mocks.editor).not.toHaveBeenCalled();
  });
  it("passes only exact authenticated IDs to the client, without label/history/forms", async () => {
    const html = renderToStaticMarkup(await render());
    expect(mocks.privacy).toHaveBeenCalledWith({
      version: 1,
      expectedActorId: id(1),
      ceremonyId: id(4),
      afterRevision: 0,
    });
    expect(mocks.editor).toHaveBeenCalledWith({
      scope: {
        version: 1,
        expectedActorId: id(1),
        templeId: id(2),
        ceremonyId: id(4),
        ritualId: id(3),
      },
    });
    expect(html).not.toContain("synthetic private metadata");
  });
  it("never mounts the editor with metadata from another temple", async () => {
    mocks.privacy.mockResolvedValue({
      ok: true,
      snapshot: { templeId: id(9), ritualId: id(3) },
    });
    await expect(render()).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    expect(mocks.editor).not.toHaveBeenCalled();
  });
  it("keeps independent privacy navigation available on a transient opening failure", async () => {
    mocks.privacy.mockResolvedValue({ ok: false, code: "UNAVAILABLE" });
    const html = renderToStaticMarkup(await render());
    expect(html).toContain("Ceremony privacy controls");
    expect(mocks.editor).not.toHaveBeenCalled();
  });
});
