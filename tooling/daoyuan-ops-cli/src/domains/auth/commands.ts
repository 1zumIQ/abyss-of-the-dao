import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import { authCheckContract, authLoginContract, authLogoutContract, authWhoamiContract } from './contract';

export const authCommands: readonly CommandDefinition[] = [
  command(['auth', 'login'], authLoginContract),
  command(['auth', 'logout'], authLogoutContract),
  command(['auth', 'whoami'], authWhoamiContract),
  command(['auth', 'check'], authCheckContract),
];
