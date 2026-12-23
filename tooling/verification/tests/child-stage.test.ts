import { spawnSync } from 'node:child_process';

import { describe, expect, it, vi } from 'vitest';

import { failureText, readStageJson, stageStatus } from '../child-stage.ts';

describe('verification stages', () => {
  it('names the stage whose output is not JSON, with the parse failure', async () => {
    const failure = await readStageJson(process.execPath, ['-e', 'console.log("warning")'], { cwd: process.cwd() })
      .catch((error: unknown) => error);
    expect(failureText(failure)).toMatch(/did not print JSON: .*not valid JSON$/su);
  });

  it('names a stage that a signal ended, which has no exit code', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(stageStatus('check:test', spawnSync(process.execPath, ['-e', 'process.kill(process.pid, "SIGKILL")']))).toBe(1);
    expect(stderr).toHaveBeenCalledWith('check:test was terminated by SIGKILL\n');
    stderr.mockRestore();
  });
});
