import {
  consumeShareModalPendingTarget,
  isShareEntryPath,
  writeShareModalPendingTarget,
} from './share-modal-handoff';

describe('Sharing modal handoff', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('recognizes direct and short share landing routes', () => {
    expect(isShareEntryPath('/share')).toBe(true);
    expect(isShareEntryPath('/share/example')).toBe(true);
    expect(isShareEntryPath('/v51')).toBe(false);
  });

  it('consumes a pending modal target exactly once', () => {
    writeShareModalPendingTarget('/v51/characters/%E6%9E%97');

    expect(consumeShareModalPendingTarget()).toBe('/v51/characters/%E6%9E%97');
    expect(consumeShareModalPendingTarget()).toBeUndefined();
  });

  it('rejects non-route storage payloads while still clearing them', () => {
    window.sessionStorage.setItem('daoyuan_share_modal_pending_target', 'https://example.com');

    expect(consumeShareModalPendingTarget()).toBeUndefined();
    expect(window.sessionStorage.length).toBe(0);
  });
});
