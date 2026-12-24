import {
  RitualEditorHostSessionV2,
  type RitualSourceHostOptionsV2,
  type RitualSourceHostViewV2,
} from "./ritualEditorHostV2Session";
import type {
  RitualSourceHostBaseV2,
  RitualSourceHostCaptureV2,
  RitualSourceHostPortsV2,
} from "./ritualSourceHostV2Contract";
import type { RitualSourceV2Flush } from "./ritualSourceV2Session";

export type {
  RitualSourceHostIssueV2,
  RitualSourceHostOptionsV2,
  RitualSourceHostViewV2,
} from "./ritualEditorHostV2Session";

/** Source-only compatibility facade over one writer/CAS coordinator. Visual
 * and both-surface recovery remain refused before parser, print or autosave.
 */
export class RitualSourceHostSessionV2 {
  private readonly core: RitualEditorHostSessionV2;
  constructor(
    base: RitualSourceHostBaseV2,
    ports: RitualSourceHostPortsV2,
    options: RitualSourceHostOptionsV2,
  ) {
    this.core = new RitualEditorHostSessionV2(base, ports, options);
  }
  get view() {
    return this.core.view;
  }
  get document() {
    return this.core.document;
  }
  start() {
    return this.core.start();
  }
  capture(value: RitualSourceHostCaptureV2) {
    this.core.capture(value);
  }
  validated(value: Extract<RitualSourceV2Flush, { kind: "valid" }>["value"]) {
    return this.core.validated(value);
  }
  save(flush: () => Promise<RitualSourceV2Flush>, timeoutMs?: number) {
    return this.core.save(flush, timeoutMs);
  }
  retryPending(timeoutMs?: number) {
    return this.core.retryPending(timeoutMs);
  }
  leaseParser() {
    return this.core.leaseParser();
  }
  replaceParser() {
    return this.core.replaceParser();
  }
  status(value: RitualSourceHostViewV2["sourceStatus"]) {
    this.core.status(value);
  }
  exportJson() {
    return this.core.exportJson();
  }
  dispose() {
    return this.core.dispose();
  }
}
