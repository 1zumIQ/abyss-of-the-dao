import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  boundedWorkshopTavernEvidenceId,
  workshopTavernApplyEvidenceOmissionSchemaV1,
  workshopTavernApplyEvidenceOmissionV1,
  workshopTavernApplyPlanFailureSubjectSchemaV1,
} from './tavern-apply-rejection';

/** The evidence ID bound of apply-plan evidence (shipped in Worker reply v2). */
const EVIDENCE_ID_LENGTH = 128;

const anyText = fc.oneof(
  fc.string({ maxLength: 160 }),
  fc.string({ unit: 'grapheme', minLength: 100, maxLength: 200 }),
  fc.integer({ min: EVIDENCE_ID_LENGTH - 3, max: EVIDENCE_ID_LENGTH + 3 }).map((length) => 'x'.repeat(length)),
);

describe('Tavern apply-plan evidence bounds', () => {
  it('bounds any ID to the evidence schema, keeping short IDs and marking cut ones', () => {
    fc.assert(fc.property(anyText.filter((value) => value.length > 0), (value) => {
      const bounded = boundedWorkshopTavernEvidenceId(value);

      expect(workshopTavernApplyPlanFailureSubjectSchemaV1.safeParse({ packageId: bounded, entryId: bounded }).success)
        .toBe(true);
      expect(boundedWorkshopTavernEvidenceId(bounded)).toBe(bounded);
      if (value.length <= EVIDENCE_ID_LENGTH) {
        expect(bounded).toBe(value);
      } else {
        expect(bounded).toHaveLength(EVIDENCE_ID_LENGTH);
        expect(bounded.endsWith('...')).toBe(true);
        expect(value.startsWith(bounded.slice(0, -3))).toBe(true);
      }
    }), { numRuns: 200, seed: 0xb0_0d1d });
  });

  it('describes any schema failure as a valid omission without copying its values', () => {
    const segment = fc.oneof(
      fc.string({ maxLength: 40 }),
      fc.string({ unit: 'grapheme', maxLength: 20 }),
      fc.nat({ max: 1_000 }),
      fc.constant(Symbol('key')),
    );
    const issue = fc.record({
      path: fc.array(segment, { maxLength: 60 }),
      message: fc.constant('secret-issue-text'),
    });
    const evidence = fc.oneof(
      fc.constantFrom('regex-identity', 'entry-inventory', 'input-unavailable', 'unknown-kind')
        .map((kind) => ({ kind, value: 'secret-evidence-value' })),
      fc.anything(),
    );
    fc.assert(fc.property(evidence, fc.array(issue, { maxLength: 20 }), (input, issues) => {
      const error = new z.ZodError(issues.map(({ path, message }) => ({ code: 'custom' as const, path, message, input })));
      const omission = workshopTavernApplyEvidenceOmissionV1(input, error);

      expect(workshopTavernApplyEvidenceOmissionSchemaV1.safeParse(omission).success).toBe(true);
      expect(JSON.stringify(omission)).not.toMatch(/secret/u);
    }), { numRuns: 200, seed: 0x0a155 });
  });
});
