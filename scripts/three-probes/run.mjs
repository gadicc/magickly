/**
 * Runs the 3D view's browser probes (README.md beside this file): builds
 * the app for production and serves it on 127.0.0.1, or takes a running
 * site's origin, runs every probe in turn, prints each one's result and
 * stops the server it started.
 *
 *   node scripts/three-probes/run.mjs [--url <origin>] [--no-build]
 *                                     [--port <n>] [--only <a,b>]
 *
 * The build and the server get the gate's environment (`scripts/gate.mjs`):
 * only basic variables from the shell, plus `.env.ci`'s placeholders. Next
 * reads `.env.local` and its kin by itself, so the run refuses to build or
 * serve where any `.env*` but `.env.ci` is at the top: use a worktree, or
 * `--url` for a server you started yourself.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gateEnv, parseEnvFile } from "../gate.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");

/** Each probe, and the arguments it is run with. */
export const PROBES = [
  ["held-keys", []],
  ["move-across", []],
  ["zoom-toward", []],
  ["touch-phone", ["375", "light"]],
  ["pyramids-page", []],
  ["keys-dialog", []],
];

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const only = option("--only")?.split(",");
const given = option("--url");

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** Runs a command in the repository, its output to a log file; its code. */
const run = (command, commandArgs, env, log) =>
  new Promise((resolve) => {
    const child = spawn(command, commandArgs, { cwd: ROOT, env });
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    child.on("close", (code) => {
      writeFileSync(log, Buffer.concat(chunks));
      resolve(code ?? 1);
    });
  });

const out = path.join(ROOT, "output/three-probes");
mkdirSync(out, { recursive: true });
let server;
const stop = () => {
  if (server && server.exitCode === null) process.kill(-server.pid);
};
process.on("exit", stop);
process.on("SIGINT", () => process.exit(130));

let origin = given;
if (!origin) {
  const envFiles = readdirSync(ROOT).filter(
    (name) => name.startsWith(".env") && name !== ".env.ci",
  );
  if (envFiles.length) {
    console.error(
      `three-probes: ${envFiles.join(", ")} would reach the build; run in a worktree without them, or pass --url`,
    );
    process.exit(2);
  }
  const env = gateEnv(
    process.env,
    parseEnvFile(readFileSync(path.join(ROOT, ".env.ci"), "utf8")),
  );
  if (!args.includes("--no-build")) {
    console.log("three-probes: building (pnpm build) …");
    const code = await run("pnpm", ["build"], env, path.join(out, "build.log"));
    if (code !== 0) {
      console.error(`three-probes: the build failed (${code}); see build.log`);
      process.exit(1);
    }
  }
  const port = Number(option("--port") ?? (await freePort()));
  origin = `http://127.0.0.1:${port}`;
  server = spawn(
    path.join(ROOT, "node_modules/.bin/next"),
    ["start", "-H", "127.0.0.1", "-p", String(port)],
    { cwd: ROOT, env, detached: true, stdio: "ignore" },
  );
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    up = await fetch(`${origin}/enochian/tablets`)
      .then((reply) => reply.ok)
      .catch(() => false);
  }
  if (!up) {
    console.error(`three-probes: the server on ${origin} did not answer`);
    process.exit(1);
  }
  console.log(`three-probes: serving on ${origin} (pid ${server.pid})`);
}

const summary = [];
for (const [name, probeArgs] of PROBES) {
  if (only && !only.includes(name)) continue;
  const log = path.join(out, `${name}.log`);
  const code = await run(
    process.execPath,
    [path.join(HERE, `${name}.mjs`), ...probeArgs],
    {
      ...process.env,
      PROBE_URL: origin,
      PROBE_OUT: out,
      PROBE_NEXT: path.join(ROOT, ".next"),
    },
    log,
  );
  const text = readFileSync(log, "utf8");
  const line = /^(?:\S+: )?(\d+)\/(\d+) passed$/m.exec(text);
  const failed = text.split("\n").filter((each) => each.startsWith("  FAIL"));
  summary.push({ name, code, tally: line ? `${line[1]}/${line[2]}` : "?" });
  console.log(
    `${code === 0 ? "pass" : "FAIL"}  ${name}  ${summary.at(-1).tally}`,
  );
  for (const each of failed) console.log(`      ${each.trim()}`);
}
stop();
const bad = summary.filter((each) => each.code !== 0);
console.log(
  `three-probes: ${summary.length - bad.length} of ${summary.length} probes passed; logs and screenshots in output/three-probes`,
);
process.exitCode = bad.length ? 1 : 0;
