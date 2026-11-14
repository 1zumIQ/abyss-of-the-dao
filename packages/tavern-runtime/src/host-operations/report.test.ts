import { describe, expect, it } from 'vitest';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import { readHostFailureEvidence, reportedCauses } from './report';

describe('host failure report chain', () => {
  it('reads host facts from the error and every cause its report covers', () => {
    const origin = Object.assign(new Error('timed out'), { hostOperation: 'getWorldbook', timeoutMs: 30_000 });
    let reported: Error = origin;
    for (let index = 0; index < REPORTED_FAILURE_LIMITS.causes; index += 1) {
      reported = new Error(`wrapper ${index}`, { cause: reported });
    }
    expect(readHostFailureEvidence(reported)).toEqual({ hostOperation: 'getWorldbook', timeoutMs: 30_000 });
    expect(reportedCauses(reported)).toHaveLength(REPORTED_FAILURE_LIMITS.causes + 1);

    const beyond = new Error('beyond', { cause: reported });
    expect(readHostFailureEvidence(beyond)).toEqual({});
    expect(reportedCauses(beyond)).not.toContain(origin);
  });
});
