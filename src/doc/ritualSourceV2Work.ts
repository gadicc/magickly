import type { RitualPugIdRange } from "./ritualPugIds";
import {
  materializeRitualPugV2Ids,
  type RitualPugV2IdentityProjection,
} from "./ritualPugV2IdentityEdits";
import { ritualPugV2IdRanges } from "./ritualPugV2Ids";
import type { RitualSourceIdentity } from "./ritualSourceIdentityContract";

/** Private same-origin worker protocol, never a persisted or server API format. */
export interface RitualSourceV2Work {
  readonly id: number;
  readonly source: string;
  readonly identities: readonly RitualSourceIdentity[];
}

/** Structured-clone transport carries JSON, never module-owned semantic authority. */
export type RitualSourceV2Projection = Omit<
  RitualPugV2IdentityProjection,
  "document"
> & { readonly documentJson: string };

/** Invalid/incomplete source retains the buffer and last valid model in the host. */
export type RitualSourceV2Result =
  | {
      readonly id: number;
      readonly ok: true;
      readonly projection: RitualSourceV2Projection;
      readonly baseRanges: readonly RitualPugIdRange[];
      readonly ranges: readonly RitualPugIdRange[];
    }
  | { readonly id: number; readonly ok: false };

/** Heavy syntax work runs only in the worker; no persistence, fetch or context data. */
export function processRitualSourceV2Work(
  work: RitualSourceV2Work,
): RitualSourceV2Result {
  try {
    const projection = materializeRitualPugV2Ids(work.source, work.identities);
    const baseRanges = ritualPugV2IdRanges(work.source);
    const ranges = projection.changes.length
      ? ritualPugV2IdRanges(projection.source)
      : baseRanges;
    if (!baseRanges || !ranges) return { id: work.id, ok: false };
    const { document, ...edits } = projection;
    return {
      id: work.id,
      ok: true,
      projection: { ...edits, documentJson: JSON.stringify(document) },
      baseRanges,
      ranges,
    };
  } catch {
    return { id: work.id, ok: false };
  }
}
