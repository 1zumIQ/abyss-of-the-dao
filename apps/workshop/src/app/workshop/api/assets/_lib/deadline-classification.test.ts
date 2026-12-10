import { describe, expect, it } from 'vitest';

import { WorkshopAssetDeadlineExceeded } from '@daoyuan/assets/server/deadline';
import { WorkshopImageError } from '@daoyuan/domain/assets';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';

/** The platform deadline these errors replace: what `AbortSignal.timeout` aborted with. */
const platformTimeout = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');

describe('asset deadline failure classification', () => {
  it('records an expired asset deadline as the platform timeout it replaces', () => {
    const deadline = new WorkshopAssetDeadlineExceeded({ operation: 'blob_delete_verify', durationMs: 45_000 });

    expect(readRuntimeFailureFacts(deadline).errorType).toBe(readRuntimeFailureFacts(platformTimeout()).errorType);
    expect(readWorkshopFailurePhase(deadline).classification).toBe('network_timeout');
  });

  it('classifies a normalization failed by its upload window as before', () => {
    const wrap = (cause: unknown) => new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'The image could not be normalized safely',
      { cause },
    );
    const deadline = new WorkshopAssetDeadlineExceeded({ operation: 'image_upload_deadline', durationMs: 60_000 });

    expect(readWorkshopFailurePhase(wrap(deadline))).toEqual(readWorkshopFailurePhase(wrap(platformTimeout())));
    expect(readRuntimeFailureFacts(wrap(deadline)).errorType).toBe(readRuntimeFailureFacts(wrap(platformTimeout())).errorType);
  });
});
