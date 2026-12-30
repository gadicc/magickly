import assert from "node:assert/strict";
import {
  type ChildProcess,
  execFile,
  execFileSync,
  spawn,
} from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "vite";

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
assert(process.env.LOOM_SLOTS, "Run through loom slots run, never directly");
const profile = process.argv[2] ?? "upgrade";
assert(
  process.argv.length <= 3 &&
    (profile === "upgrade" || profile === "officer-history"),
  "Unexpected native SQL profile",
);
const officerHistory = profile === "officer-history";
const nonce = randomBytes(12).toString("hex");
const output = `${root}/output/ritual-upgrade-native/${nonce}`;
mkdirSync(output, { recursive: true, mode: 0o700 });
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
function identity() {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  const paths = [
    ...new Set([
      ...git("ls-files", "-z").toString().split("\0"),
      ...git("ls-files", "-o", "--exclude-standard", "-z")
        .toString()
        .split("\0"),
    ]),
  ]
    .filter(Boolean)
    .sort();
  return {
    head: git("rev-parse", "HEAD").toString().trim(),
    files: Object.fromEntries(
      paths.map((path) => [
        path,
        lstatSync(`${root}/${path}`).isSymbolicLink()
          ? `symlink:${readlinkSync(`${root}/${path}`)}`
          : digest(readFileSync(`${root}/${path}`)),
      ]),
    ),
  };
}
const source = identity();
const database = `magickli_upgrade_${randomBytes(6).toString("hex")}`;
const password = randomBytes(24).toString("hex");
const marker = randomBytes(24).toString("hex");
const name = `magickli-upgrade-native-${nonce}`;
const execute = promisify(execFile);
const dockerConfig = `${output}/docker-config`;
mkdirSync(dockerConfig, { mode: 0o700 });
const dockerEnv = {
  DOCKER_CONFIG: dockerConfig,
  NODE_ENV: "production" as const,
  PATH: process.env.PATH,
  DOCKER_HOST: "unix:///var/run/docker.sock",
  DOCKER_CONTEXT: "",
};
const secrets = [password, marker];
const safe = (value: string) =>
  secrets.reduce(
    (text, secret) => text.replaceAll(secret, "[ephemeral-redacted]"),
    value,
  );
const docker = (args: string[], extra: Record<string, string> = {}) =>
  execute("docker", args, {
    cwd: root,
    env: { ...dockerEnv, ...extra },
    timeout: 30_000,
    maxBuffer: 2 * 1024 * 1024,
  });
let containerId: string | null = null;
let child: ChildProcess | null = null;
let interrupted: string | null = null;
const stop = (signal: string) => {
  interrupted = signal;
  child?.kill("SIGTERM");
};
const onInt = () => stop("SIGINT");
const onTerm = () => stop("SIGTERM");
process.on("SIGINT", onInt);
process.on("SIGTERM", onTerm);
const assertRunning = () =>
  assert.equal(interrupted, null, "Owned run interrupted");
const report: Record<string, unknown> = {
  status: "RUNNING",
  nodeVersion: process.version,
  containerName: name,
  profile,
  scope: officerHistory
    ? "Temple migrations, officer protocol and actual ceremony services with restricted local logins"
    : "Actual SQL writer, independent native PostgreSQL transactions; synthetic fixtures only",
  source,
  output,
  nonCertification: [
    "RLS",
    "Neon transport",
    officerHistory ? "production extensions and grants" : "migrations",
    "auth UI",
    "editor adoption",
  ],
};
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
  const cpuSet = /^Cpus_allowed_list:\s*([0-9,-]+)$/m.exec(
    readFileSync("/proc/self/status", "utf8"),
  )?.[1];
  assert(cpuSet && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(cpuSet));
  report.cpuSet = cpuSet;
  assertRunning();
  const created = await docker(
    [
      "create",
      "--pull=never",
      "--rm",
      "--name",
      name,
      "--label",
      `magickli.upgrade-native.owner=${name}`,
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
      `magickli.upgrade_marker=${marker}`,
    ],
    {
      POSTGRES_USER: "native_fixture",
      POSTGRES_DB: database,
      POSTGRES_PASSWORD: password,
    },
  );
  containerId = created.stdout.trim();
  assert(/^[a-f0-9]{64}$/.test(containerId));
  report.containerId = containerId;
  assertRunning();
  await docker(["start", containerId]);
  const owned = JSON.parse(
    (await docker(["container", "inspect", containerId])).stdout,
  )[0];
  assert.equal(owned.Config.Labels["magickli.upgrade-native.owner"], name);
  assert.equal(owned.Image, imageId);
  assert.equal(owned.HostConfig.CpusetCpus, cpuSet);
  assert.equal(
    /Cpus_allowed_list:\s*([0-9,-]+)/.exec(
      (await docker(["exec", containerId, "cat", "/proc/1/status"])).stdout,
    )?.[1],
    cpuSet,
  );
  assert.equal(
    (
      await docker(["exec", containerId, "cat", "/sys/fs/cgroup/cpu.max"])
    ).stdout.trim(),
    "100000 100000",
  );
  report.cpuQuota = "100000 100000";
  const ports = owned.NetworkSettings.Ports["5432/tcp"] as {
    HostIp: string;
    HostPort: string;
  }[];
  assert.equal(ports.length, 1);
  assert.equal(ports[0].HostIp, "127.0.0.1");
  assert(/^\d+$/.test(ports[0].HostPort));
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    assertRunning();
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
  assert(ready, "Owned native PostgreSQL must be available");
  assertRunning();
  await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    build: {
      ssr: `${root}/scripts/ritual-upgrade-native/${officerHistory ? "officerHistory" : "native"}.mts`,
      outDir: `${output}/runner`,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: "native.mjs" } },
    },
  });
  report.bundleSha256 = digest(readFileSync(`${output}/runner/native.mjs`));
  // Pin the installed production binding, not just a similarly named driver.
  const runtimeBytes = readFileSync(`${root}/src/doc/sqlEditorRuntime.ts`);
  const wrapperBytes = readFileSync(`${root}/src/db/neonFull.ts`);
  const bindingBytes = readFileSync(
    `${root}/node_modules/@gadicc/loom/db/neonFull.js`,
  );
  const factoryBytes = readFileSync(
    `${root}/src/doc/sqlEditorRuntimeFactory.ts`,
  );
  assert(
    /createSqlRitualEditorRuntime\(\s*db\s*,/.test(runtimeBytes.toString()),
  );
  assert(runtimeBytes.toString().includes('from "../db/neonFull"'));
  assert(runtimeBytes.toString().includes('"./sqlEditorRuntimeFactory"'));
  assert(factoryBytes.toString().includes('"./sqlWrites"'));
  assert.match(
    factoryBytes.toString(),
    /write:\s*createSqlRitualWriter\(\s*database,\s*getVerifiedActorId,\s*\{\s*enableSemanticV2:\s*writes,?\s*\}\s*\)/,
  );
  assert(wrapperBytes.toString().includes("@gadicc/loom/db/neonFull"));
  assert(bindingBytes.toString().includes('"drizzle-orm/postgres-js"'));
  assert(bindingBytes.toString().includes('"postgres"'));
  const rootRequire = createRequire(`${root}/package.json`);
  const loomBindingPath = realpathSync(
    `${root}/node_modules/@gadicc/loom/db/neonFull.js`,
  );
  const loomRequire = createRequire(loomBindingPath);
  const driverResolution = Object.fromEntries(
    [
      ["postgres", "postgres"],
      ["drizzle-orm/postgres-js", "drizzle-orm"],
    ].map(([specifier, name]) => {
      const rootEntry = realpathSync(rootRequire.resolve(specifier));
      const loomEntry = realpathSync(loomRequire.resolve(specifier));
      assert.equal(
        rootEntry,
        loomEntry,
        `Native and Loom ${name} must resolve to the same package`,
      );
      let directory = dirname(rootEntry),
        version: string | undefined;
      while (directory !== dirname(directory)) {
        try {
          const pkg = JSON.parse(
            readFileSync(join(directory, "package.json"), "utf8"),
          );
          if (pkg.name === name) {
            version = pkg.version;
            break;
          }
        } catch {}
        directory = dirname(directory);
      }
      assert(
        typeof version === "string" && version.length > 0,
        `Missing ${name} version`,
      );
      return [name, { rootEntry, loomEntry, version }];
    }),
  );
  report.productionDriverBinding = {
    loomBindingPath,
    driverResolution,
    factorySha256: digest(factoryBytes),
    runtimeSha256: digest(runtimeBytes),
    wrapperSha256: digest(wrapperBytes),
    installedLoomSha256: digest(bindingBytes),
    timestampEvidence: "postgres-js only; current production binding verified",
  };
  const driverPackage = JSON.parse(
    readFileSync(`${root}/node_modules/postgres/package.json`, "utf8"),
  );
  const databaseUrl = `postgresql://native_fixture:${password}@127.0.0.1:${ports[0].HostPort}/${database}`;
  assertRunning();
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    NODE_ENV: "production",
    TZ: "Pacific/Auckland",
    DATABASE_URL: databaseUrl,
    DATABASE_URL_DIRECT: databaseUrl,
    DATABASE_URL_UNPOOLED: databaseUrl,
    POSTGRES_URL_NON_POOLING: databaseUrl,
    MAGICKLI_UPGRADE_OUTPUT: output,
    MAGICKLI_UPGRADE_DATABASE: database,
    MAGICKLI_UPGRADE_MARKER: marker,
    MAGICKLI_UPGRADE_DRIVER_VERSION: driverPackage.version,
  };
  child = spawn(
    process.execPath,
    ["--conditions=react-server", `${output}/runner/native.mjs`],
    { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "",
    stderr = "";
  child.stdout!.on("data", (data) => {
    stdout = (stdout + data.toString()).slice(-1024 * 1024);
  });
  child.stderr!.on("data", (data) => {
    stderr = (stderr + data.toString()).slice(-1024 * 1024);
  });
  let force: ReturnType<typeof setTimeout> | undefined;
  const timeout = setTimeout(() => {
    stop("timeout");
    force = setTimeout(() => child?.kill("SIGKILL"), 1000);
  }, 180_000);
  let exit: number | null;
  try {
    exit = await new Promise<number | null>((resolve, reject) => {
      child!.once("error", reject);
      child!.once("exit", resolve);
    });
  } finally {
    clearTimeout(timeout);
    if (force) clearTimeout(force);
  }
  writeFileSync(`${output}/runner.log`, safe(stdout + stderr), { mode: 0o600 });
  assertRunning();
  assert.equal(
    exit,
    0,
    "Native runner failed; inspect owned native-result.json",
  );
  const result = JSON.parse(
    readFileSync(`${output}/native-result.json`, "utf8"),
  );
  assert.equal(result.status, "PASS");
  assert.equal(result.gates.length, officerHistory ? 36 : 7);
  if (officerHistory) {
    assert.equal(result.profile, profile);
    assert.equal(result.officerProtocolFixtureOnly, true);
    assert.deepEqual(
      result.gates.map((gate: { name: string }) => gate.name),
      [
        "owned-officer-migration-cutover-and-repeatable-read-refusal",
        "restricted-audit-context-and-temp-shadow",
        "officer-only-departure-labels",
        "publication-before-departure-observed-lock-order",
        "departure-sees-concurrent-void-after-counter-wait",
        "departure-before-publication-refuses-original-enrollment",
        "concurrent-officer-departures-have-consecutive-revisions",
        "actual-ceremony-restricted-contract-and-first-opt-in",
        "actual-ceremony-publication-consent-and-departure-races",
        "actual-ceremony-first-consent-and-isolation-races",
        "actual-ceremony-replay-CAS-and-irreversible-retirement",
        "actual-ceremony-context-runtime-privileges",
        "actual-ceremony-context-fresh-enrollment-after-payload-wait",
        "actual-ceremony-context-uncommitted-enrollment-visibility",
        "actual-ceremony-read-withdraw-and-purge-races",
        "actual-ceremony-raw-revoke-departure-and-withdrawal-ordering",
        "actual-ceremony-read-versus-consent-and-departure",
        "actual-ceremony-concurrent-create-identities",
        "actual-ceremony-current-authority-and-old-pin-lifecycle",
        "actual-ceremony-scheduled-roster-update-both-orders",
        "actual-ceremony-scheduled-consent-departure-both-orders",
        "actual-ceremony-scheduled-closed-holder-and-rejoin",
        "actual-ceremony-entered-private-draft-and-projections",
        "actual-ceremony-entered-redaction-publish-and-stale-save",
        "actual-ceremony-entered-redaction-versus-member-retirement",
        "actual-ceremony-entered-redaction-versus-actor-departure",
        "actual-ceremony-entered-redaction-versus-withdraw-and-purge",
        "actual-ceremony-entered-timeout-rollback-and-confirmed-retry",
        "actual-ceremony-entered-direct-database-checks",
        "actual-ceremony-generated-role-keys-and-large-identifiers",
        "actual-ceremony-admin-privacy-reader-and-writer-ordering",
        "actual-ceremony-admin-label-clear-writer-races",
        "actual-ceremony-admin-list-lock-prefix-and-fresh-snapshot",
        "actual-ceremony-admin-label-checks-and-sixty-five-privacy-actions",
        "actual-ceremony-admin-artifact-lock-without-head-and-rollback",
        "actual-ceremony-lock-timeout-rollback-and-identical-retry",
      ],
    );
    const journal = JSON.parse(
      readFileSync(`${root}/drizzle/meta/_journal.json`, "utf8"),
    );
    const tags = journal.entries
      .slice(33, 45)
      .map((entry: { tag: string }) => entry.tag);
    assert.deepEqual(Object.keys(result.migrationSha256), tags);
    for (const tag of tags)
      assert.equal(
        result.migrationSha256[tag],
        source.files[`drizzle/${tag}.sql`],
      );
  }
  report.nativeResultSha256 = digest(
    readFileSync(`${output}/native-result.json`),
  );
  assert.deepEqual(identity(), source, "Tested sources must remain unchanged");
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.failure = safe(String(error)).slice(0, 2000);
  process.exitCode = 1;
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child!.once("exit", resolve));
    child.kill("SIGTERM");
    const force = setTimeout(() => child?.kill("SIGKILL"), 1000);
    await exited;
    clearTimeout(force);
  }
  if (containerId === null) {
    // A CLI timeout can occur after create succeeded. Recover only our exact
    // random name and ownership label, never a prefix or pre-existing service.
    try {
      const owned = JSON.parse(
        (await docker(["container", "inspect", name])).stdout,
      )[0];
      if (
        owned.Config.Labels?.["magickli.upgrade-native.owner"] === name &&
        /^[a-f0-9]{64}$/.test(owned.Id)
      )
        containerId = owned.Id;
    } catch {}
  }
  if (containerId !== null) {
    try {
      await docker(["rm", "--force", containerId]);
    } catch {}
    try {
      let absent = false;
      try {
        await docker(["container", "inspect", containerId]);
      } catch (error) {
        absent = /No such (?:object|container)/i.test(String(error));
      }
      const remaining = await docker([
        "ps",
        "--all",
        "--quiet",
        "--no-trunc",
        "--filter",
        `id=${containerId}`,
      ]);
      report.ownedContainerRemoved = absent && remaining.stdout.trim() === "";
    } catch {
      report.ownedContainerRemoved = false;
    }
    if (report.ownedContainerRemoved !== true) {
      report.status = "FAIL";
      process.exitCode = 1;
    }
  }
  if (interrupted) {
    report.status = "FAIL";
    report.interrupted = interrupted;
    process.exitCode = 1;
  }
  process.removeListener("SIGINT", onInt);
  process.removeListener("SIGTERM", onTerm);
  writeFileSync(
    `${output}/ownership.json`,
    JSON.stringify(report, null, 2) + "\n",
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      status: report.status,
      output,
      ownedContainerRemoved: report.ownedContainerRemoved,
    }),
  );
}
