import { CARD_MANIFEST_REGISTRY, registeredCardByName } from '@daoyuan/content/versioning/cards';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readCurrentCardManifest } from './current-card-manifest';

const card = registeredCardByName(CARD_MANIFEST_REGISTRY[0]!.formalName)!;

/** The lazily loaded Registry session: it lists `manifests` and counts its open connections. */
function serveRegistry(manifests: Readonly<Record<string, unknown>>) {
  const registry = { loads: 0, connections: 0 };
  vi.doMock('@daoyuan/registry/client/consumer-session', () => {
    registry.loads += 1;
    return {
      createBrowserWorkshopConsumerRegistrySession: () => ({
        connect() {
          registry.connections += 1;
          return () => { registry.connections -= 1; };
        },
        cardManifest: async (coreVersion: string) => {
          if (registry.connections === 0) throw new Error('The session is not connected');
          return manifests[coreVersion] ?? null;
        },
      }),
    };
  });
  return registry;
}

describe('readCurrentCardManifest', () => {
  afterEach(() => {
    vi.doUnmock('@daoyuan/registry/client/consumer-session');
    vi.resetModules();
  });

  it('reads the manifest of a registered card and closes the Registry session', async () => {
    const manifest = { coreVersion: card.coreVersion };
    const registry = serveRegistry({ [card.coreVersion]: manifest });

    await expect(readCurrentCardManifest(card.formalName)).resolves.toBe(manifest);
    expect(registry.connections).toBe(0);
  });

  it('answers another author’s card without loading the Registry', async () => {
    const registry = serveRegistry({});

    await expect(readCurrentCardManifest('Someone else’s card')).resolves.toBeUndefined();
    expect(registry.loads).toBe(0);
  });

  it('fails when the Index lists no manifest for the card, and still closes the session', async () => {
    const registry = serveRegistry({});

    await expect(readCurrentCardManifest(card.formalName)).rejects.toThrow();
    expect(registry.connections).toBe(0);
  });

  it('names the page part when the Registry session does not load', async () => {
    vi.doMock('@daoyuan/registry/client/consumer-session', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

    await expect(readCurrentCardManifest(card.formalName)).rejects.toMatchObject({
      _tag: 'ClientModuleLoadError', component: 'registry_session',
    });
  });
});
