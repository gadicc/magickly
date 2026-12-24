import { createHash } from "node:crypto";
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
  Suspense,
} from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicProjectionOverflowJson } from "../../tests/fixtures/public-ritual-projection";
import {
  assertPublicReadContract,
  PUBLIC_LEGACY_JSON,
  publicReadContractCases,
  publicReadFake,
  publicReadId,
} from "../../tests/fixtures/public-ritual-reading";
import { publicReadingGeneration } from "./publicReadingV2";
import { projectPublicRitualV2 } from "./publicRitualV2Projection";
import { parseRitualRouteIdentity } from "./ritualRouteIdentity";

vi.mock("server-only", () => ({}));
const runtime = vi.hoisted(() => ({
  getRendered: vi.fn(),
  resolve: vi.fn(),
  deleted: vi.fn(),
  locale: vi.fn(),
}));
vi.mock("@/doc/sqlRuntime", () => ({
  publicSqlRenderedReader: { getRendered: runtime.getRendered },
  resolveSqlRitualRouteId: runtime.resolve,
  isDeletedPublicSqlRitual: runtime.deleted,
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/app/Document", () => ({
  default: () => null,
  metadata: {},
  viewport: {},
}));
vi.mock("@/i18n/server", () => ({ requestUiLocale: runtime.locale }));
vi.mock("@/i18n/catalogs", () => ({
  loadCatalog: async () => ({ synthetic: "catalog" }),
}));
// Route tests inspect the selected component and serializable props. Separate
// SSR/client suites render the real public component and actual DocRender.
vi.mock("@/app/doc/[_id]/DocRender", () => ({ default: () => null }));
vi.mock("@/app/doc/[_id]/PrivateRitualReader", () => ({ default: () => null }));
vi.mock("@/app/doc/[_id]/PublicParticipantReading", () => ({
  default: () => null,
}));

import Document from "@/app/Document";
import DocRender from "@/app/doc/[_id]/DocRender";
import PrivateRitualReader from "@/app/doc/[_id]/PrivateRitualReader";
import PublicParticipantReading from "@/app/doc/[_id]/PublicParticipantReading";
import ReaderShell from "@/app/doc/ReaderShell";
import Layout from "../app/(reader)/doc/[_id]/layout";
import DocPage, { generateMetadata } from "../app/(reader)/doc/[_id]/page";
import { loadPublicRitual } from "./publicReader";

const hash = createHash("sha256")
  .update(PUBLIC_LEGACY_JSON, "utf8")
  .digest("hex");
const cases = publicReadContractCases(hash);
const legacyAlias = "507f1f77bcf86cd799439011";
const fake = publicReadFake(cases);
const params = (id: string) => ({
  params: Promise.resolve({ _id: id }),
  searchParams: Promise.resolve({}),
});
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [];
    return [
      child as ReactElement<Record<string, unknown>>,
      ...elements(child.props.children),
    ];
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  runtime.getRendered.mockImplementation(fake.getRendered);
  runtime.resolve.mockImplementation(async (id: string) => {
    if (id === legacyAlias) return publicReadId(3);
    const identity = parseRitualRouteIdentity(id);
    return identity?.kind === "canonical" ? identity.ritualId : null;
  });
  runtime.deleted.mockImplementation(
    async (id: string) => id === publicReadId(6),
  );
  runtime.locale.mockResolvedValue("he");
});

describe("anonymous public loader and route consumers", () => {
  it("holds the small data fake to the exact real SQL reader contract, including aliases", async () => {
    await assertPublicReadContract(fake, cases);
  });

  it.each([1, 2, 3])(
    "projects a self-sufficient public view for contract %s",
    async (index) => {
      const expected = cases[index - 1].expected!;
      const result = await loadPublicRitual(publicReadId(index));
      expect(Object.keys(result).sort()).toEqual([
        "deletedPublic",
        "publicView",
        "ritualId",
      ]);
      expect(result.ritualId).toBe(publicReadId(index));
      expect(result.publicView?.ritual).toEqual({
        id: expected.ritual.id,
        title: expected.ritual.title,
      });
      expect(result.publicView?.kind).toBe(expected.kind);
      if (expected.kind === "v2") {
        expect(result.publicView).toEqual({
          kind: "v2",
          ritual: { id: expected.ritual.id, title: expected.ritual.title },
          contentJson: projectPublicRitualV2(expected.contentJson),
          generation: `public-projection-1:${expected.generation}`,
        });
      } else {
        expect(result.publicView).toEqual({
          kind: "v1",
          ritual: { id: expected.ritual.id, title: expected.ritual.title },
          doc: JSON.parse(PUBLIC_LEGACY_JSON),
        });
      }
      expect(runtime.deleted).not.toHaveBeenCalled();
    },
  );

  it("keeps the canonical format-2 view and generation stable through the audited legacy route alias", async () => {
    expect((await loadPublicRitual(legacyAlias)).publicView).toEqual(
      (await loadPublicRitual(publicReadId(3))).publicView,
    );
  });

  it.each([1, 2, 3])(
    "uses the same public predicate in layout, metadata and page for contract %s",
    async (index) => {
      const id = publicReadId(index),
        expected = cases[index - 1].expected!;
      const layout = await Layout({
        ...params(id),
        children: "Synthetic page",
      });
      expect(layout.type).toBe(Document);
      expect(layout.props).toEqual({ children: "Synthetic page" });
      expect(runtime.locale).not.toHaveBeenCalled();
      const metadata = await generateMetadata(params(id));
      expect(metadata.title).toBe(expected.ritual.title);
      expect(metadata.alternates?.canonical).toBe(`/doc/${id}`);
      expect(metadata.robots).toBeUndefined();
      const page = await DocPage(params(id));
      expect(page.type).toBe(ReaderShell);
      const title = page.props.title as ReactElement<Record<string, unknown>>;
      expect(isValidElement(title)).toBe(true);
      expect(title.props).toMatchObject({
        component: "h1",
        children: expected.ritual.title,
        lang: "",
        dir: "auto",
      });
      const tree = elements(page);
      const boundary = tree.find((element) => element.type === Suspense);
      expect(boundary).toBeDefined();
      expect(
        (boundary!.props.fallback as ReactElement<{ children: string }>).props
          .children,
      ).toBe("Loading ritual...");
      expect(tree.some((element) => element.type === PrivateRitualReader)).toBe(
        false,
      );
      const body = tree.find(
        (element) =>
          element.type ===
          (expected.kind === "v1" ? DocRender : PublicParticipantReading),
      );
      expect(body).toBeDefined();
      expect(
        elements(boundary!.props.children as ReactNode).find(
          (element) => element.type === body!.type,
        )?.props,
      ).toEqual(body!.props);
      if (expected.kind === "v2") {
        expect(body!.props).toEqual({
          contentJson: projectPublicRitualV2(expected.contentJson),
          generation: `public-projection-1:${expected.generation}`,
        });
        expect(
          Object.values(body!.props).every(
            (value) => typeof value === "string",
          ),
        ).toBe(true);
        expect(tree.some((element) => element.type === DocRender)).toBe(false);
      } else
        expect(body!.props).toEqual({ doc: JSON.parse(PUBLIC_LEGACY_JSON) });
    },
  );

  it.each([4, 5, 999])(
    "retains the private localized shell and noindex metadata for contract %s",
    async (index) => {
      const id = publicReadId(index);
      const layout = await Layout({
        ...params(id),
        children: "Synthetic page",
      });
      expect(layout.props).toEqual({
        children: "Synthetic page",
        locale: "he",
        messages: { synthetic: "catalog" },
        policy: "private",
      });
      expect((await generateMetadata(params(id))).robots).toEqual({
        index: false,
      });
      const tree = elements(await DocPage(params(id)));
      expect(
        tree.find((element) => element.type === PrivateRitualReader)?.props,
      ).toEqual({ resolvedRitualId: id, routeAlias: null });
      expect(
        tree.some(
          (element) =>
            element.type === PublicParticipantReading ||
            element.type === DocRender,
        ),
      ).toBe(false);
    },
  );

  it("answers a deleted public ritual with 404 before the page streams", async () => {
    await expect(DocPage(params(publicReadId(6)))).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect((await generateMetadata(params(publicReadId(6)))).robots).toEqual({
      index: false,
    });
  });

  it.each(["{invalid", '{"children":{}}', "null"])(
    "preserves malformed legacy parsing without probing deletion: %s",
    async (contentJson) => {
      runtime.getRendered.mockResolvedValue({
        ...cases[0].expected!,
        contentJson,
      });
      expect((await loadPublicRitual(publicReadId(1))).publicView).toBeNull();
      expect(runtime.deleted).not.toHaveBeenCalled();
      expect((await generateMetadata(params(publicReadId(1)))).robots).toEqual({
        index: false,
      });
    },
  );

  it("keeps format-1 parsing permissive even for modern-looking fields", async () => {
    const contentJson = JSON.stringify({
      version: 2,
      participantFallbacks: {},
      children: [],
      unknown: "legacy retained",
    });
    runtime.getRendered.mockResolvedValue({
      ...cases[0].expected!,
      contentJson,
    });
    expect((await loadPublicRitual(publicReadId(1))).publicView).toMatchObject({
      kind: "v1",
      doc: JSON.parse(contentJson),
    });
  });

  it("uses the private shell for a null invalid-2 result without ever rendering raw bytes", async () => {
    runtime.getRendered.mockResolvedValue(null);
    expect((await loadPublicRitual(publicReadId(3))).publicView).toBeNull();
    expect(runtime.deleted).toHaveBeenCalledWith(publicReadId(3));
    const tree = elements(await DocPage(params(publicReadId(3))));
    expect(tree.some((element) => element.type === PrivateRitualReader)).toBe(
      true,
    );
    expect(
      tree.some(
        (element) =>
          element.type === PublicParticipantReading ||
          element.type === DocRender,
      ),
    ).toBe(false);
  });

  it("fails closed after projection without probing deletion or passing original bytes into the private shell", async () => {
    const selected = cases[2].expected!;
    expect(selected.kind).toBe("v2");
    const contentJson = publicProjectionOverflowJson();
    const contentSha256 = createHash("sha256")
      .update(contentJson)
      .digest("hex");
    runtime.getRendered.mockResolvedValue({
      ...selected,
      contentJson,
      contentSha256,
      generation: publicReadingGeneration({
        ritualId: publicReadId(3),
        artifactId: publicReadId(1003),
        contentSha256,
      }),
    });
    expect((await loadPublicRitual(publicReadId(3))).publicView).toBeNull();
    expect(runtime.deleted).not.toHaveBeenCalled();
    const tree = elements(await DocPage(params(publicReadId(3))));
    expect(
      tree.find((element) => element.type === PrivateRitualReader)?.props,
    ).toEqual({ resolvedRitualId: publicReadId(3), routeAlias: null });
    expect(
      tree.some(
        (element) =>
          element.type === PublicParticipantReading ||
          element.type === DocRender,
      ),
    ).toBe(false);
    expect((await generateMetadata(params(publicReadId(3)))).robots).toEqual({
      index: false,
    });
    expect(runtime.deleted).not.toHaveBeenCalled();
  });

  it("fails closed on lookup errors and keeps unresolved aliases for local private recovery", async () => {
    runtime.getRendered.mockRejectedValue(Error("Synthetic database failure"));
    runtime.deleted.mockRejectedValue(
      Error("Synthetic deletion probe failure"),
    );
    expect(await loadPublicRitual(publicReadId(3))).toEqual({
      ritualId: publicReadId(3),
      publicView: null,
      deletedPublic: false,
    });
    runtime.resolve.mockRejectedValue(Error("Synthetic resolver failure"));
    const tree = elements(await DocPage(params(legacyAlias)));
    expect(
      tree.find((element) => element.type === PrivateRitualReader)?.props,
    ).toEqual({ resolvedRitualId: null, routeAlias: legacyAlias });
  });
});
