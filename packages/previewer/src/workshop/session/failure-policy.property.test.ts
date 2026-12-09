import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  boundedWorkshopTavernEvidenceId,
  workshopTavernApplyPlanFailureReasonsV1,
  workshopTavernApplyPlanRecoveryV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';
import { WorkshopTavernApplyPlanError } from '@daoyuan/previewer/workshop/client/errors';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';

import { workshopPreviewUiFailureDetails } from './failure-details';
import { classifyWorkshopPreviewFailure } from './failure-policy';

/** A single-token label the copied report admits (shared failure-report contract). */
const REPORT_LABEL = /^[A-Za-z0-9_.:-]{1,128}$/u;
/** `plan-contract-invalid` is the internal fallback and is presented as an engine failure. */
const CONCRETE_REASONS = workshopTavernApplyPlanFailureReasonsV1
  .filter((reason) => reason !== 'plan-contract-invalid');

describe('Tavern apply-plan rejection reporting', () => {
  it('for every plan rejection reason, reports its own copyable code and records nothing sent to Tavern', () => {
    const codes = new Set<string>();
    for (const reason of workshopTavernApplyPlanFailureReasonsV1) {
      const result = classifyWorkshopPreviewFailure(new WorkshopTavernApplyPlanError('plan-invalid', reason, {
        subject: { packageId: 'mod:daoyuan.example', entryId: null },
      }));
      const code = result.report?.projection.code ?? '';

      expect(code).toMatch(REPORT_LABEL);
      expect(result.report?.outcome).toBe('not_submitted');
      expect(result.report?.projection.reason).toBe(reason);
      // A new check is offered only when it can load what the rejected check lacked.
      if (reason !== 'plan-contract-invalid') {
        expect(result.ui?.error.retryable).toBe(workshopTavernApplyPlanRecoveryV1(reason) === 'recheck');
      }
      codes.add(code);
    }
    expect(codes.size).toBe(workshopTavernApplyPlanFailureReasonsV1.length);
  });

  it('keeps any bounded package and entry ID in the copied report', () => {
    const idCharacter = fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789_.:-'.split(''));
    const id = fc.string({ unit: idCharacter, minLength: 1, maxLength: 400 });
    fc.assert(fc.property(fc.constantFrom(...CONCRETE_REASONS), id, id, (reason, rawPackageId, rawEntryId) => {
      const packageId = boundedWorkshopTavernEvidenceId(rawPackageId);
      const entryId = boundedWorkshopTavernEvidenceId(rawEntryId);
      const result = classifyWorkshopPreviewFailure(new WorkshopTavernApplyPlanError('plan-invalid', reason, {
        subject: { packageId, entryId },
      }));
      const lines = formatWorkshopLocalPreviewFailureDetails([
        workshopPreviewUiFailureDetails(result.ui!.error),
      ]).split('\n');

      expect(lines).toContain(`Package: ${packageId}`);
      expect(lines).toContain(`Entry: ${entryId}`);
    }), { numRuns: 200, seed: 0x1d_c0de });
  });
});
