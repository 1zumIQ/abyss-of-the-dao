import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  REGISTRY_DISCOVERY_PATH_V1,
  registryIndexPathnameV1,
  registryOpeningDirectoryPathnameV1,
} from '@daoyuan/domain/registry/authority';
import { describe, expect, it } from 'vitest';

// Next reads the route tree and Cloudflare the public bucket cache rule as
// literals; each must locate the Registry objects that Domain's Registry
// contract names.
const appRoot = fileURLToPath(new URL('../..', import.meta.url));

describe('Registry object paths', () => {
  it('serves Registry discovery at its path', () => {
    expect(existsSync(`${appRoot}/src/app${REGISTRY_DISCOVERY_PATH_V1}/route.ts`)).toBe(true);
  });

  it('caches the hash-addressed Registry objects by origin policy', () => {
    const { expression } = JSON.parse(
      readFileSync(`${appRoot}/tooling/storage/public-bucket-cache-rule.json`, 'utf8'),
    ) as { expression: string };

    expect(expression).toContain(`strict wildcard "/${registryIndexPathnameV1('*')}"`);
    expect(expression).toContain(`strict wildcard "/${registryOpeningDirectoryPathnameV1('*')}"`);
  });
});
