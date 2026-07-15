import { fixupConfigRules } from "@eslint/compat";
import nextCoreWebVitalsConfig from "eslint-config-next/core-web-vitals";
import tsEslint from "typescript-eslint";
import { moduleBoundaryConfig } from "./scripts/verification/module-boundaries/config.ts";
import { createModuleBoundaryPlugin } from "./scripts/verification/module-boundaries/eslint-plugin.mjs";
import { createProjectModuleResolver } from "./scripts/verification/module-boundaries/resolver.ts";

// Remove next/typescript so it doesn't conflict with tsEslint plugin definition
const filteredNextConfig = nextCoreWebVitalsConfig.filter(
  (config) => config.name !== "next/typescript"
);
const projectRoot = process.cwd();
const moduleBoundaryPlugin = createModuleBoundaryPlugin({
  projectRoot,
  config: moduleBoundaryConfig,
  resolver: createProjectModuleResolver(projectRoot),
});

export default tsEslint.config(
  ...fixupConfigRules(filteredNextConfig),
  ...tsEslint.configs.recommended,
  {
    plugins: {
      "daoyuan-boundaries": moduleBoundaryPlugin,
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "daoyuan-boundaries/path-imports": "error",
    },
  }
);
