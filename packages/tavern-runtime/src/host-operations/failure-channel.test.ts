// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import {
  createSurfaceFailureReporter,
  forwardToWorkshopFailureReporter,
  WORKSHOP_FAILURE_REPORTER_KEY,
} from './failure-channel';
import { createHostFailureReport } from './report';

const failure = {
  operation: 'term widget install',
  error: new Error('index unavailable'),
  failureId: '0123456789abcdef0123456789abcdef',
};

/** A frame chain: the surface's own window, then its ancestors up to the top page. */
function frames(...windows: Record<PropertyKey, unknown>[]): Window {
  windows.forEach((frame, index) => {
    if (!('parent' in frame)) frame.parent = windows[index + 1] ?? frame;
  });
  return windows[0] as unknown as Window;
}

describe('Workshop failure reporter bridge', () => {
  it('hands the failure to the controller installed on an ancestor with the surface ID', () => {
    const bridge = vi.fn();
    forwardToWorkshopFailureReporter(frames({}, { [WORKSHOP_FAILURE_REPORTER_KEY]: bridge }), {
      ...failure,
      diagnostics: { creatorBuildId: '0123456789abcdef' },
    });

    expect(bridge).toHaveBeenCalledWith('term widget install', failure.error, undefined, {
      creatorBuildId: '0123456789abcdef',
      failureId: failure.failureId,
    });
  });

  it('stops at an ancestor it cannot read and keeps the failure local', () => {
    const bridge = vi.fn();
    const crossOrigin = {
      get parent(): Window {
        throw new DOMException('Blocked a frame', 'SecurityError');
      },
    };
    const start = frames({}, crossOrigin);

    expect(() => forwardToWorkshopFailureReporter(start, failure)).not.toThrow();
    expect(() => forwardToWorkshopFailureReporter(undefined, failure)).not.toThrow();
    expect(bridge).not.toHaveBeenCalled();
  });

  it('never lets a failing controller reach the surface', () => {
    const start = frames({ [WORKSHOP_FAILURE_REPORTER_KEY]: () => { throw new Error('controller defect'); } });

    expect(() => forwardToWorkshopFailureReporter(start, failure)).not.toThrow();
  });

  it.each([
    ['opening start', 'character creator opening start'],
    ['creator session', 'creator session'],
  ])('names the surface in %s only when the operation does not already', (operation, reported) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = vi.fn();
    try {
      const reporter = createSurfaceFailureReporter({
        label: 'DaoYuan Character Creator',
        surface: 'character creator',
        start: () => frames({ [WORKSHOP_FAILURE_REPORTER_KEY]: bridge }),
      });
      reporter(createHostFailureReport({ operation, traceId: failure.failureId, error: failure.error }));

      expect(bridge).toHaveBeenCalledWith(reported, failure.error, undefined, { failureId: failure.failureId });
      expect(consoleError).toHaveBeenCalledOnce();
    } finally {
      consoleError.mockRestore();
    }
  });
});
