import { fixupConfigRules } from "@eslint/compat";
import nextCoreWebVitalsConfig from "eslint-config-next/core-web-vitals";
import tsEslint from "typescript-eslint";

// Remove next/typescript so it doesn't conflict with tsEslint plugin definition
const filteredNextConfig = nextCoreWebVitalsConfig.filter(
  (config) => config.name !== "next/typescript"
);

export default tsEslint.config(
  ...fixupConfigRules(filteredNextConfig),
  ...tsEslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  }
);
