import { MessageFormat } from "messageformat";
import { afterEach, describe, expect, it, vi } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import {
  createRitualMessage,
  parseRitualMessageJson,
  printRitualMessage,
  RITUAL_MESSAGE_LIMITS,
  ritualMessageParticipantRoles,
  ritualMessageParts,
} from "./ritualMessage";
import {
  createEnglishParticipantSettings,
  type ResolvedEnglishParticipant,
  resolveEnglishParticipant,
} from "./ritualParticipants";

afterEach(() => vi.restoreAllMocks());

const he = createEnglishParticipantSettings({ title: "Frater", preset: "he" });
const she = createEnglishParticipantSettings({ title: "Soror", preset: "she" });
const they = createEnglishParticipantSettings({
  title: "Soror",
  preset: "they",
});
const binding = {
  candidateVerb: { role: "candidate", locale: "en", feature: "verbAgreement" },
} as const;
const sentence = `.input {$candidateVerb :string}
.match $candidateVerb
singular-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}is{/variable} ready.}}
plural-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}are{/variable} ready.}}
* {{The candidate is ready.}}`;
const fallback = "This message's complete fallback.";
const text = (result: ReturnType<typeof ritualMessageParts>) =>
  result.parts.map((part) => part.text).join("");
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("structured ritual messages", () => {
  it("rejects duplicate stored message fields before interpreting them", () => {
    const source = JSON.stringify(golden.message);
    expect(parseRitualMessageJson(source)).not.toBeNull();
    expect(
      parseRitualMessageJson(
        source.replace('"locale":"en"', '"locale":"fr","locale":"en"'),
      ),
    ).toBeNull();
    expect(
      parseRitualMessageJson(
        source.replace('"fallback":', '"fallback":"Other","fallback":'),
      ),
    ).toBeNull();
  });

  it("loads the frozen 4.1.0 JSON authority and preserves its exact rendered parts", () => {
    const message = parseRitualMessageJson(JSON.stringify(golden.message))!;
    expect(message).toEqual(golden.message);
    for (const preset of ["he", "she", "they"] as const) {
      const settings = createEnglishParticipantSettings({
        title: preset === "he" ? "Frater" : "Soror",
        preset,
      });
      expect(
        ritualMessageParts(message, (role) =>
          resolveEnglishParticipant(role, settings),
        ),
      ).toEqual({ parts: golden.parts[preset] });
    }
  });
  it("allocates identities once and roundtrips standard JSON and canonical source", () => {
    const message = createRitualMessage(sentence, binding, fallback);
    const source = printRitualMessage(message);
    const ids = [...source.matchAll(/u:id=([A-Za-z0-9]{16})/g)].map(
      (m) => m[1],
    );
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(parseRitualMessageJson(JSON.stringify(message))).toEqual(message);
    expect(
      printRitualMessage(createRitualMessage(source, binding, fallback)),
    ).toBe(source);
    expect(ritualMessageParticipantRoles(message)).toEqual(["candidate"]);
    expect(Object.isFrozen(message.model)).toBe(true);
    expect(Object.isFrozen(message.bindings.candidateVerb)).toBe(true);
  });

  it.each([
    [he, "He is ready."],
    [she, "She is ready."],
    [they, "They are ready."],
    [{ ...they, verbAgreement: undefined }, "He is ready."],
    [{ ...they, title: undefined }, "They are ready."],
  ] as const)(
    "resolves one coupled language bundle for references and selectors: %j",
    (candidate, expected) => {
      const message = createRitualMessage(sentence, binding, fallback);
      const resolve = vi.fn((role: string) =>
        resolveEnglishParticipant(role, he, { local: { candidate } }),
      );
      const result = ritualMessageParts(message, resolve);
      expect(text(result)).toBe(expected);
      expect(result.diagnostic).toBeUndefined();
      expect(
        result.parts.filter((part) => part.variable).map((part) => part.text),
      ).toEqual(
        expected.startsWith("They")
          ? ["They", "are"]
          : [expected.split(" ")[0], "is"],
      );
      expect(resolve).toHaveBeenCalledExactlyOnceWith("candidate");
    },
  );

  it("resolves different roles and emphasizes only the chosen address title", () => {
    const message = createRitualMessage(
      "{#person role=stolistes form=address label=Stolistes authoredTitle=Frater sourceLocale=en /} asks {#person role=candidate form=object /}.",
      {},
      fallback,
    );
    const result = ritualMessageParts(message, (role) =>
      resolveEnglishParticipant(role, he, {
        local: { stolistes: she, candidate: they },
      }),
    );
    expect(text(result)).toBe("Soror Stolistes asks them.");
    expect(
      result.parts.filter((part) => part.variable).map((part) => part.text),
    ).toEqual(["Soror", "them"]);
    expect(ritualMessageParticipantRoles(message)).toEqual([
      "stolistes",
      "candidate",
    ]);
    expect(printRitualMessage(message)).toContain("authoredTitle=Frater");
  });

  it("retains each pronoun form, role aliases, safe text and explicit sentence casing", () => {
    const message = createRitualMessage(
      [
        "subject",
        "object",
        "possessiveDeterminer",
        "possessivePronoun",
        "reflexive",
        "title",
      ]
        .map((form) => `{#person role=hiero form=${form} /}`)
        .join(" / "),
      {},
      fallback,
    );
    const settings = createEnglishParticipantSettings({
      title: "<script>",
      preset: "they",
      reflexive: "themselves",
    });
    expect(ritualMessageParticipantRoles(message)).toEqual(["hierophant"]);
    expect(
      text(
        ritualMessageParts(message, (role) =>
          resolveEnglishParticipant(role, settings),
        ),
      ),
    ).toBe("they / them / their / theirs / themselves / <script>");
    const literal = createRitualMessage(
      "Literal \\{#person\\} and #NotAnIdentity0001.",
      {},
      fallback,
    );
    expect(
      text(
        ritualMessageParts(literal, () => {
          throw new Error("Should not resolve literal text");
        }),
      ),
    ).toContain("Literal {#person}");
  });

  it("rejects unsupported syntax, arbitrary paths/functions/attributes, dynamic options and incomplete selectors", () => {
    for (const source of [
      "{",
      "{$candidateVerb}",
      "{$member.profile}",
      "{1 :number}",
      "{#script /}",
      "{#person role=$candidateVerb form=subject /}",
      "{#person role=candidate form=subject extra=value /}",
      "{#person role=candidate form=subject @hidden /}",
      "{#variable}{#variable}nested{/variable}{/variable}",
      "{#variable}{#person role=candidate form=subject /}{/variable}",
      "{#variable}unclosed",
      "{#person role=candidate form=address /}",
      ".local $candidateVerb = {one :string}\n{{text}}",
      ".input {$candidateVerb :number}\n.match $candidateVerb\n* {{text}}",
      ".input {$candidateVerb :string}\n.match $candidateVerb\nsingular-verb {{text}}",
      ".input {$candidateVerb :string}\n.match $candidateVerb\nsinglar-verb {{typo}}\n* {{fallback}}",
      ".input {$candidateVerb :string}\n.match $candidateVerb\none {{wrong domain}}\n* {{fallback}}",
      "{#person role=candidate form=subject u:dir=ltr /}",
      "{#person role=candidate form=subject u:locale=en /}",
      "{#person role=candidate form=subject __proto__=x /}",
      "{#person role=candidate form=subject constructor=x /}",
      "{#variable __proto__=x}text{/variable}",
      "{#variable constructor=x}text{/variable}",
    ])
      expect(
        () =>
          createRitualMessage(
            source,
            source.includes("$candidateVerb") ? binding : {},
            fallback,
          ),
        source,
      ).toThrow();
  });

  it("rejects duplicate inline IDs even across variants and preserves quoted IDs", () => {
    const same =
      "{#person role=candidate form=subject u:id=AbCdEf0123456789 /}";
    expect(() =>
      createRitualMessage(`${same} ${same}`, {}, fallback),
    ).toThrow();
    expect(() =>
      createRitualMessage(
        `.input {$candidateVerb :string}\n.match $candidateVerb\nsingular-verb {{${same}}}\n* {{${same}}}`,
        binding,
        fallback,
      ),
    ).toThrow();
    const quoted = createRitualMessage(
      same.replace("u:id=Ab", "u:id=|Ab").replace("6789 /", "6789| /"),
      {},
      fallback,
    );
    expect(printRitualMessage(quoted)).toContain("AbCdEf0123456789");
  });

  it("does not silently discard extra fields or accept a forged deserialized authority", () => {
    const message = createRitualMessage(sentence, binding, fallback);
    for (const modify of [
      (v: ReturnType<typeof json>) => {
        v.extra = true;
      },
      (v: ReturnType<typeof json>) => {
        v.version = 2;
      },
      (v: ReturnType<typeof json>) => {
        v.locale = "fr";
      },
      (v: ReturnType<typeof json>) => {
        v.model.extra = true;
      },
      (v: ReturnType<typeof json>) => {
        v.model.declarations[0].value.arg.extra = true;
      },
      (v: ReturnType<typeof json>) => {
        v.bindings.candidateVerb.extra = true;
      },
      (v: ReturnType<typeof json>) => {
        v.bindings.candidateVerb.role = "candidate.profile";
      },
      (v: ReturnType<typeof json>) => {
        v.fallback = " ";
      },
    ]) {
      const modified = json(message);
      modify(modified);
      expect(parseRitualMessageJson(JSON.stringify(modified))).toBeNull();
    }
    expect(() => printRitualMessage(json(message))).toThrow();
    expect(() =>
      ritualMessageParts(json(message), () =>
        resolveEnglishParticipant("candidate", he),
      ),
    ).toThrow();
    const rehydrated = parseRitualMessageJson(JSON.stringify(message))!;
    expect(
      text(
        ritualMessageParts(rehydrated, (role) =>
          resolveEnglishParticipant(role, they),
        ),
      ),
    ).toBe("They are ready.");
  });

  it("validates input records without executing accessors", () => {
    const getter = vi.fn(() => binding.candidateVerb);
    const inputs = Object.defineProperty({}, "candidateVerb", {
      enumerable: true,
      get: getter,
    });
    expect(() => createRitualMessage(sentence, inputs, fallback)).toThrow();
    expect(getter).not.toHaveBeenCalled();
  });

  it("requires stored IDs and limits selectors, variants and markup", () => {
    const message = json(
      createRitualMessage(
        "{#person role=candidate form=subject /}",
        {},
        fallback,
      ),
    );
    delete message.model.pattern[0].options["u:id"];
    expect(parseRitualMessageJson(JSON.stringify(message))).toBeNull();
    const features = ["singular-verb", "plural-verb", "*"];
    const variants = Array.from(
      { length: 65 },
      (_, i) =>
        `${Array.from({ length: 4 }, (_, position) => features[Math.floor(i / 3 ** position) % 3]).join(" ")} {{text}}`,
    ).join("\n");
    const fourBindings = Object.fromEntries(
      Array.from({ length: 4 }, (_, i) => [`verb${i}`, binding.candidateVerb]),
    );
    expect(() =>
      createRitualMessage(
        `${Object.keys(fourBindings)
          .map((name) => `.input {$${name} :string}`)
          .join(
            "\n",
          )}\n.match $verb0 $verb1 $verb2 $verb3\n${variants}\n* * * * {{fallback}}`,
        fourBindings,
        fallback,
      ),
    ).toThrow();
    expect(() =>
      createRitualMessage(
        "{#variable}text{/variable}".repeat(257),
        {},
        fallback,
      ),
    ).toThrow();
    const inputs = Object.fromEntries(
      Array.from({ length: 5 }, (_, i) => [`verb${i}`, binding.candidateVerb]),
    );
    const names = Object.keys(inputs);
    const selectors = `${names.map((name) => `.input {$${name} :string}`).join("\n")}\n.match ${names.map((name) => `$${name}`).join(" ")}\n${names.map(() => "*").join(" ")} {{fallback}}`;
    expect(() => createRitualMessage(selectors, inputs, fallback)).toThrow();
  });

  it("enforces source, storage, fallback and JSON tree bounds", () => {
    expect(() =>
      createRitualMessage(
        "a".repeat(RITUAL_MESSAGE_LIMITS.sourceBytes + 1),
        {},
        fallback,
      ),
    ).toThrow();
    expect(() =>
      createRitualMessage(
        "text",
        {},
        "é".repeat(RITUAL_MESSAGE_LIMITS.fallbackBytes),
      ),
    ).toThrow();
    expect(
      parseRitualMessageJson(" ".repeat(RITUAL_MESSAGE_LIMITS.storedBytes + 1)),
    ).toBeNull();
    const message = json(createRitualMessage("text", {}, fallback));
    let deep: unknown = "leaf";
    for (let i = 0; i < 24; i++) deep = { nested: deep };
    message.model.extra = deep;
    expect(parseRitualMessageJson(JSON.stringify(message))).toBeNull();
    const many = json(createRitualMessage("text", {}, fallback));
    many.model.pattern = Array(4100).fill("");
    expect(parseRitualMessageJson(JSON.stringify(many))).toBeNull();
  });

  it("uses the entire message fallback for unresolved/mismatched/forged participant data", () => {
    const message = createRitualMessage(sentence, binding, fallback);
    for (const resolve of [
      () => {
        throw new Error("Unresolved declaration");
      },
      () => resolveEnglishParticipant("stolistes", she),
      () =>
        json(
          resolveEnglishParticipant("candidate", they),
        ) as ResolvedEnglishParticipant,
    ]) {
      expect(ritualMessageParts(message, resolve)).toEqual({
        parts: [{ text: fallback, variable: false }],
        diagnostic: "message-error",
      });
    }
  });

  it("never leaks partial runtime output or excessive formatted data", () => {
    const message = createRitualMessage("text", {}, fallback);
    const format = vi.spyOn(MessageFormat.prototype, "formatToParts");
    format.mockReturnValueOnce([
      { type: "text", value: "partial" },
      { type: "fallback", value: "unresolved" },
    ]);
    expect(
      text(
        ritualMessageParts(message, () => {
          throw new Error("unused");
        }),
      ),
    ).toBe(fallback);
    format.mockReturnValueOnce([
      {
        type: "text",
        value: "x".repeat(RITUAL_MESSAGE_LIMITS.outputBytes + 1),
      },
    ]);
    expect(
      ritualMessageParts(message, () => {
        throw new Error("unused");
      }).diagnostic,
    ).toBe("message-error");
    format.mockReturnValueOnce([{ type: "text", value: "\u200b" }]);
    expect(
      text(
        ritualMessageParts(message, () => {
          throw new Error("unused");
        }),
      ),
    ).toBe(fallback);
  });

  it("requires visible fallback, pattern and variable-span content", () => {
    for (const value of [
      "",
      " ",
      "\u200b",
      "\u2800",
      "\u3164",
      "\u0301",
      "\u202e",
    ])
      expect(() => createRitualMessage("text", {}, value)).toThrow();
    for (const source of [
      "",
      " ",
      "\u200b",
      "{#variable}{/variable}",
      "{#variable} \u2800{/variable}",
      ".input {$candidateVerb :string}\n.match $candidateVerb\n* {{}}",
    ])
      expect(() =>
        createRitualMessage(
          source,
          source.includes("$candidateVerb") ? binding : {},
          fallback,
        ),
      ).toThrow();
  });

  it("rejects invalid stored IDs and cross-variant duplicates", () => {
    const original = createRitualMessage(sentence, binding, fallback);
    for (const id of ["bad-id", "019947C5-ABCD-7000-8000-000000000001"]) {
      const value = json(original);
      value.model.variants[0].value[0].options["u:id"].value = id;
      expect(parseRitualMessageJson(JSON.stringify(value))).toBeNull();
    }
    const duplicated = json(original);
    duplicated.model.variants[1].value[0].options["u:id"] =
      duplicated.model.variants[0].value[0].options["u:id"];
    expect(parseRitualMessageJson(JSON.stringify(duplicated))).toBeNull();
  });

  it("supports the Next browser floor without String.prototype.isWellFormed", () => {
    vi.spyOn(String.prototype, "isWellFormed").mockImplementation(() => {
      throw new Error("Unavailable browser method");
    });
    const message = createRitualMessage(
      "{#person role=candidate form=subject /} 𐐨 🌍",
      {},
      fallback,
    );
    expect(
      text(
        ritualMessageParts(message, (role) =>
          resolveEnglishParticipant(role, they),
        ),
      ),
    ).toBe("they 𐐨 🌍");
    for (const value of [
      "\ud800",
      "\udc00",
      "a\ud800b",
      "\ud800\ud800",
      "\udc00\ud800",
    ])
      expect(() => createRitualMessage(value, {}, fallback)).toThrow();
  });
});
