import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RitualFileRecord } from "@/files/repository";
import { formatRitualFileLocator } from "@/files/ritualFileLocator";
import {
  compileFileReadFixture,
  FILE_READ_LOCATORS,
  FILE_READ_RITUAL,
  FILE_READ_URLS,
} from "../../../../tests/fixtures/ritual-file-reading";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  getSelectedForFileAccess: vi.fn(),
  getObject: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/files/repository", () => ({
  filesRepository: { findById: mocks.findById },
}));
vi.mock("@/files/storage", () => ({
  filesStorage: { provider: "r2", getObject: mocks.getObject },
}));
vi.mock("@/doc/sqlRuntime", () => ({
  sqlRitualFileAccessReader: {
    getSelectedForFileAccess: mocks.getSelectedForFileAccess,
  },
}));

const bytes = new Uint8Array([1, 2, 3, 4]);
const record = {
  id: "01990100-0000-7000-8000-000000000001",
  ritualId: "01990100-0000-7000-8000-000000000002",
  attachmentId: "01990100-0000-7000-8000-000000000003",
  operationId: "01990100-0000-7000-8000-000000000004",
  audioMeta: null,
  bucket: "private-files",
  byteSize: bytes.length,
  contentType: "image/png",
  detectedContentType: "image/png",
  imageMeta: { format: "png", width: 1, height: 1 },
  kind: "image",
  meta: {},
  objectKey: "ritual-files/synthetic",
  originalFilename: "私の画像.png",
  ownerId: "01990100-0000-7000-8000-000000000005",
  ownerType: "user",
  sha256: createHash("sha256").update(bytes).digest("hex"),
  storageProvider: "r2",
  visibility: "private",
} satisfies RitualFileRecord;
const locator = formatRitualFileLocator({
  ritualId: record.ritualId,
  attachmentId: record.attachmentId,
  fileId: record.id,
});
const request = (path = locator) => new Request(`https://app.example${path}`);
const rendered = {
  ritual: { id: record.ritualId, canEdit: true },
  contentJson: '{"children":[]}',
  outputFormatVersion: "1" as const,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue({ ...record });
  mocks.getSelectedForFileAccess.mockResolvedValue(rendered);
  mocks.getObject.mockImplementation(async () => ({
    body: bytes.slice(),
    byteSize: bytes.length,
    contentType: "image/png",
  }));
});

function selected2Request() {
  const { compiled } = compileFileReadFixture();
  const locator = FILE_READ_LOCATORS[0];
  mocks.findById.mockResolvedValue({
    ...record,
    id: locator.fileId,
    ritualId: locator.ritualId,
    attachmentId: locator.attachmentId,
  });
  mocks.getSelectedForFileAccess.mockResolvedValue({
    ritual: { id: FILE_READ_RITUAL, canEdit: false },
    outputFormatVersion: "2",
    contentJson: compiled.contentJson,
  });
  return request(FILE_READ_URLS[0]);
}

describe("managed private file HTTP delivery", () => {
  it("serves an ordinary format-2 image through the real Loom route with private headers", async () => {
    const response = await GET(selected2Request());
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(mocks.getSelectedForFileAccess).toHaveBeenCalledWith(
      FILE_READ_RITUAL,
    );
  });

  it.each(["throw", "null"] as const)(
    "makes selected-2 %s denial indistinguishable from a missing file before storage I/O",
    async (mode) => {
      const input = selected2Request();
      if (mode === "throw")
        mocks.getSelectedForFileAccess.mockRejectedValue(
          new TypeError("Invalid selected profile-2 ritual output"),
        );
      else mocks.getSelectedForFileAccess.mockResolvedValue(null);
      const denied = await GET(input);
      mocks.findById.mockResolvedValue(null);
      const missing = await GET(request(FILE_READ_URLS[0]));
      expect(denied.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(await denied.text()).toBe(await missing.text());
      for (const response of [denied, missing]) {
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.headers.get("cross-origin-resource-policy")).toBe(
          "same-origin",
        );
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      }
      expect(mocks.getObject).not.toHaveBeenCalled();
    },
  );

  it("rechecks format-2 permission after object I/O before returning bytes", async () => {
    const input = selected2Request();
    mocks.getObject.mockImplementation(async () => {
      mocks.getSelectedForFileAccess.mockResolvedValue(null);
      return {
        body: bytes.slice(),
        byteSize: bytes.length,
        contentType: "image/png",
      };
    });
    const response = await GET(input);
    expect(response.ok).toBe(false);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(
      mocks.getSelectedForFileAccess.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
    expect(await response.text()).not.toContain(record.objectKey);
  });

  it("serves an editor's unsaved attachment through the actual Loom route", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toBe("inline");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("refuses metadata and alternate locator spellings before object I/O", async () => {
    for (const path of [
      `/api/files?id=${record.id}`,
      locator.replace("mode=download", "mode=metadata"),
      `${locator}&id=${record.id}`,
      locator.replace(record.ritualId, record.ownerId),
    ]) {
      const response = await GET(request(path));
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.text()).not.toContain(record.bucket);
    }
    expect(mocks.getObject).not.toHaveBeenCalled();
  });

  it("withholds image bytes if access is revoked during the object read", async () => {
    mocks.getObject.mockImplementation(async () => {
      mocks.getSelectedForFileAccess.mockResolvedValue(null);
      return {
        body: bytes.slice(),
        contentType: "image/png",
        byteSize: bytes.length,
      };
    });
    const response = await GET(request());
    expect(response.ok).toBe(false);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).not.toContain(record.objectKey);
  });

  it("does not expose repository errors through the shared handler", async () => {
    mocks.findById.mockRejectedValue(new Error("private database diagnostic"));
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).not.toContain("private database diagnostic");
    expect(mocks.getObject).not.toHaveBeenCalled();
  });
});
