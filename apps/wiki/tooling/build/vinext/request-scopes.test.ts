import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('vinext request scopes across module reloads', () => {
  it('ignores inactive historical stores while isolating async work and restoring the caller', () => {
    const registryUrl = pathToFileURL(resolve(
      import.meta.dirname,
      '../../../node_modules/vinext/dist/shims/internal/als-registry.js',
    )).href;
    // A separate process keeps the simulated HMR stores out of other test files.
    const result = execFileSync(process.execPath, ['--input-type=module', '--eval', `
      import assert from 'node:assert/strict';
      import { AsyncLocalStorage } from 'node:async_hooks';
      import { registerAlsForScopeExit, runOutsideRequestScopes } from ${JSON.stringify(registryUrl)};
      for (let index = 0; index < 20000; index++) registerAlsForScopeExit(new AsyncLocalStorage());
      const outer = new AsyncLocalStorage();
      const inner = new AsyncLocalStorage();
      registerAlsForScopeExit(outer);
      registerAlsForScopeExit(inner);
      await Promise.all(['first', 'second'].map(value => outer.run(value, () => inner.run(value, async () => {
        await runOutsideRequestScopes(async () => {
          assert.equal(outer.getStore(), undefined);
          assert.equal(inner.getStore(), undefined);
          await new Promise(resolve => setTimeout(resolve, 0));
          assert.equal(outer.getStore(), undefined);
          assert.equal(inner.getStore(), undefined);
        });
        assert.equal(outer.getStore(), value);
        assert.equal(inner.getStore(), value);
        assert.throws(() => runOutsideRequestScopes(() => { throw new Error('expected'); }), /expected/);
        assert.equal(outer.getStore(), value);
      }))));
      console.log('isolated and restored');
    `], { encoding: 'utf8' });
    expect(result.trim()).toBe('isolated and restored');
  });
});
