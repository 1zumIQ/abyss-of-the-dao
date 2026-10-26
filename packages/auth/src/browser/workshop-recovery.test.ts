import {
  EXTERNAL_AUTH_HOST_SOURCE,
  encodeExternalAuthHostCapability,
  encodeExternalAuthOpenFailure,
  decodeExternalAuthCapabilityRequest,
  workshopAuthRecoveryCodec,
} from '@daoyuan/auth/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDefaultBrowserAuthPorts } from './default-adapters';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const surface = new EventTarget();
  const parent = { postMessage: vi.fn() };
  vi.stubGlobal('window', Object.assign(surface, { parent }));
  const port = createDefaultBrowserAuthPorts().externalBrowser;
  const stop = port.subscribeCapability(() => undefined);
  parent.postMessage.mockClear();
  const capability = workshopAuthRecoveryCodec.encode({
    source: EXTERNAL_AUTH_HOST_SOURCE,
    type: 'workshop-recovery-capability',
    bridgeId: 'b'.repeat(32),
  });
  const authCapability = encodeExternalAuthHostCapability({
    source: EXTERNAL_AUTH_HOST_SOURCE,
    type: 'external-auth-capability',
    bridgeId: 'b'.repeat(32),
  });
  function receive(data: unknown, origin: string, source: object = parent) {
    surface.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }));
  }
  return { port, stop, parent, capability, authCapability, receive };
}

describe('Workshop recovery navigation', () => {
  it('discovers the current host after its unsolicited announcement has already passed', () => {
    const surface = new EventTarget();
    const parent = {
      postMessage(data: unknown) {
        if (!decodeExternalAuthCapabilityRequest(data)) return;
        surface.dispatchEvent(Object.assign(new Event('message'), {
          origin: 'null', source: parent,
          data: encodeExternalAuthHostCapability({
            source: EXTERNAL_AUTH_HOST_SOURCE,
            type: 'external-auth-capability',
            bridgeId: 'b'.repeat(32),
          }),
        }));
      },
    };
    vi.stubGlobal('window', Object.assign(surface, { parent }));
    const port = createDefaultBrowserAuthPorts().externalBrowser;
    expect(port.currentCapability()).toBeNull();
    const stop = port.subscribeCapability(() => undefined);
    expect(port.currentCapability()).toEqual({
      parent, targetOrigin: '*', bridgeId: 'b'.repeat(32),
    });
    stop();
    expect(port.currentCapability()).toBeNull();
  });

  it('retires recovery when the host replaces its bridge with an older capability', () => {
    const { port, stop, parent, capability, authCapability, receive } = fixture();
    receive(authCapability, 'tauri://localhost');
    receive(capability, 'tauri://localhost');
    expect(port.openWorkshop('/workshop')).toBe(true);
    parent.postMessage.mockClear();

    receive(encodeExternalAuthHostCapability({
      ...authCapability.data, bridgeId: 'c'.repeat(32),
    }), 'tauri://localhost');
    receive(capability, 'tauri://localhost');
    expect(port.openWorkshop('/workshop')).toBe(false);
    expect(parent.postMessage).not.toHaveBeenCalled();
    stop();
  });

  it.each(['https://tavern.example', 'tauri://localhost', 'null'])(
    'uses the exact parent for %s without starting OAuth', (origin) => {
      const { port, stop, parent, capability, authCapability, receive } = fixture();
      receive(authCapability, origin);
      receive(capability, origin);
      receive(authCapability, origin);
      expect(port.openWorkshop('/workshop/configurations?tab=mine#current')).toBe(true);
      const [message, targetOrigin] = parent.postMessage.mock.calls[0]!;
      expect(workshopAuthRecoveryCodec.decode(message).data).toEqual({
        source: 'daoyuan-auth-frame',
        type: 'open-workshop',
        bridgeId: 'b'.repeat(32),
        returnTo: '/workshop/configurations?tab=mine#current',
      });
      expect(targetOrigin).toBe(origin === 'null' ? '*' : origin);
      stop();
      expect(port.openWorkshop('/workshop')).toBe(false);
    },
  );

  it('binds recovery to the current parent origin as well as its bridge ID', () => {
    const { port, stop, parent, capability, authCapability, receive } = fixture();
    receive(capability, 'tauri://localhost');
    expect(port.openWorkshop('/workshop')).toBe(false);
    receive(authCapability, 'tauri://localhost');
    receive(capability, 'https://tavern.example');
    expect(port.openWorkshop('/workshop')).toBe(false);
    receive(capability, 'tauri://localhost');
    receive(authCapability, 'https://tavern.example');
    expect(port.openWorkshop('/workshop')).toBe(false);
    expect(parent.postMessage).not.toHaveBeenCalled();
    stop();
  });

  it('requires a recovery capability, rejecting old hosts, spoofing and invalid paths', () => {
    const { port, stop, parent, capability, receive } = fixture();
    receive(encodeExternalAuthHostCapability({
      source: EXTERNAL_AUTH_HOST_SOURCE,
      type: 'external-auth-capability',
      bridgeId: 'b'.repeat(32),
    }), 'tauri://localhost');
    expect(port.openWorkshop('/workshop')).toBe(false);
    receive(capability, 'tauri://localhost', {});
    receive(capability, '');
    receive({ ...capability, schemaVersion: 99 }, 'tauri://localhost');
    expect(port.openWorkshop('/workshop')).toBe(false);
    receive(capability, 'tauri://localhost');
    expect(port.openWorkshop('/api/auth/discord/start')).toBe(false);
    expect(parent.postMessage).not.toHaveBeenCalled();
    parent.postMessage.mockImplementation(() => { throw new Error('detached'); });
    expect(port.openWorkshop('/workshop')).toBe(false);
    stop();
  });

  it('passes a host opener failure only to subscribers of that bridge from its host', () => {
    const { port, stop, parent, authCapability, receive } = fixture();
    receive(authCapability, 'tauri://localhost');
    const bridge = port.currentCapability()!;
    const failed = vi.fn();
    const stopFailure = port.subscribeOpenFailure(bridge, failed);
    const failure = (bridgeId: string) => encodeExternalAuthOpenFailure({
      source: EXTERNAL_AUTH_HOST_SOURCE,
      type: 'external-auth-open-failed',
      bridgeId,
    });

    receive(failure('c'.repeat(32)), 'tauri://localhost');
    receive(failure(bridge.bridgeId), 'tauri://localhost', {});
    receive(failure(bridge.bridgeId), 'https://elsewhere.example');
    expect(failed).not.toHaveBeenCalled();

    receive(failure(bridge.bridgeId), 'tauri://localhost', parent);
    expect(failed).toHaveBeenCalledTimes(1);
    stopFailure();
    receive(failure(bridge.bridgeId), 'tauri://localhost', parent);
    expect(failed).toHaveBeenCalledTimes(1);
    stop();
  });
});
