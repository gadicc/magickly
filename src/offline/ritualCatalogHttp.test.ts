import { expect, it, vi } from "vitest";
import {
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  parseRitualCapabilitiesHeader,
  RITUAL_CAPABILITIES_HEADER,
} from "./ritualCapabilities";
import {
  catalogOutputVersions,
  createRitualCatalogHandler,
  LEGACY_RITUAL_CATALOG_CAPABILITIES,
  RITUAL_CATALOG_UNAVAILABLE,
  type SqlRitualCatalogResult,
} from "./ritualCatalogHttp";

vi.mock("server-only", () => ({}));

const legacy =
  '{"version":1,"contracts":["json-rich-text/1","magickli-ritual-runtime/1"]}';
const full =
  '{"version":1,"contracts":["json-rich-text/1","magickli-ritual-runtime/1","json-rich-text/2","magickli-ritual-runtime/2"]}';
const only2 =
  '{"version":1,"contracts":["json-rich-text/2","magickli-ritual-runtime/2"]}';
const url = "https://synthetic.example/api/rituals/catalog";
const request = (header: string | null = null) =>
  new Request(url, {
    headers: header === null ? {} : { [RITUAL_CAPABILITIES_HEADER]: header },
  });

it.each([
  [null, ["1"]],
  [legacy, ["1"]],
  [CURRENT_RITUAL_CAPABILITIES_HEADER, ["1"]],
  [full, ["1", "2"]],
  [only2, ["2"]],
  ['{"version":99,"contracts":[]}', []],
] as const)(
  "forwards parsed declaration %s and its closed compatible outputs",
  async (header, expected) => {
    const capabilities = parseRitualCapabilitiesHeader(header);
    if (!capabilities) throw new Error("Invalid synthetic declaration");
    expect([...catalogOutputVersions(capabilities)]).toEqual(expected);
    const list = vi.fn(async () => []);
    expect(
      (await createRitualCatalogHandler(list)(request(header))).status,
    ).toBe(200);
    expect(list).toHaveBeenCalledExactlyOnceWith(capabilities);
  },
);

it("uses the parser's immutable legacy default without inventing contracts", () => {
  expect(LEGACY_RITUAL_CATALOG_CAPABILITIES).toBe(
    parseRitualCapabilitiesHeader(null),
  );
  expect(Object.isFrozen(LEGACY_RITUAL_CATALOG_CAPABILITIES)).toBe(true);
  expect(Object.isFrozen(LEGACY_RITUAL_CATALOG_CAPABILITIES.contracts)).toBe(
    true,
  );
});

it("rejects malformed headers without invoking the catalog", async () => {
  const list = vi.fn(async () => []);
  const response = await createRitualCatalogHandler(list)(request("{"));
  expect(response.status).toBe(400);
  expect(await response.text()).toBe('{"error":"invalid-request"}');
  expect(list).not.toHaveBeenCalled();
});

it.each([
  [200, [], null],
  [401, null, null],
  [503, RITUAL_CATALOG_UNAVAILABLE, null],
  [503, "throw", null],
  [400, [], "{"],
] as const)(
  "varies every %d response by cookie and capability declaration",
  async (status, value, header) => {
    const list = async (): Promise<SqlRitualCatalogResult> => {
      if (value === "throw") throw new Error("Synthetic failure");
      return value === null || value === RITUAL_CATALOG_UNAVAILABLE
        ? value
        : [];
    };
    const response = await createRitualCatalogHandler(list)(request(header));
    expect(response.status).toBe(status);
    expect(response.headers.get("vary")).toBe(
      "Cookie, X-Magickli-Ritual-Capabilities",
    );
    expect(response.headers.get("cache-control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  },
);
