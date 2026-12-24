import { beforeEach, describe, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { createSqlRitualEditorHttpHandlers } from "./sqlEditorHttp";
import { SQL_RITUAL_WRITE_MESSAGES } from "./sqlWriteContract";
import {
  SQL_V4_WRITE_HEADER,
  SQL_V4_WRITE_REQUEST_BYTES,
} from "./sqlWriteTransportV4";

vi.mock("server-only", () => ({}));

const actorId = createUuidV7();
const ritualId = createUuidV7();
const services = {
  source: vi.fn(),
  write: vi.fn(),
  creationOptions: vi.fn(),
};
const handlers = createSqlRitualEditorHttpHandlers(services);

beforeEach(() => {
  vi.clearAllMocks();
  services.creationOptions.mockResolvedValue({
    version: 1,
    ownerId: actorId,
    public: false,
    groups: [],
    temples: [],
  });
});

describe("SQL editor HTTP boundary", () => {
  it("uses a private no-store JSON response for fresh creation options", async () => {
    const response = await handlers.creationOptions(
      new Request("https://example.test/api/rituals/creation-options"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(await response.json()).toMatchObject({ ownerId: actorId });
  });

  it("rejects query-bearing option reads and non-JSON source requests", async () => {
    expect(
      (
        await handlers.creationOptions(
          new Request(
            "https://example.test/api/rituals/creation-options?cached=true",
          ),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handlers.source(
          new Request("https://example.test/api/rituals/source", {
            method: "POST",
            body: "{}",
            headers: { "content-type": "text/plain" },
          }),
        )
      ).status,
    ).toBe(400);
    expect(services.source).not.toHaveBeenCalled();
  });

  it("bounds write failures to the stable unavailable contract", async () => {
    services.write.mockRejectedValue(new Error("private database details"));
    const response = await handlers.write(
      new Request("https://example.test/api/rituals/write", {
        method: "POST",
        body: JSON.stringify({ ritualId }),
        headers: { "content-type": "application/json" },
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
      retryable: true,
    });
  });

  it("rejects a declared oversized write without invoking SQL", async () => {
    const response = await handlers.write(
      new Request("https://example.test/api/rituals/write", {
        method: "POST",
        body: "{}",
        headers: {
          "content-type": "application/json",
          "content-length": String(2 * 1024 * 1024),
        },
      }),
    );
    expect(response.status).toBe(400);
    expect(services.write).not.toHaveBeenCalled();
  });
});

function v4Request(body: string, header: string | null = "4", length?: string) {
  return new Request("https://example.test/api/rituals/write", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      ...(header === null ? {} : { [SQL_V4_WRITE_HEADER]: header }),
      ...(length === undefined ? {} : { "content-length": length }),
    },
  });
}
it.each([undefined, false, "throw"] as const)(
  "refuses the larger envelope before reading when capability is %s",
  async (allowed) => {
    const capability = vi.fn(async () => {
      if (allowed === "throw") throw Error("Private session details");
      return false;
    });
    const controlled = createSqlRitualEditorHttpHandlers(
      services,
      allowed === undefined ? {} : { allowSemanticV2Write: capability },
    );
    const request = v4Request('{"version":4}');
    const read = vi.spyOn(request.body!, "getReader"),
      cancel = vi.spyOn(request.body!, "cancel");
    const result = await controlled.write(request);
    expect(result.status).toBe(allowed === "throw" ? 503 : 400);
    expect(read).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(services.write).not.toHaveBeenCalled();
  },
);
it.each(["3", "5", "", "4, 4"])(
  "rejects unsupported or duplicate header %j before session/body work",
  async (header) => {
    const allowed = vi.fn(async () => true);
    const controlled = createSqlRitualEditorHttpHandlers(services, {
      allowSemanticV2Write: allowed,
    });
    const request = v4Request('{"version":4}', header);
    const read = vi.spyOn(request.body!, "getReader");
    expect((await controlled.write(request)).status).toBe(400);
    expect(allowed).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(services.write).not.toHaveBeenCalled();
  },
);
it.each(['{"version":3}', "[]", "null", "{}", '{"version":"4"}', "{"])(
  "requires a matching SQL4 body: %s",
  async (body) => {
    const controlled = createSqlRitualEditorHttpHandlers(services, {
      allowSemanticV2Write: async () => true,
    });
    expect((await controlled.write(v4Request(body))).status).toBe(400);
    expect(services.write).not.toHaveBeenCalled();
  },
);
it("captures the capability reference and invokes it once per request", async () => {
  const allowed = vi.fn(async () => true);
  const options = { allowSemanticV2Write: allowed };
  const controlled = createSqlRitualEditorHttpHandlers(services, options);
  options.allowSemanticV2Write = vi.fn(async () => false);
  services.write.mockResolvedValue({ ok: false });
  for (let i = 0; i < 2; i++)
    expect((await controlled.write(v4Request('{"version":4}'))).status).toBe(
      200,
    );
  expect(allowed).toHaveBeenCalledTimes(2);
  expect(options.allowSemanticV2Write).not.toHaveBeenCalled();
});
it.each(["declared", "streamed"])(
  "enforces and cancels %s oversize SQL4 bodies",
  async (mode) => {
    const controlled = createSqlRitualEditorHttpHandlers(services, {
      allowSemanticV2Write: async () => true,
    });
    const request = v4Request(
      mode === "streamed"
        ? " ".repeat(SQL_V4_WRITE_REQUEST_BYTES + 1)
        : '{"version":4}',
      "4",
      mode === "declared" ? String(SQL_V4_WRITE_REQUEST_BYTES + 1) : undefined,
    );
    const cancel =
      mode === "declared" ? vi.spyOn(request.body!, "cancel") : null;
    expect((await controlled.write(request)).status).toBe(400);
    if (cancel) expect(cancel).toHaveBeenCalledOnce();
    expect(services.write).not.toHaveBeenCalled();
  },
);
it("retains the legacy cap even when the SQL4 capability is enabled", async () => {
  const allowed = vi.fn(async () => true);
  const controlled = createSqlRitualEditorHttpHandlers(services, {
    allowSemanticV2Write: allowed,
  });
  const body = JSON.stringify({ version: 3, source: '"'.repeat(550_000) });
  expect((await controlled.write(v4Request(body, null))).status).toBe(400);
  expect(allowed).not.toHaveBeenCalled();
  expect(services.write).not.toHaveBeenCalled();
});

it("counts accumulated stream chunks and cancels once the SQL4 budget is exceeded", async () => {
  const canceled = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(SQL_V4_WRITE_REQUEST_BYTES));
      controller.enqueue(new Uint8Array(1));
    },
    cancel: canceled,
  });
  const request = v4Request("{}");
  Object.defineProperty(request, "body", { value: stream });
  const controlled = createSqlRitualEditorHttpHandlers(services, {
    allowSemanticV2Write: async () => true,
  });
  expect((await controlled.write(request)).status).toBe(400);
  expect(canceled).toHaveBeenCalledOnce();
  expect(services.write).not.toHaveBeenCalled();
});
