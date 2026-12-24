import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { Browser } from "./browser.mts";

it.skipIf(process.platform !== "linux")(
  "reaps its writer descendants before removing the owned profile",
  async () => {
    const browser = new Browser();
    const profile: unknown = Reflect.get(browser, "profile");
    assert(typeof profile === "string");
    const writer = `const fs=require('node:fs'); const dir=process.argv[1].slice('--user-data-dir='.length); const write=()=>{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(dir+'/heartbeat','owned')}; write(); const timer=setInterval(write,20); process.on('SIGTERM',()=>{clearInterval(timer);setTimeout(()=>{write();process.exit(0)},80)}); console.log('ready');`;
    const parent = `const {spawn}=require('node:child_process'); const child=spawn(process.execPath,['-e',${JSON.stringify(writer)},'--',process.argv[1]],{detached:true,stdio:['ignore','pipe','inherit']});child.stdout.once('data',()=>console.log(child.pid));process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1000);`;
    const child = spawn(
      process.execPath,
      ["-e", parent, "--", "--user-data-dir=" + profile],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    Reflect.set(browser, "process", child);
    const otherProfile = profile + "-unrelated";
    const unrelatedScript = `const fs=require('node:fs'); fs.writeFileSync('/proc/self/comm','chromium'); const dir=process.argv[1].slice('--user-data-dir='.length); fs.mkdirSync(dir,{recursive:true}); let n=0; const tick=()=>fs.writeFileSync(dir+'/heartbeat',String(++n)); tick(); setInterval(tick,20); console.log('ready');`;
    const unrelated = spawn(
      process.execPath,
      ["-e", unrelatedScript, "--", "--user-data-dir=" + otherProfile],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let writerPid: number | undefined, writerStart: string | undefined;
    const start = (pid: number) => {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
    };
    try {
      writerPid = await new Promise<number>((resolve, reject) => {
        child.once("error", reject);
        child.stdout.once("data", (data) =>
          resolve(Number(data.toString().trim())),
        );
      });
      assert(Number.isSafeInteger(writerPid) && writerPid > 0);
      writerStart = start(writerPid);
      assert(child.pid);
      // Supply the same captured-handle birth identity that launch records.
      Reflect.set(
        browser,
        "ownedPids",
        new Map([[child.pid, start(child.pid)]]),
      );
      await new Promise<void>((resolve, reject) => {
        unrelated.once("error", reject);
        unrelated.stdout.once("data", () => resolve());
      });
      const before = Number(readFileSync(otherProfile + "/heartbeat", "utf8"));
      await browser.close();
      await delay(180);
      expect(
        existsSync(profile),
        "A surviving writer must not recreate the removed profile",
      ).toBe(false);
      expect(unrelated.exitCode).toBe(null);
      expect(unrelated.signalCode).toBe(null);
      expect(
        Number(readFileSync(otherProfile + "/heartbeat", "utf8")),
      ).toBeGreaterThan(before);
    } finally {
      // These exact handles/identities were created by this fixture, never a name search.
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      if (writerPid && writerStart)
        try {
          if (start(writerPid) === writerStart)
            process.kill(writerPid, "SIGKILL");
        } catch (error) {
          if (
            !["ENOENT", "ESRCH"].includes(
              (error as NodeJS.ErrnoException).code ?? "",
            )
          )
            throw error;
        }
      if (unrelated.exitCode === null && unrelated.signalCode === null) {
        const ended = new Promise<void>((resolve) =>
          unrelated.once("exit", () => resolve()),
        );
        unrelated.kill("SIGKILL");
        await ended;
      }
      rmSync(otherProfile, { recursive: true, force: true, maxRetries: 10 });
      rmSync(profile, { recursive: true, force: true, maxRetries: 10 });
    }
  },
);

it.skipIf(process.platform !== "linux")(
  "removes its profile when spawning throws synchronously",
  async () => {
    const root = mkdtempSync("/tmp/browser-sync-spawn-");
    const previous = process.env.TMPDIR;
    process.env.TMPDIR = root;
    try {
      await expect(Browser.launch("invalid\0chromium")).rejects.toThrow(
        /null bytes/,
      );
      expect(readdirSync(root)).toEqual([]);
    } finally {
      if (previous === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = previous;
      rmSync(root, { recursive: true, force: true });
    }
  },
);

it("rejects pending and later commands when Chrome disconnects", async () => {
  const browser = new Browser();
  const socket = {
    readyState: Number(WebSocket.OPEN),
    send() {},
    onopen() {},
    onclose() {},
    close() {
      this.readyState = WebSocket.CLOSED;
      this.onclose();
    },
  };
  try {
    const opening = Reflect.get(browser, "connectSocket").call(browser, socket);
    socket.onopen();
    await opening;
    const closing = browser.send("Browser.close");
    socket.close();
    await expect(closing).rejects.toThrow("connection closed");
    await expect(browser.evaluate("document.title")).rejects.toThrow(
      "connection closed",
    );
  } finally {
    await browser.close();
  }
});
