import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readTraces, traceProblems } from "./checkTraceBuild.mts";

/** What an ordinary route's trace holds. */
const ROUTE = [
  ".next/package.json",
  ".next/server/chunks/1234.js",
  ".next/server/app/og/[...card]/route.js",
  ".next/node_modules/sharp-37f4bd8db776dc8d",
  "node_modules/next/dist/server/next-server.js",
  "package.json",
  "public/fonts/NotoSans-Regular.ttf",
  "src/geo/server/places.tsv",
];

describe("checkTraceBuild", () => {
  it("passes the traces of an ordinary build", () => {
    expect(traceProblems({ "server/app/og/route.js.nft.json": ROUTE })).toEqual(
      [],
    );
  });

  it("fails a trace that swept the project's root", () => {
    const [problem, ...rest] = traceProblems({
      "server/app/og/route.js.nft.json": ROUTE,
      "server/app/enochian/tablets/[tablet]/[file]/route.js.nft.json": [
        ...ROUTE,
        ".env.ci",
        ".git",
        ".next/lock",
        ".next/cache/.rscinfo",
        "AGENTS.md",
      ],
    });
    expect(rest).toEqual([]);
    expect(problem).toContain("enochian/tablets/[tablet]/[file]");
    expect(problem).toContain(".next/lock");
    expect(problem).toContain(".git");
  });

  it("fails the build's state and the checkout's private files", () => {
    for (const file of [
      ".next/lock",
      ".next/trace",
      ".next/diagnostics/framework.json",
      ".git/HEAD",
      ".env.local",
      ".vercel/.env.production.local",
      ".private/site-search/cache.json",
    ])
      expect(traceProblems({ "x.nft.json": [file] }), file).toHaveLength(1);
  });

  it("does not mistake a file that only starts like one", () => {
    expect(
      traceProblems({
        "x.nft.json": [".gitattributes-like/data.json", "src/.environment.ts"],
      }),
    ).toEqual([]);
  });

  it("fails a build with no traces, rather than check nothing", () => {
    expect(traceProblems({})).toEqual([
      "the build wrote no .nft.json traces to check",
    ]);
  });

  it("reads each trace's files relative to the project, not the trace", () => {
    const root = mkdtempSync(path.join(tmpdir(), "check-trace-build-"));
    try {
      const dist = path.join(root, ".next");
      const route = path.join(dist, "server/app/x/[file]");
      mkdirSync(route, { recursive: true });
      writeFileSync(
        path.join(route, "route.js.nft.json"),
        JSON.stringify({
          version: 1,
          files: ["../../../../lock", "../../../../../src/a.ts", "route.js"],
        }),
      );
      writeFileSync(
        path.join(dist, "next-server.js.nft.json"),
        JSON.stringify({ version: 1, files: ["../package.json"] }),
      );
      const traces = readTraces(dist);
      expect(traces).toEqual({
        "next-server.js.nft.json": ["package.json"],
        [path.join("server/app/x/[file]/route.js.nft.json")]: [
          ".next/lock",
          "src/a.ts",
          ".next/server/app/x/[file]/route.js",
        ],
      });
      expect(traceProblems(traces)).toHaveLength(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
