import { describe, expect, it } from 'vitest';

import {
  resolveWorkshopRuntimeEnvironment,
} from './workshop-runtime-environment';
import {
  resolveWorkshopEmbedMode,
} from '@/modules/shell/ui/useWorkshopEmbedMode';

describe('Workshop runtime environment', () => {
  it('derives independent/embed placement from one stable frame boundary', () => {
    const topLevel = {} as Pick<Window, 'parent'>;
    Object.assign(topLevel, { parent: topLevel });
    const iframe = {
      parent: { postMessage: () => undefined },
    } as unknown as Pick<Window, 'parent'>;

    expect(resolveWorkshopEmbedMode(topLevel)).toBe('independent');
    expect(resolveWorkshopEmbedMode(iframe)).toBe('embed');
    expect(resolveWorkshopEmbedMode(undefined)).toBe('independent');
  });

  it('never exposes a Tavern-ready marker on an independent surface', () => {
    const topLevel = {} as Pick<Window, 'parent'>;
    Object.assign(topLevel, { parent: topLevel });
    const ready = {
      status: 'ready' as const,
      releaseId: 'release-1',
      generation: 1,
      dismissible: true,
    };

    expect(resolveWorkshopRuntimeEnvironment({
      source: topLevel,
      tavern: ready,
    })).toEqual({
      surface: 'independent',
      tavern: { status: 'unavailable' },
    });
    expect(resolveWorkshopRuntimeEnvironment({
      source: {
        parent: {},
      } as Pick<Window, 'parent'>,
      tavern: ready,
    })).toEqual({
      surface: 'embed',
      tavern: ready,
    });
  });
});
