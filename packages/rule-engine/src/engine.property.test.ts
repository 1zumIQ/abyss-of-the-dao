import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  defineRule,
  defineRuleset,
  runRuleset,
  runRulesetSync,
  scopeRule,
  type RuleSeverity,
} from '@daoyuan/rule-engine/engine';

const severityArb = fc.constantFrom<RuleSeverity>('error', 'warning', 'info');

describe('Rule engine ordering, scope isolation, severity counts & gate invariants', () => {
  it('proves sync/async equivalence, declaration-order preservation, exact severity sums, and stopOnError prefix semantics', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            severity: severityArb,
            findingCount: fc.integer({ min: 0, max: 4 }),
          }),
          { minLength: 1, maxLength: 8 },
        ),
        fc.boolean(),
        async (specs, stopOnError) => {
          const ruleset = defineRuleset({
            rulesetVersion: '1.0.0',
            rules: specs.map((spec, index) => ({
              severity: spec.severity,
              definition: scopeRule(
                defineRule<number, string>({
                  ruleId: `prop.rule-${index}`,
                  ruleVersion: '1.0.0',
                  target: 'item',
                  evaluate: (n) => Array.from({ length: n }, (_, i) => `f-${i}`),
                }),
                {
                  select: () => [{ input: spec.findingCount, scope: `scope-${index}` }],
                  mapFinding: (finding, scope) => `${scope}:${finding}`,
                },
              ),
            })),
          });

          const syncResult = runRulesetSync(ruleset, null, { stopOnError });
          const asyncResult = await runRuleset(ruleset, null, { stopOnError });
          expect(asyncResult).toEqual(syncResult);

          const firstErrorIdx = specs.findIndex((s) => s.severity === 'error' && s.findingCount > 0);
          const expectedExecutedCount = stopOnError && firstErrorIdx >= 0 ? firstErrorIdx + 1 : specs.length;
          expect(syncResult.results).toHaveLength(expectedExecutedCount);

          let expectedErrors = 0;
          let expectedWarnings = 0;
          let expectedInfos = 0;
          for (let i = 0; i < expectedExecutedCount; i += 1) {
            const spec = specs[i]!;
            const res = syncResult.results[i]!;
            expect(res.ruleId).toBe(`prop.rule-${i}`);
            expect(res.findings).toHaveLength(spec.findingCount);
            for (const f of res.findings) {
              expect(f.startsWith(`scope-${i}:`)).toBe(true);
            }
            if (spec.severity === 'error') expectedErrors += spec.findingCount;
            if (spec.severity === 'warning') expectedWarnings += spec.findingCount;
            if (spec.severity === 'info') expectedInfos += spec.findingCount;
          }

          expect(syncResult.summary).toEqual({
            errorCount: expectedErrors,
            warningCount: expectedWarnings,
            infoCount: expectedInfos,
            gate: expectedErrors > 0 ? 'blocked' : 'passed',
          });
        },
      ),
      { numRuns: 150, seed: 20261229 },
    );
  });
});
