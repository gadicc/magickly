import { describe, expect, it, vi } from "vitest";
import {
  compileFileReadFixture,
  FILE_READ_LOCATORS,
  FILE_READ_RITUAL,
  FILE_READ_URLS,
} from "../../tests/fixtures/ritual-file-reading";
import { createUuidV7 } from "../lib/ids";
import { inventoryRitualAssetJsonV2 } from "../offline/ritualAssetInventoryV2";
import type { RitualFileRecord } from "./repository";
import {
  createRitualFileAuthorizer,
  type RenderedRitualForFileAccess,
} from "./ritualFileAccess";
import { formatRitualFileLocator } from "./ritualFileLocator";

vi.mock("server-only", () => ({}));

const locator = {
  ritualId: createUuidV7(),
  attachmentId: createUuidV7(),
  fileId: createUuidV7(),
};
const record = {
  id: locator.fileId,
  ritualId: locator.ritualId,
  attachmentId: locator.attachmentId,
} as RitualFileRecord;
const rendered = (contentJson: string, canEdit = false) => ({
  ritual: { id: locator.ritualId, canEdit },
  contentJson,
  outputFormatVersion: "1" as const,
});
const image = (src: string) =>
  JSON.stringify({ children: [{ type: "img", src }] });

describe("private ritual file authorization", () => {
  it("rejects an editor snapshot for a different ritual", async () => {
    const selected = rendered(image(formatRitualFileLocator(locator)), true);
    selected.ritual.id = createUuidV7();
    await expect(
      createRitualFileAuthorizer({
        getSelectedForFileAccess: async () => selected,
      })(record, locator),
    ).resolves.toBe(false);
  });

  it.each(["3", undefined, 2, null, ""])(
    "rejects unknown or missing output version %s before editor and inventory access",
    async (outputFormatVersion) => {
      for (const canEdit of [true, false]) {
        const selected = {
          ...rendered(image(formatRitualFileLocator(locator)), canEdit),
          outputFormatVersion,
        } as unknown as RenderedRitualForFileAccess;
        await expect(
          createRitualFileAuthorizer({
            getSelectedForFileAccess: async () => selected,
          })(record, locator),
        ).resolves.toBe(false);
      }
    },
  );

  it("authorizes exactly the compiled image locators, matching the offline inventory", async () => {
    const { compiled } = compileFileReadFixture();
    const selected: RenderedRitualForFileAccess = {
      ritual: { id: FILE_READ_RITUAL, canEdit: false },
      contentJson: compiled.contentJson,
      outputFormatVersion: "2",
    };
    const authorize = createRitualFileAuthorizer({
      getSelectedForFileAccess: async () => selected,
    });
    const allowed: string[] = [];
    for (const locator of FILE_READ_LOCATORS) {
      const record = {
        id: locator.fileId,
        ritualId: locator.ritualId,
        attachmentId: locator.attachmentId,
      } as RitualFileRecord;
      if (await authorize(record, locator))
        allowed.push(formatRitualFileLocator(locator));
    }
    // Authored images 1 and 2 grant access; locator 3 is literal prose only.
    expect(allowed).toEqual([FILE_READ_URLS[0], FILE_READ_URLS[1]]);
    const inventory = inventoryRitualAssetJsonV2(compiled.contentJson, {
      staticPaths: [],
      knownAppOrigins: [],
    });
    expect(inventory.enumerationComplete).toBe(true);
    expect(
      inventory.occurrences.map((entry) => entry.networkReference),
    ).toEqual(allowed);
    selected.ritual.canEdit = true;
    const decoy = FILE_READ_LOCATORS[2];
    await expect(
      authorize(
        {
          id: decoy.fileId,
          ritualId: decoy.ritualId,
          attachmentId: decoy.attachmentId,
        } as RitualFileRecord,
        decoy,
      ),
    ).resolves.toBe(true);
  });

  it("requires the exact locator in the current selected rendered tree", async () => {
    const source = formatRitualFileLocator(locator);
    const getSelectedForFileAccess = vi.fn(async () =>
      rendered(image(`${source}#crop`)),
    );
    await expect(
      createRitualFileAuthorizer({ getSelectedForFileAccess })(record, locator),
    ).resolves.toBe(true);
    expect(getSelectedForFileAccess).toHaveBeenCalledWith(locator.ritualId);
  });

  it("lets a current editor preview a finalized attachment before saving its locator", async () => {
    const getSelectedForFileAccess = vi.fn(async () =>
      rendered(image("/other.png"), true),
    );
    await expect(
      createRitualFileAuthorizer({ getSelectedForFileAccess })(record, locator),
    ).resolves.toBe(true);
  });

  it("denies pre-save access after editor revocation and to ordinary readers", async () => {
    for (const current of [null, rendered(image("/other.png"), false)])
      await expect(
        createRitualFileAuthorizer({
          getSelectedForFileAccess: async () => current,
        })(record, locator),
      ).resolves.toBe(false);
  });

  it("denies a link, file, or ritual mismatch before reading selected content", async () => {
    const getSelectedForFileAccess = vi.fn(async () =>
      rendered(image("unused")),
    );
    const authorize = createRitualFileAuthorizer({ getSelectedForFileAccess });
    for (const changed of [
      { ...locator, ritualId: createUuidV7() },
      { ...locator, attachmentId: createUuidV7() },
      { ...locator, fileId: createUuidV7() },
    ])
      await expect(authorize(record, changed)).resolves.toBe(false);
    expect(getSelectedForFileAccess).not.toHaveBeenCalled();
  });

  it("denies missing policy access, removed occurrences and malformed selected trees", async () => {
    const source = formatRitualFileLocator(locator);
    for (const current of [
      null,
      rendered(image("/other.png")),
      rendered(
        JSON.stringify({
          children: [{ type: "img", src: source, srcSet: "unsafe" }],
        }),
      ),
    ])
      await expect(
        createRitualFileAuthorizer({
          getSelectedForFileAccess: async () => current,
        })(record, locator),
      ).resolves.toBe(false);
  });
});
