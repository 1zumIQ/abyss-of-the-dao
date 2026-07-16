import { fixupConfigRules } from '@eslint/compat';
import nextCoreWebVitalsConfig from 'eslint-config-next/core-web-vitals';
import tsEslint from 'typescript-eslint';

const nextConfig = nextCoreWebVitalsConfig.filter(
  (config) => config.name !== 'next/typescript',
);

export function createNextEslintConfig(nextFiles, ...configs) {
  const scopedNextConfig = fixupConfigRules(nextConfig).map((config) => (
    config.rules ? { ...config, files: nextFiles } : config
  ));
  return tsEslint.config(
    ...scopedNextConfig,
    ...tsEslint.configs.recommended,
    ...configs,
  );
}
