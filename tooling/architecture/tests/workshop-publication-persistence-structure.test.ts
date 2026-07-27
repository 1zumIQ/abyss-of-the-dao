import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const serverRoot = join(
  root,
  'apps/workshop/src/modules/publication/server',
);
const facadePath = join(serverRoot, 'drizzle-persistence.ts');
const privateRoot = join(serverRoot, 'drizzle-persistence');

const responsibilityModules = {
  'attempt-lifecycle.ts': [
    'readStatus',
    'prepareWorkflowDispatch',
    'registerManualRetry',
    'recordStartFailure',
    'recordWorkflowStarted',
    'claimAttempt',
    'renewLease',
  ],
  'object-planning.ts': [
    'readPlanning',
    'planObjects',
    'listUnverifiedAssetObjectIds',
    'listAssetTasks',
    'recordObjectWritten',
    'recordObjectVerified',
  ],
  'artifact-build.ts': [
    'readArtifactBuild',
    'freezeBuild',
  ],
  'release-finalization.ts': [
    'readFinalization',
    'lockCurrentEligibility',
    'lockFinalization',
    'materializeRelease',
    'completeFinalization',
    'finalize',
    'recordFailure',
  ],
  'shared.ts': [
    'readStatementTimestamp',
  ],
} as const;

const lineBudgets = {
  'drizzle-persistence.ts': 80,
  'attempt-lifecycle.ts': 600,
  'object-planning.ts': 760,
  'artifact-build.ts': 275,
  'release-finalization.ts': 1_400,
  'shared.ts': 325,
} as const;

function source(path: string): string {
  return readFileSync(path, 'utf8');
}

function lineCount(value: string): number {
  return value.trimEnd().split('\n').length;
}

describe('Workshop publication persistence structure', () => {
  it('keeps the public adapter as a query-free compatibility facade', () => {
    const facade = source(facadePath);

    expect(lineCount(facade)).toBeLessThanOrEqual(
      lineBudgets['drizzle-persistence.ts'],
    );
    expect(facade).not.toContain('drizzle-orm');
    expect(facade).not.toContain('@/platform/database/schema');
    expect(facade).not.toMatch(/\.(?:select|insert|update|delete)\(/u);
    expect(facade.match(/\bexport function\b/gu)).toHaveLength(1);

    for (const methods of Object.values(responsibilityModules)) {
      for (const method of methods) {
        expect(facade).toMatch(new RegExp(`^ {4}${method},$`, 'mu'));
      }
    }
  });

  it('keeps persistence operations in one explicit private responsibility module', () => {
    const privateFiles = readdirSync(privateRoot)
      .filter((file) => file.endsWith('.ts'))
      .sort();
    expect(privateFiles).toEqual(Object.keys(responsibilityModules).sort());

    const sources = new Map(privateFiles.map((file) => [
      file,
      source(join(privateRoot, file)),
    ]));
    for (const [expectedFile, methods] of Object.entries(
      responsibilityModules,
    )) {
      for (const method of methods) {
        const owners = privateFiles.filter((file) => (
          new RegExp(`\\bexport async function ${method}\\(`, 'u')
            .test(sources.get(file) ?? '')
        ));
        expect(owners, method).toEqual([expectedFile]);
      }
    }
  });

  it('retains reviewable size budgets with headroom in every responsibility', () => {
    for (const [file, budget] of Object.entries(lineBudgets)) {
      const path = file === 'drizzle-persistence.ts'
        ? facadePath
        : join(privateRoot, file);
      expect(lineCount(source(path)), file).toBeLessThanOrEqual(budget);
    }
  });
});
