import { describe, expect, it } from 'vitest';

import { matchesWorkshopTavernRegistryReleaseV1 } from './registry-release';
import { workshopTavernRegistryReleaseVectorsV1 } from './vectors';

describe('Registry release identity rule', () => {
  it.each(workshopTavernRegistryReleaseVectorsV1.map(
    (vector) => [vector.name, vector] as const,
  ))('%s', (_name, { input, expected }) => {
    expect(matchesWorkshopTavernRegistryReleaseV1(input.release, input.registryRelease))
      .toBe(expected);
  });
});
