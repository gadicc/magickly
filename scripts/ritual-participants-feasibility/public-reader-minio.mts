import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { Agent, request } from "node:http";
import { createServer } from "node:net";
import { promisify } from "node:util";

import { ownedProcessListeners } from "./public-reader-listeners.mts";

const binary = "/usr/bin/minio";
// This opt-in Linux acceptance gate requires deliberate review after a tool update.
const expectedSha256 =
  "ff5b5b35b6a3d8bdd6e1894163ec3bb9fd83db47591c6e5b491f15fbe0709bde";
const expectedRelease = "RELEASE.2025-10-15T17-29-55Z";
const expectedCommit = "9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a";
const sha = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const execute = promisify(execFile);
const alive = (child: ChildProcess) =>
  child.exitCode === null && child.signalCode === null;

async function freePort() {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const address = socket.address();
  assert(address && typeof address !== "string");
  await new Promise<void>((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}
async function health(origin: string) {
  // The bootstrap may have proxy env; an explicit agent keeps this probe direct.
  const agent = new Agent({ keepAlive: false });
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const call = request(
        origin + "/minio/health/ready",
        { agent, timeout: 1000 },
        (response) => {
          response.resume();
          response.once("end", () => resolve(response.statusCode === 200));
        },
      );
      call.once("timeout", () =>
        call.destroy(Error("Owned MinIO health deadline")),
      );
      call.once("error", reject);
      call.end();
    });
  } finally {
    agent.destroy();
  }
}

/** Credentials are private child configuration, separate from printable evidence. */
export interface OwnedReaderMinio {
  /** Never log this map: it contains the test instance's ephemeral access key. */
  readonly storageEnvironment: Record<string, string>;
  /** The native runner verifies bucket creation occurred in this owned directory. */
  readonly dataDirectory: string;
  /** Nonsecret tool/socket/cleanup identity; deliberately excludes credentials. */
  readonly evidence: Record<string, unknown>;
  stop(): Promise<void>;
}

/** Start an installed, isolated real S3 service; never adopt a developer's MinIO. */
export async function startReaderMinio(
  output: string,
): Promise<OwnedReaderMinio> {
  assert.equal(
    sha(binary),
    expectedSha256,
    "Review a changed MinIO binary before native acceptance",
  );
  const minioHome = mkdtempSync("/tmp/magickli-public-reader-minio-");
  const recordedHome = realpathSync(minioHome);
  const dataDirectory = `${minioHome}/data`,
    certs = `${minioHome}/certs`;
  mkdirSync(dataDirectory, { mode: 0o700 });
  mkdirSync(certs, { mode: 0o700 });
  const accessKey = "native" + randomBytes(12).toString("hex");
  const secretKey = randomBytes(32).toString("hex");
  const bucket = "magickli-native-" + randomBytes(12).toString("hex");
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    PATH: process.env.PATH,
    // Only this child gets an owned home; the parent's HOME is unchanged.
    HOME: minioHome,
    GOMAXPROCS: "1",
    MINIO_ROOT_USER: accessKey,
    MINIO_ROOT_PASSWORD: secretKey,
    MINIO_BROWSER: "off",
    MINIO_UPDATE: "off",
    NO_PROXY: "127.0.0.1",
  };
  const evidence: Record<string, unknown> = {
    binarySha256: expectedSha256,
    ownsCredentials: true,
    gomaxprocs: 1,
    filesystemType: statfsSync(minioHome).type.toString(16),
  };
  let child: ChildProcess | undefined,
    log = "";
  let stopped = false;
  const safe = (text: string) =>
    text
      .replaceAll(accessKey, "[ephemeral-redacted]")
      .replaceAll(secretKey, "[ephemeral-redacted]");
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      if (child?.pid && alive(child)) {
        const ended = new Promise<void>((resolve) =>
          child!.once("exit", () => resolve()),
        );
        child.kill("SIGTERM");
        const deadline = setTimeout(() => {
          if (child && alive(child)) child.kill("SIGKILL");
        }, 5000);
        try {
          await ended;
        } finally {
          clearTimeout(deadline);
        }
      }
      evidence.processExited = !child?.pid || !alive(child);
      assert.equal(
        realpathSync(minioHome),
        recordedHome,
        "Only remove the original owned MinIO directory",
      );
      rmSync(minioHome, { recursive: true });
      evidence.ownedDirectoryRemoved = !existsSync(minioHome);
      assert.equal(
        sha(binary),
        expectedSha256,
        "MinIO changed during acceptance",
      );
    } finally {
      writeFileSync(`${output}/minio.log`, safe(log), { mode: 0o600 });
      writeFileSync(
        `${output}/minio-ownership.json`,
        JSON.stringify(evidence, null, 2) + "\n",
      );
    }
  };
  try {
    const version = await execute(binary, ["--certs-dir", certs, "--version"], {
      env,
      timeout: 10_000,
    });
    assert(
      version.stdout.includes(expectedRelease) &&
        version.stdout.includes(expectedCommit),
    );
    evidence.version = safe(version.stdout.trim());
    const apiPort = await freePort();
    let consolePort = await freePort();
    while (consolePort === apiPort) consolePort = await freePort();
    const origin = `http://127.0.0.1:${apiPort}`;
    child = spawn(
      binary,
      [
        "--quiet",
        "--anonymous",
        "--certs-dir",
        certs,
        "server",
        "--address",
        `127.0.0.1:${apiPort}`,
        "--console-address",
        `127.0.0.1:${consolePort}`,
        dataDirectory,
      ],
      { env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let startupError = false;
    child.once("error", () => {
      startupError = true;
    });
    child.stdout?.on("data", (data) => {
      log += data.toString();
    });
    child.stderr?.on("data", (data) => {
      log += data.toString();
    });
    assert(child.pid, "Owned MinIO PID");
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      assert(
        !startupError && alive(child),
        "Owned MinIO exited before readiness",
      );
      const bound = ownedProcessListeners(child.pid);
      if (bound.length) {
        // This binary binds both loopback families on the same API port.
        // Reject any other port/address, including a console listener.
        assert(
          bound.every(
            (row) =>
              row.port === apiPort &&
              ((row.family === "tcp" && row.address === "0100007F") ||
                (row.family === "tcp6" &&
                  row.address === "00000000000000000000000001000000")),
          ),
          "Only owned loopback MinIO API listeners",
        );
        if (
          bound.some((row) => row.family === "tcp") &&
          (await health(origin).catch(() => false))
        ) {
          evidence.listeners = bound;
          ready = true;
          break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert(ready, "Owned MinIO backend ready");
    assert.equal(sha(`/proc/${child.pid}/exe`), expectedSha256);
    evidence.backendHealthy = true;
    evidence.consoleListener = false;
    return {
      storageEnvironment: {
        FILES_STORAGE_PROVIDER: "minio",
        FILES_S3_REGION: "auto",
        FILES_S3_FORCE_PATH_STYLE: "true",
        FILES_S3_ENDPOINT: origin,
        FILES_S3_BUCKET: bucket,
        FILES_S3_ACCESS_KEY_ID: accessKey,
        FILES_S3_SECRET_ACCESS_KEY: secretKey,
        MAGICKLI_LOCAL_ACCEPTANCE: "1",
        NO_PROXY: "127.0.0.1",
      },
      dataDirectory,
      evidence,
      stop,
    };
  } catch {
    await stop();
    throw Error("Owned MinIO startup failed; inspect its redacted artifact");
  }
}
