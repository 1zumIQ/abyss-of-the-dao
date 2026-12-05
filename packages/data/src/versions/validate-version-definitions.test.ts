import { describe, expect, it } from 'vitest';
import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';

import { versionDefinitionsSchema } from './validate-version-definitions';
import { unregisteredVersions } from './testing/staged-definitions';

function definitions() {
  return versionDefinitionsSchema.parse(VERSION_DEFINITIONS);
}

describe('game version authoring validation', () => {
  it('keeps Wiki selection, Manifest and optional runtime capabilities independent', () => {
    const input = definitions();
    const { patch } = unregisteredVersions(input);
    const selected = input.catalog.find(({ key }) => key === patch.series)?.coreVersion;
    input.cards.push({
      coreVersion: patch.coreVersion, catalogVersion: patch.series, formalName: `《道渊》v${patch.coreVersion}`, aliases: [],
      manifest: false, characterPools: false, opening: false,
    });
    expect(versionDefinitionsSchema.safeParse(input).success).toBe(true);
    // Registering a card does not move its series' Wiki selection.
    expect(input.catalog.find(({ key }) => key === patch.series)?.coreVersion).toBe(selected);
  });

  it.each([
    (input: ReturnType<typeof definitions>) => { input.cards.push(input.cards[0]!); },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.coreVersion = '../5.0.0'; },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.catalogVersion = 'v50'; },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.aliases.push(input.cards[1]!.formalName); },
    (input: ReturnType<typeof definitions>) => { input.cards.reverse(); },
    (input: ReturnType<typeof definitions>) => { input.catalog.reverse(); },
    (input: ReturnType<typeof definitions>) => { input.catalog[0]!.coreVersion = '5.4.2'; },
    (input: ReturnType<typeof definitions>) => { input.catalogPolicy.default = unregisteredVersions(input).series.key; },
    (input: ReturnType<typeof definitions>) => { input.catalogPolicy.published.reverse(); },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.manifest = false; input.cards[0]!.opening = true; },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.characterPools = true; },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.manifest = { componentProfile: 'base', inheritsFrom: '5.4.2' }; },
  ])('rejects inconsistent or unsafe registration %#', (change) => {
    const input = definitions();
    change(input);
    expect(versionDefinitionsSchema.safeParse(input).success).toBe(false);
  });
});
