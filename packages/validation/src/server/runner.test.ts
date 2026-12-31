import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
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
import { encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import { runValidationRuleset } from './runner';
import {
  EntryContentIntegrityError,
  EntryContentUnavailableError,
} from '@daoyuan/assets/server/entry-content-read-operations';
import { encodeSubmissionCandidate } from './submission-projection';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
  createStoredValidationSnapshot,
  createValidTrustedCatalog,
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
  const { snapshotHash } = encodeValidationSnapshotFixture(snapshot);
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    snapshot,
    snapshotHash,
    registry,
    entryContent: store.resolver,
  };
}

/** Counts calls and resolves once a given number happened, so a test waits for what the runner did. */
function callCounter() {
  let calls = 0;
  const waiting = new Map<number, () => void>();
  return {
    record: () => {
      calls += 1;
      waiting.get(calls)?.();
    },
    reached: (count: number) => calls >= count
      ? Promise.resolve()
      : new Promise<void>((resolve) => { waiting.set(count, resolve); }),
  };
}

/**
 * A runner whose clock moves only when the test sets it, also in the middle
 * of a rule's synchronous work, which `TestClock` cannot express. Its sleeps
 * never end, so only measured time can pass a deadline.
 */
function makeManualClockRunner() {
  let nowMillis = 0;
  const nanos = () => BigInt(nowMillis) * BigInt(1_000_000);
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => nowMillis,
    currentTimeMillis: Effect.sync(() => nowMillis),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: () => Effect.never,
  };
  const runtime = ManagedRuntime.make(Layer.succeed(Clock.Clock)(clock));
  const runner: EffectRunner = {
    runFork: (effect, options) => runtime.runFork(effect, options),
    runPromiseExit: (effect, options) => runtime.runPromiseExit(effect, options),
    runSync: (effect) => runtime.runSync(effect),
  };
  return {
    runner,
    setTime: (millis: number) => { nowMillis = millis; },
    dispose: () => runtime.dispose(),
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

  it.each(['add', 'replace'] as const)('counts each %s using a shared resource and stops on overflow', async operation => {
    const native = createValidScriptValidationDraft();
    const script = native.entries[validationTestIds.scriptEntryId];
    if (script?.type !== 'script' || script.operation === 'replace') throw new Error('Expected script fixture');
    const code = `/*${'x'.repeat(WORKSHOP_ENTRY_SOURCE_MAX_BYTES - 2_000)}*/`;
    if (operation === 'replace') {
      native.entries[validationTestIds.scriptEntryId] = {
        type: 'script', operation, target: { packageId: 'daoyuan.core', entryId: 'daoyuan.script.counter' },
        patch: [{ op: 'replace', path: '/content', value: code }],
      };
      native.ordering.scriptOrder = [];
    } else {
      script.content.content = code;
    }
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
          ordering: { ...draft.ordering, worldbookOrder: [], regexOrder: [], scriptOrder: operation === 'add' ? entryIds : [] },
        },
      },
    };
    const onFailure = vi.fn();
    const report = await runValidationRuleset({ ...input, snapshot: oversized }, { onFailure });

    expect(report).toMatchObject({ status: 'failed', failure: { code: 'runner_input_invalid', retryable: false } });
    // The overflow is the content compiler's limit, not a tampered or unreadable resource.
    expect(onFailure).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }),
      expect.objectContaining({ code: 'runner_input_invalid' }),
    );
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
        return [entryId, { type: 'regex' as const, operation: 'add' as const, content }];
      })),
      ordering: { ...draft.ordering, worldbookOrder: [], regexOrder: entryIds, scriptOrder: [] },
    };
    const input = runInput(activeWorkshopValidationRuleset, createValidValidationSnapshot({ draft: native }));
    const storedEntries = input.snapshot.draft.data.entries;
    for (const entry of Object.values(storedEntries)) {
      if (entry.operation !== 'add' || !('source' in entry)) throw new Error('Expected resource reference');
      entry.name = 'Renamed';
    }
    const { snapshotHash } = encodeValidationSnapshotFixture(input.snapshot);
    const report = await runValidationRuleset({ ...input, snapshotHash });
    expect(report).toMatchObject({ status: 'completed', summary: { gate: 'passed', errorCount: 0 } });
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
    expect(encodeSubmissionCandidate(input.snapshot)).not.toBeNull();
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
    if (script?.type !== 'script' || script.operation === 'replace') throw new Error('Expected script fixture');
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
    expect(encodeSubmissionCandidate(input.snapshot)).toMatchObject({
      // The candidate keeps the script as a reference to the resource validation read.
      data: { entries: { [validationTestIds.scriptEntryId]: { type: 'script', name: 'Round counter' } } },
    });
  });

  it('reports a missing dependency beside the fields of an invalid entry', async () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry) || entry.operation === 'replace') throw new Error('Expected entity fixture');
    draft.dependencies = {};
    draft.summary = '';
    draft.entries[validationTestIds.entryId] = {
      ...entry,
      content: { ...entry.content, worldbook: { ...entry.content.worldbook, insertion_order: '01' } },
    };
    const report = await runValidationRuleset(runInput(
      activeWorkshopValidationRuleset,
      createValidValidationSnapshot({ draft }),
    ));

    expect(report).toMatchObject({ status: 'completed', summary: { gate: 'blocked' } });
    if (report.status !== 'completed') throw new Error('Expected completed report');
    expect(report.findings.map(({ code, locator }) => `${code} ${'pointer' in locator ? locator.pointer : ''}`)).toEqual(expect.arrayContaining([
      'dependency_required /dependencies',
      'submission_schema_invalid /summary',
      'submission_schema_invalid /content/worldbook/insertion_order',
    ]));
  });

  it('keeps version and resource errors blocking beside script warnings', async () => {
    const draft = createValidScriptValidationDraft();
    const script = draft.entries[validationTestIds.scriptEntryId];
    if (script?.type !== 'script' || script.operation === 'replace') throw new Error('Expected script fixture');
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
  });

  it('accepts an enabled character without its direct character-pool DLC dependency', async () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry) || entry.operation === 'replace') throw new Error('Expected entity fixture');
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

    expect(report).toMatchObject({ status: 'completed', summary: { errorCount: 0 } });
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
    draft.dependencies[WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId] = '^5.2.0';
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry) || entry.operation === 'replace') throw new Error('Expected entity fixture');
    draft.entries[validationTestIds.entryId] = {
      type: 'character',
      operation: 'add',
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
    draft.dependencies[WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId] = '^5.2.0';
    const entry = draft.entries[validationTestIds.entryId];
    if (!isWorkshopEntityEntry(entry) || entry.operation === 'replace') throw new Error('Expected entity fixture');
    draft.entries[validationTestIds.entryId] = {
      type,
      operation: 'add',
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
    const candidate = encodeSubmissionCandidate(input.snapshot);
    expect(candidate).toMatchObject({
      data: { package: { displayName: originalDisplayName } },
    });
  });

  it('reports every dependency of a Draft whose many dependencies do not resolve', async () => {
    const draft = createValidValidationDraft();
    const catalog = createValidTrustedCatalog();
    // No package reaches a core, so nothing resolves.
    const ids = Array.from({ length: 40 }, (_, index) => `dlc:daoyuan.orphan_${index + 100}`);
    const report = await runValidationRuleset(runInput(activeWorkshopValidationRuleset, createValidValidationSnapshot({
      draft: { ...draft, dependencies: Object.fromEntries(ids.map((id) => [id, '^1.0.0'])) },
      catalog: {
        ...catalog,
        packages: ids.map((id) => ({
          availability: 'available' as const, id, type: 'dlc' as const,
          releases: [{
            contentVersion: 1 as const, availability: 'available' as const, version: '1.0.0',
            artifactSha256: 'a'.repeat(64), blobIds: [], dependencies: { [id]: '^1.0.0' }, conflicts: {}, entries: [],
          }],
        })),
      },
    })));

    expect(report.status).toBe('completed');
    if (report.status !== 'completed') return;
    const finding = report.findings.find(({ code }) => code === 'dependency_graph_unresolvable');
    expect(finding?.relatedLocators.map(({ target }) => target.kind === 'relation' && target.targetId)).toEqual(ids);
    expect(report.summary.gate).toBe('blocked');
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
    const test = makeTestRunner();
    const evaluated = callCounter();
    const stalled = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.stalls',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => {
        evaluated.record();
        return new Promise(() => {});
      },
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'test-v1',
      rules: [{ definition: stalled, severity: 'error' }],
    });

    const onFailure = vi.fn(() => { throw new Error('diagnostics unavailable'); });
    const report = runValidationRuleset(runInput(registry), { ruleTimeoutMs: 5, onFailure, runner: test.runner });
    await evaluated.reached(1);
    await test.advance('5 millis');

    await expect(report).resolves.toMatchObject({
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
    await test.dispose();
  });

  it('applies one deadline to all scoped entries', async () => {
    const test = makeTestRunner();
    const evaluated = callCounter();
    const entryRule = defineRule<WorkshopDraftEntry, ValidationRuleFindingV1>({
      ruleId: 'test.scoped-deadline',
      ruleVersion: '1',
      target: 'entries',
      evaluate: () => {
        evaluated.record();
        return runPromise(Effect.sleep('30 millis').pipe(Effect.as([])), { runner: test.runner });
      },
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
    const report = runValidationRuleset(runInput(registry), {
      ruleTimeoutMs: 50,
      runner: test.runner,
    });

    // Each entry finishes within 50 ms; the two together do not.
    await evaluated.reached(1);
    await test.advance('30 millis');
    await evaluated.reached(2);
    await test.advance('30 millis');

    await expect(report).resolves.toMatchObject({
      status: 'failed',
      failure: {
        code: 'rule_execution_timed_out',
        failedRuleId: 'test.scoped-deadline',
        retryable: true,
      },
    });
    await test.dispose();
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
    const report = await runValidationRuleset(runInput(registry));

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
  });

  it('fails closed before rule work when the aggregate execution deadline expired', async () => {
    const test = makeTestRunner();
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
    await test.advance('1 minute');

    await expect(runValidationRuleset(runInput(registry), {
      aggregateDeadlineAt: new Date(30_000),
      runner: test.runner,
    })).resolves.toMatchObject({
      status: 'failed',
      failure: {
        code: 'rule_execution_timed_out',
        retryable: true,
        failedRuleId: 'test.aggregate-deadline',
      },
    });
    expect(evaluate).not.toHaveBeenCalled();
    await test.dispose();
  });

  it('reports a runner configuration it cannot use', async () => {
    const onFailure = vi.fn();
    await expect(runValidationRuleset(runInput(activeWorkshopValidationRuleset), {
      aggregateDeadlineAt: new Date(Number.NaN),
      onFailure,
    })).resolves.toMatchObject({ failure: { code: 'runner_input_invalid', retryable: false } });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(
      expect.any(TypeError),
      expect.objectContaining({ code: 'runner_input_invalid' }),
    );
  });

  it('gives a rule only what remains of the aggregate execution deadline', async () => {
    const test = makeTestRunner();
    const evaluated = callCounter();
    const stalled = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.outlives-aggregate',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => {
        evaluated.record();
        return new Promise(() => {});
      },
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'test-v1',
      rules: [{ definition: stalled, severity: 'error' }],
    });

    const report = runValidationRuleset(runInput(registry), {
      aggregateDeadlineAt: new Date(20),
      runner: test.runner,
    });
    await evaluated.reached(1);
    await test.advance('20 millis');

    await expect(report).resolves.toMatchObject({
      status: 'failed',
      failure: { code: 'rule_execution_timed_out', failedRuleId: 'test.outlives-aggregate' },
    });
    await test.dispose();
  });

  it('reports a timeout and observes rejection after synchronous work exceeds the budget', async () => {
    const clock = makeManualClockRunner();
    const blocking = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.blocks-event-loop',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => {
        clock.setTime(20);
        return Promise.reject(new Error('Rule rejected after exceeding its CPU budget'));
      },
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'test-v1',
      rules: [{ definition: blocking, severity: 'error' }],
    });

    await expect(runValidationRuleset(runInput(registry), { ruleTimeoutMs: 1, runner: clock.runner }))
      .resolves.toMatchObject({
        status: 'failed',
        failure: {
          code: 'rule_execution_timed_out',
          retryable: true,
          failedRuleId: 'test.blocks-event-loop',
        },
      });
    await clock.dispose();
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
