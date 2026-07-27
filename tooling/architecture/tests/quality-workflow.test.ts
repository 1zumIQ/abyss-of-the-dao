import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const qualityWorkflow = readFileSync(
  resolve(root, '.github/workflows/quality.yml'),
  'utf8',
);

const expectedActionReferences = [
  'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
  'pnpm/action-setup@0ebf47130e4866e96fce0953f49152a61190b271 # v6',
  'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6',
] as const;
const expectedRunCommands = [
  'pnpm install --frozen-lockfile',
  'pnpm check',
  'pnpm --filter @daoyuan/workshop db:check',
  'pnpm --filter @daoyuan/workshop db:verify-rebaseline',
  'pnpm --filter @daoyuan/workshop verify:resolver-wasm',
  'pnpm --filter @daoyuan/workshop exec playwright install --with-deps chromium',
  'pnpm --filter @daoyuan/workshop test:e2e:navigation',
  'pnpm build',
] as const;

describe('Quality workflow', () => {
  it('runs for pull requests and pushes to main and dev', () => {
    expect(qualityWorkflow).toContain(
      [
        'on:',
        '  pull_request:',
        '  push:',
        '    branches:',
        '      - main',
        '      - dev',
      ].join('\n'),
    );
  });

  it('has read-only repository access and no application environment inputs', () => {
    expect(qualityWorkflow).toContain('permissions:\n  contents: read\n');
    expect(qualityWorkflow).not.toMatch(/permissions:\s*write-all/u);
    expect(qualityWorkflow).not.toMatch(/^\s+\w[\w-]*:\s*write\s*$/mu);
    expect(qualityWorkflow).not.toMatch(/^\s*(?:env|environment):/mu);
    expect(qualityWorkflow).not.toMatch(/\b(?:secrets|vars)\./u);
  });

  it('uses pinned Actions and only deterministic local verification commands', () => {
    const actionReferences = [
      ...qualityWorkflow.matchAll(/^\s+uses:\s*(.+)$/gmu),
    ].map((match) => match[1] ?? '');
    expect(actionReferences).toEqual(expectedActionReferences);

    expect(qualityWorkflow).not.toMatch(/^\s+run:\s*[>|]\s*$/mu);
    const runCommands = [...qualityWorkflow.matchAll(/^\s+run:\s*(.+)$/gmu)]
      .map((match) => match[1] ?? '');
    expect(runCommands).toEqual(expectedRunCommands);
  });
});
