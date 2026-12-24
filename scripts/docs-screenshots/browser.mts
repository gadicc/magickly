import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

/** The few reply fields this client reads, across the methods it calls. */
interface CdpResult {
  data?: string;
  result?: { value?: unknown };
  exceptionDetails?: { text: string; exception?: { description?: string } };
}

/**
 * A tiny Chrome DevTools Protocol client: headless Chromium plus Node's global
 * WebSocket, so the screenshot task adds no dependency.
 */
export class Browser {
  private socket!: WebSocket;
  private browserEndpoint = "";
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private process!: ChildProcess;
  private profile = mkdtempSync(join(tmpdir(), "docs-screenshots-"));
  private sessionId = "";
  private closed = false;
  private ownedPids = new Map<number, string>();

  /** Fresh owned profile identity for test receipts; never session authority. */
  get ownedProfileName() {
    return basename(this.profile);
  }

  /** The script that clears a stored theme before each page's own scripts. */
  private lightScript = "";

  /**
   * Starts headless Chromium; `flags` are added to its command line, as
   * the 3D stills' SwiftShader for WebGL without a GPU.
   */
  static async launch(
    chromium = process.env.CHROMIUM ?? "chromium",
    flags: readonly string[] = [],
  ) {
    return Browser.start(new Browser(), chromium, flags);
  }

  private static async start(
    browser: Browser,
    chromium: string,
    flags: readonly string[] = [],
  ) {
    let startupError = false;
    let wsUrl = "";
    try {
      browser.process = spawn(
        chromium,
        [
          "--headless=new",
          "--remote-debugging-port=0",
          `--user-data-dir=${browser.profile}`,
          "--hide-scrollbars",
          "--force-color-profile=srgb",
          "--no-first-run",
          ...flags,
          "about:blank",
        ],
        { stdio: "ignore" },
      );
      browser.process.once("error", () => {
        startupError = true;
      });
      if (process.platform === "linux" && browser.process.pid) {
        const stat = readFileSync(`/proc/${browser.process.pid}/stat`, "utf8");
        browser.ownedPids.set(
          browser.process.pid,
          stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19],
        );
      }
      for (let attempt = 0; attempt < 100 && !wsUrl; attempt++) {
        if (
          startupError ||
          browser.process.exitCode !== null ||
          browser.process.signalCode !== null
        )
          throw new Error("Owned Chromium exited before readiness");
        await new Promise((r) => setTimeout(r, 100));
        try {
          // A new owned profile receives its kernel-assigned port. A random
          // fixed port could belong to another concurrently running browser.
          const [rawPort, endpoint] = readFileSync(
            join(browser.profile, "DevToolsActivePort"),
            "utf8",
          )
            .trim()
            .split("\n");
          const port = Number(rawPort);
          if (
            !/^\d+$/.test(rawPort) ||
            port < 1 ||
            port > 65535 ||
            !endpoint?.startsWith("/devtools/browser/")
          )
            continue;
          const targets = (await (
            await fetch(`http://127.0.0.1:${port}/json`)
          ).json()) as { type: string; webSocketDebuggerUrl: string }[];
          const target = targets.find((t) => t.type === "page");
          if (target) {
            const url = new URL(target.webSocketDebuggerUrl);
            if (
              url.protocol !== "ws:" ||
              url.hostname !== "127.0.0.1" ||
              url.port !== rawPort
            )
              throw new Error("Unexpected owned Chromium endpoint");
            wsUrl = url.href;
            browser.browserEndpoint = `ws://127.0.0.1:${rawPort}${endpoint}`;
          }
        } catch {}
      }
      if (!wsUrl) throw new Error("Chromium did not start");
      await browser.connectSocket(new WebSocket(wsUrl));
      await browser.send("Page.enable");
      await browser.send("Runtime.enable");
      await browser.forceLightScheme();
      if (process.platform === "linux") browser.linuxChildren();
      return browser;
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  private connectSocket(socket: WebSocket) {
    this.socket = socket;
    // An old connection may finish closing after a restart. Reject only
    // that connection's commands, including a lost Browser.close reply.
    this.pending = new Map();
    const pending = this.pending;
    return new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = reject;
      socket.onclose = () => {
        const error = new Error("Owned browser connection closed");
        reject(error);
        for (const waiter of pending.values()) waiter.reject(error);
        pending.clear();
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data));
        const waiter = pending.get(message.id);
        if (!waiter) return;
        pending.delete(message.id);
        if (message.error) waiter.reject(new Error(message.error.message));
        else waiter.resolve(message.result);
      };
    });
  }

  /** Browser-level CDP endpoint of this owned fresh profile, for native events.
   * Never infer a port or attach to another running browser. The caller owns
   * its extra protocol connection and must close it before closing this Browser.
   */
  get browserDebuggerUrl(): string {
    if (this.closed || !this.browserEndpoint)
      throw new Error("Owned browser protocol endpoint is unavailable");
    return this.browserEndpoint;
  }

  /**
   * Help screenshots are always light (plan 076, decision 5), whatever the
   * capturing machine's setting: the system preference is emulated as
   * light, and a stored mode is cleared before each page's own scripts run,
   * so the colour-scheme script finds no `mui-mode` choice.
   */
  async forceLightScheme() {
    await this.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "light" }],
    });
    const { identifier } = await this.send<{ identifier: string }>(
      "Page.addScriptToEvaluateOnNewDocument",
      {
        source: `try { localStorage.removeItem("mui-mode"); } catch {}`,
      },
    );
    this.lightScript = identifier;
  }

  /**
   * Lets the pages keep the theme chosen in the site's own setting (the
   * drawer's switch, MUI's `mui-mode`), for a shot in the dark theme; the
   * system's stays emulated as light. `forceLightScheme` undoes it.
   */
  async keepChosenScheme() {
    if (!this.lightScript) return;
    await this.send("Page.removeScriptToEvaluateOnNewDocument", {
      identifier: this.lightScript,
    });
    this.lightScript = "";
  }

  /** The browser's own name and version, as Chromium reports it. */
  async version() {
    return (await this.send<{ product: string }>("Browser.getVersion")).product;
  }

  send<T = CdpResult>(method: string, params: object = {}): Promise<T> {
    if (this.socket?.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error("Owned browser connection closed"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Track descendants of the captured child PID, retaining each Linux birth identity. */
  private linuxChildren() {
    const records = new Map<
      number,
      { parent: number; start: string; state: string }
    >();
    const uid = process.getuid?.();
    if (uid === undefined)
      throw new Error("Linux process identity unavailable");
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const status = readFileSync(`/proc/${name}/status`, "utf8");
        if (Number(/^Uid:\s+(\d+)/m.exec(status)?.[1]) !== uid) continue;
        const stat = readFileSync(`/proc/${name}/stat`, "utf8");
        const tail = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        records.set(Number(name), {
          parent: Number(tail[1]),
          start: tail[19],
          state: tail[0],
        });
      } catch (error) {
        if (
          !["ENOENT", "ESRCH"].includes(
            (error as NodeJS.ErrnoException).code ?? "",
          )
        )
          throw error;
      }
    }
    const owned = new Set<number>();
    for (const [pid, record] of records)
      if (this.ownedPids.get(pid) === record.start) owned.add(pid);
    let added = true;
    while (added) {
      added = false;
      for (const [pid, record] of records)
        if (!owned.has(pid) && owned.has(record.parent)) {
          owned.add(pid);
          added = true;
        }
    }
    const live: { pid: number; start: string }[] = [];
    for (const pid of owned) {
      const record = records.get(pid)!;
      this.ownedPids.set(pid, record.start);
      if (record.state !== "Z") live.push({ pid, start: record.start });
    }
    return live;
  }

  /** Preserve the caller's process group while draining only captured browser processes. */
  private async stopLinuxChildren() {
    for (const signal of ["SIGTERM", "SIGKILL"] as const) {
      const sent = new Set<string>(),
        deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const live = this.linuxChildren();
        if (!live.length) {
          // A second snapshot closes the directory-enumeration/fork race.
          await new Promise((resolve) => setTimeout(resolve, 25));
          if (!this.linuxChildren().length) return;
        }
        for (const child of live) {
          const identity = `${child.pid}:${child.start}`;
          if (sent.has(identity)) continue;
          try {
            const stat = readFileSync(`/proc/${child.pid}/stat`, "utf8");
            if (
              stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ===
              child.start
            )
              process.kill(child.pid, signal);
          } catch (error) {
            if (
              !["ENOENT", "ESRCH"].includes(
                (error as NodeJS.ErrnoException).code ?? "",
              )
            )
              throw error;
          }
          sent.add(identity);
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    throw new Error("Owned Chromium processes did not stop; profile retained");
  }

  /** A true process restart for cold offline tests. Only this instance can
   * reuse its own temporary profile. A forced stop never counts as success. */
  async restart() {
    if (process.platform !== "linux" || this.closed || !this.process.pid)
      throw Error("Expected a running owned Linux browser");
    const previous = this.process;
    this.linuxChildren();
    // Chrome can exit without replying. The bounded process check below
    // requires a clean exit even when the protocol connection vanishes.
    void this.send("Browser.close").catch(() => {});
    for (
      let n = 0;
      n < 100 && (previous.exitCode === null || this.linuxChildren().length);
      n++
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (previous.exitCode !== 0 || this.linuxChildren().length)
      throw Error("Owned browser did not exit cleanly");
    this.socket.close();
    this.browserEndpoint = "";
    rmSync(join(this.profile, "DevToolsActivePort"), { force: true });
    await Browser.start(this, previous.spawnfile);
    if (this.process.pid === previous.pid)
      throw Error("Expected a different browser process");
    return [previous.pid, this.process.pid];
  }

  async close() {
    if (this.closed) return;
    this.browserEndpoint = "";
    this.socket?.close();
    if (process.platform === "linux" && this.process?.pid)
      await this.stopLinuxChildren();
    else if (
      this.process?.pid &&
      this.process.exitCode === null &&
      this.process.signalCode === null
    ) {
      const exited = new Promise((resolve) =>
        this.process.once("exit", resolve),
      );
      this.process.kill();
      const deadline = setTimeout(() => {
        if (this.process.exitCode === null && this.process.signalCode === null)
          this.process.kill("SIGKILL");
      }, 5000);
      try {
        await exited;
      } finally {
        clearTimeout(deadline);
      }
    }
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 10 });
    this.closed = true;
  }

  async viewport(width: number, height: number, mobile = false, density = 2) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: density,
      mobile,
    });
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result.result?.value as T;
  }

  /** Wait until `expression` is truthy, polling; the page may still be hydrating. */
  async waitFor(expression: string, timeout = 30_000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        if (await this.evaluate(expression)) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  }

  async goto(url: string) {
    await this.send("Page.navigate", { url });
    await this.waitFor("document.readyState === 'complete'");
    // Let hydration and webfont swaps settle before anything is measured.
    await new Promise((r) => setTimeout(r, 800));
    if (process.platform === "linux") this.linuxChildren();
  }

  /** Click the first element matching `selector` whose text contains `text`. */
  async click(selector: string, text = "") {
    const point = await this.evaluate<{ x: number; y: number } | null>(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((e) => e.textContent.includes(${JSON.stringify(text)}) || e.getAttribute("aria-label")?.includes(${JSON.stringify(text)}));
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!point) throw new Error(`No ${selector} containing "${text}"`);
    for (const type of ["mousePressed", "mouseReleased"])
      await this.send("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: "left",
        clickCount: 1,
      });
    await new Promise((r) => setTimeout(r, 400));
  }

  async type(selector: string, text: string) {
    await this.click(selector);
    await this.send("Input.insertText", { text });
  }

  async clearSiteData() {
    await this.send("Network.enable");
    await this.send("Network.clearBrowserCookies");
  }

  /**
   * An image of the viewport, or of the union of the boxes of the elements
   * `clip` evaluates to (a JS expression returning an array of Elements).
   */
  async screenshot(clip?: string, padding = 16) {
    let region: object | undefined;
    if (clip) {
      const box = await this.evaluate<{
        x: number;
        y: number;
        width: number;
        height: number;
      } | null>(`(() => {
        const els = (${clip}).filter(Boolean);
        if (!els.length) return null;
        const rects = els.map((e) => e.getBoundingClientRect());
        const x = Math.max(0, Math.min(...rects.map((r) => r.left)) - ${padding});
        const y = Math.max(0, Math.min(...rects.map((r) => r.top) ) - ${padding} + scrollY);
        const right = Math.min(innerWidth, Math.max(...rects.map((r) => r.right)) + ${padding});
        const bottom = Math.max(...rects.map((r) => r.bottom)) + ${padding} + scrollY;
        return { x, y, width: right - x, height: bottom - y };
      })()`);
      if (!box) throw new Error(`Nothing matches ${clip}`);
      region = { ...box, scale: 1 };
    }
    const { data } = await this.send<{ data: string }>(
      "Page.captureScreenshot",
      {
        format: "webp",
        quality: 88,
        captureBeyondViewport: !!region,
        ...(region ? { clip: region } : {}),
      },
    );
    return Buffer.from(data, "base64");
  }
}
