import { readdirSync, readFileSync, readlinkSync } from "node:fs";

interface Listener {
  family: "tcp" | "tcp6";
  address: string;
  port: number;
}
/** Unlike /proc/pid/net alone, the FD intersection restricts this to the owned PID. */
export function ownedProcessListeners(pid: number): Listener[] {
  const inodes = new Set<string>();
  for (const fd of readdirSync(`/proc/${pid}/fd`)) {
    try {
      const socket = /^socket:\[(\d+)\]$/.exec(
        readlinkSync(`/proc/${pid}/fd/${fd}`),
      );
      if (socket) inodes.add(socket[1]);
    } catch (error) {
      if (
        !(
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "ENOENT"
        )
      )
        throw error;
    }
  }
  const result: Listener[] = [];
  for (const family of ["tcp", "tcp6"] as const)
    for (const line of readFileSync(`/proc/${pid}/net/${family}`, "utf8")
      .trim()
      .split("\n")
      .slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields[3] === "0A" && inodes.has(fields[9])) {
        const [address, port] = fields[1].split(":");
        result.push({ family, address, port: Number.parseInt(port, 16) });
      }
    }
  return result;
}
