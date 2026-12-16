import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { deriveRegisteredCardSourceOriginals } from '@daoyuan/card-data/source-originals';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from '@daoyuan/content/versioning/cards';
import { CARD_MANIFEST_SCHEMA_VERSION } from '@daoyuan/domain/card-manifest';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopPatchedEntryContentSchemaAt,
  workshopReplacementEntrySchema,
} from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import {
  evaluateWorkshopEntryPatch,
  mergeWorkshopEntryPatches,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  isWorkshopCharacterPoolSlotBody,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { projectTavernRegexToWorkshopDymodRegexV1 } from '@daoyuan/rules/tavern-projection';

import {
  WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS,
  buildWorkshopCharacterPoolDlcRelease,
  buildWorkshopCharacterPoolDlcReleases,
} from './index';

const { dlcPackageId, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
const REGEX_IDENTITY = workshopEntryIdentityPointers('regex');
const REGEX_PUBLISHED = workshopPatchedEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'regex', 'published');

async function exactCard(coreVersion: CardManifestCoreVersion) {
  const core = await loadPublishedCardCoreSnapshot(coreVersion);
  const source: unknown = JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8'));
  const originals = deriveRegisteredCardSourceOriginals(core, source);
  return { core, originals };
}

function originalContent(
  originals: ReturnType<typeof deriveRegisteredCardSourceOriginals>,
  entryId: string,
): WorkshopEntryPatchJson {
  const original = originals.original(entryId);
  if (original?.status !== 'available') throw new Error(`The original of ${entryId} is unavailable`);
  return original.content;
}

describe('the official character-pool DLC releases', () => {
  it('has one release per supported core version, and none for another core', () => {
    expect(buildWorkshopCharacterPoolDlcReleases().map(({ version }) => version))
      .toEqual([...WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS]);
    const withoutPools = CARD_MANIFEST_CORE_VERSIONS.filter((coreVersion) => (
      !(WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS as readonly string[]).includes(coreVersion)
    ));
    expect(withoutPools.length).toBeGreaterThan(0);
    for (const coreVersion of withoutPools) {
      expect(() => buildWorkshopCharacterPoolDlcRelease(coreVersion)).toThrow(RangeError);
    }
    expect(() => buildWorkshopCharacterPoolDlcRelease('9.9.9')).toThrow(RangeError);
  });
});

describe.each(WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS)('the character-pool DLC release %s', (coreVersion) => {
  const release = buildWorkshopCharacterPoolDlcRelease(coreVersion);

  it('requires exactly its core and replaces the eight character-pool Regex without additions', () => {
    expect(release).toMatchObject({
      packageId: dlcPackageId,
      version: coreVersion,
      contentVersion: 4,
      dependencies: { 'daoyuan.core': coreVersion },
      conflicts: {},
    });
    expect(Object.keys(release.dependencies)).toEqual(['daoyuan.core']);
    expect(release.entries).toHaveLength(8);
    expect(release.entries.map(({ target }) => target)).toEqual(
      members.map(({ sourceEntryId }) => ({ packageId: 'daoyuan.core', entryId: sourceEntryId })),
    );
    const replacementSchema = workshopReplacementEntrySchema('regex', 'released');
    for (const entry of release.entries) {
      expect(entry).toMatchObject({ type: 'regex', operation: 'replace' });
      expect(replacementSchema.parse(entry)).toEqual(entry);
    }
    expect(Object.isFrozen(release.entries[0]?.patch)).toBe(true);
  });

  it('targets built-in Regex of the exact card and changes only their find expression and replacement', async () => {
    const { core, originals } = await exactCard(coreVersion);
    const builtins = new Map(core.card.entries.map((entry) => [entry.entryId, entry] as const));

    for (const [slotIndex, entry] of release.entries.entries()) {
      expect(builtins.get(entry.target.entryId)).toMatchObject({ kind: 'regex', provenance: 'source-backed' });
      const original = originalContent(originals, entry.target.entryId);
      const evaluation = evaluateWorkshopEntryPatch({
        original,
        patch: entry.patch,
        identityPointers: REGEX_IDENTITY,
        contentSchema: REGEX_PUBLISHED,
      });
      if (!evaluation.ok) throw new Error(`Slot ${slotIndex} does not apply: ${JSON.stringify(evaluation.failure)}`);
      const body = evaluation.content as Record<string, unknown>;
      const { findRegex: _find, replaceString: _replace, ...kept } = body;
      const { findRegex: _originalFind, replaceString: _originalReplace, ...originalKept } = original as Record<string, unknown>;

      expect(kept).toEqual(originalKept);
      expect(body).toMatchObject({
        id: (original as Record<string, unknown>).id,
        scriptName: (original as Record<string, unknown>).scriptName,
        placement: (original as Record<string, unknown>).placement,
        disabled: (original as Record<string, unknown>).disabled,
      });
      expect(isWorkshopCharacterPoolSlotBody(
        coreVersion,
        slotIndex,
        body as Readonly<{ findRegex: string; replaceString: string }>,
      )).toBe(true);
    }
  });

  it('reproduces the reviewed Workshop Regex a published v1 manifest generated', async () => {
    const { core, originals } = await exactCard(coreVersion);
    // A core published as v1 still carries the build-generated Regex of
    // each slot; a later core has none to compare with.
    const { published } = core;
    const generatedBySource = new Map(published.schemaVersion === CARD_MANIFEST_SCHEMA_VERSION
      ? published.data.entries.flatMap((entry) => (
          entry.provenance === 'build-generated' ? [[entry.derivedFromEntryId, entry] as const] : []
        ))
      : []);

    expect(generatedBySource.size).toBe(published.schemaVersion === CARD_MANIFEST_SCHEMA_VERSION ? 8 : 0);
    for (const [slotIndex, entry] of release.entries.entries()) {
      const generated = generatedBySource.get(entry.target.entryId);
      if (generated === undefined) continue;
      expect(generated.entryId).toBe(members[slotIndex]?.generatedEntryId);
      const merged = mergeWorkshopEntryPatches({
        original: originalContent(originals, entry.target.entryId),
        declarations: [{
          packageId: release.packageId,
          version: release.version,
          entryId: `slot-${slotIndex}`,
          loadOrder: 1,
          patch: entry.patch,
        }],
        identityPointers: REGEX_IDENTITY,
        contentSchema: REGEX_PUBLISHED,
      });

      expect(merged.status).toBe('merged');
      expect(merged.status === 'merged' ? merged.content : null)
        .toEqual(projectTavernRegexToWorkshopDymodRegexV1(generated.tavernRegex));
    }
  });
});
