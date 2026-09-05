import { describe, expect, it, vi } from 'vitest';

import { assetLocator, packageLocator } from './rules/helpers';
import { activeWorkshopValidationRuleset } from './active-ruleset';
import { encodeValidationSnapshot } from './canonical';
import { createValidationRulesetRegistry } from './registry';
import { runValidationRuleset } from './runner';
import { encodeValidatedSnapshotSubmissionCandidate } from './submission-projection';
import {
  createValidValidationDraft,
  createValidValidationSnapshot,
  validationTestIds,
} from './test-fixtures';
import { defineValidationRule } from './types';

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
      ({ definition }, ordinal) => `${ordinal}:${definition.ruleId}`,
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

  it('runs the complete active ruleset against frozen catalog evidence', async () => {
    const report = await runValidationRuleset(runInput());

    expect(report).toMatchObject({
      status: 'completed',
      catalogHash: createValidValidationSnapshot().catalogHash,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      summary: { errorCount: 0, gate: 'passed' },
    });
  });

  it.each([
    ['扩展角色:雪', true],
    ['扩展角色：雪', true],
    ['角色详情:雪', true],
    ['角色详情：雪', true],
    [':雪', true],
    ['雪：', false],
    ['雪:夜：风', false],
  ])('blocks character name %s even when enabled is %s', async (displayName, enabled) => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry.type === 'regex') throw new Error('Expected entity fixture');
    draft.entries[validationTestIds.entryId] = {
      type: 'character',
      content: {
        ...entry.content,
        displayName,
        worldbook: { ...entry.content.worldbook, enabled },
      },
    };

    const report = await runValidationRuleset(runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft }),
    ));

    expect(report).toMatchObject({
      status: 'completed',
      summary: { errorCount: 1, gate: 'blocked' },
      findings: [expect.objectContaining({
        ruleId: 'character.name',
        ruleVersion: '1',
        code: 'character_name_contains_colon',
        severity: 'error',
        message: expect.stringContaining('冒号'),
        locator: {
          area: 'entries',
          target: { kind: 'entry', entryId: validationTestIds.entryId },
          pointer: '/content/displayName',
        },
      })],
    });
  });

  it.each([
    ['character', '艾琳·夜风'],
    ['character', 'Jean-Luc'],
    ['character', '雪（冬装）'],
    ['worldbook', '角色详情:雪：补充'],
  ] as const)('accepts %s name %s and colons in worldbook fields', async (type, displayName) => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry.type === 'regex') throw new Error('Expected entity fixture');
    draft.entries[validationTestIds.entryId] = {
      type,
      content: {
        ...entry.content,
        displayName,
        worldbook: {
          ...entry.content.worldbook,
          comment: '角色详情：雪',
          content: '说明: 这里是世界书正文。',
          keys: ['姓名：雪'],
        },
      },
    };

    const report = await runValidationRuleset(runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft }),
    ));

    expect(report).toMatchObject({
      status: 'completed',
      summary: { errorCount: 0, gate: 'passed' },
    });
  });

  it('keeps later rules and the submission candidate isolated from attempted mutation', async () => {
    const snapshot = createValidValidationSnapshot();
    const originalDisplayName = snapshot.draft.data.displayName;
    const malicious = defineValidationRule({
      ruleId: 'test.mutates-input',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: (input) => {
        try {
          (input.draft.data as { displayName: string }).displayName = 'Polluted';
        } catch {
          // A rejected mutation is an expected rule observation.
        }
        return [];
      },
    });
    const observer = defineValidationRule({
      ruleId: 'test.observes-input',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: (input) => input.draft.data.displayName === originalDisplayName
        ? []
        : [{
            code: 'input_polluted',
            message: 'A prior rule changed the shared snapshot',
            locator: packageLocator('/displayName'),
            relatedLocators: [],
          }],
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'test-v1',
      rules: [
        { definition: malicious, severity: 'error' },
        { definition: observer, severity: 'error' },
      ],
    });

    const input = runInput(registry, snapshot);
    const report = await runValidationRuleset(input);

    expect(report).toMatchObject({ status: 'completed', findings: [] });
    const candidate = encodeValidatedSnapshotSubmissionCandidate({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshotHash: input.snapshotHash,
      rulesetVersion: registry.rulesetVersion,
      snapshot,
      report,
    });
    expect(candidate).toMatchObject({
      success: true,
      data: { package: { displayName: originalDisplayName } },
    });
  });

  it('turns thrown exceptions into infrastructure failure without findings', async () => {
    const broken = defineValidationRule({
      ruleId: 'test.throws',
      ruleVersion: '1',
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

  it('bounds a never-resolving async rule with a retryable infrastructure timeout', async () => {
    const stalled = defineValidationRule({
      ruleId: 'test.stalls',
      ruleVersion: '1',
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
    const rule = defineValidationRule({
      ruleId: 'test.aggregate-deadline',
      ruleVersion: '1',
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
    const blocking = defineValidationRule({
      ruleId: 'test.blocks-event-loop',
      ruleVersion: '1',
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
    const first = defineValidationRule({
      ruleId: 'test.first',
      ruleVersion: '1',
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
    const second = defineValidationRule({
      ruleId: 'test.second',
      ruleVersion: '1',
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
