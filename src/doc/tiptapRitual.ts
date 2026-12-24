import { semanticToJrt, validateRitualSemantic } from "./semantic";
import { createRitualTiptapSyntax } from "./tiptapRitualSyntax";

/** Legacy visual-editor schema and adapters retain their version-1 contract. */
export const {
  ritualTiptapExtensions,
  visualRitualState,
  locateVisualIssue,
  normalizeTiptapNodeIds,
  semanticToTiptap,
  semanticFromTiptap,
} = createRitualTiptapSyntax({
  version: 1,
  validate: validateRitualSemantic,
  toReader: semanticToJrt,
});
