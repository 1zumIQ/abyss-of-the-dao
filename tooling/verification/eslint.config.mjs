import { fileURLToPath } from "node:url";
import vue from "eslint-plugin-vue";
import tseslint from "typescript-eslint";

import { createNextEslintConfig } from "@daoyuan/config/eslint/next";
import { errorCausePlugin } from "@daoyuan/verification/error-causes/eslint-plugin";
import { moduleBoundaryConfig } from "@daoyuan/verification/module-boundaries/config";
import { createModuleBoundaryPlugin } from "@daoyuan/verification/module-boundaries/eslint-plugin";
import { createProjectModuleResolver } from "@daoyuan/verification/module-boundaries/resolver";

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
);
