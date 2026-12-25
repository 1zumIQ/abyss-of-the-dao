import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

import { moduleBoundaryConfig } from '../module-boundaries/config';
import { createModuleBoundaryPlugin } from '../module-boundaries/eslint-plugin.mjs';
import { createProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';

type LintFixture = {
  name: string;
  file: string;
  code: string;
  rejected?: true;
};

const vitestModuleLoaderMethods = [
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
  'importActual',
  'importMock',
] as const;

const vitestDeepImportFixtures = vitestModuleLoaderMethods.map((method) => ({
  name: `Vitest ${method} loader deep import`,
  rejected: true as const,
  file: `tooling/verification/tests/fixtures/deep-${method}.test.ts`,
  code: `import { vi } from 'vitest';\nvi.${method}('@daoyuan/content/character/registry/character-registry.json');\n`,
}));

const fixtures: LintFixture[] = [
  {
    name: 'owning app Proxy integration test',
    file: 'apps/wiki/tooling/build/platform/locale-fixture.test.ts',
    code: "import { proxy } from '@/proxy';\nvoid proxy;\n",
  },
  {
    name: 'external test Proxy import',
    rejected: true,
    file: 'tooling/verification/tests/fixtures/proxy-consumer.test.ts',
    code: "import { proxy } from '@/proxy';\nvoid proxy;\n",
  },
  {
    name: 'production Proxy import',
    rejected: true,
    file: 'apps/wiki/src/platform/applause/handlers.ts',
    code: "import { proxy } from '@/proxy';\nvoid proxy;\n",
  },
  {
    name: 'external test deep import',
    rejected: true,
    file: 'tooling/verification/tests/fixtures/external-consumer.test.ts',
    code: "import registry from '@daoyuan/content/character/registry/character-registry.json';\nvoid registry;\n",
  },
  {
    name: 'external test private import',
    rejected: true,
    file: 'packages/applause/src/client/fixture.test.ts',
    code: "import { APPLAUSE_QUOTA_SCRIPT_SOURCE } from '../server/redis/scripts/generated/script-sources';\nvoid APPLAUSE_QUOTA_SCRIPT_SOURCE;\n",
  },
  {
    name: 'contained private area from the owning area test',
    file: 'packages/applause/src/server/redis/fixture.test.ts',
    code: "import { APPLAUSE_QUOTA_SCRIPT_SOURCE } from './scripts/generated/script-sources';\nvoid APPLAUSE_QUOTA_SCRIPT_SOURCE;\n",
  },
  {
    name: 'external test app import',
    rejected: true,
    file: 'tooling/verification/tests/fixtures/external-app.test.ts',
    code: "import { AuthClientComposition } from '@/app/composition/AuthClientComposition';\nvoid AuthClientComposition;\n",
  },
  {
    name: 'production deep import',
    rejected: true,
    file: 'apps/wiki/src/platform/applause/handlers.ts',
    code: "import registry from '@daoyuan/content/character/registry/character-registry.json';\nvoid registry;\n",
  },
  ...vitestDeepImportFixtures,
  ...[
    ['require', "require('@daoyuan/content/character/registry/character-registry.json');"],
    ['require.resolve', "require.resolve('@daoyuan/content/character/registry/character-registry.json');"],
    ['dynamic import', "import('@daoyuan/content/character/registry/character-registry.json');"],
  ].map(([name, code]) => ({
    name: `${name} deep import`,
    rejected: true as const,
    file: 'tooling/verification/tests/fixtures/deep-loader.test.ts',
    code: `${code}\n`,
  })),
  {
    name: 'exact public entry from an external test',
    file: 'tooling/verification/tests/fixtures/public-consumer.test.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public asset entry with a bundler query',
    file: 'apps/wiki/src/app/testing/fixture.test.ts',
    code: "import logo from '@daoyuan/sharing/og/logo.png?inline';\nvoid logo;\n",
  },
  {
    name: 'same-module implementation from a colocated test',
    file: 'packages/applause/src/domain/fixture.test.ts',
    code: "import { getBeijingPeriods } from './periods';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'app composition from an app integration test',
    file: 'apps/wiki/src/app/testing/integration/fixture.test.ts',
    code: "import { AuthClientComposition } from '@/app/composition/AuthClientComposition';\nimport { getBeijingPeriods } from '@daoyuan/applause/domain';\nvoid AuthClientComposition;\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'same-package build internals from another directory',
    file: 'packages/data/src/build/fixture.test.ts',
    code: "import type { SourceImageEntry } from '../images/portrait-sources';\nvoid (null as unknown as SourceImageEntry);\n",
  },
  {
    name: 'same-package build entry by relative path from another directory',
    rejected: true,
    file: 'packages/data/src/build/fixture.test.ts',
    code: "import type { ImageAssetManifest } from '../images/image-manifest';\nvoid (null as unknown as ImageAssetManifest);\n",
  },
  {
    name: 'external package build internals',
    rejected: true,
    file: 'tooling/verification/tests/fixtures/build-internals.test.ts',
    code: "import type { SourceImageEntry } from '@daoyuan/data/src/images/portrait-sources';\nvoid (null as unknown as SourceImageEntry);\n",
  },
  {
    name: 'external deep import of a package build entry',
    rejected: true,
    file: 'tooling/verification/tests/fixtures/deep-build-entry.test.ts',
    code: "import type { ImageAssetManifest } from '@daoyuan/data/src/images/image-manifest';\nvoid (null as unknown as ImageAssetManifest);\n",
  },
  {
    name: 'exact Catalog Data build entry',
    file: 'tooling/verification/tests/fixtures/catalog-data-paths.test.ts',
    code: "import { catalogDataPath } from '@daoyuan/data/paths';\nvoid catalogDataPath;\n",
  },
  {
    name: 'exact public entry from e2e',
    file: 'e2e/applause-quota.spec.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public entry from app-owned e2e',
    file: 'apps/wiki/e2e/public-consumer.spec.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'package test support from an App browser fixture harness',
    file: 'apps/workshop/tooling/testing/browser-fixtures/auth/app.tsx',
    code: "import { workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';\nvoid workshopModalTestIds;\n",
  },
  {
    name: 'package browser fixture renders its private components',
    file: 'packages/notifications/e2e/fixtures/center/app.tsx',
    code: "import { NotificationListView } from '../../../src/ui/notification-views';\nvoid NotificationListView;\n",
  },
  {
    name: 'package test harness exercises its private implementation',
    file: 'packages/applause/testing/redis.ts',
    code: "import { APPLAUSE_QUOTA_SCRIPT_SOURCE } from '../src/server/redis/scripts/generated/script-sources';\nvoid APPLAUSE_QUOTA_SCRIPT_SOURCE;\n",
  },
  {
    name: 'package browser fixture uses its own test support',
    file: 'packages/previewer/e2e/fixtures/preview-panel/app.tsx',
    code: "import * as fixture from '@daoyuan/previewer/testing/preview-panel-fixture';\nvoid fixture;\n",
  },
  {
    name: 'package browser fixture cannot use another package test support',
    rejected: true,
    file: 'packages/registry/e2e/fixtures/directory/app.tsx',
    code: "import * as fixture from '@daoyuan/previewer/testing/preview-panel-fixture';\nvoid fixture;\n",
  },
  ...[
    '@daoyuan/assets/testing/memory-blob-platform',
    '@daoyuan/publication/testing/persistence-fixture',
    '@daoyuan/previewer/testing/preview-panel-fixture',
  ].map((specifier): LintFixture => ({
    name: `production cannot import ${specifier}`,
    rejected: true,
    file: 'apps/workshop/src/platform/registry/live-read.ts',
    code: `import * as fixture from '${specifier}';\nvoid fixture;\n`,
  })),
  {
    name: 'package browser fixture imports another package private implementation',
    rejected: true,
    file: 'packages/notifications/e2e/fixtures/center/app.tsx',
    code: "import { APPLAUSE_QUOTA_SCRIPT_SOURCE } from '../../../../applause/src/server/redis/scripts/generated/script-sources';\nvoid APPLAUSE_QUOTA_SCRIPT_SOURCE;\n",
  },
  {
    name: 'package browser fixture imports App implementation',
    rejected: true,
    file: 'packages/notifications/e2e/fixtures/center/app.tsx',
    code: "import { publicWikiRoute } from '../../../../../apps/wiki/src/shared/routing/public-route';\nvoid publicWikiRoute;\n",
  },
  {
    name: 'package build tooling cannot import a private implementation without an entry',
    rejected: true,
    file: 'packages/applause/tooling/build.ts',
    code: "import { APPLAUSE_QUOTA_SCRIPT_SOURCE } from '../src/server/redis/scripts/generated/script-sources';\nvoid APPLAUSE_QUOTA_SCRIPT_SOURCE;\n",
  },
  {
    name: 'exact public entry from a Vitest loader',
    file: 'tooling/verification/tests/fixtures/public-mock.test.ts',
    code: "import { vi } from 'vitest';\nvi.mock('@daoyuan/applause/domain');\n",
  },
  {
    name: 'design-system entry new to a Workshop UI module',
    file: 'apps/workshop/src/app/workshop/[locale]/(site)/_components/WorkshopSiteShell.tsx',
    code: "import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';\nvoid DiagnosticsDisclosure;\n",
  },
  {
    name: 'i18n entry new to a Workshop UI module',
    file: 'apps/workshop/src/app/workshop/[locale]/(site)/_components/WorkshopSiteShell.tsx',
    code: "import { localizedPathname } from '@daoyuan/i18n/routing';\nvoid localizedPathname;\n",
  },
  {
    name: 'design-system import from a package without an edge',
    rejected: true,
    file: 'packages/monitoring/src/browser-sentry.ts',
    code: "import { Button } from '@daoyuan/ui/button';\nvoid Button;\n",
  },
  {
    name: 'i18n import from a package without an edge',
    rejected: true,
    file: 'packages/ui/src/components/state-panel.tsx',
    code: "import { useI18n } from '@daoyuan/i18n/react';\nvoid useI18n;\n",
  },
  {
    name: 'same-app feature and platform imports',
    file: 'apps/workshop/src/platform/review/read-runtime.ts',
    code: "import { getWorkshopMaterializedRegistryRuntime } from '@/platform/registry/materialized-runtime';\nvoid getWorkshopMaterializedRegistryRuntime;\n",
  },
  {
    name: 'owning App browser fixture imports a local shared implementation',
    file: 'apps/wiki/tooling/testing/browser-fixtures/local/app.tsx',
    code: "import { publicWikiRoute } from '@/shared/routing/public-route';\nvoid publicWikiRoute;\n",
  },
  {
    name: 'owning App build tooling imports its deployment configuration',
    file: 'apps/wiki/tooling/build/catalog/local.ts',
    code: "import { parseBareHttpOriginConfig } from '@/platform/assets/config';\nvoid parseBareHttpOriginConfig;\n",
  },
  {
    name: 'owning App root configuration imports its deployment implementation',
    file: 'apps/wiki/next.config.mjs',
    code: "import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';\nvoid isAgentFriendlyEnabled;\n",
  },
  {
    name: 'another App configuration imports Wiki implementation',
    rejected: true,
    file: 'apps/workshop/next.config.mjs',
    code: "import { isAgentFriendlyEnabled } from '../wiki/src/platform/publishing/config/agent-friendly.ts';\nvoid isAgentFriendlyEnabled;\n",
  },
  {
    name: 'App E2E spec imports private App implementation',
    rejected: true,
    file: 'apps/wiki/e2e/local.spec.ts',
    code: "import { publicWikiRoute } from '@/shared/routing/public-route';\nvoid publicWikiRoute;\n",
  },
  {
    name: 'package imports App feature implementation',
    rejected: true,
    file: 'packages/search/src/fixture.ts',
    code: "import { internalRoutePathStorageCodec } from '../../../apps/wiki/src/features/modal/navigation/route-path';\nvoid internalRoutePathStorageCodec;\n",
  },
  {
    name: 'package test imports App implementation',
    rejected: true,
    file: 'packages/search/src/fixture.test.ts',
    code: "import { publicWikiRoute } from '../../../apps/wiki/src/shared/routing/public-route';\nvoid publicWikiRoute;\n",
  },
  {
    name: 'cross-App shared implementation import',
    rejected: true,
    file: 'apps/workshop/src/platform/fixture.ts',
    code: "import { publicWikiRoute } from '../../../wiki/src/shared/routing/public-route';\nvoid publicWikiRoute;\n",
  },
  {
    name: 'additional Workshop Registry public entry',
    file: 'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
    code: "import { createWorkshopRegistryAvailabilityGovernanceProducer } from '@daoyuan/registry/server/governance';\nvoid createWorkshopRegistryAvailabilityGovernanceProducer;\n",
  },
];

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const projectRoot = process.cwd();
const plugin = createModuleBoundaryPlugin({
  projectRoot,
  config: moduleBoundaryConfig,
  resolver: createProjectModuleResolver(projectRoot, 'tsconfig.json'),
});
const ruleTester = new RuleTester({ cwd: projectRoot });

// Both engines implement the same rule API, but publish separate context types.
ruleTester.run('path-imports', plugin.rules!['path-imports'] as unknown as Parameters<RuleTester['run']>[1], {
  valid: fixtures.filter(({ rejected }) => !rejected).map(({ name, file, code }) => ({
    name, filename: file, code,
  })),
  invalid: fixtures.filter(({ rejected }) => rejected).map(({ name, file, code }) => ({
    name, filename: file, code,
    errors: [{ messageId: 'boundary' }],
  })),
});
