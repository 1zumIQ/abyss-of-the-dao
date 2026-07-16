import { createNextEslintConfig } from "@daoyuan/config/eslint/next";
import { moduleBoundaryConfig } from "@daoyuan/verification/module-boundaries/config";
import { createModuleBoundaryPlugin } from "@daoyuan/verification/module-boundaries/eslint-plugin";
import { createProjectModuleResolver } from "@daoyuan/verification/module-boundaries/resolver";

const projectRoot = import.meta.dirname;
const moduleBoundaryPlugin = createModuleBoundaryPlugin({
  projectRoot,
  config: moduleBoundaryConfig,
  resolver: createProjectModuleResolver(projectRoot, "tsconfig.json"),
});
const nextFiles = [
  "apps/wiki/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "apps/workshop/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "apps/scripts/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
];

export default createNextEslintConfig(
  nextFiles,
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
);
