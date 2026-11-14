import { describe, expect, it, vi } from 'vitest';

import {
  projectWorkshopAuthoringReadModelError,
  workshopAuthoringEditorPageRequest,
  WorkshopAuthoringReadModelError,
} from './read-model';

describe('authoring editor page request', () => {
  it('selects an entry on the entries page and a style path on the assets page', () => {
    expect(workshopAuthoringEditorPageRequest('entries', 'entry_1')).toEqual({ section: 'entries', entryId: 'entry_1' });
    expect(workshopAuthoringEditorPageRequest('assets', 'assets/theme.css'))
      .toEqual({ section: 'assets', path: 'assets/theme.css' });
    expect(workshopAuthoringEditorPageRequest('readme', 'ignored')).toEqual({ section: 'readme' });
  });
});

describe('authoring read model error projection', () => {
  it.each(['AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'AUTHORING_SECTION_TOO_LARGE'] as const)(
    'projects the authentic %s classification without private error details', (code) => {
      expect(projectWorkshopAuthoringReadModelError(
        new WorkshopAuthoringReadModelError(code, 'private draft content'),
      )).toEqual({ kind: 'WorkshopAuthoringReadModelError', code });
    },
  );

  it.each([null, undefined, 'private thrown value', new Error('private error')])(
    'safely projects an unknown thrown value %#', (error) => {
      expect(projectWorkshopAuthoringReadModelError(error)).toEqual({ kind: 'UnknownFailure' });
    },
  );

  it('rejects a forged prototype without reading its getters', () => {
    const getter = vi.fn(() => { throw new Error('must not inspect forged properties'); });
    const forged = Object.create(WorkshopAuthoringReadModelError.prototype, {
      code: { get: getter },
      name: { get: getter },
      message: { get: getter },
    });

    expect(projectWorkshopAuthoringReadModelError(forged)).toEqual({ kind: 'UnknownFailure' });
    expect(getter).not.toHaveBeenCalled();
  });

  it('rejects a proxy around an authentic error without invoking its traps', () => {
    const trap = vi.fn(() => { throw new Error('must not inspect proxy'); });
    const proxy = new Proxy(new WorkshopAuthoringReadModelError(
      'AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'private draft content',
    ), { get: trap, getPrototypeOf: trap });

    expect(projectWorkshopAuthoringReadModelError(proxy)).toEqual({ kind: 'UnknownFailure' });
    expect(trap).not.toHaveBeenCalled();
  });

  it('safely rejects a revoked proxy', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(projectWorkshopAuthoringReadModelError(proxy)).toEqual({ kind: 'UnknownFailure' });
  });
});
