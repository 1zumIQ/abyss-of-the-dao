import { fileURLToPath } from 'node:url';
import vue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

import { errorCausePlugin } from '@daoyuan/verification/error-causes/eslint-plugin';
import {
  createModuleBoundaryPlugin,
  seesEntryKindVocabulary,
} from '@daoyuan/verification/module-boundaries/eslint-plugin';
import { createProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';
import { loadScopedModuleBoundaryConfig } from '@daoyuan/verification/module-boundaries/workspaces';
import { isolateStatePlugin } from './isolate-state/eslint-plugin.mjs';
import { caughtErrorTypedParser, isolateStateTypedParser } from './typed-rule-parser.mjs';
import {
  cryptoSubtleRestriction,
  tavernApiRestriction,
  tavernHostGlobals,
  tavernHostRestrictions,
} from './host-access/restrictions.mjs';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
// A workspace lint sees its own registrations and those of its direct
// workspace dependencies, the same closure as its Turbo `^boundaries` inputs.
const boundaryScope = await loadScopedModuleBoundaryConfig(process.cwd(), projectRoot);
const boundaryPlugin = createModuleBoundaryPlugin({
  projectRoot,
  config: boundaryScope.config,
  resolver: createProjectModuleResolver(projectRoot, 'tsconfig.json', boundaryScope.workspaceDirs),
});
const typeCheckedFiles = [
  'apps/*/src/**/*.{ts,tsx,mts,cts}',
  'apps/*/tooling/**/*.{ts,tsx,mts,cts}',

  'packages/*/tooling/**/*.{ts,tsx,mts,cts}',

  'packages/*/testing/**/*.{ts,tsx,mts,cts}',
  'packages/*/src/**/*.{ts,tsx,mts,cts}',
  'packages/data/generated/**/*.{ts,mts,cts}',
  'tooling/*/**/*.{ts,mts,cts}',
  'e2e/**/*.{ts,mts,cts}',
  'playwright.config.ts',
];
const vueFiles = ['packages/character-creator/src/**/*.vue'];
const productionFiles = ['apps/**/*.{ts,tsx,mts,cts}', 'packages/**/*.{ts,tsx,mts,cts}'];
const tavernScriptFiles = [
  'packages/tavern-runtime/src/**/*.{ts,tsx,mts,cts}',
  'packages/terms-widget/src/**/*.{ts,tsx,mts,cts}',
  'packages/character-creator/src/**/*.{ts,tsx,mts,cts,vue}',
  'packages/applause/src/widget/**/*.{ts,tsx,mts,cts}',
  // The Next pages under apps/scripts/src/app run on the Scripts site, not in SillyTavern.
  'apps/scripts/src/entrypoints/**/*.{ts,tsx,mts,cts}',
];
const isolateStateFiles = ['apps/*/src/**/*.{ts,tsx,mts,cts}', 'packages/*/src/**/*.{ts,tsx,mts,cts}'];
const isolateStateExemptions = [
  '**/*.d.ts',
  '**/*.{test,spec,bench}.*',
  '**/__tests__/**',
  '**/__fixtures__/**',
  '**/testing/**',
  ...tavernScriptFiles,
];
const hostAccessExemptions = [
  'packages/crypto/**',
  'packages/tavern-runtime/src/host-operations/**',
  '**/*.d.ts',
  '**/*.{test,spec}.*',
  '**/e2e/**',
  '**/__fixtures__/**',
  '**/__tests__/**',
  '**/testing/**',
];

export default [
  {
    ignores: [
      '.next/**', 'out/**', 'build/**', 'next-env.d.ts',
      'apps/workshop/src/app/.well-known/workflow/**',
    ],
  },
  {
    // Keep syntax parsing and stale-disable reporting even without residual rules.
    languageOptions: { parser: tseslint.parser, sourceType: 'module' },
  },
  {
    files: [
      '**/*.{ts,tsx,mts,cts}',
      'apps/{wiki,workshop,scripts,check-ip}/**/*.jsx',
    ],
  },
  {
    // Production code keeps the error it replaces; tests may throw freely.
    files: [
      'apps/*/src/**/*.{js,jsx,mjs,ts,tsx,mts,cts}',
      'apps/*/tooling/**/*.{js,jsx,mjs,ts,tsx,mts,cts}',

      'packages/*/tooling/**/*.{js,jsx,mjs,ts,tsx,mts,cts}',

      'packages/*/testing/**/*.{js,jsx,mjs,ts,tsx,mts,cts}',
      'packages/*/src/**/*.{js,jsx,mjs,ts,tsx,mts,cts}',
      'packages/*/generated/**/*.{js,mjs,ts,mts,cts}',
      'packages/config/*.ts',
      'tooling/*/**/*.{js,mjs,ts,mts,cts}',
    ],
    ignores: ['**/*.test.{js,jsx,mjs,ts,tsx,mts,cts}', '**/*.spec.{js,jsx,mjs,ts,tsx,mts,cts}'],
    plugins: { 'daoyuan-errors': errorCausePlugin },
    rules: {
      // tsgolint 7.0.2005 has no project-level custom semantic rule loader.
      'daoyuan-errors/caught-error-cause': 'error',
    },
  },
  {
    // Isolate scope holds only settled values: a Promise kept there belongs to
    // the request that created it (#692, #782). Tavern scripts run in a browser.
    files: isolateStateFiles,
    ignores: isolateStateExemptions,
    plugins: { 'daoyuan-isolate': isolateStatePlugin },
    rules: { 'daoyuan-isolate/settled-isolate-state': 'error' },
  },
  {
    // Editors keep ProjectService so unsaved imports retain their current types.
    files: typeCheckedFiles,
    ignores: [
      '**/*.test.{ts,tsx,mts,cts}',
      'apps/wiki/src/app/cloudflare-worker.ts',
      'apps/check-ip/src/app/cloudflare-worker.ts',
    ],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: projectRoot } },
  },
  {
    // @daoyuan/crypto owns native selection and fallback; see docs/architecture/compatibility.md.
    files: ['apps/**/*.{ts,tsx,mts,cts}', 'packages/**/*.{ts,tsx,mts,cts}', 'tooling/**/*.{ts,tsx,mts,cts}', 'e2e/**/*.{ts,tsx,mts,cts}'],
    ignores: ['packages/crypto/**', '**/*.d.ts'],
    rules: { 'no-restricted-syntax': ['error', cryptoSubtleRestriction] },
  },
  // A later block's no-restricted-syntax replaces earlier options, so each
  // narrower block repeats the SubtleCrypto restriction.
  {
    // Only the host-operations kernel reaches SillyTavern and Tavern Helper;
    // see docs/compose/spec/tavern-runtime-host-operations.md.
    files: [...productionFiles, ...vueFiles],
    ignores: hostAccessExemptions,
    rules: {
      'no-restricted-syntax': ['error', cryptoSubtleRestriction, ...tavernHostRestrictions],
      'no-restricted-globals': ['error', ...tavernHostGlobals],
    },
  },
  {
    // Tavern script code runs inside SillyTavern, whose /api the kernel owns.
    files: tavernScriptFiles,
    ignores: hostAccessExemptions,
    rules: {
      'no-restricted-syntax': ['error', cryptoSubtleRestriction, ...tavernHostRestrictions, tavernApiRestriction],
    },
  },
  {
    // A Workers RPC method forwards property access to the remote receiver.
    // Keep this convention local to adapters that handle RPC bindings.
    files: [
      'apps/*/src/platform/providers/cloudflare/**/*.ts',
      'apps/*/src/app/cloudflare-worker.ts',
      'packages/agent-runtime/src/**/*.ts',
    ],
    ignores: hostAccessExemptions,
    rules: {
      'no-restricted-syntax': ['error', cryptoSubtleRestriction, ...tavernHostRestrictions, {
        selector: [
          'CallExpression > MemberExpression.callee[computed=false][property.name=/^(call|apply|bind)$/]:not([object.name="Reflect"])',
          'CallExpression > MemberExpression.callee[computed=true][property.value=/^(call|apply|bind)$/]:not([object.name="Reflect"])',
        ].join(', '),
        message: 'Invoke Workers RPC methods directly or use Reflect.apply. Method helpers are dispatched remotely.',
      }],
    },
  },
  {
    // The disk-file runner requests types only for files a residual typed rule needs them for.
    files: typeCheckedFiles,
    languageOptions: {
      parser: process.env.DAOYUAN_LINT_DISK_FILES === 'true' ? caughtErrorTypedParser : tseslint.parser,
    },
  },
  {
    // Only files the isolate-state rule lints request types for its writes.
    files: isolateStateFiles,
    ignores: isolateStateExemptions,
    languageOptions: {
      parser: process.env.DAOYUAN_LINT_DISK_FILES === 'true' ? isolateStateTypedParser : tseslint.parser,
    },
  },
  {
    // No residual typed rule runs on tests, specs or E2E files.
    files: ['**/*.test.{ts,tsx,mts,cts}', '**/*.spec.{ts,tsx,mts,cts}', 'e2e/**/*.{ts,tsx,mts,cts}', 'playwright.config.ts'],
    languageOptions: { parserOptions: { projectService: false, project: null } },
  },
  // Per-kind narrowing belongs to the entry-content owner and registered
  // kind-behavior areas. The rule reads types, so the production source of a
  // workspace that sees the kind vocabulary is parsed with type information.
  ...(seesEntryKindVocabulary(boundaryScope.config) ? [{
    files: ['apps/*/src/**/*.{ts,tsx,mts,cts}', 'packages/*/src/**/*.{ts,tsx,mts,cts}'],
    ignores: [
      '**/*.d.ts',
      '**/*.{test,spec,bench}.*',
      '**/__tests__/**',
      '**/__fixtures__/**',
      '**/testing/**',
      '**/e2e/**',
    ],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: projectRoot },
    },
    plugins: { 'daoyuan-boundaries': boundaryPlugin },
    rules: { 'daoyuan-boundaries/entry-kind-narrowing': 'error' },
  }] : []),
  // Preserve explicit runtime projects after the general typed-rule configuration.
  {
    files: ['apps/wiki/src/app/cloudflare-worker.ts'],
    languageOptions: {
      parserOptions: {
        projectService: false,
        tsconfigRootDir: projectRoot,
        project: ['./apps/wiki/tsconfig.cloudflare.json'],
      },
    },
  },
  {
    files: ['apps/check-ip/src/app/cloudflare-worker.ts'],
    languageOptions: {
      parserOptions: {
        projectService: false,
        tsconfigRootDir: projectRoot,
        project: ['./apps/check-ip/tsconfig.cloudflare.json'],
      },
    },
  },
  {
    files: ['packages/monitoring/src/tracing/cloudflare.ts'],
    languageOptions: {
      parserOptions: {
        projectService: false,
        tsconfigRootDir: projectRoot,
        project: ['./packages/monitoring/tsconfig.cloudflare.json'],
      },
    },
  },
  ...vue.configs['flat/recommended'].map((config) => ({ ...config, files: vueFiles })),
  {
    files: vueFiles,
    languageOptions: {
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
      'daoyuan-boundaries': boundaryPlugin,
    },
    rules: {
      ...tseslint.plugin.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      'daoyuan-boundaries/path-imports': 'error',
    },
  },
];
