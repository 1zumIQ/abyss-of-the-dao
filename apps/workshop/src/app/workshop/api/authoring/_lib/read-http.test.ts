import { afterEach, describe, expect, it } from 'vitest';
import { WorkshopAuthoringReadModelError } from '@daoyuan/editor/authoring/server/read-model';
import {
  capturedWorkshopFailures,
  installCapturingWorkshopReporter,
  resetCapturedWorkshopFailures,
} from '@daoyuan/workshop-observability/testing';
import { respondAuthoringRead } from './read-http';

afterEach(() => resetCapturedWorkshopFailures());

describe('authoring read failure projection', () => {
  it.each(['AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'AUTHORING_SECTION_TOO_LARGE'] as const)(
    'reports the safe owner classification for %s without changing the public response', async (code) => {
      installCapturingWorkshopReporter();
      const response = await respondAuthoringRead(
        'read_basic',
        new Request('https://example.test/workshop/api/drafts/draft/basic'),
        async () => { throw new WorkshopAuthoringReadModelError(code, 'private draft content'); },
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
      const [report] = capturedWorkshopFailures();
      expect(report?.failure?.error).toEqual({ kind: 'WorkshopAuthoringReadModelError', code });
      expect(JSON.stringify(report?.failure)).not.toContain('private draft content');
    },
  );
});
