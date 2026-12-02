import { expect, it, vi } from "vitest";

const respond = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/db/neonFull", () => ({ db: { marker: "neonFull" } }));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: vi.fn() }));
vi.mock("@/auth/runtime", () => ({
  sqlAuthOptions: {
    secret: "synthetic-auth-test-secret-over-thirty-two-characters",
  },
}));
vi.mock("@/app/enochian/translate/speak/respond", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/app/enochian/translate/speak/respond")
  >()),
  respondToSpeak: respond,
}));

const { POST, maxDuration, runtime } = await import("./route");
const { CALL_TIMEOUT_MS } = await import(
  "@/app/enochian/translate/speak/respond"
);
const { speakDependencies } = await import(
  "@/app/enochian/translate/speak/dependencies"
);
const { renderPhrase } = await import(
  "@/app/enochian/pronunciation/voice/phrase"
);

it("is a node route whose parts' calls fit its budget", () => {
  expect(runtime).toBe("nodejs");
  expect(maxDuration).toBe(60);
  expect(CALL_TIMEOUT_MS).toBeLessThan(maxDuration * 1000);
});

it("hands the request to the speaker with the real dependencies", async () => {
  respond.mockResolvedValue(new Response("ok"));
  const request = new Request("http://localhost/api/enochian/speak", {
    method: "POST",
  });
  await POST(request);
  expect(respond).toHaveBeenCalledWith(request, speakDependencies);
  expect(speakDependencies.db).toEqual({ marker: "neonFull" });
  expect(speakDependencies.render).toBe(renderPhrase);
});
