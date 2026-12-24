import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
  type RitualSourceV2Work,
} from "./ritualSourceV2Work";

// Keep the dedicated-worker surface local instead of relying on the ambient
// DOM/worker overload order of the app's shared tsconfig.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RitualSourceV2Work>) => void) | null;
  postMessage(result: RitualSourceV2Result): void;
};
scope.onmessage = (event) => {
  scope.postMessage(processRitualSourceV2Work(event.data));
};
