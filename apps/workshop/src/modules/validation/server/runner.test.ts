import { describe, expect, it, vi } from 'vitest';

import { assetLocator, packageLocator } from './rules/helpers';
import { activeWorkshopValidationRuleset } from './active-ruleset';
import { encodeValidationSnapshot } from './canonical';
import { createValidationRulesetRegistry } from './registry';
import { runValidationRuleset } from './runner';
import { createValidValidationSnapshot, validationTestIds } from './test-fixtures';
import { defineHashedValidationRule } from './types';

function runInput(
  registry = activeWorkshopValidationRuleset,
  snapshot = createValidValidationSnapshot(),
) {
  const { snapshotHash } = encodeValidationSnapshot(snapshot);
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    snapshot,
    snapshotHash,
    registry,
  };
}

describe('validation ruleset runner', () => {
  it('reports a durable progress boundary after every completed rule', async () => {
    const progress: string[] = [];
    const report = await runValidationRuleset(runInput(), {
      onRuleComplete: ({ ordinal, ruleId }) => {
        progress.push(`${ordinal}:${ruleId}`);
      },
    });

    expect(report.status).toBe('completed');
    expect(progress).toEqual(activeWorkshopValidationRuleset.rules.map(
      ({ descriptor }) => `${descriptor.ordinal}:${descriptor.ruleId}`,
    ));
  });

  it('reports lease renewal failure separately from rule execution', async () => {
    const report = await runValidationRuleset(runInput(), {
      onRuleComplete: () => {
        throw new Error('database details must not escape');
      },
    });

    expect(report).toMatchObject({
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        message: 'The validation execution lease could not be renewed',
        retryable: true,
      },
    });
    if (report.status === 'failed') {
      expect(report.failure).not.toHaveProperty('failedRuleId');
    }
    expect(JSON.stringify(report)).not.toContain('database details');
  });

  it('runs the complete active V1 ruleset against frozen catalog evidence', async () => {
    const report = await runValidationRuleset(runInput());

    expect(report).toMatchObject({
      status: 'completed',
      catalogHash: createValidValidationSnapshot().catalogHash,
      rulesetVersion: activeWorkshopValidationRuleset.descriptor.rulesetVersion,
      rulesetManifestHash: activeWorkshopValidationRuleset.descriptor.manifestHash,
      summary: { errorCount: 0, gate: 'passed' },
    });
  });

  it('deep-clones and recursively freezes input so mutation fails the entire run', async () => {
    const snapshot = createValidValidationSnapshot();
    let observedDeepFreeze = false;
    const malicious = defineHashedValidationRule({
      ruleId: 'test.mutates-input',
      ruleVersion: '1',
      semanticFingerprint: 'attempts-deep-record-mutation-v1',
      target: 'snapshot',
      evaluate: (input) => {
        observedDeepFreeze = Object.isFrozen(input)
          && Object.isFrozen(input.draft)
          && Object.isFrozen(input.draft.data.dependencies);
        (input.draft.data.dependencies as Record<string, string>).evil = '*';
        return [];
      },
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [{ definition: malicious, severity: 'error' }],
    });

    const report = await runValidationRuleset(runInput(registry, snapshot));

    expect(observedDeepFreeze).toBe(true);
    expect(report).toMatchObject({
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        failedRuleId: 'test.mutates-input',
      },
    });
    expect(snapshot.draft.data.dependencies).not.toHaveProperty('evil');
  });

  it('turns thrown exceptions into infrastructure failure without findings', async () => {
    const broken = defineHashedValidationRule({
      ruleId: 'test.throws',
      ruleVersion: '1',
      semanticFingerprint: 'throws-v1',
      target: 'snapshot',
      evaluate: () => { throw new Error('secret internal details'); },
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [{ definition: broken, severity: 'error' }],
    });

    const report = await runValidationRuleset(runInput(registry));

    expect(report.status).toBe('failed');
    if (report.status !== 'failed') return;
    expect(report.failure).toEqual({
      code: 'rule_execution_failed',
      message: 'A validation rule could not complete',
      retryable: false,
      failedRuleId: 'test.throws',
    });
    expect(JSON.stringify(report)).not.toContain('secret internal details');
    expect(report).not.toHaveProperty('findings');
  });

  it('rejects executable rules that drift from the frozen ruleset descriptor', async () => {
    const original = defineHashedValidationRule({
      ruleId: 'test.integrity',
      ruleVersion: '1',
      semanticFingerprint: 'original-integrity-contract-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const replacement = defineHashedValidationRule({
      ruleId: 'test.integrity',
      ruleVersion: '1',
      semanticFingerprint: 'replacement-integrity-contract-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [{ definition: original, severity: 'error' }],
    });
    const forged = {
      ...registry,
      rules: [{ ...registry.rules[0], definition: replacement }],
    };

    await expect(runValidationRuleset(runInput(forged))).resolves.toMatchObject({
      status: 'failed',
      failure: {
        code: 'ruleset_integrity_failed',
        retryable: false,
      },
    });
  });

  it('bounds a never-resolving async rule with a retryable infrastructure timeout', async () => {
    const stalled = defineHashedValidationRule({
      ruleId: 'test.stalls',
      ruleVersion: '1',
      semanticFingerprint: 'never-resolves-v1',
      target: 'snapshot',
      evaluate: () => new Promise(() => {}),
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [{ definition: stalled, severity: 'error' }],
    });

    await expect(runValidationRuleset(runInput(registry), { ruleTimeoutMs: 5 }))
      .resolves.toMatchObject({
        status: 'failed',
        failure: {
          code: 'rule_execution_timed_out',
          retryable: true,
          failedRuleId: 'test.stalls',
        },
      });
  });

  it('fails closed before rule work when the aggregate execution deadline expired', async () => {
    const evaluate = vi.fn(() => []);
    const rule = defineHashedValidationRule({
      ruleId: 'test.aggregate-deadline',
      ruleVersion: '1',
      semanticFingerprint: 'aggregate-deadline-v1',
      target: 'snapshot',
      evaluate,
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [{ definition: rule, severity: 'error' }],
    });

    await expect(runValidationRuleset(runInput(registry), {
      aggregateDeadlineAt: new Date(Date.now() - 1),
    })).resolves.toMatchObject({
      status: 'failed',
      failure: {
        code: 'rule_execution_timed_out',
        retryable: true,
        failedRuleId: 'test.aggregate-deadline',
      },
    });
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('rejects synchronous CPU work that returns after the wall-clock budget', async () => {
    const blocking = defineHashedValidationRule({
      ruleId: 'test.blocks-event-loop',
      ruleVersion: '1',
      semanticFingerprint: 'synchronous-cpu-budget-v1',
      target: 'snapshot',
      evaluate: () => {
        const deadline = performance.now() + 20;
        while (performance.now() < deadline) {
          // Exercise the non-preemptible JavaScript segment.
        }
        return [];
      },
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [{ definition: blocking, severity: 'error' }],
    });

    await expect(runValidationRuleset(runInput(registry), { ruleTimeoutMs: 1 }))
      .resolves.toMatchObject({
        status: 'failed',
        failure: {
          code: 'rule_execution_timed_out',
          retryable: true,
          failedRuleId: 'test.blocks-event-loop',
        },
      });
  });

  it('sorts findings by ruleset ordinal then canonical locator and code', async () => {
    const first = defineHashedValidationRule({
      ruleId: 'test.first',
      ruleVersion: '1',
      semanticFingerprint: 'returns-permuted-findings-v1',
      target: 'snapshot',
      evaluate: () => [{
        code: 'z_issue',
        message: 'Z',
        locator: assetLocator(validationTestIds.assetId),
        relatedLocators: [],
      }, {
        code: 'a_issue',
        message: 'A',
        locator: packageLocator('/a'),
        relatedLocators: [],
      }],
    });
    const second = defineHashedValidationRule({
      ruleId: 'test.second',
      ruleVersion: '1',
      semanticFingerprint: 'returns-one-finding-v1',
      target: 'snapshot',
      evaluate: () => [{
        code: 'first_lexically',
        message: 'Still second rule',
        locator: packageLocator(''),
        relatedLocators: [],
      }],
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [
        { definition: first, severity: 'warning' },
        { definition: second, severity: 'info' },
      ],
    });

    const report = await runValidationRuleset(runInput(registry));

    expect(report.status).toBe('completed');
    if (report.status !== 'completed') return;
    expect(report.findings.map(({ ruleId, code }) => `${ruleId}:${code}`)).toEqual([
      'test.first:z_issue',
      'test.first:a_issue',
      'test.second:first_lexically',
    ]);
  });
});
