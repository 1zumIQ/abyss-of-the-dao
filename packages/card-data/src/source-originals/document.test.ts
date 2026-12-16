import { readRegisteredCardSourceFile } from './files';
import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import {
  cardOriginalsDocumentPathname,
  decodeCardOriginalsDocument,
} from '@daoyuan/domain/card-manifest/originals';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';

import {
  buildRegisteredCardOriginalsDocument,
  deriveRegisteredCardSourceOriginals,
} from './index';

function readSource(coreVersion: string): unknown {
  return JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')) as unknown;
}

describe.each(['5.6.0', '5.2.0'] as const)('card originals document of core %s', (coreVersion) => {
  it('encodes every built-in original of the card in deterministic canonical bytes', async () => {
    const core = await loadPublishedCardCoreSnapshot(coreVersion);
    const source = readSource(coreVersion);
    const built = await buildRegisteredCardOriginalsDocument(coreVersion, source);
    const again = await buildRegisteredCardOriginalsDocument(coreVersion, readSource(coreVersion));

    expect(again.json).toBe(built.json);
    expect(built).toMatchObject({
      coreVersion,
      cardManifestHash: core.cardManifestHash,
      pathname: cardOriginalsDocumentPathname(core.cardManifestHash),
    });
    const document = decodeCardOriginalsDocument(built.json);
    expect(document.coreVersion).toBe(coreVersion);
    expect(document.cardManifestHash).toBe(core.cardManifestHash);
    expect(Object.keys(document.originals).sort())
      .toEqual(core.card.entries.map(({ entryId }) => entryId).sort());

    const derived = deriveRegisteredCardSourceOriginals(core, source);
    for (const entry of core.card.entries) {
      const original = derived.original(entry.entryId)!;
      expect(document.originals[entry.entryId]).toEqual(original.status === 'available'
        ? { status: 'available', kind: entry.kind, content: original.content }
        : { status: 'unavailable', kind: entry.kind, reason: original.reason });
    }
  });

  it('states the eight character-pool Regex exactly as the manifest does', async () => {
    const core = await loadPublishedCardCoreSnapshot(coreVersion);
    const document = decodeCardOriginalsDocument(
      (await buildRegisteredCardOriginalsDocument(coreVersion, readSource(coreVersion))).json,
    );

    for (const member of WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members) {
      const entry = core.card.entries.find(({ entryId }) => entryId === member.sourceEntryId);
      if (entry?.sourceBinding.sourceType !== 'regex' || !('tavernRegex' in entry) || entry.tavernRegex === undefined) {
        throw new Error(`Missing the stated pool Regex ${member.sourceEntryId}`);
      }
      expect(document.originals[member.sourceEntryId]).toEqual({
        status: 'available',
        kind: 'regex',
        content: projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: entry.tavernRegex }),
      });
    }
  });
});

describe('registered card source file', () => {
  it('reads the exact source.json of a core version', async () => {
    expect(await readRegisteredCardSourceFile('5.6.0')).toEqual(readSource('5.6.0'));
  });

  it('makes every original unavailable when the source cannot be read', async () => {
    const document = decodeCardOriginalsDocument((await buildRegisteredCardOriginalsDocument('5.6.0', null)).json);

    expect(new Set(Object.values(document.originals).map((original) => original.status))).toEqual(new Set(['unavailable']));
  });
});
