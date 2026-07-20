import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildRedisScriptModule,
  REDIS_SCRIPT_MODULE_PATH,
} from './generate-redis-scripts';

describe('generated Redis script module', () => {
  it('matches the canonical Lua assets and TypeScript contracts', () => {
    expect(readFileSync(REDIS_SCRIPT_MODULE_PATH, 'utf8')).toBe(buildRedisScriptModule());
  });
});
