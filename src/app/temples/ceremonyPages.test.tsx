// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "../(private)/temples/[templeId]/participant-settings/[membershipId]/page";
import PrivacyPage from "../(private)/temples/admin/[_id]/ceremonies/[ceremonyId]/page";
import CreatePage from "../(private)/temples/admin/[_id]/ceremonies/new/[ritualId]/page";
import ChooserPage from "../(private)/temples/admin/[_id]/ceremonies/new/page";
import ListPage from "../(private)/temples/admin/[_id]/ceremonies/page";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  settings: vi.fn(),
  consent: vi.fn(),
  choices: vi.fn(),
  list: vi.fn(),
  prepare: vi.fn(),
  privacy: vi.fn(),
  settingsPanel: vi.fn(),
  consentPanel: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: {} }));
vi.mock("@/i18n/server", () => ({ privateUiMetadata: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound() {
    throw Error("SYNTHETIC_NOT_FOUND");
  },
}));
vi.mock("@/temples/participantSettingsSql", () => ({
  createSqlParticipantSettingsService: () => ({ read: mocks.settings }),
}));
vi.mock("@/temples/ceremonyConsentSql", () => ({
  createSqlCeremonyConsentService: () => ({ read: mocks.consent }),
}));
vi.mock("@/temples/ritualOfficeMappingChooserSql", () => ({
  readRitualOfficeMappingChoices: mocks.choices,
}));
vi.mock("./ceremonyAdminActions", () => ({
  listCeremoniesAction: mocks.list,
  prepareCeremonyCreateAction: mocks.prepare,
  readCeremonyPrivacyAction: mocks.privacy,
}));
vi.mock("./ParticipantSettingsEditor", () => ({
  ParticipantSettingsEditor: (props: unknown) => {
    mocks.settingsPanel(props);
    return <div data-synthetic="settings-panel" />;
  },
}));
vi.mock("./CeremonyConsentPanel", () => ({
  CeremonyConsentPanel: (props: unknown) => {
    mocks.consentPanel(props);
    return <div data-synthetic="consent-panel" />;
  },
}));
vi.mock("./CeremonyList", () => ({
  CeremonyList: () => <div data-synthetic="list-panel" />,
}));
vi.mock("./CeremonyCreateForm", () => ({
  CeremonyCreateForm: () => <div data-synthetic="create-panel" />,
}));
vi.mock("./CeremonyPrivacyPanel", () => ({
  CeremonyPrivacyPanel: () => <div data-synthetic="privacy-panel" />,
}));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const settings = () => ({
  ok: true,
  snapshot: {
    templeName: "Synthetic temple",
    templeId: id(2),
    membershipId: id(5),
    revision: 0,
    locale: "en",
    title: null,
    pronouns: null,
  },
});
const consent = () => ({
  ok: true,
  unchanged: true,
  snapshot: {
    templeId: id(2),
    membershipId: id(5),
    revision: 0,
    allowed: false,
    noticeVersion: null,
  },
});
const fail = { ok: false, code: "UNAVAILABLE" };
const self = (temple = id(2), membership = id(5)) =>
  SettingsPage({
    params: Promise.resolve({ templeId: temple, membershipId: membership }),
  });
const list = (temple = id(2)) =>
  ListPage({ params: Promise.resolve({ _id: temple }) });
const choose = (temple = id(2), after?: string | string[]) =>
  ChooserPage({
    params: Promise.resolve({ _id: temple }),
    searchParams: Promise.resolve({ after }),
  });
const create = (temple = id(2), ritual = id(3)) =>
  CreatePage({ params: Promise.resolve({ _id: temple, ritualId: ritual }) });
const privacy = (temple = id(2), ceremony = id(4)) =>
  PrivacyPage({
    params: Promise.resolve({ _id: temple, ceremonyId: ceremony }),
  });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(id(1));
  mocks.settings.mockResolvedValue(settings());
  mocks.consent.mockResolvedValue(consent());
  mocks.list.mockResolvedValue(fail);
  mocks.prepare.mockResolvedValue(fail);
  mocks.privacy.mockResolvedValue(fail);
  mocks.choices.mockResolvedValue({ rituals: [], nextCursor: null });
});
describe("independent settings and consent server composition", () => {
  it("opens both independently with the same verified actor and original enrollment", async () => {
    const html = renderToStaticMarkup(await self());
    expect(html).toContain("Synthetic temple");
    expect(html).toContain('data-synthetic="settings-panel"');
    expect(html).toContain('data-synthetic="consent-panel"');
    expect(html).toContain(
      "Keeping copies in published ceremonies is a separate choice",
    );
    expect(mocks.consent.mock.calls[0][0]).toEqual({
      version: 1,
      expectedActorId: id(1),
      templeId: id(2),
      membershipId: id(5),
    });
  });
  it("still renders consent and its notice when settings fail", async () => {
    mocks.settings.mockRejectedValue(Error("synthetic settings failure"));
    const html = renderToStaticMarkup(await self());
    expect(html).not.toContain("Synthetic temple");
    expect(html).toContain("Keeping copies in published ceremonies");
    expect(html).toContain("consent-panel");
    expect(mocks.settingsPanel.mock.calls[0][0].initial).toEqual(fail);
    expect(mocks.consentPanel.mock.calls[0][0].initial.ok).toBe(true);
  });
  it("still renders settings and the consent panel's independent reload on consent failure", async () => {
    mocks.consent.mockRejectedValue(Error("synthetic consent failure"));
    const html = renderToStaticMarkup(await self());
    expect(html).toContain("Synthetic temple");
    expect(mocks.settingsPanel.mock.calls[0][0].initial.ok).toBe(true);
    expect(mocks.consentPanel.mock.calls[0][0].initial).toEqual(fail);
  });
  it("renders one generic alert when both reads fail, without either panel", async () => {
    mocks.settings.mockResolvedValue(fail);
    mocks.consent.mockResolvedValue(fail);
    const html = renderToStaticMarkup(await self());
    expect(html.match(/role="alert"/g)).toHaveLength(1);
    expect(mocks.settingsPanel).not.toHaveBeenCalled();
    expect(mocks.consentPanel).not.toHaveBeenCalled();
    expect(html).toContain("Reload participant settings");
  });
});
describe("canonical private ceremony pages", () => {
  it.each(["temple-slug", "019B085A-0000-7000-8000-000000000002"])(
    "rejects alias %s before authentication or database calls",
    async (alias) => {
      for (const call of [
        () => self(alias),
        () => self(id(2), alias),
        () => list(alias),
        () => choose(alias),
        () => create(alias),
        () => create(id(2), alias),
        () => privacy(alias),
        () => privacy(id(2), alias),
      ])
        await expect(call()).rejects.toThrow("SYNTHETIC_NOT_FOUND");
      expect(mocks.actor).not.toHaveBeenCalled();
    },
  );
  it("rejects query arrays and noncanonical chooser cursors", async () => {
    await expect(choose(id(2), [id(3)])).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    await expect(choose(id(2), "bad")).rejects.toThrow("SYNTHETIC_NOT_FOUND");
    expect(mocks.choices).not.toHaveBeenCalled();
  });
  it("renders sign-in without calling any private service", async () => {
    mocks.actor.mockResolvedValue(null);
    for (const call of [self, list, choose, create, privacy])
      expect(renderToStaticMarkup(await call())).toContain(
        "/signin?callbackURL=",
      );
    for (const fn of [
      mocks.settings,
      mocks.consent,
      mocks.list,
      mocks.prepare,
      mocks.privacy,
      mocks.choices,
    ])
      expect(fn).not.toHaveBeenCalled();
  });
  it("does not serialize a privacy response into the wrong route temple", async () => {
    mocks.privacy.mockResolvedValue({
      ok: true,
      snapshot: { templeId: id(9) },
    });
    await expect(privacy()).rejects.toThrow("SYNTHETIC_NOT_FOUND");
  });
  it("uses the shared chooser and escapes untrusted title decorations", async () => {
    mocks.choices.mockResolvedValue({
      rituals: [{ id: id(3), title: "<img src=x onerror=synthetic>" }],
      nextCursor: id(3),
    });
    const html = renderToStaticMarkup(await choose(id(2), id(6)));
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain(`/ceremonies/new/${id(3)}`);
    expect(mocks.choices.mock.calls[0].slice(2)).toEqual([id(2), id(6)]);
  });
});
