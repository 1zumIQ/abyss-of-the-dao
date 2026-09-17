import { afterEach, describe, expect, it } from 'vitest';

import {
  MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
  readModalNavigationState,
} from './modal-history';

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
    window.sessionStorage.clear();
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

    expectFrozenDepth('{"schemaVersion":2,"data":12}', 0);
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
    expectFrozenDepth('{"schemaVersion":2,"data":12}', 0);
  });
});
