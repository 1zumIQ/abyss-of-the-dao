import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { DevelopmentZone } from '@daoyuan/config/development-ports';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { DEVELOPMENT_ZONES } from './contract';
import { DEVELOPMENT_LAUNCHER, launcherArguments } from './start';

describe('dev start', () => {
  it('maps zones and --clean to launcher flags', () => {
    expect(launcherArguments({ zone: ['wiki', 'check-ip'], clean: true })).toEqual([
      '--zone=wiki',
      '--zone=check-ip',
      '--clean',
    ]);
    expect(launcherArguments({})).toEqual([]);
  });

  it('runs a launcher that exists', () => {
    // This file is five directories below the repository root.
    expect(existsSync(fileURLToPath(new URL(`../../../../../${DEVELOPMENT_LAUNCHER}`, import.meta.url)))).toBe(true);
  });

  it('lists exactly the shared development zones', () => {
    expectTypeOf<keyof typeof DEVELOPMENT_ZONES>().toEqualTypeOf<DevelopmentZone>();
    for (const [zone, value] of Object.entries(DEVELOPMENT_ZONES)) expect(value).toBe(zone);
  });
});
