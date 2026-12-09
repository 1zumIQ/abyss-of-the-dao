import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CapabilityContext } from '../../kernel/operation';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import { acceptanceDirectory, readAcceptance, updateAcceptance, type AcceptanceRecord } from './store';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daoyuan-acceptance-store-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const firstRecord = (): AcceptanceRecord => ({
  version: 1,
  id: 'suite',
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
  candidate: { commit: 'c0ffee1' },
  target: 'preview',
  suites: ['creator-publication'],
  identities: {},
  drift: [],
  checks: {},
  resources: [],
});

describe('updateAcceptance', () => {
  it('records the change and releases its lock when the operation deadline has passed', async () => {
    const environment = { DAOYUAN_ACCEPTANCE_DIR: join(root, 'acceptance') };
    // An operation's context after its deadline: the record write still runs in the grace period.
    const test = await createTestCapabilityContext({}, { environment });
    const context: CapabilityContext = { ...test.context, signal: AbortSignal.abort(new Error('Operation deadline exceeded')) };

    await updateAcceptance(root, environment, 'suite', (current) => current ?? firstRecord(), context);

    expect({
      record: await readAcceptance(root, environment, 'suite'),
      lockLeft: existsSync(join(acceptanceDirectory(root, environment, 'suite'), 'record.lock')),
    }).toMatchObject({ record: { id: 'suite', candidate: { commit: 'c0ffee1' } }, lockLeft: false });
  });
});
