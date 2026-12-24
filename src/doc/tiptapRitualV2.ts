import type { JSONContent } from "@tiptap/core";
import { isRitualNodeId } from "./ritualNodeIds";
import { canonicalRole } from "./ritualRoles";
import { createRitualVisualV2AddressesExtension } from "./ritualVisualV2Addresses";
import { createRitualVisualV2AddressPasteExtension } from "./ritualVisualV2AddressPaste";
import {
  ritualVisualV2AtomFallback,
  ritualVisualV2InlineFallback,
} from "./ritualVisualV2Fallback";
import {
  createRitualVisualV2FormattingExtension,
  type RitualVisualV2FormatState,
} from "./ritualVisualV2Formatting";
import { repairRitualVisualV2Json } from "./ritualVisualV2Identity";
import { parseVisualV2Json, stringifyVisualV2Json } from "./ritualVisualV2Json";
import {
  mergeVisualV2Marks,
  ritualV2Marks,
  ritualV2ParagraphBoundary,
  wrapVisualV2Marks,
} from "./ritualVisualV2Marks";
import { prepareRitualVisualV2Metadata } from "./ritualVisualV2Metadata";
import {
  createRitualVisualV2TransactionExtension,
  type RitualVisualV2TransactionOptions,
} from "./ritualVisualV2Transactions";
import {
  parseRitualSemanticV2Json,
  type RitualSemanticDocumentV2,
  semanticV2ToJrt,
} from "./semanticV2";
import {
  createRitualTiptapSyntax,
  type RitualVisualDocument,
} from "./tiptapRitualSyntax";

function checked(input: unknown): RitualSemanticDocumentV2 {
  // Normalization already returns the strict boundary's frozen authority.
  // Reuse its private brand instead of parsing the same model three times.
  try {
    semanticV2ToJrt(input as RitualSemanticDocumentV2);
    return input as RitualSemanticDocumentV2;
  } catch {}
  const document = parseRitualSemanticV2Json(stringifyVisualV2Json(input));
  if (!document) throw new TypeError("Invalid version-2 visual document");
  return document;
}

function mutable(input: RitualSemanticDocumentV2): RitualVisualDocument<2> {
  // Require the strict boundary's module-owned document, then give ProseMirror
  // its own mutable projection. It never owns the saved semantic authority.
  semanticV2ToJrt(input);
  return JSON.parse(stringifyVisualV2Json(input)) as RitualVisualDocument<2>;
}

/** Preliminary clipboard shape check; complete candidate validation owns context. */
function sourceOnlyShape(raw: string): boolean {
  try {
    const node: unknown = parseVisualV2Json(raw);
    if (!node || typeof node !== "object" || Array.isArray(node)) return false;
    const record = node as Record<string, unknown>;
    return (
      (record.kind === "element" || record.kind === "legacy") &&
      isRitualNodeId(record.id)
    );
  } catch {
    return false;
  }
}

const syntax = createRitualTiptapSyntax({
  version: 2,
  validate(input) {
    try {
      checked(input);
      return [];
    } catch {
      return ["Invalid version-2 visual document"];
    }
  },
  toReader: (input) => semanticV2ToJrt(checked(input)),
  extraInlineAtoms: ["person", "message"],
  extraBlockAtoms: ["declareParticipant"],
  // Tracked marks decode without fresh IDs. The pilot extension factory adds
  // metadata, clipboard and source-aware formatting; host activation is separate.
  ownMarks: true,
  extraExtensions: [...ritualV2Marks, ritualV2ParagraphBoundary],
  inlineMarks: wrapVisualV2Marks,
  mergeInline: mergeVisualV2Marks,
  paragraphBoundaryId(node) {
    if (!isRitualNodeId(node.attrs?.ritualBreakId))
      throw Error("Missing paragraph identity");
    return node.attrs.ritualBreakId;
  },
  inlineLabel(tag, attrs) {
    if (tag === "message") return "Message · edit variants in source";
    if (tag === "person")
      return `Participant · ${canonicalRole(String(attrs.role ?? ""))} · ${String(attrs.form ?? "")}`;
    return undefined;
  },
  blockLabel(tag, attrs) {
    return tag === "declareParticipant"
      ? `Participant defaults · ${canonicalRole(String(attrs.role ?? ""))}`
      : undefined;
  },
  inlineFallback: ritualVisualV2InlineFallback,
  atomFallback: ritualVisualV2AtomFallback,
  normalizeDocument(input) {
    const document = repairRitualVisualV2Json(
      stringifyVisualV2Json(input),
      () => {
        throw new TypeError(
          "Prepared metadata must not allocate during projection",
        );
      },
    );
    // The factory only reads a normalized document. The facade exposes its
    // real immutable type, so no mutable authority escapes this internal seam.
    return document as unknown as RitualVisualDocument<2> | null;
  },
  validateSourceOnly: sourceOnlyShape,
  parseJson: parseVisualV2Json,
  standaloneDocument(input, node) {
    return {
      ...input,
      nodes: [
        ...input.nodes.filter(
          (other) =>
            other !== node &&
            other.kind === "element" &&
            other.tag === "declareParticipant",
        ),
        node,
      ],
    };
  },
});

/** Codec inspection only: editor extensions stay private until transaction/history support lands. */
export const ritualVisualV2Schema = syntax.schema;

/** Distinct editor node/segment names also isolate ProseMirror clipboard context wrappers. */
export const ritualVisualV2Names = syntax.names;

/** Project a strict v2 authority into visual syntax without changing its participant model. */
export function semanticV2ToTiptap(
  input: RitualSemanticDocumentV2,
): JSONContent {
  const visual = syntax.visualRitualState(mutable(input));
  if (visual.issue) throw new Error(visual.issue);
  return visual.content;
}

/** Own and validate the entire prospective v2 tree, repairing copied IDs in every variant. */
export function semanticV2FromTiptap(
  input: JSONContent,
): RitualSemanticDocumentV2 {
  try {
    const prepared = prepareRitualVisualV2Metadata(input);
    if (!prepared) throw Error("Invalid editor metadata");
    const node = ritualVisualV2Schema.nodeFromJSON(prepared.content);
    node.check();
    return checked(syntax.semanticFromTiptap(node.toJSON()));
  } catch {
    // ProseMirror errors can quote content.toString(), including private prose.
    // Keep the public diagnostic fixed and never retain the original as cause.
    throw new TypeError(
      "Invalid version-2 visual change. Undo it or use source editing.",
    );
  }
}

/** Source-only fallback retains declarations needed to validate an individual top-level block. */
export function visualRitualStateV2(input: RitualSemanticDocumentV2) {
  return syntax.visualRitualState(mutable(input));
}

/** Validate actual prepared metadata without allocating or adopting a repaired copy. */
export function semanticV2FromPreparedTiptap(
  input: JSONContent,
): RitualSemanticDocumentV2 {
  try {
    const prepared = prepareRitualVisualV2Metadata(input, () => {
      throw Error("Unprepared metadata");
    });
    if (!prepared || prepared.changed) throw Error("Unprepared metadata");
    const node = ritualVisualV2Schema.nodeFromJSON(prepared.content);
    node.check();
    return checked(syntax.semanticFromTiptap(node.toJSON()));
  } catch {
    throw new TypeError(
      "Invalid prepared visual document. Undo it or use source editing.",
    );
  }
}

/** Options for isolated v2 editors. Host load/save/recovery gating is separate. */
export interface RitualVisualV2EditorOptions
  extends Omit<RitualVisualV2TransactionOptions, "decode"> {
  /** Translate a fixed reason key into a source-editing hint. */
  onFormatDeclined?(state: RitualVisualV2FormatState): void;
}
/**
 * Pilot extensions with owned metadata, clipboard and source-aware shortcuts.
 * Construct content only through semanticV2ToTiptap. Save must await flush and
 * recheck host actor/load/CAS. No production capability is enabled by this API.
 */
export function createRitualVisualV2EditorExtensions(
  options: RitualVisualV2EditorOptions = {},
) {
  return [
    ...syntax.ritualTiptapExtensions,
    createRitualVisualV2TransactionExtension({
      ...options,
      decode: semanticV2FromPreparedTiptap,
    }),
    createRitualVisualV2AddressesExtension(),
    createRitualVisualV2AddressPasteExtension(options.onIssue),
    createRitualVisualV2FormattingExtension(options.onFormatDeclined),
  ];
}
