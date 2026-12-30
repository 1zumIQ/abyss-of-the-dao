import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
  isModalNavigationPendingStale,
  readModalCloseToPath,
  readModalNavigationPendingPath,
  readModalNavigationState,
  requestedModalSearch,
  writeModalNavigationState,
} from "./modal-history";

const DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';

function expectFrozenDepth(raw: string, depth: number): void {
  window.sessionStorage.clear();
  window.sessionStorage.setItem(DEPTH_STORAGE_KEY, raw);
  expect(readModalNavigationState().depth).toBe(depth);
}

function expectFrozenSession(raw: string, session: {
  currentPath: string;
  pathStack: string[];
} | null): void {
  window.sessionStorage.clear();
  window.sessionStorage.setItem(SESSION_STORAGE_KEY, raw);
  expect(readModalNavigationState().session).toEqual(session);
}

describe('modal navigation storage readers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('preserves stored navigation when legacy normalization cannot persist', () => {
    const stored = {
      [DEPTH_STORAGE_KEY]: '2',
      [SESSION_STORAGE_KEY]: '"/characters/2"',
      daoyuan_modal_navigation_pending_path: '/characters/2',
      daoyuan_modal_navigation_pending_at: '1000',
      daoyuan_modal_close_to_path: '/changelog',
    };
    for (const [key, raw] of Object.entries(stored)) window.sessionStorage.setItem(key, raw);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    });

    expect(readModalNavigationState()).toEqual({
      depth: 2,
      session: { currentPath: '/characters/2', pathStack: ['/characters/2'] },
    });
    expect(readModalNavigationPendingPath()).toBe('/characters/2');
    expect(isModalNavigationPendingStale(1001)).toBe(false);
    expect(readModalCloseToPath()).toBe('/changelog');
    for (const [key, raw] of Object.entries(stored)) expect(window.sessionStorage.getItem(key)).toBe(raw);
  });

  it('decodes the shipped scalar depth bytes as frozen literals and lazily normalizes them', () => {
    // Frozen bytes of the pre-envelope and v1 envelope sessionStorage writers.
    expectFrozenDepth('"12"', 12);
    expect(JSON.parse(window.sessionStorage.getItem(DEPTH_STORAGE_KEY) ?? ''))
      .toEqual({ schemaVersion: 1, data: 12 });

    expectFrozenDepth('12', 12);
    expect(JSON.parse(window.sessionStorage.getItem(DEPTH_STORAGE_KEY) ?? ''))
      .toEqual({ schemaVersion: 1, data: 12 });

    expectFrozenDepth('{"schemaVersion":1,"data":12}', 12);
    expect(window.sessionStorage.getItem(DEPTH_STORAGE_KEY))
      .toBe('{"schemaVersion":1,"data":12}');
  });

  it('decodes the shipped legacy and current session bytes as frozen literals', () => {
    const currentSession = {
      currentPath: '/characters/2',
      pathStack: ['/characters/2'],
    };

    expectFrozenSession('"/characters/2"', currentSession);
    expect(JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY) ?? ''))
      .toEqual({ schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION, data: currentSession });

    expectFrozenSession('{"currentPath":"/characters/2","pathStack":["/characters/2","/characters/3"]}', {
      currentPath: '/characters/2',
      pathStack: ['/characters/2', '/characters/3'],
    });

    expectFrozenSession('{"schemaVersion":1,"currentPath":"/characters/2","pathStack":["/characters/2"]}', currentSession);
    expect(JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY) ?? ''))
      .toEqual({ schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION, data: currentSession });

    expectFrozenSession('{"schemaVersion":1,"currentPath":"/characters/2"}', currentSession);

    const frozenSessionV2Json =
      '{"schemaVersion":2,"data":{"currentPath":"/characters/2","pathStack":["/characters/2"]}}';
    expectFrozenSession(frozenSessionV2Json, currentSession);
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).toBe(frozenSessionV2Json);
  });

  it('drops sessions and depths written by unsupported future versions', () => {
    expectFrozenSession('{"schemaVersion":3,"data":{"currentPath":"/characters/2","pathStack":["/characters/2"]}}', null);
    expectFrozenSession('{"schemaVersion":3,"currentPath":"/characters/2","data":{"currentPath":"/characters/2","pathStack":["/characters/2"]}}', null);
    expectFrozenDepth('{"schemaVersion":2,"data":12}', 0);
  });
});

describe('the query a linked navigation asked for', () => {
  const requested = '/embed/v53/characters/2?portrait=male';
  const arrive = (sessionPath: string) => {
    window.sessionStorage.clear();
    writeModalNavigationState(1, { currentPath: sessionPath, pathStack: ['/embed/v53/characters/1', sessionPath] }, requested);
  };
  afterEach(() => { window.sessionStorage.clear(); });

  it('is known while the navigation arrives at this Modal', () => {
    arrive(requested);
    expect(requestedModalSearch('/embed/v53/characters/2')).toBe('portrait=male');
  });

  it.each([
    ['another surface shows the entry', requested, '/v53/characters/2'],
    ['the stored session names another entry', '/embed/v53/characters/3', '/embed/v53/characters/2'],
  ])('is unknown when %s', (_case, sessionPath, displayPath) => {
    arrive(sessionPath);
    expect(requestedModalSearch(displayPath)).toBeUndefined();
  });
});
