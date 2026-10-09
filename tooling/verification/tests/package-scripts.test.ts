import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type PackageJson = Readonly<{
  devDependencies?: Readonly<Record<string, string>>;
  scripts?: Readonly<Record<string, string>>;
}>;

type TurboConfig = Readonly<{
  globalDependencies?: readonly string[];
  globalEnv?: readonly string[];
  tasks?: Readonly<Record<string, Readonly<{
    cache?: boolean;
    dependsOn?: readonly string[];
    env?: readonly string[];
    inputs?: readonly string[];
    passThroughEnv?: readonly string[];
  }>>>;
}>;

type VercelConfig = Readonly<{
  buildCommand?: string;
  git?: {
    deploymentEnabled?: Readonly<Record<string, boolean>>;
  };
}>;

const root = process.cwd();

function readJson<T>(pathname: string): T {
  return JSON.parse(readFileSync(resolve(root, pathname), 'utf8')) as T;
}

const rootPackage = readJson<PackageJson>('package.json');
const catalogDataPackage = readJson<PackageJson>('packages/catalog-data/package.json');
const workshopPackage = readJson<PackageJson>('apps/workshop/package.json');
const scriptsPackage = readJson<PackageJson>('apps/scripts/package.json');
const e2ePackage = readJson<PackageJson>('e2e/package.json');
const devToolingPackage = readJson<PackageJson>('tooling/dev/package.json');
const unitTestPackages = [
  'apps/check-ip/package.json',
  'apps/scripts/package.json',
  'apps/wiki/package.json',
  'packages/auth/package.json',
  'packages/catalog/package.json',
  'packages/catalog-data/package.json',
  'packages/cloudflare-waf/package.json',
  'packages/monitoring/package.json',
  'packages/schema/package.json',
  'packages/search/package.json',
  'tooling/verification/package.json',
].map((pathname) => readJson<PackageJson>(pathname));
const turbo = readJson<TurboConfig>('turbo.json');
const appTurbo = {
  wiki: readJson<TurboConfig>('apps/wiki/turbo.json'),
  workshop: readJson<TurboConfig>('apps/workshop/turbo.json'),
  scripts: readJson<TurboConfig>('apps/scripts/turbo.json'),
  verification: readJson<TurboConfig>('tooling/verification/turbo.json'),
} as const;
const vercelConfigs = [
  readJson<VercelConfig>('apps/wiki/vercel.json'),
  readJson<VercelConfig>('apps/workshop/vercel.json'),
  readJson<VercelConfig>('apps/scripts/vercel.json'),
  readJson<VercelConfig>('apps/check-ip/vercel.json'),
];

function scriptValues(pkg: PackageJson): string[] {
  return Object.values(pkg.scripts ?? {});
}

describe('monorepo operational safety', () => {
  it('preserves the supported public commands without duplicating their implementations', () => {
    for (const command of [
      'build:data',
      'build:script',
      'generate:redis-scripts',
      'validate:catalog-versions',
      'publish:script',
      'sync:image:clean',
      'sync:script:cdn-cache',
      'release:script:preview',
      'release:script:prod',
    ]) {
      expect(rootPackage.scripts).toHaveProperty(command);
    }
  });

  it('makes every Workshop deployment command provider- and target-explicit', () => {
    const actions = {
      prepare: 'prepare',
      publish: 'publish',
      check: 'verify',
      deploy: 'deploy',
    } as const;

    for (const provider of ['cloudflare', 'vercel'] as const) {
      for (const target of ['preview', 'production'] as const) {
        for (const [commandAction, runnerAction] of Object.entries(actions)) {
          const workspaceName = commandAction === 'deploy'
            ? `deploy:${provider}:${target}`
            : `deploy:${commandAction}:${provider}:${target}`;
          const rootName = `workshop:${workspaceName}`;

          expect(workshopPackage.scripts?.[workspaceName]).toBe(
            `tsx tooling/deployment/run.ts ${runnerAction} ${provider} ${target}`,
          );
          expect(rootPackage.scripts?.[rootName]).toBe(
            `pnpm --filter @daoyuan/workshop ${workspaceName}`,
          );
        }
      }
    }

    for (const ambiguousName of [
      'deploy:workshop',
      'deploy:workshop:prepare',
      'deploy:workshop:publish',
      'deploy:workshop:check',
    ]) {
      expect(rootPackage.scripts).not.toHaveProperty(ambiguousName);
    }
  });

  it('keeps retired Workshop Registry operators absent', () => {
    for (const removedCommand of [
      'workshop:registry:publish:cloudflare:preview',
      'workshop:registry:publish:cloudflare:production',
      'workshop:registry:publish:vercel:production',
      'workshop:registry:rebuild-empty:cloudflare:preview',
      'workshop:registry:rebuild-empty:cloudflare:production',
    ]) {
      expect(rootPackage.scripts).not.toHaveProperty(removedCommand);
    }
    for (const removedCommand of [
      'registry:rebuild-empty:cloudflare:preview',
      'registry:rebuild-empty:cloudflare:production',
    ]) {
      expect(workshopPackage.scripts).not.toHaveProperty(removedCommand);
    }
    for (const ambiguousName of [
      'publish:registry:preview',
      'publish:registry:prod',
      'workshop:rebuild-empty-registry:preview',
    ]) {
      expect(rootPackage.scripts).not.toHaveProperty(ambiguousName);
    }
  });

  it('keeps Workshop bucket CORS writes target-explicit and opt-in', () => {
    expect(workshopPackage.scripts).toMatchObject({
      'sync:private-cors:preview':
        'tsx tooling/storage/sync-private-bucket-cors.ts preview',
      'sync:private-cors:production':
        'tsx tooling/storage/sync-private-bucket-cors.ts production',
      'sync:public-cors:preview':
        'tsx tooling/storage/sync-public-bucket-cors.ts preview',
      'sync:public-cors:production':
        'tsx tooling/storage/sync-public-bucket-cors.ts production',
    });
    expect(rootPackage.scripts).toMatchObject({
      'workshop:sync:private-cors:preview':
        'pnpm --filter @daoyuan/workshop sync:private-cors:preview',
      'workshop:sync:private-cors:production':
        'pnpm --filter @daoyuan/workshop sync:private-cors:production',
      'workshop:sync:public-cors:preview':
        'pnpm --filter @daoyuan/workshop sync:public-cors:preview',
      'workshop:sync:public-cors:production':
        'pnpm --filter @daoyuan/workshop sync:public-cors:production',
    });
    expect(workshopPackage.scripts?.['sync:public-cors:preview'])
      .not.toContain('--apply');
    expect(workshopPackage.scripts?.['sync:public-cors:production'])
      .not.toContain('--apply');
    expect(workshopPackage.scripts?.['sync:private-cors:preview'])
      .not.toContain('--apply');
    expect(workshopPackage.scripts?.['sync:private-cors:production'])
      .not.toContain('--apply');
  });

  it('fails Catalog builds closed when registered version projections are stale', () => {
    expect(catalogDataPackage.scripts?.['validate:workshop-card-manifests'])
      .toContain('generate-published-manifests.ts --check');
    expect(catalogDataPackage.scripts?.['validate:version-artifacts'])
      .toContain('generate-version-data.ts --check');
    expect(catalogDataPackage.scripts?.['build:data'])
      .toMatch(/validate:version-artifacts.*build-data/u);
  });

  it('keeps CDN writes behind explicit release commands', () => {
    const externalWriteCommands = Object.entries(scriptsPackage.scripts ?? {})
      .filter(([, command]) => (
        command.includes('publish-script-assets')
        || command.includes('release-script-assets')
        || command.includes('sync-script-cdn-cache')
      ))
      .map(([name]) => name)
      .sort();

    expect(externalWriteCommands).toEqual([
      'publish:script',
      'release:script:preview',
      'release:script:prod',
      'sync:script:cdn-cache',
    ]);
    for (const name of ['build', 'build:script', 'build:test-assets', 'dev', 'preview']) {
      expect(scriptsPackage.scripts?.[name] ?? '').not.toMatch(
        /publish-script-assets|release-script-assets/u,
      );
    }
    for (const config of vercelConfigs) {
      expect(config.buildCommand ?? '').not.toMatch(/publish|release:script/u);
    }
  });

  it('keeps privileged Workshop operations out of build and development commands', () => {
    const forbidden = /db:migrate|run-migrations|db:bootstrap-admin|grant-role|publish-registry/u;

    for (const name of [
      'build',
      'dev:cloudflare',
      'dev:vercel',
      'preview:cloudflare',
      'preview:vinext-auth',
      'preview:vercel',
    ]) {
      expect(workshopPackage.scripts?.[name] ?? '').not.toMatch(forbidden);
    }
    for (const config of vercelConfigs) {
      expect(config.buildCommand ?? '').not.toMatch(forbidden);
    }
  });

  it('uses local Wiki configuration for standalone Cloudflare development', () => {
    // TODO(script-text-overpin): the assertions below pin convenience-script
    // text (env-file names, alias chains), not security or persisted
    // contracts. Keep only the security rails in this file (CDN writes gated
    // behind release:script:*, privileged DB ops out of build/dev,
    // deploymentEnabled dev-only) and drop the exact-string pins here and in
    // 'selects one Wiki build provider at each supported entry point'.
    const wikiPackage = readJson<PackageJson>('apps/wiki/package.json');
    const command = wikiPackage.scripts?.['dev:cloudflare'] ?? '';

    expect(command).toContain('node --env-file=.env.local');
    expect(command).not.toContain('.env.cloudflare.preview');
    expect(rootPackage.scripts?.['dev:wiki']).toBe('pnpm --filter @daoyuan/wiki dev');
  });

  it('runs the Workshop auth flow through a built vinext artifact', () => {
    expect(rootPackage.scripts?.['preview:workshop:vinext-auth']).toBe(
      'tsx tooling/dev/run-workshop-vinext-auth-preview.ts',
    );
    expect(rootPackage.scripts).not.toHaveProperty('dev:workshop:vinext-auth');
    expect(workshopPackage.scripts?.['preview:vinext-auth']).toContain(
      'run-cloudflare-artifact-preview.ts',
    );
    expect(workshopPackage.scripts).not.toHaveProperty('dev:vinext-auth');

    const wikiPackage = readJson<PackageJson>('apps/wiki/package.json');
    expect(wikiPackage.scripts).not.toHaveProperty('dev:vinext-auth');
  });

  it('keeps database migration commands explicit and forward-only', () => {
    const commands = scriptValues(workshopPackage).join('\n');

    expect(commands).not.toMatch(/drizzle-kit (?:migrate|push)/u);
    expect(workshopPackage.scripts?.['db:check']).toContain(
      'check-migration-contract.ts',
    );
    expect(workshopPackage.scripts?.['db:migrate:preview']).toMatch(
      /run-migrations\.ts preview$/u,
    );
    expect(workshopPackage.scripts?.['db:migrate:production']).toMatch(
      /run-migrations\.ts production$/u,
    );
  });

  it('routes dry-run role commands through the isolated environment runner', () => {
    expect(workshopPackage.scripts).toMatchObject({
      'env:run:preview': 'tsx tooling/environment/run-vercel-workshop-command.ts preview',
      'env:run:production': 'tsx tooling/environment/run-vercel-workshop-command.ts production',
      'db:bootstrap-admin':
        'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/bootstrap-admin.ts',
      'db:grant-moderator':
        'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/grant-role.ts --role moderator',
      'db:grant-admin':
        'NODE_OPTIONS=--conditions=react-server tsx tooling/identity/grant-role.ts --role admin',
    });

    const roleCommands = {
      'bootstrap-admin': 'db:bootstrap-admin',
      'grant-moderator': 'db:grant-moderator',
      'grant-admin': 'db:grant-admin',
    } as const;
    for (const environment of ['preview', 'production'] as const) {
      for (const [roleCommand, workspaceCommand] of Object.entries(roleCommands)) {
        const command = rootPackage.scripts?.[`workshop:${roleCommand}:${environment}`];

        expect(command).toBe(
          `pnpm --filter @daoyuan/workshop env:run:${environment} `
          + `${workspaceCommand} --environment ${environment}`,
        );
        expect(command).not.toContain('--apply');
        expect(command).not.toContain('vercel env run');
      }
    }
  });

  it('captures public build inputs without putting secrets in cache keys', () => {
    const buildEnvByZone = {
      wiki: appTurbo.wiki.tasks?.build?.env ?? [],
      workshop: appTurbo.workshop.tasks?.build?.env ?? [],
      scripts: appTurbo.scripts.tasks?.build?.env ?? [],
    };

    for (const buildEnv of Object.values(buildEnvByZone)) {
      expect(buildEnv).toEqual(expect.arrayContaining([
        'CI',
        'NODE_ENV',
        'SOURCE_DATE_EPOCH',
        'VERCEL_ENV',
      ]));
    }

    expect(buildEnvByZone.wiki).toEqual(expect.arrayContaining([
      'CLOUDFLARE_WEB_ANALYTICS_TOKEN',
      'DAOYUAN_ASSET_ORIGIN',
      'DAOYUAN_ENVIRONMENT',
      'DAOYUAN_WIKI_PLATFORM_PROVIDER',
      'DAOYUAN_WORKSHOP_ZONE_ENABLED',
      'DAOYUAN_SCRIPTS_ZONE_ENABLED',
      'NEXT_PUBLIC_ASSET_CDN_BASE_URL',
      'WORKSHOP_ZONE_ORIGIN',
      'SCRIPTS_ZONE_ORIGIN',
    ]));
    expect(buildEnvByZone.workshop).toContain('DAOYUAN_WORKSHOP_ZONE_ENABLED');
    expect(buildEnvByZone.scripts).toContain('DAOYUAN_SCRIPTS_ZONE_ENABLED');

    const cacheKeyEnvironment = [
      ...(turbo.globalEnv ?? []),
      ...(turbo.tasks?.build?.env ?? []),
      ...Object.values(buildEnvByZone).flat(),
      ...(turbo.tasks?.['build:script']?.env ?? []),
    ];
    expect(cacheKeyEnvironment).not.toEqual(expect.arrayContaining([
      'DAOYUAN_AUTH_SESSION_SECRET',
      'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
      'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
      'STORAGE_PREVIEW_DATABASE_URL',
      'STORAGE_PROD_DATABASE_URL',
    ]));
    expect(cacheKeyEnvironment).not.toContain('VERCEL_DEPLOYMENT_ID');
    expect(cacheKeyEnvironment).not.toContain('VERCEL_URL');
  });

  it('selects one Wiki build provider at each supported entry point', () => {
    expect(rootPackage.scripts?.dev).toBe('pnpm dev:cloudflare');
    expect(rootPackage.scripts?.['dev:cloudflare']).toContain(
      'WORKSHOP_ZONE_ORIGIN=http://127.0.0.1:3001',
    );
    expect(rootPackage.scripts?.['dev:cloudflare']).toContain(
      'SCRIPTS_ZONE_ORIGIN=http://127.0.0.1:3002',
    );
    expect(rootPackage.scripts?.['dev:cloudflare']).toContain(
      'turbo run dev:cloudflare',
    );
    expect(rootPackage.scripts?.['dev:vercel']).toContain(
      'turbo run dev:vercel',
    );
    expect(rootPackage.scripts?.build).toBe('pnpm build:cloudflare');
    expect(rootPackage.scripts?.['build:cloudflare']).toContain(
      'DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare',
    );
    expect(rootPackage.scripts?.['build:cloudflare']).toContain(
      'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=cloudflare',
    );
    expect(rootPackage.scripts?.['build:vercel']).toContain(
      'DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel',
    );
    expect(rootPackage.scripts?.['build:vercel']).toContain(
      'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=vercel',
    );

    const wikiPackage = readJson<PackageJson>('apps/wiki/package.json');
    expect(wikiPackage.scripts?.build).toBe(
      'tsx tooling/platform/run-build.ts',
    );
    expect(wikiPackage.scripts?.['build:cloudflare']).toContain(
      'DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare',
    );
    expect(wikiPackage.scripts?.['build:vercel']).toContain(
      'DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel',
    );
    expect(workshopPackage.scripts?.['build:cloudflare']).toBe(
      'tsx tooling/deployment/run.ts build cloudflare',
    );
    expect(workshopPackage.scripts?.['build:vercel']).toBe(
      'tsx tooling/deployment/run.ts build vercel',
    );

    const wikiVercel = readJson<VercelConfig>('apps/wiki/vercel.json');
    expect(wikiVercel.buildCommand).toContain(
      'DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel',
    );
  });

  it('makes standalone Workshop development commands provider-explicit', () => {
    expect(rootPackage.scripts).toMatchObject({
      'dev:workshop:cloudflare':
        'DAOYUAN_WORKSHOP_ZONE_ENABLED=true pnpm --filter @daoyuan/workshop dev:cloudflare',
      'dev:workshop:vercel':
        'DAOYUAN_WORKSHOP_ZONE_ENABLED=true pnpm --filter @daoyuan/workshop dev:vercel',
    });
    expect(rootPackage.scripts).not.toHaveProperty('dev:workshop');
    expect(workshopPackage.scripts).not.toHaveProperty('dev');
    expect(workshopPackage.scripts).not.toHaveProperty('preview');
  });

  it('routes Wiki Cloudflare deploy commands through the workspace runner', () => {
    expect(rootPackage.scripts?.['deploy:wiki:preview']).toBe(
      'pnpm --filter @daoyuan/wiki cf:deploy:preview',
    );
    expect(rootPackage.scripts?.['deploy:wiki:production']).toBe(
      'pnpm --filter @daoyuan/wiki cf:deploy:production',
    );
    expect(rootPackage.scripts?.['deploy:wiki:check:preview']).toBe(
      'pnpm --filter @daoyuan/wiki cf:check:preview',
    );
    expect(rootPackage.scripts?.['deploy:wiki:check:production']).toBe(
      'pnpm --filter @daoyuan/wiki cf:check:production',
    );
  });

  it('keeps Cloudflare Workflow orchestration tests in the Workshop gate', () => {
    expect(workshopPackage.scripts?.['test:workflow:cloudflare']).toBe(
      'vitest run --config vitest.workers.config.ts',
    );
    expect(workshopPackage.scripts?.test).toContain(
      'test:workflow:cloudflare',
    );
    expect(workshopPackage.scripts?.lint).toContain(
      'vitest.workers.config.ts',
    );
    expect(workshopPackage.scripts?.typecheck).toContain(
      'tsconfig.workers-test.json',
    );
  });

  it('keeps affected checks precise without weakening full verification', () => {
    const affected = rootPackage.scripts?.['check:affected'] ?? '';
    const complete = rootPackage.scripts?.check ?? '';
    const testTasks = [
      'test:unit',
      'test:resolver-wasm',
      'test:workflow',
      'test:workflow:cloudflare',
    ];
    const staticTasks = [
      'typecheck',
      'lint',
      'validate:module-boundaries',
    ].join(' ');
    const testCommand = `turbo run ${testTasks.join(' ')} --output-logs=new-only --concurrency=1`;
    const checkCommand = `turbo run ${staticTasks} --output-logs=new-only --concurrency=100% && ${testCommand}`;
    const preCommitHook = readFileSync(
      resolve(root, '.husky/pre-commit'),
      'utf8',
    );

    expect(preCommitHook.trim()).toBe('unset GIT_DIR\npnpm check:affected');
    expect(affected).toContain(
      'TURBO_SCM_BASE="$(git merge-base dev-cf HEAD)"',
    );
    expect(affected).toContain('export TURBO_SCM_BASE');
    expect(affected).toBe(
      `TURBO_SCM_BASE="$(git merge-base dev-cf HEAD)" && export TURBO_SCM_BASE && turbo run ${staticTasks} --affected --output-logs=new-only --concurrency=100% && turbo run ${testTasks.join(' ')} --affected --output-logs=new-only --concurrency=1`,
    );
    expect(complete).toBe(checkCommand);
    expect(affected).not.toContain('pnpm validate:module-boundaries');
    expect(turbo.globalDependencies).toBeUndefined();
    expect(turbo.globalEnv).toBeUndefined();
    expect(turbo.tasks?.lint).toMatchObject({
      dependsOn: ['^lint'],
      inputs: expect.arrayContaining([
        '$TURBO_ROOT$/tooling/verification/module-boundaries/**',
        '$TURBO_ROOT$/tsconfig.json',
        '$TURBO_ROOT$/apps/*/package.json',
        '$TURBO_ROOT$/packages/*/package.json',
        '$TURBO_ROOT$/tooling/*/package.json',
      ]),
    });
    expect(turbo.tasks?.['validate:module-boundaries']).toBeUndefined();
    expect(appTurbo.verification.tasks?.['validate:module-boundaries'])
      .toMatchObject({
      inputs: expect.arrayContaining([
        '$TURBO_ROOT$/pnpm-lock.yaml',
        '$TURBO_ROOT$/tsconfig.json',
        '$TURBO_ROOT$/src/**',
        '$TURBO_ROOT$/apps/*/package.json',
        '$TURBO_ROOT$/packages/*/package.json',
        '$TURBO_ROOT$/tooling/*/package.json',
        '$TURBO_ROOT$/apps/*/src/**',
        '$TURBO_ROOT$/apps/workshop/generated/**',
        '$TURBO_ROOT$/packages/*/src/**',
        '$TURBO_ROOT$/packages/catalog-data/generated/**',
        '$TURBO_ROOT$/packages/config/testing/**',
        '$TURBO_ROOT$/tooling/*/src/**',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/**',
        '!$TURBO_ROOT$/**/__fixtures__/**',
        '!$TURBO_ROOT$/**/__tests__/**',
        '!$TURBO_ROOT$/**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}',
        '!$TURBO_ROOT$/**/*.spec.{ts,tsx,mts,cts,js,jsx,mjs,cjs}',
        '!$TURBO_ROOT$/apps/*/src/**/.*/**',
      ]),
    });
    expect(appTurbo.verification.tasks?.['validate:module-boundaries']?.cache)
      .not.toBe(false);
    expect(turbo.tasks).not.toHaveProperty('test:affected');
    expect(turbo.tasks).not.toHaveProperty('test:full');
    expect(turbo.tasks?.['test:unit']).toMatchObject({
      dependsOn: ['^typecheck'],
      env: ['CI', 'NODE_ENV'],
      inputs: expect.arrayContaining([
        '$TURBO_DEFAULT$',
        '$TURBO_ROOT$/packages/config/testing/**',
      ]),
    });
    for (const unitTestPackage of unitTestPackages) {
      expect(unitTestPackage.scripts?.['test:unit']).toBeTruthy();
      expect(unitTestPackage.scripts).not.toHaveProperty('test');
    }
    expect(workshopPackage.scripts).not.toHaveProperty('test:affected');
    expect(workshopPackage.scripts).not.toHaveProperty('test:affected:plan');
    expect(appTurbo.workshop.tasks).not.toHaveProperty('test:affected');
    expect(appTurbo.workshop.tasks).not.toHaveProperty('test:full');
    expect(appTurbo.workshop.tasks).not.toHaveProperty('test:runtime-inputs');
    expect(appTurbo.workshop.tasks?.['test:resolver-wasm']?.inputs).toContain(
      '!solver/target/**',
    );
    expect(appTurbo.workshop.tasks?.['test:unit']).toMatchObject({
      dependsOn: ['^typecheck'],
      env: ['CI', 'NODE_ENV'],
      inputs: expect.arrayContaining([
        '$TURBO_DEFAULT$',
        '$TURBO_ROOT$/packages/config/testing/**',
      ]),
    });
    for (const taskName of ['test:workflow', 'test:workflow:cloudflare']) {
      expect(appTurbo.workshop.tasks?.[taskName]).toMatchObject({
        dependsOn: ['^typecheck'],
        env: ['CI', 'NODE_ENV'],
        inputs: expect.arrayContaining([
          '$TURBO_DEFAULT$',
          '$TURBO_ROOT$/packages/config/testing/**',
        ]),
      });
    }
    expect(rootPackage.scripts).toMatchObject({
      test: testCommand,
      typecheck: 'turbo run typecheck --output-logs=new-only',
      lint: 'turbo run lint --output-logs=new-only',
      check: checkCommand,
    });
    expect(rootPackage.scripts?.check).not.toContain('check:root');
    expect(affected).not.toContain('check:root');
    expect(rootPackage.scripts?.['check:root']).toBe(
      'pnpm typecheck:root && pnpm lint:root',
    );
    expect(rootPackage.scripts?.['typecheck:root']).toContain(
      '--filter @daoyuan/e2e --filter @daoyuan/dev-tooling',
    );
    expect(e2ePackage.scripts).toMatchObject({
      typecheck: 'tsc -p tsconfig.json --noEmit',
      lint: 'eslint . ../playwright.config.ts --max-warnings=0',
    });
    expect(devToolingPackage.scripts).toMatchObject({
      typecheck: 'tsc -p tsconfig.json --noEmit',
      lint: 'eslint . --max-warnings=0',
    });
    for (const internalDependency of [
      '@daoyuan/auth',
      '@daoyuan/catalog',
      '@daoyuan/config',
      '@daoyuan/verification',
    ]) {
      expect(rootPackage.devDependencies).not.toHaveProperty(internalDependency);
      expect(e2ePackage.devDependencies).toHaveProperty(internalDependency);
    }
  });

  it('keeps resolver verification sensitive to generated artifact drift', () => {
    const verify = workshopPackage.scripts?.['verify:resolver-wasm'] ?? '';

    expect(verify).toContain('workshop-resolver-bindgen');
    expect(verify).toContain('git status --porcelain=v1 --untracked-files=all');
    expect(verify).toContain('../generated/resolver');
  });

  it('allows automatic Preview deployment only from dev', () => {
    for (const config of vercelConfigs) {
      const rules = config.git?.deploymentEnabled ?? {};

      expect(rules.dev).toBe(true);
      expect(rules.main).toBe(false);
      expect(rules['**']).toBe(false);
      expect(
        Object.entries(rules)
          .filter(([branch]) => branch !== 'dev')
          .every(([, enabled]) => enabled === false),
      ).toBe(true);
    }
  });

  it('keeps the local release gate comprehensive and side-effect free', () => {
    const verify = rootPackage.scripts?.['verify:local'] ?? '';
    const audit = rootPackage.scripts?.['audit:prod'] ?? '';

    for (const required of [
      'pnpm audit:prod',
      'pnpm check',
      'test:e2e:auth:cookie-flow',
      'test:e2e:auth:dpop-flow',
      'db:check',
      'db:verify-current-lineage',
      'verify:resolver-wasm',
      'test:e2e:navigation',
      'pnpm build',
      'test:e2e:workshop-cloudflare-preview',
      'verify:http-semantics',
    ]) {
      expect(verify).toContain(required);
    }
    expect(audit).toContain('pnpm audit --prod --audit-level high');
    expect(verify).not.toMatch(/publish|release:script|db:migrate/u);
    expect(readFileSync(resolve(root, '.husky/pre-push'), 'utf8').trim())
      .toBe('unset GIT_DIR\npnpm verify:local');
  });
});
