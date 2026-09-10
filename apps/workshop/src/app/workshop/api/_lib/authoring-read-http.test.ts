import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkshopAuthoringReadModelError } from '@/modules/authoring/server/read-model';
import { installWorkshopFailureReporter } from '@/platform/observability/server/reporter';
import { reportAuthoringReadError } from './authoring-read-http';

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('authoring read failure projection', () => {
  it('keeps a forged read error unavailable without inspecting its code', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const getter = vi.fn(() => { throw new Error('must not read forged code'); });
    const forged = Object.create(WorkshopAuthoringReadModelError.prototype, {
      code: { get: getter },
    });
    const response = reportAuthoringReadError(
      forged, 'read_basic', new Request('https://example.test/workshop/api/drafts/draft/basic'),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
    expect(report.mock.calls[0]?.[1]).toMatchObject({ errorProjection: { kind: 'UnknownFailure' } });
    expect(getter).not.toHaveBeenCalled();
  });

  it.each(['AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'AUTHORING_SECTION_TOO_LARGE'] as const)(
    'reports the safe owner classification for %s without changing the public response', async (code) => {
      const report = vi.fn();
      installWorkshopFailureReporter(report);
      const response = reportAuthoringReadError(
        new WorkshopAuthoringReadModelError(code, 'private draft content'),
        'read_basic', new Request('https://example.test/workshop/api/drafts/draft/basic'),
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
