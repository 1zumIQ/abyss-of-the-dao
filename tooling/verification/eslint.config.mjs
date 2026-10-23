import { fileURLToPath } from "node:url";
import vue from "eslint-plugin-vue";
import tseslint from "typescript-eslint";
import oxlint from "eslint-plugin-oxlint";
import nativeConfig from "../../.oxlintrc.json" with { type: "json" };

import { createNextEslintConfig } from "@daoyuan/config/eslint/next";
import { errorCausePlugin } from "@daoyuan/verification/error-causes/eslint-plugin";
import { moduleBoundaryConfig } from "@daoyuan/verification/module-boundaries/config";
import { createModuleBoundaryPlugin } from "@daoyuan/verification/module-boundaries/eslint-plugin";
import { createProjectModuleResolver } from "@daoyuan/verification/module-boundaries/resolver";
import { errorCauseParser } from './error-causes/parser.mjs';

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const moduleBoundaryPlugin = createModuleBoundaryPlugin({
  projectRoot,
  config: moduleBoundaryConfig,
  resolver: createProjectModuleResolver(projectRoot, "tsconfig.json"),
});
const nextFiles = [
  "apps/wiki/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "apps/workshop/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "apps/scripts/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "apps/check-ip/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
];
const typeCheckedFiles = [
  "apps/*/src/**/*.{ts,tsx,mts,cts}",
  "apps/*/tooling/**/*.{ts,tsx,mts,cts}",
  "packages/*/src/**/*.{ts,tsx,mts,cts}",
  "packages/catalog-data/generated/**/*.{ts,mts,cts}",
  "tooling/verification/**/*.{ts,mts,cts}",
  "tooling/dev/**/*.{ts,mts,cts}",
  "e2e/**/*.{ts,mts,cts}",
  "playwright.config.ts",
];

// Keep Vue entirely on ESLint. The upstream bridge does not yet copy
// Oxlint's per-override excludeFiles into ESLint's ignores.
const nativeRules = oxlint.buildFromOxlintConfig({
  plugins: [...nativeConfig.plugins],
  categories: nativeConfig.categories,
  rules: nativeConfig.rules,
}, { typeAware: true }).map((config) => ({ ...config, ignores: ['**/*.vue'] }));
for (const override of nativeConfig.overrides) {
  const configs = oxlint.buildFromOxlintConfig({
    plugins: [...nativeConfig.plugins],
    categories: nativeConfig.categories,
    rules: override.rules,
  }, { typeAware: true });
  nativeRules.push(...configs.map((config) => ({
    ...config,
    files: override.files,
    ignores: ['**/*.vue', ...(override.excludeFiles ?? [])],
  })));
}

export default createNextEslintConfig(
  {
    nextFiles,
    typeCheckedFiles,
    typeCheckedIgnores: [
      "**/*.test.{ts,tsx,mts,cts}",
      "apps/wiki/src/app/cloudflare-worker.ts",
      "apps/check-ip/src/app/cloudflare-worker.ts",
    ],
    tsconfigRootDir: projectRoot,
  },
  {
    ignores: ["apps/workshop/src/app/.well-known/workflow/**"],
  },
  {
    plugins: {
      "daoyuan-boundaries": moduleBoundaryPlugin,
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "@next/next/no-html-link-for-pages": "off",
      "daoyuan-boundaries/path-imports": "error",
    },
  },
  {
    settings: {
      react: { version: "19.2" },
    },
  },
  {
    // Production code keeps the error it replaces; tests may throw freely.
    files: [
      "apps/*/src/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
      "apps/*/tooling/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
      "packages/*/src/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
      "packages/*/generated/**/*.{js,mjs,ts,mts,cts}",
      "tooling/*/**/*.{js,mjs,ts,mts,cts}",
    ],
    ignores: ["**/*.test.{js,jsx,mjs,ts,tsx,mts,cts}", "**/*.spec.{js,jsx,mjs,ts,tsx,mts,cts}"],
    plugins: {
      "daoyuan-errors": errorCausePlugin,
    },
    rules: {
      "preserve-caught-error": "error",
      // tsgolint 7.0.2005 has no project-level custom semantic rule loader.
      // Keep this signature check until an equivalent is available there.
      "daoyuan-errors/caught-error-cause": "error",
      "daoyuan-errors/error-options": "error",
    },
  },
  {
    files: ["apps/wiki/src/platform/providers/cloudflare/notifications/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        tsconfigRootDir: projectRoot,
        project: ["./apps/wiki/tsconfig.cloudflare.json"],
      },
    },
  },
  {
    files: ["packages/monitoring/src/tracing/cloudflare.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        tsconfigRootDir: projectRoot,
        project: ["./packages/monitoring/tsconfig.cloudflare.json"],
      },
    },
  },
  ...vue.configs['flat/recommended'].map((configuration) => ({
    ...configuration,
    files: ['apps/scripts/src/modules/character-creator/**/*.vue'],
  })),
  {
    files: ['apps/scripts/src/modules/character-creator/**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] } },
  },
  {
    files: ['apps/scripts/src/modules/character-creator/**/*.{ts,vue}'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
  ...nativeRules,
  {
    // The file-based runner can request types only for positional causes.
    // Editors keep the original parser so unsaved imports reach ProjectService.
    files: typeCheckedFiles,
    languageOptions: {
      parser: process.env.DAOYUAN_LINT_DISK_FILES === 'true' ? errorCauseParser : tseslint.parser,
    },
  },
  {
    // tsgolint owns typed lint here; no residual cause rule runs on these files.
    files: ['**/*.test.{ts,tsx,mts,cts}', '**/*.spec.{ts,tsx,mts,cts}', 'e2e/**/*.{ts,tsx,mts,cts}', 'playwright.config.ts'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
    },
  },
  {
    // The compiler owns unused bindings and JSX name/attribute correctness.
    files: ['**/*.{ts,tsx,mts,cts}'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      'react/jsx-no-undef': 'off',
      'react/jsx-no-duplicate-props': 'off',
      'react/jsx-uses-react': 'off',
      'react/jsx-uses-vars': 'off',
    },
  },
  {
    ignores: ['**/*.vue'],
    rules: {
      'daoyuan-boundaries/path-imports': 'off',
      'daoyuan-errors/error-options': 'off',
    },
  },
  {
    files: nextFiles,
    rules: {
      'react/no-deprecated': 'off',
      'react/require-render-return': 'off',
      'react-hooks/config': 'off',
      'react-hooks/gating': 'off',
      'react-hooks/purity': 'off',
      '@next/next/no-location-assign-relative-destination': 'off',
    },
  },
);
