import {
  authCheckContract,
  authLoginContract,
  authLogoutContract,
  authWhoamiContract,
} from '../operations/auth/contract';
import type { CommandDefinition } from '../registry';
import { command } from '../registry';

function local(name: string): string {
  return new URL(`../operations/auth/${name}.ts`, import.meta.url).href;
}

export const authCommands: readonly CommandDefinition[] = [
  command(['auth', 'login'], { contract: authLoginContract, implementation: local('login') }),
  command(['auth', 'logout'], { contract: authLogoutContract, implementation: local('logout') }),
  command(['auth', 'whoami'], { contract: authWhoamiContract, implementation: local('whoami') }),
  command(['auth', 'check'], { contract: authCheckContract, implementation: local('check') }),
];
