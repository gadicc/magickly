import "server-only";

import { createHash } from "node:crypto";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createS3FileStorage } from "@gadicc/loom/files/s3";
import { readRitualStorageConfig } from "@/files/ritualStorageConfig";

type RuntimeEnvironment = Readonly<Record<string, string | undefined>>;

/** The client calls the storage makes; tests pass a fake. */
export interface ClipStorageClient {
  send(
    command: GetObjectCommand | PutObjectCommand,
    options: { abortSignal: AbortSignal },
  ): Promise<object>;
}

/** A stored clip: its bytes as storage gives them. */
export interface StoredClip {
  body: BodyInit;
  byteSize?: number;
}

/**
 * The rendered clips (plan 113, D3): objects under `pronunciation/`, by
 * voice and key, with no database row. GET and PUT only. Not the app's
 * files adapter, which reads only recorded `ritual-files/` objects and
 * refuses generic writes (`src/files/storage.ts`); the purges admit only
 * their own prefixes, so they never touch these.
 */
export interface ClipStorage {
  get(voice: string, key: string): Promise<StoredClip | null>;
  put(voice: string, key: string, bytes: Uint8Array): Promise<void>;
}

const TIMEOUT_MS = 10_000;

function objectKey(voice: string, key: string) {
  if (!/^[a-z]+$/.test(voice) || !/^[0-9a-f]{64}$/.test(key))
    throw new Error("Invalid clip key");
  return `pronunciation/${voice}/${key}.mp3`;
}

function missing(error: unknown) {
  const value = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  } | null;
  return (
    value?.$metadata?.httpStatusCode === 404 ||
    value?.name === "NoSuchKey" ||
    value?.name === "NotFound"
  );
}

/** Loom's raw S3 adapter over the deployment's bucket, as `r2Purge.ts` composes it. */
export function createClipStorage(
  environment: RuntimeEnvironment,
  options: { client?: ClipStorageClient } = {},
): ClipStorage {
  const config = readRitualStorageConfig(environment);
  const s3: ClipStorageClient =
    options.client ??
    new S3Client({
      region: "auto",
      endpoint: config.endpoint,
      credentials: config.credentials,
      forcePathStyle: true,
      maxAttempts: 2,
      followRegionRedirects: false,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  const storage = createS3FileStorage({
    provider: config.kind,
    bucket: config.bucket,
    commands: { GetObjectCommand, PutObjectCommand },
    client: {
      send: async (command) => ({
        ...(await s3.send(command as GetObjectCommand, {
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        })),
      }),
    },
  });
  return {
    async get(voice, key) {
      try {
        const found = await storage.getObject?.({
          objectKey: objectKey(voice, key),
        });
        return found ? { body: found.body, byteSize: found.byteSize } : null;
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
    },
    async put(voice, key, bytes) {
      await storage.putObject({
        objectKey: objectKey(voice, key),
        body: bytes,
        byteSize: bytes.byteLength,
        contentType: "audio/mpeg",
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    },
  };
}

let runtime: ClipStorage | undefined;

/** The deployment's clip storage, its environment read on first use. */
export const clipStorage = () => (runtime ??= createClipStorage(process.env));
