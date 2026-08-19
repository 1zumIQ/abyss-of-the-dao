import { describe, expect, it } from 'vitest';

import {
  findStaticClosureModule,
  type StaticChunk,
} from './static-chunk-closure';

describe('static chunk closure', () => {
  it('finds a matching module through static imports only', () => {
    const chunks = new Map<string, StaticChunk>([
      ['shared.js', {
        fileName: 'shared.js',
        imports: [],
        modules: { '/node_modules/@sentry/core.js': {} },
      }],
      ['observability.js', {
        fileName: 'observability.js',
        imports: [],
        modules: { '/src/observability/bootstrap.ts': {} },
      }],
    ]);
    const entry = {
      fileName: 'entry.js',
      imports: ['shared.js'],
      dynamicImports: ['observability.js'],
      modules: { '/src/instrumentation-client.ts': {} },
    };

    expect(findStaticClosureModule(
      entry,
      fileName => chunks.get(fileName),
      moduleId => moduleId.includes('@sentry'),
    )).toBe('/node_modules/@sentry/core.js');
    expect(findStaticClosureModule(
      entry,
      fileName => chunks.get(fileName),
      moduleId => moduleId.includes('observability'),
    )).toBeUndefined();
  });
});
