import { describe, expect, it } from 'vitest';

import {
  cloudflareValidationWorkflowInstanceId,
  cloudflareWorkflowInstanceId,
  isCloudflareValidationWorkflowInstanceOf,
} from './workflow-instance-id';

describe('Cloudflare Workflow instance IDs', () => {
  it('maps durable business IDs to provider-safe readable IDs', () => {
    const businessId = '019fc38b-be1a-7018-84c3-142030d9be3e';

    expect(cloudflareWorkflowInstanceId('validation', businessId))
      .toBe(`validation-${businessId}`);
    expect(cloudflareWorkflowInstanceId('publication', businessId))
      .toBe(`publication-${businessId}`);
    expect(cloudflareWorkflowInstanceId('script-review', businessId))
      .toBe(`script-review-${businessId}`);
    expect(cloudflareValidationWorkflowInstanceId(
      businessId,
      '019fc38b-be1a-7018-84c3-142030d9be3f',
    )).toBe(
      `validation-${businessId}-019fc38b-be1a-7018-84c3-142030d9be3f`,
    );
  });

  it('recognizes only dispatch instances of the same validation run', () => {
    const validationRunId = '019fc38b-be1a-7018-84c3-142030d9be3e';
    const instanceId = cloudflareValidationWorkflowInstanceId(
      validationRunId,
      '019fc38b-be1a-7018-84c3-142030d9be3f',
    );

    expect(isCloudflareValidationWorkflowInstanceOf(instanceId, validationRunId))
      .toBe(true);
    expect(isCloudflareValidationWorkflowInstanceOf(
      instanceId,
      '019fc38b-be1a-7018-84c3-142030d9be40',
    )).toBe(false);
  });

  it.each(['contains:colon', '', 'x'.repeat(100)])(
    'rejects an invalid provider boundary value: %s',
    (businessId) => {
      expect(() => cloudflareWorkflowInstanceId('validation', businessId))
        .toThrow(TypeError);
    },
  );
});
