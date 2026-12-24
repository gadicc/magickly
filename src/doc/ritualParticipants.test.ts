import { describe, expect, it } from "vitest";
import {
  parseEnglishParticipantSettings,
  parseParticipantReference,
  participantPronounForms,
  participantReferenceParts,
  prepareParticipantLayers,
  resolveEnglishParticipant,
  createEnglishParticipantSettings as settings,
} from "./ritualParticipants";

const declared = settings({ title: "Frater", preset: "he" });
const they = settings({
  title: "Soror",
  preset: "they",
  reflexive: "themselves",
});
const she = settings({ title: "Soror", preset: "she" });
const address = {
  role: "stolistes",
  form: "address",
  label: "Stolistes",
  authoredTitle: "Frater",
  sourceLocale: "en",
} as const;
const text = (parts: ReturnType<typeof participantReferenceParts>) =>
  parts.map((part) => part.text).join("");

describe("participant language data", () => {
  it("owns reusable immutable layers and validates even an unused context", () => {
    const binding = { title: "Soror" };
    const layers = {
      local: { stolistes: binding },
      temple: { stolistes: she },
    };
    const prepared = prepareParticipantLayers(layers);
    binding.title = "Changed";
    layers.local.stolistes = { title: "Later" };
    expect(prepareParticipantLayers(prepared)).toBe(prepared);
    const resolved = resolveEnglishParticipant("stolistes", declared, prepared);
    expect(resolved.settings.title).toBe("Soror");
    expect(resolved.settings.subject).toBe("he");
    expect(Object.isFrozen(prepared)).toBe(true);
    expect(Object.isFrozen(prepared.local)).toBe(true);
    expect(Object.isFrozen(prepared.local!.stolistes)).toBe(true);
    expect(() =>
      prepareParticipantLayers({ local: { candidate: { subject: 3 } } }),
    ).toThrow();
    const vacancy = prepareParticipantLayers({
      local: { stolistes: undefined },
      temple: { stolistes: she },
    });
    expect(
      resolveEnglishParticipant("stolistes", declared, vacancy).settings,
    ).toEqual(declared);
  });

  it("makes honorific choice independent of pronoun preset and preserves reflexive choice", () => {
    expect(they).toMatchObject({
      title: "Soror",
      subject: "they",
      verbAgreement: "plural-verb",
      reflexive: "themselves",
    });
    expect(settings({ title: "Frater", preset: "she" }).subject).toBe("she");
    expect(() => settings({ title: "", preset: "they" })).toThrow(
      "Invalid participant settings",
    );
    expect(settings({ title: "Soror", preset: "they" }).reflexive).toBe(
      "themself",
    );
  });

  it("requires a complete, known author schema and valid single-line Unicode values", () => {
    expect(parseEnglishParticipantSettings(declared)).toEqual(declared);
    for (const malformed of [
      null,
      [],
      {},
      { ...declared, reflexive: undefined },
      { ...declared, title: " Soror" },
      { ...declared, subject: "" },
      { ...declared, subject: "she\nher" },
      { ...declared, subject: "\ud800" },
      { ...declared, subject: "s".repeat(257) },
      { ...declared, verbAgreement: "she" },
      { ...declared, memberId: "unrelated-profile-field" },
      JSON.parse('{"__proto__":{},"title":"Frater"}'),
    ])
      expect(parseEnglishParticipantSettings(malformed)).toBeNull();
    expect(() => settings({ title: " Soror", preset: "she" })).toThrow(
      "Invalid participant settings",
    );
    expect(() =>
      settings({ title: "Frater", preset: "constructor" as "he" }),
    ).toThrow("Unknown pronoun preset");
  });

  it("rejects accessors without executing them and returns owned immutable copies", () => {
    let reads = 0;
    const withGetter = {
      ...declared,
      get title() {
        reads++;
        return "Soror";
      },
    };
    expect(parseEnglishParticipantSettings(withGetter)).toBeNull();
    expect(reads).toBe(0);
    const raw = { ...declared },
      parsed = parseEnglishParticipantSettings(raw)!;
    raw.title = "Changed";
    expect(parsed.title).toBe("Frater");
    expect(Object.isFrozen(parsed)).toBe(true);
  });
});

describe("participant context precedence and fallback", () => {
  it("uses local, ceremony, ritual and temple in that fixed order", () => {
    const temple = settings({ title: "Temple", preset: "he" }),
      ritual = settings({ title: "Ritual", preset: "she" });
    const ceremony = settings({ title: "Ceremony", preset: "they" }),
      local = settings({ title: "Local", preset: "he" });
    const layers = {
      temple: { stolistes: temple },
      ritual: { stolistes: ritual },
      ceremony: { stolistes: ceremony },
      local: { stolistes: local },
    };
    expect(
      resolveEnglishParticipant("stolistes", declared, layers),
    ).toMatchObject({ settings: local, source: "local", issues: [] });
    expect(
      resolveEnglishParticipant("stolistes", declared, { ...layers, local: {} })
        .source,
    ).toBe("ceremony");
    expect(
      resolveEnglishParticipant("stolistes", declared, {
        temple: layers.temple,
        ritual: layers.ritual,
      }).source,
    ).toBe("ritual");
    expect(
      resolveEnglishParticipant("stolistes", declared, {
        temple: layers.temple,
      }).source,
    ).toBe("temple");
  });

  it("replaces a person wholly and never inherits the previous holder's title or grammar", () => {
    const result = resolveEnglishParticipant("stolistes", declared, {
      temple: { stolistes: she },
      ceremony: { stolistes: { title: "Substitute" } },
    });
    expect(result.settings).toEqual({ ...declared, title: "Substitute" });
    expect(result).toMatchObject({
      source: "ceremony",
      issues: ["pronoun-fallback"],
    });
  });

  it("does not let a missing title change valid pronouns", () => {
    const result = resolveEnglishParticipant("stolistes", declared, {
      local: { stolistes: { ...they, title: undefined } },
    });
    expect(result.settings).toEqual({ ...they, title: "Frater" });
    expect(result.issues).toEqual(["title-fallback"]);
  });

  it("does not discard a chosen title when any coupled form or agreement is missing", () => {
    for (const key of [...participantPronounForms, "verbAgreement"]) {
      const result = resolveEnglishParticipant("stolistes", declared, {
        ceremony: { stolistes: { ...they, [key]: undefined } },
      });
      expect(result.settings).toEqual({ ...declared, title: "Soror" });
      expect(result.issues).toEqual(["pronoun-fallback"]);
    }
  });

  it("falls back for unassigned overrides, rejects malformed ones and never inherits a lower holder", () => {
    expect(resolveEnglishParticipant("stolistes", declared)).toMatchObject({
      settings: declared,
      source: "document",
      issues: ["unassigned"],
    });
    expect(
      resolveEnglishParticipant("stolistes", declared, {
        temple: { stolistes: she },
        local: { stolistes: null },
      }),
    ).toMatchObject({
      settings: declared,
      source: "local",
      issues: ["unassigned"],
    });
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, {
        temple: { stolistes: she },
        local: { stolistes: { title: "Custom", unexpected: true } },
      }),
    ).toThrow("Invalid participant binding");
    expect(
      resolveEnglishParticipant("stolistes", declared, {
        local: { stolistes: undefined },
      }),
    ).toMatchObject({
      settings: declared,
      source: "local",
      issues: ["unassigned"],
    });
  });

  it("resolves each role separately, retaining existing role aliases without inherited property lookup", () => {
    const layers = { temple: { hierophant: she, candidate: they } };
    expect(
      resolveEnglishParticipant("hiero", declared, layers).settings.subject,
    ).toBe("she");
    expect(resolveEnglishParticipant("hiero", declared, layers).role).toBe(
      "hierophant",
    );
    expect(
      resolveEnglishParticipant("candidate", declared, layers).settings.subject,
    ).toBe("they");
    expect(
      resolveEnglishParticipant("constructor", declared, { local: {} })
        .settings,
    ).toEqual(declared);
    expect(
      resolveEnglishParticipant("constructor", declared, {
        local: { constructor: she },
      }),
    ).toMatchObject({ role: "constructor", settings: she, source: "local" });
    for (const [alias, key] of [
      ["pastHiero", "pastHierophant"],
      ["phylax", "sentinel"],
    ])
      expect(
        resolveEnglishParticipant(alias, declared, { temple: { [key]: she } }),
      ).toMatchObject({ role: key, settings: she });
  });

  it("does not accept an invalid document declaration or a non-data context layer", () => {
    expect(() =>
      resolveEnglishParticipant("stolistes", {} as typeof declared),
    ).toThrow("Invalid participant fallback declaration");
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, {
        local: Object.create({ stolistes: she }),
      }),
    ).toThrow("Invalid participant layer");
  });

  it("materializes copies without mutating input or keeping a live profile pointer", () => {
    const profile = { ...she },
      layers = { local: { stolistes: profile } };
    const before = JSON.stringify(layers),
      result = resolveEnglishParticipant("stolistes", declared, layers);
    expect(JSON.stringify(layers)).toBe(before);
    profile.title = "Changed";
    expect(result.settings.title).toBe("Soror");
    expect(Object.isFrozen(result.settings)).toBe(true);
    expect(Object.isFrozen(result.issues)).toBe(true);
  });

  it("validates every layer and the container before selecting any override", () => {
    const extra = {
      local: { stolistes: she },
      ceremonial: { stolistes: they },
    };
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, extra),
    ).toThrow("Invalid participant layers");
    const lower = {
      local: { stolistes: she },
      temple: new Map() as unknown as Record<string, unknown>,
    };
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, lower),
    ).toThrow("Invalid participant layer");
    for (const role of ["", "candidate.name", "__proto__"])
      expect(() => resolveEnglishParticipant(role, declared)).toThrow(
        "Invalid participant role",
      );
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, {
        local: JSON.parse('{"__proto__":{}}'),
      }),
    ).toThrow("Invalid participant role");
    expect(() =>
      resolveEnglishParticipant("hiero", declared, { local: { hiero: she } }),
    ).toThrow("Invalid participant role");
  });

  it("rejects accessors and structurally invalid bindings without reading them", () => {
    let reads = 0;
    const layers = {
      get local() {
        reads++;
        return { stolistes: she };
      },
    };
    const binding = {
      ...she,
      get subject() {
        reads++;
        return "she";
      },
    };
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, layers),
    ).toThrow("Invalid participant layers");
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, {
        local: { stolistes: binding },
      }),
    ).toThrow("Invalid participant binding");
    for (const bad of [
      false,
      "member",
      { ...she, titel: "Soror" },
      { ...she, subject: "\ud800" },
    ])
      expect(() =>
        resolveEnglishParticipant("stolistes", declared, {
          local: { stolistes: bad },
        }),
      ).toThrow("Invalid participant binding");
    expect(reads).toBe(0);
  });

  it("rejects all control and line-separator characters, preserving ordinary-space fallback", () => {
    for (const control of [
      "\u2028",
      "\u2029",
      "\u0085",
      "\v",
      "\f",
      "\t",
      "\0",
      "\u2069",
      "\u202E",
      "\u200B",
      "\u00AD",
      "\uFEFF",
    ]) {
      const bad = { ...she, subject: `she${control}her` };
      expect(parseEnglishParticipantSettings(bad)).toBeNull();
      expect(() =>
        resolveEnglishParticipant("stolistes", declared, {
          local: { stolistes: bad },
        }),
      ).toThrow("Invalid participant binding");
    }
    expect(
      resolveEnglishParticipant("stolistes", declared, {
        local: { stolistes: { ...they, title: " " } },
      }),
    ).toMatchObject({
      settings: { ...they, title: "Frater" },
      issues: ["title-fallback"],
    });
  });

  it("requires own settings fields even if Object.prototype contains a matching field", () => {
    let reads = 0;
    const before = Object.getOwnPropertyDescriptor(Object.prototype, "subject");
    const missing = Object.fromEntries(
      Object.entries(she).filter(([key]) => key !== "subject"),
    );
    try {
      Object.defineProperty(Object.prototype, "subject", {
        configurable: true,
        get() {
          reads++;
          return "inherited";
        },
      });
      expect(parseEnglishParticipantSettings(missing)).toBeNull();
      expect(
        resolveEnglishParticipant("stolistes", declared, {
          local: { stolistes: missing },
        }).settings,
      ).toEqual({ ...declared, title: "Soror" });
      expect(reads).toBe(0);
    } finally {
      if (before) Object.defineProperty(Object.prototype, "subject", before);
      else Reflect.deleteProperty(Object.prototype, "subject");
    }
  });

  it("rejects hidden own properties consistently with its JSON data contract", () => {
    const hiddenName = Object.defineProperty({}, "ceremonial", { value: {} });
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, hiddenName),
    ).toThrow("Invalid participant layers");
    const hiddenRole = Object.defineProperty({}, "stolistes", {
      value: "member",
    });
    expect(() =>
      resolveEnglishParticipant("stolistes", declared, { local: hiddenRole }),
    ).toThrow("Invalid participant layer");
    for (const [key, value] of [
      ["subject", "\ud800"],
      ["memberId", "hidden"],
    ]) {
      const hidden = Object.defineProperty({ ...she }, key, {
        value,
        enumerable: false,
      });
      expect(parseEnglishParticipantSettings(hidden)).toBeNull();
      expect(() =>
        resolveEnglishParticipant("stolistes", declared, {
          local: { stolistes: hidden },
        }),
      ).toThrow("Invalid participant binding");
    }
  });

  it("treats invisible-only forms and raw bidi controls as malformed rather than missing", () => {
    expect(parseEnglishParticipantSettings({ ...she, title: "☀️" })?.title).toBe(
      "☀️",
    );
    for (const value of [
      "\u2069",
      "\u202E",
      "\u200B",
      "\u00AD",
      "\uFEFF",
      "\u0301",
      "\u115f",
      "\u1160",
      "\u3164",
      "\uffa0",
      "\u2800",
    ]) {
      for (const field of ["title", "subject"]) {
        const invalid = { ...she, [field]: value };
        expect(parseEnglishParticipantSettings(invalid)).toBeNull();
        expect(() =>
          resolveEnglishParticipant("stolistes", declared, {
            local: { stolistes: invalid },
          }),
        ).toThrow("Invalid participant binding");
      }
    }
  });
});

describe("typed reference parts", () => {
  it("rejects forged reference data and participant objects at the rendering boundary", () => {
    const resolved = resolveEnglishParticipant("stolistes", declared);
    expect(() =>
      participantReferenceParts({ ...address, label: "\ud800\nX" }, resolved),
    ).toThrow("Invalid participant reference");
    expect(() =>
      participantReferenceParts(address, {
        role: "stolistes",
        settings: declared,
        source: "local",
        issues: [],
      }),
    ).toThrow("must come from the resolver");
    expect(() =>
      participantReferenceParts(address, JSON.parse(JSON.stringify(resolved))),
    ).toThrow("must come from the resolver");
  });
  it("validates exact reference shapes without conflating pronoun forms", () => {
    for (const form of [...participantPronounForms, "title"])
      expect(parseParticipantReference({ role: "candidate", form })?.form).toBe(
        form,
      );
    expect(parseParticipantReference(address)).toEqual(address);
    for (const malformed of [
      null,
      { role: "candidate.name", form: "subject" },
      { role: "candidate", form: "possessive" },
      { ...address, sourceLocale: "he" },
      { role: "candidate", form: "subject", label: "unrelated" },
      { ...address, label: "" },
      { ...address, capitalization: "auto" },
    ])
      expect(parseParticipantReference(malformed)).toBeNull();
  });

  it("emphasizes only the chosen honorific in an address and preserves source spelling metadata", () => {
    expect(() =>
      participantReferenceParts(
        address,
        resolveEnglishParticipant("candidate", declared),
      ),
    ).toThrow("role does not match");
    const before = JSON.stringify(address),
      result = resolveEnglishParticipant("stolistes", declared, {
        local: { stolistes: she },
      });
    const parts = participantReferenceParts(address, result);
    expect(parts).toEqual([
      { text: "Soror", variable: true },
      { text: " Stolistes", variable: false },
    ]);
    expect(JSON.stringify(address)).toBe(before);
    const noTitle = resolveEnglishParticipant("stolistes", declared, {
      local: { stolistes: { ...they, title: "" } },
    });
    expect(text(participantReferenceParts(address, noTitle))).toBe(
      "Frater Stolistes",
    );
  });

  it("keeps capitalization explicit and produces safe text, including astral letters", () => {
    const lower = settings({ title: "soror", preset: "she" }),
      result = resolveEnglishParticipant("stolistes", declared, {
        local: { stolistes: lower },
      });
    expect(
      text(
        participantReferenceParts(
          { ...address, capitalization: "sentence" },
          result,
        ),
      ),
    ).toBe("Soror Stolistes");
    expect(
      text(
        participantReferenceParts(
          { role: "stolistes", form: "subject" },
          result,
        ),
      ),
    ).toBe("she");
    expect(
      text(
        participantReferenceParts(
          { role: "stolistes", form: "subject", capitalization: "sentence" },
          result,
        ),
      ),
    ).toBe("She");
    const literal = settings({ title: "<script>", preset: "he" }),
      literalResult = resolveEnglishParticipant("stolistes", declared, {
        local: { stolistes: literal },
      });
    expect(
      participantReferenceParts(
        { role: "stolistes", form: "title" },
        literalResult,
      )[0].text,
    ).toBe("<script>");
    const astral = settings({ title: "𐐨", preset: "he" });
    expect(
      text(
        participantReferenceParts(
          { ...address, capitalization: "sentence" },
          resolveEnglishParticipant("stolistes", declared, {
            local: { stolistes: astral },
          }),
        ),
      ),
    ).toBe("𐐀 Stolistes");
  });
});
