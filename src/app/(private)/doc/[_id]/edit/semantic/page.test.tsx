import { beforeEach, expect, it, vi } from "vitest";
import ParticipantEditorShell from "@/app/doc/[_id]/edit/semantic/ParticipantEditorShell";
import SemanticEditorShell from "@/app/doc/[_id]/edit/semantic/SemanticEditorShell";
import SemanticEditPage from "./page";

const state = vi.hoisted(() => ({
  enabled: false,
  actor: vi.fn(),
  current: vi.fn(),
  rendered: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: state.actor }));
vi.mock("@/doc/sqlEditorRuntime", () => ({
  get SEMANTIC_SOURCE_V2_ENABLED() {
    return state.enabled;
  },
}));
vi.mock("@/doc/sqlRuntime", () => ({
  resolveSqlRitualRouteId: async () => "ritual",
  sqlRitualReader: {
    getCurrentSource: state.current,
    getRendered: state.rendered,
  },
}));
vi.mock("@/i18n/server", () => ({ privateUiMetadata: vi.fn() }));
vi.mock("@/app/doc/[_id]/edit/semantic/ParticipantEditorShell", () => ({
  default: () => null,
}));
vi.mock("@/app/doc/[_id]/edit/semantic/SemanticEditorShell", () => ({
  default: () => null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.enabled = true;
  state.actor.mockResolvedValue("actor");
});
async function open(
  version: string,
  upgrade?: string | string[],
  canEdit = true,
) {
  state.current.mockResolvedValue({
    ritual: { canEdit, title: "Synthetic" },
    currentRevisionId: "revision",
    version: 3,
    revision: {
      sourceFormat: "magickli-semantic-json",
      sourceFormatVersion: version,
      source:
        version === "1"
          ? JSON.stringify({
              format: "magickli-ritual",
              version: 1,
              nodes: [{ kind: "text", text: "Synthetic" }],
            })
          : "private source",
    },
  });
  return SemanticEditPage({
    params: Promise.resolve({ _id: "alias" }),
    searchParams: Promise.resolve({ upgrade }),
  });
}
it("keeps ordinary v1 sessions on the existing editor until explicit review", async () => {
  for (const query of [undefined, "0", ["1", "1"]]) {
    const page = await open("1", query);
    expect(page.type).toBe(SemanticEditorShell);
    expect(page.props.canReviewUpgrade).toBe(true);
  }
});
it("mounts the verified editor with only identity and revision for a review or a v2 head", async () => {
  for (const page of [await open("1", "1"), await open("2")]) {
    expect(page.type).toBe(ParticipantEditorShell);
    expect(page.props).toEqual({
      ownerId: "actor",
      ritualId: "ritual",
      generation: "revision",
    });
  }
});
it("disallows upgrade by URL when rolled back and never passes v2 to v1", async () => {
  state.enabled = false;
  const page = await open("1", "1");
  expect(page.type).toBe(SemanticEditorShell);
  expect(page.props.canReviewUpgrade).toBe(false);
  const unsupported = await open("2", "1");
  expect(unsupported.type).not.toBe(SemanticEditorShell);
  expect(unsupported.type).not.toBe(ParticipantEditorShell);
});
it("fails closed on future versions, denied editing and signed-out visits", async () => {
  const future = await open("3", "1");
  const denied = await open("2", "1", false);
  state.actor.mockResolvedValue(null);
  for (const page of [future, denied, await open("2")]) {
    expect(page.type).not.toBe(ParticipantEditorShell);
    expect(page.type).not.toBe(SemanticEditorShell);
  }
  expect(state.rendered).not.toHaveBeenCalled();
});
