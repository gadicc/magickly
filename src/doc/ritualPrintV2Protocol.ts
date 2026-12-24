/** Private one-shot print protocol; never persistence or semantic authority. */
export interface RitualPrintV2Work {
  readonly id: number;
  readonly documentJson: string;
}
export type RitualPrintV2FailureCode =
  | "invalid-document"
  | "output-limit"
  | "unavailable";
export type RitualPrintV2Result =
  | {
      readonly id: number;
      readonly ok: true;
      readonly documentJson: string;
      readonly source: string;
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly code: RitualPrintV2FailureCode;
    };
