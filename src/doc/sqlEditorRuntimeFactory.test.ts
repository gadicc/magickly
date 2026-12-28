import { beforeEach, expect, it, vi } from "vitest";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import { parseRitualPermissionRequest } from "../offline/permissionContract";
import { createSqlRitualEditorRuntime } from "./sqlEditorRuntimeFactory";
import { SQL_V4_WRITE_HEADER } from "./sqlWriteTransportV4";

vi.mock("server-only", () => ({}));
const ports = vi.hoisted(() => ({
  database: {},
  actor: vi.fn(),
  source: vi.fn(),
  semantic: vi.fn(),
  write: vi.fn(),
  options: vi.fn(),
  createSource: vi.fn(),
  createSemantic: vi.fn(),
  createWriter: vi.fn(),
  createOptions: vi.fn(),
}));
vi.mock("../db/neonFull", () => ({ db: ports.database }));
vi.mock("../auth/session", () => ({ getCurrentSqlUserId: ports.actor }));
vi.mock("./sqlEditorServices", () => ({
  createSqlRitualSourceDelivery: ports.createSource,
  createSqlRitualCreationOptionsReader: ports.createOptions,
}));
vi.mock("./sqlSemanticSourceV2Services", () => ({
  createSqlSemanticSourceV2Delivery: ports.createSemantic,
}));
vi.mock("./sqlWrites", () => ({ createSqlRitualWriter: ports.createWriter }));
beforeEach(() => {
  vi.resetAllMocks();
  const f = semanticSourceFixture();
  ports.createSource.mockReturnValue(ports.source);
  ports.createOptions.mockReturnValue(ports.options);
  ports.createWriter.mockReturnValue(ports.write);
  ports.createSemantic.mockReturnValue(ports.semantic);
  ports.source.mockImplementation(async (input) =>
    parseRitualPermissionRequest(input)
      ? { ...f.delivery, version: 1, source: null }
      : null,
  );
  ports.semantic.mockResolvedValue(f.delivery);
  ports.options.mockResolvedValue(null);
});
function request(body: unknown, path = "source", headers: HeadersInit = {}) {
  return new Request(`https://example.test/api/rituals/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
it("enables verified source and authenticated SQL4 saves together in production", async () => {
  const { getSqlRitualEditorRuntime } = await import("./sqlEditorRuntime");
  const http = getSqlRitualEditorRuntime(),
    f = semanticSourceFixture();
  expect(getSqlRitualEditorRuntime()).toBe(http);
  expect(ports.createSemantic).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
    { enabled: true },
  );
  expect(ports.createWriter).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
    { enableSemanticV2: true },
  );
  expect((await http.source(request(f.request))).status).toBe(200);
  expect(ports.semantic).toHaveBeenCalledExactlyOnceWith(f.request);
  expect(ports.source).not.toHaveBeenCalled();
  const body = { version: 4 };
  const send = () => request(body, "write", { [SQL_V4_WRITE_HEADER]: "4" });
  ports.actor.mockResolvedValueOnce(null);
  expect((await http.write(send())).status).toBe(400);
  expect(ports.write).not.toHaveBeenCalled();
  ports.actor.mockResolvedValueOnce(f.request.expectedActorId);
  ports.write.mockResolvedValueOnce({ ok: false });
  expect((await http.write(send())).status).toBe(200);
  expect(ports.write).toHaveBeenCalledExactlyOnceWith(body);
  const old = await http.source(request({ ...f.request, version: 1 }));
  expect(old.status).toBe(200);
  expect((await old.json()).version).toBe(1);
  expect(ports.source).toHaveBeenCalledOnce();
});
it("constructs the opt-in branch with the same database and fresh actor reader while leaving SQL4 off", async () => {
  const options = { semanticSourceV2Enabled: true };
  const http = createSqlRitualEditorRuntime(
    ports.database as never,
    ports.actor,
    options,
  );
  options.semanticSourceV2Enabled = false;
  expect(ports.createSemantic).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
    { enabled: true },
  );
  expect(ports.createSource).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
  );
  expect(ports.createOptions).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
  );
  expect(ports.createWriter).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
    { enableSemanticV2: false },
  );
  expect(ports.actor).not.toHaveBeenCalled();
  const f = semanticSourceFixture();
  expect((await http.source(request(f.request))).status).toBe(200);
  expect(ports.semantic).toHaveBeenCalledExactlyOnceWith(f.request);
  expect(ports.source).not.toHaveBeenCalled();
  expect(
    (
      await http.write(
        request({ version: 4 }, "write", { [SQL_V4_WRITE_HEADER]: "4" }),
      )
    ).status,
  ).toBe(400);
  expect(ports.write).not.toHaveBeenCalled();
});
it.each([undefined, false])(
  "constructs no semantic capability when explicit opt-in is %j",
  async (enabled) => {
    const options = { semanticSourceV2Enabled: enabled };
    const http = createSqlRitualEditorRuntime(
      ports.database as never,
      ports.actor,
      options,
    );
    options.semanticSourceV2Enabled = true;
    expect(
      (await http.source(request(semanticSourceFixture().request))).status,
    ).toBe(400);
    expect(ports.createSemantic).not.toHaveBeenCalled();
    expect(ports.actor).not.toHaveBeenCalled();
  },
);

it("never opens SQL4 without the source capability", async () => {
  const http = createSqlRitualEditorRuntime(
    ports.database as never,
    ports.actor,
    { semanticWriteV2Enabled: true },
  );
  expect(
    (
      await http.write(
        request({ version: 4 }, "write", { [SQL_V4_WRITE_HEADER]: "4" }),
      )
    ).status,
  ).toBe(400);
  expect(ports.actor).not.toHaveBeenCalled();
  expect(ports.write).not.toHaveBeenCalled();
});
it("captures both gates and rejects headerless or signed-out SQL4 before the writer", async () => {
  const config = {
    semanticSourceV2Enabled: true,
    semanticWriteV2Enabled: true,
  };
  const http = createSqlRitualEditorRuntime(
    ports.database as never,
    ports.actor,
    config,
  );
  config.semanticWriteV2Enabled = false;
  expect(ports.createWriter).toHaveBeenCalledExactlyOnceWith(
    ports.database,
    ports.actor,
    { enableSemanticV2: true },
  );
  const body = { version: 4 };
  expect((await http.write(request(body, "write"))).status).toBe(400);
  expect(ports.actor).not.toHaveBeenCalled();
  const send = () => request(body, "write", { [SQL_V4_WRITE_HEADER]: "4" });
  const signedOut = send(),
    read = vi.spyOn(signedOut.body!, "getReader");
  ports.actor.mockResolvedValueOnce(null);
  expect((await http.write(signedOut)).status).toBe(400);
  expect(read).not.toHaveBeenCalled();
  expect(ports.write).not.toHaveBeenCalled();
  ports.actor.mockResolvedValueOnce(
    semanticSourceFixture().request.expectedActorId,
  );
  ports.write.mockResolvedValue({ ok: false });
  expect((await http.write(send())).status).toBe(200);
  expect(ports.write).toHaveBeenCalledExactlyOnceWith(body);
});
