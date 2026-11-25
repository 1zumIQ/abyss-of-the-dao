import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ProvisionContext } from '@daoyuan/app-manifest/provisions';
import { catalogDataCardSourcePath, monorepoRoot } from '@daoyuan/data/paths';

import { cardVersions } from './card-versions';

const context: ProvisionContext = {
  workspaceRoot: path.join(monorepoRoot, 'tooling/data-operations'),
  repositoryRoot: monorepoRoot,
  environment: {},
  log: () => undefined,
  signal: new AbortController().signal,
};

describe('cardVersions.checkCompatibility', () => {
  it('uses a supplied card’s name to find reviewed target bindings', async () => {
    const { to, checks } = await cardVersions.checkCompatibility({
      from: '5.5.4',
      to: { cardPath: catalogDataCardSourcePath('5.5.5') },
    }, context);
    expect(to).toBe('5.5.5');
    expect(Object.fromEntries(checks.map(({ name, status }) => [name, status]))).toMatchObject({
      'source-coverage': 'passed',
      'inherited-identities': 'passed',
      'runtime-protocol': 'review',
    });
  });
});
