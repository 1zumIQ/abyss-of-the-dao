import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
} from './workflow';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a01';

/**
 * Frozen bytes of the v1 Workflow input/result writers. Both envelopes are
 * single-version lineages whose persisted branch has kept the same shape
 * since the shipped baseline.
 */
const frozenWorkflowInputV1 = `{"schemaVersion":1,"data":{"validationRunId":"${validationRunId}"}}`;
const frozenWorkflowResultCompletedV1 = `{"schemaVersion":1,"data":{"validationRunId":"${validationRunId}","status":"completed"}}`;
const frozenWorkflowResultFailedV1 = `{"schemaVersion":1,"data":{"validationRunId":"${validationRunId}","status":"failed"}}`;

describe('validation execution workflow envelopes', () => {
  it('reads frozen v1 workflow input bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(validationExecutionWorkflowInputCodec, frozenWorkflowInputV1);

    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data).toEqual({ validationRunId });
  });

  it('reads frozen v1 workflow result bytes for both statuses', () => {
    const completed = decodeFrozenBytes(
      validationExecutionWorkflowResultCodec,
      frozenWorkflowResultCompletedV1,
    );
    const failed = decodeFrozenBytes(
      validationExecutionWorkflowResultCodec,
      frozenWorkflowResultFailedV1,
    );

    expect(completed).toEqual({ schemaVersion: 1, data: { validationRunId, status: 'completed' } });
    expect(failed).toEqual({ schemaVersion: 1, data: { validationRunId, status: 'failed' } });
  });

  it('fails closed on future workflow envelope versions', () => {
    expect(validationExecutionWorkflowInputCodec.safeDecode({
      ...decodeFrozenBytes(validationExecutionWorkflowInputCodec, frozenWorkflowInputV1),
      schemaVersion: 2,
    }).success).toBe(false);
    expect(validationExecutionWorkflowResultCodec.safeDecode({
      ...decodeFrozenBytes(validationExecutionWorkflowResultCodec, frozenWorkflowResultFailedV1),
      schemaVersion: 2,
    }).success).toBe(false);
  });
});
