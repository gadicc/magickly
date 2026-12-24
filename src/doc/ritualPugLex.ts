import lex from "pug-lexer";
import { readRitualCanonicalAttributes } from "./ritualPugCanonicalAttrs";
import { ritualPugSurface } from "./ritualPugSurface";

// Indentation can expand a saveable 1 MiB semantic tree by several MiB.
export const RITUAL_PUG_MAX_SOURCE_LENGTH = 8 * 1_048_576;
const maxTokens = 200_000;

/** Lexer-owned raw blocks retain original coordinates for source folding and literal whitespace. */
export interface RitualPugRawMessageBlock {
  readonly headerLine: number;
  readonly dotLine: number;
  readonly firstTextLine: number;
  readonly lastLine: number;
  readonly tokens: readonly lex.Token[];
}
const rawBlocks = new WeakMap<
  lex.Token[],
  readonly RitualPugRawMessageBlock[]
>();
/** Read metadata from the same bounded lexer run, never infer raw context from matching text. */
export function ritualPugRawMessageBlocks(
  tokens: lex.Token[],
): readonly RitualPugRawMessageBlock[] {
  return rawBlocks.get(tokens) ?? [];
}

/** Bound Pug's recursive inline lexer before it reaches the semantic validator. */
export function lexRitualPug(
  source: string,
  options: { rawMessages?: boolean } = {},
): lex.Token[] {
  if (source.length > RITUAL_PUG_MAX_SOURCE_LENGTH)
    throw new Error("Ritual source is too large");
  let nesting = 0;
  let textCalls = 0;
  const additionalTags = options.rawMessages
    ? new Set(["person", "message", "declareParticipant"])
    : new Set<string>();
  class BoundedLexer extends lex.Lexer {
    rawMessages: RitualPugRawMessageBlock[] = [];
    override attrs(...args: Parameters<lex.Lexer["attrs"]>) {
      // V1 and non-tag contexts retain the original lexer. Both V2 passes share
      // this override; only a fully recognized canonical prefix can change it.
      if (
        options.rawMessages &&
        this.input[0] === "(" &&
        ["tag", "class", "id"].includes(this.tokens.at(-1)?.type ?? "")
      ) {
        const canonical = readRitualCanonicalAttributes(
          this.input,
          Math.max(0, maxTokens - this.tokens.length - 2),
        );
        if (canonical) {
          const column = this.colno;
          const location = (from: number, to: number) => ({
            start: { line: this.lineno, column: column + from },
            filename: this.filename,
            end: { line: this.lineno, column: column + to },
          });
          // Emit the public token/state shapes; Pug's convenience methods are
          // private in its declarations. Differential tests pin every field.
          this.tokens.push({ type: "start-attributes", loc: location(0, 1) });
          for (const attribute of canonical.attributes) {
            this.tokens.push({
              type: "attribute",
              loc: location(attribute.from, attribute.to),
              name: attribute.name,
              val: attribute.value,
              mustEscape: true,
            });
          }
          this.tokens.push({
            type: "end-attributes",
            loc: location(canonical.end - 1, canonical.end),
          });
          this.colno += canonical.end;
          this.input = this.input.slice(canonical.end);
          return true;
        }
      }
      return super.attrs(...args);
    }
    override getTokens() {
      if (++nesting > 101)
        throw new Error("Ritual source is too deeply nested");
      try {
        return super.getTokens();
      } finally {
        nesting--;
      }
    }
    override addText(...args: Parameters<lex.Lexer["addText"]>) {
      // addText also recurses across sibling interpolations and escaped text.
      if (++textCalls > 512)
        throw new Error("Ritual source line is too complex");
      try {
        return super.addText(...args);
      } finally {
        textCalls--;
      }
    }
    override pipelessText(...args: Parameters<lex.Lexer["pipelessText"]>) {
      if (!options.rawMessages) return super.pipelessText(...args);
      let index = this.tokens.length - 2;
      const modifiers = new Set([
        "class",
        "id",
        "start-attributes",
        "attribute",
        "end-attributes",
      ]);
      while (index >= 0 && modifiers.has(this.tokens[index].type)) index--;
      const owner = this.tokens[index];
      const rawMessage =
        options.rawMessages &&
        this.tokens.at(-1)?.type === "dot" &&
        owner?.type === "tag" &&
        owner.val === "message";
      const previous = this.interpolationAllowed;
      const start = this.tokens.length;
      const dotLine = this.lineno;
      if (rawMessage) this.interpolationAllowed = false;
      try {
        return super.pipelessText(...args);
      } finally {
        if (rawMessage) {
          const body = this.tokens.slice(start);
          this.rawMessages.push({
            headerLine: owner.loc.start.line,
            dotLine,
            firstTextLine:
              body.find((token) => token.type === "text" && token.val.trim())
                ?.loc.start.line ?? dotLine + 1,
            lastLine: this.lineno,
            tokens: body,
          });
        }
        this.interpolationAllowed = previous;
      }
    }
  }
  const protectedLines = new Set<number>();
  const contextSurfaces = new Map<
    number,
    { indent: number; surface: ReturnType<typeof ritualPugSurface> }
  >();
  class ContextLexer extends BoundedLexer {
    override callLexerFunction(func: string, ...args: unknown[]) {
      // Pug owns literal/attribute contexts: their contents never reach advance.
      // Expand a task only when the lexer is at the start of an authored line.
      if (
        func === "advance" &&
        this.colno === (this.indentStack[0] ?? 0) + 1 &&
        this.input[0] !== "\n"
      ) {
        const end = this.input.indexOf("\n");
        const line = this.input.slice(0, end < 0 ? undefined : end);
        if (/^(?:[A-Za-z][A-Za-z0-9,-]*(?:#[A-Za-z0-9-]+)?:|\* )/.test(line)) {
          const surface = ritualPugSurface(line, undefined, additionalTags);
          contextSurfaces.set(this.lineno, { indent: this.colno - 1, surface });
          this.input = surface.source + (end < 0 ? "" : this.input.slice(end));
        }
      }
      return Reflect.apply(super.callLexerFunction, this, [func, ...args]);
    }
    override attrs(...args: Parameters<lex.Lexer["attrs"]>) {
      const start = this.lineno;
      const result = super.attrs(...args);
      for (let line = start + 1; line <= this.lineno; line++)
        protectedLines.add(line);
      return result;
    }
    override pipelessText(...args: Parameters<lex.Lexer["pipelessText"]>) {
      const start = this.lineno;
      const comment = this.tokens.at(-1)?.type === "comment";
      const result = super.pipelessText(...args);
      if (!comment)
        for (let line = start + 1; line <= this.lineno; line++)
          protectedLines.add(line);
      return result;
    }
  }
  let contextTokens: lex.Token[];
  const contextLexer = new ContextLexer(source);
  try {
    contextTokens = contextLexer.getTokens();
  } catch (error) {
    const record = contextSurfaces.get(error?.line);
    if (record && typeof error?.column === "number")
      error.column =
        record.indent +
        record.surface.location(1, error.column - record.indent).column;
    throw error;
  }
  if (contextTokens.length > maxTokens)
    throw new Error("Ritual source is too large");
  // Adjacent pipe-text lines have reader-significant newline semantics in Pug,
  // even across blank source lines. Keep those separators in Pug's context.
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let previous = -1;
  for (let n = 0; n < lines.length; n++) {
    if (!lines[n].trim()) continue;
    if (
      previous >= 0 &&
      /^ *\|(?: |$)/.test(lines[previous]) &&
      /^ *\|(?: |$)/.test(lines[n]) &&
      lines[previous].match(/^ */)![0].length ===
        lines[n].match(/^ */)![0].length
    )
      for (let gap = previous + 1; gap < n; gap++) protectedLines.add(gap + 1);
    previous = n;
  }
  const surface = ritualPugSurface(source, protectedLines, additionalTags);
  let tokens: lex.Token[];
  try {
    tokens = new BoundedLexer(surface.source).getTokens();
  } catch (error) {
    if (typeof error?.line === "number") {
      const mapped = surface.location(error.line, error.column ?? 1);
      error.line = mapped.line;
      if (typeof error?.column === "number") error.column = mapped.column;
    }
    throw error;
  }
  for (const token of tokens) {
    token.loc.start = surface.location(
      token.loc.start.line,
      token.loc.start.column,
    );
    token.loc.end = surface.location(token.loc.end.line, token.loc.end.column);
  }
  if (tokens.length > maxTokens) throw new Error("Ritual source is too large");
  rawBlocks.set(
    tokens,
    Object.freeze(
      contextLexer.rawMessages.map((block) =>
        Object.freeze({ ...block, tokens: Object.freeze([...block.tokens]) }),
      ),
    ),
  );
  return tokens;
}
