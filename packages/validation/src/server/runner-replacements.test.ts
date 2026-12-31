import { describe, expect, it, vi } from 'vitest';

import type { WorkshopEntryPatch, WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import {
  createStoredValidationSnapshot,
  createValidValidationDraft,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import {
  activeWorkshopValidationRuleset,
  createWorkshopReplacementOriginals,
  prepareSubmissionReplacements,
  type WorkshopReplacementOriginal,
  type WorkshopValidationRuleInput,
} from '@daoyuan/rules/submission';
import { analyzeSnapshotResourceReferences } from '@daoyuan/rules/submission/resource-analysis';
import { defineRuleset } from '@daoyuan/rule-engine/engine';
import type { ValidationRuleFindingV1 } from '@daoyuan/rules/findings';

import { encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import { decodeValidationSnapshot } from './canonical';
import type { ValidationReplacementOriginalReader } from './replacement-originals';
import { runValidationRuleset } from './runner';
import { encodeSubmissionCandidate } from './submission-projection';

const target: WorkshopEntryPatchTarget = {
  packageId: 'daoyuan.core',
  entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].sourceEntryId,
};
const replacementId = 'entry_01890d57-02d8-7cc1-98a1-12345678e001';

const originalRegex = {
  id: '7d7c3c1e-5b2a-4f0e-9c1d-2a3b4c5d6e7f',
  scriptName: 'Pool slot',
  disabled: false,
  runOnEdit: false,
  findRegex: '/\\[POOL\\]/gu',
  trimStrings: [],
  replaceString: 'original',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: true,
  promptOnly: false,
};

function replacementRunInput(
  replacementOriginals?: ValidationReplacementOriginalReader,
  patchTarget = target,
  patch: WorkshopEntryPatch = [{ op: 'replace', path: '/replaceString', value: 'patched' }],
) {
  const draft = createValidValidationDraft();
  draft.entries[replacementId] = {
    type: 'regex',
    operation: 'replace',
    target: patchTarget,
    patch,
  };
  const { snapshot, store } = createStoredValidationSnapshot(createValidValidationSnapshot({ draft }));
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    snapshot,
    snapshotHash: encodeValidationSnapshotFixture(snapshot).snapshotHash,
    registry: activeWorkshopValidationRuleset,
    entryContent: store.resolver,
    ...(replacementOriginals === undefined ? {} : {
      replacementOriginals: {
        createReader: () => replacementOriginals,
        prepare: prepareSubmissionReplacements,
        create: createWorkshopReplacementOriginals,
      },
    }),
  };
}

const replacementFindings = (findings: readonly Readonly<{ ruleId: string; code: string }>[]) => (
  findings.filter(({ ruleId }) => ruleId === 'entry.replacement').map(({ code }) => code)
);

describe('validation runner replacement originals', () => {
  it('shares the passing resource analysis with the frozen candidate and keeps the patch as a reference', async () => {
    const input = replacementRunInput(async () => ({ kind: 'regex', ownerVersion: '5.2.0', content: originalRegex }));
    const stored = encodeValidationSnapshotFixture(input.snapshot);
    const snapshot = decodeValidationSnapshot(stored.envelope, stored, true).envelope.data;
    let analysis: ReturnType<typeof analyzeSnapshotResourceReferences> | undefined;
    const registry = defineRuleset<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
      rulesetVersion: 'test-v1',
      rules: [{
        severity: 'error',
        definition: {
          ruleId: 'test.resources', ruleVersion: '1', target: 'resources',
          evaluate(ruleInput) {
            analysis = analyzeSnapshotResourceReferences(ruleInput);
            return analysis.findings;
          },
        },
      }],
    });

    await runValidationRuleset({ ...input, registry, snapshot });

    expect(analyzeSnapshotResourceReferences(snapshot)).toBe(analysis);
    expect(encodeSubmissionCandidate(snapshot)?.data.entries[replacementId]).toMatchObject({
      operation: 'replace', source: { kind: 'draft_private' },
    });
  });

  it('reads every original before the rules and evaluates the patch against it', async () => {
    const reader = vi.fn<ValidationReplacementOriginalReader>(async (request) => {
      expect(request).toEqual({ target, ownerVersion: '5.2.0' });
      return { kind: 'regex', ownerVersion: '5.2.0', content: originalRegex } satisfies WorkshopReplacementOriginal;
    });

    const report = await runValidationRuleset(replacementRunInput(reader));

    expect(reader).toHaveBeenCalledTimes(1);
    expect(report.status).toBe('completed');
    if (report.status !== 'completed') return;
    expect(replacementFindings(report.findings)).toEqual([]);
  });

  it('admits a long list of appends and blocks a short patch that keeps doubling the entry', async () => {
    const read: ValidationReplacementOriginalReader = async () => ({ kind: 'regex', ownerVersion: '5.2.0', content: originalRegex });
    const codes = async (patch: WorkshopEntryPatch) => {
      const report = await runValidationRuleset(replacementRunInput(read, target, patch));
      return report.status === 'completed' ? replacementFindings(report.findings) : report;
    };
    expect(await codes([
      { op: 'replace', path: '/replaceString', value: 'patched' },
      ...Array.from({ length: 600 }, (_, index) => ({ op: 'add' as const, path: '/trimStrings/-', value: `trim ${index}` })),
    ])).toEqual([]);
    expect(await codes(Array.from({ length: 32 }, (_, index) => ({ op: 'copy', from: '', path: `/copy${index}` }))))
      .toEqual(['replacement_patch_operation_failed']);
  });

  it('reports a missing target without attempting to read its original', async () => {
    const reader = vi.fn<ValidationReplacementOriginalReader>();
    const report = await runValidationRuleset(replacementRunInput(reader, {
      ...target, entryId: 'daoyuan.regex.unknown',
    }));
    expect(reader).not.toHaveBeenCalled();
    expect(report).toMatchObject({
      status: 'completed',
      findings: expect.arrayContaining([expect.objectContaining({ code: 'replacement_target_missing' })]),
      summary: { gate: 'blocked' },
    });
  });

  it('blocks a replacement whose original cannot be supplied', async () => {
    const report = await runValidationRuleset(replacementRunInput(
      async () => ({ unavailable: 'the card source of 5.2.0 is not registered' }),
    ));

    expect(report.status).toBe('completed');
    if (report.status !== 'completed') return;
    expect(replacementFindings(report.findings)).toEqual(['replacement_original_unavailable']);
    expect(report.summary.gate).toBe('blocked');
  });

  it('blocks every replacement when no reader is configured', async () => {
    const report = await runValidationRuleset(replacementRunInput());

    expect(report.status).toBe('completed');
    if (report.status !== 'completed') return;
    expect(replacementFindings(report.findings)).toEqual(['replacement_original_unavailable']);
  });

  it('retries the run when reading an original fails', async () => {
    const onFailure = vi.fn();
    const report = await runValidationRuleset(
      replacementRunInput(async () => { throw new Error('storage unavailable'); }),
      { onFailure },
    );

    expect(report).toMatchObject({
      status: 'failed',
      failure: { code: 'runner_input_invalid', retryable: true },
    });
    expect(onFailure).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'storage unavailable' }),
      expect.objectContaining({ code: 'runner_input_invalid' }),
    );
  });
});
