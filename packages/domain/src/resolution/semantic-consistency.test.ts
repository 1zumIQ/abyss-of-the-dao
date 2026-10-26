import { describe, expect, it } from 'vitest';

import { resolveWorkshopConfiguration } from './solver';
import { solverSemanticVectors } from './testing/semantic-vectors';

describe('shared resolver semantics: server', () => {
  it.each(solverSemanticVectors)('$name', ({ request, catalog, satisfiable }) => {
    const result = resolveWorkshopConfiguration(request, catalog);
    expect(result.status).toBe(satisfiable ? 'resolved' : 'failed');
  });
});
