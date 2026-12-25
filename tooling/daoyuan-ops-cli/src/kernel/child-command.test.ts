import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runPromise } from '@daoyuan/effect-kit/run';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as z from 'zod';

import { describeCommand } from '../domains/acceptance/suites';
import { stepArguments, stepCommand } from '../domains/version/steps';
import { renderDaoyuan, runDaoyuan } from './child-command';
import { parseFlags } from './flags';

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'daoyuan-child-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

/** Runs a stand-in CLI that prints `output`. */
async function run(output: string, end = '') {
  const bin = join(root, 'daoyuan.mjs');
  await writeFile(bin, `process.stderr.write('progress\\n'); process.stdout.write(${JSON.stringify(output)}, () => { ${end} });`);
  const { context, logs } = await createTestOperationContext({ environment: { DAOYUAN_BIN: bin } });
  return { logs, envelope: runPromise(runDaoyuan(context, ['version', 'diff'])) };
}

describe('runDaoyuan', () => {
  it('returns the last line as the envelope and logs what the command reports', async () => {
    const { envelope, logs } = await run('noise\n{"command":"daoyuan version diff","status":"passed","logPath":"a","diffPath":"b","data":{"same":true}}\n');
    await expect(envelope).resolves.toEqual({ command: 'daoyuan version diff', status: 'passed', logPath: 'a', diffPath: 'b', data: { same: true } });
    expect(logs).toContain('progress');
  });

  it('returns the envelope of a command that did not pass', async () => {
    const { envelope } = await run('{"command":"daoyuan version diff","status":"blocked","reason":"No login"}', 'process.exit(2)');
    await expect(envelope).resolves.toMatchObject({ status: 'blocked', reason: 'No login' });
  });

  it.each([
    ['', 'process.exit(3)', 'exit code 3', 'SyntaxError'],
    ['not json', 'process.kill(process.pid, "SIGKILL")', 'SIGKILL', 'SyntaxError'],
    ['{"status":"done"}', '', 'did not print one envelope', 'ZodError'],
  ])('fails for %j, which is no envelope, with how the command ended', async (output, end, reason, cause) => {
    const failure = await (await run(output, end)).envelope.catch((error: unknown) => error);
    expect(failure).toMatchObject({ message: expect.stringContaining(reason), cause: { name: cause } });
    expect(formatCliFailure(failure, 'failed')).not.toContain('not json');
  });
});

describe('rendered commands', () => {
  it('quotes what a shell would split, redirect or expand', () => {
    expect(renderDaoyuan(['tavern', 'clean', '--fixture', "/tmp/it's here", '<x>'])).toBe("daoyuan tavern clean --fixture '/tmp/it'\\''s here' '<x>'");
    expect(describeCommand({ kind: 'test', command: 'pnpm', args: ['test', '--grep=two words'], environment: { FIXTURE: '/a b' } }))
      .toBe("FIXTURE='/a b' pnpm test '--grep=two words'");
  });

  it('passes a step value that starts with -- so the step reads it back', () => {
    const flags = { cardPath: '--odd.png', apply: true, items: ['a', 'b'], series: undefined };
    const tokens = stepArguments(['version', 'inspect'], flags);
    expect(tokens).toEqual(['version', 'inspect', '--card-path=--odd.png', '--apply', '--items', 'a,b']);
    expect(parseFlags(tokens.slice(2), z.strictObject({ cardPath: z.string(), apply: z.boolean(), items: z.array(z.string()) })))
      .toEqual({ ok: true, input: { cardPath: '--odd.png', apply: true, items: ['a', 'b'] } });
    expect(stepCommand(['version', 'inspect'], { card: 'a b.png' })).toBe("daoyuan version inspect --card 'a b.png'");
  });
});
