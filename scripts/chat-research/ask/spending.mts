/** A daily spending limit kept in the owner's private directory. Everything is reserved before anything is sent. */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";

const limitShape = v.strictObject({
    usd_per_day: v.pipe(v.number(), v.gtValue(0), v.maxValue(10)),
  }),
  lineShape = v.strictObject({
    id: v.string(),
    at: v.string(),
    state: v.picklist(["reserved", "refused", "settled"]),
    usd: v.pipe(v.number(), v.finite(), v.minValue(0)),
  });
const pad = (n: number) => String(n).padStart(2, "0"),
  dayOf = (at: Date) =>
    `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

function read<T>(path: string, parse: (text: string) => T): T | null {
  if (!existsSync(path)) return null;
  try {
    return parse(readFileSync(path, "utf8"));
  } catch {
    throw Error(`Cannot read ${path}`);
  }
}
/** Null until the owner approves a limit by creating `limit.json`. */
export const readLimit = (directory: string): number | null =>
  read(
    join(directory, "limit.json"),
    (text) => v.parse(limitShape, JSON.parse(text)).usd_per_day,
  );
/** The day's total. A call whose cost is unknown stays counted at the most it could be. */
export function spentOn(directory: string, at: Date): number {
  // A line that cannot be read would hide what it reserved, so it throws and nothing is sent.
  const latest = read(
    join(directory, `spending-${dayOf(at)}.jsonl`),
    (text) =>
      new Map(
        text
          .split("\n")
          .filter(Boolean)
          .map((line) => v.parse(lineShape, JSON.parse(line)))
          .map((line) => [line.id, line.usd]),
      ),
  );
  return [...(latest?.values() ?? [])].reduce((sum, usd) => sum + usd, 0);
}
/** Null when it would pass the limit. Written before the total is read, so two at once cannot pass it together. */
export function reserve(
  directory: string,
  id: string,
  most_usd: number,
  at: Date,
) {
  const write = (state: "reserved" | "refused" | "settled", usd: number) =>
    appendFileSync(
      join(directory, `spending-${dayOf(at)}.jsonl`),
      `${JSON.stringify({ id, at: new Date().toISOString(), state, usd })}\n`,
      { mode: 0o600, flush: true },
    );
  const limit = readLimit(directory);
  if (limit === null) return null;
  write("reserved", most_usd);
  if (spentOn(directory, at) > limit) {
    write("refused", 0);
    return null;
  }
  return { settle: (usd: number) => write("settled", usd) };
}
