import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  tavernFixtureCleanContract,
  tavernFixtureCreateContract,
  tavernFixtureStartContract,
  tavernFixtureStatusContract,
  tavernFixtureStopContract,
} from './contract';

export const tavernCommands: readonly CommandDefinition[] = [
  command(['tavern', 'fixture', 'create'], tavernFixtureCreateContract),
  command(['tavern', 'fixture', 'start'], tavernFixtureStartContract),
  command(['tavern', 'fixture', 'status'], tavernFixtureStatusContract),
  command(['tavern', 'fixture', 'stop'], tavernFixtureStopContract),
  command(['tavern', 'fixture', 'clean'], tavernFixtureCleanContract),
];
