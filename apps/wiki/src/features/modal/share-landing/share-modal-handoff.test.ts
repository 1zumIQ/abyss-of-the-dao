import { beforeEach, describe, expect, it } from 'vitest';
import {
  consumeShareModalPendingTarget,
  isShareEntryPath,
  writeShareModalPendingTarget,
} from "./share-modal-handoff";
import { SHARE_MODAL_PENDING_TARGET_STORAGE_KEY } from '@daoyuan/sharing/domain';

describe('Sharing modal handoff', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('recognizes direct and short share landing routes', () => {
    expect(isShareEntryPath('/share')).toBe(true);
    expect(isShareEntryPath('/share/example')).toBe(true);
    expect(isShareEntryPath('/zh/share/example')).toBe(true);
    expect(isShareEntryPath('/zh/v51')).toBe(false);
    expect(isShareEntryPath('/v51')).toBe(false);
  });

  it('consumes a pending modal target exactly once', () => {
    const target = '/v51/characters/%E6%9E%97';
    writeShareModalPendingTarget(target);

    expect(JSON.parse(
      window.sessionStorage.getItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY) ?? 'null',
    )).toEqual({ schemaVersion: 1, data: target });

    expect(consumeShareModalPendingTarget()).toBe(target);
    expect(consumeShareModalPendingTarget()).toBeUndefined();
  });

  it('rejects non-route storage payloads while still clearing them', () => {
    window.sessionStorage.setItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY, 'https://example.com');

    expect(consumeShareModalPendingTarget()).toBeUndefined();
    expect(window.sessionStorage.length).toBe(0);
  });

  it.each([
    '//example.com/path',
    '/\\example.com/path',
    '/v51/characters/name\nnext',
  ])('rejects unsafe internal-looking path %s', (path) => {
    writeShareModalPendingTarget(path);
    expect(consumeShareModalPendingTarget()).toBeUndefined();

    window.sessionStorage.setItem(SHARE_MODAL_PENDING_TARGET_STORAGE_KEY, path);
    expect(consumeShareModalPendingTarget()).toBeUndefined();
  });
});
