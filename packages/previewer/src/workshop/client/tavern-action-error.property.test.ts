import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import {
  workshopTavernFailureDiagnosticSchemaV6,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernFailureEvidenceV3,
} from '@daoyuan/domain/tavern';

import { WorkshopTavernBridgeActionError, type WorkshopTavernBridgeOperation } from './errors';
import {
  presentWorkshopTavernActionError,
} from './tavern-action-error';
import { shouldReportWorkshopTavernActionError, workshopTavernStateChange } from './tavern-diagnostics';

type ControllerCode = WorkshopTavernBridgeActionError['controllerCode'];

// `satisfies` makes the type checker fail when a code or action is added and not listed here.
const CONTROLLER_CODES = Object.keys({
  'apply-outcome-unknown': true,
  busy: true,
  cancelled: true,
  'host-incompatible': true,
  'input-invalid': true,
  'ownership-ambiguous': true,
  'partial-apply': true,
  replay: true,
  'session-invalid': true,
  stale: true,
  'verification-failed': true,
  'write-failed': true,
} satisfies Record<ControllerCode, true>) as ControllerCode[];
const ACTIONS = Object.keys({
  capture: true,
  prepare: true,
  apply: true,
  cancel: true,
  inspect: true,
  'prepare-maintenance': true,
  'prepare-reset': true,
  'prepare-global-reset': true,
  'apply-maintenance': true,
} satisfies Record<WorkshopTavernBridgeOperation, true>) as WorkshopTavernBridgeOperation[];

const { shape } = workshopTavernFailureDiagnosticSchemaV6;
const STAGES = shape.stage.options;
const FIELDS = shape.field.unwrap().options;
const REASONS = shape.reason.unwrap().options;

const UNFILLED_PLACEHOLDER = /\{[A-Za-z]+\}/u;

function expectPresentable(action: WorkshopTavernBridgeOperation, error: WorkshopTavernBridgeActionError): void {
  for (const locale of SUPPORTED_LOCALES) {
    const message = presentWorkshopTavernActionError(action, error, locale);
    expect(message.trim()).not.toBe('');
    expect(message).not.toMatch(UNFILLED_PLACEHOLDER);
  }
}

describe('Tavern action failure presentation', () => {
  it('for every controller code, partial flag, stage and reason, presents a complete message and a safe state outcome', () => {
    const diagnostics: (WorkshopTavernFailureDiagnostic | undefined)[] = [
      undefined,
      ...STAGES.flatMap((stage) => [
        { stage },
        ...REASONS.map((reason) => ({ stage, field: 'worldbook' as const, reason })),
      ]),
    ];
    for (const code of CONTROLLER_CODES) {
      for (const partial of [false, true]) {
        for (const diagnostic of diagnostics) {
          const error = new WorkshopTavernBridgeActionError(code, partial, diagnostic);
          expectPresentable('apply', error);
          expect(typeof shouldReportWorkshopTavernActionError(error)).toBe('boolean');

          const outcome = workshopTavernStateChange(error);
          // A failure that may have written is never shown as leaving Tavern untouched.
          if (partial || code === 'apply-outcome-unknown') expect(outcome).not.toBe('not-modified');
          else expect(outcome).toBe('not-modified');
        }
      }
    }
  });

  it('for every action and diagnostic field, presents a complete message', () => {
    for (const action of ACTIONS) {
      for (const field of [undefined, ...FIELDS]) {
        for (const code of ['verification-failed', 'partial-apply'] as const) {
          expectPresentable(action, new WorkshopTavernBridgeActionError(code, code === 'partial-apply', {
            stage: 'apply-final-verification',
            ...(field === undefined ? {} : { field }),
            reason: 'size-limit-exceeded',
          }));
        }
      }
    }
  });
});

type Persistence = NonNullable<WorkshopTavernFailureEvidenceV3['persistence']>;
type Verification = NonNullable<WorkshopTavernFailureEvidenceV3['verification']>;
type Completion = Extract<Persistence, { status: 'recorded' }>['completion'];

const COMPLETIONS = Object.keys({
  'not-submitted': true,
  confirmed: true,
  'partial-confirmed': true,
  'partial-unknown': true,
  unknown: true,
} satisfies Record<Completion, true>) as Completion[];
const PERSISTENCE: (Persistence | undefined)[] = [
  undefined,
  { status: 'omitted', reason: 'schema-invalid', issueCount: 1 },
  ...COMPLETIONS.map((completion): Persistence => ({
    status: 'recorded',
    confirmedWriteCount: completion === 'not-submitted' || completion === 'unknown' ? 0 : 1,
    completion,
    writes: [],
    omittedWriteCount: 0,
  })),
];
const VERIFICATION: (Verification | undefined)[] = [
  undefined,
  { status: 'not-reached' },
  { status: 'mismatch', slot: 'primary-worldbooks' },
  { status: 'failed' },
];
/** Host completions that admit some write did not take effect, or may not have. */
const INCOMPLETE: ReadonlySet<Completion> = new Set(['partial-confirmed', 'partial-unknown', 'unknown']);
const COMMITTED = new Set(['written', 'written-unverified']);

describe('Tavern state outcome with host write evidence', () => {
  it('for every code, partial flag, diagnostic, write completion and verification, never claims a write set it does not know was completed', () => {
    const diagnostics: (WorkshopTavernFailureDiagnostic | undefined)[] = [
      undefined,
      ...STAGES.flatMap((stage) => [{ stage }, { stage, reason: 'readback-mismatch' as const }]),
    ];
    for (const code of CONTROLLER_CODES) {
      for (const partial of [false, true]) {
        for (const diagnostic of diagnostics) {
          for (const persistence of PERSISTENCE) {
            for (const verification of VERIFICATION) {
              const evidence: WorkshopTavernFailureEvidenceV3 | null = persistence === undefined && verification === undefined
                ? null
                : {
                  ...(persistence === undefined ? {} : { persistence }),
                  ...(verification === undefined ? {} : { verification }),
                };
              const error = new WorkshopTavernBridgeActionError(code, partial, diagnostic, 'action', evidence);
              const outcome = workshopTavernStateChange(error);
              const finalStage = diagnostic?.stage === 'apply-final-verification';

              if (partial || code === 'apply-outcome-unknown') expect(outcome).not.toBe('not-modified');
              else expect(outcome).toBe('not-modified');
              if (!partial || outcome === null) continue;
              // A partial apply whose final readback differs from the target holds a
              // known change, not a commit (hosts send this reason only with partial-apply).
              if (code === 'partial-apply' && finalStage && diagnostic?.reason === 'readback-mismatch') {
                expect(COMMITTED.has(outcome)).toBe(false);
              }
              // Writes that stopped before final verification are never shown as the full write set.
              if (verification?.status === 'not-reached' && !finalStage) expect(COMMITTED.has(outcome)).toBe(false);
              if (persistence?.status === 'recorded' && INCOMPLETE.has(persistence.completion)) {
                expect(COMMITTED.has(outcome)).toBe(false);
              }
            }
          }
        }
      }
    }
  });
});
