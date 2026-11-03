import { switchFlag } from '@daoyuan/cli/operation';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseFlags, renderCommandLine } from './flags';

const input = z.strictObject({
  target: z.enum(['preview', 'production']),
  publisherId: z.string().min(1),
  versions: z.array(z.string()).optional(),
  apply: switchFlag('Write changes'),
});

describe('parseFlags', () => {
  it('maps kebab-case flags, equals values, lists and switches', () => {
    expect(parseFlags(
      ['--target=preview', '--publisher-id', 'p 1', '--versions', 'a,b', '--versions', 'c', '--apply'],
      input,
    )).toEqual({ ok: true, input: { target: 'preview', publisherId: 'p 1', versions: ['a', 'b', 'c'], apply: true } });
  });

  it('reports unknown, repeated, dangling and invalid flags by flag name', () => {
    const result = parseFlags(['--target', 'preview', '--target', 'production', '--nope', 'stray', '--publisher-id'], input);
    expect(result).toEqual({
      ok: false,
      issues: [
        { flag: '--target', message: 'Repeated flag' },
        { flag: '--nope', message: 'Unknown flag' },
        { flag: 'stray', message: 'Unexpected argument' },
        { flag: '--publisher-id', message: 'Missing value' },
      ],
    });
    expect(parseFlags(['--target', 'staging'], input)).toMatchObject({
      ok: false,
      issues: [{ flag: '--target' }, { flag: '--publisher-id', message: 'Required' }],
    });
  });

  it('renders command lines that parse back to the same input', () => {
    const contract = { id: 'x', summary: '', input, mutating: true, runtime: { workspace: '.', module: 'x.ts' }, timeoutMs: 1 };
    const value = { target: 'preview', publisherId: "o'brien x", versions: ['a', 'b'], apply: true };
    const line = renderCommandLine(['db', 'grant-role'], contract, value);

    expect(line).toBe("daoyuan db grant-role --target preview --publisher-id 'o'\\''brien x' --versions a,b --apply");
    expect(parseFlags(['--target', 'preview', '--publisher-id', "o'brien x", '--versions', 'a,b', '--apply'], input))
      .toEqual({ ok: true, input: value });
  });
});
