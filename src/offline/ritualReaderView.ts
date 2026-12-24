import { readRitualReaderV2 } from "../doc/ritualReaderV2";
import type { DocNode } from "../schemas";
import type { AssetManifestEntry, RitualBundleAnyV } from "./storage";

/** Authorized raw output after image binding, before participant materialization. */
export type RitualReaderView =
  | { version: 1; document: DocNode }
  | { version: 2; contentJson: string };

/** Owned, transient load preparation; never retain it through a lifecycle hide. */
export interface RitualReaderViewPreparation {
  readonly assets: readonly AssetManifestEntry[];
  /** Bind captured raw paths before participant expansion; invalid paths fail closed. */
  bind(urls: ReadonlyMap<string, string>): RitualReaderView | null;
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Parse the original version-owned bytes and collect only referenced read assets. */
export function prepareRitualReaderView(
  bundle: RitualBundleAnyV,
): RitualReaderViewPreparation | null {
  try {
    // Validate the ORIGINAL string: JSON.parse/stringify would erase duplicate keys.
    const profile =
      bundle.version === 2 ? readRitualReaderV2(bundle.renderedJson) : null;
    if (bundle.version === 2 && !profile) return null;
    const document: unknown = profile
      ? structuredClone(profile)
      : JSON.parse(bundle.renderedJson);
    if (!record(document)) return null;
    const byKey = new Map<string, AssetManifestEntry>();
    for (const asset of bundle.assets) {
      if (byKey.has(asset.key)) return null;
      byKey.set(asset.key, { ...asset });
    }
    const assets = new Map<string, AssetManifestEntry>();
    const occurrences = bundle.occurrences.map((occurrence) => ({
      ...occurrence,
      path: [...occurrence.path],
    }));
    for (const occurrence of occurrences) {
      const asset = byKey.get(occurrence.assetKey);
      if (!asset || asset.purpose !== "read") return null;
      assets.set(asset.key, asset);
    }
    return {
      assets: [...assets.values()],
      bind(urls) {
        try {
          for (const occurrence of occurrences) {
            let node = document;
            for (const index of occurrence.path) {
              if (
                !Number.isSafeInteger(index) ||
                index < 0 ||
                !Array.isArray(node.children) ||
                !record(node.children[index])
              )
                return null;
              node = node.children[index];
            }
            const url = urls.get(occurrence.assetKey);
            if (node.src !== occurrence.src || !url) return null;
            node.src = url + occurrence.displayFragment;
          }
          if (bundle.version === 1)
            return { version: 1, document: document as DocNode };
          const contentJson = JSON.stringify(document);
          // Actual object-URL lengths depend on origin; preserve the UTF-8 bound.
          return readRitualReaderV2(contentJson)
            ? { version: 2, contentJson }
            : null;
        } catch {
          return null;
        }
      },
    };
  } catch {
    return null;
  }
}

/** Verify captured bytes and mintable MIME together; this helper grants no read. */
export async function verifyRitualReaderAsset(
  blob: Blob,
  captured: AssetManifestEntry,
): Promise<Blob | null> {
  try {
    if (blob.size !== captured.bytes) return null;
    const bytes = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    if (hash !== captured.sha256) return null;
    // Stored Blob.type is not byte integrity; use the captured validated MIME.
    return new Blob([bytes], { type: captured.mime });
  } catch {
    return null;
  }
}
