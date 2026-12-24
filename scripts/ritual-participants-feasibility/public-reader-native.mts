import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { pushSchema } from "drizzle-kit/api";
import { eq } from "drizzle-orm";
import { JSDOM } from "jsdom";
import { sqlAuth } from "../../src/auth/runtime";
import { db } from "../../src/db/neonFull";
import * as schema from "../../src/db/schema";
import { readRitualReaderV2 } from "../../src/doc/ritualReaderV2";
import { compileSemanticSource } from "../../src/doc/semanticCompile";
import { compileSemanticV2Source } from "../../src/doc/semanticV2Compile";
import { createSqlPublicRenderedReader } from "../../src/doc/sqlPublicRendered";
import { inventoryRitualAssetJsonV2 } from "../../src/offline/ritualAssetInventoryV2";
import {
  compilePublicProjectionFixture,
  projectionId as id,
  PROJECTION_FILE_URL,
  PROJECTION_LITERAL,
  publicProjectionOverflowJson,
} from "../../tests/fixtures/public-ritual-projection";
import { checkPublicReaderBrowser } from "./public-reader-browser.mts";
import {
  nativeFlightBuildId,
  nativePublicBuild,
} from "./public-reader-build.mts";
import { ownedProcessListeners } from "./public-reader-listeners.mts";

// This runner is launched only after its parent creates the owned PG container.
const output = process.env.MAGICKLI_NATIVE_PUBLIC_OUTPUT!;
const origin = process.env.BETTER_AUTH_URL!;
const database = process.env.MAGICKLI_NATIVE_PUBLIC_DATABASE!;
const marker = process.env.MAGICKLI_NATIVE_PUBLIC_MARKER!;
assert(
  output && database && marker && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin),
);
const databaseUrl = new URL(process.env.DATABASE_URL_DIRECT!);
assert.equal(databaseUrl.hostname, "127.0.0.1");
assert.equal(databaseUrl.username, "native_fixture");
assert.equal(databaseUrl.pathname, `/${database}`);
for (const key of [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
])
  assert.equal(process.env[key], databaseUrl.href);
const expectedBuild = JSON.parse(process.env.MAGICKLI_NATIVE_PUBLIC_BUILD!);
assert.deepEqual(nativePublicBuild(process.cwd()), expectedBuild);
const client = db.$client;
const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const secrets = [
  databaseUrl.password,
  marker,
  process.env.BETTER_AUTH_SECRET!,
  process.env.FILES_S3_ACCESS_KEY_ID!,
  process.env.FILES_S3_SECRET_ACCESS_KEY!,
];
const safe = (value: string) => {
  for (const secret of secrets)
    value = value.replaceAll(secret, "[ephemeral-redacted]");
  return value;
};
let server: ChildProcess | undefined;
let storage: S3Client | undefined;
let serverLog = "";
let phase = "owned-database-proof";
const gates: object[] = [];
const when = new Date("2026-11-01T00:00:00Z");
type Compiled = NonNullable<
  | ReturnType<typeof compileSemanticV2Source>
  | ReturnType<typeof compileSemanticSource>
>;
interface Fixture {
  index: number;
  title: string;
  source: string;
  compiled: Compiled;
  contentJson?: string;
  scope?: "public" | "group";
  archive?: boolean;
  deleted?: boolean;
}

async function seed(entry: Fixture, ownerId: string) {
  const contentJson = entry.contentJson ?? entry.compiled.contentJson;
  await db.insert(schema.rituals).values({
    id: id(entry.index),
    title: entry.title,
    creatorId: ownerId,
    scope: entry.scope ?? "public",
    groupId: entry.scope === "group" ? id(8001) : null,
    createdAt: null,
    updatedAt: when,
    ...(entry.deleted
      ? { deletedAt: when, deletedById: ownerId, purgeAfter: when }
      : {}),
  });
  await db.insert(schema.ritualRevisions).values({
    id: id(1000 + entry.index),
    ritualId: id(entry.index),
    authorId: ownerId,
    source: entry.source,
    sourceSha256: entry.compiled.sourceSha256,
    sourceFormat: entry.compiled.sourceFormat,
    sourceFormatVersion: entry.compiled.sourceFormatVersion,
    createdAt: when,
    updatedAt: when,
  });
  if (entry.archive) {
    await db.insert(schema.legacyRitualCompiledArchives).values({
      ritualId: id(entry.index),
      claimedRevisionId: id(1000 + entry.index),
      contentJson,
      contentSha256: digest(contentJson),
      serializationVersion: "json-stringify-utf8-v1",
      importedAt: when,
    });
  } else {
    await db.insert(schema.ritualCompiledArtifacts).values({
      id: id(2000 + entry.index),
      revisionId: id(1000 + entry.index),
      sourceSha256: entry.compiled.sourceSha256,
      compilerVersion: entry.compiled.compilerVersion,
      outputFormat: entry.compiled.outputFormat,
      outputFormatVersion: entry.compiled.outputFormatVersion,
      transformations: [],
      compiledAt: when,
      contentJson,
      contentSha256: digest(contentJson),
    });
  }
  await db
    .update(schema.rituals)
    .set({
      currentRevisionId: id(1000 + entry.index),
      currentCompiledArtifactId: entry.archive ? null : id(2000 + entry.index),
    })
    .where(eq(schema.rituals.id, id(entry.index)));
}
function htmlDocument(html: string) {
  return new JSDOM(html).window.document;
}
function assertServedBuild(doc: Document) {
  const flight = [...doc.querySelectorAll("script")]
    .flatMap((script) => {
      const source = script.textContent ?? "";
      const prefix = "self.__next_f.push(";
      if (!source.startsWith(prefix) || !source.endsWith(")")) return [];
      const chunk = JSON.parse(source.slice(prefix.length, -1));
      return chunk[0] === 1 && typeof chunk[1] === "string" ? [chunk[1]] : [];
    })
    .join("");
  assert.equal(
    nativeFlightBuildId(flight),
    expectedBuild.id,
    "HTTP/inline Flight is served by captured build",
  );
}
function readingMarkup(doc: Document) {
  const reading = doc
    .querySelector('[aria-label="Ritual reading"]')!
    .cloneNode(true) as Element;
  // A cold lazy drawing can be streamed outside the figure, whereas a warm
  // one is inline. Compare its SVG separately instead of comparing scheduling.
  for (const node of reading.querySelectorAll(
    'figure[data-ritual-frame="gdHall"], style, script, template',
  ))
    node.remove();
  const walker = doc.createTreeWalker(reading, 128 /* SHOW_COMMENT */);
  const streamMarkers: Node[] = [];
  while (walker.nextNode())
    if (/^(?:\$(?:[?!])?|\/\$)$/.test(walker.currentNode.nodeValue ?? ""))
      streamMarkers.push(walker.currentNode);
  for (const node of streamMarkers) node.parentNode!.removeChild(node);
  return reading.outerHTML;
}
function canaries(contentJson: string) {
  const publicValues = new Set([
    PROJECTION_LITERAL,
    ...PROJECTION_FILE_URL.match(/019af087-0000-7000-8000-[0-9]{12}/g)!,
  ]);
  return [
    ...new Set(contentJson.match(/019af087-0000-7000-8000-[0-9]{12}/g)),
  ].filter((value) => !publicValues.has(value));
}
function assertMinimized(payload: string, entry: Fixture) {
  const original = entry.contentJson ?? entry.compiled.contentJson;
  assert(canaries(original).length > 10);
  for (const value of canaries(original))
    assert(
      !payload.includes(value),
      "Internal identity crossed public response: " + value,
    );
  assert(
    !payload.includes(digest(original)),
    "Original content digest crossed public response",
  );
  assert(
    payload.includes(PROJECTION_LITERAL),
    "Authored literal positive control",
  );
}

try {
  const [proof] =
    await client`SELECT current_database() AS db, current_user AS role, current_setting('magickli.plan085_marker') AS marker, pg_get_userbyid(datdba) AS owner, current_setting('server_version_num') AS version FROM pg_database WHERE datname=current_database()`;
  assert.equal(proof.db, database);
  assert.equal(proof.role, "native_fixture");
  assert.equal(proof.owner, proof.role);
  assert.equal(proof.marker, marker);
  assert(Number(proof.version) >= 180000 && Number(proof.version) < 190000);
  const namespaces =
    await client`SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' ORDER BY nspname`;
  assert.deepEqual(
    namespaces.map((row) => row.nspname),
    ["public"],
  );
  const [empty] =
    await client`SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`;
  assert.equal(empty.count, 0);
  phase = "owned-schema";
  await client.unsafe(
    "CREATE FUNCTION public.uuid_generate_v7() RETURNS uuid LANGUAGE sql VOLATILE AS 'SELECT pg_catalog.uuidv7()'",
  );
  // Kit reads .rows; postgres-js returns the actual rows directly. No SQL is faked.
  const executor = {
    execute: async (query: Parameters<typeof db.execute>[0]) => ({
      rows: await db.execute(query),
    }),
  };
  const pushed = await pushSchema(
    schema,
    executor as unknown as Parameters<typeof pushSchema>[1],
  );
  assert.equal(pushed.hasDataLoss, false);
  assert.deepEqual(pushed.warnings, []);
  await pushed.apply();
  gates.push({
    gate: "owned-native-schema",
    version: proof.version,
    statements: pushed.statementsToExecute.length,
    driver: "actual Loom db/neonFull postgres-js runtime",
    migrationCertification: false,
  });

  phase = "synthetic-auth-and-fixtures";
  const testAuth = betterAuth({ ...sqlAuth.options, plugins: [testUtils()] });
  const helpers = (await testAuth.$context).test;
  const viewer = await helpers.saveUser(
    helpers.createUser({
      name: "Synthetic native non-editor",
      email: "native-reader@example.test",
    }),
  );
  const login = await helpers.login({ userId: viewer.id });
  secrets.push(login.token, ...login.cookies.map((cookie) => cookie.value));
  const cookie = login.cookies
    .map((value) => `${value.name}=${value.value}`)
    .join("; ");
  assert.equal(sqlAuth.options.emailAndPassword?.enabled, false);
  assert(
    !("plugins" in sqlAuth.options),
    "Review production plugins before adding the test-only instance's plugin",
  );
  const ownerId = id(4001);
  await db.insert(schema.user).values({
    id: ownerId,
    name: "Synthetic native owner",
    email: "native-owner@example.test",
  });
  await db
    .insert(schema.userGroups)
    .values({ id: id(8001), name: "Synthetic native private group" });
  const readiness = "synthetic owned native readiness fixture";
  const readinessHash = digest(readiness);
  await db.insert(schema.legacyImportRuns).values({
    runId: id(4000),
    slot: 1,
    profile: "magickli-legacy-import-run-v1",
    sourceManifestSha256: readinessHash,
    sourceDescriptorSha256: readinessHash,
    configurationSha256: readinessHash,
    schemaSha256: readinessHash,
    targetSha256: readinessHash,
    payloadSha256: readinessHash,
    expectedRowsSha256: readinessHash,
    payload: readiness,
    importedAt: when,
    preparedAt: when,
    completedAt: when,
    reconciliationSha256: readinessHash,
  });
  const privacy = compilePublicProjectionFixture();
  const document = JSON.parse(privacy.source);
  document.nodes.find(
    (node: { tag?: string }) => node.tag === "img",
  ).attrs.src = "/favicons/android-icon-36x36.png";
  const source = JSON.stringify(document),
    compiled = compileSemanticV2Source(source);
  assert(compiled);
  // The rendering-compatibility fixture deliberately preserves a custom DOM
  // attribute. Asset authorization independently rejects incomplete inventories.
  // Keep that denial policy, and make the asset-positive fixture enumerable.
  const originalInventory = inventoryRitualAssetJsonV2(
    privacy.compiled.contentJson,
    { knownAppOrigins: [], staticPaths: [] },
  );
  assert.equal(originalInventory.enumerationComplete, false);
  assert.deepEqual(
    originalInventory.issues.map((issue) => issue.code),
    ["unsupported-span-attribute"],
  );
  const managedDocument = JSON.parse(privacy.source);
  const legacyNote = managedDocument.nodes.find(
    (node: { raw?: { type?: string } }) => node.raw?.type === "note",
  );
  const legacySpan = legacyNote.raw.children.find(
    (node: { type?: string }) => node.type === "span",
  );
  assert.equal(legacySpan._id, "authored-selector");
  delete legacySpan._id;
  const managedSource = JSON.stringify(managedDocument),
    managedCompiled = compileSemanticV2Source(managedSource);
  assert(managedCompiled);
  assert.equal(
    inventoryRitualAssetJsonV2(managedCompiled.contentJson, {
      knownAppOrigins: [],
      staticPaths: [],
    }).enumerationComplete,
    true,
  );
  const managed = { source: managedSource, compiled: managedCompiled };
  const legacySource = JSON.stringify({
    format: "magickli-ritual",
    version: 1,
    nodes: [
      {
        kind: "element",
        id: "NativeLegacy0001",
        tag: "note",
        attrs: {},
        children: [{ kind: "text", text: "Synthetic native legacy body" }],
      },
    ],
  });
  const legacy = compileSemanticSource(legacySource);
  assert(legacy);
  const throwingSource = JSON.parse(source);
  throwingSource.nodes.push({
    kind: "legacy",
    id: "NativeBadLegacy1",
    raw: {
      type: "img",
      src: "/favicons/android-icon-36x36.png",
      style: "{invalid",
    },
  });
  const throwingJson = JSON.stringify(throwingSource),
    throwing = compileSemanticV2Source(throwingJson);
  assert(throwing);
  const unicodeSource = JSON.parse(source);
  unicodeSource.nodes[0].attrs.settings.subject = "élle";
  const unicodeJson = JSON.stringify(unicodeSource),
    unicode = compileSemanticV2Source(unicodeJson);
  assert(unicode);
  const fixtures: Fixture[] = [
    {
      index: 10,
      title: "Synthetic native public participants",
      source,
      compiled,
    },
    {
      index: 11,
      title: "Synthetic native selected legacy",
      source: legacySource,
      compiled: legacy,
    },
    {
      index: 12,
      title: "Synthetic native archived legacy",
      source: legacySource,
      compiled: legacy,
      archive: true,
    },
    {
      index: 13,
      title: "Synthetic native private body",
      source,
      compiled,
      scope: "group",
    },
    {
      index: 14,
      title: "Synthetic native invalid profile",
      source,
      compiled,
      contentJson:
        '{"version":2,"locale":"en","participantFallbacks":{},"children":[{"type":"person","referenceId":"Person0000000001","role":"missing","form":"subject"}]}',
    },
    {
      index: 15,
      title: "Synthetic native deleted public body",
      source,
      compiled,
      deleted: true,
    },
    {
      index: 16,
      title: "Synthetic native opaque SSR fallback",
      source: throwingJson,
      compiled: throwing,
    },
    // Deliberate stored-byte boundary fixture, not claimed as current compiler output.
    {
      index: 17,
      title: "Synthetic native projection overflow",
      source,
      compiled,
      contentJson: publicProjectionOverflowJson(),
    },
    {
      index: 18,
      title: "Synthetic native Unicode casing",
      source: unicodeJson,
      compiled: unicode,
    },
    {
      index: 1,
      title: "Synthetic native managed image URL",
      source: managed.source,
      compiled: managed.compiled,
    },
  ];
  for (const entry of fixtures) await seed(entry, ownerId);
  phase = "owned-minio-fixture";
  const storageEndpoint = process.env.FILES_S3_ENDPOINT!;
  const storageOrigin = new URL(storageEndpoint);
  assert.equal(storageOrigin.origin, storageEndpoint);
  assert.equal(storageOrigin.protocol, "http:");
  assert.equal(storageOrigin.hostname, "127.0.0.1");
  const bucket = process.env.FILES_S3_BUCKET!;
  assert(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket));
  storage = new S3Client({
    endpoint: storageEndpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.FILES_S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.FILES_S3_SECRET_ACCESS_KEY!,
    },
  });
  await storage.send(new CreateBucketCommand({ Bucket: bucket }));
  const ownedData = process.env.MAGICKLI_NATIVE_PUBLIC_MINIO_DATA!;
  assert(
    existsSync(`${ownedData}/${bucket}`),
    "Bucket was created in the owned MinIO directory",
  );
  assert.equal(
    realpathSync(`${ownedData}/${bucket}`),
    `${realpathSync(ownedData)}/${bucket}`,
  );
  const image = readFileSync("public/favicons/android-icon-36x36.png");
  const imageSha = digest(image),
    objectKey = `ritual-files/${id(3)}/${imageSha}`;
  const imageWidth = image.readUInt32BE(16),
    imageHeight = image.readUInt32BE(20);
  assert.equal(imageWidth, 36);
  assert.equal(imageHeight, 36);
  const putImage = () =>
    storage!.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: image,
        ContentType: "image/png",
        ChecksumSHA256: createHash("sha256").update(image).digest("base64"),
        Metadata: {
          sha256: imageSha,
          "magickli-file-id": id(3),
          "magickli-operation-id": id(5001),
        },
      }),
    );
  const storedImage = async () => {
    const response = await storage!.send(
      new GetObjectCommand({ Bucket: bucket, Key: objectKey }),
    );
    assert(response.Body);
    return new Uint8Array(await response.Body.transformToByteArray());
  };
  await putImage();
  assert.equal(digest(await storedImage()), imageSha);
  await db.insert(schema.ritualUploadIntents).values({
    operationId: id(5001),
    actorId: ownerId,
    ritualId: id(1),
    requestHash: "a".repeat(64),
    filename: "native.png",
    byteSize: image.length,
    contentType: "image/png",
    sha256: imageSha,
    fileId: id(3),
    attachmentId: id(2),
    stagingProvider: "minio",
    stagingBucket: bucket,
    stagingObjectKey: `ritual-staging/${id(5001)}`,
    canonicalProvider: "minio",
    canonicalBucket: bucket,
    canonicalObjectKey: objectKey,
    createdAt: when,
    expiresAt: new Date(when.getTime() + 60_000),
    claimId: id(5002),
    claimStartedAt: when,
    claimExpiresAt: new Date(when.getTime() + 30_000),
    completedAt: new Date(when.getTime() + 1000),
  });
  await db.insert(schema.loomFilesTable).values({
    id: id(3),
    sha256: imageSha,
    byteSize: image.length,
    originalFilename: "native.png",
    contentType: "image/png",
    detectedContentType: "image/png",
    kind: "image",
    storageProvider: "minio",
    bucket,
    objectKey,
    ownerType: "user",
    ownerId,
    visibility: "private",
    imageMeta: { format: "png", width: imageWidth, height: imageHeight },
    audioMeta: null,
    meta: {},
  });
  await db.insert(schema.ritualFileLinks).values({
    id: id(2),
    operationId: id(5001),
    ritualId: id(1),
    fileId: id(3),
    uploaderId: ownerId,
    createdAt: when,
  });
  gates.push({
    gate: "real-owned-minio-fixture",
    region: "auto",
    objectSha256: imageSha,
    bytes: image.length,
    dimensions: [imageWidth, imageHeight],
    uploaderAndReceiptSeeded: true,
    uploadFinalizerCertification: false,
  });
  const publicReader = createSqlPublicRenderedReader(db);
  assert.equal(
    (await publicReader.getRendered(id(10)))?.contentJson,
    compiled.contentJson,
  );
  assert.equal(
    (await publicReader.getRendered(id(10)))?.contentSha256,
    compiled.contentSha256,
  );
  const overflow = fixtures.find((entry) => entry.index === 17)!;
  assert(readRitualReaderV2(overflow.contentJson));
  assert.equal(
    (await publicReader.getRendered(id(17)))?.contentJson,
    overflow.contentJson,
  );
  for (const index of [11, 12])
    assert.equal(
      (await publicReader.getRendered(id(index)))?.contentJson,
      legacy.contentJson,
    );

  phase = "actual-next-http";
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      new URL(origin).port,
    ],
    { cwd: process.cwd(), env: process.env, stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout?.on("data", (data) => {
    serverLog += data.toString();
  });
  server.stderr?.on("data", (data) => {
    serverLog += data.toString();
  });
  let ready = false,
    startupError = false;
  server.once("error", () => {
    startupError = true;
  });
  let nextListeners: ReturnType<typeof ownedProcessListeners> = [];
  for (let attempt = 0; attempt < 80; attempt++) {
    assert(
      !startupError &&
        server.pid &&
        server.exitCode === null &&
        server.signalCode === null,
      "Owned Next exited before readiness",
    );
    const bound = ownedProcessListeners(server.pid);
    if (bound.length) {
      assert.deepEqual(
        bound,
        [
          {
            family: "tcp",
            address: "0100007F",
            port: Number(new URL(origin).port),
          },
        ],
        "Next alone owns the expected loopback listener",
      );
      nextListeners = bound;
    }
    try {
      if (!bound.length) throw Error("Owned Next not listening yet");
      const response = await fetch(origin + "/api/session", {
        signal: AbortSignal.timeout(2000),
      });
      if (response.status === 200) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert(ready, "Actual Next production server ready");
  gates.push({
    gate: "owned-next-listener",
    pidOwnedFdIntersection: true,
    listeners: nextListeners,
  });
  const session = await fetch(origin + "/api/session", {
    headers: { cookie },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).user.id, viewer.id);
  const publicHtml = new Map<number, string>();
  for (const entry of fixtures) {
    const response = await fetch(origin + "/doc/" + id(entry.index), {
      headers: { "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(15_000),
    });
    const html = await response.text(),
      doc = htmlDocument(html);
    assertServedBuild(doc);
    writeFileSync(`${output}/http-${entry.index}.html`, html, { mode: 0o600 });
    assert.equal(response.status, entry.deleted ? 404 : 200, entry.title);
    const closed = entry.scope === "group" || [14, 17].includes(entry.index);
    const reading = doc.querySelector('[aria-label="Ritual reading"]');
    if (closed || entry.deleted) {
      assert.equal(reading, null);
      assert(
        doc
          .querySelector('meta[name="robots"]')
          ?.getAttribute("content")
          ?.includes("noindex"),
      );
      assert(!html.includes(entry.title));
      if (entry.index === 17) {
        for (const value of canaries(overflow.contentJson!))
          assert(!html.includes(value));
        assert(!html.includes("1e20"));
      }
    } else {
      assert(
        !doc
          .querySelector('meta[name="robots"]')
          ?.getAttribute("content")
          ?.includes("noindex"),
      );
      assert(
        doc
          .querySelector('link[rel="canonical"]')
          ?.getAttribute("href")
          ?.endsWith("/doc/" + id(entry.index)),
      );
      assert(doc.querySelector("h1")?.textContent?.includes(entry.title));
      if (entry.index === 16) {
        assertMinimized(html, entry);
        assert(html.includes("Loading ritual..."));
        assert.equal(reading, null);
      } else if ([11, 12].includes(entry.index))
        assert(doc.body.textContent?.includes("Synthetic native legacy body"));
      else {
        assert(reading, "Real pre-JS reading region");
        // React may stream the SVG in a later hidden container; its inline
        // swap script moves it into the figure before client hydration.
        assert.equal(
          doc.querySelectorAll('svg[role="img"]').length,
          1,
          "Real server-streamed hall SVG",
        );
        assert(reading.textContent?.includes("Synthetic footnote"));
        assertMinimized(html, entry);
        if (entry.index === 18)
          assert(reading.textContent?.includes("Élle is ready."));
        if (entry.index === 1)
          assert.equal(
            doc
              .querySelector('img[alt="Synthetic illustration"]')
              ?.getAttribute("src"),
            PROJECTION_FILE_URL,
          );
      }
    }
    publicHtml.set(entry.index, html);
    gates.push({
      gate: "native-http",
      index: entry.index,
      status: response.status,
      readingRegion: !!reading,
      intentionallyFailingOpaqueSsr: entry.index === 16,
    });
  }
  const signed = await fetch(origin + "/doc/" + id(10), {
    headers: { cookie, "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(signed.status, 200);
  const signedHtml = await signed.text();
  assertMinimized(signedHtml, fixtures.find((entry) => entry.index === 10)!);
  writeFileSync(`${output}/http-signed-10.html`, signedHtml, { mode: 0o600 });
  assertServedBuild(htmlDocument(signedHtml));
  const signedDoc = htmlDocument(signedHtml),
    anonymousDoc = htmlDocument(publicHtml.get(10)!);
  assert.equal(readingMarkup(signedDoc), readingMarkup(anonymousDoc));
  assert.equal(
    signedDoc.querySelector('svg[role="img"]')?.outerHTML,
    anonymousDoc.querySelector('svg[role="img"]')?.outerHTML,
  );
  assert.equal(
    signedDoc.querySelector('link[rel="canonical"]')?.outerHTML,
    anonymousDoc.querySelector('link[rel="canonical"]')?.outerHTML,
  );
  gates.push({
    gate: "real-non-editor-equivalence",
    actualSessionEndpoint: true,
    ownerIdDiffersFromViewer: viewer.id !== ownerId,
    equivalentNonHallReadingMarkup: true,
    normalization:
      "React Suspense transport comments only; hall SVG compared separately",
    exactHallSvg: true,
    httpsCookieTransport: false,
  });

  phase = "real-managed-image-read-and-denial";
  const privateHeaders = (response: Response) => {
    assert(response.headers.get("cache-control")?.includes("private"));
    assert(response.headers.get("cache-control")?.includes("no-store"));
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  };
  const imageResponse = await fetch(origin + PROJECTION_FILE_URL, {
    headers: { "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(5000),
  });
  const imageBytes = new Uint8Array(await imageResponse.arrayBuffer());
  writeFileSync(
    `${output}/managed-image-http.json`,
    JSON.stringify(
      {
        status: imageResponse.status,
        headers: Object.fromEntries(
          [
            "content-length",
            "content-encoding",
            "transfer-encoding",
            "etag",
            "cache-control",
            "content-type",
            "vary",
            "x-content-type-options",
            "content-disposition",
          ].map((name) => [name, imageResponse.headers.get(name)]),
        ),
        bytes: imageBytes.length,
        sha256: digest(imageBytes),
      },
      null,
      2,
    ) + "\n",
  );
  assert.equal(imageResponse.status, 200);
  privateHeaders(imageResponse);
  assert.equal(imageResponse.headers.get("content-type"), "image/png");
  const contentLength = imageResponse.headers.get("content-length");
  if (contentLength !== null) assert.equal(Number(contentLength), image.length);
  else assert.equal(imageResponse.headers.get("transfer-encoding"), "chunked");
  assert.equal(imageBytes.length, image.length);
  assert.equal(digest(imageBytes), imageSha);
  const absentUrl = PROJECTION_FILE_URL.replace(
    `id=${id(3)}`,
    `id=${id(9003)}`,
  );
  const absent = await fetch(origin + absentUrl, {
    signal: AbortSignal.timeout(5000),
  });
  const denyStatus = absent.status,
    denyBody = await absent.text();
  assert.equal(denyStatus, 404);
  privateHeaders(absent);
  const expectDenied = async (status = denyStatus, body = denyBody) => {
    const denied = await fetch(origin + PROJECTION_FILE_URL, {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(denied.status, status);
    privateHeaders(denied);
    const bytes = new Uint8Array(await denied.arrayBuffer());
    assert.equal(new TextDecoder().decode(bytes), body);
    assert.notEqual(bytes.length, image.length);
    assert.notDeepEqual(
      [...bytes.slice(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
    );
  };
  // The repository's real soft-delete predicate, with original source URL retained.
  await db
    .update(schema.ritualFileLinks)
    .set({ deletedAt: new Date() })
    .where(eq(schema.ritualFileLinks.id, id(2)));
  assert.equal(
    digest(await storedImage()),
    imageSha,
    "Revocation is not a missing-object failure",
  );
  await expectDenied();
  await db
    .update(schema.ritualFileLinks)
    .set({ deletedAt: null })
    .where(eq(schema.ritualFileLinks.id, id(2)));
  await storage.send(
    new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }),
  );
  // A reachable metadata record whose storage read fails has always used the
  // shared handler's generic error; it must never disclose the storage error.
  await assert.rejects(
    storage.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey })),
    (error) =>
      error instanceof Error &&
      error.name === "NoSuchKey" &&
      "$metadata" in error &&
      (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404,
  );
  await expectDenied(
    500,
    JSON.stringify({
      error: {
        code: "internal_error",
        message: "Internal server error.",
      },
    }),
  );
  await putImage();
  const objects = await storage.send(
    new ListObjectsV2Command({ Bucket: bucket }),
  );
  assert.deepEqual(
    objects.Contents?.map((row) => row.Key),
    [objectKey],
  );
  assert(
    !objects.Contents?.some((row) => row.Key?.startsWith("ritual-staging/")),
  );
  gates.push({
    gate: "real-next-managed-image",
    exactBytes: true,
    privateHeaders: true,
    revokedLinkDeniedWhileObjectPresent: true,
    missingObjectRequestFailsWithMetadataPresent: true,
    actualS3MissingError: { name: "NoSuchKey", httpStatusCode: 404 },
    revokedAndUnknownUniform404: true,
    missingObjectGeneric500: true,
    noUnexpectedObjectKeys: true,
    storage: "real owned MinIO; not R2/TLS/upload-finalizer proof",
  });

  phase = "real-browser-acceptance";
  gates.push(
    ...(await checkPublicReaderBrowser({
      origin,
      output,
      buildId: expectedBuild.id,
      cookie,
      viewerId: viewer.id,
      cases: fixtures.map((entry) => ({
        index: entry.index,
        title: entry.title,
        forbidden: [
          ...canaries(entry.contentJson ?? entry.compiled.contentJson),
          digest(entry.contentJson ?? entry.compiled.contentJson),
        ],
      })),
      literal: PROJECTION_LITERAL,
      fileUrl: PROJECTION_FILE_URL,
      imageSha,
      imageLength: image.length,
      async setImageRevoked(revoked) {
        await db
          .update(schema.ritualFileLinks)
          .set({ deletedAt: revoked ? new Date() : null })
          .where(eq(schema.ritualFileLinks.id, id(2)));
        assert.equal(digest(await storedImage()), imageSha);
      },
    })),
  );
  assert.deepEqual(
    nativePublicBuild(process.cwd()),
    expectedBuild,
    "Runner start/end and parent build identity match",
  );
  gates.push({
    gate: "native-served-build-identity",
    engine: expectedBuild.engine,
    buildId: expectedBuild.id,
    fingerprint: expectedBuild,
    allHttpAndNavigationBuildIdsChecked: true,
  });
  phase = "original-source-and-artifact-unchanged";
  for (const entry of fixtures) {
    const [revision] = await db
      .select()
      .from(schema.ritualRevisions)
      .where(eq(schema.ritualRevisions.id, id(1000 + entry.index)));
    assert.equal(revision.source, entry.source);
    assert.equal(revision.sourceSha256, entry.compiled.sourceSha256);
    const rows = entry.archive
      ? await db
          .select()
          .from(schema.legacyRitualCompiledArchives)
          .where(
            eq(schema.legacyRitualCompiledArchives.ritualId, id(entry.index)),
          )
      : await db
          .select()
          .from(schema.ritualCompiledArtifacts)
          .where(eq(schema.ritualCompiledArtifacts.id, id(2000 + entry.index)));
    assert.equal(rows.length, 1);
    assert.equal(
      rows[0].contentJson,
      entry.contentJson ?? entry.compiled.contentJson,
    );
    assert.equal(rows[0].contentSha256, digest(rows[0].contentJson));
  }
  gates.push({
    gate: "original-source-and-artifact-unchanged",
    exactSourceAndArtifactBytes: true,
    allCases: fixtures.length,
  });
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(
      {
        tag: process.env.MAGICKLI_NATIVE_PUBLIC_ENGINE,
        buildId: readFileSync(".next/BUILD_ID", "utf8").trim(),
        gates,
        browser: "PASS",
        nativeImageServing:
          "real owned MinIO HTTP bytes/headers/revocation/missing-object and Chromium PASS",
        productionOffer: "CURRENT1 unchanged",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Native public-reader HTTP, RSC and browser case matrices passed.",
  );
} catch (error) {
  // Never serialize a driver error/cause: those can contain ephemeral auth tokens.
  writeFileSync(
    `${output}/failure.json`,
    JSON.stringify(
      {
        phase,
        error:
          error instanceof assert.AssertionError
            ? safe(error.message)
            : error instanceof Error
              ? error.name
              : "Unknown failure",
        gates,
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
  throw Error(
    "Native public reader gate failed; inspect its synthetic phase artifact",
  );
} finally {
  try {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const ended = new Promise((resolve) => server!.once("exit", resolve));
      const force = setTimeout(() => {
        if (server && server.exitCode === null && server.signalCode === null)
          server.kill("SIGKILL");
      }, 5000);
      try {
        server.kill("SIGTERM");
        await ended;
      } finally {
        clearTimeout(force);
      }
    }
    writeFileSync(`${output}/server.log`, safe(serverLog), { mode: 0o600 });
  } finally {
    try {
      await client.end({ timeout: 5 });
    } finally {
      storage?.destroy();
    }
  }
}
