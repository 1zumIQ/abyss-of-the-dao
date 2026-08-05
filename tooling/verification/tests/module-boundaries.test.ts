import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModuleBoundaryConfig } from '@daoyuan/verification/module-boundaries/config';
import { moduleBoundaryConfig } from '@daoyuan/verification/module-boundaries/config';
import { buildImportGraph } from '@daoyuan/verification/module-boundaries/graph';
import { evaluateModuleBoundaries } from '@daoyuan/verification/module-boundaries/rules';

const emptyConfig: ModuleBoundaryConfig = {
  srcTopLevelRoots: ['src/app', 'src/modules', 'src/platform', 'src/shared', 'src/generated'],
  strictSourceRoots: ['src/modules', 'src/platform', 'src/shared', 'src/generated'],
  retiredSourceRoots: [],
  publicEntries: [],
  privateAreas: [],
  testSupportEntries: [],
  allowedEntryEdges: [],
};

describe('module boundary verification', () => {
  it('rejects sources that return to retired pre-modular ownership roots', () => {
    expect(moduleBoundaryConfig.retiredSourceRoots).toEqual(expect.arrayContaining([
      'apps/wiki/src/applause',
      'apps/wiki/src/assets',
      'apps/wiki/src/auth',
      'apps/wiki/src/components',
      'apps/wiki/src/config',
      'apps/wiki/src/domain',
      'apps/wiki/src/hooks',
      'apps/wiki/src/lib',
      'apps/wiki/src/navigation',
      'apps/wiki/src/server',
      'apps/wiki/src/test',
      'apps/wiki/src/widget',
    ]));
  });

  it('registers the current entries and private ownership areas by runtime', () => {
    expect(moduleBoundaryConfig.acyclicModuleRoots).toEqual([
      'apps/workshop/src/modules',
    ]);
    const entries = Object.fromEntries(moduleBoundaryConfig.publicEntries.map((entry) => [
      entry.id,
      entry.runtimeKind,
    ]));
    expect(entries).toMatchObject({
      'platform.http': 'browser-safe',
      'platform.http.server': 'server',
      'platform.redis': 'browser-safe',
      'platform.redis.server': 'server',
      'platform.embedded': 'browser-safe',
      'auth.config': 'browser-safe',
      'auth.client': 'client',
      'auth.ui': 'client',
      'auth.session.server': 'server',
      'auth.discord-oauth.server': 'server',
      'auth.embed-session.server': 'server',
      'auth.external-embed.server': 'server',
      'auth.server': 'server',
      'auth.server.principal': 'server',
      'shared-auth.browser': 'browser-safe',
      'shared-auth.contracts': 'browser-safe',
      'shared-auth.session-config': 'browser-safe',
      'shared-auth.session-server': 'server',
      'shared-auth.principal-server': 'server',
      'shared-auth.dpop-consumer-server': 'server',
      'workshop.identity.domain': 'browser-safe',
      'workshop.identity.server': 'server',
      'workshop.local-preview.client': 'client',
      'workshop.local-preview.components': 'client',
      'workshop.local-preview.domain': 'browser-safe',
      'workshop.local-preview.resolver-wasm': 'browser-safe',
      'workshop.local-preview.session': 'client',
      'workshop.local-preview.view-model': 'browser-safe',
      'workshop.local-preview.worker': 'browser-safe',
      'workshop.administration.domain': 'browser-safe',
      'workshop.administration.routes': 'browser-safe',
      'workshop.administration.server': 'server',
      'workshop.administration.ui': 'client',
      'workshop.authoring.ui': 'client',
      'workshop.browser-timers': 'browser-safe',
      'workshop.client-data': 'client',
      'workshop.content-diff.domain': 'browser-safe',
      'workshop.local-preview.styles': 'browser-safe',
      'workshop.moderation.domain': 'browser-safe',
      'workshop.moderation.server': 'server',
      'workshop.publication.domain': 'browser-safe',
      'workshop.publication.server': 'server',
      'workshop.publication.workflow': 'server',
      'workshop.registry.client': 'browser-safe',
      'workshop.registry.domain': 'browser-safe',
      'workshop.registry.server': 'server',
      'workshop.registry.session': 'client',
      'workshop.registry.ui': 'browser-safe',
      'workshop.registry.server-ui': 'server',
      'workshop.resolution.server': 'server',
      'workshop.content.server': 'server',
      'workshop.dymod.domain': 'browser-safe',
      'workshop.dymod.server': 'server',
      'workshop.review.domain': 'browser-safe',
      'workshop.review.server': 'server',
      'workshop.review.ui': 'browser-safe',
      'workshop.review.ui.client': 'client',
      'workshop.review.ui.data': 'client',
      'workshop.shell.static-ui': 'browser-safe',
      'workshop.shell.ui': 'client',
      'workshop.validation.domain': 'browser-safe',
      'workshop.validation.server': 'server',
      'workshop.validation.workflow': 'server',
      'catalog.applause.domain': 'browser-safe',
      'catalog.applause.application': 'browser-safe',
      'catalog.applause.protocol': 'browser-safe',
      'catalog.applause.client': 'client',
      'catalog.applause.ui': 'client',
      'catalog.applause.embed': 'client',
      'catalog.applause.server': 'server',
      'catalog.applause.build': 'build',
      'catalog.sharing.domain': 'browser-safe',
      'catalog.sharing.client': 'client',
      'catalog.sharing.ui': 'client',
      'catalog.sharing.server': 'server',
      'catalog.sharing.modal-opening': 'client',
      'catalog.preferences.domain': 'browser-safe',
      'catalog.preferences.migration': 'browser-safe',
      'catalog.preferences.client': 'client',
      'catalog.preferences.ui': 'client',
      'catalog.gallery.server': 'server',
      'catalog.gallery.contracts': 'browser-safe',
      'catalog.gallery.client': 'client',
      'catalog.gallery.ui': 'client',
      'catalog.gallery.modal-opening': 'client',
      'catalog.character-detail.server': 'server',
      'catalog.character-detail.ui': 'client',
      'catalog.modal.contracts': 'browser-safe',
      'catalog.modal.routes': 'browser-safe',
      'catalog.modal.client': 'client',
      'catalog.modal.loading': 'client',
      'catalog.modal.embed.protocol': 'browser-safe',
      'catalog.modal.embed.routes': 'browser-safe',
      'catalog.modal.embed.client': 'client',
      'catalog.modal.server': 'server',
      'catalog.modal.ui': 'client',
      'catalog.changelog.server': 'server',
      'catalog.changelog.client': 'client',
      'catalog.changelog.ui': 'client',
      'catalog.changelog.modal-opening': 'client',
      'catalog.lore.ui': 'client',
      'catalog.fortune.ui': 'client',
      'catalog.publishing.config': 'browser-safe',
      'catalog.publishing.server': 'server',
      'catalog.terms.popover.markdown': 'client',
      'shared.ui': 'client',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(({ id }) => id === 'workshop.registry.server')
        ?.additionalEntries,
    ).toContainEqual({
      entryFile: 'apps/workshop/src/modules/registry/server/governance/index.ts',
      importPath: '@/modules/registry/server/governance',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(({ id }) => id === 'workshop.review.ui')
        ?.additionalEntries,
    ).toContainEqual({
      entryFile: 'apps/workshop/src/modules/review/ui/publication-http.ts',
      importPath: '@/modules/review/ui/publication-http',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.local-preview.session',
      )?.additionalEntries,
    ).toContainEqual({
      entryFile:
        'apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewProvider.tsx',
      importPath:
        '@/modules/local-preview/ui/session/WorkshopPreviewProvider',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.local-preview.view-model',
      )?.additionalEntries,
    ).toContainEqual({
      entryFile:
        'apps/workshop/src/modules/local-preview/ui/view-model/empty-projection.ts',
      importPath:
        '@/modules/local-preview/ui/view-model/empty-projection',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.local-preview.worker',
      )?.additionalEntries,
    ).toEqual([
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/worker/protocol.ts',
        importPath:
          '@/modules/local-preview/worker/protocol',
      },
    ]);
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.local-preview.panel',
      )?.additionalEntries,
    ).toContainEqual({
      entryFile:
        'apps/workshop/src/modules/local-preview/ui/panel/WorkshopPreviewPanel.tsx',
      importPath:
        '@/modules/local-preview/ui/panel/WorkshopPreviewPanel',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.registry.session',
      )?.additionalEntries,
    ).toContainEqual({
      entryFile:
        'apps/workshop/src/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider.tsx',
      importPath:
        '@/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.authoring.ui',
      ),
    ).toMatchObject({
      entryFile:
        'apps/workshop/src/modules/authoring/ui/state/workshop-history-tracker.tsx',
      importPath:
        '@/modules/authoring/ui/state/workshop-history-tracker',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.authoring.ui',
      )?.additionalEntries,
    ).toEqual(expect.arrayContaining([
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/dashboard/AuthoringDashboardData.tsx',
        importPath:
          '@/modules/authoring/ui/dashboard/AuthoringDashboardData',
      },
      {
        entryFile:
          'apps/workshop/src/modules/authoring/ui/editor/DraftEditorShell.tsx',
        importPath:
          '@/modules/authoring/ui/editor/DraftEditorShell',
      },
    ]));
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.authoring.styles',
      ),
    ).toMatchObject({
      entryFile:
        'apps/workshop/src/modules/authoring/ui/dashboard/dashboard.css',
      importPath: '@/modules/authoring/ui/dashboard/dashboard.css',
      runtimeKind: 'browser-safe',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.registry.server',
      )?.additionalEntries,
    ).toEqual(expect.arrayContaining([
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/artifact-download-runtime.ts',
        importPath:
          '@/modules/registry/server/artifact-download-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/artifact-download-metrics.ts',
        importPath:
          '@/modules/registry/server/artifact-download-metrics',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/download-ranking-runtime.ts',
        importPath:
          '@/modules/registry/server/download-ranking-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/materialized-runtime.ts',
        importPath: '@/modules/registry/server/materialized-runtime',
      },
      {
        entryFile:
          'apps/workshop/src/modules/registry/server/materialized-public-reader.ts',
        importPath:
          '@/modules/registry/server/materialized-public-reader',
      },
    ]));
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.registry.ui',
      )?.additionalEntries,
    ).toContainEqual({
      entryFile: 'apps/workshop/src/modules/registry/ui/registry.css',
      importPath: '@/modules/registry/ui/registry.css',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.local-preview.client',
      )?.additionalEntries,
    ).toContainEqual({
      entryFile:
        'apps/workshop/src/modules/local-preview/client/tavern-action-error.ts',
      importPath:
        '@/modules/local-preview/client/tavern-action-error',
    });
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.local-preview.components',
      )?.additionalEntries,
    ).toEqual(expect.arrayContaining([
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewGraphSurface.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewGraphSurface',
      },
      {
        entryFile:
          'apps/workshop/src/modules/local-preview/ui/components/LocalPreviewUnifiedDiff.tsx',
        importPath:
          '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff',
      },
    ]));
    expect(
      moduleBoundaryConfig.publicEntries.find(
        ({ id }) => id === 'workshop.shell.ui',
      )?.additionalEntries,
    ).toEqual(expect.arrayContaining([
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopShell.tsx',
        importPath: '@/modules/shell/ui/WorkshopShell',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/WorkshopNotice.tsx',
        importPath: '@/modules/shell/ui/WorkshopNotice',
      },
      {
        entryFile:
          'apps/workshop/src/modules/shell/ui/useWorkshopEmbedMode.tsx',
        importPath: '@/modules/shell/ui/useWorkshopEmbedMode',
      },
    ]));

    const privateAreas = Object.fromEntries(moduleBoundaryConfig.privateAreas.map((area) => [
      area.id,
      area.runtimeKind,
    ]));
    expect(privateAreas).toMatchObject({
      'generated.public': 'generated',
      'catalog.applause.server.redis.scripts': 'browser-safe',
      'catalog.changelog.internal': 'browser-safe',
      'catalog.publishing.assets': 'browser-safe',
      'shared.testing': 'build',
      'shared.styles': 'browser-safe',
    });

    expect(moduleBoundaryConfig.testSupportEntries).toEqual(expect.arrayContaining([
      {
        id: 'workshop.test.pglite-database',
        entryFile: 'apps/workshop/tooling/testing/pglite-database.ts',
        importPath: '#test/pglite-database',
      },
    ]));

    const edges = new Set(moduleBoundaryConfig.allowedEntryEdges.map(({ from, to }) => (
      `${from} -> ${to}`
    )));
    expect([...edges]).toEqual(expect.arrayContaining([
      'auth.session.server -> auth.config',
      'auth.server -> auth.session.server',
      'shared-auth.browser -> shared-auth.contracts',
      'auth.client -> shared-auth.browser',
      'auth.client -> shared-auth.contracts',
      'auth.discord-oauth.server -> shared-auth.contracts',
      'auth.external-embed.server -> shared-auth.contracts',
      'platform.embedded -> shared-auth.contracts',
      'shared-auth.session-server -> shared-auth.contracts',
      'shared-auth.principal-server -> shared-auth.session-server',
      'shared-auth.dpop-consumer-server -> shared-auth.contracts',
      'auth.dpop-consumer.server -> shared-auth.dpop-consumer-server',
      'auth.config -> shared-auth.session-config',
      'auth.session.server -> shared-auth.session-server',
      'auth.server.principal -> shared-auth.principal-server',
      'auth.server.principal -> shared-auth.session-config',
      'workshop.authoring.domain -> workshop.identity.domain',
      'workshop.authoring.domain -> workshop.validation.domain',
      'workshop.authoring.server -> workshop.assets.domain',
      'workshop.authoring.server -> workshop.validation.domain',
      'workshop.assets.server -> workshop.content.server',
      'workshop.identity.server -> shared-auth.principal-server',
      'workshop.identity.server -> shared-auth.session-server',
      'workshop.identity.server -> workshop.content.domain',
      'workshop.identity.server -> workshop.database.server',
      'workshop.administration.routes -> workshop.content.domain',
      'workshop.administration.routes -> workshop.moderation.domain',
      'workshop.administration.ui -> shared-auth.contracts',
      'workshop.administration.ui -> workshop.administration.domain',
      'workshop.administration.ui -> workshop.client-data',
      'workshop.administration.ui -> workshop.identity.domain',
      'workshop.administration.ui -> workshop.moderation.domain',
      'workshop.administration.ui -> workshop.administration.routes',
      'workshop.administration.ui -> workshop.shell.ui',
      'workshop.administration.domain -> catalog-data.workshop-card-manifests',
      'workshop.administration.server -> catalog-data.workshop-card-manifests',
      'workshop.administration.server -> workshop.administration.domain',
      'workshop.administration.server -> workshop.identity.domain',
      'workshop.administration.server -> workshop.identity.server',
      'workshop.authoring.server -> workshop.content.server',
      'workshop.authoring.server -> workshop.publication.domain',
      'workshop.authoring.server -> workshop.publication.server',
      'workshop.authoring.server -> workshop.review.domain',
      'workshop.authoring.server -> workshop.review.server',
      'workshop.authoring.server -> workshop.validation.server',
      'workshop.authoring.ui -> workshop.authoring.domain',
      'workshop.authoring.ui -> workshop.client-data',
      'workshop.authoring.ui -> workshop.registry.domain',
      'workshop.authoring.ui -> workshop.review.domain',
      'workshop.authoring.ui -> workshop.review.ui',
      'workshop.authoring.ui -> workshop.shell.ui',
      'workshop.content.server -> workshop.content.domain',
      'workshop.content-diff.domain -> schema.versioned-envelope',
      'workshop.content-diff.domain -> workshop.content.domain',
      'workshop.content-diff.server -> workshop.content-diff.domain',
      'workshop.dymod.domain -> workshop.content.domain',
      'workshop.dymod.server -> catalog.modal.embed.protocol',
      'workshop.dymod.server -> workshop.assets.domain',
      'workshop.dymod.server -> workshop.content.domain',
      'workshop.dymod.server -> workshop.content.server',
      'workshop.dymod.server -> workshop.dymod.domain',
      'workshop.dymod.server -> workshop.providers.server',
      'workshop.dymod.server -> workshop.resolution.domain',
      'workshop.dymod.server -> workshop.runtime-environment',
      'workshop.dymod.server -> workshop.validation.domain',
      'workshop.moderation.domain -> workshop.identity.domain',
      'workshop.moderation.server -> workshop.moderation.domain',
      'workshop.review.domain -> workshop.content.domain',
      'workshop.review.domain -> workshop.content-diff.domain',
      'workshop.review.domain -> workshop.identity.domain',
      'workshop.review.domain -> workshop.publication.domain',
      'workshop.review.domain -> workshop.resolution.domain',
      'workshop.review.domain -> workshop.validation.domain',
      'workshop.review.server -> workshop.assets.domain',
      'workshop.review.server -> workshop.blob',
      'workshop.review.server -> workshop.blob.server',
      'workshop.review.server -> workshop.content.domain',
      'workshop.review.server -> workshop.database.schema',
      'workshop.review.server -> workshop.identity.domain',
      'workshop.review.server -> workshop.identity.server',
      'workshop.review.server -> workshop.publication.domain',
      'workshop.review.server -> workshop.publication.server',
      'workshop.review.server -> workshop.publication.workflow',
      'workshop.review.server -> workshop.resolution.domain',
      'workshop.review.server -> workshop.review.domain',
      'workshop.review.server -> workshop.validation.domain',
      'workshop.review.server -> workshop.validation.server',
      'workshop.publication.domain -> workshop.assets.domain',
      'workshop.publication.domain -> workshop.content.domain',
      'workshop.publication.domain -> workshop.dymod.domain',
      'workshop.publication.domain -> workshop.resolution.domain',
      'workshop.publication.domain -> workshop.validation.domain',
      'workshop.publication.server -> shared-auth.session-config',
      'workshop.publication.server -> workshop.assets.domain',
      'workshop.publication.server -> workshop.blob',
      'workshop.publication.server -> workshop.blob.server',
      'workshop.publication.server -> workshop.content.domain',
      'workshop.publication.server -> workshop.database.schema',
      'workshop.publication.server -> workshop.database.server',
      'workshop.publication.server -> workshop.dymod.domain',
      'workshop.publication.server -> workshop.dymod.server',
      'workshop.publication.server -> workshop.identity.domain',
      'workshop.publication.server -> workshop.identity.server',
      'workshop.publication.server -> workshop.providers.server',
      'workshop.publication.server -> workshop.publication.domain',
      'workshop.publication.server -> workshop.registry.server',
      'workshop.publication.server -> workshop.resolution.domain',
      'workshop.publication.server -> workshop.runtime-environment',
      'workshop.publication.server -> workshop.validation.domain',
      'workshop.publication.server -> workshop.validation.server',
      'workshop.publication.workflow -> workshop.publication.domain',
      'workshop.publication.workflow -> workshop.publication.server',
      'workshop.publication.workflow -> workshop.registry.server',
      'workshop.local-preview.client -> workshop.local-preview.domain',
      'workshop.local-preview.client -> workshop.browser-timers',
      'workshop.local-preview.client -> workshop.local-preview.worker',
      'workshop.local-preview.client -> workshop.registry.domain',
      'workshop.local-preview.client -> workshop.shell.ui',
      'workshop.local-preview.domain -> workshop.resolution.domain',
      'workshop.local-preview.worker -> workshop.local-preview.domain',
      'workshop.local-preview.worker -> workshop.local-preview.resolver-wasm',
      'workshop.local-preview.worker -> workshop.local-preview.view-model',
      'workshop.local-preview.worker -> workshop.registry.client',
      'workshop.local-preview.worker -> workshop.registry.domain',
      'workshop.local-preview.components -> ui.badge',
      'workshop.local-preview.components -> ui.button',
      'workshop.local-preview.components -> ui.cn',
      'workshop.local-preview.components -> workshop.local-preview.view-model',
      'workshop.local-preview.panel -> ui.mobile-shell',
      'workshop.local-preview.panel -> workshop.shell.ui',
      'workshop.local-preview.session -> shared-auth.browser',
      'workshop.local-preview.session -> shared-auth.contracts',
      'workshop.local-preview.session -> workshop.local-preview.client',
      'workshop.local-preview.session -> workshop.local-preview.worker',
      'workshop.local-preview.session -> workshop.registry.client',
      'workshop.local-preview.session -> workshop.registry.domain',
      'workshop.local-preview.session -> workshop.registry.session',
      'workshop.local-preview.session -> workshop.registry.ui',
      'workshop.local-preview.session -> workshop.registry.ui.client',
      'workshop.local-preview.session -> workshop.shell.ui',
      'workshop.local-preview.view-model -> workshop.local-preview.domain',
      'workshop.registry.client -> workshop.dymod.domain',
      'workshop.registry.client -> workshop.browser-timers',
      'workshop.registry.client -> workshop.registry.domain',
      'workshop.registry.domain -> workshop.content.domain',
      'workshop.registry.domain -> workshop.dymod.domain',
      'workshop.registry.domain -> workshop.publication.domain',
      'workshop.registry.domain -> workshop.resolution.domain',
      'workshop.registry.server -> shared-auth.dpop-consumer-server',
      'workshop.registry.server -> shared-auth.session-config',
      'workshop.registry.server -> workshop.publication.server',
      'workshop.registry.server -> workshop.registry.domain',
      'workshop.registry.server -> workshop.validation.domain',
      'workshop.registry.ui -> workshop.registry.domain',
      'workshop.registry.ui -> workshop.shell.static-ui',
      'workshop.registry.session -> workshop.registry.client',
      'workshop.registry.session -> workshop.shell.ui',
      'workshop.registry.ui.client -> workshop.registry.session',
      'workshop.registry.ui.client -> workshop.shell.ui',
      'workshop.registry.server-ui -> workshop.registry.domain',
      'workshop.registry.server-ui -> workshop.registry.ui',
      'workshop.registry.server-ui -> workshop.shell.static-ui',
      'workshop.resolution.domain -> catalog-data.workshop-card-manifests',
      'workshop.resolution.server -> workshop.publication.domain',
      'workshop.resolution.server -> workshop.resolution.domain',
      'workshop.moderation.server -> workshop.registry.server',
      'workshop.review.server -> workshop.resolution.server',
      'workshop.review.ui -> workshop.review.domain',
      'workshop.review.ui -> shared-auth.contracts',
      'workshop.review.ui.data -> workshop.client-data',
      'workshop.review.ui.data -> workshop.publication.domain',
      'workshop.review.ui.data -> workshop.review.domain',
      'workshop.review.ui.data -> workshop.review.ui',
      'workshop.review.ui.data -> workshop.review.ui.client',
      'workshop.review.ui.data -> workshop.shell.ui',
      'workshop.review.ui.client -> workshop.client-data',
      'workshop.review.ui.client -> workshop.review.domain',
      'workshop.review.ui.client -> workshop.shell.ui',
      'workshop.shell.ui -> workshop.client-data',
      'workshop.shell.ui -> shared-auth.contracts',
      'workshop.shell.ui -> ui.account-settings-dialog',
      'workshop.shell.ui -> ui.badge',
      'workshop.shell.ui -> ui.button',
      'workshop.shell.ui -> ui.cn',
      'workshop.shell.ui -> ui.dialog',
      'workshop.shell.ui -> workshop.shell.static-ui',
      'ui.account-settings-dialog -> ui.cn',
      'ui.account-settings-dialog -> ui.dialog',
      'workshop.validation.domain -> workshop.assets.domain',
      'workshop.validation.server -> catalog.modal.embed.protocol',
      'workshop.validation.server -> workshop.assets.domain',
      'workshop.validation.server -> catalog-data.workshop-card-manifests',
      'workshop.validation.server -> workshop.content.server',
      'workshop.validation.server -> workshop.database.schema',
      'workshop.validation.server -> workshop.database.server',
      'workshop.validation.server -> workshop.identity.domain',
      'workshop.validation.server -> workshop.identity.server',
      'workshop.validation.server -> workshop.validation.domain',
      'workshop.validation.server -> workshop.resolution.server',
      'workshop.validation.workflow -> workshop.validation.domain',
      'workshop.validation.workflow -> workshop.validation.server',
      'catalog.applause.build -> catalog.applause.server.redis.scripts',
      'catalog.applause.server -> auth.server.principal',
      'catalog.applause.server -> shared-auth.dpop-consumer-server',
      'catalog.applause.server -> platform.redis.server',
      'catalog.sharing.server -> platform.redis.server',
      'catalog.modal.ui -> catalog.sharing.ui',
      'catalog.sharing.modal-opening -> catalog.modal.client',
      'catalog.gallery.modal-opening -> catalog.modal.client',
      'catalog.changelog.modal-opening -> catalog.modal.client',
      'catalog.changelog.modal-opening -> shared.ui',
      'catalog.publishing.server -> catalog.sharing.server',
    ]));
    expect([...edges]
      // Schema entry edges are granted uniformly to every registered module;
      // this exact set protects the Dymod-specific production dependencies.
      .filter((edge) => (
        edge.startsWith('workshop.dymod.')
        && !edge.includes(' -> schema.')
      ))
      .sort()).toEqual([
      'workshop.dymod.domain -> workshop.content.domain',
      'workshop.dymod.server -> catalog.modal.embed.protocol',
      'workshop.dymod.server -> workshop.assets.domain',
      'workshop.dymod.server -> workshop.content.domain',
      'workshop.dymod.server -> workshop.content.server',
      'workshop.dymod.server -> workshop.dymod.domain',
      'workshop.dymod.server -> workshop.providers.server',
      'workshop.dymod.server -> workshop.resolution.domain',
      'workshop.dymod.server -> workshop.runtime-environment',
      'workshop.dymod.server -> workshop.validation.domain',
    ]);
    expect([...edges]
      .filter((edge) => (
        edge.startsWith('workshop.publication.')
        && !edge.includes(' -> schema.')
      ))
      .sort()).toEqual([
      'workshop.publication.domain -> workshop.assets.domain',
      'workshop.publication.domain -> workshop.content.domain',
      'workshop.publication.domain -> workshop.dymod.domain',
      'workshop.publication.domain -> workshop.resolution.domain',
      'workshop.publication.domain -> workshop.validation.domain',
      'workshop.publication.server -> shared-auth.session-config',
      'workshop.publication.server -> workshop.assets.domain',
      'workshop.publication.server -> workshop.blob',
      'workshop.publication.server -> workshop.blob.server',
      'workshop.publication.server -> workshop.content.domain',
      'workshop.publication.server -> workshop.database.schema',
      'workshop.publication.server -> workshop.database.server',
      'workshop.publication.server -> workshop.dymod.domain',
      'workshop.publication.server -> workshop.dymod.server',
      'workshop.publication.server -> workshop.identity.domain',
      'workshop.publication.server -> workshop.identity.server',
      'workshop.publication.server -> workshop.providers.server',
      'workshop.publication.server -> workshop.publication.domain',
      'workshop.publication.server -> workshop.registry.server',
      'workshop.publication.server -> workshop.resolution.domain',
      'workshop.publication.server -> workshop.runtime-environment',
      'workshop.publication.server -> workshop.validation.domain',
      'workshop.publication.server -> workshop.validation.server',
      'workshop.publication.workflow -> workshop.publication.domain',
      'workshop.publication.workflow -> workshop.publication.server',
      'workshop.publication.workflow -> workshop.registry.server',
    ]);
    expect([...edges].filter((edge) => edge.startsWith('auth.') && edge.includes('catalog.')))
      .toEqual([]);
  });

  it('treats a top-level use-server module as a legal client graph stop', () => {
    usingProject({
      'src/app/client.ts': "'use client';\nimport { save } from './action';\nvoid save;\n",
      'src/app/action.ts': "'use server';\nimport { readFile } from 'node:fs/promises';\nexport async function save() { return readFile('x'); }\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it('detects transitive client poisoning and file cycles', () => {
    usingProject({
      'src/app/client.ts': "'use client';\nimport { secret } from './secret';\nvoid secret;\n",
      'src/app/secret.ts': "import 'server-only';\nexport { value as secret } from './value';\n",
      'src/app/value.ts': "import './secret';\nexport const value = 1;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues.map((issue) => issue.rule)).toEqual(expect.arrayContaining([
        'client-runtime-poisoning',
        'file-cycle',
      ]));
    });
  });

  it('detects runtime cycles between immediate business modules', () => {
    const moduleCycleConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      acyclicModuleRoots: ['src/modules'],
    };
    usingProject({
      'src/modules/authoring/index.ts':
        "import { review } from '../review';\nexport const authoring = review;\n",
      'src/modules/review/index.ts':
        "import { authoring } from '../authoring';\nexport const review = authoring;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        moduleCycleConfig,
      );
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'module-cycle',
          from: 'src/modules/authoring',
          to: 'src/modules/review',
          message:
            'Runtime module strongly connected component: authoring, review.',
        }),
      ]));
    });
  });

  it('does not treat type-only module back edges as runtime cycles', () => {
    const moduleCycleConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      acyclicModuleRoots: ['src/modules'],
    };
    usingProject({
      'src/modules/authoring/index.ts':
        "import { review } from '../review';\nexport const authoring = review;\nexport type Authoring = string;\n",
      'src/modules/review/index.ts':
        "import type { Authoring } from '../authoring';\nexport const review: Authoring = 'ready';\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        moduleCycleConfig,
      );
      expect(report.issues.some(({ rule }) => rule === 'module-cycle')).toBe(false);
    });
  });

  it('rejects an acyclic module root that does not own production sources', () => {
    usingProject({
      'src/modules/authoring/index.ts': 'export const authoring = true;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        {
          ...emptyConfig,
          acyclicModuleRoots: ['src/missing-modules'],
        },
      );
      expect(report.issues).toContainEqual({
        rule: 'invalid-boundary-config',
        message: 'Unknown acyclic module root src/missing-modules.',
      });
    });
  });

  it.each([
    'layout',
    'page',
    'loading',
    'not-found',
    'error',
    'global-error',
    'route',
    'template',
    'default',
  ])(
    'rejects imports of the %s route convention',
    (routeConvention) => {
      usingProject({
        [`src/app/catalog/${routeConvention}.ts`]: 'export default function Convention() {}\n',
        'src/app/consumer.ts': `import Convention from './catalog/${routeConvention}';\nvoid Convention;\n`,
      }, (projectRoot) => {
        const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
        expect(report.issues).toEqual(expect.arrayContaining([
          expect.objectContaining({
            rule: 'route-inbound-import',
            from: 'src/app/consumer.ts',
            to: `src/app/catalog/${routeConvention}.ts`,
          }),
        ]));
      });
    },
  );

  it('enforces App Router conventions and app-local ownership across zones', () => {
    usingProject({
      'apps/wiki/src/app/catalog/page.ts': 'export default function Page() { return null; }\n',
      'apps/wiki/src/app/local.ts': 'export const local = true;\n',
      'apps/wiki/src/app/consumer.ts': [
        "import Page from './catalog/page';",
        "import { local } from './local';",
        "import { workshopPrivate } from '../../../workshop/src/app/private';",
        'void Page;',
        'void local;',
        'void workshopPrivate;',
        '',
      ].join('\n'),
      'apps/workshop/src/app/private.ts': 'export const workshopPrivate = true;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, [
        'apps/wiki/src',
        'apps/workshop/src',
      ]), emptyConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'route-inbound-import',
          from: 'apps/wiki/src/app/consumer.ts',
          to: 'apps/wiki/src/app/catalog/page.ts',
        }),
        expect.objectContaining({
          rule: 'owned-source-imports-unowned',
          from: 'apps/wiki/src/app/consumer.ts',
          to: 'apps/workshop/src/app/private.ts',
        }),
      ]));
      expect(report.issues).toHaveLength(2);
    });
  });

  it('rejects files under retired source roots', () => {
    usingProject({
      'src/components/RetiredCard.tsx': 'export function RetiredCard() { return null; }\n',
      'src/components/static-images.d.ts': "declare module '*.retired';\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), {
        ...emptyConfig,
        retiredSourceRoots: ['src/components'],
      });
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'retired-source-root',
          from: 'src/components/RetiredCard.tsx',
        }),
        expect.objectContaining({
          rule: 'retired-source-root',
          from: 'src/components/static-images.d.ts',
        }),
      ]));
      expect(report.issues).toHaveLength(2);
    });
  });

  it('rejects unowned top-level src files and directories', () => {
    usingProject({
      'src/services/catalog.ts': 'export const catalog = true;\n',
      'src/legacy.ts': 'export const legacy = true;\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ rule: 'unowned-src-root', from: 'src/services' }),
        expect.objectContaining({ rule: 'unowned-src-root', from: 'src/legacy.ts' }),
      ]));
    });
  });

  it('ignores hidden files and empty directories left by a source migration', () => {
    usingProject({
      'src/app/page.ts': 'export const page = true;\n',
      'src/.DS_Store': 'local metadata\n',
      'src/legacy/.DS_Store': 'local metadata\n',
    }, (projectRoot) => {
      fs.mkdirSync(path.join(projectRoot, 'src/empty/nested'), { recursive: true });
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual([]);
    });
  });

  it('allows app-local composition and public entries but rejects app imports of unowned targets', () => {
    const appConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      srcTopLevelRoots: [...emptyConfig.srcTopLevelRoots, 'src/services'],
      publicEntries: [{
        id: 'catalog.public',
        sourceRoot: 'src/modules/catalog/public',
        entryFile: 'src/modules/catalog/public/index.ts',
        importPath: '@/modules/catalog/public',
        runtimeKind: 'browser-safe',
      }],
    };
    usingProject({
      'src/app/composition.ts': "import { local } from './local';\nimport { value } from '@/modules/catalog/public';\nexport const composed = local + value;\n",
      'src/app/local.ts': 'export const local = 1;\n',
      'src/modules/catalog/public/index.ts': 'export const value = 2;\n',
      'src/services/private.ts': 'export const privateValue = 3;\n',
    }, (projectRoot) => {
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), appConfig).issues).toEqual([]);

      writeProjectFile(
        projectRoot,
        'src/app/composition.ts',
        "import { privateValue } from '../services/private';\nexport const composed = privateValue;\n",
      );
      expect(evaluateModuleBoundaries(buildGraph(projectRoot), appConfig).issues).toEqual([
        expect.objectContaining({
          rule: 'owned-source-imports-unowned',
          from: 'src/app/composition.ts',
          to: 'src/services/private.ts',
        }),
      ]);
    });
  });

  it('resolves package imports to runtime targets and keeps them visible to boundary rules', () => {
    const packageImportConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'catalog.consumer',
          sourceRoot: 'src/modules/catalog/consumer',
          entryFile: 'src/modules/catalog/consumer/index.ts',
          importPath: '@/modules/catalog/consumer',
          runtimeKind: 'browser-safe',
        },
        {
          id: 'catalog.publishing.config',
          sourceRoot: 'src/modules/catalog/publishing/config',
          entryFile: 'src/modules/catalog/publishing/config/agent-friendly.mjs',
          importPath: '#publishing/agent-friendly',
          runtimeKind: 'browser-safe',
        },
      ],
    };
    usingProject({
      'package.json': `${JSON.stringify({
        type: 'module',
        imports: {
          '#publishing/agent-friendly': './src/modules/catalog/publishing/config/agent-friendly.mjs',
        },
      }, null, 2)}\n`,
      'src/modules/catalog/consumer/index.ts': "import { enabled } from '#publishing/agent-friendly';\nexport { enabled };\n",
      'src/modules/catalog/publishing/config/agent-friendly.mjs': 'export const enabled = true;\n',
      'src/modules/catalog/publishing/config/agent-friendly.d.mts': 'export const enabled: true;\n',
    }, (projectRoot) => {
      const graph = buildGraph(projectRoot);
      const consumer = graph.nodes.get(path.join(
        projectRoot,
        'src/modules/catalog/consumer/index.ts',
      ));
      expect(consumer?.imports).toEqual(expect.arrayContaining([
        expect.objectContaining({
          specifier: '#publishing/agent-friendly',
          to: path.join(
            projectRoot,
            'src/modules/catalog/publishing/config/agent-friendly.mjs',
          ),
        }),
      ]));
      expect(evaluateModuleBoundaries(graph, packageImportConfig).issues).toEqual([
        expect.objectContaining({
          rule: 'disallowed-entry-edge',
          from: 'src/modules/catalog/consumer/index.ts',
          to: 'src/modules/catalog/publishing/config/agent-friendly.mjs',
        }),
      ]);
    });
  });

  it('preserves resource query resolution', () => {
    usingProject({
      'src/app/consumer.ts': "import icon from './icon.png?inline';\nvoid icon;\n",
      'src/app/icon.png': 'fixture',
    }, (projectRoot) => {
      const graph = buildGraph(projectRoot);
      const consumer = graph.nodes.get(path.join(projectRoot, 'src/app/consumer.ts'));
      expect(consumer?.imports[0]).toEqual(expect.objectContaining({
        specifier: './icon.png?inline',
        to: path.join(projectRoot, 'src/app/icon.png'),
      }));
    });
  });

  it('requires exact public entries and registered edges in strict roots', () => {
    const strictConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'catalog.a',
          sourceRoot: 'src/modules/catalog/a',
          entryFile: 'src/modules/catalog/a/index.ts',
          importPath: '@/modules/catalog/a',
          runtimeKind: 'browser-safe',
        },
        {
          id: 'catalog.b',
          sourceRoot: 'src/modules/catalog/b',
          entryFile: 'src/modules/catalog/b/index.ts',
          importPath: '@/modules/catalog/b',
          additionalEntries: [{
            entryFile: 'src/modules/catalog/b/read.ts',
            importPath: '@/modules/catalog/b/read',
          }],
          runtimeKind: 'browser-safe',
        },
      ],
      allowedEntryEdges: [{ from: 'catalog.a', to: 'catalog.b' }],
    };
    usingProject({
      'src/modules/catalog/a/index.ts': "import { value } from '@/modules/catalog/b/internal';\nexport { value };\n",
      'src/modules/catalog/b/index.ts': "export { value } from './internal';\n",
      'src/modules/catalog/b/read.ts': "export { value } from './internal';\n",
      'src/modules/catalog/b/internal.ts': 'export const value = 1;\n',
    }, (projectRoot) => {
      const deepImport = evaluateModuleBoundaries(buildGraph(projectRoot), strictConfig);
      expect(deepImport.issues.some((issue) => issue.rule === 'deep-import')).toBe(true);

      writeProjectFile(
        projectRoot,
        'src/modules/catalog/a/index.ts',
        "import { value } from '@/modules/catalog/b';\nexport { value };\n",
      );
      const disallowedEdge = evaluateModuleBoundaries(buildGraph(projectRoot), {
        ...strictConfig,
        allowedEntryEdges: [],
      });
      expect(disallowedEdge.issues.some((issue) => issue.rule === 'disallowed-entry-edge')).toBe(true);

      const publicEntry = evaluateModuleBoundaries(buildGraph(projectRoot), strictConfig);
      expect(publicEntry.issues).toEqual([]);

      writeProjectFile(
        projectRoot,
        'src/modules/catalog/a/index.ts',
        "import { value } from '@/modules/catalog/b/read';\nexport { value };\n",
      );
      const additionalPublicEntry = evaluateModuleBoundaries(
        buildGraph(projectRoot),
        strictConfig,
      );
      expect(additionalPublicEntry.issues).toEqual([]);
    });
  });

  it('requires strict resource files to have an explicit owner', () => {
    usingProject({
      'src/app/anchor.ts': 'export const anchor = true;\n',
      'src/generated/catalog/record.json': '{"id":1}\n',
      'src/shared/theme.css': ':root { color-scheme: dark; }\n',
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot), emptyConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'unregistered-strict-source',
          from: 'src/generated/catalog/record.json',
        }),
        expect.objectContaining({
          rule: 'unregistered-strict-source',
          from: 'src/shared/theme.css',
        }),
      ]));
      expect(report.issues).toHaveLength(2);
    });
  });

  it('enforces runtime compatibility for registered and build consumers', () => {
    const runtimeConfig: ModuleBoundaryConfig = {
      ...emptyConfig,
      publicEntries: [
        {
          id: 'catalog.server',
          sourceRoot: 'src/modules/catalog/server',
          entryFile: 'src/modules/catalog/server/index.ts',
          importPath: '@/modules/catalog/server',
          runtimeKind: 'server',
        },
        {
          id: 'catalog.ui',
          sourceRoot: 'src/modules/catalog/ui',
          entryFile: 'src/modules/catalog/ui/index.ts',
          importPath: '@/modules/catalog/ui',
          additionalEntries: [{
            entryFile: 'src/modules/catalog/ui/styles.css',
            importPath: '@/modules/catalog/ui/styles.css',
          }],
          runtimeKind: 'client',
        },
        {
          id: 'catalog.build',
          sourceRoot: 'src/modules/catalog/build',
          entryFile: 'src/modules/catalog/build/index.ts',
          importPath: '@/modules/catalog/build',
          runtimeKind: 'build',
        },
        {
          id: 'catalog.browser',
          sourceRoot: 'src/modules/catalog/browser',
          entryFile: 'src/modules/catalog/browser/index.ts',
          importPath: '@/modules/catalog/browser',
          runtimeKind: 'browser-safe',
        },
        {
          id: 'catalog.widget',
          sourceRoot: 'src/modules/catalog/widget',
          entryFile: 'src/modules/catalog/widget/index.ts',
          importPath: '@/modules/catalog/widget',
          runtimeKind: 'widget',
        },
      ],
      allowedEntryEdges: [
        { from: 'catalog.ui', to: 'catalog.server' },
        { from: 'catalog.build', to: 'catalog.ui' },
        { from: 'catalog.browser', to: 'catalog.ui' },
        { from: 'catalog.widget', to: 'catalog.server' },
      ],
    };
    usingProject({
      'src/modules/catalog/server/index.ts': "import 'server-only';\nexport type Secret = string;\n",
      'src/modules/catalog/ui/index.ts': "'use client';\nimport type { Secret } from '@/modules/catalog/server';\nexport type ViewSecret = Secret;\nexport const View = 'view';\n",
      'src/modules/catalog/ui/styles.css': '.view { display: block; }\n',
      'src/modules/catalog/build/index.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
      'src/modules/catalog/browser/index.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
      'src/modules/catalog/widget/index.ts': "import type { Secret } from '@/modules/catalog/server';\nexport type WidgetSecret = Secret;\n",
      'scripts/generate.ts': "import { View } from '@/modules/catalog/ui';\nvoid View;\n",
    }, (projectRoot) => {
      const report = evaluateModuleBoundaries(buildGraph(projectRoot, ['src', 'scripts']), runtimeConfig);
      expect(report.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/ui/index.ts',
          to: 'src/modules/catalog/server/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/build/index.ts',
          to: 'src/modules/catalog/ui/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'scripts/generate.ts',
          to: 'src/modules/catalog/ui/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/browser/index.ts',
          to: 'src/modules/catalog/ui/index.ts',
        }),
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/widget/index.ts',
          to: 'src/modules/catalog/server/index.ts',
        }),
      ]));
      expect(report.issues).not.toEqual(expect.arrayContaining([
        expect.objectContaining({
          rule: 'runtime-boundary',
          from: 'src/modules/catalog/ui/styles.css',
        }),
      ]));
    });
  });
});

function buildGraph(projectRoot: string, sourceRoots: readonly string[] = ['src']) {
  return buildImportGraph({ projectRoot, tsconfigPath: 'tsconfig.json', sourceRoots });
}

function usingProject(
  files: Record<string, string>,
  assertion: (projectRoot: string) => void,
): void {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-boundaries-'));
  try {
    writeProjectFile(projectRoot, 'tsconfig.json', `${JSON.stringify({
      compilerOptions: {
        allowJs: true,
        baseUrl: '.',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        paths: { '@/*': ['src/*'] },
        resolveJsonModule: true,
      },
      include: ['src', 'apps', 'scripts'],
    }, null, 2)}\n`);
    for (const [file, contents] of Object.entries(files)) {
      writeProjectFile(projectRoot, file, contents);
    }
    assertion(projectRoot);
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
}

function writeProjectFile(projectRoot: string, file: string, contents: string): void {
  const target = path.join(projectRoot, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}
