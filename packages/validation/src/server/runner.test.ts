import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { defineRule, defineRuleset, scopeRule } from '@daoyuan/rule-engine/engine';
import { describe, expect, it, vi } from 'vitest';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import {
  MAX_VALIDATION_REPORT_FINDINGS,
} from '@daoyuan/validation/domain';
import {
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import {
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import { isWorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';

import { assetLocator, packageLocator } from '@daoyuan/rules/submission/findings';
import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import { WORKSHOP_SCRIPT_CODE_MAX_NESTING } from '@daoyuan/rules/entry';
import { encodeValidationSnapshot } from './canonical';
import { runValidationRuleset } from './runner';
import {
  EntryContentIntegrityError,
  EntryContentUnavailableError,
} from '@daoyuan/assets/server/entry-content-read-operations';
import { encodeValidatedSnapshotSubmissionCandidate } from './submission-projection';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
  createStoredValidationSnapshot,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import { WORKSHOP_ENTRY_SOURCE_MAX_BYTES } from '@daoyuan/domain/entry-content/resource';

function runInput(
  registry = activeWorkshopValidationRuleset,
  materialized = createValidValidationSnapshot(),
) {
  const { snapshot, store } = createStoredValidationSnapshot(materialized);
  const { snapshotHash } = encodeValidationSnapshot(snapshot);
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    snapshot,
    snapshotHash,
    registry,
    entryContent: store.resolver,
  };
}

describe('validation ruleset runner', () => {
  it('distinguishes unavailable entry content from content that fails its identity', async () => {
    const input = runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft: createValidScriptValidationDraft() }),
    );
    const unavailable = await runValidationRuleset({
      ...input,
      entryContent: { read: () => Promise.reject(new EntryContentUnavailableError('missing')) },
    });
    const tampered = await runValidationRuleset({
      ...input,
      entryContent: { read: () => Promise.reject(new EntryContentIntegrityError('hash')) },
    });

    expect(unavailable).toMatchObject({ status: 'failed', failure: { code: 'runner_input_invalid', retryable: true } });
    expect(tampered).toMatchObject({ status: 'failed', failure: { code: 'runner_input_invalid', retryable: false } });
  });

  it('counts every effective body of a shared resource and stops on overflow', async () => {
    const native = createValidScriptValidationDraft();
    const script = native.entries[validationTestIds.scriptEntryId];
    if (script?.type !== 'script') throw new Error('Expected script fixture');
    script.content.content = `/*${'x'.repeat(WORKSHOP_ENTRY_SOURCE_MAX_BYTES - 2_000)}*/`;
    const input = runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft: native }),
    );
    const draft = input.snapshot.draft.data;
    const reference = draft.entries[validationTestIds.scriptEntryId]!;
    const entryIds = Array.from({ length: 7 }, () => `entry_${uuidV7()}`);
    const oversized = {
      ...input.snapshot,
      draft: {
        ...input.snapshot.draft,
        data: {
          ...draft,
          entries: Object.fromEntries(entryIds.map((entryId) => [entryId, reference])),
          ordering: { ...draft.ordering, worldbookOrder: [], regexOrder: [], scriptOrder: entryIds },
        },
      },
    };
    const report = await runValidationRuleset({ ...input, snapshot: oversized });

    expect(report).toMatchObject({ status: 'failed', failure: {
      code: 'runner_input_invalid', retryable: false,
      message: expect.stringContaining('size limit'),
    } });
  });

  it('validates renamed resources whose original names put stored lengths above the payload budget', async () => {
    const draft = createValidValidationDraft();
    const entryIds = Array.from({ length: 6 }, () => `entry_${uuidV7()}`);
    const native = {
      ...draft,
      entries: Object.fromEntries(entryIds.map((entryId) => {
        const content = {
          id: uuidV4(), scriptName: 'N'.repeat(65_536), findRegex: 'a', replaceString: 'x'.repeat(2_750_000),
          trimStrings: [], placement: [2 as const], disabled: false, markdownOnly: false, promptOnly: false,
          runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null,
        };
        return [entryId, { type: 'regex' as const, content }];
      })),
      ordering: { ...draft.ordering, worldbookOrder: [], regexOrder: entryIds, scriptOrder: [] },
    };
    const input = runInput(activeWorkshopValidationRuleset, createValidValidationSnapshot({ draft: native }));
    const storedEntries = input.snapshot.draft.data.entries;
    for (const entry of Object.values(storedEntries)) {
      if (!('source' in entry)) throw new Error('Expected resource reference');
      entry.name = 'Renamed';
    }
    const { snapshotHash } = encodeValidationSnapshot(input.snapshot);
    const report = await runValidationRuleset({ ...input, snapshotHash });
    expect(report).toMatchObject({ status: 'completed', summary: { gate: 'passed', errorCount: 0 } });
  });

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

  it('passes a script-bearing Draft through the complete active ruleset to a submission candidate', async () => {
    const input = runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft: createValidScriptValidationDraft() }),
    );
    const report = await runValidationRuleset(input);

    expect(report).toMatchObject({
      status: 'completed',
      findings: [],
      summary: { errorCount: 0, gate: 'passed' },
    });
    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...input,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      report,
    })).toMatchObject({ success: true });
  });

  it.each([
    ['script_syntax_invalid', 'const broken = ;'],
    ['script_nesting_exceeded', `${'('.repeat(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1)}1${')'.repeat(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1)};`],
    ['script_inline_end_tag', 'const html = "</script>";'],
    ['script_static_import_unsupported', "import './helper.js';"],
    ['script_reexport_unsupported', "export * from './helper.js';"],
    ['script_dynamic_import_unsupported', "import('https://cdn.jsdelivr.net/gh/fanfan0309/daoyuan-baiyi-panel@main/index.js')"],
  ])('retains %s as a warning and admits the unchanged script to submission', async (code, content) => {
    const draft = createValidScriptValidationDraft();
    const script = draft.entries[validationTestIds.scriptEntryId];
    if (script?.type !== 'script') throw new Error('Expected script fixture');
    script.content.content = content;
    const input = runInput(activeWorkshopValidationRuleset, createValidValidationSnapshot({ draft }));
    const report = await runValidationRuleset(input);

    expect(report).toMatchObject({
      status: 'completed',
      summary: { errorCount: 0, warningCount: 1, gate: 'passed' },
      findings: [expect.objectContaining({
        code,
        ruleId: 'script.code',
        severity: 'warning',
        locator: expect.objectContaining({ area: 'entries', target: { kind: 'entry', entryId: validationTestIds.scriptEntryId } }),
      })],
    });
    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...input,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      report,
    })).toMatchObject({
      success: true,
      // The candidate keeps the script as a reference to the resource validation read.
      data: { entries: { [validationTestIds.scriptEntryId]: { type: 'script', name: 'Round counter' } } },
    });
  });

  it('keeps version and resource errors blocking beside script warnings', async () => {
    const draft = createValidScriptValidationDraft();
    const script = draft.entries[validationTestIds.scriptEntryId];
    if (script?.type !== 'script') throw new Error('Expected script fixture');
    script.content.content = 'const broken = ;';
    draft.readme = '<b>Release notes</b>';
    const input = runInput(activeWorkshopValidationRuleset, createValidValidationSnapshot({
      draft,
      baseRelease: { releaseId: '01890d57-02d8-7cc1-98a1-123456789ac0', version: draft.version },
    }));
    const report = await runValidationRuleset(input);

    expect(report).toMatchObject({
      status: 'completed',
      summary: { warningCount: 1, gate: 'blocked' },
      findings: expect.arrayContaining([
        expect.objectContaining({ code: 'script_syntax_invalid', severity: 'warning' }),
        expect.objectContaining({ code: 'version_not_newer', severity: 'error' }),
        expect.objectContaining({ code: 'readme_raw_html_forbidden', severity: 'error' }),
      ]),
    });
    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...input,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      report,
    })).toMatchObject({ success: false, reason: 'validation_not_passed' });
  });

  it('blocks an enabled character without its direct injection dependency', async () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry)) throw new Error('Expected entity fixture');
    draft.entries[validationTestIds.entryId] = {
      ...entry,
      type: 'character',
      content: { ...entry.content, worldbook: { ...entry.content.worldbook, keys: ['Character'] } },
    };

    const input = runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft }),
    );
    const report = await runValidationRuleset(input);

    expect(report).toMatchObject({
      status: 'completed',
      summary: { errorCount: 1, gate: 'blocked' },
      findings: [expect.objectContaining({
        ruleId: 'character.injection-dependency',
        code: 'character_injection_dependency_required',
        severity: 'error',
        locator: packageLocator('/dependencies'),
      })],
    });
    expect(encodeValidatedSnapshotSubmissionCandidate({
      ...input,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      report,
    })).toMatchObject({ success: false, reason: 'validation_not_passed' });
  });

  it.each([
    ['扩展角色:雪', true],
    ['扩展角色：雪', true],
    ['角色详情:雪', true],
    ['角色详情：雪', true],
    [':雪', true],
    ['雪：', false],
    ['雪:夜：风', false],
    ['_雪', true],
    ['雪_夜', true],
    ['雪_', false],
  ])('blocks character name %s even when enabled is %s', async (displayName, enabled) => {
    const draft = createValidValidationDraft();
    draft.dependencies[WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop] = '^5.2.0';
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry)) throw new Error('Expected entity fixture');
    draft.entries[validationTestIds.entryId] = {
      type: 'character',
      content: {
        ...entry.content,
        displayName,
        worldbook: { ...entry.content.worldbook, enabled, keys: [displayName] },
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
        code: 'character_name_contains_forbidden_character',
        severity: 'error',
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
    ['character', '雪＿夜'],
    ['worldbook', '角色详情:雪：补充'],
    ['worldbook', '雪_夜'],
  ] as const)('accepts %s name %s and colons in worldbook fields', async (type, displayName) => {
    const draft = createValidValidationDraft();
    draft.dependencies[WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop] = '^5.2.0';
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry)) throw new Error('Expected entity fixture');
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
    const malicious = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const observer = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
      snapshot: input.snapshot,
      report,
    });
    expect(candidate).toMatchObject({
      success: true,
      data: { package: { displayName: originalDisplayName } },
    });
  });

  it('turns thrown exceptions into infrastructure failure without findings', async () => {
    const cause = new Error('secret internal details');
    const onFailure = vi.fn();
    const completed = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.completes',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const broken = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.throws',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => { throw cause; },
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'test-v1',
      rules: [completed, broken].map(definition => ({ definition, severity: 'error' as const })),
    });

    const report = await runValidationRuleset(runInput(registry), { onFailure });

    expect(report.status).toBe('failed');
    if (report.status !== 'failed') return;
    expect(report.failure).toMatchObject({
      code: 'rule_execution_failed',
      retryable: false,
      failedRuleId: 'test.throws',
    });
    expect(JSON.stringify(report)).not.toContain('secret internal details');
    expect(report).not.toHaveProperty('findings');
    expect(onFailure).toHaveBeenCalledWith(
      expect.objectContaining({ cause, ruleId: 'test.throws' }),
      expect.objectContaining({
        code: 'rule_execution_failed',
        phase: 'evaluate',
        counters: {
          ruleCount: 2,
          completedRuleCount: 1,
          findingCount: 0,
          entryCount: 1,
          regexCount: 0,
          styleCount: 0,
          assetCount: 0,
          assetBytes: 0,
          openingPresetCount: 0,
          ruleTimeoutMs: 5_000,
        },
      }),
    );
  });

  it('bounds a never-resolving async rule with a retryable infrastructure timeout', async () => {
    const stalled = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.stalls',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => new Promise(() => {}),
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'test-v1',
      rules: [{ definition: stalled, severity: 'error' }],
    });

    const onFailure = vi.fn(() => { throw new Error('diagnostics unavailable'); });
    await expect(runValidationRuleset(runInput(registry), { ruleTimeoutMs: 5, onFailure }))
      .resolves.toMatchObject({
        status: 'failed',
        failure: {
          code: 'rule_execution_timed_out',
          retryable: true,
          failedRuleId: 'test.stalls',
        },
      });
    expect(onFailure).toHaveBeenCalledWith(
      expect.objectContaining({ cause: expect.objectContaining({ name: 'ValidationRuleTimeoutError' }) }),
      expect.objectContaining({ counters: expect.objectContaining({ ruleCount: 1, completedRuleCount: 0 }) }),
    );
  });

  it('applies one deadline to all scoped entries and never renews a partial rule', async () => {
    vi.useFakeTimers();
    try {
      const entryRule = defineRule<WorkshopDraftEntry, ValidationRuleFindingV1>({
        ruleId: 'test.scoped-deadline',
        ruleVersion: '1',
        target: 'entries',
        evaluate: () => new Promise((resolve) => {
          setTimeout(() => resolve([]), 30);
        }),
      });
      const binding = scopeRule(entryRule, {
        select: (snapshot: ValidationSnapshotDataV3) => {
          const entry = snapshot.draft.data.entries[validationTestIds.entryId];
          return [0, 1].map((scope) => ({ input: entry, scope }));
        },
        mapFinding: (finding) => finding,
      });
      const registry = defineRuleset({
        rulesetVersion: 'test-v1',
        rules: [{ definition: binding, severity: 'error' }],
      });
      const progress: string[] = [];
      const pending = runValidationRuleset(runInput(registry), {
        ruleTimeoutMs: 50,
        onRuleComplete: ({ ruleId }) => { progress.push(ruleId); },
      });

      await vi.advanceTimersByTimeAsync(60);

      expect(await pending).toMatchObject({
        status: 'failed',
        failure: {
          code: 'rule_execution_timed_out',
          failedRuleId: 'test.scoped-deadline',
          retryable: true,
        },
      });
      expect(progress).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renews a successfully completed scoped rule once for all entries', async () => {
    const entryRule = defineRule<WorkshopDraftEntry, ValidationRuleFindingV1>({
      ruleId: 'test.scoped-completion',
      ruleVersion: '1',
      target: 'entries',
      evaluate: () => [],
    });
    const binding = scopeRule(entryRule, {
      select: (snapshot: ValidationSnapshotDataV3) => {
        const entry = snapshot.draft.data.entries[validationTestIds.entryId];
        return [0, 1].map((scope) => ({ input: entry, scope }));
      },
      mapFinding: (finding) => finding,
    });
    const registry = defineRuleset({
      rulesetVersion: 'test-v1',
      rules: [{ definition: binding, severity: 'error' }],
    });
    const progress: string[] = [];

    const report = await runValidationRuleset(runInput(registry), {
      onRuleComplete: ({ ordinal, ruleId }) => { progress.push(`${ordinal}:${ruleId}`); },
    });

    expect(report).toMatchObject({ status: 'completed', findings: [] });
    expect(progress).toEqual(['0:test.scoped-completion']);
  });

  it.each([
    { code: 'INVALID', count: 1 },
    {
      code: 'valid_issue',
      count: 1,
      findingMessage: ' private finding details ',
    },
    {
      code: 'valid_issue',
      count: MAX_VALIDATION_REPORT_FINDINGS + 1,
    },
  ])('preserves failure classification for invalid rule results ($code)', async ({
    code, count, findingMessage,
  }) => {
    const rule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.invalid-result',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => Array.from({ length: count }, () => ({
        code,
        message: findingMessage ?? 'private finding details',
        locator: packageLocator(),
        relatedLocators: [],
      })),
    });
    const registry = defineRuleset({
      rulesetVersion: 'test-v1',
      rules: [{ definition: rule, severity: 'error' }],
    });
    const progress: string[] = [];

    const report = await runValidationRuleset(runInput(registry), {
      onRuleComplete: ({ ruleId }) => { progress.push(ruleId); },
    });

    expect(report).toMatchObject({
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        retryable: false,
        failedRuleId: 'test.invalid-result',
      },
    });
    expect(report).not.toHaveProperty('findings');
    expect(JSON.stringify(report)).not.toContain('private finding details');
    expect(progress).toEqual([]);
  });

  it('fails closed before rule work when the aggregate execution deadline expired', async () => {
    const evaluate = vi.fn(() => []);
    const rule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.aggregate-deadline',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate,
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const blocking = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const first = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const second = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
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
