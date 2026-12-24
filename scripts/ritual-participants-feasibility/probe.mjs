import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { history, undo } from "@tiptap/pm/history";
import { Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import JrtNode from "json-rich-text/lib/esm/blocks/node.js";
import { stringifyMessage } from "messageformat";
import lexPug from "pug-lexer";
import parsePug from "pug-parser";
import { parseRitualPug } from "../../src/doc/ritualPug.ts";
import { lexRitualPug } from "../../src/doc/ritualPugLex.ts";
import { validateRitualSemantic } from "../../src/doc/semantic.ts";
import { parseRitualPermissionResponse } from "../../src/offline/permissionContract.ts";
import { parseRitualBundleManifest } from "../../src/offline/ritualBundleManifest.ts";
import {
  addresses,
  candidateEnvelope,
  checkedMessage,
  identitySpans,
  presets,
  printAddresses,
  render,
  renderAddress,
  roundtrip,
  selectLanguageSet,
  sentence,
} from "./contract.mjs";

const checks = [];
async function check(name, fn) {
  await fn();
  checks.push(name);
}
const text = (result) =>
  (Array.isArray(result) ? result : result.parts)
    .map((part) => part.text)
    .join("");

await check(
  "legacy JRT silently drops an unregistered node: delivery negotiation is mandatory",
  () => {
    const node = JrtNode.getBlockNode({
      type: "person",
      role: "candidate",
      form: "subject",
      children: [],
    });
    assert.equal(node.constructor, JrtNode);
    assert.deepEqual(node.render(), []);
  },
);

await check(
  "v1 permission response rejects an unsupported output descriptor",
  () => {
    const id = "01990f50-0000-7000-8000-000000000001";
    const request = {
      version: 1,
      requestId: id,
      expectedActorId: id,
      ritualId: id,
    };
    const body = {
      version: 1,
      requestId: id,
      ownerId: id,
      ritualId: id,
      kind: "granted",
      grant: {
        version: 1,
        leaseId: id,
        ownerId: id,
        ritualId: id,
        checkedAtMs: 100,
        respondedAtMs: 200,
        expiresAtMs: 1000,
        sourceEdit: false,
      },
      editor: null,
      rendered: {
        kind: "available",
        descriptor: {
          descriptorSha256: "a".repeat(64),
          contentSha256: "b".repeat(64),
          outputFormat: "json-rich-text",
          outputFormatVersion: "1",
        },
      },
    };
    const transport = { status: 200, sameOrigin: true, uncached: true };
    assert.equal(
      parseRitualPermissionResponse(request, body, transport)?.kind,
      "granted",
    );
    body.rendered.descriptor.outputFormatVersion = "2";
    assert.equal(
      parseRitualPermissionResponse(request, body, transport)?.kind,
      "temporarily-unavailable",
    );
  },
);

await check(
  "prototype visual-editor transaction/JSON/Undo retain message and inline IDs",
  () => {
    const schema = new Schema({
      nodes: {
        doc: { content: "message*" },
        text: {},
        message: {
          atom: true,
          attrs: { id: {}, model: {}, bindings: {}, fallback: {} },
        },
      },
    });
    const model = checkedMessage(sentence);
    const doc = schema.node("doc", null, [
      schema.node("message", {
        id: "Message000000001",
        model,
        bindings: {
          candidateVerb: {
            role: "candidate",
            locale: "en",
            feature: "verbAgreement",
          },
        },
        fallback: "The candidate is ready.",
      }),
    ]);
    let state = EditorState.create({ schema, doc, plugins: [history()] });
    const before = JSON.parse(JSON.stringify(doc.toJSON()));
    const edited = structuredClone(model);
    edited.variants[0].value = edited.variants[0].value.map((part) =>
      typeof part === "string" ? part.replace("ready", "prepared") : part,
    );
    state = state.apply(
      state.tr.setNodeMarkup(0, undefined, {
        ...doc.firstChild.attrs,
        model: edited,
      }),
    );
    const restored = schema.nodeFromJSON(
      JSON.parse(JSON.stringify(state.doc.toJSON())),
    );
    assert.equal(restored.firstChild.attrs.id, "Message000000001");
    assert.equal(
      stringifyMessage(restored.firstChild.attrs.model).includes("prepared"),
      true,
    );
    assert.deepEqual(
      identitySpans(stringifyMessage(restored.firstChild.attrs.model)).map(
        (span) => span.id,
      ),
      identitySpans(sentence).map((span) => span.id),
    );
    assert(
      undo(state, (transaction) => {
        state = state.apply(transaction);
      }),
    );
    assert.deepEqual(JSON.parse(JSON.stringify(state.doc.toJSON())), before);
  },
);

await check(
  "address resolves only the title as variable without changing document bytes",
  () => {
    const address = addresses("Frater Stolistes", () => "Address000000001")[0];
    const before = JSON.stringify(address);
    const output = renderAddress(address, presets.she);
    assert.equal(text(output), "Soror Stolistes");
    assert.deepEqual(
      output.map((part) => part.variable),
      [true, false],
    );
    assert.equal(JSON.stringify(address), before);
    const message =
      "{#person role=stolistes form=address label=Stolistes authoredTitle=Frater sourceLocale=en u:id=Address000000001 /}";
    const envelope = {
      participants: { stolistes: presets.she },
      fallbacks: { stolistes: presets.he },
      bindings: {},
      fallback: "Frater Stolistes",
    };
    assert.equal(text(render(message, envelope)), "Soror Stolistes");
    assert.deepEqual(
      render(message, envelope).parts.map((part) => part.variable),
      [true, false],
    );
  },
);

await check("MF2 JSON/source/parts preserve exact markup identities", () => {
  const once = roundtrip(sentence),
    twice = roundtrip(once.source);
  assert.equal(once.json, twice.json);
  assert.deepEqual(
    identitySpans(sentence).map((span) => span.id),
    identitySpans(once.source).map((span) => span.id),
  );
  for (const span of identitySpans(sentence))
    assert.equal(sentence.slice(span.from, span.to), span.id);
  assert.equal(identitySpans("Literal u:id=AbCdEf0123456789").length, 0);
  const quoted =
    "{#person role=candidate form=subject u:id=|AbCdEf0123456789| /}";
  checkedMessage(quoted);
  const [span] = identitySpans(quoted);
  assert.equal(quoted.slice(span.from, span.to), span.id);
});

await check(
  "title gaps do not change pronouns, and pronoun gaps do not discard a chosen title",
  () => {
    for (const title of ["", "  "])
      assert.equal(
        text(
          render(
            "{#person role=candidate form=title u:id=AbCdEf0123456789 /} enters.",
            candidateEnvelope({ ...presets.she, title }),
          ),
        ),
        "Frater enters.",
      );
    assert.equal(
      text(
        render(
          sentence,
          candidateEnvelope({ ...presets.they, title: undefined }),
        ),
      ),
      "They are ready.",
    );
    const message =
      "{#person role=stolistes form=address label=Stolistes authoredTitle=Frater sourceLocale=en u:id=Address000000001 /}";
    assert.equal(
      text(
        render(message, {
          participants: { stolistes: { ...presets.she, reflexive: undefined } },
          fallbacks: { stolistes: presets.he },
          bindings: {},
          fallback: "Frater Stolistes",
        }),
      ),
      "Soror Stolistes",
    );
  },
);

await check("references and selector bindings resolve their own roles", () => {
  const message =
    "{#person role=hierophant form=subject capitalization=sentence u:id=AbCdEf0123456789 /} asks {#person role=candidate form=object u:id=BbCdEf0123456789 /}.";
  const envelope = {
    participants: { hierophant: presets.she, candidate: presets.they },
    fallbacks: { hierophant: presets.he, candidate: presets.he },
    bindings: {},
    fallback: "The officer asks the candidate.",
  };
  assert.equal(text(render(message, envelope)), "She asks them.");
  assert.equal(
    text(
      render(message, {
        ...envelope,
        participants: {
          ...envelope.participants,
          candidate: { ...presets.they, verbAgreement: undefined },
        },
      }),
    ),
    "She asks him.",
  );
  assert.equal(
    text(
      render(sentence.replaceAll("role=candidate", "role=hierophant"), {
        ...envelope,
        bindings: {
          candidateVerb: {
            role: "hierophant",
            locale: "en",
            feature: "verbAgreement",
          },
        },
      }),
    ),
    "She is ready.",
  );
});

await check(
  "each message honors its own error fallback and reports a diagnostic",
  () => {
    for (const ownFallback of [
      "A declaration fallback.",
      "An address fallback.",
    ]) {
      const result = render("{", {
        ...candidateEnvelope(presets.they),
        fallback: ownFallback,
      });
      assert.equal(text(result), ownFallback);
      assert.equal(result.diagnostic, "message-error");
    }
    assert.throws(
      () => render(sentence, candidateEnvelope(presets.they, {})),
      /Invalid fallback declaration/,
    );
  },
);

await check("he/she/they select coupled subject and correct verb", () => {
  for (const [key, expected] of Object.entries({
    he: "He is ready.",
    she: "She is ready.",
    they: "They are ready.",
  })) {
    const { parts } = render(sentence, candidateEnvelope(presets[key]));
    assert.equal(text(parts), expected);
    assert.deepEqual(
      parts.filter((part) => part.variable).map((part) => part.text),
      [expected.split(" ")[0], expected.split(" ")[1]],
    );
    assert.match(parts[0].id, /^Subject/);
  }
});

await check(
  "incomplete they/unknown context uses the complete declared fallback",
  () => {
    for (const candidate of [
      undefined,
      {},
      { ...presets.they, verbAgreement: undefined },
      { ...presets.they, possessivePronoun: undefined },
    ])
      assert.equal(
        text(render(sentence, candidateEnvelope(candidate))),
        "He is ready.",
      );
    assert.equal(
      text(render(sentence, candidateEnvelope(undefined, presets.they))),
      "They are ready.",
    );
    assert.throws(
      () => selectLanguageSet(presets.she, {}),
      /Invalid fallback declaration/,
    );
  },
);

await check(
  "all five pronoun forms and title remain independently configurable",
  () => {
    for (const [form, expected] of Object.entries(presets.she)) {
      if (form === "verbAgreement") continue;
      const msg = `{#person role=candidate form=${form} u:id=AbCdEf0123456789 /}`;
      assert.equal(text(render(msg, candidateEnvelope(presets.she))), expected);
    }
    const independent = {
      ...presets.they,
      title: "Soror",
      reflexive: "themselves",
    };
    assert.equal(
      text(
        render(
          "{#person role=candidate form=title u:id=AbCdEf0123456789 /}",
          candidateEnvelope(independent),
        ),
      ),
      "Soror",
    );
    assert.equal(
      text(
        render(
          "{#person role=candidate form=reflexive u:id=AbCdEf0123456789 /}",
          candidateEnvelope(independent),
        ),
      ),
      "themselves",
    );
  },
);

await check(
  "full-message fallback on syntax, validation, unknown function or runtime error",
  () => {
    for (const source of [
      "{",
      "{$secret}",
      "{$candidateVerb :unknown}",
      ".input {$candidateVerb :string}\n.match $candidateVerb\nx {{missing catch-all}}",
      "{#script u:id=AbCdEf0123456789 /}",
      "{#variable u:id=AbCdEf0123456789}unclosed",
    ])
      assert.equal(
        text(render(source, candidateEnvelope(presets.they))),
        "The candidate is ready.",
      );
    // This is a valid, bound string expression, but expression output is outside
    // this probe's parts subset: exercise the whole-message runtime catch too.
    assert.equal(
      text(
        render(
          "Before {$candidateVerb :string} after",
          candidateEnvelope(presets.they),
        ),
      ),
      "The candidate is ready.",
    );
  },
);

await check(
  "literal markup options only; reject duplicate IDs, paths and excess input",
  () => {
    for (const source of [
      sentence.replace("role=candidate", "role=$candidateVerb"),
      sentence.replace("Subject000000002", "Subject000000001"),
      sentence.replace("role=candidate", "role=constructor"),
      "{$candidateVerb.secret}",
      "x".repeat(65537),
    ])
      assert.throws(
        () => checkedMessage(source),
        /Dynamic markup option|Invalid identity|Invalid person reference|Undeclared binding|Message limit/,
      );
  },
);

await check(
  "Unicode, escaping, literal hashes and whitespace roundtrip",
  () => {
    for (const source of [
      "שלום — Καλημέρα — 🜁",
      "Escaped \\{braces\\} and \\\\ backslash",
      "Literal #[tag] and 0=0 and $\\{templeName\\}",
      "a\n\nb",
      "{#person role=candidate form=subject u:id=AbCdEf0123456789 /}",
    ]) {
      const once = roundtrip(source);
      assert.equal(roundtrip(once.source).json, once.json);
    }
  },
);

await check(
  "Pug dot blocks currently interpret MF2-adjacent interpolation",
  () => {
    const ast = parsePug(
      lexRitualPug("message.\n  Literal #{expression} and #[markup]\n"),
    );
    assert(ast.nodes[0].block.nodes.some((node) => node.type === "Code"));
    assert(ast.nodes[0].block.nodes.some((node) => node.type === "Tag"));
  },
);

await check(
  "JSON-attribute message envelope shields all payload syntax from Pug",
  () => {
    const payload =
      "Literal #{expression} and #[markup] plus ${templeName}\n\n0=0\n";
    const ast = parsePug(
      lexRitualPug(`message(payload=${JSON.stringify(payload)})/\n`),
    );
    assert.equal(JSON.parse(ast.nodes[0].attrs[0].val), payload);
    assert.equal(ast.nodes[0].block.nodes.length, 0);
  },
);

await check(
  "raw message lexer mode preserves payload and resets for ordinary Pug",
  () => {
    // Prototype of a v2-only lexer adapter, not a change to the installed v1 path.
    class RawMessageLexer extends lexPug.Lexer {
      pipelessText(...args) {
        let index = this.tokens.length - 2;
        const modifiers = new Set([
          "class",
          "id",
          "start-attributes",
          "attribute",
          "end-attributes",
        ]);
        while (index >= 0 && modifiers.has(this.tokens[index].type)) index--;
        const tag =
          this.tokens.at(-1)?.type === "dot" &&
          this.tokens[index]?.type === "tag"
            ? this.tokens[index]
            : undefined;
        const previous = this.interpolationAllowed;
        if (tag?.val === "message") this.interpolationAllowed = false;
        try {
          return super.pipelessText(...args);
        } finally {
          this.interpolationAllowed = previous;
        }
      }
    }
    const payload =
      "Literal #{expression} and #[markup] plus ${templeName}\n\n0=0";
    const source = `message.\n${payload
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n")}\nnote #{value}\n`;
    const ast = parsePug(new RawMessageLexer(source).getTokens());
    assert(ast.nodes[0].block.nodes.every((node) => node.type === "Text"));
    assert.equal(
      ast.nodes[0].block.nodes.map((node) => node.val).join(""),
      payload,
    );
    assert(ast.nodes[1].block.nodes.some((node) => node.type === "Code"));
    const multiline = parsePug(
      new RawMessageLexer(
        'message(\n  bindings={"candidateVerb":{"role":"candidate"}}\n).\n  #{literal} and #[literal]\nnote #{normal}\n',
      ).getTokens(),
    );
    assert(
      multiline.nodes[0].block.nodes.every((node) => node.type === "Text"),
    );
    assert.equal(
      multiline.nodes[0].block.nodes[0].val,
      "#{literal} and #[literal]",
    );
    assert(multiline.nodes[1].block.nodes.some((node) => node.type === "Code"));
    for (const head of [".note.", "#note."]) {
      const implicit = parsePug(
        new RawMessageLexer(
          `message(payload="x")/\n${head}\n  #{expr}\n`,
        ).getTokens(),
      );
      assert(
        implicit.nodes[1].block.nodes.some((node) => node.type === "Code"),
      );
    }
  },
);

await check(
  "fixed vocabulary, authored title/alias and canonical ID suffixes",
  () => {
    let next = 0;
    const allocate = () => `${++next}`.padStart(16, "0");
    const parsed = addresses(
      "Soror Kerux, then Frater Past Hierophant.",
      allocate,
    );
    const refs = parsed.filter((part) => typeof part !== "string");
    assert.deepEqual(
      refs.map((part) => [part.title, part.label, part.role]),
      [
        ["Soror", "Kerux", "keryx"],
        ["Frater", "Past Hierophant", "pastHierophant"],
      ],
    );
    assert.deepEqual(
      addresses(printAddresses(parsed), () => {
        throw new Error("Identity lost");
      }),
      parsed,
    );
  },
);

await check(
  "deleting an earlier repeated phrase preserves the survivor's exact identity",
  () => {
    let next = 0;
    const parsed = addresses("Frater Stolistes, Frater Stolistes.", () =>
      `${++next}`.padStart(16, "0"),
    );
    const refs = parsed.filter((part) => typeof part !== "string");
    const survivor = addresses(printAddresses([refs[1], "."]), () => {
      throw new Error("Identity lost");
    });
    assert.equal(survivor[0].id, refs[1].id);
    assert.notEqual(refs[0].id, refs[1].id);
  },
);

await check(
  "no fuzzy, plural, possessive, multiline, malformed-ID or unregistered shortcuts",
  () => {
    for (const value of [
      "Frater Stolisties",
      "Fratres Stolistes",
      "Frater Stolistes's",
      "Frater Stolistes’s robe",
      "Frater Stolistes\u0301",
      "\u0301Frater Stolistes",
      "Frater\nStolistes",
      "Frater  Stolistes",
      "frater Stolistes",
      "Frater Stolistes#bad",
      "Frater Unknown",
      "PrefixFrater Stolistes",
    ])
      assert.deepEqual(
        addresses(value, () => {
          throw new Error("Unexpected conversion");
        }),
        [value],
      );
  },
);

await check(
  "v1 semantic and source gates reject proposed v2 vocabulary",
  () => {
    const node = {
      kind: "element",
      id: "AbCdEf0123456789",
      tag: "person",
      attrs: { role: "candidate", form: "subject" },
      children: [],
    };
    assert(
      validateRitualSemantic({
        format: "magickli-ritual",
        version: 1,
        nodes: [node],
      }).length > 0,
    );
    assert.throws(
      () => parseRitualPug("//- magickli-ritual-pug 2\nnote Hello\n"),
      /expected \/\/- magickli-ritual-pug 1/,
    );
    for (const source of [
      'person(role="candidate", form="subject")/',
      'message(payload="Hello")/',
    ])
      assert.throws(
        () => parseRitualPug(`//- magickli-ritual-pug 1\n${source}\n`),
        /unsupported node|Unsupported/,
      );
  },
);

await check(
  "v1 bundle boundary rejects unknown output profile before reader use",
  async () => {
    const sha = (value) => createHash("sha256").update(value).digest("hex");
    const id = "01990f50-0000-7000-8000-000000000001";
    const renderedJson = JSON.stringify({ children: [] });
    const manifest = {
      version: 1,
      bundleId: id,
      ritualId: id,
      descriptor: {
        descriptorSha256: "a".repeat(64),
        contentSha256: sha(renderedJson),
        outputFormat: "json-rich-text",
        outputFormatVersion: "1",
      },
      title: "Synthetic probe",
      renderedJson,
      assets: [],
      occurrences: [],
    };
    const parse = async () => {
      const json = JSON.stringify(manifest);
      return parseRitualBundleManifest(json, {
        manifestSha256: sha(json),
        bundleId: id,
        ritualId: id,
        descriptor: { ...manifest.descriptor },
      });
    };
    assert(await parse());
    manifest.descriptor.outputFormatVersion = "2";
    assert.equal(await parse(), null);
  },
);

const pkg = JSON.parse(
  await readFile(
    new URL("./node_modules/messageformat/package.json", import.meta.url),
    "utf8",
  ),
);
console.log(
  JSON.stringify(
    {
      package: pkg.name,
      version: pkg.version,
      license: pkg.license,
      node: process.version,
      passed: checks.length,
      checks,
    },
    null,
    2,
  ),
);
