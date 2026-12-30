import { createHash } from "node:crypto";
import { readRitualParticipantBindingSchema } from "../../src/doc/ritualParticipantBindings";
import { RitualParticipantMemory } from "../../src/doc/ritualParticipantMemory";
import { createEnglishParticipantSettings } from "../../src/doc/ritualParticipants";
import { readRitualReaderV2 } from "../../src/doc/ritualReaderV2";
import type { TempleContextControlsProps } from "../../src/doc/TempleContextControls";
import { ceremonyContextResponseScope } from "../../src/offline/ceremonyContextContract";
import { parseCeremonyContextResponse } from "../../src/offline/ceremonyContextTransport";
import { OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW } from "../../src/offline/lease";
import { parseTempleContextResponse } from "../../src/offline/templeContextTransport";
import {
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "../../src/temples/ceremonyPayload";

export const contextReadingId = (n: number) =>
  `019b085c-0000-7000-8000-${String(n).padStart(12, "0")}`;
const hash = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
const transport = { status: 200, sameOrigin: true, uncached: true };
export interface SyntheticCeremonyReadingOptions {
  fallback?: boolean;
  titleOnly?: boolean;
  title?: string;
  remaining?: number;
}
/** Real owned schemas, canonical publications and branded transport; no database, fetch or member records. */
export function participantContextReadingFixture(contentJson: string) {
  const parsedSchema = readRitualParticipantBindingSchema(contentJson);
  const profile = readRitualReaderV2(contentJson);
  if (!parsedSchema || !profile)
    throw Error("Invalid synthetic context reading");
  const schema = parsedSchema;
  const contentSha256 = hash(contentJson);
  let now = 1000,
    clockReads = 0,
    lease = 100;
  const memory = new RitualParticipantMemory(() => {
    clockReads++;
    return now;
  });
  const pin = {
    ownerId: contextReadingId(1),
    epoch: contextReadingId(2),
    ritualId: contextReadingId(3),
    bundleId: contextReadingId(4),
    manifestSha256: "b".repeat(64),
  };
  const binding = { contentSha256, schema };
  memory.adopt(pin, binding);
  const eventPin = {
    templeId: contextReadingId(5),
    ceremonyId: contextReadingId(6),
    revision: 1,
    ritualId: pin.ritualId,
    contentSha256,
    locale: "en" as const,
  };
  const eventSettings = createEnglishParticipantSettings({
    title: "Soror",
    preset: "she",
  });
  const templeSettings = createEnglishParticipantSettings({
    title: "Temple title",
    preset: "he",
  });
  const ownSettings = createEnglishParticipantSettings({
    title: "My own title",
    preset: "they",
  });
  let selected: { source: string; sha: string; remaining: number } | null =
    null;
  async function activateCeremony(
    options: SyntheticCeremonyReadingOptions = {},
  ) {
    const { title: _title, ...pronouns } = eventSettings;
    const payload = createCeremonyPayload(
      {
        version: 1,
        pin: eventPin,
        performanceInstantMs: 0,
        timeZone: "UTC",
        nonce: "e".repeat(64),
        roles: schema.roles.map((role) => ({
          role: role.role,
          needs: { title: role.title, grammar: role.grammar },
          binding:
            options.fallback || (!role.title && !role.grammar)
              ? { kind: "fallback" as const }
              : {
                  kind: "value" as const,
                  ...(role.title
                    ? { title: options.title ?? eventSettings.title }
                    : {}),
                  ...(role.grammar
                    ? { pronouns: options.titleOnly ? null : pronouns }
                    : {}),
                },
        })),
      },
      schema,
    );
    if (!payload) throw Error("Invalid synthetic canonical ceremony");
    const source = serializeCeremonyPayload(payload);
    selected = {
      source,
      sha: hash(source),
      remaining: options.remaining ?? 500,
    };
    memory.selectCeremony(eventPin, selected.sha);
    const pending = memory.beginCeremony(true);
    if (!pending) throw Error("Synthetic ceremony begin refused");
    const scope = ceremonyContextResponseScope(pending.request);
    const reply = await parseCeremonyContextResponse(
      pending.request,
      {
        ...scope,
        kind: "available",
        source,
        authorization: {
          version: 1,
          leaseId: contextReadingId(++lease),
          ownerId: pin.ownerId,
          pin: eventPin,
          payloadSha256: selected.sha,
          checkedAtMs: 100,
          respondedAtMs: 100 + WINDOW - selected.remaining,
          expiresAtMs: 100 + WINDOW,
        },
      },
      pending.binding,
      transport,
    );
    if (!reply) throw Error("Synthetic ceremony transport refused");
    memory.acceptCeremony(pending.request.requestId, reply);
  }
  async function withdrawCeremony() {
    if (!selected) throw Error("No synthetic ceremony selected");
    const pending = memory.beginCeremony(true);
    if (!pending) throw Error("Synthetic withdrawal begin refused");
    const scope = ceremonyContextResponseScope(pending.request);
    const reply = await parseCeremonyContextResponse(
      pending.request,
      {
        ...scope,
        kind: "withdrawn",
        tombstoneJson: JSON.stringify({
          version: 1,
          kind: "withdrawn",
          pin: eventPin,
          payloadSha256: selected.sha,
        }),
      },
      pending.binding,
      transport,
    );
    if (!reply) throw Error("Synthetic withdrawal transport refused");
    memory.acceptCeremony(pending.request.requestId, reply);
  }
  async function activateTemple(remaining = 500) {
    const pending = memory.beginContext(true);
    if (!pending) throw Error("Synthetic temple begin refused");
    const { title, ...pronouns } = templeSettings;
    const contextJson = JSON.stringify({
      version: 1,
      roles: schema.roles.map((role) => ({
        role: role.role,
        needs: { title: role.title, grammar: role.grammar },
        binding:
          !role.title && !role.grammar
            ? { kind: "none" }
            : {
                kind: "holder",
                ...(role.title ? { title } : {}),
                ...(role.grammar ? { pronouns } : {}),
              },
      })),
    });
    const reply = await parseTempleContextResponse(
      pending.request,
      {
        version: 1,
        requestId: pending.request.requestId,
        ownerId: pin.ownerId,
        templeId: eventPin.templeId,
        ritualId: pin.ritualId,
        locale: "en",
        contentSha256,
        kind: "available",
        contextJson,
        authorization: {
          version: 1,
          leaseId: contextReadingId(++lease),
          ownerId: pin.ownerId,
          templeId: eventPin.templeId,
          ritualId: pin.ritualId,
          locale: "en",
          contentSha256,
          contextIdentity: "c".repeat(64),
          withdrawalIdentity: "d".repeat(64),
          contextSha256: hash(contextJson),
          checkedAtMs: 100,
          respondedAtMs: 100 + WINDOW - remaining,
          expiresAtMs: 100 + WINDOW,
        },
      },
      pending.schema,
      transport,
    );
    if (!reply) throw Error("Synthetic temple transport refused");
    memory.acceptContext(pending.request.requestId, reply);
  }
  function templeControls(): TempleContextControlsProps {
    return {
      view: memory.contextView(),
      choices: null,
      actions: {
        check() {},
        choose() {},
        adopt: () => {
          memory.adoptContextCandidate();
        },
        detach: () => {
          memory.detachContext();
        },
        resetAll: () => memory.resetToDocumentDefaults(),
        reapply: () => memory.reapplySuspended(),
        discard: () => memory.discardSuspended(),
      },
    };
  }
  return {
    memory,
    contentJson,
    pin,
    binding,
    eventPin,
    eventSettings,
    templeSettings,
    ownSettings,
    activateCeremony,
    activateTemple,
    withdrawCeremony,
    templeControls,
    setNow(value: number) {
      now = value;
    },
    clockReads: () => clockReads,
    resetClockReads() {
      clockReads = 0;
    },
    reopen() {
      memory.adopt(pin, binding);
    },
  };
}
