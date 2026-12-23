import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { expect, it } from 'vitest';

import { freezeWorkshopValidationCatalog } from './catalog';

it('freezes a catalog with the identity of its canonical envelope', () => {
  const catalog = freezeWorkshopValidationCatalog({
    cardManifests: [],
    packages: [{
      availability: 'unavailable',
      id: `mod:pub_v1_${'a'.repeat(32)}.alpha`,
      type: 'mod',
      reason: 'not_published',
      releases: [],
    }],
  });
  const identity = canonicalJsonIdentity(catalog.envelope);

  expect(catalog.catalogHash).toBe(identity.sha256);
  expect(catalog.canonicalBytes).toBe(Buffer.byteLength(identity.canonicalJson, 'utf8'));
  expect(Object.isFrozen(catalog)).toBe(true);
  expect(Object.isFrozen(catalog.envelope.data.packages)).toBe(true);
});
