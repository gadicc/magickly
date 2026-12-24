import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { RitualFileRecord } from "../src/files/repository";
import { formatRitualFileLocator } from "../src/files/ritualFileLocator";
import { createRitualRenderDescriptor } from "../src/offline/ritualRenderDescriptor";

/** Owned generated pixels and synthetic metadata only; no SQL or provider. */
export async function createPublicationPlanFixture() {
  const id = (n: number) =>
    `019af008-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
  const ids = {
    ritual: id(1),
    revision: id(2),
    artifact: id(3),
    actor: id(4),
    file: id(5),
    attachment: id(6),
    operation: id(7),
    nextOperation: id(8),
  };
  const hash = (value: string | Uint8Array) =>
    createHash("sha256").update(value).digest("hex");
  const root = await fs.mkdtemp(
    path.join(tmpdir(), "publication-plan-control-"),
  );
  const publicDirectory = path.join(root, "public");
  const png = Uint8Array.from(
    await sharp({
      create: { width: 3, height: 2, channels: 4, background: "red" },
    })
      .png()
      .toBuffer(),
  );
  await fs.mkdir(path.join(publicDirectory, "pics"), { recursive: true });
  await fs.writeFile(
    path.join(
      publicDirectory,
      "pics/SevenBranchedCandleStick-magickly-export.png",
    ),
    png,
  );
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2" viewBox="0 0 3 2"><path d="M0 0h3v2H0z" fill="red"/></svg>';
  await fs.writeFile(
    path.join(publicDirectory, "pics/candidate-hexagram.svg"),
    svg,
  );
  const alias = "/pics/SevenBranchedCandleStick-magickli-export.png";
  const locator = {
    ritualId: ids.ritual,
    attachmentId: ids.attachment,
    fileId: ids.file,
  };
  const privateSource = formatRitualFileLocator(locator);
  const record: RitualFileRecord = {
    id: ids.file,
    ritualId: ids.ritual,
    attachmentId: ids.attachment,
    operationId: ids.operation,
    audioMeta: null,
    bucket: "synthetic-private",
    byteSize: png.length,
    contentType: "image/png",
    detectedContentType: "image/png",
    imageMeta: { format: "png", width: 3, height: 2 },
    kind: "image",
    meta: {},
    objectKey: `synthetic/${ids.file}`,
    originalFilename: "owned-red.png",
    ownerId: ids.actor,
    ownerType: "user",
    sha256: hash(png),
    storageProvider: "r2",
    visibility: "private",
  };
  const selection = (contentJson: string, version = 4) => ({
    ritualId: ids.ritual,
    title: "Synthetic publication control",
    contentJson,
    currentRevisionId: ids.revision,
    currentCompiledArtifactId: ids.artifact,
    version,
    descriptor: createRitualRenderDescriptor(
      {
        id: ids.ritual,
        currentRevisionId: ids.revision,
        currentCompiledArtifactId: ids.artifact,
        version,
      },
      { contentSha256: hash(contentJson) },
    ),
  });
  const contentJson = JSON.stringify({
    children: [
      { type: "img", src: alias + "#first" },
      { type: "img", src: privateSource },
      { type: "img", src: alias + "#again" },
    ],
  });
  return {
    ids,
    hash,
    root,
    publicDirectory,
    png,
    svg,
    alias,
    locator,
    privateSource,
    record,
    selection,
    contentJson,
    read: async () => ({ record, bytes: png.slice() }),
    dispose: () => fs.rm(root, { recursive: true, force: true }),
  };
}
