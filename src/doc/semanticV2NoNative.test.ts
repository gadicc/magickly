import { describe, expect, it, vi } from "vitest";
import golden from "./fixtures/semanticV2BrowserFloor.json";

// This file imports no production module before removing the native API. That
// also detects a dependency which captures it at module initialization time.
describe("V2 operations without native Unicode methods", () => {
  it.each(["absent", "throwing"])(
    "owns Unicode validation with native %s",
    async (mode) => {
      const original = Object.getOwnPropertyDescriptor(
        String.prototype,
        "isWellFormed",
      )!;
      let nativeCalls = 0;
      try {
        if (mode === "absent")
          Reflect.deleteProperty(String.prototype, "isWellFormed");
        else
          Object.defineProperty(String.prototype, "isWellFormed", {
            configurable: true,
            writable: true,
            value() {
              nativeCalls++;
              throw new Error("Native Unicode trap");
            },
          });
        vi.resetModules();
        const [semantic, pug, editor, source, print, visual, reader, compiler] =
          await Promise.all([
            import("./semanticV2"),
            import("./ritualPugV2"),
            import("./ritualEditorFormat"),
            import("./ritualSourceV2Work"),
            import("./ritualPrintV2Work"),
            import("./tiptapRitualV2"),
            import("./ritualReaderV2"),
            import("./semanticV2Compile"),
          ]);
        for (const item of golden.cases) {
          const document = semantic.parseRitualSemanticV2Json(item.source);
          expect(document, item.name).not.toBeNull();
          expect(document).toEqual(JSON.parse(item.source));
          expect(semantic.semanticV2ToJrt(document!)).toEqual(
            JSON.parse(item.compiled.contentJson),
          );
          const compiled = compiler.compileSemanticV2Source(item.source)!;
          const { compilerVersion: oldIdentity, ...oldOutput } = item.compiled;
          const { compilerVersion: newIdentity, ...newOutput } = compiled;
          expect(newOutput).toEqual(oldOutput);
          expect(newIdentity).not.toBe(oldIdentity);
          expect(reader.readRitualReaderV2(compiled.contentJson)).toEqual(
            JSON.parse(compiled.contentJson),
          );
          expect(editor.readRitualEditorDocument(item.source, 2)).toEqual(
            document,
          );

          const printed = pug.printRitualPugV2(document!);
          expect(pug.parseRitualPugV2(printed)).toEqual(document);
          expect(
            editor.printRitualEditorSource(
              editor.readRitualEditorDocument(item.source, 2)!,
              "pug-v2",
            ),
          ).toBe(printed);
          const parsedWork = source.processRitualSourceV2Work({
            id: 71,
            source: printed,
            identities: [],
          });
          expect(parsedWork.ok, item.name).toBe(true);
          if (!parsedWork.ok) throw new Error("Expected source work");
          expect(parsedWork.id).toBe(71);
          expect(parsedWork.projection.baseSource).toBe(printed);
          expect(parsedWork.projection.source).toBe(printed);
          expect(JSON.parse(parsedWork.projection.documentJson)).toEqual(
            document,
          );
          expect(
            print.processRitualPrintV2Work({
              id: 72,
              documentJson: item.source,
            }),
          ).toEqual({
            id: 72,
            ok: true,
            documentJson: item.source,
            source: printed,
          });
          expect(
            visual.semanticV2FromTiptap(visual.semanticV2ToTiptap(document!)),
          ).toEqual(document);
        }
        const malformed = JSON.stringify({
          format: "magickli-ritual",
          version: 2,
          nodes: [{ kind: "text", text: "\ud800" }],
        });
        expect(semantic.parseRitualSemanticV2Json(malformed)).toBeNull();
        expect(compiler.compileSemanticV2Source(malformed)).toBeNull();
        expect(
          print.processRitualPrintV2Work({ id: 73, documentJson: malformed }),
        ).toEqual({ id: 73, ok: false, code: "invalid-document" });
        expect(nativeCalls).toBe(0);

        // The frozen legacy branch is a discriminating control, not a claim that
        // this patch also repairs V1 editors on old browsers.
        const legacy = await import("./semantic");
        expect(() =>
          legacy.validateRitualSemantic({
            format: "magickli-ritual",
            version: 1,
            nodes: [{ kind: "text", text: "Synthetic legacy control." }],
          }),
        ).toThrow();
        expect(nativeCalls).toBe(mode === "throwing" ? 1 : 0);
      } finally {
        Object.defineProperty(String.prototype, "isWellFormed", original);
        vi.resetModules();
      }
    },
  );
});
