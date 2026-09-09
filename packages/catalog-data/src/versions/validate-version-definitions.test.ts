import { describe, expect, it } from 'vitest';
import { VERSION_DEFINITIONS } from '@daoyuan/catalog/versioning/cards';

import { versionDefinitionsSchema } from './validate-version-definitions';

function definitions() {
  return versionDefinitionsSchema.parse(VERSION_DEFINITIONS);
}

describe('game version authoring validation', () => {
  it('keeps Wiki selection, Manifest and optional runtime capabilities independent', () => {
    const input = definitions();
    input.cards.push({
      coreVersion: '5.4.3', catalogVersion: 'v54', formalName: '《道渊》v5.4.3', aliases: [],
      manifest: false, characterPools: false, opening: false,
    });
    expect(versionDefinitionsSchema.safeParse(input).success).toBe(true);
    expect(input.catalog.find(({ key }) => key === 'v54')?.coreVersion).toBe('5.4.2');
  });

  it.each([
    (input: ReturnType<typeof definitions>) => { input.cards.push(input.cards[0]!); },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.coreVersion = '../5.0.0'; },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.catalogVersion = 'v50'; },
    (input: ReturnType<typeof definitions>) => { input.cards[0]!.aliases.push(input.cards[1]!.formalName); },
    (input: ReturnType<typeof definitions>) => { input.cards.reverse(); },
    (input: ReturnType<typeof definitions>) => { input.catalog.reverse(); },
    (input: ReturnType<typeof definitions>) => { input.catalog[0]!.coreVersion = '5.4.2'; },
    (input: ReturnType<typeof definitions>) => { input.catalogPolicy.default = 'v99'; },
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
