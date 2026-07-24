import { describe, expect, it, vi } from 'vitest';

import { createWorkshopCardManifestAdminHttpHandlers } from './handlers';

const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };
const hash = `sha256:${'a'.repeat(64)}`;
const summary = {
  coreVersion: '5.2.0',
  cardManifestHash: hash,
  source: {
    catalogVersion: '2026.07',
    formalName: 'DaoYuan',
    aliases: ['道渊'],
    contentHash: hash,
  },
  componentCount: 0,
  entryCount: 0,
};
const view = {
  schemaVersion: 1 as const,
  items: [summary],
  selected: {
    ...summary,
    validation: 'loader-and-codec-valid' as const,
    components: [],
  },
};

describe('Card Manifest administration GET', () => {
  it('returns the browser-safe typed envelope with private no-store headers', async () => {
    const requireAccess = vi.fn(async () => undefined);
    const readView = vi.fn(async () => view);
    const handlers = createWorkshopCardManifestAdminHttpHandlers({
      environment,
      requireAccess,
      readView,
    });

    const response = await handlers.getCardManifest(new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests?coreVersion=5.2.0',
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: view,
    });
    expect(requireAccess).toHaveBeenCalledOnce();
    expect(readView).toHaveBeenCalledWith('5.2.0');
  });

  it('applies primary administration access before reading the manifest', async () => {
    const order: string[] = [];
    const handlers = createWorkshopCardManifestAdminHttpHandlers({
      environment,
      requireAccess: vi.fn(async () => {
        order.push('access');
      }),
      readView: vi.fn(async () => {
        order.push('read');
        return null;
      }),
    });

    const response = await handlers.getCardManifest(new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests',
    ));

    expect(response.status).toBe(404);
    expect(order).toEqual(['access', 'read']);
  });

  it('does not resolve a manifest when primary access fails', async () => {
    const readView = vi.fn();
    const handlers = createWorkshopCardManifestAdminHttpHandlers({
      environment,
      requireAccess: vi.fn(async () => {
        throw new Error('denied');
      }),
      readView,
    });

    const response = await handlers.getCardManifest(new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests',
    ));

    expect(response.status).toBe(503);
    expect(readView).not.toHaveBeenCalled();
  });

  it.each([
    '?unknown=true',
    '?coreVersion=5.2.0&coreVersion=5.3.0',
  ])('rejects a non-canonical query before access: %s', async (query) => {
    const requireAccess = vi.fn(async () => undefined);
    const readView = vi.fn(async () => view);
    const handlers = createWorkshopCardManifestAdminHttpHandlers({
      environment,
      requireAccess,
      readView,
    });

    const response = await handlers.getCardManifest(new Request(
      `https://daoyuan.example/workshop/api/admin/card-manifests${query}`,
    ));

    expect(response.status).toBe(400);
    expect(requireAccess).not.toHaveBeenCalled();
    expect(readView).not.toHaveBeenCalled();
  });
});
