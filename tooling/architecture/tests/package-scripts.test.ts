import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { minimatch } from 'minimatch';

type PackageJson = {
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
type VercelJson = {
  buildCommand?: string;
  crons?: Array<{ path?: string; schedule?: string }>;
  git?: {
    deploymentEnabled?: Record<string, boolean>;
  };
};
type TurboTask = {
  cache?: boolean;
  env?: string[];
  outputs?: string[];
  passThroughEnv?: string[];
  persistent?: boolean;
};
type TurboConfig = {
  extends?: string[];
  globalEnv?: string[];
  tasks?: Record<string, TurboTask>;
};

const root = process.cwd();
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as PackageJson;
const catalogDataPackageJson = JSON.parse(
  readFileSync(resolve(root, 'packages/catalog-data/package.json'), 'utf8'),
) as PackageJson;
const catalogPackageJson = JSON.parse(
  readFileSync(resolve(root, 'packages/catalog/package.json'), 'utf8'),
) as PackageJson;
const schemaPackageJson = JSON.parse(
  readFileSync(resolve(root, 'packages/schema/package.json'), 'utf8'),
) as PackageJson;
const authPackageJson = JSON.parse(
  readFileSync(resolve(root, 'packages/auth/package.json'), 'utf8'),
) as PackageJson;
const wikiPackageJson = JSON.parse(
  readFileSync(resolve(root, 'apps/wiki/package.json'), 'utf8'),
) as PackageJson;
const workshopPackageJson = JSON.parse(
  readFileSync(resolve(root, 'apps/workshop/package.json'), 'utf8'),
) as PackageJson;
const scriptsPackageJson = JSON.parse(
  readFileSync(resolve(root, 'apps/scripts/package.json'), 'utf8'),
) as PackageJson;
const architecturePackageJson = JSON.parse(
  readFileSync(resolve(root, 'tooling/architecture/package.json'), 'utf8'),
) as PackageJson;
const turboConfig = JSON.parse(readFileSync(resolve(root, 'turbo.json'), 'utf8')) as TurboConfig;
const wikiTurboConfig = JSON.parse(
  readFileSync(resolve(root, 'apps/wiki/turbo.json'), 'utf8'),
) as TurboConfig;
const workshopTurboConfig = JSON.parse(
  readFileSync(resolve(root, 'apps/workshop/turbo.json'), 'utf8'),
) as TurboConfig;
const scriptsTurboConfig = JSON.parse(
  readFileSync(resolve(root, 'apps/scripts/turbo.json'), 'utf8'),
) as TurboConfig;
const architectureTurboConfig = JSON.parse(
  readFileSync(resolve(root, 'tooling/architecture/turbo.json'), 'utf8'),
) as TurboConfig;
const wikiVercelJson = JSON.parse(
  readFileSync(resolve(root, 'apps/wiki/vercel.json'), 'utf8'),
) as VercelJson;
const workshopVercelJson = JSON.parse(
  readFileSync(resolve(root, 'apps/workshop/vercel.json'), 'utf8'),
) as VercelJson;
const scriptsVercelJson = JSON.parse(
  readFileSync(resolve(root, 'apps/scripts/vercel.json'), 'utf8'),
) as VercelJson;
const catalogDataVitestConfig = readFileSync(
  resolve(root, 'packages/catalog-data/vitest.config.ts'),
  'utf8',
);
const catalogDataHeavyTests = [
  {
    pathname: 'packages/catalog-data/src/build/build-data.integration.test.ts',
    timeoutName: 'DATASET_BUILD_TIMEOUT_MS',
    callSites: 1,
  },
  {
    pathname: 'packages/catalog-data/src/versions/staged-version-compile.test.ts',
    timeoutName: 'STAGED_COMPILE_TIMEOUT_MS',
    callSites: 1,
  },
  {
    pathname:
      'packages/catalog-data/src/workshop/card-manifests/build/'
      + 'generate-published-manifests.test.ts',
    timeoutName: 'MANIFEST_MATERIALIZATION_TIMEOUT_MS',
    callSites: 2,
  },
].map((entry) => ({
  ...entry,
  source: readFileSync(resolve(root, entry.pathname), 'utf8'),
}));
const catalogDataFiveMinuteTimeoutOwners = readdirSync(
  resolve(root, 'packages/catalog-data/src'),
  { recursive: true, withFileTypes: true },
).flatMap((entry) => {
  if (
    !entry.isFile()
    || (!entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx'))
  ) {
    return [];
  }
  const pathname = resolve(entry.parentPath, entry.name);
  const source = readFileSync(pathname, 'utf8');
  return [...source.matchAll(/\b300_000\b/gu)].map(() =>
    pathname.slice(root.length + 1),
  );
}).sort();
const wikiRedisProviderRunner = readFileSync(
  resolve(root, 'apps/wiki/tooling/applause/run-redis-provider-tests.ts'),
  'utf8',
);

describe('monorepo package scripts', () => {
  it('preserves the public Widget and Catalog command names through workspace owners', () => {
    expect(packageJson.scripts?.['build:data']).toContain('@daoyuan/catalog-data');
    expect(packageJson.scripts?.['build:script']).toBe('pnpm --filter @daoyuan/scripts build:script');
    expect(packageJson.scripts?.['publish:script']).toBe('pnpm --filter @daoyuan/scripts publish:script');
    expect(packageJson.scripts?.['release:script:prod']).toBe(
      'pnpm --filter @daoyuan/scripts release:script:prod',
    );
    expect(packageJson.scripts?.['generate:redis-scripts']).toBe(
      'pnpm --filter @daoyuan/wiki generate:redis-scripts',
    );
    expect(packageJson.scripts?.['validate:catalog-versions']).toContain('@daoyuan/catalog-data');
  });

  it('exposes explicit dry-run-first Workshop role operator commands at the root', () => {
    expect(workshopPackageJson.scripts?.['db:bootstrap-admin']).toBe(
      'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/bootstrap-admin.ts',
    );
    expect(workshopPackageJson.scripts?.['db:grant-moderator']).toBe(
      'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/grant-role.ts --role moderator',
    );
    expect(workshopPackageJson.scripts?.['db:grant-admin']).toBe(
      'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/grant-role.ts --role admin',
    );

    const rootCommands = {
      'workshop:bootstrap-admin:preview': 'pnpm --filter @daoyuan/workshop exec vercel env run --environment=preview -- pnpm db:bootstrap-admin --environment preview',
      'workshop:bootstrap-admin:production': 'pnpm --filter @daoyuan/workshop exec vercel env run --environment=production -- pnpm db:bootstrap-admin --environment production',
      'workshop:grant-moderator:preview': 'pnpm --filter @daoyuan/workshop exec vercel env run --environment=preview -- pnpm db:grant-moderator --environment preview',
      'workshop:grant-moderator:production': 'pnpm --filter @daoyuan/workshop exec vercel env run --environment=production -- pnpm db:grant-moderator --environment production',
      'workshop:grant-admin:preview': 'pnpm --filter @daoyuan/workshop exec vercel env run --environment=preview -- pnpm db:grant-admin --environment preview',
      'workshop:grant-admin:production': 'pnpm --filter @daoyuan/workshop exec vercel env run --environment=production -- pnpm db:grant-admin --environment production',
    } as const;
    for (const [name, command] of Object.entries(rootCommands)) {
      expect(packageJson.scripts?.[name]).toBe(command);
      expect(command).not.toContain('--apply');
    }
  });

  it('fails Catalog builds closed when published CardManifest projections are stale', () => {
    expect(catalogDataPackageJson.scripts?.['validate:workshop-card-manifests']).toContain(
      'generate-published-manifests.ts --check',
    );
    expect(catalogDataPackageJson.scripts?.['build:data']).toContain(
      'pnpm validate:workshop-card-manifests &&',
    );
  });

  it('exposes all-zone and zone-specific local development commands', () => {
    expect(packageJson.scripts?.dev).toContain('turbo run dev:vercel');
    expect(packageJson.scripts?.['dev:wiki']).toContain('@daoyuan/wiki dev:vercel');
    expect(packageJson.scripts?.['dev:workshop']).toContain('@daoyuan/workshop dev:vercel');
    expect(packageJson.scripts?.['dev:scripts']).toContain('@daoyuan/scripts dev:vercel');

    for (const appPackage of [wikiPackageJson, workshopPackageJson, scriptsPackageJson]) {
      expect(appPackage.scripts?.dev).toContain('next dev');
      expect(appPackage.scripts?.dev).not.toContain('vercel dev');
      expect(appPackage.scripts?.['dev:vercel']).toContain('vercel dev');
    }
    expect(scriptsPackageJson.scripts?.['predev:vercel']).toBe('pnpm build:test-assets');
    expect(turboConfig.tasks?.['dev:vercel']).toMatchObject({ cache: false, persistent: true });
  });

  it('safely rotates every zone Next dev cache before a clean restart', () => {
    const devClean = packageJson.scripts?.['dev:clean'] ?? '';
    expect(devClean).toContain('pnpm kill 3000');
    expect(devClean).toContain('pnpm kill 3001');
    expect(devClean).toContain('pnpm kill 3002');
    expect(devClean).toContain('tsx tooling/dev/rotate-next-dev-cache.ts');
    expect(devClean).toContain('pnpm dev');
    expect(devClean).not.toContain('rm -rf');

    const rotator = readFileSync(resolve(root, 'tooling/dev/rotate-next-dev-cache.ts'), 'utf8');
    for (const appName of ['wiki', 'workshop', 'scripts']) {
      expect(rotator).toContain(`'${appName}'`);
    }
    expect(rotator).toContain("join(repositoryRoot, 'apps', appName, '.next', 'dev')");
    expect(rotator).toContain("const ARCHIVE_ROOT = '/tmp'");
    expect(rotator).toContain(
      'join(ARCHIVE_ROOT, `daoyuan-${appName}-next-dev-${timestamp}`)',
    );
  });

  it('models build and development environment inputs in Turbo strict mode', () => {
    const buildEnvironmentByApp = new Map<TurboConfig, string[]>([
      [wikiTurboConfig, [
        'DAOYUAN_ENABLE_AGENT_FRIENDLY',
        'DAOYUAN_SCRIPTS_ZONE_ENABLED',
        'DAOYUAN_WORKSHOP_ZONE_ENABLED',
        'NEXT_PUBLIC_CANONICAL_ORIGIN',
        'NEXT_PUBLIC_LEGACY_ORIGINS',
        'NEXT_PUBLIC_SITE_URL',
        'SCRIPTS_ZONE_ORIGIN',
        'VERCEL_BRANCH_URL',
        'VERCEL_PROJECT_PRODUCTION_URL',
        'WORKSHOP_ZONE_ORIGIN',
      ]],
      [workshopTurboConfig, [
        'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
        'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
        'DAOYUAN_WORKSHOP_ZONE_ENABLED',
        'PUBLIC_SITE_ORIGIN',
        'WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN',
      ]],
      [scriptsTurboConfig, [
        'DAOYUAN_SCRIPTS_ZONE_ENABLED',
        'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
        'NEXT_PUBLIC_CANONICAL_ORIGIN',
        'NEXT_PUBLIC_SCRIPT_APP_ORIGIN',
        'NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN',
        'NEXT_PUBLIC_SITE_URL',
        'VERCEL_BRANCH_URL',
      ]],
    ]);
    const requiredDevelopmentEnvironment = [
      ...new Set([...buildEnvironmentByApp.values()].flat()),
      'VERCEL_URL',
    ];
    const runtimeOnlyEnvironment = [
      'APPLAUSE_ALLOWED_ORIGINS',
      'APPLAUSE_IP_HMAC_SECRET',
      'BLOB_STORE_ID',
      'BLOB_WEBHOOK_PUBLIC_KEY',
      'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
      'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN',
      'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
      'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN',
      'CRON_SECRET',
      'DAOYUAN_AUTH_ORIGIN',
      'DAOYUAN_AUTH_SESSION_SECRET',
      'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
      'DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET',
      'DAOYUAN_DISCORD_CLIENT_ID',
      'DAOYUAN_DISCORD_CLIENT_SECRET',
      'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
      'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
      'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
      'KV_REST_API_READ_ONLY_TOKEN',
      'KV_REST_API_TOKEN',
      'KV_REST_API_URL',
      'KV_URL',
      'OG_FONT_CDN_BASE_URL',
      'REDIS_URL',
      'STORAGE_PREVIEW_DATABASE_URL',
      'STORAGE_PROD_DATABASE_URL',
      'VERCEL_URL',
    ];
    const deploymentScopedEnvironment = [
      'VERCEL_DEPLOYMENT_ID',
      'VERCEL_URL',
    ];

    expect(turboConfig.tasks?.build?.env).toBeUndefined();
    expect(turboConfig.tasks?.build?.passThroughEnv).toEqual(
      expect.arrayContaining(runtimeOnlyEnvironment),
    );
    for (const environmentName of deploymentScopedEnvironment) {
      expect(turboConfig.globalEnv ?? []).not.toContain(environmentName);
    }
    for (const [appTurboConfig, buildEnvironment] of buildEnvironmentByApp) {
      expect(appTurboConfig.extends).toEqual(['//']);
      expect(appTurboConfig.tasks?.build?.env).toEqual(buildEnvironment);
      for (const environmentName of deploymentScopedEnvironment) {
        expect(appTurboConfig.tasks?.build?.env ?? []).not.toContain(environmentName);
      }
    }
    for (const buildCapturedWorkshopConfiguration of [
      'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
      'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
    ]) {
      expect(workshopTurboConfig.tasks?.build?.env).toContain(
        buildCapturedWorkshopConfiguration,
      );
      expect(turboConfig.tasks?.build?.passThroughEnv ?? []).not.toContain(
        buildCapturedWorkshopConfiguration,
      );
    }
    for (const appTurboConfig of buildEnvironmentByApp.keys()) {
      expect(appTurboConfig.tasks?.build?.env ?? []).not.toContain(
        'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
      );
    }
    expect(turboConfig.tasks?.['build:script']?.env).toEqual(expect.arrayContaining([
      'NEXT_PUBLIC_CANONICAL_ORIGIN',
      'NEXT_PUBLIC_SCRIPT_APP_ORIGIN',
      'NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN',
      'NEXT_PUBLIC_SITE_URL',
      'VERCEL_BRANCH_URL',
    ]));
    for (const environmentName of deploymentScopedEnvironment) {
      expect(turboConfig.tasks?.['build:script']?.env ?? []).not.toContain(environmentName);
    }
    for (const taskName of ['dev', 'dev:vercel']) {
      expect(turboConfig.tasks?.[taskName]?.passThroughEnv).toEqual(
        expect.arrayContaining([
          ...requiredDevelopmentEnvironment,
          'DAOYUAN_AUTH_ORIGIN',
          'DAOYUAN_AUTH_SESSION_SECRET',
          'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
          'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
          'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
          'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
          'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN',
          'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
          'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN',
          'CRON_SECRET',
          'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
          'DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET',
        ]),
      );
      expect(turboConfig.tasks?.[taskName]?.env).toBeUndefined();
    }
    for (const task of [
      turboConfig.tasks?.build,
      turboConfig.tasks?.dev,
      turboConfig.tasks?.['dev:vercel'],
      ...[...buildEnvironmentByApp.keys()].map((config) => config.tasks?.build),
    ]) {
      expect([
        ...(task?.env ?? []),
        ...(task?.passThroughEnv ?? []),
      ]).not.toContain('DAOYUAN_WORKSHOP_BOOTSTRAP_ADMIN_PUBLISHER_ID');
    }
  });

  it('caches generated Scripts assets and keeps commit checks aligned with every boundary gate', () => {
    expect(turboConfig.tasks?.build?.outputs).toContain('public/scripts/*/latest/**');
    expect(turboConfig.tasks?.['build:script']?.outputs).toContain(
      'public/scripts/*/latest/**',
    );
    expect(turboConfig.tasks?.['validate:module-boundaries']?.cache).toBe(false);
    expect(packageJson.scripts?.['check:affected']).toBe(
      'pnpm check:root && turbo run typecheck lint test --affected && pnpm validate:module-boundaries',
    );
    expect(packageJson.scripts?.['check:root']).toBe('pnpm typecheck:root && pnpm lint:root');
    expect(readFileSync(resolve(root, '.husky/pre-commit'), 'utf8').trim()).toBe(
      'pnpm check:affected',
    );
  });

  it('typechecks tests separately when production configs exclude them', () => {
    for (const workspacePackage of [
      wikiPackageJson,
      catalogPackageJson,
      catalogDataPackageJson,
      authPackageJson,
      schemaPackageJson,
    ]) {
      expect(workspacePackage.scripts?.typecheck).toBe(
        'tsc -p tsconfig.json --noEmit && tsc -p tsconfig.test.json --noEmit',
      );
    }
  });

  it('runs workspace Vitest suites and includes the Workshop Workflow runtime suite', () => {
    expect(packageJson.scripts?.test).toBe('turbo run test');
    expect(packageJson.scripts?.['test:workflow']).toContain('@daoyuan/workshop');
    expect(packageJson.scripts?.['test:workflow']).toContain('test:workflow');

    for (const workspacePackage of [
      architecturePackageJson,
      wikiPackageJson,
      scriptsPackageJson,
      catalogPackageJson,
      catalogDataPackageJson,
      authPackageJson,
      schemaPackageJson,
    ]) {
      expect(workspacePackage.scripts?.test).toContain('vitest');
      expect(workspacePackage.scripts?.test).not.toContain('jest');
      expect(workspacePackage.scripts?.test).not.toContain('experimental-vm-modules');
    }

    expect(architecturePackageJson.scripts?.test).toContain('vitest.config.ts');
    expect(workshopPackageJson.scripts?.['test:unit']).toContain('vitest.config.ts');
    expect(workshopPackageJson.scripts?.['test:workflow']).toContain(
      'vitest.workflow.config.ts',
    );
    expect(workshopPackageJson.scripts?.test).toMatch(/test:unit.*&&.*test:workflow/u);
  });

  it('bounds Catalog data CI concurrency and only widens identified heavy tests', () => {
    expect(catalogDataVitestConfig).toContain('maxWorkers: 1');
    expect(catalogDataVitestConfig).toContain('fileParallelism: false');
    expect(catalogDataVitestConfig).not.toContain('testTimeout');
    let callSites = 0;
    for (const test of catalogDataHeavyTests) {
      expect(test.source).toContain(
        `const ${test.timeoutName} = 300_000;`,
      );
      const usages = [
        ...test.source.matchAll(
          new RegExp(`\\}, ${test.timeoutName}\\);`, 'gu'),
        ),
      ];
      expect(usages).toHaveLength(test.callSites);
      callSites += usages.length;
    }
    expect(callSites).toBe(4);
    expect(catalogDataFiveMinuteTimeoutOwners).toEqual([
      'packages/catalog-data/src/build/build-data.integration.test.ts',
      'packages/catalog-data/src/versions/staged-version-compile.test.ts',
      'packages/catalog-data/src/workshop/card-manifests/build/'
        + 'generate-published-manifests.test.ts',
    ]);
  });

  it('isolates the measured Workshop lint and typecheck heaps from other CI tasks', () => {
    expect(workshopPackageJson.scripts?.['lint:ci']).toBe(
      'NODE_OPTIONS=--max-old-space-size=3072 pnpm lint',
    );
    expect(workshopPackageJson.scripts?.['typecheck:ci']).toBe(
      'NODE_OPTIONS=--max-old-space-size=3072 pnpm typecheck',
    );
    expect(packageJson.scripts?.['check:ci']).toBe(
      'pnpm check:root'
      + ' && pnpm --filter @daoyuan/workshop lint:ci'
      + " && turbo run lint --filter='!@daoyuan/workshop' --concurrency=2"
      + ' && pnpm --filter @daoyuan/workshop typecheck:ci'
      + " && turbo run typecheck --filter='!@daoyuan/workshop' --concurrency=2"
      + ' && turbo run test --only --concurrency=2'
      + ' && pnpm validate:module-boundaries',
    );
  });

  it('keeps verification explicit and Vercel builds filtered to Wiki dependencies', () => {
    expect(packageJson.scripts?.['validate:module-boundaries']).toContain('@daoyuan/verification');
    expect(packageJson.scripts?.['validate:architecture-baselines']).toContain('@daoyuan/architecture');
    expect(packageJson.scripts?.['update:architecture-baselines']).toContain('@daoyuan/architecture');
    expect(wikiVercelJson.buildCommand).toBe(
      'pnpm --dir ../.. exec turbo run build --filter=@daoyuan/wiki...',
    );
    expect(packageJson.scripts?.build).toBe('turbo run build');
    expect(packageJson.scripts?.['build:ci']).toBe(
      'turbo run build --concurrency=2',
    );
    expect(architectureTurboConfig.tasks?.test).toEqual({ cache: false });
    expect(packageJson.scripts?.build).not.toContain('publish:script');
    expect(workshopPackageJson.scripts?.['verify:http-semantics']).toBe(
      'tsx tooling/http/verify-public-route-semantics.ts',
    );
    expect(
      workshopPackageJson.scripts?.['test:e2e:public-production'],
    ).toBe(
      'playwright test --config '
      + 'tooling/browser-fixtures/public-production/playwright.config.ts',
    );
  });

  it('fails resolver verification for tracked or untracked artifact drift', () => {
    const verifyResolver = workshopPackageJson.scripts?.['verify:resolver-wasm'];
    expect(verifyResolver).toContain('cargo fmt --all --check');
    expect(verifyResolver).toContain('cargo clippy --locked');
    expect(verifyResolver).toContain('cargo test --locked');
    expect(verifyResolver).toContain('cargo run --locked -p workshop-resolver-bindgen');
    expect(verifyResolver).toContain(
      'git status --porcelain=v1 --untracked-files=all -- ../generated/resolver',
    );
  });

  it('runs asset GC every 5 minutes and other Workshop maintenance every 15 minutes', () => {
    expect(workshopVercelJson.crons).toEqual([
      {
        path: '/workshop/api/internal/maintenance/assets',
        schedule: '*/5 * * * *',
      },
      {
        path: '/workshop/api/internal/maintenance/publication-cleanup',
        schedule: '*/15 * * * *',
      },
      {
        path: '/workshop/api/internal/maintenance/registry',
        schedule: '*/15 * * * *',
      },
    ]);
  });

  it('exposes explicit Preview and Production Registry publication commands', () => {
    expect(packageJson.scripts?.['publish:registry:preview']).toBe(
      'pnpm --filter @daoyuan/workshop publish:registry:preview',
    );
    expect(packageJson.scripts?.['publish:registry:prod']).toBe(
      'pnpm --filter @daoyuan/workshop publish:registry:prod',
    );
    expect(workshopPackageJson.scripts?.['publish:registry:preview']).toContain(
      'publish-registry.ts preview',
    );
    expect(workshopPackageJson.scripts?.['publish:registry:prod']).toContain(
      'publish-registry.ts prod',
    );
  });

  it('keeps automatic Production deployment frozen while retaining dev Preview', () => {
    for (const vercelJson of [wikiVercelJson, workshopVercelJson, scriptsVercelJson]) {
      expect(vercelJson.git?.deploymentEnabled).toEqual({
        '**': false,
        'codex/workshop-release-hardening': false,
        dev: true,
        main: false,
      });
    }
  });

  it('blocks slash-bearing and unspecified branches with Vercel minimatch semantics', () => {
    const deploymentRules = [
      wikiVercelJson,
      workshopVercelJson,
      scriptsVercelJson,
    ].map((vercelJson) => vercelJson.git?.deploymentEnabled ?? {});
    const deploymentEnabled = (
      rules: Readonly<Record<string, boolean>>,
      branch: string,
    ): boolean => {
      const matches = Object.entries(rules)
        .filter(([pattern]) => minimatch(branch, pattern));
      return matches.length === 0 || matches.some(([, enabled]) => enabled);
    };

    expect(minimatch('codex/workshop-release-hardening', '*')).toBe(false);
    expect(minimatch('codex/workshop-release-hardening', '**')).toBe(true);

    for (const rules of deploymentRules) {
      expect(deploymentEnabled(rules, 'dev')).toBe(true);
      expect(deploymentEnabled(rules, 'main')).toBe(false);
      expect(deploymentEnabled(rules, 'feature/plain')).toBe(false);
      expect(deploymentEnabled(rules, 'feature/nested/branch')).toBe(false);
      expect(deploymentEnabled(rules, 'codex/workshop-release-hardening')).toBe(false);
    }
  });

  it('keeps Workshop database migrations explicit and forward-only', () => {
    expect(workshopPackageJson.scripts?.['db:generate'])
      .toBe('drizzle-kit generate --config=drizzle.config.ts');
    expect(workshopPackageJson.scripts?.['db:check'])
      .toBe(
        'drizzle-kit check --config=drizzle.config.ts'
        + ' && tsx tooling/database/check-migration-contract.ts',
      );
    expect(workshopPackageJson.scripts?.['db:verify-current-lineage'])
      .toBe('tsx tooling/database/verify-current-lineage-catalog.ts');
    expect(workshopPackageJson.scripts?.['db:verify-current-lineage:pg17'])
      .toBe('tsx tooling/database/verify-current-lineage-postgres17.ts');
    expect(workshopPackageJson.scripts?.['db:verify:pg17'])
      .toBe(
        'pnpm db:verify-rebaseline:pg17'
        + ' && pnpm db:verify-current-lineage:pg17',
      );
    expect(workshopPackageJson.scripts?.['db:migrate:preview'])
      .toBe('tsx tooling/database/run-migrations.ts preview');
    expect(workshopPackageJson.scripts?.['db:migrate:production'])
      .toBe('tsx tooling/database/run-migrations.ts production');
    const workshopScripts = Object.values(workshopPackageJson.scripts ?? {}).join(' ');
    expect(workshopScripts).not.toContain('drizzle-kit migrate');
    expect(workshopScripts).not.toContain('drizzle-kit push');
    expect(workshopPackageJson.scripts?.['db:bootstrap-admin'])
      .toBe(
        'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/bootstrap-admin.ts',
      );
    expect(workshopPackageJson.devDependencies?.tsx).toBe('catalog:');
    for (const script of ['build', 'dev', 'dev:vercel', 'preview']) {
      expect(workshopPackageJson.scripts?.[script]).not.toContain('db:migrate');
      expect(workshopPackageJson.scripts?.[script]).not.toContain('run-migrations');
      expect(workshopPackageJson.scripts?.[script]).not.toContain('db:bootstrap-admin');
    }
  });

  it('keeps provider and streaming performance checks opt-in', () => {
    expect(packageJson.scripts?.['test:redis:provider']).toContain('@daoyuan/wiki');
    expect(packageJson.scripts?.['test:term-summaries:provider']).toContain('@daoyuan/catalog-data');
    expect(wikiPackageJson.scripts?.['test:redis:provider']).toContain(
      'run-redis-provider-tests.ts',
    );
    expect(wikiRedisProviderRunner).toContain('vitest');
    expect(wikiRedisProviderRunner).not.toContain('jest');
    expect(wikiRedisProviderRunner).not.toContain('experimental-vm-modules');
    expect(catalogDataPackageJson.scripts?.['test:provider']).toContain('vitest');
    expect(catalogDataPackageJson.scripts?.['test:provider']).toContain(
      'DAOYUAN_TEST_OPENAI_PROVIDER=1',
    );
    expect(packageJson.scripts?.['perf:streaming-compare']).toContain('@daoyuan/scripts');
    expect(packageJson.scripts?.['test:e2e:streaming-perf']).toContain('@daoyuan/scripts');
  });
});
