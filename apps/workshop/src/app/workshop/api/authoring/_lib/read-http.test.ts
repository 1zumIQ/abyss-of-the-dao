import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkshopAuthoringReadModelError } from '@daoyuan/editor/authoring/server/read-model';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { respondAuthoringRead } from './read-http';

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('authoring read failure projection', () => {
  it.each(['AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'AUTHORING_SECTION_TOO_LARGE'] as const)(
    'reports the safe owner classification for %s without changing the public response', async (code) => {
      const report = vi.fn();
      installWorkshopFailureReporter(report);
      const response = await respondAuthoringRead(
        'read_basic',
        new Request('https://example.test/workshop/api/drafts/draft/basic'),
        async () => { throw new WorkshopAuthoringReadModelError(code, 'private draft content'); },
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
      expect(report.mock.calls[0]?.[1]).toMatchObject({
        errorProjection: { kind: 'WorkshopAuthoringReadModelError', code },
      });
      expect(JSON.stringify(report.mock.calls[0]?.[1])).not.toContain('private draft content');
    },
  );
});
