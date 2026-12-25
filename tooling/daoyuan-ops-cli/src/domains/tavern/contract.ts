import { switchFlag } from '@daoyuan/cli/operation';
import * as z from 'zod';

import { defineOperationContract, inProvision } from '../../kernel/operation';
import { acceptanceIdSchema } from '../acceptance/store';

/**
 * Disposable loopback Tavern fixtures for native acceptance. Each command
 * acts on one explicitly named `fixture.json`; contracts only, so `--help`
 * loads no fixture code.
 */
const fixture = z.string().min(1).describe('The fixture.json to act on (relative to the repository root or absolute)');
const port = z.string().regex(/^\d{4,5}$/u).describe('Loopback port of the fixture Tavern');
const readyTimeout = z.string().regex(/^\d{1,4}$/u).default('600').describe('Seconds to wait until the host serves the fixture identity');

export const tavernFixtureCreateContract = defineOperationContract({
  id: 'tavern.fixture.create',
  summary: 'Prepare a new disposable Tavern fixture (new identity and data root) on a loopback port and start its host',
  input: z.strictObject({
    port: port.default('18765'),
    dependencies: z.string().min(1).describe('node_modules installed from the pinned SillyTavern lockfile'),
    scenario: z.string().min(1).default('packages/character-creator/e2e/scenario.json').describe('Opening scenario JSON'),
    tavernSource: z.string().min(1).optional().describe('SillyTavern source (default third-party/SillyTavern)'),
    helperSource: z.string().min(1).optional().describe('JS-Slash-Runner outputs (default third-party/JS-Slash-Runner)'),
    readyTimeout,
    acceptance: acceptanceIdSchema.optional().describe('Record the new fixture as a disposable resource of this acceptance'),
  }),
  mutating: false,
  runsIn: inProvision('tavernFixture'),
  timeoutMs: 20 * 60_000,
});

export const tavernFixtureStartContract = defineOperationContract({
  id: 'tavern.fixture.start',
  summary: 'Start an existing Tavern fixture over its retained data, refusing an occupied port or a different identity',
  input: z.strictObject({ fixture, readyTimeout }),
  mutating: false,
  runsIn: inProvision('tavernFixture'),
  timeoutMs: 20 * 60_000,
});

export const tavernFixtureStatusContract = defineOperationContract({
  id: 'tavern.fixture.status',
  summary: 'Report a Tavern fixture: instance, URL, data root, host, readiness and pinned Tavern/Helper versions',
  input: z.strictObject({
    fixture,
    expectInstance: z.uuid().optional().describe('Fail unless the fixture and its served host have this instance ID'),
  }),
  mutating: false,
  runsIn: inProvision('tavernFixture'),
  timeoutMs: 60_000,
});

export const tavernFixtureStopContract = defineOperationContract({
  id: 'tavern.fixture.stop',
  summary: 'Stop only the named fixture host, keeping its data for a later start',
  input: z.strictObject({ fixture }),
  mutating: false,
  runsIn: inProvision('tavernFixture'),
  timeoutMs: 120_000,
});

export const tavernFixtureCleanContract = defineOperationContract({
  id: 'tavern.fixture.clean',
  summary: 'Report the fixture root to remove; with --apply, stop the named fixture and delete its temporary root',
  input: z.strictObject({
    fixture,
    apply: switchFlag('Stop the fixture and delete its temporary root'),
  }),
  mutating: true,
  runsIn: inProvision('tavernFixture'),
  timeoutMs: 120_000,
});
