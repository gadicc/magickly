/**
 * After `next build`: that no server function's file trace takes in the
 * build's own state or the checkout's private files. Each route's
 * `.nft.json` lists the files Vercel copies into its function. The tracer
 * turns each part of a read path it cannot evaluate into a wildcard. It
 * refuses one wildcard straight under the project root, but not two in a
 * row, which it globs as everything under the root, dotfiles included.
 * Under webpack an imported constant is such a part: it becomes a
 * property of the imported module. The tablets' file route read
 * `path.join(process.cwd(), STILLS_DIR, name)` and so did this on
 * 29 November 2026: its trace held `.git`, `.env.ci` and `.next/lock`,
 * which Next removes when the build exits, so `vercel build` failed on it
 * in the release while CI's own build passed. This fails CI's build instead.
 * Webpack builds only, as checkThreeBuild.mts.
 *
 *   node --import tsx scripts/checkTraceBuild.mts [.next]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** What a trace may hold under `.next`: the server's code and assets. */
const DIST_ALLOWED =
  /^\.next\/(server|static|node_modules)\/|^\.next\/package\.json$/;

/** The checkout's own files that never belong in a function. */
const PRIVATE = /^(\.git|\.env[^/]*|\.vercel|\.private)(\/|$)/;

/**
 * What is wrong with the traces: each maps a trace's name to its files,
 * relative to the project's root.
 */
export function traceProblems(traces: Record<string, string[]>): string[] {
  // None at all means the build wrote them elsewhere or not at all, and
  // the check would pass without checking anything.
  if (Object.keys(traces).length === 0)
    return ["the build wrote no .nft.json traces to check"];
  const problems: string[] = [];
  for (const [name, files] of Object.entries(traces)) {
    const bad = files.filter(
      (file) =>
        (file.startsWith(".next/") && !DIST_ALLOWED.test(file)) ||
        PRIVATE.test(file),
    );
    if (bad.length > 0)
      problems.push(
        `${name} traces ${files.length} files, among them ${bad
          .slice(0, 5)
          .join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}`,
      );
  }
  return problems;
}

/**
 * Every `.nft.json` the build wrote under `dist`, by name, with its files
 * relative to the project's root (the folder holding `dist`), not to the
 * trace.
 */
export function readTraces(dist: string) {
  const root = path.resolve(dist, "..");
  const names = [
    ...readdirSync(dist).filter((file) => file.endsWith(".nft.json")),
    ...(existsSync(path.join(dist, "server"))
      ? (
          readdirSync(path.join(dist, "server"), {
            recursive: true,
          }) as string[]
        )
          .filter((file) => file.endsWith(".nft.json"))
          .map((file) => path.join("server", file))
      : []),
  ];
  return Object.fromEntries(
    names.map((name) => {
      const file = path.join(dist, name);
      const { files } = JSON.parse(readFileSync(file, "utf8")) as {
        files: string[];
      };
      return [
        name,
        files.map((each) =>
          path
            .relative(root, path.resolve(path.dirname(file), each))
            .split(path.sep)
            .join("/"),
        ),
      ];
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const traces = readTraces(process.argv[2] ?? ".next");
  const problems = traceProblems(traces);
  if (problems.length > 0) {
    console.error(
      `checkTraceBuild: a function traces the build's state or private files (a path the tracer could not follow?):\n${problems
        .map((line) => `- ${line}`)
        .join("\n")}`,
    );
    process.exit(1);
  }
  console.log(
    `checkTraceBuild: ${Object.keys(traces).length} traces, none with the build's state or private files.`,
  );
}
