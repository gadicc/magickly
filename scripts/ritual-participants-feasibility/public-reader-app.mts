import assert from "node:assert/strict";
import {
  type ChildProcess,
  execFile,
  execFileSync,
  spawn,
} from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "vite";
import { nativePublicBuild } from "./public-reader-build.mts";
import {
  type OwnedReaderMinio,
  startReaderMinio,
} from "./public-reader-minio.mts";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(
  /\/$/,
  "",
);
assert(
  !readdirSync(root).some(
    (name) =>
      name === ".env" || (name.startsWith(".env.") && name !== ".env.ci"),
  ),
  "Use an isolated worktree without env files except CI placeholders",
);
const tag = process.argv[2];
assert(
  tag === "webpack" || tag === "turbopack",
  "Choose the engine just built",
);
const harnessPaths = [
  "scripts/docs-screenshots/browser.mts",
  ...["app", "native", "browser", "minio", "build", "listeners"].map(
    (name) =>
      `scripts/ritual-participants-feasibility/public-reader-${name}.mts`,
  ),
];
const harnessHashes = () =>
  Object.fromEntries(
    harnessPaths.map((path) => [
      path,
      createHash("sha256")
        .update(readFileSync(`${root}/${path}`))
        .digest("hex"),
    ]),
  );
/** Bind this synthetic run to the working tree, including uncommitted inputs. */
function sourceIdentity() {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  const sha256 = (bytes: Uint8Array) =>
    createHash("sha256").update(bytes).digest("hex");
  return {
    head: git("rev-parse", "HEAD").toString().trim(),
    diffSha256: sha256(git("diff", "--binary", "HEAD")),
    untrackedSha256: Object.fromEntries(
      git("ls-files", "-o", "--exclude-standard", "-z")
        .toString()
        .split("\0")
        .filter(Boolean)
        .sort()
        .map((path) => [path, sha256(readFileSync(`${root}/${path}`))]),
    ),
  };
}
const source = sourceIdentity();
const harnessSha256 = harnessHashes();
const buildIdentity = nativePublicBuild(root);
assert.equal(
  buildIdentity.engine,
  tag,
  "The actual built engine must match the requested run",
);
const buildId = buildIdentity.id;
const nonce = randomBytes(12).toString("hex");
const engineOutput = `${root}/output/ritual-public-reader/${tag}`;
const output = `${engineOutput}/${nonce}`;
mkdirSync(output, { recursive: true });
const execute = promisify(execFile);
const database = `magickli_plan085_${randomBytes(6).toString("hex")}`;
const password = randomBytes(24).toString("hex");
const marker = randomBytes(24).toString("hex");
const authSecret = randomBytes(32).toString("hex");
const name = `magickli-plan085-public-${nonce}`;
let containerId: string | null = null;
let child: ChildProcess | null = null;
let minio: OwnedReaderMinio | undefined;
let browserProfiles: string | undefined;
const secrets = [password, marker, authSecret];
const report: Record<string, unknown> = {
  tag,
  buildId,
  buildIdentity,
  harnessSha256,
  sourceIdentity: source,
  output,
  scope:
    "Owned native PostgreSQL and actual Next production reader; synthetic fixtures only",
};

async function docker(args: string[], env?: NodeJS.ProcessEnv) {
  // Credential values travel only through child env, never command arguments.
  return execute("docker", args, {
    cwd: root,
    env,
    timeout: 30_000,
    maxBuffer: 2 * 1024 * 1024,
  });
}
function safe(value: string) {
  for (const secret of secrets)
    value = value.replaceAll(secret, "[ephemeral-redacted]");
  return value;
}
async function freePort() {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  assert(address && typeof address !== "string");
  await new Promise<void>((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

try {
  const imageId = (
    await docker([
      "image",
      "inspect",
      "--format",
      "{{.Id}}",
      "postgres:18-bookworm",
    ])
  ).stdout.trim();
  assert(/^sha256:[a-f0-9]{64}$/.test(imageId));
  report.imageId = imageId;
  // Docker's daemon does not inherit the client process's CPU affinity. Pin
  // the owned PG container to this wrapper's actual allowed CPUs as well.
  const cpuSet = /^Cpus_allowed_list:\s*([0-9,-]+)$/m.exec(
    readFileSync("/proc/self/status", "utf8"),
  )?.[1];
  assert(cpuSet && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(cpuSet));
  report.workerCpuSet = cpuSet;
  const created = await docker(
    [
      "create",
      "--pull=never",
      "--rm",
      "--name",
      name,
      "--label",
      `magickli.plan085.native-proof=${name}`,
      "--cpus=1",
      "--cpuset-cpus",
      cpuSet,
      "--memory=768m",
      "--memory-swap=768m",
      "--tmpfs",
      "/var/lib/postgresql:rw,size=512m",
      "--publish",
      "127.0.0.1::5432",
      "--env",
      "POSTGRES_USER",
      "--env",
      "POSTGRES_DB",
      "--env",
      "POSTGRES_PASSWORD",
      imageId,
      "-c",
      `magickli.plan085_marker=${marker}`,
    ],
    {
      ...process.env,
      POSTGRES_USER: "native_fixture",
      POSTGRES_DB: database,
      POSTGRES_PASSWORD: password,
    },
  );
  containerId = created.stdout.trim();
  assert(/^[a-f0-9]{64}$/.test(containerId));
  report.containerId = containerId;
  await docker(["start", containerId]);
  assert.equal(
    (
      await docker([
        "inspect",
        "--format",
        "{{.HostConfig.CpusetCpus}}",
        containerId,
      ])
    ).stdout.trim(),
    cpuSet,
  );
  const actualCpuSet = /Cpus_allowed_list:\s*([0-9,-]+)/.exec(
    (await docker(["exec", containerId, "cat", "/proc/1/status"])).stdout,
  )?.[1];
  assert.equal(actualCpuSet, cpuSet, "Owned PG enforces the granted CPU set");
  const cpuQuota = (
    await docker(["exec", containerId, "cat", "/sys/fs/cgroup/cpu.max"])
  ).stdout.trim();
  assert.equal(cpuQuota, "100000 100000", "Owned PG enforces one CPU quota");
  report.effectiveContainerCpuSet = actualCpuSet;
  report.effectiveContainerCpuQuota = cpuQuota;
  const ports = JSON.parse(
    (
      await docker([
        "inspect",
        "--format",
        "{{json .NetworkSettings.Ports}}",
        containerId,
      ])
    ).stdout,
  )["5432/tcp"] as { HostIp: string; HostPort: string }[];
  assert.equal(ports.length, 1);
  assert.equal(ports[0].HostIp, "127.0.0.1");
  assert(/^\d+$/.test(ports[0].HostPort));
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      await docker([
        "exec",
        containerId,
        "pg_isready",
        "-h",
        "127.0.0.1",
        "-U",
        "native_fixture",
        "-d",
        database,
      ]);
      ready = true;
      break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert(ready, "Owned native PostgreSQL ready");
  minio = await startReaderMinio(output);
  secrets.push(
    minio.storageEnvironment.FILES_S3_ACCESS_KEY_ID,
    minio.storageEnvironment.FILES_S3_SECRET_ACCESS_KEY,
  );
  const origin = `http://127.0.0.1:${await freePort()}`;
  const databaseUrl = `postgresql://native_fixture:${password}@127.0.0.1:${ports[0].HostPort}/${database}`;
  // Chromium's singleton socket also lives under TMPDIR and has a Unix path
  // limit. Keep this owned root short; the nonce output path is too long.
  browserProfiles = mkdtempSync("/tmp/mpr-");
  assert.equal(realpathSync(browserProfiles), browserProfiles);
  report.browserProfiles = browserProfiles;
  const appHome = `${browserProfiles}/home`;
  mkdirSync(appHome, { mode: 0o700 });
  const env: NodeJS.ProcessEnv = {
    TMPDIR: browserProfiles,
    PATH: process.env.PATH,
    HOME: appHome,
    CHROMIUM: process.env.CHROMIUM,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    GEO_FIXTURE: "1",
    ROOT_URL: origin,
    NEXTAUTH_URL: origin,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: authSecret,
    AUTH_SECRET: authSecret,
    GOOGLE_CLIENT_ID: "synthetic-native-google",
    GOOGLE_CLIENT_SECRET: "synthetic-native-google-secret",
    MONGO_URL: "mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=100",
    DATABASE_URL: databaseUrl,
    DATABASE_URL_DIRECT: databaseUrl,
    DATABASE_URL_UNPOOLED: databaseUrl,
    POSTGRES_URL_NON_POOLING: databaseUrl,
    MAGICKLI_NATIVE_PUBLIC_BUILD: JSON.stringify(buildIdentity),
    MAGICKLI_NATIVE_PUBLIC_DATABASE: database,
    MAGICKLI_NATIVE_PUBLIC_MARKER: marker,
    MAGICKLI_NATIVE_PUBLIC_OUTPUT: output,
    MAGICKLI_NATIVE_PUBLIC_ENGINE: tag,
    MAGICKLI_NATIVE_PUBLIC_MINIO_DATA: minio.dataDirectory,
    ...minio.storageEnvironment,
  };
  // Next bundles these package-less .ts files as ESM; bare tsx chooses CJS.
  // Preserve the same import-only Loom exports in the separate native runner.
  await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    build: {
      ssr: `${root}/scripts/ritual-participants-feasibility/public-reader-native.mts`,
      outDir: `${output}/runner`,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: "native.mjs" } },
    },
  });
  report.runnerSha256 = createHash("sha256")
    .update(readFileSync(`${output}/runner/native.mjs`))
    .digest("hex");
  let stdout = "",
    stderr = "";
  child = spawn(
    process.execPath,
    ["--conditions=react-server", `${output}/runner/native.mjs`],
    { cwd: root, env, detached: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  child.stdout?.on("data", (data) => {
    stdout += data.toString();
  });
  child.stderr?.on("data", (data) => {
    stderr += data.toString();
  });
  let forceStop: ReturnType<typeof setTimeout> | undefined;
  const deadline = setTimeout(() => {
    if (child?.pid && child.exitCode === null && child.signalCode === null)
      try {
        report.runnerTimedOut = true;
        process.kill(-child.pid, "SIGTERM");
        forceStop = setTimeout(() => {
          if (
            child?.pid &&
            child.exitCode === null &&
            child.signalCode === null
          )
            try {
              process.kill(-child.pid, "SIGKILL");
            } catch {}
        }, 5000);
      } catch {}
  }, 300_000);
  let exit: number | null;
  try {
    exit = await new Promise<number | null>((resolve, reject) => {
      child!.once("exit", resolve);
      child!.once("error", reject);
    });
  } finally {
    clearTimeout(deadline);
    clearTimeout(forceStop);
  }
  writeFileSync(`${output}/runner.log`, safe(stdout + "\n" + stderr), {
    mode: 0o600,
  });
  assert.equal(
    exit,
    0,
    "Native runner failed; inspect its synthetic failure artifact",
  );
  assert.deepEqual(
    nativePublicBuild(root),
    buildIdentity,
    "Parent build artifacts unchanged during run",
  );
  assert.deepEqual(
    harnessHashes(),
    harnessSha256,
    "Harness sources unchanged during run",
  );
  assert.deepEqual(
    sourceIdentity(),
    source,
    "Application working tree unchanged during run",
  );
  report.nativeRunner = "PASS";
} catch (error) {
  report.failure = safe(error instanceof Error ? error.message : String(error));
  throw Error(
    "Native public reader acceptance failed; inspect owned output artifacts",
  );
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    // This process group belongs only to this runner, Next and its browser.
    const ended = new Promise((resolve) => child!.once("exit", resolve));
    const force = setTimeout(() => {
      if (child?.pid && child.exitCode === null && child.signalCode === null)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
    }, 5000);
    try {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {}
      await ended;
    } finally {
      clearTimeout(force);
    }
  }
  if (browserProfiles) {
    try {
      assert.equal(realpathSync(browserProfiles), browserProfiles);
      report.browserProfileDirectoriesRemoved = !readdirSync(
        browserProfiles,
      ).some((name) => name.startsWith("docs-screenshots-"));
      // Chromium leaves scratch directories under its TMPDIR after exit.
      rmSync(browserProfiles, { recursive: true });
      report.ownedBrowserRootRemoved = true;
    } catch {
      report.ownedBrowserRootRemoved = false;
    }
  }
  if (minio) {
    try {
      await minio.stop();
      report.ownedStorageRemoved =
        minio.evidence.processExited === true &&
        minio.evidence.ownedDirectoryRemoved === true;
    } catch {
      report.ownedStorageRemoved = false;
    }
    report.minio = minio.evidence;
  }
  if (containerId) {
    try {
      await docker(["rm", "--force", containerId]);
    } catch {}
    try {
      // A failed inspect alone also means daemon failure; require a working list.
      const remaining = await docker([
        "ps",
        "--all",
        "--quiet",
        "--no-trunc",
        "--filter",
        `id=${containerId}`,
      ]);
      report.ownedContainerRemoved = remaining.stdout.trim() === "";
    } catch {
      report.ownedContainerRemoved = false;
    }
  }
  report.cleanupVerified =
    (containerId === null || report.ownedContainerRemoved === true) &&
    (!browserProfiles || report.ownedBrowserRootRemoved === true) &&
    (!minio || report.ownedStorageRemoved === true);
  writeFileSync(
    `${output}/ownership.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  const latest = `${engineOutput}/latest-${nonce}.json`;
  writeFileSync(
    latest,
    JSON.stringify(
      {
        output,
        tag,
        buildId,
        status:
          report.nativeRunner === "PASS" && report.cleanupVerified === true
            ? "PASS"
            : "FAIL",
      },
      null,
      2,
    ) + "\n",
  );
  renameSync(latest, `${engineOutput}/latest.json`);
  assert(
    report.ownedContainerRemoved === true || containerId === null,
    "Owned container cleanup unverified",
  );
  assert(
    !browserProfiles || report.ownedBrowserRootRemoved === true,
    "Owned browser temporary root cleanup unverified",
  );
  assert(
    !minio || report.ownedStorageRemoved === true,
    "Owned storage cleanup unverified",
  );
}
console.log(JSON.stringify(report));
