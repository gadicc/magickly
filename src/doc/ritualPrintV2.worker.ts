import type { RitualPrintV2Result } from "./ritualPrintV2Protocol";
import { processRitualPrintV2Work } from "./ritualPrintV2Work";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onmessageerror: (() => void) | null;
  postMessage(result: RitualPrintV2Result): void;
};
scope.onmessage = (event) =>
  scope.postMessage(processRitualPrintV2Work(event.data));
scope.onmessageerror = () =>
  scope.postMessage({ id: 0, ok: false, code: "unavailable" });
