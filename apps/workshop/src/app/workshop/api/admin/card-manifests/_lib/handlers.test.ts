import {
  loadPublishedCardManifestSnapshot,
} from '@daoyuan/card-data/manifests';
import { describe, expect, it, vi } from 'vitest';

import {
  cardManifestAdministrationResponseCodec,
} from '@daoyuan/workshop-governance/administration/domain';
import { readCardManifestAdministrationView } from '@daoyuan/workshop-governance/administration/server/card-manifest';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

import { createWorkshopCardManifestAdminHttpHandlers } from './handlers';

const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };
const hash = `sha256:${'a'.repeat(64)}`;
const summary = {
  coreVersion: '5.2.0',
  cardManifestHash: hash,
  source: {
    catalogVersion: 'v52',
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

  it('returns 403 when authenticated administration access is forbidden', async () => {
    const readView = vi.fn();
    const handlers = createWorkshopCardManifestAdminHttpHandlers({
      environment,
      requireAccess: vi.fn(async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'private role state');
      }),
      readView,
    });

    const response = await handlers.getCardManifest(new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests',
    ));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'FORBIDDEN' },
    });
    expect(readView).not.toHaveBeenCalled();
  });

  it('returns 200 through the real server projector for richer catalog snapshots', async () => {
    const snapshot = await loadPublishedCardManifestSnapshot('5.1.0');
    expect(snapshot.manifest.entries.some((entry) => (
      entry.provenance === 'source-backed'
      && entry.sourceBinding.tavernObservableHash !== undefined
    ))).toBe(true);
    const handlers = createWorkshopCardManifestAdminHttpHandlers({
      environment,
      requireAccess: vi.fn(async () => undefined),
      readView: readCardManifestAdministrationView,
    });

    const response = await handlers.getCardManifest(new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests?coreVersion=5.1.0',
    ));
    const raw = await response.json() as unknown;

    expect(response.status).toBe(200);
    expect(cardManifestAdministrationResponseCodec.safeDecode(raw).success)
      .toBe(true);
    expect(JSON.stringify(raw)).not.toContain('tavernObservableHash');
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
