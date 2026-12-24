import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  globSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { createServer as createSocketServer } from "node:net";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../../src/offline/lease";
import {
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  RITUAL_CAPABILITIES_HEADER,
} from "../../src/offline/ritualCapabilities";
import { Browser } from "../docs-screenshots/browser.mts";

// Keep Node bootstrap outside the browser-only seed dependency graph. The
// seeded result below checks these synthetic bootstrap identities for drift.
const SYNTHETIC_READER_OWNER = "019af085-0000-7000-8000-000000000001";
const SYNTHETIC_READER_RITUAL = "019af085-0000-7000-8000-000000000002";
const SYNTHETIC_READER_TITLE = "Synthetic private participant reading";

const root = fileURLToPath(new URL("../../", import.meta.url));
assert(
  !readdirSync(root).some(
    (name) =>
      name === ".env" || (name.startsWith(".env.") && name !== ".env.ci"),
  ),
  "Use an isolated worktree without env files except CI placeholders",
);
const tag = process.argv[2] ?? "webpack";
assert(["webpack", "turbopack"].includes(tag), "Choose built engine");
const output = `${root}/output/ritual-private-reader/${tag}`;
mkdirSync(output, { recursive: true });
for (const name of ["failure.json", "failure.webp", "results.json"])
  rmSync(`${output}/${name}`, { force: true });
await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  cacheDir: `${output}/vite-cache`,
  resolve: { alias: { "@": `${root}/src` } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: `${output}/seed`,
    emptyOutDir: true,
    lib: {
      entry: `${root}/scripts/ritual-participants-feasibility/private-reader-seed.ts`,
      formats: ["es"],
      fileName: "seed",
    },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
const seedBytes = readFileSync(`${output}/seed/seed.mjs`);
const appPort = await new Promise<number>((resolve, reject) => {
  const socket = createSocketServer();
  socket.once("error", reject);
  socket.listen(0, "127.0.0.1", () => {
    const address = socket.address();
    assert(address && typeof address !== "string");
    socket.close(() => resolve(address.port));
  });
});
const requests: {
  method: string;
  path: string;
  url: string;
  body: string;
  capabilities?: string;
}[] = [];
const results: Record<string, unknown>[] = [];
const timings: Record<string, number> = {};
let syntheticHallCatalog: Record<string, unknown>[] | null = null;
let syntheticHallSession = false;
type RepairSeed = Awaited<
  ReturnType<
    typeof import("./private-reader-seed").seedSyntheticRepairablePrivateReader
  >
>;
let syntheticRepair: RepairSeed | null = null;
let browser: Browser | undefined, app: ChildProcess | undefined;
const proxy = createServer((incoming, response) => {
  const path = new URL(incoming.url ?? "/", "http://synthetic.invalid")
    .pathname;
  const entry = {
    method: incoming.method ?? "GET",
    path,
    url: incoming.url ?? "/",
    body: "",
    capabilities: incoming.headers[RITUAL_CAPABILITIES_HEADER.toLowerCase()] as
      | string
      | undefined,
  };
  requests.push(entry);
  incoming.on("data", (chunk: Buffer) => {
    if (entry.body.length < 64 * 1024) entry.body += chunk.toString("utf8");
  });
  const send = (
    status: number,
    type: string,
    body: string | Buffer,
    headers: Record<string, string> = {},
  ) => {
    response.writeHead(status, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      ...headers,
    });
    response.end(body);
  };
  if (incoming.method === "GET" && path === "/__ritual_seed")
    return send(
      200,
      "text/html",
      '<!doctype html><meta charset="utf-8"><title>Synthetic private reader fixture</title><p>Synthetic seeding page</p>',
    );
  if (incoming.method === "GET" && path === "/__ritual_seed.mjs")
    return send(200, "text/javascript", seedBytes);
  if (incoming.method === "GET" && incoming.url === "/api/session")
    return send(
      200,
      "application/json",
      JSON.stringify({
        user: {
          id: SYNTHETIC_READER_OWNER,
          name: "Synthetic Reader",
          image: null,
        },
        admin: false,
      }),
    );
  if (incoming.method === "GET" && path === "/api/auth/get-session") {
    // Preserve A5b's signed-out browser chrome; the later temple-tab phase
    // explicitly supplies the settled server session that island requires.
    if (!syntheticHallSession) return send(200, "application/json", "null");
    const createdAt = new Date().toISOString();
    return send(
      200,
      "application/json",
      JSON.stringify({
        session: {
          id: "synthetic-native-session",
          token: "synthetic-native-token",
          userId: SYNTHETIC_READER_OWNER,
          createdAt,
          updatedAt: createdAt,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          ipAddress: null,
          userAgent: null,
        },
        user: {
          id: SYNTHETIC_READER_OWNER,
          name: "Synthetic Reader",
          email: "synthetic-reader@example.invalid",
          emailVerified: true,
          image: null,
          createdAt,
          updatedAt: createdAt,
        },
      }),
    );
  }
  if (incoming.method === "GET" && path === "/api/ui-locale")
    return send(
      200,
      "application/json",
      JSON.stringify({
        userId: syntheticHallSession ? SYNTHETIC_READER_OWNER : null,
        locale: null,
      }),
    );
  if (incoming.method === "POST" && path === "/api/rituals/permission") {
    const repair = syntheticRepair;
    if (!repair)
      return send(503, "application/json", '{"error":"synthetic-temporary"}');
    incoming.on("end", () => {
      try {
        const request = JSON.parse(entry.body) as Record<string, unknown>;
        assert.equal(entry.capabilities, CURRENT_RITUAL_CAPABILITIES_HEADER);
        assert.equal(request.version, 3);
        assert.equal(request.expectedActorId, SYNTHETIC_READER_OWNER);
        assert.equal(request.ritualId, SYNTHETIC_READER_RITUAL);
        assert.equal(typeof request.requestId, "string");
        const now = Date.now();
        send(
          200,
          "application/json",
          JSON.stringify({
            version: 3,
            requestId: request.requestId,
            ownerId: SYNTHETIC_READER_OWNER,
            ritualId: SYNTHETIC_READER_RITUAL,
            routeAlias: null,
            permission: {
              version: 2,
              requestId: request.requestId,
              ownerId: SYNTHETIC_READER_OWNER,
              ritualId: SYNTHETIC_READER_RITUAL,
              kind: "granted",
              editor: null,
              rendered: { kind: "available", descriptor: repair.descriptor },
              grant: {
                version: 1,
                leaseId: request.requestId,
                ownerId: SYNTHETIC_READER_OWNER,
                ritualId: SYNTHETIC_READER_RITUAL,
                checkedAtMs: now,
                respondedAtMs: now,
                expiresAtMs: now + OFFLINE_AUTHORIZATION_WINDOW_MS,
                sourceEdit: false,
              },
            },
            bundle: {
              bundleId: repair.bundleId,
              manifestSha256: repair.manifestSha256,
              manifestJson: repair.manifestJson,
            },
          }),
          { "Cache-Control": "private, no-store" },
        );
      } catch {
        send(
          400,
          "application/json",
          '{"error":"synthetic-invalid-repair-request"}',
        );
      }
    });
    return;
  }
  if (incoming.method === "GET" && syntheticRepair) {
    const repair = syntheticRepair;
    const asset = repair.assets.find(
      (row) =>
        path ===
        `/api/rituals/assets/${repair.ritualId}/${repair.bundleId}/${row.key}`,
    );
    if (asset)
      return send(200, asset.mime, Buffer.from(asset.body, "utf8"), {
        "Cache-Control": "private, no-store",
        "Content-Length": String(asset.bytes),
        "X-Content-SHA256": asset.sha256,
      });
  }
  if (
    incoming.method === "GET" &&
    path === "/api/rituals/catalog" &&
    syntheticHallCatalog
  )
    return send(
      200,
      "application/json",
      JSON.stringify({
        rituals: syntheticHallCatalog.map(
          ({ id, title, templeSlug, templeName, hallCount }) => ({
            id,
            title,
            templeSlug,
            templeName,
            hallCount,
          }),
        ),
      }),
    );
  // This is explicitly the non-SW reader gate. Do not bypass production CSP.
  if (path === "/sw.js")
    return send(404, "text/plain", "Synthetic gate excludes service workers");
  const upstream = httpRequest(
    {
      hostname: "127.0.0.1",
      port: appPort,
      method: incoming.method,
      path: incoming.url,
      headers: incoming.headers,
    },
    (upstreamResponse) => {
      response.writeHead(
        upstreamResponse.statusCode ?? 502,
        upstreamResponse.headers,
      );
      upstreamResponse.pipe(response);
    },
  );
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  incoming.pipe(upstream);
});
await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const address = proxy.address();
assert(address && typeof address !== "string");
const origin = `http://127.0.0.1:${address.port}`;
const route = `/doc/${SYNTHETIC_READER_RITUAL}`;
const env: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  ROOT_URL: origin,
  NEXTAUTH_URL: origin,
  BETTER_AUTH_URL: origin,
  AUTH_SECRET: "ci-build-only-not-a-production-secret",
  BETTER_AUTH_SECRET: "ci-build-only-better-auth-secret-0123456789",
  GOOGLE_CLIENT_ID: "ci-build-only-google-client",
  GOOGLE_CLIENT_SECRET: "ci-build-only-google-secret",
  MONGO_URL: "mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=100",
  DATABASE_URL: "postgresql://build:build@127.0.0.1:1/build?sslmode=disable",
  DATABASE_URL_UNPOOLED:
    "postgresql://build:build@127.0.0.1:1/build?sslmode=disable",
};
const log = createWriteStream(`${output}/server.log`);
const seedCall = (call: string) =>
  browser!.evaluate(
    `import(${JSON.stringify(origin + "/__ritual_seed.mjs")}).then(seed=>seed.${call})`,
  );
const ready = () =>
  browser!.waitFor(
    `!![...document.querySelectorAll('h1')].find(e=>e.textContent===${JSON.stringify(SYNTHETIC_READER_TITLE)})`,
  );
const input = `document.querySelector('form input')`;
const pageChecks: unknown[] = [];
async function checkPageErrors() {
  const page = await browser!.evaluate<{ url: string; errors: string[] }>(
    `({url:location.href,errors:window.__ritualReaderProbe.errors})`,
  );
  assert(
    page.errors.length === 0,
    `No console, uncaught or unhandled-rejection error on ${page.url}: ${page.errors.join("; ")}`,
  );
  pageChecks.push(page);
}
let pageOpened = false;
async function goto(path: string) {
  if (pageOpened) await checkPageErrors();
  await browser!.goto(origin + path);
  pageOpened = true;
}
async function watchLifecycle() {
  // A conditional DevTools logpoint reads scalar state from the actual bundled
  // getter. Keep Next's served bytes untouched and expose no app/runtime API.
  const getters: { chunk: string; lineNumber: number; columnNumber: number }[] =
    [];
  for (const chunk of globSync("**/*.js", {
    cwd: `${root}/.next/static/chunks`,
  })) {
    const source = readFileSync(`${root}/.next/static/chunks/${chunk}`, "utf8");
    const getter =
      /get state\(\)\s*\{\s*return\s*\{\s*phase:\s*this\.phase,/.exec(source);
    if (
      !getter ||
      !source
        .slice(getter.index, getter.index + 240)
        .includes("lockReason:this.lockReason")
    )
      continue;
    const offset = source.indexOf("return", getter.index);
    getters.push({
      chunk,
      lineNumber: source.slice(0, offset).split("\n").length - 1,
      columnNumber: offset - source.lastIndexOf("\n", offset) - 1,
    });
  }
  assert.equal(
    getters.length,
    1,
    "One actual built lifecycle getter for the test-only logpoint",
  );
  const getter = getters[0];
  await browser!.send("Debugger.enable");
  const { breakpointId } = await browser!.send<{ breakpointId: string }>(
    "Debugger.setBreakpointByUrl",
    {
      urlRegex:
        "/_next/static/chunks/" +
        getter.chunk.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
        "$",
      lineNumber: getter.lineNumber,
      columnNumber: getter.columnNumber,
      condition: `(()=>{const p=globalThis.__ritualReaderProbe;if(p&&typeof this.lockReason==='string'){const s={phase:this.phase,lockReason:this.lockReason,revalidating:this.revalidating};const key=JSON.stringify(s);if(key!==p.lifecycleKey){p.lifecycle.push(s);p.lifecycleKey=key}}return false})()`,
    },
  );
  return async () => {
    await browser!.send("Debugger.removeBreakpoint", { breakpointId });
    await browser!.send("Debugger.disable");
  };
}
async function setInput(value: string) {
  await browser!.evaluate(
    `(()=>{const el=${input}; if(!el)throw Error('Missing form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
}
async function editParticipant() {
  await browser!.evaluate(`document.querySelector('details summary').click()`);
  await setInput("Soror");
  await browser!.evaluate(
    `(()=>{const el=document.querySelector('form select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'they');el.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await browser!.waitFor(
    `document.querySelector('form input:last-of-type')?.value==='themself' || [...document.querySelectorAll('form input')].at(-1)?.value==='themself'`,
  );
  await browser!.evaluate(`document.querySelector('form').requestSubmit()`);
  await browser!.waitFor(
    `!![...document.querySelectorAll('.say')].find(e=>e.textContent.includes('Soror Stolistes. They are ready.'))`,
  );
  await setInput("Unfinished local title");
}
try {
  app = spawn(
    process.execPath,
    [
      `${root}/node_modules/next/dist/bin/next`,
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(appPort),
    ],
    { cwd: root, env },
  );
  app.stdout!.pipe(log);
  app.stderr!.pipe(log);
  let booted = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(origin + "/about")).ok) {
        booted = true;
        break;
      }
    } catch {}
    assert(app.exitCode === null, "Next server exited before readiness");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert(booted, "Actual Next app readiness");
  const shell = await fetch(origin + route),
    html = await shell.text();
  assert.equal(shell.status, 200);
  assert(
    !html.includes(SYNTHETIC_READER_TITLE) &&
      !html.includes("Unfinished local title"),
    "SSR shell has no private fixture prose",
  );
  results.push({
    gate: "actual-private-SSR-shell",
    csp: shell.headers.get("content-security-policy"),
    privateProseSSR: false,
  });
  browser = await Browser.launch();
  await browser.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(()=>{
    const probe=window.__ritualReaderProbe={created:[],revoked:[],errors:[],hashes:[],lifecycle:[],longTasks:[],longTaskSupported:false};
    if(typeof PerformanceObserver==='function'&&PerformanceObserver.supportedEntryTypes.includes('longtask')){probe.longTaskSupported=true;new PerformanceObserver(list=>{for(const entry of list.getEntries())probe.longTasks.push(entry.duration)}).observe({type:'longtask',buffered:true})}
    const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
    URL.createObjectURL=(blob)=>{const url=create(blob);probe.created.push(url);return url};
    URL.revokeObjectURL=(url)=>{probe.revoked.push(url);return revoke(url)};
    const digest=crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest=async(...args)=>{const start=performance.now();try{return await digest(...args)}finally{probe.hashes.push({bytes:args[1].byteLength,ms:performance.now()-start})}};
    const error=console.error;console.error=(...args)=>{probe.errors.push(args.map(String).join(' '));error(...args)};
    window.addEventListener('error',event=>probe.errors.push(event.message));
    window.addEventListener('unhandledrejection',event=>probe.errors.push(String(event.reason)));
  })();`,
  });
  await browser.viewport(390, 844, true);
  await goto("/__ritual_seed");
  const initialSeed = (await seedCall(
    "seedSyntheticRepairablePrivateReader()",
  )) as RepairSeed;
  assert.equal(initialSeed.ownerId, SYNTHETIC_READER_OWNER);
  assert.equal(initialSeed.ritualId, SYNTHETIC_READER_RITUAL);
  assert.equal(initialSeed.title, SYNTHETIC_READER_TITLE);
  assert.equal(initialSeed.assetBytes, 64 * 1024);
  assert.equal(initialSeed.descriptor.outputFormatVersion, "1");
  assert.equal(
    createHash("sha256").update(initialSeed.manifestJson, "utf8").digest("hex"),
    initialSeed.manifestSha256,
  );
  assert.equal(initialSeed.assets.length, 1);
  for (const asset of initialSeed.assets) {
    assert.equal(Buffer.byteLength(asset.body, "utf8"), asset.bytes);
    assert.equal(
      createHash("sha256").update(asset.body, "utf8").digest("hex"),
      asset.sha256,
    );
  }
  const legacyNavigationStart = performance.now();
  await goto(route);
  await ready();
  await browser.waitFor(
    `document.body.innerText.includes('Synthetic legacy reader body') && document.querySelector('img[alt="Synthetic illustration"]').naturalWidth>0`,
  );
  timings.profile1NavigationToImageMs =
    performance.now() - legacyNavigationStart;
  results.push({
    gate: "native-profile1",
    hashes: await browser.evaluate(`window.__ritualReaderProbe.hashes`),
    image: await browser.evaluate(
      `document.querySelector('img[alt="Synthetic illustration"]').src`,
    ),
  });
  assert(
    await browser.evaluate(
      `window.__ritualReaderProbe.hashes.some(item=>item.bytes===65536)`,
    ),
    "Actual reader hashes the 64 KiB synthetic asset",
  );
  const initialURL = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  await seedCall("corruptSyntheticPrivateReaderAsset()");
  await browser.waitFor(
    `!!document.querySelector('[role="alert"]')&&document.body.textContent.includes('download a fresh copy')&&!document.body.textContent.includes(${JSON.stringify(SYNTHETIC_READER_TITLE)})`,
  );
  assert(
    await browser.evaluate(
      `window.__ritualReaderProbe.revoked.includes(${JSON.stringify(initialURL.split("#")[0])})`,
    ),
  );
  const repairStart = requests.length;
  syntheticRepair = initialSeed;
  try {
    await browser.evaluate(
      `(()=>{const button=[...document.querySelectorAll('button')].find(node=>node.textContent==='Retry');if(!button)throw Error('Missing unavailable Retry');button.click()})()`,
    );
    await ready();
    await browser.waitFor(
      `document.querySelector('img[alt="Synthetic illustration"]')?.naturalWidth>0`,
    );
    const repairedURL = await browser.evaluate<string>(
      `document.querySelector('img[alt="Synthetic illustration"]').src`,
    );
    assert.notEqual(repairedURL, initialURL);
    assert.equal(
      await browser.evaluate(
        `fetch(${JSON.stringify(initialURL)}).then(response=>response.ok,()=>false)`,
      ),
      false,
    );
    const digest = await browser.evaluate<{ bytes: number; sha256: string }>(
      `(async()=>{const data=await fetch(${JSON.stringify(repairedURL)}).then(response=>response.arrayBuffer());return {bytes:data.byteLength,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),byte=>byte.toString(16).padStart(2,'0')).join('')}})()`,
    );
    assert.equal(digest.bytes, initialSeed.assets[0].bytes);
    assert.equal(digest.sha256, initialSeed.assets[0].sha256);
    const identities = (await seedCall("inspectSyntheticPrivateReader()")) as {
      bundleIdentities: {
        ownerId: string;
        ritualId: string;
        version: number;
        bundleId: string;
        manifestSha256: string;
      }[];
    };
    assert.deepEqual(identities.bundleIdentities, [
      {
        ownerId: initialSeed.ownerId,
        ritualId: initialSeed.ritualId,
        version: 1,
        bundleId: initialSeed.bundleId,
        manifestSha256: initialSeed.manifestSha256,
      },
    ]);
    const api = requests
      .slice(repairStart)
      .filter((request) => request.path.startsWith("/api/"));
    const permissions = api.filter(
      (request) => request.path === "/api/rituals/permission",
    );
    assert.equal(permissions.length, 1);
    assert.equal(JSON.parse(permissions[0].body).version, 3);
    assert.equal(
      permissions[0].capabilities,
      CURRENT_RITUAL_CAPABILITIES_HEADER,
    );
    const assetPath = `/api/rituals/assets/${initialSeed.ritualId}/${initialSeed.bundleId}/${initialSeed.assets[0].key}`;
    assert.equal(
      api.filter(
        (request) => request.method === "GET" && request.path === assetPath,
      ).length,
      1,
    );
    assert(
      api.every(
        (request) =>
          (request.method === "POST" &&
            request.path === "/api/rituals/permission") ||
          (request.method === "GET" && request.path === assetPath),
      ),
    );
    await checkPageErrors();
    results.push({
      gate: "native-profile1-same-identity-replacement",
      digest,
      identity: identities.bundleIdentities[0],
      requests: api.map(({ method, path, body }) => ({
        method,
        path,
        version: body ? JSON.parse(body).version : undefined,
      })),
      priorURLRevoked: true,
    });
  } finally {
    syntheticRepair = null;
  }
  await goto("/__ritual_seed");
  await seedCall("seedSyntheticPrivateReader(2)");
  const participantNavigationStart = performance.now();
  await goto(route);
  await ready();
  await browser.evaluate(
    `document.querySelector('img[alt="Synthetic illustration"]')?.scrollIntoView({block:'center'})`,
  );
  await browser.waitFor(
    `document.querySelector('img[alt="Synthetic illustration"]')?.naturalWidth>0`,
  );
  await browser.evaluate(
    `document.querySelector('figure')?.scrollIntoView({block:'center'})`,
  );
  await browser.waitFor(`!!document.querySelector('figure svg')`);
  timings.profile2NavigationToHallIncludingScrollMs =
    performance.now() - participantNavigationStart;
  const imageURL = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  assert(imageURL.startsWith("blob:") && imageURL.endsWith("#part"));
  assert(
    await browser.evaluate(`fetch(${JSON.stringify(imageURL)}).then(r=>r.ok)`),
    "Native bound blob is readable",
  );
  const before = await seedCall("inspectSyntheticPrivateReader()");
  const localBefore = await browser.evaluate(`({...localStorage})`);
  await editParticipant();
  assert.deepEqual(
    await seedCall("inspectSyntheticPrivateReader()"),
    before,
    "Local edits leave persisted bundle/stores unchanged",
  );
  assert.deepEqual(
    await browser.evaluate(`({...localStorage})`),
    localBefore,
    "Local edits store no preferences",
  );
  assert.equal(await browser.evaluate(`location.search`), "");
  const imageBeforeRenew = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  const renewalStart = performance.now();
  await seedCall("renewSyntheticPrivateReader()");
  await browser.waitFor(
    `document.querySelector('img[alt="Synthetic illustration"]')?.src!==${JSON.stringify(imageBeforeRenew)} && document.querySelector('form input')?.value==='Unfinished local title'`,
  );
  timings.renewalToFreshImageAndDraftMs = performance.now() - renewalStart;
  assert(
    await browser.evaluate(
      `document.body.textContent.includes('Soror Stolistes. They are ready.')`,
    ),
    "Same artifact keeps applied forms",
  );
  assert.equal(
    await browser.evaluate(
      `fetch(${JSON.stringify(imageBeforeRenew)}).then(r=>r.ok,()=>false)`,
    ),
    false,
    "Old display URL revoked",
  );
  assert.deepEqual(
    await browser.evaluate(`({...localStorage})`),
    localBefore,
    "Renewal stores no preferences",
  );
  results.push({
    gate: "native-profile2-local-and-renewal",
    probe: await browser.evaluate(`window.__ritualReaderProbe`),
  });
  await browser.evaluate(
    `(()=>{window.__ritualReaderInput=document.querySelector('form input');return true})()`,
  );
  const beforeLocaleImage = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  const stopLifecycle = await watchLifecycle();
  await browser.click('button[aria-label="menu"],button[aria-label="תפריט"]');
  await browser.click('[role="combobox"]', "English");
  await browser.click('[role="option"]', "עברית");
  await browser.waitFor(
    `document.documentElement.lang==='he' && document.documentElement.dir==='rtl'`,
  );
  // The app may also revalidate access here. A5a separately proves in-place
  // locale DOM identity; private revalidation promises preference retention.
  await ready();
  await browser.waitFor(
    `document.querySelector('form input')?.value==='Unfinished local title'`,
  );
  assert(
    await browser.evaluate(
      `document.body.textContent.includes('Soror Stolistes. They are ready.')`,
    ),
    "Locale keeps applied settings",
  );
  const localeDOMPreserved = await browser.evaluate<boolean>(
    `document.querySelector('form input')===window.__ritualReaderInput`,
  );
  const afterLocaleImage = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  const localeTransitions = await browser.evaluate<
    { phase: string; lockReason: string; revalidating: boolean }[]
  >(`window.__ritualReaderProbe.lifecycle`);
  await stopLifecycle();
  assert(
    localeTransitions.length > 0,
    "Read actual coordinator state during the locale gate",
  );
  if (!localeDOMPreserved) {
    assert.notEqual(
      afterLocaleImage,
      beforeLocaleImage,
      "Replaced private DOM accompanies a fresh display load",
    );
    assert.equal(
      await browser.evaluate(
        `fetch(${JSON.stringify(beforeLocaleImage)}).then(r=>r.ok,()=>false)`,
      ),
      false,
      "Revalidation retired the old display URL",
    );
  }
  results.push({
    gate: "native-locale-preference-retention",
    localeDOMPreserved,
    displayReloaded: afterLocaleImage !== beforeLocaleImage,
    localeTransitions,
    lifecycleCapture:
      "Test-only CDP conditional logpoint at the built lifecycle getter; scalar state only, no app API or altered Next bytes",
  });
  await browser.evaluate(`delete window.__ritualReaderInput`);
  await browser.evaluate(
    `document.querySelector('.MuiDrawer-modal .MuiBackdrop-root')?.click()`,
  );
  assert(
    await browser.evaluate(
      `(()=>{const image=document.querySelector('img[alt="Synthetic illustration"]');const prose=image.closest('[lang="en"][dir="ltr"]');return !!prose&&getComputedStyle(prose).direction==='ltr'&&getComputedStyle(document.querySelector('[data-ritual-frame="task"]')).direction==='ltr'})()`,
    ),
    "Physical English boundary under Hebrew UI",
  );
  await browser.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: "dark" }],
  });
  await browser.waitFor(`document.documentElement.classList.contains('dark')`);
  const dark = await browser.evaluate<{
    background: string;
    color: string;
    marginLeft: number;
    marginRight: number;
  }>(
    `(()=>{const style=getComputedStyle(document.querySelector('[data-ritual-frame="task"]'));return {background:style.backgroundColor,color:style.color,marginLeft:parseFloat(style.marginLeft),marginRight:parseFloat(style.marginRight)}})()`,
  );
  const channels = (value: string) =>
    value
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number);
  assert(
    channels(dark.background).every((v) => v < 128),
    "English task uses dark background",
  );
  assert(
    channels(dark.color).every((v) => v > 128),
    "English task uses light text",
  );
  assert(
    dark.marginRight > dark.marginLeft,
    "English other-role task has physical right margin",
  );
  assert(
    await browser.evaluate(`document.documentElement.scrollWidth<=innerWidth`),
    "Hebrew private reader mobile overflow",
  );
  writeFileSync(
    `${output}/private-reader-hebrew-dark.webp`,
    await browser.screenshot(),
  );
  results.push({ gate: "native-hebrew-dark-english-prose", ...dark });
  await browser.click('button[aria-label="תפריט הקריאה"]');
  await browser.click('[role="menuitem"]', "גודל הכתב");
  await browser.waitFor(
    `!!document.querySelector('.MuiPopover-paper:not(.MuiMenu-paper)')`,
  );
  const zoom = await browser.evaluate<{
    left: number;
    right: number;
    arrowLeft: string;
    arrowRight: string;
  }>(
    `(()=>{const el=document.querySelector('.MuiPopover-paper:not(.MuiMenu-paper)');const rect=el.getBoundingClientRect();const arrow=getComputedStyle(el,'::before');return {left:rect.left,right:rect.right,arrowLeft:arrow.left,arrowRight:arrow.right}})()`,
  );
  assert(
    zoom.left >= 0 && zoom.right <= 390,
    "Native zoom menu stays within viewport",
  );
  assert.equal(zoom.arrowLeft, "-5px");
  assert(
    zoom.arrowRight === "auto" || parseFloat(zoom.arrowRight) >= 0,
    "Native arrow does not point from the opposite edge",
  );
  await browser.evaluate(
    `document.querySelector('.MuiPopover-root .MuiBackdrop-root').click()`,
  );
  await browser.waitFor(
    `!document.querySelector('.MuiPopover-paper:not(.MuiMenu-paper)')`,
  );
  await browser.click('button[aria-label="תפריט הקריאה"]');
  await browser.click('[role="menuitem"]', "תוכן העניינים");
  await browser.waitFor(`!!document.querySelector('#toc .MuiMenu-paper')`);
  const contents = await browser.evaluate<{
    left: number;
    right: number;
    english: boolean;
  }>(
    `(()=>{const el=document.querySelector('#toc .MuiMenu-paper');const rect=el.getBoundingClientRect();return {left:rect.left,right:rect.right,english:!!el.querySelector('[lang="en"][dir="ltr"]')}})()`,
  );
  assert(
    contents.left >= 0 && contents.right <= 390 && contents.english,
    "Native contents menu and authored language",
  );
  await browser.evaluate(
    `document.querySelector('#toc .MuiBackdrop-root').click()`,
  );
  await browser.waitFor(`!document.querySelector('#toc .MuiMenu-paper')`);
  await browser.click('button[aria-label="תפריט הקריאה"]');
  await browser.click('[role="menuitem"]', "אולמות");
  await browser.waitFor(
    `!!document.querySelector('[role="dialog"] figure svg')`,
  );
  assert(
    await browser.evaluate(
      `(()=>{const figure=document.querySelector('[role="dialog"] figure');return figure.lang==='en'&&figure.dir==='ltr'&&getComputedStyle(figure).direction==='ltr'})()`,
    ),
    "Native hall drawing has physical English boundary",
  );
  await browser.evaluate(
    `(()=>{const dialog=[...document.querySelectorAll('[role="dialog"]')].find(el=>el.querySelector('figure'));dialog.querySelector('button[aria-label="סגירה"]').click()})()`,
  );
  await browser.waitFor(`!document.querySelector('[role="dialog"] figure')`);
  results.push({ gate: "native-hebrew-menus-and-hall", zoom, contents });

  const awayImage = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  await browser.evaluate(
    `window.__ritualReaderDocumentToken='same-private-client-document'`,
  );
  const target = "/doc/019af085-0000-7000-8000-000000000999";
  // Next 16.4.6 exposes this router for debugging. Use it only in this fixture,
  // within the same dynamic root; crossing to About reloads the whole document.
  await browser.evaluate(
    `(()=>{if(!window.next?.router)throw Error('Missing pinned Next debug router');window.next.router.push(${JSON.stringify(target)});return true})()`,
  );
  await browser.waitFor(`location.pathname===${JSON.stringify(target)}`);
  assert.equal(
    await browser.evaluate(`window.__ritualReaderDocumentToken`),
    "same-private-client-document",
    "Route-away uses actual client navigation",
  );
  await browser.waitFor(
    `!document.body.textContent.includes(${JSON.stringify(SYNTHETIC_READER_TITLE)}) && window.__ritualReaderProbe.revoked.includes(${JSON.stringify(awayImage.split("#")[0])})`,
  );
  assert(
    !(await browser.evaluate(
      `document.body.textContent.includes(${JSON.stringify(SYNTHETIC_READER_TITLE)})||document.body.textContent.includes('Unfinished local title')`,
    )),
    "No private text in visible or hidden route DOM",
  );
  assert(
    !(await browser.evaluate(
      `[...document.querySelectorAll('input')].some(input=>input.value==='Unfinished local title')`,
    )),
    "No private draft value in visible or hidden route inputs",
  );
  assert.equal(
    await browser.evaluate(
      `fetch(${JSON.stringify(awayImage)}).then(r=>r.ok,()=>false)`,
    ),
    false,
    "Client route-away revokes old image",
  );
  results.push({
    gate: "native-client-route-away",
    target,
    hiddenDOMCleared: true,
  });
  await goto(route);
  await ready();

  const registrations = await browser.evaluate<number>(
    `navigator.serviceWorker.getRegistrations().then(r=>r.length)`,
  );
  assert.equal(registrations, 0, "Explicit non-SW gate");
  assert.equal(
    await browser.evaluate(`!!navigator.serviceWorker.controller`),
    false,
  );
  await seedCall("replaceSyntheticPrivateReader()");
  await browser.waitFor(
    `document.querySelector('form input')?.value==='Frater' && document.body.textContent.includes('Frater Stolistes. He is ready.')`,
  );
  results.push({ gate: "native-artifact-reset" });
  await goto("/__ritual_seed");
  await seedCall("seedSyntheticPrivateReader(2,2)");
  await goto(route);
  await ready();
  await browser.waitFor(
    `document.querySelector('img[alt="Second synthetic illustration"]').naturalWidth>0`,
  );
  const beforeFailure = await browser.evaluate<number>(
    `window.__ritualReaderProbe.created.length`,
  );
  await seedCall("corruptSyntheticPrivateReaderAsset(1)");
  await browser.waitFor(
    `!!document.querySelector('[role="alert"]')&&!document.body.textContent.includes(${JSON.stringify(SYNTHETIC_READER_TITLE)})&&window.__ritualReaderProbe.created.length===${beforeFailure + 1}&&window.__ritualReaderProbe.revoked.includes(window.__ritualReaderProbe.created.at(-1))`,
  );
  const failedURL = await browser.evaluate<string>(
    `window.__ritualReaderProbe.created.at(-1)`,
  );
  assert.equal(
    await browser.evaluate(
      `fetch(${JSON.stringify(failedURL)}).then(r=>r.ok,()=>false)`,
    ),
    false,
    "Failed load revokes its partially minted native batch",
  );
  results.push({ gate: "native-captured-hash-failure-and-batch-release" });
  await seedCall("replaceSyntheticPrivateReader()");
  await ready();

  const beforeSignout = await browser.evaluate<string>(
    `document.querySelector('img[alt="Synthetic illustration"]').src`,
  );
  await seedCall("signOutSyntheticPrivateReader()");
  await browser.waitFor(
    `!document.body.textContent.includes(${JSON.stringify(SYNTHETIC_READER_TITLE)}) && !document.querySelector('form')`,
  );
  assert.equal(
    await browser.evaluate(
      `fetch(${JSON.stringify(beforeSignout)}).then(r=>r.ok,()=>false)`,
    ),
    false,
  );
  results.push({ gate: "native-peer-signout", protectedDOMRemoved: true });
  await goto("/__ritual_seed");
  const limit = await seedCall("seedNearLimitSyntheticPrivateReader()");
  const limitNavigationStart = performance.now();
  await goto(route);
  await browser.waitFor(
    `!!document.querySelector('[role="alert"]') && window.__ritualReaderProbe.created.length>0 && window.__ritualReaderProbe.revoked.length===window.__ritualReaderProbe.created.length`,
  );
  timings.nearLimitNavigationToRejectionMs =
    performance.now() - limitNavigationStart;
  assert(
    !(await browser.evaluate(
      `document.body.textContent.includes(${JSON.stringify(SYNTHETIC_READER_TITLE)})`,
    )),
    "Near-limit failure withholds all body",
  );
  results.push({
    gate: "native-origin-dependent-limit",
    fixture: limit,
    probe: await browser.evaluate(`window.__ritualReaderProbe`),
  });
  // Profile-agnostic catalog metadata for already-installed synthetic copies.
  // CURRENT still offers output1; this exercises the disabled prepared2 path.
  await goto("/__ritual_seed");
  syntheticHallCatalog = (await seedCall(
    "seedSyntheticHallCatalog()",
  )) as Record<string, unknown>[];
  const catalogStart = requests.length;
  const currentId = "019af085-0000-7000-8000-000000000022";
  const limitedId = "019af085-0000-7000-8000-000000000023";
  const captions = [
    "Legacy catalog hall",
    "Participant catalog hall",
    "Second participant catalog hall",
    "Limited catalog hall",
  ];
  const card = (caption: string) =>
    `[...document.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(caption)}))`;
  const openHall = async (caption: string) => {
    await browser!.evaluate(`${card(caption)}.click()`);
    await browser!.waitFor(
      `!![...document.querySelectorAll('[role="dialog"]:has(h2) h2')].find(e=>e.textContent===${JSON.stringify(caption)}) && !!document.querySelector('[role="dialog"]:has(h2) figure svg')`,
    );
  };
  const assertNoHallUrlSinks = async (expectDialog: boolean) => {
    const scanned = await browser!.evaluate<{
      cards: number;
      cardFigures: number;
      dialog: boolean;
      dialogFigure: boolean;
      nodesScanned: number;
      hits: string[];
    }>(
      `(()=>{const cards=[...document.querySelectorAll('button')].filter(button=>${JSON.stringify(captions)}.some(caption=>button.textContent.includes(caption))),dialog=document.querySelector('[role="dialog"]:has(h2)'),roots=[...cards,...(dialog?[dialog]:[])],hits=[];let nodesScanned=0;for(const root of roots)for(const node of [root,...root.querySelectorAll('*')]){nodesScanned++;for(const attr of node.attributes)if(attr.value.includes('synthetic-hall-probe'))hits.push(node.localName+' attribute '+attr.name);if(node.textContent.includes('synthetic-hall-probe'))hits.push(node.localName+' text')}return {cards:cards.length,cardFigures:cards.filter(card=>card.querySelector('figure svg')).length,dialog:!!dialog,dialogFigure:!!dialog?.querySelector('figure svg'),nodesScanned,hits}})()`,
    );
    assert.equal(scanned.cards, 4, "Scan all four actual private hall cards");
    assert.equal(
      scanned.cardFigures,
      4,
      "Every scanned card has its drawn SVG",
    );
    assert.equal(
      scanned.dialog,
      expectDialog,
      "Scan the actual viewer when requested",
    );
    if (expectDialog)
      assert(scanned.dialogFigure, "The scanned viewer has its drawn SVG");
    assert(scanned.nodesScanned > 0);
    assert.deepEqual(
      scanned.hits,
      [],
      "No probe reaches attributes, inline styles or text",
    );
    return scanned;
  };
  const hallSurfaceRuns: unknown[] = [];
  for (const locale of ["en", "he"]) {
    // The offline shell deliberately has no app menu. Save the choice through
    // the actual private-page menu before navigating into either hall surface.
    syntheticHallSession = false;
    await goto(route);
    if (
      await browser.evaluate(
        `document.documentElement.lang!==${JSON.stringify(locale)}`,
      )
    ) {
      await browser.click(
        'button[aria-label="menu"],button[aria-label="תפריט"]',
      );
      await browser.click(
        '[role="combobox"]',
        locale === "he" ? "English" : "עברית",
      );
      await browser.click(
        '[role="option"]',
        locale === "he" ? "עברית" : "English",
      );
      await browser.waitFor(
        `document.documentElement.lang===${JSON.stringify(locale)}`,
      );
      await browser.evaluate(
        `document.querySelector('.MuiDrawer-modal .MuiBackdrop-root')?.click()`,
      );
    }
    for (const surface of [
      "/offline/ritual#halls",
      "/gd/halls#temple=synthetic-catalog",
    ]) {
      syntheticHallSession = surface.startsWith("/gd/halls");
      await goto(surface);
      await browser.waitFor(`!!${card(captions[1])}`);
      const actualLocale = surface.startsWith("/gd/halls") ? "en" : locale;
      await browser.waitFor(
        `document.documentElement.lang===${JSON.stringify(actualLocale)}`,
      );
      for (const caption of captions) {
        await browser.waitFor(`!!${card(caption)}`);
        await browser.evaluate(
          `${card(caption)}.scrollIntoView({block:'center'})`,
        );
        await browser.waitFor(`!!${card(caption)}.querySelector('figure svg')`);
      }
      assert(
        await browser.evaluate(
          `(()=>{const card=${card(captions[1])},figure=card.querySelector('figure'),name=[...card.querySelectorAll('bdi')].find(e=>e.textContent==='Participant catalog hall');return name?.lang==='en'&&name.dir==='ltr'&&[...card.querySelectorAll('bdi')].some(e=>e.textContent==='Participant opening'&&e.lang==='en'&&e.dir==='ltr')&&figure.lang==='en'&&figure.dir==='ltr'&&getComputedStyle(figure).direction==='ltr'})()`,
        ),
        "Profile2 cards carry authored English/LTR boundaries",
      );
      assert(
        await browser.evaluate(
          `(()=>{const card=${card(captions[0])},figure=card.querySelector('figure');return !card.querySelector('bdi')&&!figure.hasAttribute('lang')&&!figure.hasAttribute('dir')})()`,
        ),
        "Legacy cards retain inherited language markup",
      );
      const cardSinkCheck = await assertNoHallUrlSinks(false);
      await openHall(captions[1]);
      const viewerSinkCheck = await assertNoHallUrlSinks(true);
      const viewerLanguage = await browser.evaluate<{
        name?: string;
        contextLang?: string;
        contextDir?: string;
        figureDir?: string;
        headings: string[];
        boundaries: unknown[];
      }>(
        `(()=>{const dialog=document.querySelector('[role="dialog"]:has(h2)'),context=[...dialog.querySelectorAll('bdi')].find(e=>e.textContent==='Participant opening');return {name:dialog.querySelector('h2 bdi')?.lang,contextLang:context?.lang,contextDir:context?.dir,figureDir:dialog.querySelector('figure')?.dir,headings:[...dialog.querySelectorAll('h2')].map(e=>e.innerHTML),boundaries:[...dialog.querySelectorAll('bdi')].map(e=>({text:e.textContent,lang:e.lang,dir:e.dir}))}})()`,
      );
      assert(
        viewerLanguage.name === "en" &&
          viewerLanguage.contextLang === "en" &&
          viewerLanguage.contextDir === "ltr" &&
          viewerLanguage.figureDir === "ltr",
        `Lazy viewer receives projection language: ${JSON.stringify(viewerLanguage)}`,
      );

      await browser.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-color-scheme", value: "light" }],
      });
      await browser.waitFor(
        `!document.documentElement.classList.contains('dark')`,
      );
      await browser.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-color-scheme", value: "dark" }],
      });
      await browser.waitFor(
        `document.documentElement.classList.contains('dark')`,
      );
      const colours = await browser.evaluate<string[]>(
        `[...document.querySelectorAll('[role="dialog"]:has(h2) bdi')].filter(e=>['Participant catalog hall','Participant opening'].includes(e.textContent)).map(e=>getComputedStyle(e).color)`,
      );
      assert.equal(colours.length, 2);
      assert(
        colours.every((colour) =>
          channels(colour).every((value) => value > 128),
        ),
        "English viewer name and context remain readable in dark mode",
      );
      await browser.evaluate(
        `document.querySelector('[role="dialog"]:has(h2) button').click()`,
      );
      await browser.waitFor(
        `!document.querySelector('[role="dialog"]:has(h2)')`,
      );
      const cardColours = await browser.evaluate<string[]>(
        `[...${card(captions[1])}.querySelectorAll('bdi')].map(e=>getComputedStyle(e).color)`,
      );
      assert.equal(cardColours.length, 2);
      assert(
        cardColours.every((colour) =>
          channels(colour).every((value) => value > 128),
        ),
        "English card name and context remain readable in dark mode",
      );
      const performanceScope = await browser.evaluate(
        `({supported:window.__ritualReaderProbe.longTaskSupported,maxLongTaskMs:Math.max(0,...window.__ritualReaderProbe.longTasks),count:window.__ritualReaderProbe.longTasks.length,lang:document.documentElement.lang,dir:document.documentElement.dir})`,
      );
      hallSurfaceRuns.push({
        surface,
        requestedPreference: locale,
        actualLocale,
        publicHebrewEditionAvailable: surface.startsWith("/gd/halls")
          ? false
          : undefined,
        sinkChecks: [cardSinkCheck, viewerSinkCheck],
        performanceScope,
        viewerColours: colours,
        cardColours,
      });
      await checkPageErrors();
      console.log(
        "PASS hall surface:",
        surface,
        "preference:",
        locale,
        "UI:",
        actualLocale,
      );
    }
  }
  writeFileSync(
    `${output}/catalog-halls-hebrew-dark.webp`,
    await browser.screenshot(),
  );
  results.push({
    gate: "native-supported-hall-surfaces",
    runs: hallSurfaceRuns,
    timingScope:
      "Chromium long tasks include navigation, hydration and all rendering of cached copies; not isolated projection cost",
  });

  await openHall(captions[2]);
  await browser.click('[role="dialog"]:has(h2) button.MuiButton-contained');
  await browser.waitFor(
    `location.pathname==='/doc/${currentId}' && location.hash==='' && !!document.querySelector('figure#hall-2 svg')`,
  );
  // The final hall can be shorter than the viewport. A valid scroll then
  // stops at the document end rather than placing the figure at top=0.
  await browser.waitFor(
    `(()=>{const current=document.querySelector('figure#hall-2'),previous=document.querySelector('figure#hall-1'),scroll=document.scrollingElement;if(!current||!previous||!scroll)return false;const rect=current.getBoundingClientRect(),target=Math.min(rect.top+scrollY,scroll.scrollHeight-scroll.clientHeight);return Math.abs(scrollY-target)<=2&&previous.getBoundingClientRect().top<0&&rect.top<innerHeight&&rect.bottom>0})()`,
  );
  const hallPositions = await browser.evaluate<{
    first: unknown;
    second: unknown;
    scrollY: number;
    maxScroll: number;
  }>(
    `({first:document.querySelector('figure#hall-1').getBoundingClientRect().toJSON(),second:document.querySelector('figure#hall-2').getBoundingClientRect().toJSON(),scrollY,maxScroll:document.scrollingElement.scrollHeight-document.scrollingElement.clientHeight})`,
  );
  results.push({
    gate: "native-hall-ordinal-navigation",
    ordinal: 2,
    asyncReaderHashConsumed: true,
    positions: hallPositions,
    clampedAtDocumentEnd: hallPositions.scrollY === hallPositions.maxScroll,
  });
  await goto("/offline/ritual#halls");
  await browser.waitFor(`!!${card(captions[3])}`);
  await openHall(captions[3]);
  await browser.click('[role="dialog"]:has(h2) button.MuiButton-contained');
  await browser.waitFor(
    `location.pathname==='/doc/${limitedId}' && !![...document.querySelectorAll('h1')].find(e=>e.textContent==='Synthetic limited catalog entry') && [...document.querySelectorAll('[role="alert"]')].some(alert=>${JSON.stringify(["This reading is too large to display with its document defaults.", "הקריאה גדולה מכדי להציג אותה עם ברירות המחדל של המסמך."])}.some(message=>alert.textContent.includes(message)))`,
  );
  assert.equal(
    await browser.evaluate(`location.hash`),
    "#hall-1",
    "Prose-limit fallback leaves the unresolved hall anchor intact",
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelectorAll('figure[data-ritual-frame="gdHall"]').length`,
    ),
    0,
  );
  // A second observation follows actual output adoption and a render turn.
  await browser.evaluate(
    `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`,
  );
  assert.equal(
    await browser.evaluate(`location.hash`),
    "#hall-1",
    "The unresolved hash survives the reader's adopted output-limit fallback",
  );
  results.push({
    gate: "native-hall-prose-limit-fallback",
    hallIndependentlyViewable: true,
    unresolvedHash: "#hall-1",
    anchorJumpClaimed: false,
    adoptedFallback: await browser.evaluate(
      `({title:document.querySelector('h1')?.textContent,alert:document.querySelector('[role="alert"]')?.textContent})`,
    ),
  });

  for (const surface of [
    "/offline/ritual#halls",
    "/gd/halls#temple=synthetic-catalog",
  ]) {
    syntheticHallSession = surface.startsWith("/gd/halls");
    await goto("/__ritual_seed");
    syntheticHallCatalog = (await seedCall(
      "seedSyntheticHallCatalog()",
    )) as Record<string, unknown>[];
    await goto(surface);
    await browser.waitFor(`!!${card(captions[1])}`);
    await openHall(captions[1]);
    const drawingRoots = surface.startsWith("/offline")
      ? `[document]`
      : `[...document.querySelectorAll('section[aria-labelledby^="temple-ritual-"]')]`;
    const drawingCount = `(${drawingRoots}).reduce((count,root)=>count+root.querySelectorAll('figure[data-ritual-frame="gdHall"],[data-drawn]').length,0)`;
    assert(
      await browser.evaluate(`${drawingCount}>0`),
      "Signout gate starts with drawn private hall content",
    );
    await seedCall("signOutSyntheticPrivateReader()");
    const privateHallText = [
      ...captions,
      "Legacy opening",
      "Participant opening",
      "Limited opening",
    ];
    await browser.waitFor(
      `!document.querySelector('[role="dialog"]:has(h2)') && ${JSON.stringify(privateHallText)}.every(name=>!document.body.textContent.includes(name)) && ${drawingCount}===0`,
    );
    if (surface.startsWith("/offline"))
      assert(
        await browser.evaluate(
          `${JSON.stringify(syntheticHallCatalog.map((row) => row.title))}.every(title=>!document.body.textContent.includes(title))`,
        ),
        "Device catalog removes private titles on signout",
      );
    assert.equal(
      await browser.evaluate(drawingCount),
      0,
      "No private legacy or participant figure/thumbnail survives signout",
    );
    await checkPageErrors();
  }
  const catalogRequests = requests.slice(catalogStart);
  const catalogApiRequests = catalogRequests.filter((r) =>
    r.path.startsWith("/api/"),
  );
  const allowedApiPairs = new Set([
    "GET /api/session",
    "GET /api/auth/get-session",
    "GET /api/ui-locale",
    "GET /api/rituals/catalog",
    "POST /api/rituals/permission",
  ]);
  assert(
    catalogApiRequests.every((r) =>
      allowedApiPairs.has(`${r.method} ${r.path}`),
    ),
    "Cached hall surfaces use only the explicit method/path pairs, no bundle/assets/download endpoints",
  );
  const catalogFetches = catalogApiRequests.filter(
    (r) => r.path === "/api/rituals/catalog",
  );
  assert(
    catalogFetches.length > 0 &&
      catalogFetches.every(
        (r) => r.capabilities === CURRENT_RITUAL_CAPABILITIES_HEADER,
      ),
    "Catalog fetches use CURRENT without advertising profile2",
  );
  assert(
    !requests.some((r) => r.path.startsWith("/synthetic-hall-probe-")),
    "Unsupported same-origin URL-like hall data triggers no requests",
  );
  assert(
    !catalogApiRequests.some(
      (r) => r.path === "/api/ui-locale" && r.method !== "GET",
    ),
    "Hall verification makes no account preference writes",
  );
  results.push({
    gate: "native-hall-signout-and-request-boundaries",
    catalogFetches: catalogFetches.length,
    allowedApis: [
      ...new Set(catalogApiRequests.map((r) => `${r.method} ${r.path}`)),
    ],
    urlProbeScope:
      "Same-origin relative fill/style and captured nested image only; inventory rejects gdHall href/src before installation; no cross-origin/CSP claim",
    noBundleAssetDownloadRequests: true,
    catalogScriptPaths: [
      ...new Set(
        catalogRequests
          .filter(
            (r) =>
              r.path.startsWith("/_next/static/") && r.path.endsWith(".js"),
          )
          .map((r) => r.path),
      ),
    ],
  });
  assert(
    !requests.some((r) => r.path.startsWith("/synthetic-participant")),
    "Never fetch captured original source URLs",
  );
  assert(
    !requests.some(
      (r) =>
        /Unfinished(?:%20|\+| )local(?:%20|\+| )title|Soror/.test(r.url) ||
        r.body.includes("Unfinished local title") ||
        r.body.includes("Soror"),
    ),
    "Never send local participant settings",
  );
  const permissions = requests.filter(
    (r) => r.path === "/api/rituals/permission",
  );
  assert(
    permissions.length > 0 &&
      permissions.every(
        (r) => r.capabilities === CURRENT_RITUAL_CAPABILITIES_HEADER,
      ),
    "Production offer remains CURRENT1",
  );
  await checkPageErrors();
  results.push({
    gate: "native-privacy-and-current-offer",
    requests: requests.length,
    permissionChecks: permissions.length,
    currentOffer: CURRENT_RITUAL_CAPABILITIES_HEADER,
  });
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(
      {
        tag,
        results,
        pageChecks,
        timings,
        timingScope:
          "Wall timings include browser navigation, rendering and polling; asset digest timings are separately captured in probes. No isolated parser or speed guarantee.",
        buildId: readFileSync(`${root}/.next/BUILD_ID`, "utf8").trim(),
        cacheComponents:
          JSON.parse(
            readFileSync(`${root}/.next/required-server-files.json`, "utf8"),
          ).config.cacheComponents === true,
        scope:
          "Actual Next client-loaded private reading in Chromium; SW deliberately absent; no private prose SSR, Firefox/WebKit or old/new-tab rollout claim",
      },
      null,
      2,
    ),
  );
  console.log(`PASS ${tag}: ${results.length} actual private-reader gates`);
} catch (error) {
  let diagnostic: unknown;
  if (browser) {
    try {
      diagnostic =
        await browser.evaluate(`({url:location.href,lang:document.documentElement.lang,
        text:document.body.innerText.slice(0,2500),forms:document.querySelectorAll('form').length,
        figures:[...document.querySelectorAll('figure')].map(e=>({id:e.id,text:e.innerText,svg:!!e.querySelector('svg')})),
        images:[...document.querySelectorAll('img')].map(e=>({alt:e.alt,src:e.src,width:e.naturalWidth,complete:e.complete})),
        probe:window.__ritualReaderProbe})`);
      writeFileSync(`${output}/failure.webp`, await browser.screenshot());
    } catch (captureError) {
      diagnostic = { captureError: String(captureError) };
    }
  }
  writeFileSync(
    `${output}/failure.json`,
    JSON.stringify(
      {
        results,
        diagnostic,
        message: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    ),
  );
  throw error;
} finally {
  if (browser) await browser.close();
  if (app && app.exitCode === null) {
    const exited = new Promise<void>((resolve) =>
      app!.once("exit", () => resolve()),
    );
    app.kill();
    await exited;
  }
  proxy.closeAllConnections();
  await new Promise<void>((resolve) => proxy.close(() => resolve()));
  log.end();
}
