/**
 * A minimal Chrome DevTools Protocol client over Node's global WebSocket,
 * for the 3D view's browser probes: headless Chromium with SwiftShader,
 * so WebGL draws without a GPU, on a fresh profile in the system's temp
 * folder (no stale service worker or storage between runs), on a free
 * debugging port. Chromium is `$CHROMIUM`, else `chromium` on the PATH,
 * as `scripts/docs-screenshots/browser.mts` finds it.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Exits on SIGINT, SIGTERM and SIGHUP (an agent's timeout, a closed
 * terminal) with 128 and the signal's number, so that the `exit`
 * handlers run and kill what was started. Once a process.
 */
export function stopOnSignals() {
  if (process.listenerCount("SIGTERM") > 0) return;
  for (const [signal, number] of [
    ["SIGINT", 2],
    ["SIGHUP", 1],
    ["SIGTERM", 15],
  ])
    process.on(signal, () => process.exit(128 + number));
}

/** A port free on 127.0.0.1 now, for Chromium's debugging. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/**
 * Starts Chromium and connects to its first page. The client's `proc` is
 * the browser; it is killed, and its profile removed, when the probe's
 * process exits, whatever the probe does.
 */
export async function launch(extra = []) {
  const port = await freePort();
  const profile = mkdtempSync(path.join(tmpdir(), "three-probes-"));
  const proc = spawn(
    process.env.CHROMIUM ?? "chromium",
    [
      "--headless=new",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      `--remote-debugging-port=${port}`,
      "--remote-debugging-address=127.0.0.1",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--hide-scrollbars",
      "--mute-audio",
      ...extra,
      "about:blank",
    ],
    // Its own process group, so that its helpers (the network service,
    // renderers) go with it.
    { stdio: "ignore", detached: true },
  );
  // Killed outright, helpers and all: a browser let shut down, or a
  // helper outliving it, writes its profile again after it is removed.
  process.on("exit", () => {
    try {
      process.kill(-proc.pid, "SIGKILL");
    } catch {}
    rmSync(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  });
  stopOnSignals();
  for (let i = 0; i < 100; i++) {
    try {
      const reply = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (reply.ok) break;
    } catch {}
    await sleep(100);
  }
  const targets = await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json();
  const page = targets.find((target) => target.type === "page");
  const client = await connect(page.webSocketDebuggerUrl);
  client.proc = proc;
  return client;
}

/**
 * A client on one target: `send` a method, `evaluate` an expression in
 * the page (its value returned), `waitFor` an expression to be truthy,
 * `on` every event.
 */
export async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if (message.method)
      for (const listener of listeners) listener(message);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const next = ++id;
      pending.set(next, { resolve, reject });
      ws.send(JSON.stringify({ id: next, method, params }));
    });
  const evaluate = async (expression, awaitPromise = true) => {
    const reply = await send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (reply.exceptionDetails)
      throw new Error(JSON.stringify(reply.exceptionDetails).slice(0, 800));
    return reply.result.value;
  };
  const waitFor = async (expression, timeout = 120000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await evaluate(expression).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`timeout waiting for ${expression}`);
  };
  return {
    ws,
    send,
    evaluate,
    waitFor,
    on: (listener) => listeners.push(listener),
    close: () => ws.close(),
  };
}
