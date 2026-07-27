import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const workerRoot = resolve(
  root,
  'apps/workshop/src/modules/local-preview/worker',
);

function source(file: string): string {
  return readFileSync(resolve(workerRoot, file), 'utf8');
}

function lineCount(value: string): number {
  const lines = value.split(/\r?\n/u);
  return lines.at(-1) === '' ? lines.length - 1 : lines.length;
}

describe('Workshop local-preview Worker structure', () => {
  it('keeps the facade and private resolver-intent reducer under explicit budgets', () => {
    const budgets = {
      'runtime.ts': 1_800,
      'runtime-action-checkpoint.ts': 175,
      'runtime-package-intents.ts': 200,
    } as const;

    for (const [file, budget] of Object.entries(budgets)) {
      expect(
        lineCount(source(file)),
        `${file} exceeded its ${budget}-line responsibility budget`,
      ).toBeLessThanOrEqual(budget);
    }
  });

  it('keeps intent mutation and stale-intent coalescing behind the Worker facade', () => {
    const facade = source('runtime.ts');
    const checkpoint = source('runtime-action-checkpoint.ts');
    const coordinator = source('runtime-package-intents.ts');
    const publicIndex = source('index.ts');

    expect(facade).toContain(
      "from './runtime-package-intents';",
    );
    expect(facade).toContain(
      "from './runtime-action-checkpoint';",
    );
    expect(facade).not.toContain('#desiredPackageIntents');
    expect(facade).not.toContain('#commitIntentMutation');
    expect(checkpoint).toContain(
      'createWorkshopPreviewWorkerActionCheckpoint',
    );
    expect(checkpoint).toContain(
      'restoreWorkshopPreviewWorkerCheckpointCollections',
    );
    expect(coordinator).toContain('desiredMatchesCurrent(packageId: string)');
    expect(coordinator).toContain(
      'export class WorkshopPreviewPackageIntentCoordinator',
    );
    expect(publicIndex).not.toContain('runtime-package-intents');
    expect(publicIndex).not.toContain('runtime-action-checkpoint');
  });
});
