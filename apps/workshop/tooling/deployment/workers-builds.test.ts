import { describe, expect, it } from 'vitest';

import { workshopWorkersBuildCheckArguments } from './workers-builds';

describe('Workshop Workers Builds boundary', () => {
  it('keeps Rust and other test-only toolchains outside the hosted build', () => {
    expect(workshopWorkersBuildCheckArguments()).toEqual([
      'run',
      'typecheck',
      'lint',
      '--filter=@daoyuan/workshop...',
    ]);
  });
});
