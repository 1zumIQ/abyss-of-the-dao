import { describe, expect, it } from 'vitest';

import { prepareWorkshopCatalog } from './solver';
import { solverSemanticVectors } from './testing/semantic-vectors';

describe('shared resolver semantics: server', () => {
  it.each(solverSemanticVectors)('$name', ({ request, catalog, satisfiable }) => {
    const result = prepareWorkshopCatalog(catalog).resolve(request).response;
    expect(result.status).toBe(satisfiable ? 'resolved' : 'failed');
  });
});
