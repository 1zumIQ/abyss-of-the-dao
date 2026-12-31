import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { createWebMcpTool } from '@daoyuan/webmcp/tool';

/** Execution options as WebMCP hosts and shims pass them. */
const signalArb = fc.oneof(
  fc.constant(undefined),
  fc.constant('signal' as const),
  fc.constant(null),
  fc.constant({}),
  fc.constant({ aborted: false, addEventListener() {}, removeEventListener() {} }),
  fc.constant(Object.create(AbortSignal.prototype) as unknown),
  fc.string({ maxLength: 3 }),
);
const optionsArb = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.boolean(),
  fc.integer(),
  fc.string({ maxLength: 3 }),
  fc.record({
    signal: signalArb,
    extra: fc.option(fc.jsonValue(), { nil: undefined }),
  }, { requiredKeys: [] }),
);

const described = {
  title: 'Tool', description: 'A tool', outputSchema: z.json(), effect: 'none', output: 'trusted',
} as const;

describe('WebMCP tool invocation', () => {
  it('runs a tool only for absent options or an options object whose signal is absent or a real AbortSignal', async () => {
    await fc.assert(
      fc.asyncProperty(optionsArb, async (generated) => {
        const options = typeof generated === 'object' && generated !== null && generated.signal === 'signal'
          ? { ...generated, signal: new AbortController().signal }
          : generated;
        let runs = 0;
        const tool = createWebMcpTool({
          ...described,
          name: 'read',
          inputSchema: z.object({}),
          execute: (_input, { signal }) => {
            runs += 1;
            return { aborted: signal.aborted };
          },
        });
        // Only a platform signal passes the brand check; a prototype-only lookalike does not.
        const valid = options === undefined || (
          typeof options === 'object' && options !== null
          && (generated !== null && typeof generated === 'object'
            && (generated.signal === undefined || generated.signal === 'signal'))
        );
        if (valid) {
          await expect(tool.execute({}, options)).resolves.toEqual({ aborted: false });
          expect(runs).toBe(1);
        } else {
          await expect(tool.execute({}, options)).rejects.toThrow(TypeError);
          expect(runs).toBe(0);
        }
      }),
      { numRuns: 200, seed: 20261254 },
    );
  });

  it('returns any JSON result unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue() as fc.Arbitrary<z.JSONType>, async (result) => {
        const tool = createWebMcpTool({
          ...described,
          name: 'echo',
          inputSchema: z.object({}),
          execute: () => result,
        });
        expect(JSON.stringify(await tool.execute({}))).toBe(JSON.stringify(result));
      }),
      { numRuns: 100, seed: 20261255 },
    );
  });
});
